import { useMemo, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Navigation,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import type { BoardTheme, PieceSet } from '../stores/reviewStore';
import type { PlayerColor, WhiteEvaluation } from '../types/piran';
import { evalToWhiteBarPercent, formatWhiteEval } from '../utils/chessHelpers';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

const PIECE_SETS: PieceSet[] = ['maestro', 'cburnett', 'merida', 'alpha', 'staunty'];

const BOARD_PALETTES: Record<
  BoardTheme,
  { light: string; dark: string; lastLight: string; lastDark: string }
> = {
  piran: {
    light: '#ffffff',
    dark: '#386e6c',
    lastLight: '#d8eceb',
    lastDark: '#4f8c89',
  },
  classic: {
    light: '#ebecd0',
    dark: '#739552',
    lastLight: '#f5f682',
    lastDark: '#b9ca43',
  },
  walnut: {
    light: '#f0d9b5',
    dark: '#b58863',
    lastLight: '#f6ea7b',
    lastDark: '#dac34b',
  },
  slate: {
    light: '#dee3e6',
    dark: '#8ca2ad',
    lastLight: '#c7e3f5',
    lastDark: '#7aa7c2',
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

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const legalTargets = useMemo(() => {
    if (!selectedSquare) return new Set<string>();
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    return new Set(moves.map((m) => m.to));
  }, [chess, selectedSquare]);

  const orderedRanks = orientation === 'white' ? RANKS : [...RANKS].reverse();
  const orderedFiles = orientation === 'white' ? FILES : [...FILES].reverse();

  const lastFrom = lastMoveUci && lastMoveUci.length >= 4 ? lastMoveUci.slice(0, 2) : null;
  const lastTo = lastMoveUci && lastMoveUci.length >= 4 ? lastMoveUci.slice(2, 4) : null;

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
        nextChess.move({ from: selectedSquare, to: sq, promotion: 'q' });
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
        <div className="relative flex w-7 shrink-0 flex-col overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[#1f242c]">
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
                const isLast = sq === lastFrom || sq === lastTo;
                const isSelected = sq === selectedSquare;
                const isLegalTarget = legalTargets.has(sq);

                let squareBg = isLight ? palette.light : palette.dark;
                if (isLast) {
                  squareBg = isLight ? palette.lastLight : palette.lastDark;
                }
                if (isSelected) {
                  squareBg = '#6ee7b7';
                }

                const coordColor = isLight ? palette.dark : palette.light;

                return (
                  <button
                    key={sq}
                    type="button"
                    onClick={() => handleSquareClick(sq)}
                    aria-label={sq}
                    style={{ backgroundColor: squareBg }}
                    className="relative flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
                  >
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
                            ? 'h-[82%] w-[82%] border-4 border-emerald-600/50'
                            : 'h-3 w-3 bg-emerald-800/45'
                        }`}
                      />
                    )}

                    {/* SVG Piece */}
                    {piece && (
                      <img
                        src={`/pieces/${pieceSet}/${piece.color}${piece.type.toUpperCase()}.svg`}
                        alt={`${piece.color}${piece.type}`}
                        draggable={false}
                        className="pointer-events-none h-[84%] w-[84%] select-none object-contain"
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
              className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-[0_2px_3px_rgba(0,0,0,0.35)]"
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
                  <polygon points="0 0, 2.8 1.4, 0 2.8" fill="rgba(16, 185, 129, 0.9)" />
                </marker>
              </defs>
              <line
                x1={bestArrow.x1}
                y1={bestArrow.y1}
                x2={bestArrow.x2}
                y2={bestArrow.y2}
                stroke="rgba(16, 185, 129, 0.85)"
                strokeWidth="10"
                strokeLinecap="round"
                markerEnd="url(#piran-best-arrow)"
              />
            </svg>
          )}
        </div>
      </div>

      {/* Exploration Banner */}
      {isExploring && (
        <div className="flex items-center justify-between rounded-md border border-emerald-500/30 bg-[var(--accent-soft)] px-3 py-1.5 text-xs">
          <span className="font-medium text-[var(--accent)]">{t.exploringLine}</span>
          <button
            type="button"
            onClick={onResetExploration}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium text-[var(--accent)] hover:bg-emerald-500/10"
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
                ? 'border-emerald-500/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            <Navigation className="h-3.5 w-3.5" />
            {t.bestMoveArrow}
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
