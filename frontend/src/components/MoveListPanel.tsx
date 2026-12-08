import type { ClassifiedPly } from '../types/piran';
import { classificationVisual } from '../utils/chessHelpers';
import type { TranslationBundle } from '../i18n/translations';

interface MoveListPanelProps {
  plies: ClassifiedPly[];
  selectedPlyIndex: number;
  onSelectPly: (plyIndex: number) => void;
  t: TranslationBundle;
}

interface MoveRow {
  moveNumber: number;
  white: ClassifiedPly | null;
  black: ClassifiedPly | null;
}

export function MoveListPanel({
  plies,
  selectedPlyIndex,
  onSelectPly,
  t,
}: MoveListPanelProps) {
  const rows: MoveRow[] = [];
  for (const ply of plies) {
    const existing = rows.find((r) => r.moveNumber === ply.analysis.move_number);
    if (existing) {
      if (ply.analysis.player_color === 'white') {
        existing.white = ply;
      } else {
        existing.black = ply;
      }
    } else {
      rows.push({
        moveNumber: ply.analysis.move_number,
        white: ply.analysis.player_color === 'white' ? ply : null,
        black: ply.analysis.player_color === 'black' ? ply : null,
      });
    }
  }

  const renderCell = (ply: ClassifiedPly | null) => {
    if (!ply) {
      return <div className="px-2 py-1 text-xs text-[var(--text-muted)]">—</div>;
    }
    const isActive = ply.analysis.ply_index === selectedPlyIndex;
    const visual = classificationVisual(ply.classification.classification);
    const label = t.classifications[ply.classification.classification];

    return (
      <button
        type="button"
        onClick={() => onSelectPly(ply.analysis.ply_index)}
        className={`flex w-full items-center justify-between gap-1.5 rounded px-2.5 py-1.5 text-start text-sm transition-colors ${
          isActive
            ? 'border-s-2 border-[var(--accent)] bg-[var(--accent-soft)] font-bold text-[var(--text-primary)]'
            : 'font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
        }`}
      >
        <span className="font-mono font-bold" dir="ltr">
          {ply.analysis.actual_move_san}
        </span>
        <span
          title={label}
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-bold ${visual.badgeClass}`}
        >
          <span>{visual.symbol}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="flex flex-col rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3 py-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">{t.moveListTitle}</h3>
        <button
          type="button"
          onClick={() => onSelectPly(0)}
          className={`rounded px-2 py-0.5 text-[11px] font-medium ${
            selectedPlyIndex === 0
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          {t.startPosition}
        </button>
      </div>

      <div className="max-h-72 overflow-y-auto p-1.5">
        {rows.map((row) => (
          <div
            key={row.moveNumber}
            className="grid grid-cols-[2.25rem_1fr_1fr] items-center gap-1 border-b border-[var(--border-hairline)]/40 py-0.5 last:border-b-0"
          >
            <span className="tabular-nums px-1.5 text-end font-mono text-xs font-semibold text-[var(--text-muted)]">
              {row.moveNumber}.
            </span>
            {renderCell(row.white)}
            {renderCell(row.black)}
          </div>
        ))}
      </div>
    </div>
  );
}
