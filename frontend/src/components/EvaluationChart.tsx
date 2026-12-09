import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { EvalGraphPoint } from '../types/piran';
import type { TranslationBundle } from '../i18n/translations';

interface EvaluationChartProps {
  points: EvalGraphPoint[];
  selectedPlyIndex: number;
  onSelectPly: (plyIndex: number) => void;
  t: TranslationBundle;
}

interface ChartPoint {
  ply: number;
  pawns: number;
}

export function EvaluationChart({
  points,
  selectedPlyIndex,
  onSelectPly,
  t,
}: EvaluationChartProps) {
  const data: ChartPoint[] = points.map((pt) => ({
    ply: pt.ply_index,
    pawns: Number(Math.max(-8, Math.min(8, pt.white_cp / 100)).toFixed(2)),
  }));

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] p-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          {t.evaluationChartTitle}
        </h3>
        <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
          {t.evaluationLabel}
        </span>
      </div>

      <div className="h-36 w-full" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            onClick={(state) => {
              const activeLabel = state?.activeLabel;
              if (typeof activeLabel === 'number') {
                onSelectPly(activeLabel);
              }
            }}
          >
            <defs>
              <linearGradient id="piranEvalGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.25} />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="ply" hide />
            <YAxis domain={[-8, 8]} hide />
            <ReferenceLine y={0} stroke="#B19470" strokeOpacity={0.35} strokeDasharray="3 3" />
            {selectedPlyIndex > 0 && (
              <ReferenceLine x={selectedPlyIndex} stroke="var(--accent)" strokeWidth={1.5} />
            )}
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--bg-surface)',
                border: 'none',
                boxShadow: '0 8px 20px rgba(0, 0, 0, 0.16)',
                borderRadius: '8px',
                fontSize: '12px',
              }}
              formatter={(value: number) => [`${value > 0 ? '+' : ''}${value.toFixed(2)}`, 'Eval']}
              labelFormatter={(label: number) => `Ply ${label}`}
            />
            <Area
              type="monotone"
              dataKey="pawns"
              stroke="var(--accent)"
              strokeWidth={1.75}
              fill="url(#piranEvalGradient)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
