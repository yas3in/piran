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
    pub feature_schema_version: String,
    pub status: String,
    pub supported_classes: Vec<MoveClassification>,
}

/// Language-independent HTTP/ONNX inference request payload.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InferenceRequest {
    pub feature_schema_version: String,
    pub features: FeatureVector,
}

/// Language-independent HTTP/ONNX inference response payload.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InferenceResponse {
    pub model_version: String,
    pub probabilities: BTreeMap<MoveClassification, f64>,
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
                feature_schema_version: "v1".to_string(),
                status: "active".to_string(),
                supported_classes: all_move_classes(),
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

/// Deterministic fixed-class model adapter for testing hybrid disagreement and overrides.
pub struct FixedMockModel {
    metadata: ModelMetadata,
    fixed_class: MoveClassification,
    confidence: f64,
}

impl FixedMockModel {
    pub fn new(fixed_class: MoveClassification, confidence: f64) -> Self {
        Self {
            metadata: ModelMetadata {
                model_id: "piran-fixed-mock".to_string(),
                version: "0.0.1-test".to_string(),
                feature_schema_version: "v1".to_string(),
                status: "test".to_string(),
                supported_classes: all_move_classes(),
            },
            fixed_class,
            confidence,
        }
    }
}

#[async_trait]
impl MoveClassifierModel for FixedMockModel {
    fn metadata(&self) -> &ModelMetadata {
        &self.metadata
    }

    async fn predict(
        &self,
        _features: &FeatureVector,
    ) -> Result<ClassProbabilities, MlClientError> {
        let mut dist = BTreeMap::new();
        let remainder = (1.0 - self.confidence).max(0.0) / 8.0;
        for &class in &self.metadata.supported_classes {
            dist.insert(
                class,
                if class == self.fixed_class {
                    self.confidence
                } else {
                    remainder
                },
            );
        }
        Ok(ClassProbabilities { distribution: dist })
    }
}

fn all_move_classes() -> Vec<MoveClassification> {
    vec![
        MoveClassification::Best,
        MoveClassification::Excellent,
        MoveClassification::Good,
        MoveClassification::Inaccuracy,
        MoveClassification::Mistake,
        MoveClassification::Blunder,
        MoveClassification::Great,
        MoveClassification::Brilliant,
        MoveClassification::Miss,
    ]
}
