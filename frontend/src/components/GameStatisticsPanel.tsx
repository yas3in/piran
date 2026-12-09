import type { GameReport, MoveClassification, PlayerColor } from '../types/piran';
import { classificationVisual } from '../utils/chessHelpers';
import type { TranslationBundle } from '../i18n/translations';
import { PlayerAvatar } from './PlayerAvatar';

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

const STATS_GRID =
  'grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_2.25rem_minmax(0,1fr)] items-center gap-x-2';

function PlayerHeaderCell({ name, side }: { name: string; side: PlayerColor }) {
  return (
    <div className="flex min-w-0 flex-col items-center text-center">
      <span
        className="mb-2 w-full truncate text-xs font-bold text-[var(--text-primary)] sm:text-sm"
        title={name}
      >
        {name}
      </span>
      <PlayerAvatar name={name} side={side} />
    </div>
  );
}

export function GameStatisticsPanel({
  report,
  whitePlayer,
  blackPlayer,
  t,
}: GameStatisticsPanelProps) {
  return (
    <div className="rounded-xl bg-[var(--bg-surface)] p-5">
      <h3 className="text-base font-bold text-[var(--text-primary)]">
        {t.gameStatisticsTitle}
      </h3>

      {/* Players & Accuracy Header (Aligned Vertical Columns) */}
      <div className="mt-4 rounded-xl bg-[var(--bg-subtle)]/45 px-3 py-4">
        <div className={STATS_GRID}>
          <span className="text-sm font-semibold text-[var(--text-secondary)]">
            {t.playersLabel}
          </span>
          <PlayerHeaderCell name={whitePlayer} side="white" />
          <span className="text-center text-[11px] font-bold tracking-wider text-[var(--text-muted)] uppercase">
            vs
          </span>
          <PlayerHeaderCell name={blackPlayer} side="black" />
        </div>

        <div className={`${STATS_GRID} mt-4`}>
          <span className="text-sm font-semibold text-[var(--text-primary)]">
            {t.accuracyLabel}
          </span>
          <div className="flex justify-center">
            <span className="tabular-nums inline-flex min-w-[4.75rem] items-center justify-center rounded-lg bg-[#ede3ca] px-3 py-1.5 text-lg font-extrabold text-[#232931] shadow-xs dark:bg-[#F8FAE5] dark:text-[#232931]">
              {report.white_accuracy.toFixed(1)}%
            </span>
          </div>
          <div />
          <div className="flex justify-center">
            <span className="tabular-nums inline-flex min-w-[4.75rem] items-center justify-center rounded-lg bg-[#232931] px-3 py-1.5 text-lg font-extrabold text-[#F8FAE5] shadow-xs dark:bg-[#1a1f26]">
              {report.black_accuracy.toFixed(1)}%
            </span>
          </div>
        </div>
      </div>

      {/* Per-Class Move Counts Directly Under Each Player */}
      <div className="mt-3 space-y-1 px-3">
        {DISPLAY_CLASSES.map((cls) => {
          const visual = classificationVisual(cls);
          const whiteVal = report.white_counts[cls];
          const blackVal = report.black_counts[cls];

          return (
            <div
              key={cls}
              className={`${STATS_GRID} rounded-lg py-2 even:bg-[var(--bg-subtle)]/25`}
            >
              <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {t.classifications[cls]}
              </span>
              <span
                className={`tabular-nums text-center font-mono text-base font-extrabold sm:text-lg ${visual.countClass}`}
              >
                {whiteVal}
              </span>
              <div className="flex justify-center">
                <span
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold shadow-xs ${visual.circleClass}`}
                  title={t.classifications[cls]}
                >
                  {visual.symbol}
                </span>
              </div>
              <span
                className={`tabular-nums text-center font-mono text-base font-extrabold sm:text-lg ${visual.countClass}`}
              >
                {blackVal}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
