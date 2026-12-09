import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { piranApi } from '../api/client';
import { CheckStatusBanner, ChessBoardPanel } from '../components/ChessBoardPanel';
import { CoachCard } from '../components/CoachCard';
import { EngineAnalysisPanel } from '../components/EngineAnalysisPanel';
import { EvaluationChart } from '../components/EvaluationChart';
import { GameStatisticsPanel } from '../components/GameStatisticsPanel';
import { MoveListPanel } from '../components/MoveListPanel';
import type { TranslationBundle } from '../i18n/translations';
import { useReviewStore } from '../stores/reviewStore';
import type { WhiteEvaluation } from '../types/piran';

interface GameReviewPageProps {
  t: TranslationBundle;
}

type MobileTab = 'moves' | 'engine' | 'stats';

export function GameReviewPage({ t }: GameReviewPageProps) {
  const [mobileTab, setMobileTab] = useState<MobileTab>('moves');
  const queryClient = useQueryClient();

  const {
    locale,
    activeGameId,
    activeJobId,
    selectedPlyIndex,
    boardOrientation,
    showBestMoveArrow,
    explorationFen,
    pieceSet,
    boardTheme,
    selectedCoachId,
    setActiveJobId,
    setSelectedPlyIndex,
    flipBoard,
    toggleBestMoveArrow,
    setExplorationFen,
    setPieceSet,
    setBoardTheme,
    setSelectedCoachId,
  } = useReviewStore();

  const gameQuery = useQuery({
    queryKey: ['game', activeGameId],
    queryFn: () => piranApi.getGame(activeGameId!),
    enabled: Boolean(activeGameId),
  });

  const jobQuery = useQuery({
    queryKey: ['job', activeJobId],
    queryFn: () => piranApi.getJobStatus(activeJobId!),
    enabled: Boolean(activeJobId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === 'completed' || status === 'failed' || status === 'cancelled') {
        return false;
      }
      return 600;
    },
  });

  useEffect(() => {
    if (jobQuery.data?.status === 'completed' && activeGameId) {
      void queryClient.invalidateQueries({ queryKey: ['report', activeGameId] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      setActiveJobId(null);
    }
  }, [jobQuery.data?.status, activeGameId, queryClient, setActiveJobId]);

  const reportQuery = useQuery({
    queryKey: ['report', activeGameId],
    queryFn: () => piranApi.getGameAnalysis(activeGameId!),
    enabled: Boolean(activeGameId) && !activeJobId,
    retry: false,
  });

  const totalPlies = reportQuery.data?.plies.length ?? gameQuery.data?.plies.length ?? 0;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        setSelectedPlyIndex(selectedPlyIndex - 1);
      } else if (e.key === 'ArrowRight') {
        setSelectedPlyIndex(Math.min(totalPlies, selectedPlyIndex + 1));
      } else if (e.key === 'Home') {
        setSelectedPlyIndex(0);
      } else if (e.key === 'End') {
        setSelectedPlyIndex(totalPlies);
      } else if (e.key.toLowerCase() === 'f') {
        flipBoard();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedPlyIndex, totalPlies, setSelectedPlyIndex, flipBoard]);

  if (!activeGameId) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-[var(--text-secondary)]">
        {t.selectGamePrompt}
      </div>
    );
  }

  const game = gameQuery.data;
  const report = reportQuery.data;
  const selectedClassifiedPly =
    report && selectedPlyIndex > 0
      ? report.plies.find((p) => p.analysis.ply_index === selectedPlyIndex) ?? null
      : null;

  const fallbackPly =
    game && selectedPlyIndex > 0
      ? game.plies.find((p) => p.ply_index === selectedPlyIndex) ?? null
      : null;

  const currentFen =
    explorationFen ??
    selectedClassifiedPly?.analysis.fen_after ??
    fallbackPly?.fen_after ??
    game?.initial_fen ??
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const lastMoveUci = explorationFen
    ? null
    : selectedClassifiedPly?.analysis.actual_move_uci ?? fallbackPly?.uci ?? null;

  const bestMoveUci =
    explorationFen || selectedClassifiedPly?.classification.classification === 'best'
      ? null
      : selectedClassifiedPly?.analysis.best_move_uci ?? null;

  const currentEval: WhiteEvaluation = selectedClassifiedPly?.analysis.evaluation_after ?? {
    type: 'centipawns',
    value: 0,
  };

  const positionStatus = useMemo(() => {
    try {
      const pos = new Chess(currentFen);
      return {
        isCheck: pos.isCheck(),
        isCheckmate: pos.isCheckmate(),
        winnerSide: (pos.turn() === 'w' ? 'black' : 'white') as 'white' | 'black',
      };
    } catch {
      return { isCheck: false, isCheckmate: false, winnerSide: 'white' as const };
    }
  }, [currentFen]);

  const showJobBanner = Boolean(jobQuery.data && jobQuery.data.status !== 'completed');

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-5">
      {/* Top Status Slot: Check / Checkmate Banner (plus Live Job Progress if running/failed) */}
      {(showJobBanner || positionStatus.isCheck || positionStatus.isCheckmate) && (
        <div className="flex flex-col gap-2">
          {jobQuery.data && jobQuery.data.status === 'failed' && (
            <div className="rounded-lg bg-rose-500/10 px-4 py-2 text-xs text-rose-400">
              <span className="font-semibold">{t.jobStatuses.failed}: </span>
              <span className="font-mono" dir="ltr">
                {jobQuery.data.error_message ?? 'Unknown error'}
              </span>
            </div>
          )}

          {jobQuery.data &&
            jobQuery.data.status !== 'completed' &&
            jobQuery.data.status !== 'failed' && (
              <div className="flex items-center justify-between gap-3 rounded-lg bg-[var(--bg-surface)] px-4 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                  <span className="text-xs font-medium text-[var(--text-primary)]">
                    {t.jobStatuses[jobQuery.data.status]}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="h-1.5 w-36 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-300"
                      style={{ width: `${jobQuery.data.progress}%` }}
                    />
                  </div>
                  <span className="tabular-nums font-mono text-xs font-semibold text-[var(--accent)]">
                    {jobQuery.data.progress}%
                  </span>
                </div>
              </div>
            )}

          <CheckStatusBanner
            isCheckmate={positionStatus.isCheckmate}
            isInCheck={positionStatus.isCheck}
            winnerSide={positionStatus.winnerSide}
            t={t}
          />
        </div>
      )}

      {/* Main Responsive Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left/Primary Column: Board + Engine Analysis */}
        <div className="flex flex-col gap-4 lg:col-span-7">
          <ChessBoardPanel
            fen={currentFen}
            orientation={boardOrientation}
            lastMoveUci={lastMoveUci}
            bestMoveUci={bestMoveUci}
            showBestMoveArrow={showBestMoveArrow}
            evaluation={currentEval}
            isExploring={Boolean(explorationFen)}
            totalPlies={totalPlies}
            selectedPlyIndex={selectedPlyIndex}
            pieceSet={pieceSet}
            boardTheme={boardTheme}
            showCheckBanner={false}
            t={t}
            onSelectPly={(idx) => setSelectedPlyIndex(Math.max(0, Math.min(totalPlies, idx)))}
            onFlipBoard={flipBoard}
            onToggleBestMoveArrow={toggleBestMoveArrow}
            onExploreMove={setExplorationFen}
            onResetExploration={() => setExplorationFen(null)}
            onChangePieceSet={setPieceSet}
            onChangeBoardTheme={setBoardTheme}
          />

          {/* Mobile Tab Switcher */}
          <div className="flex rounded-lg bg-[var(--bg-surface)] p-1 lg:hidden">
            {(['moves', 'engine', 'stats'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setMobileTab(tab)}
                className={`flex-1 rounded-md py-1.5 text-xs font-medium ${
                  mobileTab === tab
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {tab === 'moves'
                  ? t.moveListTitle
                  : tab === 'engine'
                    ? t.engineAnalysisTitle
                    : t.gameStatisticsTitle}
              </button>
            ))}
          </div>

          <div className={mobileTab === 'engine' ? 'block' : 'hidden lg:block'}>
            {report && (
              <EngineAnalysisPanel
                ply={selectedClassifiedPly}
                engineVersion={report.engine_version}
                modelVersion={report.model_version}
                t={t}
              />
            )}
          </div>
        </div>

        {/* Right Column: Coach + Stats + Chart + Move List */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          {report && (
            <>
              <CoachCard
                coachId={selectedCoachId}
                ply={selectedClassifiedPly}
                locale={locale}
                whiteAccuracy={report.white_accuracy}
                blackAccuracy={report.black_accuracy}
                t={t}
                onChangeCoach={setSelectedCoachId}
              />

              <div className={mobileTab === 'stats' ? 'block' : 'hidden lg:block'}>
                <GameStatisticsPanel
                  report={report}
                  whitePlayer={game?.headers.white ?? t.white}
                  blackPlayer={game?.headers.black ?? t.black}
                  t={t}
                />
              </div>

              <div className={mobileTab === 'stats' ? 'block' : 'hidden lg:block'}>
                <EvaluationChart
                  points={report.evaluation_graph}
                  selectedPlyIndex={selectedPlyIndex}
                  onSelectPly={setSelectedPlyIndex}
                  t={t}
                />
              </div>

              <div className={mobileTab === 'moves' ? 'block' : 'hidden lg:block'}>
                <MoveListPanel
                  plies={report.plies}
                  selectedPlyIndex={selectedPlyIndex}
                  onSelectPly={setSelectedPlyIndex}
                  t={t}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
