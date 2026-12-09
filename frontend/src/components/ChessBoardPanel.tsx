import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Crown,
  Navigation,
  RefreshCw,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import { type BoardTheme, type PieceSet, useReviewStore } from '../stores/reviewStore';
import type { PlayerColor, WhiteEvaluation } from '../types/piran';
import { evalToWhiteBarPercent, formatWhiteEval } from '../utils/chessHelpers';
import {
  playCaptureSound,
  playCheckmateSound,
  playCheckSound,
  playMoveSound,
} from '../utils/soundEffects';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

const PIECE_SETS: PieceSet[] = ['maestro', 'cburnett', 'merida', 'alpha', 'staunty'];

const BOARD_PALETTES: Record<BoardTheme, { light: string; dark: string }> = {
  piran: {
    light: '#ffffff',
    dark: '#008080',
  },
  classic: {
    light: '#ebecd0',
    dark: '#739552',
  },
  walnut: {
    light: '#f0d9b5',
    dark: '#b58863',
  },
  slate: {
    light: '#dee3e6',
    dark: '#8ca2ad',
  },
};

interface ChessBoardPanelProps {
  fen: string;
  orientation: PlayerColor;
  lastMoveUci: string | null;
  bestMoveUci: string | null;
  showBestMoveArrow: boolean;
  evaluation: WhiteEvaluation;
  isExploring: boolean;
  totalPlies: number;
  selectedPlyIndex: number;
  pieceSet: PieceSet;
  boardTheme: BoardTheme;
  t: TranslationBundle;
  onSelectPly: (ply: number) => void;
  onFlipBoard: () => void;
  onToggleBestMoveArrow: () => void;
  onExploreMove: (nextFen: string) => void;
  onResetExploration: () => void;
  onChangePieceSet: (set: PieceSet) => void;
  onChangeBoardTheme: (theme: BoardTheme) => void;
}

function squareToCoords(
  square: string,
  orientation: PlayerColor,
): { x: number; y: number } | null {
  if (square.length < 2) return null;
  const fileIdx = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankIdx = RANKS.indexOf(square[1] as (typeof RANKS)[number]);
  if (fileIdx === -1 || rankIdx === -1) return null;

  const col = orientation === 'white' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'white' ? rankIdx : 7 - rankIdx;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

export function ChessBoardPanel({
  fen,
  orientation,
  lastMoveUci,
  bestMoveUci,
  showBestMoveArrow,
  evaluation,
  isExploring,
  totalPlies,
  selectedPlyIndex,
  pieceSet,
  boardTheme,
  t,
  onSelectPly,
  onFlipBoard,
  onToggleBestMoveArrow,
  onExploreMove,
  onResetExploration,
  onChangePieceSet,
  onChangeBoardTheme,
}: ChessBoardPanelProps) {
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [localMoveUci, setLocalMoveUci] = useState<string | null>(null);
  const { soundEnabled, toggleSound } = useReviewStore();
  const prevFenRef = useRef<string>(fen);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const isInCheck = chess.isCheck();
  const isCheckmate = chess.isCheckmate();

  // Locate the checked King's square for red glow/pulse effect
  const checkedKingSquare = useMemo(() => {
    if (!isInCheck) return null;
    const targetColor = chess.turn();
    for (const r of RANKS) {
      for (const f of FILES) {
        const sq = `${f}${r}` as Square;
        const p = chess.get(sq);
        if (p && p.type === 'k' && p.color === targetColor) {
          return sq;
        }
      }
    }
    return null;
  }, [chess, isInCheck]);

  // Play crisp Web Audio sound effects when the board position changes
  useEffect(() => {
    if (prevFenRef.current === fen) return;
    const prevFen = prevFenRef.current;
    prevFenRef.current = fen;
    if (!soundEnabled) return;

    if (isCheckmate) {
      playCheckmateSound();
      return;
    }
    if (isInCheck) {
      playCheckSound();
      return;
    }

    // Detect capture by counting pieces between prevFen and current board
    const countPieces = (fenStr: string) => {
      const boardPart = fenStr.split(' ')[0] ?? '';
      return boardPart.replace(/[^pnbrqkPNBRQK]/g, '').length;
    };
    if (countPieces(fen) < countPieces(prevFen)) {
      playCaptureSound();
    } else {
      playMoveSound();
    }
  }, [fen, isCheckmate, isInCheck, soundEnabled]);

  const legalTargets = useMemo(() => {
    if (!selectedSquare) return new Set<string>();
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    return new Set(moves.map((m) => m.to));
  }, [chess, selectedSquare]);

  const orderedRanks = orientation === 'white' ? RANKS : [...RANKS].reverse();
  const orderedFiles = orientation === 'white' ? FILES : [...FILES].reverse();

  const effectiveLastMoveUci = lastMoveUci ?? (isExploring ? localMoveUci : null);
  const lastFrom =
    effectiveLastMoveUci && effectiveLastMoveUci.length >= 4
      ? effectiveLastMoveUci.slice(0, 2)
      : null;
  const lastTo =
    effectiveLastMoveUci && effectiveLastMoveUci.length >= 4
      ? effectiveLastMoveUci.slice(2, 4)
      : null;

  const bestArrow = useMemo(() => {
    if (
      !showBestMoveArrow ||
      !bestMoveUci ||
      bestMoveUci.length < 4 ||
      bestMoveUci === lastMoveUci
    ) {
      return null;
    }
    const from = squareToCoords(bestMoveUci.slice(0, 2), orientation);
    const to = squareToCoords(bestMoveUci.slice(2, 4), orientation);
    if (!from || !to) return null;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return null;
    const startOffset = 14;
    const endOffset = 22;
    const ux = dx / len;
    const uy = dy / len;
    return {
      x1: from.x + ux * startOffset,
      y1: from.y + uy * startOffset,
      x2: to.x - ux * endOffset,
      y2: to.y - uy * endOffset,
    };
  }, [showBestMoveArrow, bestMoveUci, orientation]);

  const palette = BOARD_PALETTES[boardTheme];
  const whiteBarPct = evalToWhiteBarPercent(evaluation);
  const evalLabel = formatWhiteEval(evaluation);

  const handleSquareClick = (sq: Square) => {
    if (selectedSquare && legalTargets.has(sq)) {
      try {
        const nextChess = new Chess(chess.fen());
        const moved = nextChess.move({ from: selectedSquare, to: sq, promotion: 'q' });
        setLocalMoveUci(`${moved.from}${moved.to}${moved.promotion ?? ''}`);
        setSelectedSquare(null);
        onExploreMove(nextChess.fen());
        return;
      } catch {
        setSelectedSquare(null);
      }
    }

    const piece = chess.get(sq);
    if (piece && piece.color === chess.turn()) {
      setSelectedSquare(sq);
    } else {
      setSelectedSquare(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Board + Eval Bar (Always LTR for chess coordinates) */}
      <div className="flex items-stretch gap-2.5" dir="ltr">
        {/* Vertical Evaluation Bar */}
        <div className="relative flex w-7 shrink-0 flex-col overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[#232931]">
          <div
            className="mt-auto w-full bg-[#fffcfc] transition-all duration-300"
            style={{ height: `${whiteBarPct}%` }}
          />
          <span
            className={`tabular-nums pointer-events-none absolute inset-x-0 text-center text-[10px] font-semibold ${
              whiteBarPct >= 50 ? 'bottom-1 text-neutral-900' : 'top-1 text-neutral-100'
            }`}
          >
            {evalLabel}
          </span>
        </div>

        {/* 8x8 Chessboard */}
        <div className="relative aspect-square w-full max-w-[520px] select-none overflow-hidden rounded-lg border border-[var(--border-hairline)] shadow-sm">
          <div className="grid h-full w-full grid-cols-8 grid-rows-8">
            {orderedRanks.map((rank, rIdx) =>
              orderedFiles.map((file, fIdx) => {
                const sq = `${file}${rank}` as Square;
                const isLight = (rIdx + fIdx) % 2 === 0;
                const piece = chess.get(sq);
                const isLastFrom = sq === lastFrom;
                const isLastTo = sq === lastTo;
                const isSelected = sq === selectedSquare;
                const isLegalTarget = legalTargets.has(sq);

                let squareBg = isLight ? palette.light : palette.dark;
                if (isSelected) {
                  squareBg = '#fde047';
                }

                const coordColor = isLight ? palette.dark : palette.light;

                return (
                  <button
                    key={sq}
                    type="button"
                    onClick={() => handleSquareClick(sq)}
                    aria-label={sq}
                    style={{ backgroundColor: squareBg }}
                    className="relative flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
                  >
                    {/* Last move gold/yellow highlight: softer on origin square, stronger on destination */}
                    {(isLastFrom || isLastTo) && !isSelected && (
                      <span
                        className="pointer-events-none absolute inset-0 transition-opacity duration-150"
                        style={{
                          backgroundColor: isLastTo
                            ? 'rgba(250, 204, 21, 0.62)'
                            : 'rgba(250, 204, 21, 0.42)',
                        }}
                      />
                    )}

                    {/* Check / Checkmate crimson king glow */}
                    {sq === checkedKingSquare && (
                      <span
                        className={`pointer-events-none absolute inset-0 ${
                          isCheckmate ? 'animate-pulse' : ''
                        }`}
                        style={{
                          background:
                            'radial-gradient(circle, rgba(239,68,68,0.92) 0%, rgba(220,38,38,0.55) 55%, rgba(220,38,38,0) 78%)',
                        }}
                      />
                    )}
                    {/* Coordinates */}
                    {fIdx === 0 && (
                      <span
                        style={{ color: coordColor }}
                        className="pointer-events-none absolute left-1 top-0.5 text-[10px] font-semibold"
                      >
                        {rank}
                      </span>
                    )}
                    {rIdx === 7 && (
                      <span
                        style={{ color: coordColor }}
                        className="pointer-events-none absolute bottom-0.5 right-1 text-[10px] font-semibold"
                      >
                        {file}
                      </span>
                    )}

                    {/* Legal target dot */}
                    {isLegalTarget && (
                      <span
                        className={`pointer-events-none absolute rounded-full ${
                          piece
                            ? 'h-[82%] w-[82%] border-4 border-black/35'
                            : 'h-3 w-3 bg-black/25'
                        }`}
                      />
                    )}

                    {/* SVG Piece */}
                    {piece && (
                      <img
                        src={`/pieces/${pieceSet}/${piece.color}${piece.type.toUpperCase()}.svg`}
                        alt={`${piece.color}${piece.type}`}
                        draggable={false}
                        className="pointer-events-none relative z-10 h-[84%] w-[84%] select-none object-contain transition-transform duration-150 ease-out active:scale-95"
                      />
                    )}
                  </button>
                );
              }),
            )}
          </div>

          {/* Best Move Arrow Overlay */}
          {bestArrow && (
            <svg
              viewBox="0 0 800 800"
              className="pointer-events-none absolute inset-0 z-20 h-full w-full"
            >
              <defs>
                <marker
                  id="piran-best-arrow"
                  markerWidth="2.8"
                  markerHeight="2.8"
                  refX="1.4"
                  refY="1.4"
                  orient="auto"
                >
                  <polygon points="0 0, 2.8 1.4, 0 2.8" fill="#10b981" />
                </marker>
              </defs>
              <g opacity="0.88">
                <line
                  x1={bestArrow.x1}
                  y1={bestArrow.y1}
                  x2={bestArrow.x2}
                  y2={bestArrow.y2}
                  stroke="#10b981"
                  strokeWidth="10"
                  strokeLinecap="round"
                  markerEnd="url(#piran-best-arrow)"
                />
              </g>
            </svg>
          )}
        </div>
      </div>

      {/* Check / Checkmate Alert Banner */}
      {isCheckmate ? (
        <div className="flex items-center justify-between rounded-md border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-400">
          <span className="inline-flex items-center gap-2">
            <Crown className="h-4 w-4 text-rose-400" />
            <span>{t.checkmateAlert}</span>
          </span>
          <span className="text-[11px]">
            {chess.turn() === 'w' ? t.blackWins : t.whiteWins}
          </span>
        </div>
      ) : isInCheck ? (
        <div className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>{t.checkAlert}</span>
        </div>
      ) : null}

      {/* Exploration Banner */}
      {isExploring && (
        <div className="flex items-center justify-between rounded-md border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-1.5 text-xs">
          <span className="font-medium text-[var(--accent)]">{t.exploringLine}</span>
          <button
            type="button"
            onClick={onResetExploration}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium text-[var(--accent)] hover:bg-[var(--accent)]/15"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t.resetExploration}
          </button>
        </div>
      )}

      {/* Navigation & Board Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2">
        <div className="flex items-center gap-1" dir="ltr">
          <button
            type="button"
            onClick={() => onSelectPly(0)}
            disabled={selectedPlyIndex === 0}
            title={t.firstMove}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <ChevronsLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectPly(selectedPlyIndex - 1)}
            disabled={selectedPlyIndex === 0}
            title={t.previousMove}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="tabular-nums px-2 text-xs font-medium text-[var(--text-secondary)]">
            {selectedPlyIndex} / {totalPlies}
          </span>
          <button
            type="button"
            onClick={() => onSelectPly(selectedPlyIndex + 1)}
            disabled={selectedPlyIndex >= totalPlies}
            title={t.nextMove}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectPly(totalPlies)}
            disabled={selectedPlyIndex >= totalPlies}
            title={t.lastMove}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <ChevronsRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label={t.pieceSetLabel}
            value={pieceSet}
            onChange={(e) => onChangePieceSet(e.target.value as PieceSet)}
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
          >
            {PIECE_SETS.map((set) => (
              <option key={set} value={set}>
                {t.pieceSetLabel}: {set}
              </option>
            ))}
          </select>

          <select
            aria-label={t.boardThemeLabel}
            value={boardTheme}
            onChange={(e) => onChangeBoardTheme(e.target.value as BoardTheme)}
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
          >
            {(Object.keys(BOARD_PALETTES) as BoardTheme[]).map((themeKey) => (
              <option key={themeKey} value={themeKey}>
                {t.boardThemes[themeKey]}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onToggleBestMoveArrow}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              showBestMoveArrow
                ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            <Navigation className="h-3.5 w-3.5" />
            {t.bestMoveArrow}
          </button>
          <button
            type="button"
            onClick={toggleSound}
            title={soundEnabled ? t.soundOn : t.soundOff}
            aria-label={soundEnabled ? t.soundOn : t.soundOff}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-[var(--accent)]" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            )}
          </button>

          <button
            type="button"
            onClick={onFlipBoard}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t.flipBoard}
          </button>
        </div>
      </div>
    </div>
  );
}
