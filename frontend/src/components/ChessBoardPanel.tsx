import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Crown,
  Flag,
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
  playCastleSound,
  playCheckmateSound,
  playCheckSound,
  playMoveSound,
  unlockAudioContext,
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
  allowMoveColor?: PlayerColor | 'both' | 'none';
  showCheckBanner?: boolean;
  t: TranslationBundle;
  onSelectPly: (ply: number) => void;
  onFlipBoard: () => void;
  onToggleBestMoveArrow: () => void;
  onExploreMove: (nextFen: string) => void;
  onResetExploration: () => void;
  onChangePieceSet: (set: PieceSet) => void;
  onChangeBoardTheme: (theme: BoardTheme) => void;
}

interface DragSession {
  fromSq: Square;
  pieceColor: 'w' | 'b';
  pieceType: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  squareSize: number;
  isDragging: boolean;
  hoverSq: Square | null;
  wasAlreadySelected: boolean;
}

function countBoardPieces(fenStr: string): number {
  const boardPart = fenStr.split(' ')[0] ?? '';
  return boardPart.replace(/[^pnbrqkPNBRQK]/g, '').length;
}

function findKingCoords(fenStr: string, kingChar: 'K' | 'k'): { file: number; rank: number } | null {
  const rows = (fenStr.split(' ')[0] ?? '').split('/');
  for (let r = 0; r < rows.length; r += 1) {
    let f = 0;
    for (const ch of rows[r]!) {
      if (ch >= '1' && ch <= '8') {
        f += Number(ch);
      } else {
        if (ch === kingChar) return { file: f, rank: r };
        f += 1;
      }
    }
  }
  return null;
}

function isCastlingTransition(prevFen: string, nextFen: string): boolean {
  for (const kingChar of ['K', 'k'] as const) {
    const a = findKingCoords(prevFen, kingChar);
    const b = findKingCoords(nextFen, kingChar);
    if (a && b && a.rank === b.rank && Math.abs(b.file - a.file) === 2) {
      return true;
    }
  }
  return false;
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

export function CheckStatusBanner({
  isCheckmate,
  isInCheck,
  winnerSide,
  t,
}: {
  isCheckmate: boolean;
  isInCheck: boolean;
  winnerSide: PlayerColor;
  t: TranslationBundle;
}) {
  if (isCheckmate) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-500/15 px-4 py-2.5 text-sm font-semibold text-rose-400">
        <span className="inline-flex items-center gap-2">
          <Crown className="h-4 w-4 text-rose-400" />
          <span>{t.checkmateAlert}</span>
        </span>
        <span className="inline-flex items-center gap-2 text-xs font-bold">
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white">
            <Flag className="h-2.5 w-2.5 fill-current" />
          </span>
          {winnerSide === 'white' ? t.whiteWins : t.blackWins}
        </span>
      </div>
    );
  }
  if (isInCheck) {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-amber-500/15 px-4 py-2 text-sm font-semibold text-amber-400">
        <AlertTriangle className="h-4 w-4" />
        <span>{t.checkAlert}</span>
      </div>
    );
  }
  return null;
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
  allowMoveColor = 'both',
  showCheckBanner = true,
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
  const [dragState, setDragState] = useState<DragSession | null>(null);
  const { soundEnabled, toggleSound } = useReviewStore();
  const prevFenRef = useRef<string>(fen);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const isInCheck = chess.isCheck();
  const isCheckmate = chess.isCheckmate();

  // Locate checked King and both Kings on checkmate for green/red flags
  const { checkedKingSquare, winnerKingSquare, loserKingSquare } = useMemo(() => {
    let checked: Square | null = null;
    let winnerKing: Square | null = null;
    let loserKing: Square | null = null;
    if (!isInCheck && !isCheckmate) {
      return {
        checkedKingSquare: checked,
        winnerKingSquare: winnerKing,
        loserKingSquare: loserKing,
      };
    }
    const loserColor = chess.turn();
    for (const r of RANKS) {
      for (const f of FILES) {
        const sq = `${f}${r}` as Square;
        const p = chess.get(sq);
        if (p && p.type === 'k') {
          if (p.color === loserColor) {
            if (isInCheck) checked = sq;
            if (isCheckmate) loserKing = sq;
          } else if (isCheckmate) {
            winnerKing = sq;
          }
        }
      }
    }
    return {
      checkedKingSquare: checked,
      winnerKingSquare: winnerKing,
      loserKingSquare: loserKing,
    };
  }, [chess, isInCheck, isCheckmate]);

  // Play acoustic wooden board sound effects when the board position changes
  useEffect(() => {
    setSelectedSquare(null);
    dragRef.current = null;
    setDragState(null);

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

    if (countBoardPieces(fen) < countBoardPieces(prevFen)) {
      playCaptureSound();
    } else if (isCastlingTransition(prevFen, fen)) {
      playCastleSound();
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

  const canMoveSide = useCallback(
    (pieceColor: 'w' | 'b') => {
      if (allowMoveColor === 'none') return false;
      if (pieceColor !== chess.turn()) return false;
      if (allowMoveColor === 'both') return true;
      return (pieceColor === 'w' ? 'white' : 'black') === allowMoveColor;
    },
    [allowMoveColor, chess],
  );

  const tryExecuteMove = useCallback(
    (fromSq: Square, toSq: Square): boolean => {
      try {
        const nextChess = new Chess(chess.fen());
        const moved = nextChess.move({ from: fromSq, to: toSq, promotion: 'q' });
        setLocalMoveUci(`${moved.from}${moved.to}${moved.promotion ?? ''}`);
        setSelectedSquare(null);
        onExploreMove(nextChess.fen());
        return true;
      } catch {
        return false;
      }
    },
    [chess, onExploreMove],
  );

  const clientPointToSquare = useCallback(
    (clientX: number, clientY: number): Square | null => {
      const boardEl = boardRef.current;
      if (!boardEl) return null;
      const rect = boardEl.getBoundingClientRect();
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }
      const col = Math.min(7, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 8)));
      const row = Math.min(7, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 8)));
      return `${orderedFiles[col]}${orderedRanks[row]}` as Square;
    },
    [orderedFiles, orderedRanks],
  );

  const isTrackingPointer = dragState !== null;
  useEffect(() => {
    if (!isTrackingPointer) return;

    const handlePointerMove = (ev: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const movedDist = Math.hypot(ev.clientX - cur.startX, ev.clientY - cur.startY);
      const nowDragging = cur.isDragging || movedDist > 5;
      const hoverSq = nowDragging ? clientPointToSquare(ev.clientX, ev.clientY) : cur.hoverSq;
      const next: DragSession = {
        ...cur,
        x: ev.clientX,
        y: ev.clientY,
        isDragging: nowDragging,
        hoverSq,
      };
      dragRef.current = next;
      setDragState(next);
    };

    const handlePointerUp = (ev: PointerEvent) => {
      const cur = dragRef.current;
      dragRef.current = null;
      setDragState(null);
      if (!cur) return;

      if (cur.isDragging) {
        const dropSq = clientPointToSquare(ev.clientX, ev.clientY);
        if (dropSq && dropSq !== cur.fromSq) {
          if (!tryExecuteMove(cur.fromSq, dropSq)) {
            setSelectedSquare(null);
          }
        } else {
          setSelectedSquare(cur.fromSq);
        }
        return;
      }

      if (cur.wasAlreadySelected) {
        setSelectedSquare(null);
      } else {
        setSelectedSquare(cur.fromSq);
      }
    };

    const handlePointerCancel = () => {
      dragRef.current = null;
      setDragState(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [isTrackingPointer, clientPointToSquare, tryExecuteMove]);

  const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (soundEnabled) {
      unlockAudioContext();
    }
    const sq = clientPointToSquare(e.clientX, e.clientY);
    if (!sq) return;

    if (selectedSquare && legalTargets.has(sq)) {
      e.preventDefault();
      if (!tryExecuteMove(selectedSquare, sq)) {
        setSelectedSquare(null);
      }
      return;
    }

    const piece = chess.get(sq);
    if (piece && canMoveSide(piece.color)) {
      e.preventDefault();
      const rect = boardRef.current?.getBoundingClientRect();
      const squareSize = rect ? rect.width / 8 : 64;
      const session: DragSession = {
        fromSq: sq,
        pieceColor: piece.color,
        pieceType: piece.type,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        squareSize,
        isDragging: false,
        hoverSq: sq,
        wasAlreadySelected: selectedSquare === sq,
      };
      dragRef.current = session;
      setDragState(session);
      setSelectedSquare(sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const handleSquareKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, sq: Square) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (selectedSquare && legalTargets.has(sq)) {
      if (!tryExecuteMove(selectedSquare, sq)) {
        setSelectedSquare(null);
      }
      return;
    }
    const piece = chess.get(sq);
    if (piece && canMoveSide(piece.color)) {
      setSelectedSquare((prev) => (prev === sq ? null : sq));
    } else {
      setSelectedSquare(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {showCheckBanner && (
        <CheckStatusBanner
          isCheckmate={isCheckmate}
          isInCheck={isInCheck}
          winnerSide={chess.turn() === 'w' ? 'black' : 'white'}
          t={t}
        />
      )}

      {/* Board + Eval Bar (Always LTR for chess coordinates) */}
      <div className="flex items-stretch gap-2.5" dir="ltr">
        {/* Vertical Evaluation Bar */}
        <div className="relative flex w-7 shrink-0 flex-col overflow-hidden rounded-md bg-[#232931]">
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
        <div
          ref={boardRef}
          onPointerDown={handleBoardPointerDown}
          className={`relative aspect-square w-full max-w-[520px] select-none overflow-hidden rounded-lg shadow-md touch-none ${
            dragState?.isDragging ? 'cursor-grabbing' : ''
          }`}
        >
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
                const isDragOrigin = dragState?.isDragging && dragState.fromSq === sq;
                const isDragHoverTarget =
                  dragState?.isDragging && dragState.hoverSq === sq && isLegalTarget;
                const isMovablePiece = Boolean(piece && canMoveSide(piece.color));

                let squareBg = isLight ? palette.light : palette.dark;
                if (isSelected) {
                  squareBg = '#fde047';
                }

                const coordColor = isLight ? palette.dark : palette.light;

                return (
                  <button
                    key={sq}
                    type="button"
                    onKeyDown={(e) => handleSquareKeyDown(e, sq)}
                    aria-label={sq}
                    style={{ backgroundColor: squareBg }}
                    className={`relative flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${
                      dragState?.isDragging
                        ? 'cursor-grabbing'
                        : isMovablePiece
                          ? 'cursor-grab'
                          : isLegalTarget
                            ? 'cursor-pointer'
                            : ''
                    }`}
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

                    {/* Legal target dot & drag hover ring */}
                    {isLegalTarget && (
                      <span
                        className={`pointer-events-none absolute rounded-full ${
                          piece
                            ? 'h-[82%] w-[82%] ring-4 ring-inset ring-black/35'
                            : 'h-3 w-3 bg-black/25'
                        }`}
                      />
                    )}
                    {isDragHoverTarget && (
                      <span className="pointer-events-none absolute inset-0 bg-white/25 ring-3 ring-inset ring-white/70" />
                    )}

                    {/* SVG Piece */}
                    {piece && !isDragOrigin && (
                      <img
                        src={`/pieces/${pieceSet}/${piece.color}${piece.type.toUpperCase()}.svg`}
                        alt={`${piece.color}${piece.type}`}
                        draggable={false}
                        className="pointer-events-none relative z-10 h-[84%] w-[84%] select-none object-contain transition-transform duration-150 ease-out active:scale-95"
                      />
                    )}

                    {/* Checkmate King Flags: green for winner, red for loser */}
                    {isCheckmate && (sq === winnerKingSquare || sq === loserKingSquare) && (
                      <span
                        className={`pointer-events-none absolute right-0.5 top-0.5 z-20 inline-flex h-5 w-5 items-center justify-center rounded-full text-white shadow-md sm:h-6 sm:w-6 ${
                          sq === winnerKingSquare ? 'bg-emerald-600' : 'bg-rose-600'
                        }`}
                      >
                        <Flag className="h-3 w-3 fill-current sm:h-3.5 sm:w-3.5" />
                      </span>
                    )}
                  </button>
                );
              }),
            )}
          </div>

          {/* Floating Dragged Piece */}
          {dragState?.isDragging && (
            <img
              src={`/pieces/${pieceSet}/${dragState.pieceColor}${dragState.pieceType.toUpperCase()}.svg`}
              alt=""
              draggable={false}
              style={{
                left: dragState.x - dragState.squareSize / 2,
                top: dragState.y - dragState.squareSize / 2,
                width: dragState.squareSize,
                height: dragState.squareSize,
              }}
              className="pointer-events-none fixed z-50 scale-110 select-none object-contain drop-shadow-[0_10px_14px_rgba(0,0,0,0.45)]"
            />
          )}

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

      {/* Exploration Banner */}
      {isExploring && (
        <div className="flex items-center justify-between rounded-md bg-[var(--accent-soft)] px-3 py-1.5 text-xs">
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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] px-2.5 py-2">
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
            className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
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
            className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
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
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              showBestMoveArrow
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:opacity-85'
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
            className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:opacity-85"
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
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:opacity-85"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t.flipBoard}
          </button>
        </div>
      </div>
    </div>
  );
}
