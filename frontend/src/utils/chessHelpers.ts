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
  countClass: string;
  circleClass: string;
  dotClass: string;
  symbol: string;
}

export function classificationVisual(c: MoveClassification): ClassificationVisual {
  switch (c) {
    case 'brilliant':
      return {
        badgeClass: 'bg-cyan-500/15 text-cyan-400',
        countClass: 'text-cyan-600 dark:text-cyan-400',
        circleClass: 'bg-cyan-500 text-white',
        dotClass: 'bg-cyan-400',
        symbol: '!!',
      };
    case 'great':
      return {
        badgeClass: 'bg-sky-500/15 text-sky-400',
        countClass: 'text-sky-600 dark:text-sky-400',
        circleClass: 'bg-sky-500 text-white',
        dotClass: 'bg-sky-400',
        symbol: '!',
      };
    case 'best':
      return {
        badgeClass: 'bg-emerald-500/15 text-emerald-500',
        countClass: 'text-emerald-600 dark:text-emerald-400',
        circleClass: 'bg-emerald-500 text-white',
        dotClass: 'bg-emerald-500',
        symbol: '★',
      };
    case 'excellent':
      return {
        badgeClass: 'bg-teal-500/15 text-teal-400',
        countClass: 'text-teal-600 dark:text-teal-400',
        circleClass: 'bg-teal-500 text-white',
        dotClass: 'bg-teal-400',
        symbol: '✓',
      };
    case 'good':
      return {
        badgeClass: 'bg-slate-500/15 text-slate-400',
        countClass: 'text-slate-600 dark:text-slate-300',
        circleClass: 'bg-slate-500 text-white',
        dotClass: 'bg-slate-400',
        symbol: '•',
      };
    case 'inaccuracy':
      return {
        badgeClass: 'bg-amber-500/15 text-amber-400',
        countClass: 'text-amber-600 dark:text-amber-400',
        circleClass: 'bg-amber-500 text-white',
        dotClass: 'bg-amber-400',
        symbol: '?!',
      };
    case 'mistake':
      return {
        badgeClass: 'bg-orange-500/15 text-orange-400',
        countClass: 'text-orange-600 dark:text-orange-400',
        circleClass: 'bg-orange-500 text-white',
        dotClass: 'bg-orange-400',
        symbol: '?',
      };
    case 'blunder':
      return {
        badgeClass: 'bg-rose-500/15 text-rose-400',
        countClass: 'text-rose-600 dark:text-rose-400',
        circleClass: 'bg-rose-500 text-white',
        dotClass: 'bg-rose-500',
        symbol: '??',
      };
    case 'miss':
      return {
        badgeClass: 'bg-red-500/15 text-red-400',
        countClass: 'text-red-600 dark:text-red-400',
        circleClass: 'bg-red-500 text-white',
        dotClass: 'bg-red-400',
        symbol: '×',
      };
  }
}
