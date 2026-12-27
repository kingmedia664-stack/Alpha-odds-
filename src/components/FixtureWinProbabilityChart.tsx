import { useEffect, useId, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingUp } from 'lucide-react';
import type { Fixture, FixtureH2hStats } from '../types';

interface WinProbPoint {
  step: string;
  homePct: number;
  drawPct: number;
  awayPct: number;
  homeResult?: 'W' | 'D' | 'L';
  awayResult?: 'W' | 'D' | 'L';
}

interface FixtureWinProbabilityChartProps {
  fixture: Fixture;
  stats: FixtureH2hStats | null;
}

function formLetterScore(ch: string): number {
  if (ch === 'W') return 1;
  if (ch === 'D') return 0.4;
  return 0;
}

function toProbTriple(edge: number): { homePct: number; drawPct: number; awayPct: number } {
  // Clamp rating edge so probabilities stay realistic and never collapse to 0% or 100%
  const clamped = Math.max(-1.6, Math.min(1.6, edge));
  const absEdge = Math.abs(clamped);

  // Draw probability peaks around 29% for evenly matched sides and narrows as gap widens
  const drawRaw = Math.max(0.16, 0.29 - absEdge * 0.08);
  const remaining = 1 - drawRaw;
  const homeShare = 1 / (1 + Math.exp(-clamped * 1.45));

  const homePct = Math.round(remaining * homeShare * 100);
  const drawPct = Math.round(drawRaw * 100);
  const awayPct = Math.max(1, 100 - homePct - drawPct);
  return { homePct, drawPct, awayPct };
}

function parseFormLetters(raw: string): Array<'W' | 'D' | 'L'> {
  return raw
    .toUpperCase()
    .replace(/[^WDL]/g, '')
    .slice(0, 5)
    .split('')
    .map((ch) => (ch === 'W' || ch === 'D' || ch === 'L' ? ch : 'D'));
}

function buildWinProbabilitySeries(
  fixture: Fixture,
  stats: FixtureH2hStats | null,
): WinProbPoint[] {
  const homeFormRecentFirst = parseFormLetters(stats?.home.formString || fixture.homeForm || '');
  const awayFormRecentFirst = parseFormLetters(stats?.away.formString || fixture.awayForm || '');

  // Reverse so progression reads chronologically from oldest match -> latest -> kickoff/live
  const homeSeq = [...homeFormRecentFirst].reverse();
  const awaySeq = [...awayFormRecentFirst].reverse();
  const formSteps = Math.max(homeSeq.length, awaySeq.length);

  const hasStats = Boolean(
    stats &&
      (stats.home.possessionPct !== null ||
        stats.away.possessionPct !== null ||
        stats.home.shotsOnTarget !== null ||
        stats.away.shotsOnTarget !== null),
  );
  const hasMeetings = Boolean(stats?.meetings && stats.meetings.length > 0);

  if (formSteps === 0 && !hasStats && !hasMeetings) {
    return [];
  }

  const points: WinProbPoint[] = [];
  const homeAdvantage = 0.22; // Mild baseline home-field edge (~5-6% when otherwise even)

  // Baseline checkpoint before the recent form window
  const baseTriple = toProbTriple(homeAdvantage);
  points.push({
    step: 'Base',
    ...baseTriple,
  });

  // Cumulative form trajectory across each recorded recent match
  let homeCum = 0;
  let awayCum = 0;
  const maxSteps = Math.max(1, formSteps);
  for (let i = 0; i < formSteps; i += 1) {
    const hRes = homeSeq[i];
    const aRes = awaySeq[i];
    if (hRes) homeCum += formLetterScore(hRes);
    if (aRes) awayCum += formLetterScore(aRes);

    const hAvg = homeSeq.slice(0, i + 1).length > 0 ? homeCum / Math.min(i + 1, homeSeq.length) : 0.45;
    const aAvg = awaySeq.slice(0, i + 1).length > 0 ? awayCum / Math.min(i + 1, awaySeq.length) : 0.45;
    const weight = 0.45 + ((i + 1) / maxSteps) * 0.55;
    const edge = homeAdvantage + (hAvg - aAvg) * 1.1 * weight;

    points.push({
      step: `M${i + 1}`,
      ...toProbTriple(edge),
      homeResult: hRes,
      awayResult: aRes,
    });
  }

  // Final projection checkpoint blending form, H2H meetings, and possession/shots edge
  let finalEdge = homeAdvantage;
  if (formSteps > 0) {
    const hAvgFinal = homeSeq.length > 0 ? homeCum / homeSeq.length : 0.45;
    const aAvgFinal = awaySeq.length > 0 ? awayCum / awaySeq.length : 0.45;
    finalEdge += (hAvgFinal - aAvgFinal) * 1.05;
  }

  if (stats) {
    // Goal difference edge from recent matches
    const hPlayed = Math.max(1, stats.home.wins + stats.home.draws + stats.home.losses);
    const aPlayed = Math.max(1, stats.away.wins + stats.away.draws + stats.away.losses);
    if (stats.home.recentMatches.length > 0 && stats.away.recentMatches.length > 0) {
      const hGdPerGame = (stats.home.goalsFor - stats.home.goalsAgainst) / hPlayed;
      const aGdPerGame = (stats.away.goalsFor - stats.away.goalsAgainst) / aPlayed;
      finalEdge += Math.max(-0.45, Math.min(0.45, (hGdPerGame - aGdPerGame) * 0.16));
    }

    // Possession & shots on target edge
    if (stats.home.possessionPct !== null && stats.away.possessionPct !== null) {
      const possDiff = (stats.home.possessionPct - stats.away.possessionPct) / 100;
      finalEdge += Math.max(-0.28, Math.min(0.28, possDiff * 1.1));
    }
    if (stats.home.shotsOnTarget !== null && stats.away.shotsOnTarget !== null) {
      const shotDiff = stats.home.shotsOnTarget - stats.away.shotsOnTarget;
      finalEdge += Math.max(-0.35, Math.min(0.35, shotDiff * 0.09));
    }

    // Head-to-head meetings edge
    if (stats.meetings.length > 0) {
      const homeKey = fixture.homeTeam.toLowerCase();
      let h2hScore = 0;
      for (const mt of stats.meetings) {
        const isListedHome = mt.homeTeam.toLowerCase().includes(homeKey) || homeKey.includes(mt.homeTeam.toLowerCase());
        const diff = isListedHome ? mt.homeScore - mt.awayScore : mt.awayScore - mt.homeScore;
        if (diff > 0) h2hScore += 1;
        else if (diff < 0) h2hScore -= 1;
      }
      finalEdge += Math.max(-0.3, Math.min(0.3, (h2hScore / stats.meetings.length) * 0.25));
    }
  }

  points.push({
    step: stats?.sourceMode === 'live_match' ? 'Live' : 'Kickoff',
    ...toProbTriple(finalEdge),
  });

  return points;
}

function useIsDarkMode(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setIsDark(root.classList.contains('dark'));
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

export function FixtureWinProbabilityChart({
  fixture,
  stats,
}: FixtureWinProbabilityChartProps) {
  const isDark = useIsDarkMode();
  const reducedMotion = usePrefersReducedMotion();
  const uid = useId().replace(/:/g, '');
  const homeGradId = `aoHomeGrad-${uid}`;
  const awayGradId = `aoAwayGrad-${uid}`;

  const data = useMemo(() => buildWinProbabilitySeries(fixture, stats), [fixture, stats]);

  if (data.length < 2) {
    return null;
  }

  const latest = data[data.length - 1];
  const homeLabel = fixture.homeShort || fixture.homeTeam;
  const awayLabel = fixture.awayShort || fixture.awayTeam;

  const homeColor = isDark ? '#10B981' : '#0A7B48';
  const awayColor = isDark ? '#60A5FA' : '#2563EB';
  const drawColor = isDark ? '#94A3B8' : '#64748B';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const axisColor = isDark ? '#94A3B8' : '#64748B';

  return (
    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <TrendingUp className="w-3.5 h-3.5 text-[#0A7B48] dark:text-emerald-400" />
            <span>Win Probability Progression</span>
          </h4>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            {stats?.sourceMode === 'live_match'
              ? 'Form trajectory blended with live match stats'
              : 'Derived from recent form, goal margin & match stats'}
          </p>
        </div>

        {/* Current projected percentages */}
        <div className="flex items-center gap-2.5 text-[11px] font-[family-name:var(--font-mono)] tabular-nums">
          <span className="inline-flex items-center gap-1 text-[#0A7B48] dark:text-emerald-400 font-semibold">
            <span className="w-2 h-2 rounded-full bg-[#0A7B48] dark:bg-emerald-500" />
            {homeLabel} {latest.homePct}%
          </span>
          <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
            <span className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500" />
            D {latest.drawPct}%
          </span>
          <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold">
            <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400" />
            {awayLabel} {latest.awayPct}%
          </span>
        </div>
      </div>

      <div
        className="w-full h-[180px] rounded-md border border-slate-200/70 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 pt-2 pr-2 pb-1"
        role="img"
        aria-label={`Win probability progression chart: ${homeLabel} ${latest.homePct}%, Draw ${latest.drawPct}%, ${awayLabel} ${latest.awayPct}%`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 6, right: 8, left: -22, bottom: 0 }}>
            <defs>
              <linearGradient id={homeGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={homeColor} stopOpacity={0.28} />
                <stop offset="95%" stopColor={homeColor} stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id={awayGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={awayColor} stopOpacity={0.2} />
                <stop offset="95%" stopColor={awayColor} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
            <XAxis
              dataKey="step"
              tick={{ fill: axisColor, fontSize: 10 }}
              axisLine={{ stroke: gridColor }}
              tickLine={false}
            />
            <YAxis
              domain={[0, 80]}
              ticks={[0, 20, 40, 60, 80]}
              tickFormatter={(v: number) => `${v}%`}
              tick={{ fill: axisColor, fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload || payload.length === 0) return null;
                const point = payload[0]?.payload as WinProbPoint | undefined;
                if (!point) return null;
                return (
                  <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 shadow-md text-xs space-y-1">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {String(label)}
                    </p>
                    <div className="space-y-0.5 font-[family-name:var(--font-mono)] tabular-nums text-[11px]">
                      <p className="flex items-center justify-between gap-4 text-[#0A7B48] dark:text-emerald-400">
                        <span>
                          {homeLabel}
                          {point.homeResult ? ` (${point.homeResult})` : ''}
                        </span>
                        <span className="font-semibold">{point.homePct}%</span>
                      </p>
                      <p className="flex items-center justify-between gap-4 text-slate-600 dark:text-slate-300">
                        <span>Draw</span>
                        <span>{point.drawPct}%</span>
                      </p>
                      <p className="flex items-center justify-between gap-4 text-blue-600 dark:text-blue-400">
                        <span>
                          {awayLabel}
                          {point.awayResult ? ` (${point.awayResult})` : ''}
                        </span>
                        <span className="font-semibold">{point.awayPct}%</span>
                      </p>
                    </div>
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="homePct"
              name={homeLabel}
              stroke={homeColor}
              strokeWidth={2}
              fill={`url(#${homeGradId})`}
              dot={{ r: 2.5, fill: homeColor, strokeWidth: 0 }}
              activeDot={{ r: 4, fill: homeColor }}
              isAnimationActive={!reducedMotion}
            />
            <Area
              type="monotone"
              dataKey="awayPct"
              name={awayLabel}
              stroke={awayColor}
              strokeWidth={2}
              fill={`url(#${awayGradId})`}
              dot={{ r: 2.5, fill: awayColor, strokeWidth: 0 }}
              activeDot={{ r: 4, fill: awayColor }}
              isAnimationActive={!reducedMotion}
            />
            <Area
              type="monotone"
              dataKey="drawPct"
              name="Draw"
              stroke={drawColor}
              strokeWidth={1.5}
              strokeDasharray="4 3"
              fill="none"
              dot={false}
              activeDot={{ r: 3, fill: drawColor }}
              isAnimationActive={!reducedMotion}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
