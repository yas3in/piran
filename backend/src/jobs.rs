use std::collections::HashMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::{watch, Notify, RwLock, Semaphore};

use crate::analysis::{self, AnalysisError, RawGameAnalysis};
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
    pub result: Option<RawGameAnalysis>,
}

struct ManagedJob {
    snapshot: JobSnapshot,
    cancel_tx: watch::Sender<bool>,
    done_notify: Arc<Notify>,
}

/// Asynchronous job coordinator for background game analysis with bounded concurrency.
#[derive(Clone)]
pub struct InMemoryJobQueue {
    jobs: Arc<RwLock<HashMap<JobId, ManagedJob>>>,
    engine: Arc<dyn EngineAnalyzer>,
    semaphore: Arc<Semaphore>,
}

impl InMemoryJobQueue {
    pub fn new(engine: Arc<dyn EngineAnalyzer>) -> Self {
        Self::with_concurrency(engine, 4)
    }

    pub fn with_concurrency(engine: Arc<dyn EngineAnalyzer>, max_concurrent: usize) -> Self {
        Self {
            jobs: Arc::new(RwLock::new(HashMap::new())),
            engine,
            semaphore: Arc::new(Semaphore::new(max_concurrent.max(1))),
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
        let done_notify = Arc::new(Notify::new());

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
                done_notify: Arc::clone(&done_notify),
            },
        );

        let jobs_ref = Arc::clone(&self.jobs);
        let engine_ref = Arc::clone(&self.engine);
        let sem_ref = Arc::clone(&self.semaphore);

        tokio::spawn(async move {
            let _permit = sem_ref.acquire().await;
            {
                let mut guard = jobs_ref.write().await;
                if let Some(job) = guard.get_mut(&job_id) {
                    if *cancel_rx.borrow() || job.snapshot.status == JobStatus::Cancelled {
                        job.snapshot.status = JobStatus::Cancelled;
                        done_notify.notify_waiters();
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
                            if job.snapshot.status == JobStatus::Running {
                                job.snapshot.progress = pct;
                            }
                        }
                    }
                },
            )
            .await;

            let mut guard = jobs_ref.write().await;
            if let Some(job) = guard.get_mut(&job_id) {
                if job.snapshot.status == JobStatus::Cancelled || *cancel_rx.borrow() {
                    job.snapshot.status = JobStatus::Cancelled;
                } else {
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
            }
            done_notify.notify_waiters();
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

    pub async fn await_completion(&self, job_id: JobId) -> Result<JobSnapshot, JobError> {
        let notify = {
            let guard = self.jobs.read().await;
            let job = guard.get(&job_id).ok_or(JobError::NotFound(job_id))?;
            if matches!(
                job.snapshot.status,
                JobStatus::Completed | JobStatus::Failed | JobStatus::Cancelled
            ) {
                return Ok(job.snapshot.clone());
            }
            Arc::clone(&job.done_notify)
        };
        notify.notified().await;
        self.get_job(job_id).await
    }

    pub async fn cancel_job(&self, job_id: JobId) -> Result<(), JobError> {
        let mut guard = self.jobs.write().await;
        let job = guard.get_mut(&job_id).ok_or(JobError::NotFound(job_id))?;
        let _ = job.cancel_tx.send(true);
        if matches!(job.snapshot.status, JobStatus::Queued | JobStatus::Running) {
            job.snapshot.status = JobStatus::Cancelled;
        }
        job.done_notify.notify_waiters();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::WhiteCentipawns;
    use crate::engine::{FakeEngineAdapter, WhiteEvaluation};
    use crate::pgn::{parse_pgn, PgnLimits};

    #[tokio::test]
    async fn runs_analysis_job_to_completion_deterministically() {
        let fake = Arc::new(FakeEngineAdapter::new(WhiteEvaluation::Centipawns(
            WhiteCentipawns(15),
        )));
        let queue = InMemoryJobQueue::new(fake);

        let parsed = parse_pgn("1. e4 e5 2. Nf3 Nc6 *", PgnLimits::default()).unwrap();
        let job_id = queue
            .enqueue_analysis(GameId::new(), parsed, AnalysisLevel::Quick)
            .await;

        let snap = queue.await_completion(job_id).await.unwrap();
        assert_eq!(snap.status, JobStatus::Completed);
        assert_eq!(snap.progress, 100);
        assert_eq!(snap.result.as_ref().unwrap().plies.len(), 4);
    }

    #[tokio::test]
    async fn cancels_job_and_reports_not_found() {
        let fake = Arc::new(FakeEngineAdapter::new(WhiteEvaluation::Centipawns(
            WhiteCentipawns(0),
        )));
        let queue = InMemoryJobQueue::new(fake);

        assert!(matches!(
            queue.get_job(JobId::new()).await,
            Err(JobError::NotFound(_))
        ));

        let parsed = parse_pgn("1. e4 e5 *", PgnLimits::default()).unwrap();
        let job_id = queue
            .enqueue_analysis(GameId::new(), parsed, AnalysisLevel::Quick)
            .await;
        queue.cancel_job(job_id).await.unwrap();

        let snap = queue.await_completion(job_id).await.unwrap();
        assert_eq!(snap.status, JobStatus::Cancelled);
    }
}
