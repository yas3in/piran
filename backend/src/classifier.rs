use std::sync::Arc;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::domain::MoveClassification;
use crate::features::FeatureVector;
use crate::ml_client::{MlClientError, MoveClassifierModel};

#[derive(Debug, Error)]
pub enum ClassifierError {
    #[error("ML model prediction failed: {0}")]
    Model(#[from] MlClientError),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReasonSource {
    Rule,
    Model,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClassificationReason {
    pub code: String,
    pub source: ReasonSource,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClassificationResult {
    pub classification: MoveClassification,
    pub confidence: f64,
    pub ml_prediction: MoveClassification,
    pub ml_confidence: f64,
    pub reasons: Vec<ClassificationReason>,
}

/// Hybrid classifier combining deterministic CPL/engine rules
/// with calibrated predictions from a `MoveClassifierModel`.
pub struct HybridClassifier {
    model: Arc<dyn MoveClassifierModel>,
}

impl HybridClassifier {
    pub fn new(model: Arc<dyn MoveClassifierModel>) -> Self {
        Self { model }
    }

    pub fn model_version(&self) -> &str {
        &self.model.metadata().version
    }

    pub async fn classify(
        &self,
        features: &FeatureVector,
    ) -> Result<ClassificationResult, ClassifierError> {
        let probs = self.model.predict(features).await?;
        let (ml_prediction, ml_confidence) = probs.top_prediction();

        let (rule_class, rule_code) = if features.is_best_move {
            (MoveClassification::Best, "engine_best_move")
        } else if features.centipawn_loss <= 10 {
            (MoveClassification::Best, "cpl_within_best_threshold")
        } else if features.centipawn_loss <= 30 {
            (
                MoveClassification::Excellent,
                "cpl_within_excellent_threshold",
            )
        } else if features.centipawn_loss <= 60 {
            (MoveClassification::Good, "cpl_within_good_threshold")
        } else if features.centipawn_loss <= 100 {
            (
                MoveClassification::Inaccuracy,
                "cpl_within_inaccuracy_threshold",
            )
        } else if features.centipawn_loss <= 200 {
            (MoveClassification::Mistake, "cpl_within_mistake_threshold")
        } else {
            (MoveClassification::Blunder, "cpl_exceeds_blunder_threshold")
        };

        let mut reasons = vec![ClassificationReason {
            code: rule_code.to_string(),
            source: ReasonSource::Rule,
        }];

        // Deterministic guardrails always anchor the final decision; ML prediction is
        // recorded and boosts confidence when both agree.
        let confidence = if ml_prediction == rule_class {
            reasons.push(ClassificationReason {
                code: "ml_model_agrees".to_string(),
                source: ReasonSource::Model,
            });
            ((ml_confidence + 1.0) / 2.0).clamp(0.0, 1.0)
        } else {
            reasons.push(ClassificationReason {
                code: "ml_model_advisory_overridden_by_engine_rule".to_string(),
                source: ReasonSource::Model,
            });
            0.75
        };

        Ok(ClassificationResult {
            classification: rule_class,
            confidence,
            ml_prediction,
            ml_confidence,
            reasons,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::WhiteCentipawns;
    use crate::features::PositionPhase;
    use crate::ml_client::{FixedMockModel, RuleFallbackModel};

    fn sample_features(cpl: u32, is_best: bool) -> FeatureVector {
        FeatureVector {
            material_balance_white: 0,
            white_piece_count: 16,
            black_piece_count: 16,
            is_check: false,
            is_checkmate: false,
            is_stalemate: false,
            position_phase: PositionPhase::Middlegame,
            is_capture: false,
            is_promotion: false,
            is_castle: false,
            is_best_move: is_best,
            best_move_rank: if is_best { Some(1) } else { None },
            centipawn_loss: cpl,
            expected_points_loss: 0.0,
            evaluation_before_white_cp: WhiteCentipawns(20),
            evaluation_after_white_cp: WhiteCentipawns(20 - cpl as i32),
            search_depth: 18,
            candidate_eval_gap_player_cp: None,
        }
    }

    #[tokio::test]
    async fn classifies_cpl_bands_with_rule_and_model_reasons() {
        let classifier = HybridClassifier::new(Arc::new(RuleFallbackModel::new()));

        let best = classifier
            .classify(&sample_features(0, true))
            .await
            .unwrap();
        assert_eq!(best.classification, MoveClassification::Best);
        assert!(best.reasons.iter().any(|r| r.source == ReasonSource::Rule));
        assert!(best.reasons.iter().any(|r| r.source == ReasonSource::Model));

        let blunder = classifier
            .classify(&sample_features(260, false))
            .await
            .unwrap();
        assert_eq!(blunder.classification, MoveClassification::Blunder);
    }

    #[tokio::test]
    async fn overrides_disagreeing_model_prediction_with_engine_rule() {
        let classifier = HybridClassifier::new(Arc::new(FixedMockModel::new(
            MoveClassification::Brilliant,
            0.90,
        )));
        let res = classifier
            .classify(&sample_features(250, false))
            .await
            .unwrap();
        assert_eq!(res.classification, MoveClassification::Blunder);
        assert_eq!(res.ml_prediction, MoveClassification::Brilliant);
        assert!(res
            .reasons
            .iter()
            .any(|r| r.code == "ml_model_advisory_overridden_by_engine_rule"));
    }
}
