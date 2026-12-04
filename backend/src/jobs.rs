use std::collections::HashMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::{watch, RwLock};

use crate::analysis::{self, AnalysisError, GameAnalysisOutput};
use crate::domain::{AnalysisLevel, GameId, JobId, JobStatus};
use crate::engine::EngineAnalyzer;
use crate::pgn::ParsedGame;

#[derive(Debug, Error)]
pub enum JobError {
    #[error("analysis job `{0:?}` not found")]
    NotFound(JobId),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobSnapshot {
    pub job_id: JobId,
    pub game_id: GameId,
    pub status: JobStatus,
    pub level: AnalysisLevel,
    pub progress: u8,
    pub error_message: Option<String>,
    pub result: Option<GameAnalysisOutput>,
}

struct ManagedJob {
    snapshot: JobSnapshot,
    cancel_tx: watch::Sender<bool>,
}

/// Asynchronous job coordinator for background game analysis.
#[derive(Clone)]
pub struct InMemoryJobQueue {
    jobs: Arc<RwLock<HashMap<JobId, ManagedJob>>>,
    engine: Arc<dyn EngineAnalyzer>,
}

impl InMemoryJobQueue {
    pub fn new(engine: Arc<dyn EngineAnalyzer>) -> Self {
        Self {
            jobs: Arc::new(RwLock::new(HashMap::new())),
            engine,
        }
    }

    pub async fn enqueue_analysis(
        &self,
        game_id: GameId,
        parsed_game: ParsedGame,
        level: AnalysisLevel,
    ) -> JobId {
        let job_id = JobId::new();
        let (cancel_tx, cancel_rx) = watch::channel(false);

        let snapshot = JobSnapshot {
            job_id,
            game_id,
            status: JobStatus::Queued,
            level,
            progress: 0,
            error_message: None,
            result: None,
        };

        self.jobs.write().await.insert(
            job_id,
            ManagedJob {
                snapshot,
                cancel_tx,
            },
        );

        let jobs_ref = Arc::clone(&self.jobs);
        let engine_ref = Arc::clone(&self.engine);

        tokio::spawn(async move {
            {
                let mut guard = jobs_ref.write().await;
                if let Some(job) = guard.get_mut(&job_id) {
                    if *cancel_rx.borrow() {
                        job.snapshot.status = JobStatus::Cancelled;
                        return;
                    }
                    job.snapshot.status = JobStatus::Running;
                }
            }

            let progress_jobs = Arc::clone(&jobs_ref);
            let outcome = analysis::analyze_game(
                &parsed_game,
                engine_ref.as_ref(),
                level,
                &cancel_rx,
                |pct| {
                    if let Ok(mut guard) = progress_jobs.try_write() {
                        if let Some(job) = guard.get_mut(&job_id) {
                            job.snapshot.progress = pct;
                        }
                    }
                },
            )
            .await;

            let mut guard = jobs_ref.write().await;
            if let Some(job) = guard.get_mut(&job_id) {
                match outcome {
                    Ok(output) => {
                        job.snapshot.status = JobStatus::Completed;
                        job.snapshot.progress = 100;
                        job.snapshot.result = Some(output);
                    }
                    Err(AnalysisError::Cancelled) => {
                        job.snapshot.status = JobStatus::Cancelled;
                    }
                    Err(err) => {
                        job.snapshot.status = JobStatus::Failed;
                        job.snapshot.error_message = Some(err.to_string());
                    }
                }
            }
        });

        job_id
    }

    pub async fn get_job(&self, job_id: JobId) -> Result<JobSnapshot, JobError> {
        self.jobs
            .read()
            .await
            .get(&job_id)
            .map(|j| j.snapshot.clone())
            .ok_or(JobError::NotFound(job_id))
    }

    pub async fn cancel_job(&self, job_id: JobId) -> Result<(), JobError> {
        let mut guard = self.jobs.write().await;
        let job = guard.get_mut(&job_id).ok_or(JobError::NotFound(job_id))?;
        let _ = job.cancel_tx.send(true);
        if matches!(job.snapshot.status, JobStatus::Queued | JobStatus::Running) {
            job.snapshot.status = JobStatus::Cancelled;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::WhiteCentipawns;
    use crate::engine::{FakeEngineAdapter, WhiteScore};
    use crate::pgn::{parse_pgn, PgnLimits};

    #[tokio::test]
    async fn runs_analysis_job_to_completion() {
        let fake = Arc::new(FakeEngineAdapter::new(WhiteScore::Centipawns(
            WhiteCentipawns(15),
        )));
        let queue = InMemoryJobQueue::new(fake);

        let parsed = parse_pgn("1. e4 e5 2. Nf3 Nc6 *", PgnLimits::default()).unwrap();
        let job_id = queue
            .enqueue_analysis(GameId::new(), parsed, AnalysisLevel::Quick)
            .await;

        let mut final_snap = None;
        for _ in 0..50 {
            let snap = queue.get_job(job_id).await.unwrap();
            if snap.status == JobStatus::Completed {
                final_snap = Some(snap);
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }

        let snap = final_snap.expect("job should complete");
        assert_eq!(snap.progress, 100);
        assert_eq!(snap.result.as_ref().unwrap().plies.len(), 4);
    }
}
