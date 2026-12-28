import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Flag,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ClubShield } from './ClubShield';
import type { LiveMatch, MatchDetails } from '../types';

interface MatchStatsComparisonTabProps {
  matches: LiveMatch[];
  scoresLoading: boolean;
  dayOffset: number;
  onSelectDayOffset: (offset: number) => void;
  onOpenMatchDetails: (leagueCode: string, eventId: string) => void;
  onPredictScore: (homeTeam: string, awayTeam: string) => void;
  onRefreshScores: () => void;
  scoresUpdatedAt?: string;
}

const DAY_CHIPS = [
  { offset: -1, label: 'Yesterday' },
  { offset: 0, label: 'Today' },
  { offset: 1, label: 'Tomorrow' },
];

const DETAILS_CACHE_FRESH_MS = 60_000;
const detailsCache = new Map<string, { at: number; data: MatchDetails }>();
const detailsInFlight = new Map<string, Promise<MatchDetails | null>>();

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getEventId(match: LiveMatch): string {
  const parts = match.id.split('_');
  const id = parts[parts.length - 1] || '';
  return /^\d+$/.test(id) ? id : '';
}

function parseStatPair(
  details: MatchDetails | null | undefined,
  statName: string,
): { home: number; away: number } | undefined {
  const row = details?.stats?.find((s) => s.name === statName);
  if (!row) return undefined;
  const h = Number.parseFloat(String(row.homeValue).replace(/[^0-9.\-]/g, ''));
  const a = Number.parseFloat(String(row.awayValue).replace(/[^0-9.\-]/g, ''));
  if (!Number.isFinite(h) || !Number.isFinite(a) || h < 0 || a < 0) return undefined;
  return { home: h, away: a };
}

function extractStatsSummary(match: LiveMatch, details?: MatchDetails | null) {
  const possRaw = parseStatPair(details, 'possessionPct') ?? match.stats?.possession;
  const possession =
    possRaw && possRaw.home + possRaw.away > 0
      ? (() => {
          const total = possRaw.home + possRaw.away;
          const homePct = Math.max(0, Math.min(100, Math.round((possRaw.home / total) * 100)));
          return { home: homePct, away: Math.max(0, 100 - homePct) };
        })()
      : undefined;

  const foulsRaw = parseStatPair(details, 'foulsCommitted') ?? match.stats?.fouls;
  const fouls = foulsRaw
    ? { home: Math.round(foulsRaw.home), away: Math.round(foulsRaw.away) }
    : undefined;

  const cornersRaw = parseStatPair(details, 'wonCorners') ?? match.stats?.corners;
  const corners = cornersRaw
    ? { home: Math.round(cornersRaw.home), away: Math.round(cornersRaw.away) }
    : undefined;

  const sotRaw = parseStatPair(details, 'shotsOnTarget') ?? match.stats?.shotsOnTarget;
  const shotsOnTarget = sotRaw
    ? { home: Math.round(sotRaw.home), away: Math.round(sotRaw.away) }
    : undefined;

  const totalShotsRaw = parseStatPair(details, 'totalShots');
  const totalShots = totalShotsRaw
    ? { home: Math.round(totalShotsRaw.home), away: Math.round(totalShotsRaw.away) }
    : undefined;

  const yellowRaw = parseStatPair(details, 'yellowCards');
  const yellowCards = yellowRaw
    ? { home: Math.round(yellowRaw.home), away: Math.round(yellowRaw.away) }
    : undefined;

  const savesRaw = parseStatPair(details, 'saves');
  const saves = savesRaw
    ? { home: Math.round(savesRaw.home), away: Math.round(savesRaw.away) }
    : undefined;

  return { possession, fouls, corners, shotsOnTarget, totalShots, yellowCards, saves };
}

async function fetchMatchDetailsCached(
  leagueCode: string,
  eventId: string,
  force = false,
): Promise<{ status: 'ok'; data: MatchDetails } | { status: 'rate_limited' } | { status: 'error' }> {
  const key = `${leagueCode}:${eventId}`;
  const cached = detailsCache.get(key);
  if (!force && cached && Date.now() - cached.at < DETAILS_CACHE_FRESH_MS) {
    return { status: 'ok', data: cached.data };
  }

  let promise = detailsInFlight.get(key);
  if (!promise) {
    promise = (async () => {
      const resp = await fetch(
        `/api/match-details/${encodeURIComponent(leagueCode)}/${encodeURIComponent(eventId)}`,
      );
      if (resp.status === 429) {
        throw new Error('HTTP_429');
      }
      if (!resp.ok) return null;
      const json = (await resp.json()) as MatchDetails;
      if (!json || typeof json !== 'object' || !Array.isArray(json.stats)) return null;
      detailsCache.set(key, { at: Date.now(), data: json });
      return json;
    })().finally(() => {
      detailsInFlight.delete(key);
    });
    detailsInFlight.set(key, promise);
  }

  try {
    const data = await promise;
    if (data) return { status: 'ok', data };
    if (cached?.data) return { status: 'ok', data: cached.data };
    return { status: 'error' };
  } catch (err) {
    if (cached?.data) return { status: 'ok', data: cached.data };
    if (err instanceof Error && err.message === 'HTTP_429') {
      return { status: 'rate_limited' };
    }
    return { status: 'error' };
  }
}

function CrestThumb({ src, name, size = 'sm' }: { src?: string; name: string; size?: 'xs' | 'sm' | 'md' }) {
  const [failed, setFailed] = useState(false);
  const cls = size === 'xs' ? 'w-4 h-4' : size === 'md' ? 'w-9 h-9 sm:w-10 sm:h-10' : 'w-5 h-5';
  if (src && !failed && isSafeHttpUrl(src)) {
    return (
      <img
        src={src}
        alt={`${name} crest`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${cls} object-contain shrink-0`}
      />
    );
  }
  return <ClubShield name={name} size={size === 'md' ? 'md' : size === 'xs' ? 'xs' : 'sm'} />;
}

interface SplitBarRowProps {
  label: string;
  homeTeam: string;
  awayTeam: string;
  values?: { home: number; away: number };
  suffix?: string;
  tone?: 'emerald' | 'amber' | 'sky';
  icon?: React.ReactNode;
  size?: 'lg' | 'sm';
  loading?: boolean;
}

function SplitStatBar({
  label,
  homeTeam,
  awayTeam,
  values,
  suffix = '',
  tone = 'emerald',
  icon,
  size = 'lg',
  loading = false,
}: SplitBarRowProps) {
  const total = values ? values.home + values.away : 0;
  const homePct = values
    ? total > 0
      ? Math.round((values.home / total) * 100)
      : 50
    : 0;
  const awayPct = values ? Math.max(0, 100 - homePct) : 0;
  const homeLeads = Boolean(values && values.home > values.away);
  const awayLeads = Boolean(values && values.away > values.home);

  const barColors =
    tone === 'amber'
      ? {
          home: 'bg-amber-500 dark:bg-amber-400',
          away: 'bg-slate-400 dark:bg-slate-500',
          homeText: 'text-amber-600 dark:text-amber-400',
        }
      : tone === 'sky'
        ? {
            home: 'bg-sky-600 dark:bg-sky-400',
            away: 'bg-slate-400 dark:bg-slate-500',
            homeText: 'text-sky-700 dark:text-sky-300',
          }
        : {
            home: 'bg-[#0F7A4A] dark:bg-emerald-500',
            away: 'bg-slate-400 dark:bg-slate-500',
            homeText: 'text-[#0F7A4A] dark:text-emerald-400',
          };

  const trackHeight = size === 'lg' ? 'h-2.5' : 'h-2';

  return (
    <div className={size === 'lg' ? 'space-y-1.5' : 'space-y-1'}>
      <div className="flex items-center justify-between gap-2">
        <span
          className={`font-[family-name:var(--font-mono)] tabular-nums transition-colors duration-300 ${
            size === 'lg' ? 'text-sm sm:text-base' : 'text-xs'
          } ${homeLeads ? `font-bold ${barColors.homeText}` : 'font-medium text-[var(--ao-ink-muted)]'}`}
        >
          {values ? `${values.home}${suffix}` : loading ? '…' : '—'}
        </span>

        <span
          className={`inline-flex items-center gap-1 font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)] ${
            size === 'lg' ? 'text-[11px]' : 'text-[10px]'
          }`}
        >
          {icon}
          {label}
        </span>

        <span
          className={`font-[family-name:var(--font-mono)] tabular-nums transition-colors duration-300 ${
            size === 'lg' ? 'text-sm sm:text-base' : 'text-xs'
          } ${awayLeads ? 'font-bold text-[var(--ao-ink)]' : 'font-medium text-[var(--ao-ink-muted)]'}`}
        >
          {values ? `${values.away}${suffix}` : loading ? '…' : '—'}
        </span>
      </div>

      <div
        role="progressbar"
        aria-label={
          values
            ? `${label}: ${homeTeam} ${values.home}${suffix}, ${awayTeam} ${values.away}${suffix}`
            : `${label}: awaiting match data`
        }
        aria-valuenow={values ? homePct : 0}
        aria-valuemin={0}
        aria-valuemax={100}
        className={`relative ${trackHeight} w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800`}
      >
        {values && (
          <>
            <div
              className={`h-full ${barColors.home} transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] motion-reduce:transition-none`}
              style={{ width: `${homePct}%` }}
            />
            <div
              className={`h-full ${barColors.away} transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] motion-reduce:transition-none`}
              style={{ width: `${awayPct}%` }}
            />
          </>
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-[1px] -translate-x-1/2 bg-white/80 dark:bg-slate-950/80"
        />
      </div>
    </div>
  );
}

function formatUpdatedClock(iso?: string): string {
  if (!iso) return 'Refresh';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Refresh';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function MatchStatsComparisonTab({
  matches,
  scoresLoading,
  dayOffset,
  onSelectDayOffset,
  onOpenMatchDetails,
  onPredictScore,
  onRefreshScores,
  scoresUpdatedAt,
}: MatchStatsComparisonTabProps) {
  const [liveOnlyFilter, setLiveOnlyFilter] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const [detailsById, setDetailsById] = useState<Record<string, MatchDetails>>({});
  const [detailLoadingId, setDetailLoadingId] = useState<string>('');
  const [detailNotice, setDetailNotice] = useState<string>('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only live ('in') and finished ('post') matches have statistical comparisons
  const statCandidates = useMemo(() => {
    const active = matches.filter((m) => m.state === 'in' || m.state === 'post');
    return [...active].sort((a, b) => {
      if (a.state !== b.state) return a.state === 'in' ? -1 : 1;
      const aHas = Boolean(a.stats?.possession || a.stats?.fouls || a.stats?.corners);
      const bHas = Boolean(b.stats?.possession || b.stats?.fouls || b.stats?.corners);
      if (aHas !== bHas) return aHas ? -1 : 1;
      return Date.parse(b.kickoffAt) - Date.parse(a.kickoffAt);
    });
  }, [matches]);

  const liveCandidateCount = useMemo(
    () => statCandidates.filter((m) => m.state === 'in').length,
    [statCandidates],
  );

  const visibleCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return statCandidates.filter((m) => {
      if (liveOnlyFilter && m.state !== 'in') return false;
      if (q) {
        const hay = `${m.homeTeam} ${m.awayTeam} ${m.leagueName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [statCandidates, liveOnlyFilter, searchQuery]);

  // Keep selectedMatchId pointed at a valid visible match
  const selectedMatch = useMemo(() => {
    if (selectedMatchId) {
      const exact = visibleCandidates.find((m) => m.id === selectedMatchId);
      if (exact) return exact;
    }
    return visibleCandidates[0] || null;
  }, [visibleCandidates, selectedMatchId]);

  const loadSelectedDetails = useCallback(
    async (match: LiveMatch, force = false) => {
      const evId = getEventId(match);
      if (!evId) return;
      if (!force && !detailsCache.has(`${match.leagueCode}:${evId}`)) {
        setDetailLoadingId(match.id);
      }
      setDetailNotice('');
      const res = await fetchMatchDetailsCached(match.leagueCode, evId, force);
      if (!mountedRef.current) return;
      if (res.status === 'ok') {
        setDetailsById((prev) => ({ ...prev, [match.id]: res.data }));
      } else if (res.status === 'rate_limited') {
        setDetailNotice('Detailed corners & boxscore refresh paused briefly due to traffic.');
      }
      setDetailLoadingId((curr) => (curr === match.id ? '' : curr));
    },
    [],
  );

  useEffect(() => {
    if (!selectedMatch) return;
    void loadSelectedDetails(selectedMatch, false);
    if (selectedMatch.state !== 'in') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadSelectedDetails(selectedMatch, true);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [selectedMatch, loadSelectedDetails]);

  const selectedDetails = selectedMatch ? detailsById[selectedMatch.id] || null : null;
  const selectedSummary = useMemo(
    () => (selectedMatch ? extractStatsSummary(selectedMatch, selectedDetails) : null),
    [selectedMatch, selectedDetails],
  );
  const isSelectedLoading = Boolean(selectedMatch && detailLoadingId === selectedMatch.id);

  const cornerChartData = useMemo(() => {
    const withCorners: Array<{
      matchId: string;
      label: string;
      fullLabel: string;
      homeTeam: string;
      awayTeam: string;
      homeCorners: number;
      awayCorners: number;
      totalCorners: number;
      isSelected: boolean;
      state: LiveMatch['state'];
    }> = [];

    for (const m of visibleCandidates) {
      const summary = extractStatsSummary(m, detailsById[m.id]);
      if (!summary.corners) continue;
      const shortHome = m.homeTeam.split(' ')[0].slice(0, 6);
      const shortAway = m.awayTeam.split(' ')[0].slice(0, 6);
      withCorners.push({
        matchId: m.id,
        label: `${shortHome} v ${shortAway}`,
        fullLabel: `${m.homeTeam} vs ${m.awayTeam}`,
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        homeCorners: summary.corners.home,
        awayCorners: summary.corners.away,
        totalCorners: summary.corners.home + summary.corners.away,
        isSelected: m.id === selectedMatch?.id,
        state: m.state,
      });
    }

    // Keep selected match first if present, up to 6 matches for readable chart bars
    const selectedItem = withCorners.find((x) => x.isSelected);
    const others = withCorners.filter((x) => !x.isSelected);
    return (selectedItem ? [selectedItem, ...others] : others).slice(0, 6);
  }, [visibleCandidates, detailsById, selectedMatch?.id]);

  // Also gently hydrate corners for the top 4 visible matches that are missing corners
  // (sequentially via cached fetcher, capped at 4 to avoid burst rate limits)
  useEffect(() => {
    if (visibleCandidates.length === 0) return;
    let cancelled = false;
    const needingCorners = visibleCandidates
      .filter((m) => m.id !== selectedMatch?.id && !m.stats?.corners && !detailsById[m.id])
      .slice(0, 4);
    if (needingCorners.length === 0) return;

    void (async () => {
      for (const m of needingCorners) {
        if (cancelled) return;
        const evId = getEventId(m);
        if (!evId) continue;
        const res = await fetchMatchDetailsCached(m.leagueCode, evId, false);
        if (cancelled) return;
        if (res.status === 'ok') {
          setDetailsById((prev) => (prev[m.id] ? prev : { ...prev, [m.id]: res.data }));
        } else if (res.status === 'rate_limited') {
          break;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [visibleCandidates, selectedMatch?.id, detailsById]);

  return (
    <div className="space-y-4">
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md p-2.5">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {DAY_CHIPS.map((chip) => (
            <button
              key={chip.offset}
              type="button"
              onClick={() => {
                onSelectDayOffset(chip.offset);
                setLiveOnlyFilter(false);
              }}
              className={`px-2.5 py-1.5 min-h-[32px] text-[11px] font-bold uppercase tracking-wide rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                dayOffset === chip.offset
                  ? 'bg-[#001E28] dark:bg-[#E11D48] text-white'
                  : 'text-[var(--ao-ink-muted)] hover:bg-[var(--ao-band)] hover:text-[var(--ao-ink)]'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter match..."
              aria-label="Filter match statistics by team or league"
              className="pl-8 pr-2.5 py-1 min-h-[32px] w-36 sm:w-44 text-xs bg-[var(--ao-surface-elevated)] text-[var(--ao-ink)] placeholder:text-slate-400 border border-[var(--ao-line)] rounded-sm focus:outline-none focus:ring-2 focus:ring-[#E11D48]/30 focus:border-[#E11D48]"
            />
          </div>

          {liveCandidateCount > 0 && (
            <button
              type="button"
              onClick={() => setLiveOnlyFilter((v) => !v)}
              className={`px-2.5 py-1 min-h-[32px] inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide rounded-sm border transition-colors cursor-pointer whitespace-nowrap ${
                liveOnlyFilter
                  ? 'bg-[#E11D48] border-[#E11D48] text-white'
                  : 'bg-[var(--ao-surface)] border-[#E11D48]/40 text-[#E11D48] dark:text-[#FF3366] hover:bg-[#E11D48]/10'
              }`}
            >
              LIVE ({liveCandidateCount})
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onRefreshScores();
              if (selectedMatch) void loadSelectedDetails(selectedMatch, true);
            }}
            disabled={scoresLoading}
            className="px-2.5 py-1 min-h-[32px] inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ao-ink-muted)] bg-[var(--ao-band)] rounded-sm hover:text-[var(--ao-ink)] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${scoresLoading ? 'animate-spin' : ''}`} />
            {formatUpdatedClock(scoresUpdatedAt)}
          </button>
        </div>
      </div>

      {detailNotice && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-300 font-medium">
          {detailNotice}
        </p>
      )}

      {scoresLoading && statCandidates.length === 0 ? (
        <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md p-6 flex items-center justify-center gap-2 text-xs text-[var(--ao-ink-muted)]">
          <Loader2 className="w-4 h-4 animate-spin text-[#E11D48]" />
          Loading live match statistics...
        </div>
      ) : visibleCandidates.length === 0 ? (
        <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md px-6 py-12 text-center space-y-3">
          <Calendar className="w-6 h-6 mx-auto text-slate-400" />
          <p className="text-sm font-semibold text-[var(--ao-ink)]">
            {liveOnlyFilter
              ? 'No live matches in play right now.'
              : 'No live or finished match stats available for this day yet.'}
          </p>
          <p className="text-xs text-[var(--ao-ink-muted)] max-w-md mx-auto">
            Possession, fouls, and corner statistics appear once matches kick off. Check yesterday&apos;s
            results to compare recent full-time match stats.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {liveOnlyFilter && (
              <button
                type="button"
                onClick={() => setLiveOnlyFilter(false)}
                className="px-4 py-2 min-h-[36px] text-xs font-semibold text-[var(--ao-ink)] bg-[var(--ao-band)] rounded-sm hover:opacity-90 transition-opacity cursor-pointer"
              >
                Show Finished Stats
              </button>
            )}
            {dayOffset !== -1 && (
              <button
                type="button"
                onClick={() => {
                  setLiveOnlyFilter(false);
                  onSelectDayOffset(-1);
                }}
                className="px-4 py-2 min-h-[36px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-sm hover:bg-[#0B613A] transition-colors cursor-pointer"
              >
                View Yesterday&apos;s Match Stats
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Spotlight Head-to-Head Comparison Card */}
          {selectedMatch && selectedSummary && (
            <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-[var(--ao-band)] border-b border-[var(--ao-line)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <BarChart3 className="w-3.5 h-3.5 text-[#E11D48] dark:text-[#FF3366] shrink-0" />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ao-ink)] truncate">
                    {selectedMatch.leagueName}
                  </span>
                  <span
                    className={`font-[family-name:var(--font-mono)] text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-sm whitespace-nowrap ${
                      selectedMatch.state === 'in'
                        ? 'bg-[#E11D48]/15 text-[#E11D48] dark:text-[#FF3366]'
                        : 'bg-slate-200/70 dark:bg-slate-800 text-[var(--ao-ink-muted)]'
                    }`}
                  >
                    {selectedMatch.state === 'in' ? selectedMatch.statusDetail || 'LIVE' : 'FT'}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPredictScore(selectedMatch.homeTeam, selectedMatch.awayTeam)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F7A4A] dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    AI Predict
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const evId = getEventId(selectedMatch);
                      if (evId) onOpenMatchDetails(selectedMatch.leagueCode, evId);
                    }}
                    className="text-[11px] font-semibold text-[var(--ao-ink-muted)] hover:text-[var(--ao-ink)] cursor-pointer"
                  >
                    Full Match &rarr;
                  </button>
                </div>
              </div>

              {/* Scoreline Header */}
              <div className="px-4 sm:px-6 pt-5 pb-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-[var(--ao-line)]">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <CrestThumb src={selectedMatch.homeLogo} name={selectedMatch.homeTeam} size="md" />
                  <div className="min-w-0">
                    <p className="font-[family-name:var(--font-display)] text-sm sm:text-lg font-bold text-[var(--ao-ink)] truncate">
                      {selectedMatch.homeTeam}
                    </p>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)]">
                      Home
                    </p>
                  </div>
                </div>

                <div className="text-center px-2">
                  <div className="font-[family-name:var(--font-mono)] text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-[var(--ao-ink)] whitespace-nowrap">
                    <span>{selectedMatch.homeScore || '0'}</span>
                    <span className="mx-1.5 text-[var(--ao-ink-subtle)]">–</span>
                    <span>{selectedMatch.awayScore || '0'}</span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 sm:gap-3 min-w-0 text-right">
                  <div className="min-w-0">
                    <p className="font-[family-name:var(--font-display)] text-sm sm:text-lg font-bold text-[var(--ao-ink)] truncate">
                      {selectedMatch.awayTeam}
                    </p>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)]">
                      Away
                    </p>
                  </div>
                  <CrestThumb src={selectedMatch.awayLogo} name={selectedMatch.awayTeam} size="md" />
                </div>
              </div>

              {/* Core Live Stats Comparison: Possession, Fouls, Corners */}
              <div className="p-4 sm:p-6 space-y-5">
                <SplitStatBar
                  label="Possession"
                  homeTeam={selectedMatch.homeTeam}
                  awayTeam={selectedMatch.awayTeam}
                  values={selectedSummary.possession}
                  suffix="%"
                  tone="emerald"
                  size="lg"
                  loading={isSelectedLoading}
                />

                <SplitStatBar
                  label="Fouls Committed"
                  homeTeam={selectedMatch.homeTeam}
                  awayTeam={selectedMatch.awayTeam}
                  values={selectedSummary.fouls}
                  tone="amber"
                  icon={<ShieldAlert className="w-3.5 h-3.5 text-amber-500" />}
                  size="lg"
                  loading={isSelectedLoading}
                />

                <SplitStatBar
                  label="Corners"
                  homeTeam={selectedMatch.homeTeam}
                  awayTeam={selectedMatch.awayTeam}
                  values={selectedSummary.corners}
                  tone="sky"
                  icon={<Flag className="w-3.5 h-3.5 text-sky-500" />}
                  size="lg"
                  loading={isSelectedLoading}
                />

                {/* Secondary boxscore metrics */}
                {(selectedSummary.shotsOnTarget ||
                  selectedSummary.totalShots ||
                  selectedSummary.yellowCards ||
                  selectedSummary.saves) && (
                  <div className="pt-4 border-t border-[var(--ao-line)] grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
                    {selectedSummary.shotsOnTarget && (
                      <SplitStatBar
                        label="Shots on Target"
                        homeTeam={selectedMatch.homeTeam}
                        awayTeam={selectedMatch.awayTeam}
                        values={selectedSummary.shotsOnTarget}
                        tone="emerald"
                        size="sm"
                      />
                    )}
                    {selectedSummary.totalShots && (
                      <SplitStatBar
                        label="Total Shots"
                        homeTeam={selectedMatch.homeTeam}
                        awayTeam={selectedMatch.awayTeam}
                        values={selectedSummary.totalShots}
                        tone="emerald"
                        size="sm"
                      />
                    )}
                    {selectedSummary.yellowCards && (
                      <SplitStatBar
                        label="Yellow Cards"
                        homeTeam={selectedMatch.homeTeam}
                        awayTeam={selectedMatch.awayTeam}
                        values={selectedSummary.yellowCards}
                        tone="amber"
                        size="sm"
                      />
                    )}
                    {selectedSummary.saves && (
                      <SplitStatBar
                        label="Saves"
                        homeTeam={selectedMatch.homeTeam}
                        awayTeam={selectedMatch.awayTeam}
                        values={selectedSummary.saves}
                        tone="sky"
                        size="sm"
                      />
                    )}
                  </div>
                )}

                {isSelectedLoading && !selectedDetails && (
                  <p className="text-[11px] text-[var(--ao-ink-subtle)] flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Fetching corner &amp; boxscore details...
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Dedicated Corner Kicks Comparison Bar & Chart */}
          {selectedMatch && selectedSummary && (
            <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-[var(--ao-band)] border-b border-[var(--ao-line)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Flag className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ao-ink)]">
                    Corner Kicks Comparison
                  </span>
                  {selectedMatch.state === 'in' && (
                    <span className="font-[family-name:var(--font-mono)] text-[10px] font-bold text-[#E11D48] dark:text-[#FF3366]">
                      LIVE
                    </span>
                  )}
                </div>
                {selectedSummary.corners && (
                  <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold tabular-nums text-[var(--ao-ink-muted)]">
                    Total:{' '}
                    <span className="text-[var(--ao-ink)] font-bold">
                      {selectedSummary.corners.home + selectedSummary.corners.away}
                    </span>
                  </span>
                )}
              </div>

              <div className="p-4 sm:p-5 space-y-5">
                {(() => {
                  const corners = selectedSummary.corners;
                  const total = corners ? corners.home + corners.away : 0;
                  const homeShare = corners
                    ? total > 0
                      ? Math.round((corners.home / total) * 100)
                      : 50
                    : 0;
                  const awayShare = corners ? Math.max(0, 100 - homeShare) : 0;
                  const diff = corners ? corners.home - corners.away : 0;
                  const leaderText = !corners
                    ? 'Awaiting corner data'
                    : diff === 0
                      ? 'Level on corners'
                      : diff > 0
                        ? `${selectedMatch.homeTeam} +${diff}`
                        : `${selectedMatch.awayTeam} +${Math.abs(diff)}`;

                  return (
                    <>
                      {/* Dedicated visual corner kicks share bar */}
                      <div className="space-y-2">
                        <div className="flex items-end justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)] truncate">
                              {selectedMatch.homeTeam}
                            </p>
                            <div className="flex items-baseline gap-1.5">
                              <span
                                className={`font-[family-name:var(--font-mono)] text-2xl font-bold tabular-nums leading-none ${
                                  diff > 0
                                    ? 'text-sky-600 dark:text-sky-400'
                                    : 'text-[var(--ao-ink)]'
                                }`}
                              >
                                {corners ? corners.home : isSelectedLoading ? '…' : '—'}
                              </span>
                              {corners && (
                                <span className="font-[family-name:var(--font-mono)] text-[11px] font-medium text-[var(--ao-ink-subtle)] tabular-nums">
                                  ({homeShare}%)
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-center pb-0.5 shrink-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ao-ink-muted)]">
                              {leaderText}
                            </span>
                          </div>

                          <div className="min-w-0 text-right">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)] truncate">
                              {selectedMatch.awayTeam}
                            </p>
                            <div className="flex items-baseline justify-end gap-1.5">
                              {corners && (
                                <span className="font-[family-name:var(--font-mono)] text-[11px] font-medium text-[var(--ao-ink-subtle)] tabular-nums">
                                  ({awayShare}%)
                                </span>
                              )}
                              <span
                                className={`font-[family-name:var(--font-mono)] text-2xl font-bold tabular-nums leading-none ${
                                  diff < 0
                                    ? 'text-sky-600 dark:text-sky-400'
                                    : 'text-[var(--ao-ink)]'
                                }`}
                              >
                                {corners ? corners.away : isSelectedLoading ? '…' : '—'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div
                          role="progressbar"
                          aria-label={
                            corners
                              ? `Corner kicks share: ${selectedMatch.homeTeam} ${corners.home} (${homeShare}%), ${selectedMatch.awayTeam} ${corners.away} (${awayShare}%)`
                              : 'Corner kicks share awaiting data'
                          }
                          aria-valuenow={corners ? homeShare : 0}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="relative h-3.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800"
                        >
                          {corners && (
                            <>
                              <div
                                className="h-full bg-sky-600 dark:bg-sky-400 transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] motion-reduce:transition-none"
                                style={{ width: `${homeShare}%` }}
                              />
                              <div
                                className="h-full bg-slate-400 dark:bg-slate-500 transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] motion-reduce:transition-none"
                                style={{ width: `${awayShare}%` }}
                              />
                            </>
                          )}
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-white/90 dark:bg-slate-950/90"
                          />
                        </div>
                      </div>

                      {/* Real derived corner metrics strip */}
                      {corners && (
                        <div className="grid grid-cols-3 gap-2.5">
                          <div className="rounded-sm border border-[var(--ao-line)] bg-[var(--ao-surface-elevated)] px-3 py-2 text-center">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)]">
                              Total Corners
                            </p>
                            <p className="font-[family-name:var(--font-mono)] text-base font-bold tabular-nums text-[var(--ao-ink)]">
                              {total}
                            </p>
                          </div>
                          <div className="rounded-sm border border-[var(--ao-line)] bg-[var(--ao-surface-elevated)] px-3 py-2 text-center">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)]">
                              Corner Diff
                            </p>
                            <p className="font-[family-name:var(--font-mono)] text-base font-bold tabular-nums text-[var(--ao-ink)]">
                              {diff === 0 ? '0' : `${diff > 0 ? '+' : ''}${diff}`}
                            </p>
                          </div>
                          <div className="rounded-sm border border-[var(--ao-line)] bg-[var(--ao-surface-elevated)] px-3 py-2 text-center">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)]">
                              Over / Under 9.5
                            </p>
                            <p className="font-[family-name:var(--font-mono)] text-xs font-bold uppercase text-[var(--ao-ink)] mt-1">
                              {total > 9.5 ? 'Over 9.5' : 'Under 9.5'}
                            </p>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}

                {/* Interactive Recharts Corner Kicks Grouped Bar Chart */}
                <div className="pt-2 border-t border-[var(--ao-line)]">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ao-ink-muted)]">
                      {cornerChartData.length > 1
                        ? `Corner Kicks Across Matches (${cornerChartData.length})`
                        : 'Home vs Away Corner Kicks'}
                    </p>
                    {cornerChartData.length > 1 && (
                      <span className="text-[10px] text-[var(--ao-ink-subtle)]">
                        Click a match bar to focus
                      </span>
                    )}
                  </div>

                  {cornerChartData.length === 0 ? (
                    <div className="h-[180px] rounded-sm border border-dashed border-[var(--ao-line)] flex items-center justify-center text-xs text-[var(--ao-ink-subtle)] px-4 text-center">
                      {isSelectedLoading
                        ? 'Loading corner kicks chart data...'
                        : 'Corner kick totals have not been reported yet for these matches.'}
                    </div>
                  ) : (
                    <div className="h-[220px] w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={
                            cornerChartData.length === 1
                              ? [
                                  {
                                    ...cornerChartData[0],
                                    label: `${selectedMatch.homeTeam.split(' ')[0]} vs ${selectedMatch.awayTeam.split(' ')[0]}`,
                                  },
                                ]
                              : cornerChartData
                          }
                          margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                          barGap={6}
                          onClick={(state) => {
                            const activeLabel =
                              state && typeof state === 'object' && 'activeLabel' in state
                                ? String(state.activeLabel || '')
                                : '';
                            if (!activeLabel) return;
                            const hit = cornerChartData.find((d) => d.label === activeLabel);
                            if (hit) setSelectedMatchId(hit.matchId);
                          }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            vertical={false}
                            stroke="rgba(148, 163, 184, 0.25)"
                          />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: 'var(--ao-ink-muted)', fontSize: 11 }}
                            axisLine={{ stroke: 'rgba(148, 163, 184, 0.35)' }}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fill: 'var(--ao-ink-subtle)', fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(14, 165, 233, 0.08)' }}
                            contentStyle={{
                              backgroundColor: 'var(--ao-surface)',
                              border: '1px solid var(--ao-line)',
                              borderRadius: '6px',
                              fontSize: '12px',
                              color: 'var(--ao-ink)',
                            }}
                            labelFormatter={(_label, payload) => {
                              const row = payload?.[0]?.payload as
                                | (typeof cornerChartData)[number]
                                | undefined;
                              return row
                                ? `${row.fullLabel} (${row.totalCorners} total)`
                                : String(_label);
                            }}
                            formatter={(value, name, item) => {
                              const row = item?.payload as
                                | (typeof cornerChartData)[number]
                                | undefined;
                              const teamLabel =
                                name === 'homeCorners'
                                  ? row?.homeTeam || 'Home'
                                  : row?.awayTeam || 'Away';
                              return [`${value} corners`, teamLabel];
                            }}
                          />
                          <Legend
                            formatter={(value) =>
                              value === 'homeCorners' ? 'Home Corners' : 'Away Corners'
                            }
                            wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }}
                          />
                          <Bar
                            dataKey="homeCorners"
                            name="homeCorners"
                            fill="#0284C7"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={38}
                          />
                          <Bar
                            dataKey="awayCorners"
                            name="awayCorners"
                            fill="#64748B"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={38}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* All Matches Side-by-Side Comparison Matrix */}
          <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden">
            <div className="px-3.5 py-2 bg-[var(--ao-band)] border-b border-[var(--ao-line)] flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ao-ink)]">
                Match Comparison ({visibleCandidates.length})
              </span>
              <span className="hidden sm:inline text-[10px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)]">
                Possession · Fouls · Corners
              </span>
            </div>

            <div className="divide-y divide-[var(--ao-line)]">
              {visibleCandidates.map((m) => {
                const isSelected = selectedMatch?.id === m.id;
                const summary = extractStatsSummary(m, detailsById[m.id]);

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMatchId(m.id)}
                    className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F7A4A]/5 dark:bg-emerald-500/10 ring-1 ring-inset ring-[#0F7A4A]/40 dark:ring-emerald-500/40'
                        : 'hover:bg-[var(--ao-surface-elevated)]'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                      {/* Teams & score */}
                      <div className="lg:w-[270px] shrink-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ao-ink-subtle)] truncate">
                            {m.leagueName}
                          </span>
                          <span
                            className={`font-[family-name:var(--font-mono)] text-[10px] font-bold whitespace-nowrap ${
                              m.state === 'in'
                                ? 'text-[#E11D48] dark:text-[#FF3366]'
                                : 'text-[var(--ao-ink-subtle)]'
                            }`}
                          >
                            {m.state === 'in' ? m.statusDetail || 'LIVE' : 'FT'}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <CrestThumb src={m.homeLogo} name={m.homeTeam} size="xs" />
                              <span className="text-xs font-semibold text-[var(--ao-ink)] truncate">
                                {m.homeTeam}
                              </span>
                            </span>
                            <span className="font-[family-name:var(--font-mono)] text-xs font-bold tabular-nums text-[var(--ao-ink)]">
                              {m.homeScore || '0'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <CrestThumb src={m.awayLogo} name={m.awayTeam} size="xs" />
                              <span className="text-xs font-semibold text-[var(--ao-ink)] truncate">
                                {m.awayTeam}
                              </span>
                            </span>
                            <span className="font-[family-name:var(--font-mono)] text-xs font-bold tabular-nums text-[var(--ao-ink)]">
                              {m.awayScore || '0'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Three side-by-side stat comparisons */}
                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 min-w-0">
                        <SplitStatBar
                          label="Possession"
                          homeTeam={m.homeTeam}
                          awayTeam={m.awayTeam}
                          values={summary.possession}
                          suffix="%"
                          tone="emerald"
                          size="sm"
                        />
                        <SplitStatBar
                          label="Fouls"
                          homeTeam={m.homeTeam}
                          awayTeam={m.awayTeam}
                          values={summary.fouls}
                          tone="amber"
                          size="sm"
                        />
                        <SplitStatBar
                          label="Corners"
                          homeTeam={m.homeTeam}
                          awayTeam={m.awayTeam}
                          values={summary.corners}
                          tone="sky"
                          size="sm"
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
