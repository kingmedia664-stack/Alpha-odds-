import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Flame, Target, TrendingUp } from 'lucide-react';
import type { ConfidenceLevel, Fixture, Prediction } from '../types';

interface MyPicksAnalyticsChartProps {
  predictions: Prediction[];
  fixtures: Fixture[];
  currentStreak?: number;
}

interface TrendPoint {
  index: number;
  label: string;
  match: string;
  points: number;
  cumulative: number;
  resultType: Prediction['resultType'];
}

const CONFIDENCE_LABELS: Record<ConfidenceLevel, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

function toTimestampMs(value: unknown, fallbackIso?: string): number {
  if (fallbackIso) {
    const parsed = Date.parse(fallbackIso);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (value && typeof value === 'object') {
    if ('toMillis' in value && typeof (value as { toMillis: unknown }).toMillis === 'function') {
      return (value as { toMillis: () => number }).toMillis();
    }
    if ('seconds' in value && typeof (value as { seconds: unknown }).seconds === 'number') {
      return (value as { seconds: number }).seconds * 1000;
    }
  }
  return 0;
}

export function MyPicksAnalyticsChart({
  predictions,
  fixtures,
  currentStreak = 0,
}: MyPicksAnalyticsChartProps) {
  const analytics = useMemo(() => {
    const fixtureById = new Map(fixtures.map((f) => [f.id, f]));
    const settled = predictions
      .filter((p) => p.resultType !== 'pending')
      .map((p) => {
        const fix = fixtureById.get(p.fixtureId);
        return {
          pred: p,
          fix,
          sortMs: toTimestampMs(p.updatedAt, fix?.kickoffAt),
        };
      })
      .sort((a, b) => a.sortMs - b.sortMs);

    let cumulative = 0;
    const trend: TrendPoint[] = settled.map((item, idx) => {
      cumulative += item.pred.pointsAwarded;
      const fix = item.fix;
      const shortMatch = fix
        ? `${fix.homeShort} v ${fix.awayShort}`
        : `Pick ${idx + 1}`;
      return {
        index: idx + 1,
        label: `#${idx + 1}`,
        match: shortMatch,
        points: item.pred.pointsAwarded,
        cumulative,
        resultType: item.pred.resultType,
      };
    });

    const total = settled.length;
    const exactCount = settled.filter((s) => s.pred.resultType === 'exact').length;
    const correctCount = settled.filter((s) => s.pred.pointsAwarded > 0).length;
    const avgPoints = total > 0 ? cumulative / total : 0;
    const exactRate = total > 0 ? Math.round((exactCount / total) * 100) : 0;
    const outcomeRate = total > 0 ? Math.round((correctCount / total) * 100) : 0;

    // Confidence calibration
    const calibration = (['high', 'medium', 'low'] as ConfidenceLevel[]).map((level) => {
      const bucket = settled.filter((s) => s.pred.confidence === level);
      const hits = bucket.filter((s) => s.pred.pointsAwarded > 0).length;
      const rate = bucket.length > 0 ? Math.round((hits / bucket.length) * 100) : null;
      return { level, label: CONFIDENCE_LABELS[level], total: bucket.length, hits, rate };
    });

    return {
      total,
      cumulative,
      exactCount,
      correctCount,
      avgPoints,
      exactRate,
      outcomeRate,
      trend,
      calibration,
    };
  }, [predictions, fixtures]);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 mb-8 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#0F7A4A] dark:text-emerald-400" />
            Performance &amp; Points Progression
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Cumulative points and confidence accuracy across your graded predictions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-[family-name:var(--font-mono)] tabular-nums">
          <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
            <Target className="w-3.5 h-3.5 text-[#0F7A4A] dark:text-emerald-400" />
            Outcome {analytics.total > 0 ? `${analytics.outcomeRate}%` : '—'}
          </span>
          <span className="text-slate-400" aria-hidden="true">·</span>
          <span className="text-slate-700 dark:text-slate-300">
            Exact {analytics.total > 0 ? `${analytics.exactRate}%` : '—'}
          </span>
          <span className="text-slate-400" aria-hidden="true">·</span>
          <span className="text-slate-700 dark:text-slate-300">
            Avg {analytics.total > 0 ? `${analytics.avgPoints.toFixed(1)} pts` : '—'}
          </span>
          {currentStreak > 0 && (
            <>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                <Flame className="w-3.5 h-3.5" />
                {currentStreak} streak
              </span>
            </>
          )}
        </div>
      </div>

      {analytics.total === 0 ? (
        <div className="py-10 px-4 text-center rounded-md bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-200 dark:border-slate-800">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Your points trend chart unlocks after your first match settles
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Lock score predictions before kickoff. Once matches finish, your cumulative score and hit rates will plot here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-6 items-center">
          <div className="h-[220px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={analytics.trend}
                margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="aoPointsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0F7A4A" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0F7A4A" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="rgba(148,163,184,0.22)"
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                  labelStyle={{ color: '#94a3b8', marginBottom: '2px' }}
                  formatter={(_value, _name, item) => {
                    const p = item.payload as TrendPoint;
                    return [
                      `${p.cumulative} pts total (+${p.points} ${p.resultType})`,
                      p.match,
                    ];
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cumulative"
                  stroke="#0F7A4A"
                  strokeWidth={2.5}
                  fill="url(#aoPointsFill)"
                  dot={{ r: 3, fill: '#0F7A4A', strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: '#10b981', strokeWidth: 0 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-3 border-t lg:border-t-0 lg:border-l border-slate-100 dark:border-slate-800 pt-4 lg:pt-0 lg:pl-5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Confidence Calibration
            </p>
            {analytics.calibration.map((row) => (
              <div key={row.level} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {row.label} confidence
                  </span>
                  <span className="font-[family-name:var(--font-mono)] text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {row.rate !== null ? `${row.rate}% (${row.hits}/${row.total})` : '—'}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      row.level === 'high'
                        ? 'bg-[#0F7A4A] dark:bg-emerald-500'
                        : row.level === 'medium'
                          ? 'bg-amber-500 dark:bg-amber-400'
                          : 'bg-slate-400 dark:bg-slate-500'
                    }`}
                    style={{ width: `${row.rate ?? 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
