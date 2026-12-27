import { AlertCircle, BarChart3, History, RefreshCw, Sparkles } from 'lucide-react';
import { ClubShield } from './ClubShield';
import { FixtureWinProbabilityChart } from './FixtureWinProbabilityChart';
import type { Fixture, FixtureH2hFormMatch, FixtureH2hStats } from '../types';

interface FixtureH2hPanelProps {
  fixture: Fixture;
  stats: FixtureH2hStats | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onViewHistory?: (homeTeam: string, awayTeam: string) => void;
  onPredictScore?: (homeTeam: string, awayTeam: string) => void;
}

function formatShortDate(raw: string): string {
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(ts));
}

function outcomeClass(outcome: 'W' | 'D' | 'L'): string {
  if (outcome === 'W') {
    return 'bg-emerald-50 text-[#0A7B48] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800/70';
  }
  if (outcome === 'L') {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-400 dark:border-rose-800/70';
  }
  return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
}

interface StatBarProps {
  label: string;
  homeValue: number | null;
  awayValue: number | null;
  suffix?: string;
  highlight?: boolean;
}

function StatComparisonBar({ label, homeValue, awayValue, suffix = '', highlight = false }: StatBarProps) {
  const h = homeValue ?? 0;
  const a = awayValue ?? 0;
  const hasBoth = homeValue !== null || awayValue !== null;
  const total = h + a;
  const homeShare = total > 0 ? Math.min(92, Math.max(8, Math.round((h / total) * 100))) : 50;

  const formatVal = (v: number | null) => {
    if (v === null) return '—';
    const text = Number.isInteger(v) ? String(v) : v.toFixed(1);
    return `${text}${suffix}`;
  };

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-2">
        <span
          className={`font-[family-name:var(--font-mono)] tabular-nums text-left ${
            highlight ? 'text-sm font-bold' : 'text-xs font-semibold'
          } ${
            hasBoth && h > a
              ? 'text-[#0A7B48] dark:text-emerald-400'
              : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          {formatVal(homeValue)}
        </span>
        <span className="text-[11px] font-medium tracking-wide text-slate-500 dark:text-slate-400 text-center">
          {label}
        </span>
        <span
          className={`font-[family-name:var(--font-mono)] tabular-nums text-right ${
            highlight ? 'text-sm font-bold' : 'text-xs font-semibold'
          } ${
            hasBoth && a > h
              ? 'text-slate-900 dark:text-white'
              : 'text-slate-700 dark:text-slate-300'
          }`}
        >
          {formatVal(awayValue)}
        </span>
      </div>
      <div
        className={`${highlight ? 'h-2.5' : 'h-1.5'} w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex gap-[2px]`}
        role="img"
        aria-label={`${label}: ${formatVal(homeValue)} vs ${formatVal(awayValue)}`}
      >
        {hasBoth ? (
          <>
            <div
              className="h-full bg-[#0A7B48] dark:bg-emerald-500 rounded-l-full transition-[width] duration-300"
              style={{ width: `${homeShare}%` }}
            />
            <div
              className="h-full bg-slate-700 dark:bg-slate-400 rounded-r-full transition-[width] duration-300"
              style={{ width: `${100 - homeShare}%` }}
            />
          </>
        ) : (
          <div className="h-full w-full bg-slate-200/70 dark:bg-slate-700/50" />
        )}
      </div>
    </div>
  );
}

function FormStrip({ formString }: { formString: string }) {
  const letters = formString.slice(0, 5).split('');
  if (letters.length === 0) {
    return <span className="text-[11px] text-slate-400 dark:text-slate-500">No form data</span>;
  }
  return (
    <div className="flex items-center gap-1" aria-label={`Recent form: ${letters.join(', ')}`}>
      {letters.map((ch, idx) => {
        const letter = ch === 'W' || ch === 'D' || ch === 'L' ? ch : 'D';
        return (
          <span
            key={`${letter}-${idx}`}
            className={`w-5 h-5 inline-flex items-center justify-center rounded-sm border text-[10px] font-bold font-[family-name:var(--font-mono)] leading-none ${outcomeClass(letter)}`}
          >
            {letter}
          </span>
        );
      })}
    </div>
  );
}

function RecentMatchRow({ match }: { match: FixtureH2hFormMatch }) {
  const dateLabel = formatShortDate(match.date);
  return (
    <div className="flex items-center justify-between gap-2 py-1.5 text-xs">
      <div className="min-w-0 flex items-center gap-1.5">
        <span className="text-[10px] font-[family-name:var(--font-mono)] text-slate-400 dark:text-slate-500 shrink-0 w-3 text-center">
          {match.isHome ? 'H' : 'A'}
        </span>
        <span className="text-slate-700 dark:text-slate-300 truncate">{match.opponent}</span>
        {dateLabel && (
          <span className="hidden sm:inline text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
            {dateLabel}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="font-[family-name:var(--font-mono)] tabular-nums font-medium text-slate-800 dark:text-slate-200">
          {match.score}
        </span>
        <span
          className={`w-4 h-4 inline-flex items-center justify-center rounded-sm border text-[9px] font-bold font-[family-name:var(--font-mono)] leading-none ${outcomeClass(match.outcome)}`}
        >
          {match.outcome}
        </span>
      </div>
    </div>
  );
}

export function FixtureH2hPanel({
  fixture,
  stats,
  loading,
  error,
  onRetry,
  onViewHistory,
  onPredictScore,
}: FixtureH2hPanelProps) {
  if (loading) {
    return (
      <div className="py-5 space-y-4 animate-pulse" aria-busy="true" aria-label="Loading match statistics">
        <div className="flex items-center justify-between">
          <div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-3 w-32 rounded bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-800" />
        </div>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <div className="h-3.5 w-10 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-3.5 w-10 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <div className="h-3.5 w-10 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-24 rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-3.5 w-10 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="h-24 rounded-md bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-24 rounded-md bg-slate-100 dark:bg-slate-800/70" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-7 px-4 text-center space-y-3">
        <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
          <AlertCircle className="w-4 h-4" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{error}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Form strings shown on this card remain available while stats refresh.
          </p>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry Stats
        </button>
      </div>
    );
  }

  const homeFormStr = stats?.home.formString || fixture.homeForm || '';
  const awayFormStr = stats?.away.formString || fixture.awayForm || '';
  const hasCoreStats =
    stats &&
    (stats.home.possessionPct !== null ||
      stats.away.possessionPct !== null ||
      stats.home.shotsOnTarget !== null ||
      stats.away.shotsOnTarget !== null);

  return (
    <div className="py-4 space-y-5">
      {/* Matchup Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <ClubShield name={fixture.homeTeam} short={fixture.homeShort} color={fixture.homeColor} size="sm" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {fixture.homeShort || fixture.homeTeam}
            </p>
            <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
              <span className="inline-block w-2 h-2 rounded-full bg-[#0A7B48] dark:bg-emerald-500" />
              <span>Home</span>
            </div>
          </div>
        </div>

        <div className="text-center shrink-0">
          <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
            <BarChart3 className="w-3.5 h-3.5 text-[#0A7B48] dark:text-emerald-400" />
            <span>{stats?.sourceMode === 'live_match' ? 'Match Stats' : 'Form Averages'}</span>
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            {stats?.sampleLabel || 'Recent form snapshot'}
          </p>
        </div>

        <div className="flex items-center gap-2 min-w-0 flex-row-reverse text-right">
          <ClubShield name={fixture.awayTeam} short={fixture.awayShort} color={fixture.awayColor} size="sm" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {fixture.awayShort || fixture.awayTeam}
            </p>
            <div className="flex items-center justify-end gap-1 text-[10px] text-slate-500 dark:text-slate-400">
              <span>Away</span>
              <span className="inline-block w-2 h-2 rounded-full bg-slate-700 dark:bg-slate-400" />
            </div>
          </div>
        </div>
      </div>

      {/* Key Comparison Bars: Possession & Shots on Target */}
      <div className="space-y-3.5">
        <StatComparisonBar
          label="Possession"
          homeValue={stats?.home.possessionPct ?? null}
          awayValue={stats?.away.possessionPct ?? null}
          suffix="%"
          highlight
        />
        <StatComparisonBar
          label="Shots on Target"
          homeValue={stats?.home.shotsOnTarget ?? null}
          awayValue={stats?.away.shotsOnTarget ?? null}
          highlight
        />
        {hasCoreStats && (stats?.home.totalShots !== null || stats?.away.totalShots !== null) && (
          <StatComparisonBar
            label="Total Shots"
            homeValue={stats?.home.totalShots ?? null}
            awayValue={stats?.away.totalShots ?? null}
          />
        )}
        {hasCoreStats && (stats?.home.corners !== null || stats?.away.corners !== null) && (
          <StatComparisonBar
            label="Corners"
            homeValue={stats?.home.corners ?? null}
            awayValue={stats?.away.corners ?? null}
          />
        )}
        {!hasCoreStats && (
          <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
            Possession and shots on target appear once recent boxscores or live kickoff feeds are published.
          </p>
        )}
      </div>

      {/* Win Probability Progression Chart (Recharts) */}
      <FixtureWinProbabilityChart fixture={fixture} stats={stats} />

      {/* Recent Form Breakdown */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-slate-100 dark:border-slate-800">
        {[
          {
            label: fixture.homeTeam,
            form: homeFormStr,
            summary: stats?.home,
          },
          {
            label: fixture.awayTeam,
            form: awayFormStr,
            summary: stats?.away,
          },
        ].map((side) => {
          const matches = side.summary?.recentMatches || [];
          const hasRecord = side.summary && (side.summary.wins + side.summary.draws + side.summary.losses > 0);
          return (
            <div key={side.label} className="space-y-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {side.label}
                </p>
                <FormStrip formString={side.form} />
              </div>
              {hasRecord && side.summary && (
                <p className="text-[11px] font-[family-name:var(--font-mono)] tabular-nums text-slate-500 dark:text-slate-400">
                  {side.summary.wins}W–{side.summary.draws}D–{side.summary.losses}L
                  {matches.length > 0 && ` · ${side.summary.goalsFor}:${side.summary.goalsAgainst} goals`}
                </p>
              )}
              {matches.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800/80">
                  {matches.map((m, idx) => (
                    <RecentMatchRow key={`${m.date}-${m.opponent}-${idx}`} match={m} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Head-to-Head Meetings */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Recent Head-to-Head
          </h4>
          {stats?.meetings && stats.meetings.length > 0 && (
            <span className="text-[10px] font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400">
              Last {stats.meetings.length} meeting{stats.meetings.length === 1 ? '' : 's'}
            </span>
          )}
        </div>

        {stats?.meetings && stats.meetings.length > 0 ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 rounded-md border border-slate-200/80 dark:border-slate-800 px-3">
            {stats.meetings.map((mt, idx) => (
              <div
                key={`${mt.date}-${idx}`}
                className="py-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs"
              >
                <span className="text-slate-700 dark:text-slate-300 text-right truncate">
                  {mt.homeTeam}
                </span>
                <div className="text-center px-2">
                  <span className="font-[family-name:var(--font-mono)] font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {mt.homeScore}–{mt.awayScore}
                  </span>
                  {mt.date && (
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight">
                      {formatShortDate(mt.date)}
                    </p>
                  )}
                </div>
                <span className="text-slate-700 dark:text-slate-300 text-left truncate">
                  {mt.awayTeam}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No recent head-to-head fixture appeared in the current season schedule window.
          </p>
        )}
      </div>

      {/* Footer Quick Actions */}
      {(onPredictScore || onViewHistory) && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
          {onViewHistory && (
            <button
              type="button"
              onClick={() => onViewHistory(fixture.homeTeam, fixture.awayTeam)}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              Full H2H History
            </button>
          )}
          {onPredictScore && (
            <button
              type="button"
              onClick={() => onPredictScore(fixture.homeTeam, fixture.awayTeam)}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] text-xs font-semibold text-white bg-[#0A7B48] hover:bg-[#08653B] dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-md transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Score Analysis
            </button>
          )}
        </div>
      )}
    </div>
  );
}
