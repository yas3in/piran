use std::collections::BTreeMap;
use std::time::Duration;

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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fen_before: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub move_uci: Option<String>,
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

    async fn predict_with_context(
        &self,
        features: &FeatureVector,
        _fen_before: Option<&str>,
        _move_uci: Option<&str>,
    ) -> Result<ClassProbabilities, MlClientError> {
        self.predict(features).await
    }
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

pub fn classify_by_ep_loss(is_best_move: bool, ep_loss: f64) -> (MoveClassification, &'static str) {
    if is_best_move {
        (MoveClassification::Best, "engine_best_move")
    } else if ep_loss <= 0.005 {
        (MoveClassification::Best, "ep_loss_within_best_threshold")
    } else if ep_loss <= 0.02 {
        (
            MoveClassification::Excellent,
            "ep_loss_within_excellent_threshold",
        )
    } else if ep_loss <= 0.05 {
        (MoveClassification::Good, "ep_loss_within_good_threshold")
    } else if ep_loss <= 0.095 {
        (
            MoveClassification::Inaccuracy,
            "ep_loss_within_inaccuracy_threshold",
        )
    } else if ep_loss <= 0.20 {
        (
            MoveClassification::Mistake,
            "ep_loss_within_mistake_threshold",
        )
    } else {
        (
            MoveClassification::Blunder,
            "ep_loss_exceeds_blunder_threshold",
        )
    }
}

#[async_trait]
impl MoveClassifierModel for RuleFallbackModel {
    fn metadata(&self) -> &ModelMetadata {
        &self.metadata
    }

    async fn predict(&self, features: &FeatureVector) -> Result<ClassProbabilities, MlClientError> {
        let (primary, _) =
            classify_by_ep_loss(features.is_best_move, features.expected_points_loss);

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

/// Production HTTP adapter calling an independent Python/ONNX inference service.
pub struct HttpMlClientAdapter {
    http: reqwest::Client,
    base_url: String,
    metadata: ModelMetadata,
}

impl HttpMlClientAdapter {
    pub fn new(
        base_url: impl Into<String>,
        model_version: impl Into<String>,
    ) -> Result<Self, MlClientError> {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(3))
            .build()
            .map_err(|e| MlClientError::Unavailable(e.to_string()))?;

        Ok(Self {
            http,
            base_url: base_url.into().trim_end_matches('/').to_string(),
            metadata: ModelMetadata {
                model_id: "piran-chessnet-http".to_string(),
                version: model_version.into(),
                feature_schema_version: "v2".to_string(),
                status: "active".to_string(),
                supported_classes: all_move_classes(),
            },
        })
    }

    async fn post_inference(
        &self,
        req_body: &InferenceRequest,
    ) -> Result<ClassProbabilities, MlClientError> {
        let res = self
            .http
            .post(format!("{}/predict", self.base_url))
            .json(req_body)
            .send()
            .await
            .map_err(|e| MlClientError::Unavailable(e.to_string()))?;

        if !res.status().is_success() {
            return Err(MlClientError::InvalidResponse(format!(
                "ML service returned HTTP {}",
                res.status()
            )));
        }

        let parsed: InferenceResponse = res
            .json()
            .await
            .map_err(|e| MlClientError::InvalidResponse(e.to_string()))?;

        if parsed.probabilities.is_empty() {
            return Err(MlClientError::InvalidResponse(
                "empty probability distribution".to_string(),
            ));
        }

        Ok(ClassProbabilities {
            distribution: parsed.probabilities,
        })
    }
}

#[async_trait]
impl MoveClassifierModel for HttpMlClientAdapter {
    fn metadata(&self) -> &ModelMetadata {
        &self.metadata
    }

    async fn predict(&self, features: &FeatureVector) -> Result<ClassProbabilities, MlClientError> {
        self.predict_with_context(features, None, None).await
    }

    async fn predict_with_context(
        &self,
        features: &FeatureVector,
        fen_before: Option<&str>,
        move_uci: Option<&str>,
    ) -> Result<ClassProbabilities, MlClientError> {
        let req_body = InferenceRequest {
            feature_schema_version: self.metadata.feature_schema_version.clone(),
            features: features.clone(),
            fen_before: fen_before.map(str::to_string),
            move_uci: move_uci.map(str::to_string),
        };
        self.post_inference(&req_body).await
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
