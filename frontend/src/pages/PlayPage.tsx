import { useCallback, useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { piranApi } from '../api/client';
import {
  COACHES,
  type CoachId,
  generateLiveMoveCommentary,
  getCoachById,
} from '../coaches/coaches';
import { ChessBoardPanel } from '../components/ChessBoardPanel';
import type { TranslationBundle } from '../i18n/translations';
import { useReviewStore } from '../stores/reviewStore';
import type { PlayerColor, WhiteEvaluation } from '../types/piran';

interface PlayPageProps {
  t: TranslationBundle;
}

export function PlayPage({ t }: PlayPageProps) {
  const queryClient = useQueryClient();
  const {
    locale,
    pieceSet,
    boardTheme,
    selectedCoachId,
    analysisLevel,
    setPieceSet,
    setBoardTheme,
    setSelectedCoachId,
    openGame,
  } = useReviewStore();

  const [playerColor, setPlayerColor] = useState<PlayerColor>('white');
  const [orientation, setOrientation] = useState<PlayerColor>('white');
  const [fen, setFen] = useState<string>(new Chess().fen());
  const [movesSan, setMovesSan] = useState<string[]>([]);
  const [lastMoveUci, setLastMoveUci] = useState<string | null>(null);
  const [lastBotMoveSan, setLastBotMoveSan] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<WhiteEvaluation>({
    type: 'centipawns',
    value: 0,
  });
  const [isCheck, setIsCheck] = useState(false);
  const [isCheckmate, setIsCheckmate] = useState(false);
  const [isGameOver, setIsGameOver] = useState(false);
  const [botError, setBotError] = useState<string | null>(null);

  const coach = getCoachById(selectedCoachId);

  const botMutation = useMutation({
    mutationFn: ({ targetFen, elo }: { targetFen: string; elo: number }) =>
      piranApi.playBotMove(targetFen, elo),
    onSuccess: (res) => {
      setFen(res.fen_after);
      setMovesSan((prev) => [...prev, res.move_san]);
      setLastMoveUci(res.move_uci);
      setLastBotMoveSan(res.move_san);
      setEvaluation(res.white_evaluation);
      setIsCheck(res.is_check);
      setIsCheckmate(res.is_checkmate);
      setIsGameOver(res.is_game_over);
      setBotError(null);
    },
    onError: (err: Error) => {
      setBotError(err.message);
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async () => {
      const game = new Chess();
      for (const san of movesSan) {
        game.move(san);
      }
      game.header(
        'White',
        playerColor === 'white' ? 'You' : `${coach.name.en} (${coach.elo})`,
        'Black',
        playerColor === 'black' ? 'You' : `${coach.name.en} (${coach.elo})`,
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

  const startNewGame = useCallback(
    (color: PlayerColor, coachId: CoachId = selectedCoachId) => {
      const startFen = new Chess().fen();
      setPlayerColor(color);
      setOrientation(color);
      setFen(startFen);
      setMovesSan([]);
      setLastMoveUci(null);
      setLastBotMoveSan(null);
      setEvaluation({ type: 'centipawns', value: 0 });
      setIsCheck(false);
      setIsCheckmate(false);
      setIsGameOver(false);
      setBotError(null);

      if (color === 'black') {
        const nextCoach = getCoachById(coachId);
        botMutation.mutate({ targetFen: startFen, elo: nextCoach.elo });
      }
    },
    [selectedCoachId, botMutation],
  );

  // When user plays a move on the board
  const handlePlayerMove = (nextFen: string) => {
    if (isGameOver || botMutation.isPending) return;

    const prevChess = new Chess(fen);
    const turnNow: PlayerColor = prevChess.turn() === 'w' ? 'white' : 'black';
    if (turnNow !== playerColor) return;

    // Identify played SAN by checking legal moves leading to nextFen
    const legal = prevChess.moves({ verbose: true });
    const played = legal.find((m) => {
      const probe = new Chess(fen);
      probe.move(m);
      return probe.fen() === nextFen;
    });
    if (!played) return;

    const afterChess = new Chess(nextFen);
    setFen(nextFen);
    setMovesSan((prev) => [...prev, played.san]);
    setLastMoveUci(`${played.from}${played.to}${played.promotion ?? ''}`);
    setIsCheck(afterChess.isCheck());
    setIsCheckmate(afterChess.isCheckmate());
    const over = afterChess.isGameOver();
    setIsGameOver(over);
    setBotError(null);

    if (!over) {
      botMutation.mutate({ targetFen: nextFen, elo: coach.elo });
    }
  };

  useEffect(() => {
    // Keep board orientation aligned if user changes color via buttons
  }, [playerColor]);

  const liveCommentary = useMemo(
    () =>
      generateLiveMoveCommentary(
        selectedCoachId,
        lastBotMoveSan,
        evaluation,
        isCheck,
        isCheckmate,
        locale,
      ),
    [selectedCoachId, lastBotMoveSan, evaluation, isCheck, isCheckmate, locale],
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t.playTitle}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.playSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => startNewGame('white')}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
              playerColor === 'white'
                ? 'border-emerald-500/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            {t.playAsWhite}
          </button>
          <button
            type="button"
            onClick={() => startNewGame('black')}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
              playerColor === 'black'
                ? 'border-emerald-500/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            {t.playAsBlack}
          </button>
          <button
            type="button"
            onClick={() => startNewGame(playerColor)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t.newGame}
          </button>
        </div>
      </div>

      {/* Coach Roster Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {COACHES.map((c) => {
          const isSelected = c.id === selectedCoachId;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setSelectedCoachId(c.id);
                startNewGame(playerColor, c.id);
              }}
              className={`flex items-center gap-2.5 rounded-lg border p-2.5 text-start transition-colors ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <img
                src={c.avatar}
                alt={c.name[locale]}
                className="h-11 w-11 shrink-0 rounded-full border border-[var(--border-hairline)] bg-white object-cover"
              />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {c.name[locale]}
                </div>
                <div className="tabular-nums font-mono text-[11px] font-medium text-[var(--accent)]">
                  {c.elo} Elo
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Play Area */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ChessBoardPanel
            fen={fen}
            orientation={orientation}
            lastMoveUci={lastMoveUci}
            bestMoveUci={null}
            showBestMoveArrow={false}
            evaluation={evaluation}
            isExploring={false}
            totalPlies={movesSan.length}
            selectedPlyIndex={movesSan.length}
            pieceSet={pieceSet}
            boardTheme={boardTheme}
            t={t}
            onSelectPly={() => {}}
            onFlipBoard={() =>
              setOrientation((prev) => (prev === 'white' ? 'black' : 'white'))
            }
            onToggleBestMoveArrow={() => {}}
            onExploreMove={handlePlayerMove}
            onResetExploration={() => {}}
            onChangePieceSet={setPieceSet}
            onChangeBoardTheme={setBoardTheme}
          />
        </div>

        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Live Coach Bubble */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-start gap-3">
              <img
                src={coach.avatar}
                alt={coach.name[locale]}
                className="h-14 w-14 shrink-0 rounded-full border-2 border-[var(--accent)]/60 bg-white object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {coach.name[locale]}
                  </span>
                  <span className="tabular-nums rounded bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)]">
                    {coach.elo} Elo
                  </span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">{coach.title[locale]}</div>

                <div className="mt-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)]">
                  {botMutation.isPending ? (
                    <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                      {t.coachThinking}
                    </span>
                  ) : (
                    liveCommentary
                  )}
                </div>

                {botError && (
                  <div className="mt-2 rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-400">
                    {botError}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Live Move List + Analyze Button */}
          <div className="flex flex-col rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                {t.moveListTitle}
              </h3>
              {isGameOver && (
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-500">
                  {t.gameOverLabel}
                </span>
              )}
            </div>

            <div className="mt-2 flex max-h-56 flex-wrap gap-1.5 overflow-y-auto font-mono text-xs" dir="ltr">
              {movesSan.length === 0 ? (
                <span className="text-[var(--text-muted)]">—</span>
              ) : (
                movesSan.map((san, idx) => (
                  <span
                    key={`${san}-${idx}`}
                    className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--text-primary)]"
                  >
                    {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ` : ''}
                    {san}
                  </span>
                ))
              )}
            </div>

            <button
              type="button"
              disabled={movesSan.length === 0 || reviewMutation.isPending}
              onClick={() => reviewMutation.mutate()}
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {reviewMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {t.analyzeInReview}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
