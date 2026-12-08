use serde::{Deserialize, Serialize};

use crate::analysis::{AnalyzedPly, EvalGraphPoint, RawGameAnalysis};
use crate::classifier::{ClassificationResult, ClassifierError, HybridClassifier};
use crate::domain::{GameId, MoveClassification, PlayerColor};
use crate::features::{extract_features, FeatureVector};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ClassificationCounts {
    pub best: u32,
    pub excellent: u32,
    pub good: u32,
    pub inaccuracy: u32,
    pub mistake: u32,
    pub blunder: u32,
    pub great: u32,
    pub brilliant: u32,
    pub miss: u32,
}

impl ClassificationCounts {
    pub fn record(&mut self, class: MoveClassification) {
        match class {
            MoveClassification::Best => self.best += 1,
            MoveClassification::Excellent => self.excellent += 1,
            MoveClassification::Good => self.good += 1,
            MoveClassification::Inaccuracy => self.inaccuracy += 1,
            MoveClassification::Mistake => self.mistake += 1,
            MoveClassification::Blunder => self.blunder += 1,
            MoveClassification::Great => self.great += 1,
            MoveClassification::Brilliant => self.brilliant += 1,
            MoveClassification::Miss => self.miss += 1,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClassifiedPly {
    pub analysis: AnalyzedPly,
    pub features: FeatureVector,
    pub classification: ClassificationResult,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameReport {
    pub game_id: GameId,
    pub engine_version: String,
    pub model_version: String,
    pub white_accuracy: f64,
    pub black_accuracy: f64,
    pub white_counts: ClassificationCounts,
    pub black_counts: ClassificationCounts,
    pub plies: Vec<ClassifiedPly>,
    pub evaluation_graph: Vec<EvalGraphPoint>,
}

pub async fn build_game_report(
    game_id: GameId,
    raw: RawGameAnalysis,
    classifier: &HybridClassifier,
) -> Result<GameReport, ClassifierError> {
    let mut white_counts = ClassificationCounts::default();
    let mut black_counts = ClassificationCounts::default();
    let mut classified_plies = Vec::with_capacity(raw.plies.len());

    for ply in raw.plies {
        let features = extract_features(&ply);
        let classification = classifier
            .classify_with_context(
                &features,
                Some(&ply.fen_before),
                Some(&ply.actual_move_uci),
            )
            .await?;

        match ply.player_color {
            PlayerColor::White => white_counts.record(classification.classification),
            PlayerColor::Black => black_counts.record(classification.classification),
        }

        classified_plies.push(ClassifiedPly {
            analysis: ply,
            features,
            classification,
        });
    }

    Ok(GameReport {
        game_id,
        engine_version: raw.engine_version,
        model_version: classifier.model_version().to_string(),
        white_accuracy: raw.white_accuracy,
        black_accuracy: raw.black_accuracy,
        white_counts,
        black_counts,
        plies: classified_plies,
        evaluation_graph: raw.evaluation_graph,
    })
}
