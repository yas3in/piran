use std::collections::BTreeMap;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::domain::MoveClassification;
use crate::features::FeatureVector;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelMetadata {
    pub model_id: String,
    pub version: String,
    pub status: String,
    pub supported_classes: Vec<MoveClassification>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClassProbabilities {
    pub distribution: BTreeMap<MoveClassification, f64>,
}

impl ClassProbabilities {
    pub fn top_prediction(&self) -> (MoveClassification, f64) {
        self.distribution
            .iter()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map(|(&class, &prob)| (class, prob))
            .unwrap_or((MoveClassification::Good, 0.0))
    }
}

#[derive(Debug, Error)]
pub enum MlClientError {
    #[error("ML inference service unavailable: {0}")]
    Unavailable(String),

    #[error("invalid model response: {0}")]
    InvalidResponse(String),
}

/// Language-independent seam for `ClassificationModel` inference.
/// Production adapters (ONNX Runtime or HTTP/gRPC Python service) implement this trait.
#[async_trait]
pub trait MoveClassifierModel: Send + Sync {
    fn metadata(&self) -> &ModelMetadata;

    async fn predict(&self, features: &FeatureVector) -> Result<ClassProbabilities, MlClientError>;
}

/// Deterministic baseline model used in Phases 1-3 before an ML artifact is deployed.
pub struct RuleFallbackModel {
    metadata: ModelMetadata,
}

impl RuleFallbackModel {
    pub fn new() -> Self {
        Self {
            metadata: ModelMetadata {
                model_id: "piran-rule-fallback".to_string(),
                version: "0.1.0-baseline".to_string(),
                status: "active".to_string(),
                supported_classes: vec![
                    MoveClassification::Best,
                    MoveClassification::Excellent,
                    MoveClassification::Good,
                    MoveClassification::Inaccuracy,
                    MoveClassification::Mistake,
                    MoveClassification::Blunder,
                    MoveClassification::Great,
                    MoveClassification::Brilliant,
                    MoveClassification::Miss,
                ],
            },
        }
    }
}

impl Default for RuleFallbackModel {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl MoveClassifierModel for RuleFallbackModel {
    fn metadata(&self) -> &ModelMetadata {
        &self.metadata
    }

    async fn predict(&self, features: &FeatureVector) -> Result<ClassProbabilities, MlClientError> {
        let primary = if features.is_best_move || features.centipawn_loss <= 10 {
            MoveClassification::Best
        } else if features.centipawn_loss <= 30 {
            MoveClassification::Excellent
        } else if features.centipawn_loss <= 60 {
            MoveClassification::Good
        } else if features.centipawn_loss <= 100 {
            MoveClassification::Inaccuracy
        } else if features.centipawn_loss <= 200 {
            MoveClassification::Mistake
        } else {
            MoveClassification::Blunder
        };

        let mut dist = BTreeMap::new();
        for &class in &self.metadata.supported_classes {
            dist.insert(class, if class == primary { 0.85 } else { 0.01875 });
        }

        Ok(ClassProbabilities { distribution: dist })
    }
}

impl Ord for MoveClassification {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        (*self as u8).cmp(&(*other as u8))
    }
}

impl PartialOrd for MoveClassification {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
