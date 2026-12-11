import { Cpu, Sparkles } from 'lucide-react';
import type { ClassifiedPly, PositionEvalResponse } from '../types/piran';
import { classificationVisual, formatWhiteEval } from '../utils/chessHelpers';
import type { TranslationBundle } from '../i18n/translations';

interface EngineAnalysisPanelProps {
  ply: ClassifiedPly | null;
  isExploring?: boolean;
  explorationEval?: PositionEvalResponse | null;
  engineVersion: string;
  modelVersion: string;
  t: TranslationBundle;
}

export function EngineAnalysisPanel({
  ply,
  isExploring = false,
  explorationEval = null,
  engineVersion,
  modelVersion,
  t,
}: EngineAnalysisPanelProps) {
  if (isExploring) {
    return (
      <div className="rounded-lg bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[var(--accent)]" />
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {t.engineAnalysisTitle} · {t.exploringLine}
            </h3>
          </div>
          <span className="font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
            {engineVersion}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2.5">
          <div className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-2">
            <div className="text-[11px] text-[var(--text-muted)]">{t.evaluationLabel}</div>
            <div className="tabular-nums mt-0.5 font-mono text-sm font-semibold" dir="ltr">
              {explorationEval ? formatWhiteEval(explorationEval.white_evaluation) : '...'}
            </div>
          </div>
          <div className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-2">
            <div className="text-[11px] text-[var(--text-muted)]">{t.bestMoveLabel}</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--accent)]" dir="ltr">
              {explorationEval?.best_move_uci ?? '—'}
            </div>
          </div>
          <div className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-2">
            <div className="text-[11px] text-[var(--text-muted)]">{t.depthLabel}</div>
            <div className="tabular-nums mt-0.5 font-mono text-sm font-semibold">
              {explorationEval ? explorationEval.depth : '—'}
            </div>
          </div>
        </div>

        {explorationEval && explorationEval.principal_variation.length > 0 && (
          <div className="mt-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              {t.principalVariationLabel}
            </div>
            <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-xs" dir="ltr">
              {explorationEval.principal_variation.map((m, idx) => (
                <span
                  key={`${m}-${idx}`}
                  className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[var(--text-primary)]"
                >
                  {m}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!ply) {
    return (
      <div className="rounded-lg bg-[var(--bg-surface)] p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            {t.engineAnalysisTitle}
          </h3>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            {engineVersion}
          </span>
        </div>
        <p className="mt-2 text-xs text-[var(--text-secondary)]">{t.startPosition}</p>
      </div>
    );
  }

  const { analysis, classification } = ply;
  const visual = classificationVisual(classification.classification);

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[var(--accent)]" />
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            {t.engineAnalysisTitle}
          </h3>
        </div>
        <span className="font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
          {engineVersion} · {modelVersion}
        </span>
      </div>

      {/* Key metrics */}
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-2">
          <div className="text-[11px] text-[var(--text-muted)]">{t.evaluationLabel}</div>
          <div className="tabular-nums mt-0.5 font-mono text-sm font-semibold" dir="ltr">
            {formatWhiteEval(analysis.evaluation_after)}
          </div>
        </div>

        <div className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-2">
          <div className="text-[11px] text-[var(--text-muted)]">{t.bestMoveLabel}</div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--accent)]" dir="ltr">
            {analysis.best_move_uci}
          </div>
        </div>

        <div className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-2">
          <div className="text-[11px] text-[var(--text-muted)]">{t.cplLabel}</div>
          <div className="tabular-nums mt-0.5 font-mono text-sm font-semibold">
            {analysis.centipawn_loss}
          </div>
        </div>

        <div className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-2">
          <div className="text-[11px] text-[var(--text-muted)]">{t.depthLabel}</div>
          <div className="tabular-nums mt-0.5 font-mono text-sm font-semibold">
            {analysis.search_depth}
          </div>
        </div>
      </div>

      {/* Classification + ML Prediction */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--bg-subtle)] px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--text-secondary)]">{t.classificationLabel}:</span>
          <span
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold ${visual.badgeClass}`}
          >
            <span>{visual.symbol}</span>
            <span>{t.classifications[classification.classification]}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>{t.mlPredictionLabel}:</span>
          <span className="font-medium text-[var(--text-primary)]">
            {t.classifications[classification.ml_prediction]}
          </span>
          <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
            ({Math.round(classification.ml_confidence * 100)}%)
          </span>
        </div>
      </div>

      {/* Principal Variation */}
      {analysis.principal_variation.length > 0 && (
        <div className="mt-3">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">
            {t.principalVariationLabel}
          </div>
          <div
            className="mt-1 flex flex-wrap gap-1.5 font-mono text-xs text-[var(--text-secondary)]"
            dir="ltr"
          >
            {analysis.principal_variation.slice(0, 8).map((mv, i) => (
              <span
                key={`${mv}-${i}`}
                className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5"
              >
                {mv}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Classification Reasons */}
      <div className="mt-3">
        <div className="text-[11px] font-medium text-[var(--text-muted)]">{t.reasonsLabel}</div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {classification.reasons.map((r) => (
            <span
              key={`${r.source}-${r.code}`}
              className="inline-flex items-center gap-1 rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
              dir="ltr"
            >
              <span className="font-semibold text-[var(--accent)]">{r.source}:</span>
              <span>{r.code}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
