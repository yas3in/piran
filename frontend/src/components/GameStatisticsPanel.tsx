import type { GameReport, MoveClassification } from '../types/piran';
import { classificationVisual } from '../utils/chessHelpers';
import type { TranslationBundle } from '../i18n/translations';

interface GameStatisticsPanelProps {
  report: GameReport;
  whitePlayer: string;
  blackPlayer: string;
  t: TranslationBundle;
}

const DISPLAY_CLASSES: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
  'miss',
];

export function GameStatisticsPanel({
  report,
  whitePlayer,
  blackPlayer,
  t,
}: GameStatisticsPanelProps) {
  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
      <h3 className="text-xs font-semibold text-[var(--text-primary)]">
        {t.gameStatisticsTitle}
      </h3>

      {/* Accuracy Cards */}
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5">
          <div className="truncate text-[11px] text-[var(--text-muted)]">
            {t.white} · {whitePlayer}
          </div>
          <div className="tabular-nums mt-1 text-lg font-semibold text-[var(--text-primary)]">
            {report.white_accuracy.toFixed(1)}%
          </div>
        </div>

        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5">
          <div className="truncate text-[11px] text-[var(--text-muted)]">
            {t.black} · {blackPlayer}
          </div>
          <div className="tabular-nums mt-1 text-lg font-semibold text-[var(--text-primary)]">
            {report.black_accuracy.toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Per-Class Breakdown */}
      <div className="mt-3 divide-y divide-[var(--border-hairline)]/50 text-xs">
        {DISPLAY_CLASSES.map((cls) => {
          const visual = classificationVisual(cls);
          const whiteVal = report.white_counts[cls];
          const blackVal = report.black_counts[cls];

          return (
            <div key={cls} className="grid grid-cols-[1fr_3rem_3rem] items-center py-1.5">
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${visual.dotClass}`} />
                <span className="text-[var(--text-secondary)]">{t.classifications[cls]}</span>
              </div>
              <span className="tabular-nums text-end font-mono font-medium text-[var(--text-primary)]">
                {whiteVal}
              </span>
              <span className="tabular-nums text-end font-mono font-medium text-[var(--text-secondary)]">
                {blackVal}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
