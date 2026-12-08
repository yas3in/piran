import { useQuery } from '@tanstack/react-query';
import { Activity, Cpu, Database, Gauge, Sliders } from 'lucide-react';
import { piranApi } from '../api/client';
import type { TranslationBundle } from '../i18n/translations';

interface AdminPageProps {
  t: TranslationBundle;
}

export function AdminPage({ t }: AdminPageProps) {
  const benchmarkQuery = useQuery({
    queryKey: ['admin-benchmark'],
    queryFn: piranApi.getAdminBenchmark,
  });

  const data = benchmarkQuery.data;
  const art = data?.artifact_metadata;
  const metrics = art?.metrics;
  const accuracyPct =
    metrics?.accuracy !== undefined ? (metrics.accuracy * 100).toFixed(2) : '—';
  const macroF1 = metrics ? (metrics.macro_f1 * 100).toFixed(1) : '—';
  const estimatedElo = metrics?.estimated_review_elo ?? '—';

  const classLabels = metrics?.confusion_matrix_labels ?? [];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          {t.adminTitle}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.adminSubtitle}</p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-emerald-500/30 bg-[var(--accent-soft)] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">
            <Gauge className="h-3.5 w-3.5" />
            <span>{t.adminEstimatedElo}</span>
          </div>
          <div className="tabular-nums mt-1 font-mono text-2xl font-semibold text-[var(--text-primary)]">
            {estimatedElo} Elo
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
            <Cpu className="h-3.5 w-3.5" />
            <span>{t.adminExactAgreement}</span>
          </div>
          <div className="tabular-nums mt-1 font-mono text-2xl font-semibold text-[var(--text-primary)]">
            {accuracyPct}%
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
            <Activity className="h-3.5 w-3.5" />
            <span>{t.adminMacroF1}</span>
          </div>
          <div className="tabular-nums mt-1 font-mono text-2xl font-semibold text-[var(--text-primary)]">
            {macroF1}%
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
            <Database className="h-3.5 w-3.5" />
            <span>{t.adminDatasetSize}</span>
          </div>
          <div className="tabular-nums mt-1 font-mono text-2xl font-semibold text-[var(--text-primary)]">
            {art?.sample_counts.total ?? 0}
          </div>
        </div>
      </div>

      {/* Model Parameters + Stockfish Comparison */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Parameters & Hyperparameters */}
        <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] pb-2.5">
            <Sliders className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t.adminModelParams}
            </h2>
          </div>

          <div className="mt-3 divide-y divide-[var(--border-hairline)]/50 text-xs">
            <div className="flex items-center justify-between py-2">
              <span className="text-[var(--text-muted)]">Active Runtime Model</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]" dir="ltr">
                {data?.active_model.model_id ?? '—'} ({data?.active_model.version ?? '—'})
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[var(--text-muted)]">{t.adminStockfishComparison}</span>
              <span className="font-mono font-semibold text-[var(--accent)]" dir="ltr">
                {data?.reference_engine ?? 'Stockfish'}
              </span>
            </div>
            {art?.hyperparameters &&
              Object.entries(art.hyperparameters).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between py-2">
                  <span className="font-mono text-[var(--text-muted)]">{k}</span>
                  <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">
                    {String(v)}
                  </span>
                </div>
              ))}
            {art && (
              <div className="flex items-center justify-between py-2">
                <span className="text-[var(--text-muted)]">Split (Train / Val / Test)</span>
                <span className="tabular-nums font-mono text-[var(--text-primary)]">
                  {art.sample_counts.train} / {art.sample_counts.val} / {art.sample_counts.test}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Per-Class F1 Horizontal Bars */}
        <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-7">
          <h2 className="border-b border-[var(--border-hairline)] pb-2.5 text-sm font-semibold text-[var(--text-primary)]">
            {t.adminPerClassMetrics}
          </h2>

          <div className="mt-3 flex flex-col gap-2.5">
            {classLabels.map((label) => {
              const row = metrics?.per_class[label];
              if (!row) return null;
              const f1Pct = Math.round(row['f1-score'] * 100);
              return (
                <div key={label} className="grid grid-cols-[6.5rem_1fr_4rem_4rem] items-center gap-3 text-xs">
                  <span className="font-mono font-semibold text-[var(--text-primary)]" dir="ltr">
                    {label}
                  </span>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${f1Pct}%` }}
                    />
                  </div>
                  <span className="tabular-nums text-end font-mono font-semibold text-[var(--text-primary)]">
                    {f1Pct}%
                  </span>
                  <span className="tabular-nums text-end font-mono text-[var(--text-muted)]">
                    n={row.support}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Confusion Matrix */}
      {metrics && classLabels.length > 0 && (
        <section className="overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
            {t.adminConfusionMatrix}
          </h2>
          <table className="w-full border-collapse text-xs" dir="ltr">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="px-2 py-1.5 text-left font-mono">True \ Pred</th>
                {classLabels.map((lbl) => (
                  <th key={lbl} className="px-2 py-1.5 text-right font-mono">
                    {lbl}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]/40">
              {metrics.confusion_matrix.map((row, rIdx) => (
                <tr key={classLabels[rIdx]}>
                  <td className="px-2 py-1.5 font-mono font-semibold text-[var(--text-primary)]">
                    {classLabels[rIdx]}
                  </td>
                  {row.map((val, cIdx) => (
                    <td
                      key={cIdx}
                      className={`tabular-nums px-2 py-1.5 text-right font-mono ${
                        rIdx === cIdx && val > 0
                          ? 'bg-[var(--accent-soft)] font-bold text-[var(--accent)]'
                          : val > 0
                            ? 'text-amber-400'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {val}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
