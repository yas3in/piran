import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock, Flag, Loader2, Play, RotateCcw, Shuffle, Sparkles } from 'lucide-react';
import { piranApi } from '../api/client';
import {
  COACHES,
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

interface LiveMoveEntry {
  san: string;
  uci: string;
  fenAfter: string;
  evaluation: WhiteEvaluation;
}

type ColorPreference = PlayerColor | 'random';
type TimeControlId = 'unlimited' | '1+0' | '3+0' | '3+2' | '5+0' | '10+0' | '15+10';

interface TimeControlOption {
  id: TimeControlId;
  initialSec: number | null;
  incrementSec: number;
}

interface GameResult {
  reason: 'checkmate' | 'draw' | 'resign' | 'timeout';
  winner: PlayerColor | 'draw';
}

const TIME_CONTROLS: TimeControlOption[] = [
  { id: 'unlimited', initialSec: null, incrementSec: 0 },
  { id: '1+0', initialSec: 60, incrementSec: 0 },
  { id: '3+0', initialSec: 180, incrementSec: 0 },
  { id: '3+2', initialSec: 180, incrementSec: 2 },
  { id: '5+0', initialSec: 300, incrementSec: 0 },
  { id: '10+0', initialSec: 600, incrementSec: 0 },
  { id: '15+10', initialSec: 900, incrementSec: 10 },
];

function formatClockMs(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 10_000) {
    return `${(clamped / 1000).toFixed(1)}s`;
  }
  const totalSec = Math.ceil(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const INITIAL_FEN = new Chess().fen();
const INITIAL_EVAL: WhiteEvaluation = { type: 'centipawns', value: 0 };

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

  const [inMatch, setInMatch] = useState(false);
  const [colorPreference, setColorPreference] = useState<ColorPreference>('white');
  const [playerColor, setPlayerColor] = useState<PlayerColor>('white');
  const [orientation, setOrientation] = useState<PlayerColor>('white');
  const [timeControlId, setTimeControlId] = useState<TimeControlId>('unlimited');
  const [whiteTimeMs, setWhiteTimeMs] = useState<number>(0);
  const [blackTimeMs, setBlackTimeMs] = useState<number>(0);
  const [moves, setMoves] = useState<LiveMoveEntry[]>([]);
  const [viewPlyIndex, setViewPlyIndex] = useState<number>(0);
  const [lastBotMoveSan, setLastBotMoveSan] = useState<string | null>(null);
  const [isCheck, setIsCheck] = useState(false);
  const [isCheckmate, setIsCheckmate] = useState(false);
  const [isGameOver, setIsGameOver] = useState(false);
  const [gameResult, setGameResult] = useState<GameResult | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [botError, setBotError] = useState<string | null>(null);

  const matchSessionRef = useRef(0);
  const lastTickRef = useRef<number>(Date.now());

  const coach = getCoachById(selectedCoachId);
  const activeTimeControl = useMemo(
    () => TIME_CONTROLS.find((tc) => tc.id === timeControlId) ?? TIME_CONTROLS[0]!,
    [timeControlId],
  );

  const latestFen = moves.length > 0 ? moves[moves.length - 1]!.fenAfter : INITIAL_FEN;
  const activeTurn: PlayerColor = useMemo(
    () => (new Chess(latestFen).turn() === 'w' ? 'white' : 'black'),
    [latestFen],
  );
  const viewedEntry = viewPlyIndex > 0 ? moves[viewPlyIndex - 1] ?? null : null;
  const displayedFen = viewedEntry ? viewedEntry.fenAfter : INITIAL_FEN;
  const displayedLastMoveUci = viewedEntry ? viewedEntry.uci : null;
  const displayedEval = viewedEntry ? viewedEntry.evaluation : INITIAL_EVAL;

  const botMutation = useMutation({
    mutationFn: async ({
      targetFen,
      elo,
      usePiranEngine,
      sessionId,
    }: {
      targetFen: string;
      elo: number;
      usePiranEngine: boolean;
      sessionId: number;
    }) => {
      const res = await piranApi.playBotMove(targetFen, elo, usePiranEngine);
      return { res, sessionId };
    },
    onSuccess: ({ res, sessionId }) => {
      if (sessionId !== matchSessionRef.current) return;
      setMoves((prev) => {
        const next = [
          ...prev,
          {
            san: res.move_san,
            uci: res.move_uci,
            fenAfter: res.fen_after,
            evaluation: res.white_evaluation,
          },
        ];
        setViewPlyIndex(next.length);
        return next;
      });
      setLastBotMoveSan(res.move_san);
      setIsCheck(res.is_check);
      setIsCheckmate(res.is_checkmate);
      setIsGameOver(res.is_game_over);

      if (res.is_game_over) {
        if (res.is_checkmate) {
          const afterChess = new Chess(res.fen_after);
          const loser: PlayerColor = afterChess.turn() === 'w' ? 'white' : 'black';
          setGameResult({
            reason: 'checkmate',
            winner: loser === 'white' ? 'black' : 'white',
          });
        } else {
          setGameResult({ reason: 'draw', winner: 'draw' });
        }
      } else if (activeTimeControl.initialSec !== null && activeTimeControl.incrementSec > 0) {
        const incMs = activeTimeControl.incrementSec * 1000;
        const botSide: PlayerColor = playerColor === 'white' ? 'black' : 'white';
        if (botSide === 'white') {
          setWhiteTimeMs((prev) => prev + incMs);
        } else {
          setBlackTimeMs((prev) => prev + incMs);
        }
      }
      setBotError(null);
    },
    onError: (err: Error) => {
      setBotError(err.message);
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async () => {
      const game = new Chess();
      for (const m of moves) {
        game.move(m.san);
      }
      game.header(
        'White',
        playerColor === 'white' ? 'You' : `${coach.name.en} (${coach.elo})`,
        'Black',
        playerColor === 'black' ? 'You' : `${coach.name.en} (${coach.elo})`,
      );
      if (gameResult) {
        if (gameResult.winner === 'white') game.header('Result', '1-0');
        else if (gameResult.winner === 'black') game.header('Result', '0-1');
        else game.header('Result', '1/2-1/2');
      }
      const created = await piranApi.createGame(game.pgn());
      const started = await piranApi.startAnalysis(created.game_id, analysisLevel);
      return { gameId: created.game_id, jobId: started.job_id };
    },
    onSuccess: async ({ gameId, jobId }) => {
      await queryClient.invalidateQueries({ queryKey: ['games'] });
      openGame(gameId, jobId);
    },
  });

  useEffect(() => {
    if (!inMatch || isGameOver || activeTimeControl.initialSec === null) return;
    lastTickRef.current = Date.now();

    const interval = window.setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastTickRef.current;
      lastTickRef.current = now;

      if (activeTurn === 'white') {
        setWhiteTimeMs((prev) => {
          const next = prev - elapsed;
          if (next <= 0) {
            matchSessionRef.current += 1;
            setIsGameOver(true);
            setGameResult({ reason: 'timeout', winner: 'black' });
            return 0;
          }
          return next;
        });
      } else {
        setBlackTimeMs((prev) => {
          const next = prev - elapsed;
          if (next <= 0) {
            matchSessionRef.current += 1;
            setIsGameOver(true);
            setGameResult({ reason: 'timeout', winner: 'white' });
            return 0;
          }
          return next;
        });
      }
    }, 100);

    return () => window.clearInterval(interval);
  }, [inMatch, isGameOver, activeTurn, activeTimeControl.initialSec]);

  useEffect(() => {
    if (!confirmResign) return;
    const timer = window.setTimeout(() => setConfirmResign(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmResign]);

  const startMatch = useCallback(() => {
    const resolvedColor: PlayerColor =
      colorPreference === 'random'
        ? Math.random() < 0.5
          ? 'white'
          : 'black'
        : colorPreference;

    const sessionId = matchSessionRef.current + 1;
    matchSessionRef.current = sessionId;

    const initialMs = (activeTimeControl.initialSec ?? 0) * 1000;
    setWhiteTimeMs(initialMs);
    setBlackTimeMs(initialMs);
    lastTickRef.current = Date.now();

    setPlayerColor(resolvedColor);
    setOrientation(resolvedColor);
    setMoves([]);
    setViewPlyIndex(0);
    setLastBotMoveSan(null);
    setIsCheck(false);
    setIsCheckmate(false);
    setIsGameOver(false);
    setGameResult(null);
    setConfirmResign(false);
    setBotError(null);
    setInMatch(true);

    if (resolvedColor === 'black') {
      botMutation.mutate({
        targetFen: INITIAL_FEN,
        elo: coach.elo,
        usePiranEngine: Boolean(coach.usesPiranEngine),
        sessionId,
      });
    }
  }, [colorPreference, activeTimeControl.initialSec, coach.elo, coach.usesPiranEngine, botMutation]);

  const handleResign = useCallback(() => {
    if (!inMatch || isGameOver) return;
    if (!confirmResign) {
      setConfirmResign(true);
      return;
    }
    matchSessionRef.current += 1;
    setConfirmResign(false);
    setIsGameOver(true);
    setGameResult({
      reason: 'resign',
      winner: playerColor === 'white' ? 'black' : 'white',
    });
  }, [inMatch, isGameOver, confirmResign, playerColor]);

  const handlePlayerMove = (nextFen: string) => {
    if (!inMatch || isGameOver || isCheckmate || botMutation.isPending || viewPlyIndex !== moves.length) return;

    const prevChess = new Chess(latestFen);
    if (prevChess.isGameOver() || prevChess.isCheckmate()) return;
    const turnNow: PlayerColor = prevChess.turn() === 'w' ? 'white' : 'black';
    if (turnNow !== playerColor) return;

    const legal = prevChess.moves({ verbose: true });
    const played = legal.find((m) => {
      const probe = new Chess(latestFen);
      probe.move(m);
      return probe.fen() === nextFen;
    });
    if (!played) return;

    const afterChess = new Chess(nextFen);
    const currentEval = moves.length > 0 ? moves[moves.length - 1]!.evaluation : INITIAL_EVAL;

    setMoves((prev) => {
      const next = [
        ...prev,
        {
          san: played.san,
          uci: `${played.from}${played.to}${played.promotion ?? ''}`,
          fenAfter: nextFen,
          evaluation: currentEval,
        },
      ];
      setViewPlyIndex(next.length);
      return next;
    });

    const mate = afterChess.isCheckmate();
    const over = afterChess.isGameOver();
    setIsCheck(afterChess.isCheck());
    setIsCheckmate(mate);
    setIsGameOver(over);
    setBotError(null);

    if (over) {
      if (mate) {
        setGameResult({ reason: 'checkmate', winner: playerColor });
      } else {
        setGameResult({ reason: 'draw', winner: 'draw' });
      }
      return;
    }

    if (activeTimeControl.initialSec !== null && activeTimeControl.incrementSec > 0) {
      const incMs = activeTimeControl.incrementSec * 1000;
      if (playerColor === 'white') {
        setWhiteTimeMs((prev) => prev + incMs);
      } else {
        setBlackTimeMs((prev) => prev + incMs);
      }
    }

    botMutation.mutate({
      targetFen: nextFen,
      elo: coach.elo,
      usePiranEngine: Boolean(coach.usesPiranEngine),
      sessionId: matchSessionRef.current,
    });
  };

  const liveCommentary = useMemo(
    () =>
      generateLiveMoveCommentary(
        selectedCoachId,
        lastBotMoveSan,
        displayedEval,
        isCheck,
        isCheckmate,
        locale,
      ),
    [selectedCoachId, lastBotMoveSan, displayedEval, isCheck, isCheckmate, locale],
  );

  // Step 1: Pre-Match Opponent Selection Lobby
  if (!inMatch) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t.playTitle}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.selectOpponentPrompt}</p>
        </div>

        {/* Section 1: Coaches & Piran AI */}
        <div className="space-y-2.5">
          <h2 className="text-sm font-bold tracking-wide text-[var(--text-primary)]">
            {t.coachesSectionTitle}
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {COACHES.filter((c) => c.category === 'coach').map((c) => {
              const isSelected = c.id === selectedCoachId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCoachId(c.id)}
                  className={`flex items-center gap-3.5 rounded-lg p-3.5 text-start transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-soft)] shadow-xs'
                      : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <img
                    src={c.avatar}
                    alt={c.name[locale]}
                    className="h-14 w-14 shrink-0 rounded-full bg-white object-cover shadow-xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {c.name[locale]}
                      </span>
                      <span className="tabular-nums shrink-0 rounded bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--accent)]">
                        {c.elo} Elo
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">{c.title[locale]}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 2: World Top 10 Grandmasters */}
        <div className="space-y-2.5">
          <h2 className="text-sm font-bold tracking-wide text-[#76453B] dark:text-[#B19470]">
            {t.grandmastersSectionTitle}
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {COACHES.filter((c) => c.category === 'grandmaster').map((c) => {
              const isSelected = c.id === selectedCoachId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCoachId(c.id)}
                  className={`flex items-center gap-3.5 rounded-lg p-3.5 text-start transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-soft)] shadow-xs'
                      : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <img
                    src={c.avatar}
                    alt={c.name[locale]}
                    className="h-14 w-14 shrink-0 rounded-full bg-[#232931] object-cover shadow-xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {c.name[locale]}
                      </span>
                      <span className="tabular-nums shrink-0 rounded bg-[#76453B]/15 px-2 py-0.5 font-mono text-xs font-semibold text-[#76453B] dark:bg-[#B19470]/20 dark:text-[#B19470]">
                        {c.elo} Elo
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">{c.title[locale]}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Color, Time Control & Start Match Card */}
        <div className="flex flex-col gap-4 rounded-lg bg-[var(--bg-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src={coach.avatar}
                alt={coach.name[locale]}
                className="h-12 w-12 rounded-full bg-white object-cover shadow-xs"
              />
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {coach.name[locale]} · <span className="font-mono text-[var(--accent)]">{coach.elo} Elo</span>
                </div>
                <div className="text-xs text-[var(--text-muted)]">{coach.title[locale]}</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setColorPreference('white')}
                className={`rounded-md px-3.5 py-2 text-xs font-medium ${
                  colorPreference === 'white'
                    ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:opacity-85'
                }`}
              >
                {t.playAsWhite}
              </button>
              <button
                type="button"
                onClick={() => setColorPreference('black')}
                className={`rounded-md px-3.5 py-2 text-xs font-medium ${
                  colorPreference === 'black'
                    ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:opacity-85'
                }`}
              >
                {t.playAsBlack}
              </button>
              <button
                type="button"
                onClick={() => setColorPreference('random')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium ${
                  colorPreference === 'random'
                    ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:opacity-85'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" />
                {t.playAsRandom}
              </button>
              <button
                type="button"
                onClick={startMatch}
                className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5" />
                {t.startMatch}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
              {t.timeControlLabel}:
            </span>
            {TIME_CONTROLS.map((tc) => {
              const isSelected = tc.id === timeControlId;
              const label =
                tc.initialSec === null
                  ? t.unlimitedTime
                  : tc.incrementSec > 0
                    ? tc.id
                    : `${tc.initialSec / 60} ${t.minutesShort}`;
              return (
                <button
                  key={tc.id}
                  type="button"
                  onClick={() => setTimeControlId(tc.id)}
                  className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:opacity-85'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Step 2: Active Match View
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-5">
      {/* Compact Match Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--bg-surface)] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setInMatch(false)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:opacity-85"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.changeOpponent}
          </button>
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {coach.name[locale]} ({coach.elo} Elo)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isGameOver}
            onClick={handleResign}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
              confirmResign
                ? 'bg-rose-500 text-white'
                : 'bg-rose-500/12 text-rose-400 hover:bg-rose-500/20'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            {confirmResign ? t.confirmResign : t.resign}
          </button>

          <button
            type="button"
            onClick={startMatch}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t.newGame}
          </button>
        </div>
      </div>

      {/* Main Play Area */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ChessBoardPanel
            fen={displayedFen}
            orientation={orientation}
            lastMoveUci={displayedLastMoveUci}
            bestMoveUci={null}
            showBestMoveArrow={false}
            evaluation={displayedEval}
            isExploring={false}
            totalPlies={moves.length}
            selectedPlyIndex={viewPlyIndex}
            pieceSet={pieceSet}
            boardTheme={boardTheme}
            allowMoveColor={
              inMatch && !isGameOver && !botMutation.isPending && viewPlyIndex === moves.length
                ? playerColor
                : 'none'
            }
            t={t}
            onSelectPly={(idx) =>
              setViewPlyIndex(Math.max(0, Math.min(moves.length, idx)))
            }
            onFlipBoard={() =>
              setOrientation((prev) => (prev === 'white' ? 'black' : 'white'))
            }
            onToggleBestMoveArrow={() => {}}
            onExploreMove={handlePlayerMove}
            onResetExploration={() => setViewPlyIndex(moves.length)}
            onChangePieceSet={setPieceSet}
            onChangeBoardTheme={setBoardTheme}
          />
        </div>

        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Clocks Bar (when timed match) */}
          {activeTimeControl.initialSec !== null && (
            <div className="grid grid-cols-2 gap-3">
              {(['white', 'black'] as const).map((side) => {
                const isTurn = !isGameOver && activeTurn === side;
                const ms = side === 'white' ? whiteTimeMs : blackTimeMs;
                const isLow = ms <= 20_000;
                const isPlayerSide = side === playerColor;
                return (
                  <div
                    key={side}
                    className={`flex items-center justify-between rounded-lg px-3.5 py-2.5 transition-colors ${
                      isTurn
                        ? isLow
                          ? 'bg-rose-500/15'
                          : 'bg-[var(--accent-soft)]'
                        : 'bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-3 w-3 rounded-full ${
                          side === 'white'
                            ? 'bg-[#F8FAE5] shadow-xs'
                            : 'bg-[#1b2026]'
                        }`}
                      />
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {isPlayerSide ? t.youLabel : coach.name[locale]}
                      </span>
                    </div>
                    <span
                      dir="ltr"
                      className={`tabular-nums font-mono text-base font-bold ${
                        isLow && isTurn
                          ? 'text-rose-400'
                          : isTurn
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {formatClockMs(ms)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Game Result Banner */}
          {gameResult && (
            <div className="rounded-lg bg-emerald-500/15 px-4 py-2.5 text-center text-xs font-semibold text-emerald-400">
              {gameResult.reason === 'resign' && (
                <>
                  {t.resignedMessage} ·{' '}
                  {gameResult.winner === 'white' ? t.whiteWon : t.blackWon}
                </>
              )}
              {gameResult.reason === 'timeout' && (
                <>
                  {t.timeoutMessage} ·{' '}
                  {gameResult.winner === 'white' ? t.whiteWon : t.blackWon}
                </>
              )}
              {gameResult.reason === 'checkmate' && (
                <>{gameResult.winner === 'white' ? t.whiteWins : t.blackWins}</>
              )}
              {gameResult.reason === 'draw' && <>{t.drawMessage}</>}
            </div>
          )}

          {/* Live Coach Bubble */}
          <div className="rounded-lg bg-[var(--bg-surface)] p-4">
            <div className="flex items-start gap-3">
              <img
                src={coach.avatar}
                alt={coach.name[locale]}
                className="h-14 w-14 shrink-0 rounded-full bg-white object-cover shadow-xs"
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

                <div className="mt-2.5 rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)]">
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
                  <div className="mt-2 rounded bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-400">
                    {botError}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Live Move List + Analyze Button */}
          <div className="flex flex-col rounded-lg bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between pb-2.5">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {t.moveListTitle}
              </h3>
              {isGameOver && (
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-500">
                  {t.gameOverLabel}
                </span>
              )}
            </div>

            <div
              className="mt-3 flex max-h-60 flex-wrap gap-1.5 overflow-y-auto font-mono text-sm"
              dir="ltr"
            >
              {moves.length === 0 ? (
                <span className="text-[var(--text-muted)]">—</span>
              ) : (
                moves.map((m, idx) => {
                  const plyNum = idx + 1;
                  const isActive = plyNum === viewPlyIndex;
                  return (
                    <button
                      key={`${m.san}-${idx}`}
                      type="button"
                      onClick={() => setViewPlyIndex(plyNum)}
                      className={`rounded px-2.5 py-1 font-bold transition-colors ${
                        isActive
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]'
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
              disabled={moves.length === 0 || reviewMutation.isPending}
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
