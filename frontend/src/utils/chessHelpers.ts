import type { MoveClassification, WhiteEvaluation } from '../types/piran';

export function formatWhiteEval(evalObj: WhiteEvaluation): string {
  if (evalObj.type === 'mate') {
    const sign = evalObj.value > 0 ? '+' : '-';
    return `${sign}M${Math.abs(evalObj.value)}`;
  }
  const pawns = evalObj.value / 100;
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(2)}`;
}

export function evalToWhiteBarPercent(evalObj: WhiteEvaluation): number {
  if (evalObj.type === 'mate') {
    return evalObj.value > 0 ? 96 : 4;
  }
  const clamped = Math.max(-1000, Math.min(1000, evalObj.value));
  const pct = 50 + 45 * Math.tanh(clamped / 400);
  return Math.max(4, Math.min(96, pct));
}

export interface ClassificationVisual {
  badgeClass: string;
  dotClass: string;
  symbol: string;
}

export function classificationVisual(c: MoveClassification): ClassificationVisual {
  switch (c) {
    case 'brilliant':
      return {
        badgeClass: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
        dotClass: 'bg-cyan-400',
        symbol: '!!',
      };
    case 'great':
      return {
        badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
        dotClass: 'bg-sky-400',
        symbol: '!',
      };
    case 'best':
      return {
        badgeClass: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
        dotClass: 'bg-emerald-500',
        symbol: '★',
      };
    case 'excellent':
      return {
        badgeClass: 'bg-teal-500/15 text-teal-400 border-teal-500/30',
        dotClass: 'bg-teal-400',
        symbol: '✓',
      };
    case 'good':
      return {
        badgeClass: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
        dotClass: 'bg-slate-400',
        symbol: '•',
      };
    case 'inaccuracy':
      return {
        badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        dotClass: 'bg-amber-400',
        symbol: '?!',
      };
    case 'mistake':
      return {
        badgeClass: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
        dotClass: 'bg-orange-400',
        symbol: '?',
      };
    case 'blunder':
      return {
        badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
        dotClass: 'bg-rose-500',
        symbol: '??',
      };
    case 'miss':
      return {
        badgeClass: 'bg-red-500/15 text-red-400 border-red-500/30',
        dotClass: 'bg-red-400',
        symbol: '×',
      };
  }
}
