import {
  COACHES,
  type CoachId,
  generateCoachCommentary,
  getCoachById,
} from '../coaches/coaches';
import type { TranslationBundle } from '../i18n/translations';
import type { Locale } from '../stores/reviewStore';
import type { ClassifiedPly } from '../types/piran';
import { classificationVisual } from '../utils/chessHelpers';

interface CoachCardProps {
  coachId: CoachId;
  ply: ClassifiedPly | null;
  locale: Locale;
  whiteAccuracy?: number;
  blackAccuracy?: number;
  t: TranslationBundle;
  onChangeCoach: (coachId: CoachId) => void;
}

export function CoachCard({
  coachId,
  ply,
  locale,
  whiteAccuracy,
  blackAccuracy,
  t,
  onChangeCoach,
}: CoachCardProps) {
  const coach = getCoachById(coachId);
  const commentary = generateCoachCommentary(
    coachId,
    ply,
    locale,
    whiteAccuracy,
    blackAccuracy,
  );
  const visual = ply ? classificationVisual(ply.classification.classification) : null;

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
      <div className="flex items-start gap-3">
        {/* Coach Avatar */}
        <img
          src={coach.avatar}
          alt={coach.name[locale]}
          className="h-14 w-14 shrink-0 rounded-full border-2 border-[var(--accent)]/60 bg-white object-cover shadow-sm"
        />

        <div className="min-w-0 flex-1">
          {/* Coach Header + Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                {coach.name[locale]}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">{coach.title[locale]}</div>
            </div>

            <select
              aria-label={t.coachLabel}
              value={coachId}
              onChange={(e) => onChangeCoach(e.target.value as CoachId)}
              className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
            >
              {COACHES.map((c) => (
                <option key={c.id} value={c.id}>
                  {t.coachLabel}: {c.name[locale]}
                </option>
              ))}
            </select>
          </div>

          {/* Speech Bubble */}
          <div className="mt-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)]">
            {ply && visual && (
              <div className="mb-1 flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${visual.badgeClass}`}
                >
                  <span>{visual.symbol}</span>
                  <span>{t.classifications[ply.classification.classification]}</span>
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                  {ply.analysis.move_number}.
                  {ply.analysis.player_color === 'black' ? '..' : ''} {ply.analysis.actual_move_san}
                </span>
              </div>
            )}
            <p>{commentary}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
