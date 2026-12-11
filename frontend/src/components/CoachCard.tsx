import {
  COACHES,
  type CoachId,
  generateCoachCommentary,
  getCoachById,
} from '../coaches/coaches';
import type { TranslationBundle } from '../i18n/translations';
import type { Locale } from '../stores/reviewStore';
import type { ClassifiedPly, PositionEvalResponse } from '../types/piran';
import { classificationVisual, formatWhiteEval } from '../utils/chessHelpers';

interface CoachCardProps {
  coachId: CoachId;
  ply: ClassifiedPly | null;
  locale: Locale;
  whiteAccuracy?: number;
  blackAccuracy?: number;
  isExploring?: boolean;
  explorationEval?: PositionEvalResponse | null;
  t: TranslationBundle;
  onChangeCoach: (coachId: CoachId) => void;
}

export function CoachCard({
  coachId,
  ply,
  locale,
  whiteAccuracy,
  blackAccuracy,
  isExploring = false,
  explorationEval = null,
  t,
  onChangeCoach,
}: CoachCardProps) {
  const coach = getCoachById(coachId);
  const commentary = isExploring
    ? explorationEval
      ? locale === 'fa'
        ? `در حال بررسی شاخه جایگزین هستید. ارزیابی فعلی ${formatWhiteEval(explorationEval.white_evaluation)} است${explorationEval.best_move_uci ? ` و بهترین ادامه ${explorationEval.best_move_uci} است.` : '.'}`
        : `Exploring alternative line. Current evaluation is ${formatWhiteEval(explorationEval.white_evaluation)}${explorationEval.best_move_uci ? `; best continuation is ${explorationEval.best_move_uci}.` : '.'}`
      : locale === 'fa'
        ? 'در حال محاسبه ارزیابی شاخه جایگزین...'
        : 'Evaluating alternative line...'
    : generateCoachCommentary(
        coachId,
        ply,
        locale,
        whiteAccuracy,
        blackAccuracy,
      );
  const visual = !isExploring && ply ? classificationVisual(ply.classification.classification) : null;

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] p-3.5">
      <div className="flex items-start gap-3">
        {/* Coach Avatar */}
        <img
          src={coach.avatar}
          alt={coach.name[locale]}
          className="h-14 w-14 shrink-0 rounded-full bg-white object-cover shadow-sm"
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
              className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
            >
              {COACHES.map((c) => (
                <option key={c.id} value={c.id}>
                  {t.coachLabel}: {c.name[locale]}
                </option>
              ))}
            </select>
          </div>

          {/* Speech Bubble */}
          <div className="mt-2.5 rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)]">
            {isExploring ? (
              <div className="mb-1 flex items-center gap-1.5">
                <span className="inline-flex items-center rounded bg-[#43766C]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#43766C] dark:text-[#4f9184]">
                  {t.exploringLine}
                </span>
                {explorationEval && (
                  <span className="font-mono text-[11px] font-semibold text-[var(--text-primary)]" dir="ltr">
                    {formatWhiteEval(explorationEval.white_evaluation)}
                  </span>
                )}
              </div>
            ) : (
              ply &&
              visual && (
                <div className="mb-1 flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${visual.badgeClass}`}
                  >
                    <span>{visual.symbol}</span>
                    <span>{t.classifications[ply.classification.classification]}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                    {ply.analysis.move_number}.
                    {ply.analysis.player_color === 'black' ? '..' : ''} {ply.analysis.actual_move_san}
                  </span>
                </div>
              )
            )}
            <p>{commentary}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
