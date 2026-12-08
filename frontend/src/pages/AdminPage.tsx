import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Cpu,
  Database,
  Gauge,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Swords,
} from 'lucide-react';
import { piranApi } from '../api/client';
import { ChessBoardPanel } from '../components/ChessBoardPanel';
import type { TranslationBundle } from '../i18n/translations';
import { useReviewStore } from '../stores/reviewStore';
import type { ArenaActor, PlayerColor, WhiteEvaluation } from '../types/piran';

interface AdminPageProps {
  t: TranslationBundle;
}

interface ArenaMove {
  san: string;
  uci: string;
  fenAfter: string;
  evaluation: WhiteEvaluation;
}

const INITIAL_FEN = new Chess().fen();
const INITIAL_EVAL: WhiteEvaluation = { type: 'centipawns', value: 0 };

export function AdminPage({ t }: AdminPageProps) {
  const queryClient = useQueryClient();
  const {
    pieceSet,
    boardTheme,
    analysisLevel,
    setPieceSet,
    setBoardTheme,
    openGame,
  } = useReviewStore();

  const [piranColor, setPiranColor] = useState<PlayerColor>('white');
  const [orientation, setOrientation] = useState<PlayerColor>('white');
  const [arenaMoves, setArenaMoves] = useState<ArenaMove[]>([]);
  const [viewPly, setViewPly] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [isGameOver, setIsGameOver] = useState(false);
  const [arenaError, setArenaError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const benchmarkQuery = useQuery({
    queryKey: ['admin-benchmark'],
    queryFn: piranApi.getAdminBenchmark,
  });

  const latestFen =
    arenaMoves.length > 0 ? arenaMoves[arenaMoves.length - 1]!.fenAfter : INITIAL_FEN;
  const viewedMove = viewPly > 0 ? arenaMoves[viewPly - 1] ?? null : null;
  const displayedFen = viewedMove ? viewedMove.fenAfter : INITIAL_FEN;
  const displayedLastUci = viewedMove ? viewedMove.uci : null;
  const displayedEval = viewedMove ? viewedMove.evaluation : INITIAL_EVAL;

  const sideToMove: PlayerColor = arenaMoves.length % 2 === 0 ? 'white' : 'black';
  const currentActor: ArenaActor =
    sideToMove === piranColor ? 'piran_model' : 'stockfish_max';

  const stepMutation = useMutation({
    mutationFn: ({ fen, actor }: { fen: string; actor: ArenaActor }) =>
      piranApi.arenaStep(fen, actor),
    onSuccess: (res) => {
      setArenaMoves((prev) => {
        const next = [
          ...prev,
          {
            san: res.move_san,
            uci: res.move_uci,
            fenAfter: res.fen_after,
            evaluation: res.white_evaluation,
          },
        ];
        setViewPly(next.length);
        return next;
      });
      if (res.is_game_over) {
        setIsGameOver(true);
        setIsRunning(false);
      }
      setArenaError(null);
    },
    onError: (err: Error) => {
      setArenaError(err.message);
      setIsRunning(false);
    },
  });

  useEffect(() => {
    if (!isRunning || isGameOver || stepMutation.isPending) return;
    if (arenaMoves.length >= 160) {
      setIsRunning(false);
      return;
    }
    timerRef.current = window.setTimeout(() => {
      stepMutation.mutate({ fen: latestFen, actor: currentActor });
    }, 350);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [isRunning, isGameOver, stepMutation.isPending, latestFen, currentActor, arenaMoves.length]);

  const resetArena = (nextColor: PlayerColor = piranColor) => {
    setIsRunning(false);
    setPiranColor(nextColor);
    setOrientation(nextColor);
    setArenaMoves([]);
    setViewPly(0);
    setIsGameOver(false);
    setArenaError(null);
  };

  const reviewMutation = useMutation({
    mutationFn: async () => {
      const game = new Chess();
      for (const m of arenaMoves) {
        game.move(m.san);
      }
      game.header(
        'White',
        piranColor === 'white' ? 'Piran ML Model' : 'Stockfish Max',
        'Black',
        piranColor === 'black' ? 'Piran ML Model' : 'Stockfish Max',
      );
      const created = await piranApi.createGame(game.pgn());
      const started = await piranApi.startAnalysis(created.game_id, analysisLevel);
      return { gameId: created.game_id, jobId: started.job_id };
    },
    onSuccess: async ({ gameId, jobId }) => {
      await queryClient.invalidateQueries({ queryKey: ['games'] });
      openGame(gameId, jobId);
    },
  });

  const data = benchmarkQuery.data;
  const art = data?.artifact_metadata;
  const metrics = art?.metrics;
  const accuracyPct =
    metrics?.accuracy !== undefined ? (metrics.accuracy * 100).toFixed(2) : '—';
  const macroF1 = metrics ? (metrics.macro_f1 * 100).toFixed(1) : '—';
  const estimatedElo = metrics?.estimated_review_elo ?? '—';

  const classLabels = metrics?.confusion_matrix_labels ?? [];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          {t.adminTitle}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.adminSubtitle}</p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-emerald-500/30 bg-[var(--accent-soft)] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">
            <Gauge className="h-3.5 w-3.5" />
            <span>{t.adminEstimatedElo}</span>
          </div>
          <div className="tabular-nums mt-1 font-mono text-2xl font-semibold text-[var(--text-primary)]">
            {estimatedElo} Elo
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
            <Cpu className="h-3.5 w-3.5" />
            <span>{t.adminExactAgreement}</span>
          </div>
          <div className="tabular-nums mt-1 font-mono text-2xl font-semibold text-[var(--text-primary)]">
            {accuracyPct}%
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
            <Activity className="h-3.5 w-3.5" />
            <span>{t.adminMacroF1}</span>
          </div>
          <div className="tabular-nums mt-1 font-mono text-2xl font-semibold text-[var(--text-primary)]">
            {macroF1}%
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
            <Database className="h-3.5 w-3.5" />
            <span>{t.adminDatasetSize}</span>
          </div>
          <div className="tabular-nums mt-1 font-mono text-2xl font-semibold text-[var(--text-primary)]">
            {art?.sample_counts.total ?? 0}
          </div>
        </div>
      </div>

      {/* Model Parameters + Stockfish Comparison */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Parameters & Hyperparameters */}
        <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] pb-2.5">
            <Sliders className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t.adminModelParams}
            </h2>
          </div>

          <div className="mt-3 divide-y divide-[var(--border-hairline)]/50 text-xs">
            <div className="flex items-center justify-between py-2">
              <span className="text-[var(--text-muted)]">Active Runtime Model</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]" dir="ltr">
                {data?.active_model.model_id ?? '—'} ({data?.active_model.version ?? '—'})
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[var(--text-muted)]">{t.adminStockfishComparison}</span>
              <span className="font-mono font-semibold text-[var(--accent)]" dir="ltr">
                {data?.reference_engine ?? 'Stockfish'}
              </span>
            </div>
            {art?.hyperparameters &&
              Object.entries(art.hyperparameters).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between py-2">
                  <span className="font-mono text-[var(--text-muted)]">{k}</span>
                  <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">
                    {String(v)}
                  </span>
                </div>
              ))}
            {art && (
              <div className="flex items-center justify-between py-2">
                <span className="text-[var(--text-muted)]">Split (Train / Val / Test)</span>
                <span className="tabular-nums font-mono text-[var(--text-primary)]">
                  {art.sample_counts.train} / {art.sample_counts.val} / {art.sample_counts.test}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Per-Class F1 Horizontal Bars */}
        <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-7">
          <h2 className="border-b border-[var(--border-hairline)] pb-2.5 text-sm font-semibold text-[var(--text-primary)]">
            {t.adminPerClassMetrics}
          </h2>

          <div className="mt-3 flex flex-col gap-2.5">
            {classLabels.map((label) => {
              const row = metrics?.per_class[label];
              if (!row) return null;
              const f1Pct = Math.round(row['f1-score'] * 100);
              return (
                <div key={label} className="grid grid-cols-[6.5rem_1fr_4rem_4rem] items-center gap-3 text-xs">
                  <span className="font-mono font-semibold text-[var(--text-primary)]" dir="ltr">
                    {label}
                  </span>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${f1Pct}%` }}
                    />
                  </div>
                  <span className="tabular-nums text-end font-mono font-semibold text-[var(--text-primary)]">
                    {f1Pct}%
                  </span>
                  <span className="tabular-nums text-end font-mono text-[var(--text-muted)]">
                    n={row.support}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Confusion Matrix */}
      {metrics && classLabels.length > 0 && (
        <section className="overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
            {t.adminConfusionMatrix}
          </h2>
          <table className="w-full border-collapse text-xs" dir="ltr">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="px-2 py-1.5 text-left font-mono">True \ Pred</th>
                {classLabels.map((lbl) => (
                  <th key={lbl} className="px-2 py-1.5 text-right font-mono">
                    {lbl}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]/40">
              {metrics.confusion_matrix.map((row, rIdx) => (
                <tr key={classLabels[rIdx]}>
                  <td className="px-2 py-1.5 font-mono font-semibold text-[var(--text-primary)]">
                    {classLabels[rIdx]}
                  </td>
                  {row.map((val, cIdx) => (
                    <td
                      key={cIdx}
                      className={`tabular-nums px-2 py-1.5 text-right font-mono ${
                        rIdx === cIdx && val > 0
                          ? 'bg-[var(--accent-soft)] font-bold text-[var(--accent)]'
                          : val > 0
                            ? 'text-amber-400'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {val}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Live Arena: Piran Model vs Stockfish (Max Level) */}
      <section className="flex flex-col gap-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Swords className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {t.arenaTitle}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t.arenaSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRunning || arenaMoves.length > 0}
              onClick={() => resetArena('white')}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-50 ${
                piranColor === 'white'
                  ? 'border-emerald-500/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
              }`}
            >
              {t.arenaPiranWhite}
            </button>
            <button
              type="button"
              disabled={isRunning || arenaMoves.length > 0}
              onClick={() => resetArena('black')}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-50 ${
                piranColor === 'black'
                  ? 'border-emerald-500/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
              }`}
            >
              {t.arenaPiranBlack}
            </button>

            <button
              type="button"
              disabled={isGameOver}
              onClick={() => setIsRunning((r) => !r)}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              {isRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {isRunning ? t.arenaPause : t.arenaStart}
            </button>

            <button
              type="button"
              onClick={() => resetArena(piranColor)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t.arenaReset}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <ChessBoardPanel
              fen={displayedFen}
              orientation={orientation}
              lastMoveUci={displayedLastUci}
              bestMoveUci={null}
              showBestMoveArrow={false}
              evaluation={displayedEval}
              isExploring={false}
              totalPlies={arenaMoves.length}
              selectedPlyIndex={viewPly}
              pieceSet={pieceSet}
              boardTheme={boardTheme}
              t={t}
              onSelectPly={(idx) =>
                setViewPly(Math.max(0, Math.min(arenaMoves.length, idx)))
              }
              onFlipBoard={() =>
                setOrientation((prev) => (prev === 'white' ? 'black' : 'white'))
              }
              onToggleBestMoveArrow={() => {}}
              onExploreMove={() => {}}
              onResetExploration={() => {}}
              onChangePieceSet={setPieceSet}
              onChangeBoardTheme={setBoardTheme}
            />
          </div>

          <div className="flex flex-col gap-3 lg:col-span-5">
            <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
              {stepMutation.isPending ? (
                <span className="inline-flex items-center gap-2 text-[var(--text-primary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                  {currentActor === 'piran_model' ? t.arenaPiranTurn : t.arenaStockfishTurn}
                </span>
              ) : isGameOver ? (
                <span className="font-semibold text-[var(--accent)]">{t.gameOverLabel}</span>
              ) : (
                <span className="text-[var(--text-secondary)]">
                  {currentActor === 'piran_model' ? t.arenaPiranWhite : 'Stockfish Max'} · Ply{' '}
                  {arenaMoves.length}
                </span>
              )}
            </div>

            {arenaError && (
              <div className="rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                {arenaError}
              </div>
            )}

            <div
              className="flex max-h-64 flex-wrap gap-1.5 overflow-y-auto rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 font-mono text-sm"
              dir="ltr"
            >
              {arenaMoves.length === 0 ? (
                <span className="text-[var(--text-muted)]">—</span>
              ) : (
                arenaMoves.map((m, idx) => {
                  const plyNum = idx + 1;
                  return (
                    <button
                      key={`${m.san}-${idx}`}
                      type="button"
                      onClick={() => setViewPly(plyNum)}
                      className={`rounded px-2 py-0.5 font-bold transition-colors ${
                        plyNum === viewPly
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]'
                      }`}
                    >
                      {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ` : ''}
                      {m.san}
                    </button>
                  );
                })
              )}
            </div>

            <button
              type="button"
              disabled={arenaMoves.length === 0 || reviewMutation.isPending}
              onClick={() => reviewMutation.mutate()}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t.analyzeInReview}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
