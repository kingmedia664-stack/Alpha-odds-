import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  ExternalLink,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Search,
  Star,
  Tv,
  X,
} from 'lucide-react';
import { ClubShield } from './ClubShield';
import { LiveStreamModal } from './LiveStreamModal';
import { MatchDetailsModal } from './MatchDetailsModal';
import { MatchStatsComparisonTab } from './MatchStatsComparisonTab';
import { findMatchingStream, getProviderLabel, isValidHttpsUrl } from '../lib/streamPlayer';
import type {
  LiveMatch,
  LiveStream,
  MatchVideo,
  StandingsRow,
  TeamDirectoryEntry,
  TeamScheduleResponse,
} from '../types';

interface LiveCenterSectionProps {
  onPredictScore: (homeTeam: string, awayTeam: string) => void;
  onViewHistory: (homeTeam: string, awayTeam: string) => void;
  requestedTab?: {
    tab: 'scores' | 'stats' | 'standings' | 'teams' | 'videos';
    leagueCode?: string;
    dayOffset?: number;
    liveOnly?: boolean;
    nonce: number;
  } | null;
  onLiveCountChange?: (count: number) => void;
  onGoalAlert?: () => void;
  onMatchEvent?: (match: LiveMatch, kind: 'goal' | 'kickoff' | 'ft') => void;
  followedTeams?: TeamDirectoryEntry[];
  onToggleFollow?: (team: TeamDirectoryEntry) => void;
  liveStreams?: LiveStream[];
  isAdmin?: boolean;
}

function toEspnDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function formatShortDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function formatDayTab(offsetDays: number): string {
  const short = formatShortDate(offsetDays);
  if (offsetDays === -1) return `Yesterday · ${short}`;
  if (offsetDays === 0) return `Today · ${short}`;
  if (offsetDays === 1) return `Tomorrow · ${short}`;
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

function parseEspnDateToOffset(yyyymmdd: string): number | null {
  if (!/^\d{8}$/.test(yyyymmdd)) return null;
  const y = Number(yyyymmdd.slice(0, 4));
  const m = Number(yyyymmdd.slice(4, 6)) - 1;
  const d = Number(yyyymmdd.slice(6, 8));
  const target = new Date(y, m, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
}

function formatEspnDateLabel(yyyymmdd: string): string {
  if (!/^\d{8}$/.test(yyyymmdd)) return '';
  const d = new Date(Number(yyyymmdd.slice(0, 4)), Number(yyyymmdd.slice(4, 6)) - 1, Number(yyyymmdd.slice(6, 8)));
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

function formatMatchDateAndTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'TBD';
  return new Date(ts).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatKickoffTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'TBD';
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatDateTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'TBD';
  return new Date(ts).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatUpdatedAt(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const p = new URL(raw);
    return p.protocol === 'https:' || p.protocol === 'http:';
  } catch {
    return false;
  }
}

function TeamLogoImg({ src, name, size = 'sm' }: { src?: string; name: string; size?: 'xs' | 'sm' | 'md' }) {
  const [failed, setFailed] = useState(false);
  const cls = size === 'xs' ? 'w-4 h-4' : size === 'md' ? 'w-10 h-10' : 'w-6 h-6';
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
  return <ClubShield name={name} size={size} />;
}

const DAY_OFFSETS = [-1, 0, 1, 2, 3];
const FOLLOWED_KEY = 'alpha_odds_followed_teams';

function formatCountdown(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffMs = ts - Date.now();
  if (diffMs <= 0) return '';
  const totalMins = Math.round(diffMs / 60000);
  if (totalMins < 60) return `In ${totalMins}m`;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours < 24) return mins > 0 ? `In ${hours}h ${mins}m` : `In ${hours}h`;
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  return remH > 0 ? `In ${days}d ${remH}h` : `In ${days}d`;
}

function loadFollowedTeams(): TeamDirectoryEntry[] {
  try {
    const raw = window.localStorage.getItem(FOLLOWED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (t): t is TeamDirectoryEntry =>
          Boolean(t && typeof t === 'object' && 'id' in t && 'name' in t && 'leagueCode' in t),
      )
      .slice(0, 12);
  } catch {
    return [];
  }
}

const LIVE_SCORES_FRESH_MS = 45_000;
const LIVE_SCORES_STORAGE_KEY = 'ao_live_scores_cache_v1';
const LIVE_SCORES_MAX_CACHE_ENTRIES = 6;

interface LiveScoresCachePayload {
  matches: LiveMatch[];
  leagues: Array<{ code: string; name: string }>;
  updatedAt: string;
  nextAvailableDate: string;
  cachedAt: number;
}

type LiveScoresFetchResult =
  | { kind: 'ok'; payload: LiveScoresCachePayload }
  | { kind: 'rate_limited'; retryAfterMs?: number }
  | { kind: 'error'; message: string };

const liveScoresMemoryCache = new Map<string, LiveScoresCachePayload>();
const inFlightScoreRequests = new Map<string, Promise<LiveScoresFetchResult>>();
let liveScoresStorageLoaded = false;

function hydrateLiveScoresCacheFromStorage() {
  if (liveScoresStorageLoaded || typeof window === 'undefined') return;
  liveScoresStorageLoaded = true;
  try {
    const raw = window.localStorage.getItem(LIVE_SCORES_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, LiveScoresCachePayload>;
    if (!parsed || typeof parsed !== 'object') return;
    const maxAgeMs = 12 * 60 * 60 * 1000;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry === 'object' &&
        Array.isArray(entry.matches) &&
        typeof entry.cachedAt === 'number' &&
        now - entry.cachedAt < maxAgeMs
      ) {
        liveScoresMemoryCache.set(key, entry);
      }
    }
  } catch {
    // Ignore storage read/parse errors
  }
}

function readLiveScoresCache(queryKey: string): LiveScoresCachePayload | undefined {
  hydrateLiveScoresCacheFromStorage();
  return liveScoresMemoryCache.get(queryKey);
}

function writeLiveScoresCache(queryKey: string, payload: LiveScoresCachePayload) {
  hydrateLiveScoresCacheFromStorage();
  liveScoresMemoryCache.delete(queryKey);
  liveScoresMemoryCache.set(queryKey, payload);
  while (liveScoresMemoryCache.size > LIVE_SCORES_MAX_CACHE_ENTRIES) {
    const oldest = liveScoresMemoryCache.keys().next().value;
    if (oldest === undefined) break;
    liveScoresMemoryCache.delete(oldest);
  }
  if (typeof window === 'undefined') return;
  try {
    const toStore: Record<string, LiveScoresCachePayload> = {};
    for (const [k, v] of liveScoresMemoryCache.entries()) {
      toStore[k] = v;
    }
    window.localStorage.setItem(LIVE_SCORES_STORAGE_KEY, JSON.stringify(toStore));
  } catch {
    // Ignore storage quota errors
  }
}

function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const diff = dateMs - Date.now();
    if (diff > 0) return diff;
  }
  return undefined;
}

function fetchLiveScoresDeduplicated(
  queryKey: string,
  dateStr: string,
  leagueFilter: string,
): Promise<LiveScoresFetchResult> {
  const existing = inFlightScoreRequests.get(queryKey);
  if (existing) return existing;

  const promise = (async (): Promise<LiveScoresFetchResult> => {
    try {
      const resp = await fetch(
        `/api/live-scores?date=${encodeURIComponent(dateStr)}&league=${encodeURIComponent(leagueFilter)}`,
      );
      if (resp.status === 429) {
        return {
          kind: 'rate_limited',
          retryAfterMs: parseRetryAfterMs(resp.headers.get('retry-after')),
        };
      }
      const contentType = resp.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');
      if (!resp.ok) {
        let detail = `HTTP ${resp.status}${resp.statusText ? ` ${resp.statusText}` : ''}`;
        if (isJson) {
          try {
            const errBody = (await resp.json()) as { error?: string };
            if (errBody?.error) detail = `${errBody.error} (HTTP ${resp.status})`;
          } catch {
            // Keep HTTP status detail
          }
        }
        return { kind: 'error', message: `Live scores API error: ${detail}` };
      }
      if (!isJson) {
        return {
          kind: 'error',
          message:
            'Live scores API returned HTML instead of JSON. Check that /api/live-scores redirects to Netlify Functions (netlify.toml) or that the backend server is running.',
        };
      }
      const data = (await resp.json()) as {
        matches?: LiveMatch[];
        leagues?: Array<{ code: string; name: string }>;
        updatedAt?: string;
        nextAvailableDate?: string;
        error?: string;
      };
      if (data.error) {
        return { kind: 'error', message: data.error };
      }
      return {
        kind: 'ok',
        payload: {
          matches: Array.isArray(data.matches) ? data.matches : [],
          leagues: Array.isArray(data.leagues) ? data.leagues : [],
          updatedAt: data.updatedAt || new Date().toISOString(),
          nextAvailableDate: data.nextAvailableDate || '',
          cachedAt: Date.now(),
        },
      };
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Could not load live scores right now. Please refresh.';
      return { kind: 'error', message };
    }
  })().finally(() => {
    inFlightScoreRequests.delete(queryKey);
  });

  inFlightScoreRequests.set(queryKey, promise);
  return promise;
}

export function LiveCenterSection({
  onPredictScore,
  onViewHistory,
  requestedTab,
  onLiveCountChange,
  onGoalAlert,
  onMatchEvent,
  followedTeams: externalFollowedTeams,
  onToggleFollow: externalToggleFollow,
  liveStreams = [],
  isAdmin = false,
}: LiveCenterSectionProps) {
  const [activeTab, setActiveTab] = useState<'scores' | 'stats' | 'standings' | 'teams' | 'videos'>('scores');
  const [selectedMatch, setSelectedMatch] = useState<{ leagueCode: string; eventId: string } | null>(null);
  const [activeStream, setActiveStream] = useState<{ stream: LiveStream; match?: LiveMatch } | null>(null);

  useEffect(() => {
    if (!requestedTab?.tab) return;
    setActiveTab(requestedTab.tab);
    if (requestedTab.leagueCode) {
      setLeagueFilter(requestedTab.leagueCode);
      setFollowingOnly(false);
      setScoreSearch('');
    }
    if (typeof requestedTab.liveOnly === 'boolean') {
      setLiveOnly(requestedTab.liveOnly);
      if (requestedTab.liveOnly) setDayOffset(0);
    } else if (requestedTab.leagueCode) {
      setLiveOnly(false);
    }
    if (typeof requestedTab.dayOffset === 'number' && Number.isFinite(requestedTab.dayOffset)) {
      const clamped = Math.max(-1, Math.min(3, Math.round(requestedTab.dayOffset)));
      setDayOffset(clamped);
    }
  }, [requestedTab]);

  // ---- Standings state ----
  const [standingsLeague, setStandingsLeague] = useState('eng.1');
  const [standingsLeagues, setStandingsLeagues] = useState<Array<{ code: string; name: string }>>([]);
  const [standingsRows, setStandingsRows] = useState<StandingsRow[]>([]);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [standingsError, setStandingsError] = useState('');
  const [standingsSearch, setStandingsSearch] = useState('');
  const [standingsZone, setStandingsZone] = useState<'all' | 'ucl' | 'europa' | 'relegation'>('all');

  // ---- Live Scores state ----
  const [dayOffset, setDayOffset] = useState(0);
  const [leagueFilter, setLeagueFilter] = useState('all');
  const [scoreSearch, setScoreSearch] = useState('');
  const [liveOnly, setLiveOnly] = useState(false);
  const [followingOnly, setFollowingOnly] = useState(false);
  const [localFollowedTeams, setLocalFollowedTeams] = useState<TeamDirectoryEntry[]>(() =>
    typeof window !== 'undefined' ? loadFollowedTeams() : [],
  );
  const followedTeams = externalFollowedTeams ?? localFollowedTeams;
  const [matches, setMatches] = useState<LiveMatch[]>([]);
  const [leagues, setLeagues] = useState<Array<{ code: string; name: string }>>([]);
  const [scoresLoading, setScoresLoading] = useState(true);
  const [scoresUpdatedAt, setScoresUpdatedAt] = useState('');
  const [scoresError, setScoresError] = useState('');
  const [scoresNotice, setScoresNotice] = useState('');
  const [nextAvailableDate, setNextAvailableDate] = useState('');
  const [goalFlashes, setGoalFlashes] = useState<
    Record<string, { side: 'home' | 'away' | 'both'; nonce: number }>
  >({});
  const prevScoresRef = useRef<Map<string, { home: number; away: number; state: LiveMatch['state'] }>>(new Map());
  const prevQueryKeyRef = useRef<string>('');
  const flashTimersRef = useRef<Map<string, number>>(new Map());
  const backoffUntilRef = useRef<number>(0);
  const rateLimitStrikesRef = useRef<number>(0);
  const retryTimerRef = useRef<number | null>(null);
  const mountedRef = useRef<boolean>(true);
  const latestQueryKeyRef = useRef<string>('');
  const matchesLengthRef = useRef<number>(0);

  useEffect(() => {
    matchesLengthRef.current = matches.length;
  }, [matches.length]);

  useEffect(() => {
    mountedRef.current = true;
    const timers = flashTimersRef.current;
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const toggleFollow = (team: TeamDirectoryEntry) => {
    if (externalToggleFollow) {
      externalToggleFollow(team);
      return;
    }
    setLocalFollowedTeams((prev) => {
      const exists = prev.some((t) => t.id === team.id && t.leagueCode === team.leagueCode);
      const next = exists
        ? prev.filter((t) => !(t.id === team.id && t.leagueCode === team.leagueCode))
        : [team, ...prev].slice(0, 12);
      try {
        window.localStorage.setItem(FOLLOWED_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  };

  const isFollowing = (id: string, leagueCode: string) =>
    followedTeams.some((t) => t.id === id && t.leagueCode === leagueCode);

  // ---- Global Team Search & Schedule state ----
  const [teamQuery, setTeamQuery] = useState('');
  const [searchResults, setSearchResults] = useState<TeamDirectoryEntry[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [selectedSchedule, setSelectedSchedule] = useState<TeamScheduleResponse | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState('');
  const searchWrapRef = useRef<HTMLDivElement>(null);

  // ---- Match Videos state ----
  const [videos, setVideos] = useState<MatchVideo[]>([]);
  const [videosLoading, setVideosLoading] = useState(false);
  const [videoSearch, setVideoSearch] = useState('');
  const [activeVideo, setActiveVideo] = useState<MatchVideo | null>(null);

  const loadLiveScores = useCallback(
    async (silent = false, force = false) => {
      const dateStr = toEspnDate(dayOffset);
      const queryKey = `${dateStr}:${leagueFilter}`;
      latestQueryKeyRef.current = queryKey;

      const cached = readLiveScoresCache(queryKey);
      const applyPayload = (
        payload: LiveScoresCachePayload,
        detectEvents: boolean,
      ) => {
        if (!mountedRef.current || latestQueryKeyRef.current !== queryKey) return;
        const nextList = payload.matches || [];
        const sameQuery = prevQueryKeyRef.current === queryKey;

        if (detectEvents && sameQuery) {
          const detected: Array<{ id: string; side: 'home' | 'away' | 'both' }> = [];
          for (const m of nextList) {
            const prev = prevScoresRef.current.get(m.id);
            if (!prev) continue;
            if (prev.state === 'pre' && m.state === 'in') {
              onMatchEvent?.(m, 'kickoff');
            } else if (prev.state === 'in' && m.state === 'post') {
              onMatchEvent?.(m, 'ft');
            }
            if (m.state !== 'in' && m.state !== 'post') continue;
            const homeVal = Number.parseInt(m.homeScore || '0', 10);
            const awayVal = Number.parseInt(m.awayScore || '0', 10);
            if (!Number.isFinite(homeVal) || !Number.isFinite(awayVal)) continue;
            const homeScored = homeVal > prev.home;
            const awayScored = awayVal > prev.away;
            if (homeScored || awayScored) {
              detected.push({
                id: m.id,
                side: homeScored && awayScored ? 'both' : homeScored ? 'home' : 'away',
              });
              onMatchEvent?.(m, 'goal');
            }
          }
          if (detected.length > 0) {
            onGoalAlert?.();
            const nonce = Date.now();
            setGoalFlashes((curr) => {
              const next = { ...curr };
              for (const item of detected) {
                next[item.id] = { side: item.side, nonce };
              }
              return next;
            });
            for (const item of detected) {
              const existingTimer = flashTimersRef.current.get(item.id);
              if (existingTimer !== undefined) {
                window.clearTimeout(existingTimer);
              }
              const timerId = window.setTimeout(() => {
                setGoalFlashes((curr) => {
                  if (!curr[item.id]) return curr;
                  const next = { ...curr };
                  delete next[item.id];
                  return next;
                });
                flashTimersRef.current.delete(item.id);
              }, 6500);
              flashTimersRef.current.set(item.id, timerId);
            }
          }
        } else if (!sameQuery) {
          setGoalFlashes({});
        }

        const snapshot = new Map<string, { home: number; away: number; state: LiveMatch['state'] }>();
        for (const m of nextList) {
          const homeVal = Number.parseInt(m.homeScore || '0', 10);
          const awayVal = Number.parseInt(m.awayScore || '0', 10);
          if (Number.isFinite(homeVal) && Number.isFinite(awayVal)) {
            snapshot.set(m.id, { home: homeVal, away: awayVal, state: m.state });
          }
        }
        prevScoresRef.current = snapshot;
        prevQueryKeyRef.current = queryKey;

        setMatches(nextList);
        setNextAvailableDate(payload.nextAvailableDate || '');
        if (Array.isArray(payload.leagues) && payload.leagues.length > 0) {
          setLeagues(payload.leagues);
        }
        if (payload.updatedAt) setScoresUpdatedAt(payload.updatedAt);
      };

      // Serve fresh cache without firing another network request (prevents StrictMode/filter bursts)
      if (!force && cached && Date.now() - cached.cachedAt < LIVE_SCORES_FRESH_MS) {
        applyPayload(cached, false);
        setScoresError('');
        setScoresNotice('');
        if (!silent) setScoresLoading(false);
        return;
      }

      // If currently in a rate-limit cooldown window, serve cache and avoid worsening 429s
      const remainingCooldownMs = backoffUntilRef.current - Date.now();
      if (remainingCooldownMs > 0) {
        const secs = Math.max(1, Math.ceil(remainingCooldownMs / 1000));
        if (cached) {
          applyPayload(cached, false);
        }
        setScoresError('');
        setScoresNotice(
          cached || matchesLengthRef.current > 0
            ? `Live refresh paused briefly (${secs}s) — showing latest scores.`
            : `Live scores are busy — retrying in ${secs}s.`,
        );
        if (!silent) setScoresLoading(false);
        return;
      }

      // Show stale cache immediately while refreshing so users never see a blank screen on slow/429 responses
      if (!silent && cached) {
        applyPayload(cached, false);
        setScoresLoading(false);
      } else if (!silent) {
        setScoresLoading(true);
      }
      setScoresError('');

      try {
        const result = await fetchLiveScoresDeduplicated(queryKey, dateStr, leagueFilter);
        if (!mountedRef.current || latestQueryKeyRef.current !== queryKey) return;

        if (result.kind === 'rate_limited') {
          const strike = rateLimitStrikesRef.current;
          rateLimitStrikesRef.current = Math.min(strike + 1, 3);
          const fallbackMs = Math.min(120_000, 30_000 * 2 ** strike);
          const retryMs =
            typeof result.retryAfterMs === 'number' && Number.isFinite(result.retryAfterMs)
              ? Math.min(120_000, Math.max(10_000, result.retryAfterMs))
              : fallbackMs;
          backoffUntilRef.current = Date.now() + retryMs;
          const retrySec = Math.ceil(retryMs / 1000);
          const hasFallback = Boolean(cached) || (prevQueryKeyRef.current === queryKey && matchesLengthRef.current > 0);
          if (cached) {
            applyPayload(cached, false);
          }
          setScoresError('');
          setScoresNotice(
            hasFallback
              ? `Live refresh paused briefly (${retrySec}s) — showing latest scores.`
              : `Live scores are temporarily rate-limited. Retrying in ${retrySec}s.`,
          );
          if (!hasFallback) {
            if (retryTimerRef.current !== null) {
              window.clearTimeout(retryTimerRef.current);
            }
            retryTimerRef.current = window.setTimeout(() => {
              retryTimerRef.current = null;
              if (mountedRef.current && latestQueryKeyRef.current === queryKey) {
                void loadLiveScores(true, false);
              }
            }, retryMs + 500);
          }
          return;
        }

        if (result.kind === 'error') {
          if (cached) {
            applyPayload(cached, false);
            setScoresNotice('Connection hiccup — showing latest saved scores.');
            return;
          }
          if (!silent) {
            setScoresError(result.message);
          }
          return;
        }

        // Success
        rateLimitStrikesRef.current = 0;
        backoffUntilRef.current = 0;
        setScoresNotice('');
        setScoresError('');
        writeLiveScoresCache(queryKey, result.payload);
        applyPayload(result.payload, silent);
      } catch (err) {
        if (!mountedRef.current || latestQueryKeyRef.current !== queryKey) return;
        if (cached) {
          applyPayload(cached, false);
          setScoresNotice('Connection hiccup — showing latest saved scores.');
          return;
        }
        if (!silent) {
          const message =
            err instanceof Error && err.message
              ? err.message
              : 'Could not load live scores right now. Please refresh.';
          setScoresError(message);
        }
      } finally {
        if (mountedRef.current && !silent) setScoresLoading(false);
      }
    },
    [dayOffset, leagueFilter],
  );

  useEffect(() => {
    void loadLiveScores(false, false);
    // Auto-refresh ~every 60s (with small jitter) so live matches stay current without burst rate-limits
    const intervalMs = 60_000 + Math.floor(Math.random() * 5_000);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() >= backoffUntilRef.current) {
        void loadLiveScores(true, false);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [loadLiveScores]);

  // Load match highlight videos when Videos tab opens (and auto-refresh every 3 min)
  const loadVideos = useCallback(async (silent = false) => {
    if (!silent) setVideosLoading(true);
    try {
      const resp = await fetch('/api/match-videos');
      if (!resp.ok) return;
      const data = (await resp.json()) as { videos?: MatchVideo[] };
      setVideos(data.videos || []);
    } catch {
      // Keep current videos if refresh fails
    } finally {
      if (!silent) setVideosLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'standings') return;
    let active = true;
    setStandingsLoading(true);
    setStandingsError('');
    fetch(`/api/standings?league=${encodeURIComponent(standingsLeague)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error('Failed');
        return (await r.json()) as {
          leagues?: Array<{ code: string; name: string }>;
          rows?: StandingsRow[];
        };
      })
      .then((data) => {
        if (!active) return;
        setStandingsRows(data.rows || []);
        if (Array.isArray(data.leagues) && data.leagues.length > 0) {
          setStandingsLeagues(data.leagues);
        }
      })
      .catch(() => {
        if (!active) return;
        setStandingsError('Could not load standings right now.');
      })
      .finally(() => {
        if (active) setStandingsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, standingsLeague]);

  useEffect(() => {
    if (activeTab !== 'videos') return;
    void loadVideos(videos.length > 0);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadVideos(true);
      }
    }, 180_000);
    return () => window.clearInterval(timer);
  }, [activeTab, loadVideos, videos.length]);

  // Escape closes video player modal
  useEffect(() => {
    if (!activeVideo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveVideo(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeVideo]);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // Debounced global team autocomplete search
  useEffect(() => {
    if (activeTab !== 'teams') return;
    const handle = window.setTimeout(async () => {
      setSearching(true);
      try {
        const resp = await fetch(
          `/api/teams/search?q=${encodeURIComponent(teamQuery.trim())}`,
        );
        if (!resp.ok) return;
        const data = (await resp.json()) as { teams?: TeamDirectoryEntry[] };
        setSearchResults(data.teams || []);
      } catch {
        // Ignore transient network errors
      } finally {
        setSearching(false);
      }
    }, 180);
    return () => window.clearTimeout(handle);
  }, [teamQuery, activeTab]);

  const openTeamSchedule = async (team: TeamDirectoryEntry) => {
    setDropdownOpen(false);
    setTeamQuery(team.name);
    setScheduleLoading(true);
    setScheduleError('');
    try {
      const resp = await fetch(
        `/api/teams/${encodeURIComponent(team.leagueCode)}/${encodeURIComponent(team.id)}/schedule`,
      );
      const data = (await resp.json()) as TeamScheduleResponse & { error?: string };
      if (!resp.ok) {
        setScheduleError(data.error || 'Could not load fixtures for this team.');
        return;
      }
      setSelectedSchedule(data);
    } catch {
      setScheduleError('Network error loading team fixtures. Please try again.');
    } finally {
      setScheduleLoading(false);
    }
  };

  const liveCount = useMemo(
    () => matches.filter((m) => m.state === 'in').length,
    [matches],
  );

  const liveStreamCount = useMemo(
    () => liveStreams.filter((s) => s.status === 'live').length,
    [liveStreams],
  );

  const visibleStreams = useMemo(() => {
    const q = videoSearch.trim().toLowerCase();
    if (!q) return liveStreams;
    return liveStreams.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.competition.toLowerCase().includes(q) ||
        (s.homeTeam || '').toLowerCase().includes(q) ||
        (s.awayTeam || '').toLowerCase().includes(q),
    );
  }, [liveStreams, videoSearch]);

  useEffect(() => {
    if (dayOffset === 0 && onLiveCountChange) {
      onLiveCountChange(liveCount);
    }
  }, [dayOffset, liveCount, onLiveCountChange]);

  const visibleMatches = useMemo(() => {
    const q = scoreSearch.trim().toLowerCase();
    const followedNames = new Set(followedTeams.map((t) => t.name.toLowerCase()));
    return matches.filter((m) => {
      if (liveOnly && m.state !== 'in') return false;
      if (followingOnly && followedNames.size > 0) {
        const hitHome = followedNames.has(m.homeTeam.toLowerCase());
        const hitAway = followedNames.has(m.awayTeam.toLowerCase());
        if (!hitHome && !hitAway) return false;
      }
      if (!q) return true;
      return (
        m.homeTeam.toLowerCase().includes(q) ||
        m.awayTeam.toLowerCase().includes(q) ||
        m.leagueName.toLowerCase().includes(q)
      );
    });
  }, [matches, scoreSearch, liveOnly, followingOnly, followedTeams]);

  const filteredStandings = useMemo(() => {
    const q = standingsSearch.trim().toLowerCase();
    return standingsRows.filter((row) => {
      const note = row.note.toLowerCase();
      if (standingsZone === 'ucl' && !note.includes('champions')) return false;
      if (standingsZone === 'europa' && !note.includes('europa')) return false;
      if (standingsZone === 'relegation' && !note.includes('relegation')) return false;
      if (!q) return true;
      return (
        row.teamName.toLowerCase().includes(q) ||
        row.shortName.toLowerCase().includes(q)
      );
    });
  }, [standingsRows, standingsSearch, standingsZone]);

  const filteredVideos = useMemo(() => {
    const q = videoSearch.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.competition.toLowerCase().includes(q),
    );
  }, [videos, videoSearch]);

  const groupedMatches = useMemo(() => {
    const groups = new Map<
      string,
      { leagueCode: string; leagueName: string; matches: LiveMatch[]; liveCount: number }
    >();
    const stateWeight = (state: LiveMatch['state']) => (state === 'in' ? 0 : state === 'pre' ? 1 : 2);
    for (const m of visibleMatches.slice(0, 80)) {
      const key = m.leagueCode || m.leagueName;
      let group = groups.get(key);
      if (!group) {
        group = { leagueCode: m.leagueCode, leagueName: m.leagueName, matches: [], liveCount: 0 };
        groups.set(key, group);
      }
      group.matches.push(m);
      if (m.state === 'in') group.liveCount += 1;
    }
    const list = Array.from(groups.values());
    for (const g of list) {
      g.matches.sort((a, b) => {
        const wa = stateWeight(a.state);
        const wb = stateWeight(b.state);
        if (wa !== wb) return wa - wb;
        return (Date.parse(a.kickoffAt) || 0) - (Date.parse(b.kickoffAt) || 0);
      });
    }
    list.sort((a, b) => {
      if ((b.liveCount > 0 ? 1 : 0) !== (a.liveCount > 0 ? 1 : 0)) {
        return b.liveCount > 0 ? 1 : -1;
      }
      return b.matches.length - a.matches.length;
    });
    return list;
  }, [visibleMatches]);

  const sidebarLeagues = useMemo(() => {
    const base =
      leagues.length > 0
        ? leagues
        : standingsLeagues.length > 0
          ? standingsLeagues
          : [
              { code: 'eng.1', name: 'Premier League' },
              { code: 'esp.1', name: 'La Liga' },
              { code: 'ita.1', name: 'Serie A' },
              { code: 'ger.1', name: 'Bundesliga' },
              { code: 'fra.1', name: 'Ligue 1' },
              { code: 'uefa.champions', name: 'Champions League' },
            ];
    return base;
  }, [leagues, standingsLeagues]);

  const nextMatch = selectedSchedule?.upcoming?.[0] || null;

  return (
    <section id="live" className="scroll-mt-16 pb-12">
      {/* Flashscore-style top section tab bar */}
      <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden mb-3">
        <div className="px-4 pt-3 pb-0 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ao-line)]">
          <div className="flex items-center gap-3 pb-2.5 sm:pb-0">
            <h2 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-bold uppercase tracking-tight text-[var(--ao-ink)]">
              Scores &amp; Live Center
            </h2>
            {liveCount > 0 && (
              <span className="font-[family-name:var(--font-mono)] text-xs font-bold text-[#E11D48] dark:text-[#FF3366] tabular-nums whitespace-nowrap">
                {liveCount} LIVE
              </span>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Live center views"
            className="flex items-center gap-1 overflow-x-auto max-w-full"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'scores'}
              onClick={() => setActiveTab('scores')}
              className={`px-3 py-2.5 text-xs font-bold uppercase tracking-wide border-b-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'scores'
                  ? 'border-[#E11D48] dark:border-[#FF0046] text-[var(--ao-ink)]'
                  : 'border-transparent text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)]'
              }`}
            >
              Scores{liveCount > 0 ? ` (${liveCount})` : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'stats'}
              onClick={() => setActiveTab('stats')}
              className={`px-3 py-2.5 inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide border-b-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'stats'
                  ? 'border-[#E11D48] dark:border-[#FF0046] text-[var(--ao-ink)]'
                  : 'border-transparent text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)]'
              }`}
            >
              <BarChart3 className="w-3 h-3" />
              Stats
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'standings'}
              onClick={() => setActiveTab('standings')}
              className={`px-3 py-2.5 text-xs font-bold uppercase tracking-wide border-b-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'standings'
                  ? 'border-[#E11D48] dark:border-[#FF0046] text-[var(--ao-ink)]'
                  : 'border-transparent text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)]'
              }`}
            >
              Standings
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'teams'}
              onClick={() => setActiveTab('teams')}
              className={`px-3 py-2.5 text-xs font-bold uppercase tracking-wide border-b-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'teams'
                  ? 'border-[#E11D48] dark:border-[#FF0046] text-[var(--ao-ink)]'
                  : 'border-transparent text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)]'
              }`}
            >
              Teams
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'videos'}
              onClick={() => setActiveTab('videos')}
              className={`px-3 py-2.5 inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide border-b-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'videos'
                  ? 'border-[#E11D48] dark:border-[#FF0046] text-[var(--ao-ink)]'
                  : 'border-transparent text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)]'
              }`}
            >
              <Play className="w-3 h-3" />
              Watch{liveStreamCount > 0 ? ` (${liveStreamCount})` : ''}
            </button>
          </div>
        </div>
      </div>

      {/* Flashscore 2-column desktop layout: compact left rail + scoreboard */}
      <div className="grid grid-cols-1 lg:grid-cols-[216px_1fr] gap-4 items-start">
        <aside
          aria-label="Pinned leagues and favorite teams"
          className="hidden lg:flex flex-col gap-3 sticky top-[68px]"
        >
          {/* Pinned Teams */}
          <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden">
            <div className="px-3 py-2 bg-[var(--ao-band)] border-b border-[var(--ao-line)] flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ao-ink)]">
                My Teams
              </span>
              <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
            </div>
            {followedTeams.length === 0 ? (
              <p className="px-3 py-2.5 text-[11px] text-[var(--ao-ink-subtle)] leading-snug">
                Tap the star on any match row to pin your favorite clubs here.
              </p>
            ) : (
              <div className="divide-y divide-[var(--ao-line)]">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('scores');
                    setFollowingOnly((v) => !v);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                    followingOnly && activeTab === 'scores'
                      ? 'bg-[#E11D48]/10 text-[#E11D48] dark:text-[#FF3366]'
                      : 'text-[var(--ao-ink)] hover:bg-[var(--ao-surface-elevated)]'
                  }`}
                >
                  <span>Filter My Teams</span>
                  <span className="font-[family-name:var(--font-mono)] text-[11px] tabular-nums">
                    {followedTeams.length}
                  </span>
                </button>
                {followedTeams.slice(0, 8).map((ft) => (
                  <button
                    key={`${ft.leagueCode}-${ft.id}`}
                    type="button"
                    onClick={() => {
                      setActiveTab('teams');
                      void openTeamSchedule(ft);
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 text-left text-xs text-[var(--ao-ink-muted)] hover:text-[var(--ao-ink)] hover:bg-[var(--ao-surface-elevated)] transition-colors cursor-pointer"
                  >
                    <TeamLogoImg src={ft.logo} name={ft.name} size="xs" />
                    <span className="truncate">{ft.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Leagues Rail */}
          <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden">
            <div className="px-3 py-2 bg-[var(--ao-band)] border-b border-[var(--ao-line)]">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ao-ink)]">
                Leagues
              </span>
            </div>
            <div className="divide-y divide-[var(--ao-line)] max-h-[380px] overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  setLeagueFilter('all');
                  setFollowingOnly(false);
                  if (activeTab !== 'scores') setActiveTab('scores');
                }}
                className={`w-full px-3 py-2 text-left text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                  activeTab === 'scores' && leagueFilter === 'all' && !followingOnly
                    ? 'bg-[#E11D48]/10 text-[#E11D48] dark:text-[#FF3366]'
                    : 'text-[var(--ao-ink-muted)] hover:text-[var(--ao-ink)] hover:bg-[var(--ao-surface-elevated)]'
                }`}
              >
                <span>All Leagues</span>
                <span className="font-[family-name:var(--font-mono)] text-[11px] tabular-nums">
                  {matches.length}
                </span>
              </button>
              {sidebarLeagues.map((lg) => {
                const isSelected =
                  (activeTab === 'standings' && standingsLeague === lg.code) ||
                  (activeTab === 'scores' && leagueFilter === lg.code);
                return (
                  <button
                    key={lg.code}
                    type="button"
                    onClick={() => {
                      if (activeTab === 'standings') {
                        setStandingsLeague(lg.code);
                        setStandingsZone('all');
                      } else {
                        setActiveTab('scores');
                        setLeagueFilter(lg.code);
                      }
                    }}
                    className={`w-full px-3 py-2 text-left text-xs truncate transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#E11D48]/10 text-[#E11D48] dark:text-[#FF3366] font-bold'
                        : 'text-[var(--ao-ink-muted)] hover:text-[var(--ao-ink)] hover:bg-[var(--ao-surface-elevated)] font-medium'
                    }`}
                  >
                    {lg.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Jump */}
          <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden">
            <div className="px-3 py-2 bg-[var(--ao-band)] border-b border-[var(--ao-line)]">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ao-ink)]">
                Quick Jump
              </span>
            </div>
            <div className="flex flex-col divide-y divide-[var(--ao-line)] text-xs font-medium">
              <a href="#fixtures" className="px-3 py-2 text-[var(--ao-ink-muted)] hover:text-[var(--ao-ink)] hover:bg-[var(--ao-surface-elevated)] transition-colors">
                Matchday Picks
              </a>
              <a href="#ai-lab" className="px-3 py-2 text-[var(--ao-ink-muted)] hover:text-[var(--ao-ink)] hover:bg-[var(--ao-surface-elevated)] transition-colors">
                AI Score Lab
              </a>
              <a href="#leaderboard" className="px-3 py-2 text-[var(--ao-ink-muted)] hover:text-[var(--ao-ink)] hover:bg-[var(--ao-surface-elevated)] transition-colors">
                Season Leaderboard
              </a>
              <a href="#my-picks" className="px-3 py-2 text-[var(--ao-ink-muted)] hover:text-[var(--ao-ink)] hover:bg-[var(--ao-surface-elevated)] transition-colors">
                My Picks &amp; Stats
              </a>
            </div>
          </div>
        </aside>

        <div className="min-w-0">


      {activeTab === 'scores' && (
        <div className="space-y-4">
          {/* Compact Flashscore controls bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md p-2.5">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {DAY_OFFSETS.map((offset) => (
                <button
                  key={offset}
                  type="button"
                  onClick={() => {
                    setDayOffset(offset);
                    setLiveOnly(false);
                  }}
                  className={`px-2.5 py-1.5 min-h-[32px] text-[11px] font-bold uppercase tracking-wide rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    dayOffset === offset
                      ? 'bg-[#001E28] dark:bg-[#E11D48] text-white'
                      : 'text-[var(--ao-ink-muted)] hover:bg-[var(--ao-band)] hover:text-[var(--ao-ink)]'
                  }`}
                >
                  {formatDayTab(offset)}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={scoreSearch}
                  onChange={(e) => setScoreSearch(e.target.value)}
                  placeholder="Filter team..."
                  aria-label="Filter matches by team name"
                  className="pl-8 pr-2.5 py-1 min-h-[32px] w-32 sm:w-40 text-xs bg-[var(--ao-surface-elevated)] text-[var(--ao-ink)] placeholder:text-slate-400 border border-[var(--ao-line)] rounded-sm focus:outline-none focus:ring-2 focus:ring-[#E11D48]/30 focus:border-[#E11D48]"
                />
              </div>

              {liveCount > 0 && (
                <button
                  type="button"
                  onClick={() => setLiveOnly((v) => !v)}
                  className={`px-2.5 py-1 min-h-[32px] inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide rounded-sm border transition-colors cursor-pointer whitespace-nowrap ${
                    liveOnly
                      ? 'bg-[#E11D48] border-[#E11D48] text-white'
                      : 'bg-[var(--ao-surface)] border-[#E11D48]/40 text-[#E11D48] dark:text-[#FF3366] hover:bg-[#E11D48]/10'
                  }`}
                >
                  LIVE ({liveCount})
                </button>
              )}

              {followedTeams.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFollowingOnly((v) => !v)}
                  className={`px-2.5 py-1 min-h-[32px] inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide rounded-sm border transition-colors cursor-pointer whitespace-nowrap ${
                    followingOnly
                      ? 'bg-amber-500 border-amber-500 text-slate-950'
                      : 'bg-[var(--ao-surface)] border-[var(--ao-line)] text-[var(--ao-ink-muted)] hover:bg-[var(--ao-band)]'
                  }`}
                >
                  <Star className={`w-3 h-3 ${followingOnly ? 'fill-current' : ''}`} />
                  My Teams
                </button>
              )}

              <select
                aria-label="Filter by league"
                value={leagueFilter}
                onChange={(e) => setLeagueFilter(e.target.value)}
                className="lg:hidden px-2.5 py-1 min-h-[32px] text-xs font-medium bg-[var(--ao-surface-elevated)] border border-[var(--ao-line)] rounded-sm text-[var(--ao-ink)] focus:outline-none focus:ring-2 focus:ring-[#E11D48]/30"
              >
                <option value="all">All Leagues</option>
                {leagues.map((lg) => (
                  <option key={lg.code} value={lg.code}>
                    {lg.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void loadLiveScores(false, true)}
                disabled={scoresLoading}
                className="px-2.5 py-1 min-h-[32px] inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ao-ink-muted)] bg-[var(--ao-band)] rounded-sm hover:text-[var(--ao-ink)] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3 h-3 ${scoresLoading ? 'animate-spin' : ''}`} />
                {scoresUpdatedAt ? formatUpdatedAt(scoresUpdatedAt) : 'Refresh'}
              </button>
            </div>
          </div>

          {scoresError && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400 font-medium">
              {scoresError}
            </p>
          )}
          {!scoresError && scoresNotice && (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300 font-medium">
              {scoresNotice}
            </p>
          )}

          {scoresLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="px-5 py-4 grid grid-cols-1 md:grid-cols-[190px_1fr_140px] items-center gap-3">
                  <div className="space-y-1.5">
                    <div className="h-3 w-28 rounded-sm ao-skeleton" />
                    <div className="h-2.5 w-20 rounded-sm ao-skeleton" />
                  </div>
                  <div className="flex items-center justify-center gap-4">
                    <div className="h-3.5 w-24 rounded-sm ao-skeleton" />
                    <div className="h-7 w-16 rounded-sm ao-skeleton" />
                    <div className="h-3.5 w-24 rounded-sm ao-skeleton" />
                  </div>
                  <div className="hidden md:flex justify-end gap-2">
                    <div className="h-3 w-14 rounded-sm ao-skeleton" />
                    <div className="h-3 w-14 rounded-sm ao-skeleton" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleMatches.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center space-y-3">
              <Calendar className="w-6 h-6 mx-auto text-slate-400" />
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No matches scheduled for {formatShortDate(dayOffset)}
                {liveOnly ? ' in play right now' : ''}
                {scoreSearch.trim() ? ` matching "${scoreSearch.trim()}"` : ''}.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {nextAvailableDate
                  ? `Next scheduled matchday is ${formatEspnDateLabel(nextAvailableDate)}.`
                  : 'Try clearing your search, disabling filters, or choosing another date.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {(() => {
                  const targetOffset = nextAvailableDate ? parseEspnDateToOffset(nextAvailableDate) : null;
                  if (targetOffset !== null && targetOffset >= -1 && targetOffset <= 3 && targetOffset !== dayOffset) {
                    return (
                      <button
                        type="button"
                        onClick={() => setDayOffset(targetOffset)}
                        className="px-4 py-2 min-h-[36px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-sm hover:bg-[#0B613A] transition-colors cursor-pointer"
                      >
                        View {formatEspnDateLabel(nextAvailableDate)} Matches
                      </button>
                    );
                  }
                  if (dayOffset === 0 && !liveOnly) {
                    return (
                      <button
                        type="button"
                        onClick={() => setDayOffset(1)}
                        className="px-4 py-2 min-h-[36px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-sm hover:bg-[#0B613A] transition-colors cursor-pointer"
                      >
                        View Tomorrow · {formatShortDate(1)}
                      </button>
                    );
                  }
                  return null;
                })()}
                {(scoreSearch.trim() || liveOnly || followingOnly || leagueFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setScoreSearch('');
                      setLiveOnly(false);
                      setFollowingOnly(false);
                      setLeagueFilter('all');
                    }}
                    className="px-3.5 py-2 min-h-[36px] text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {groupedMatches.map((group) => (
                <div
                  key={group.leagueCode || group.leagueName}
                  className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden"
                >
                  {/* Signature Flashscore League Header Band */}
                  <div className="px-3.5 py-2 bg-[var(--ao-band)] border-b border-[var(--ao-line)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ao-ink)] truncate">
                        {group.leagueName}
                      </span>
                      {group.liveCount > 0 && (
                        <span className="font-[family-name:var(--font-mono)] text-[10px] font-bold text-[#E11D48] dark:text-[#FF3366] whitespace-nowrap">
                          {group.liveCount} LIVE
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[10px] font-[family-name:var(--font-mono)] text-[var(--ao-ink-subtle)] tabular-nums">
                        {group.matches.length}
                      </span>
                      {group.leagueCode && (
                        <button
                          type="button"
                          onClick={() => {
                            setStandingsLeague(group.leagueCode);
                            setStandingsZone('all');
                            setActiveTab('standings');
                          }}
                          className="text-[10px] font-bold uppercase tracking-wide text-[var(--ao-ink-subtle)] hover:text-[#E11D48] dark:hover:text-[#FF3366] transition-colors cursor-pointer"
                        >
                          Table
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Dense stacked Flashscore scoreboard rows */}
                  <div className="divide-y divide-[var(--ao-line)]">
                    {group.matches.map((m) => {
                      const flash = goalFlashes[m.id];
                      const homeFlashed = flash?.side === 'home' || flash?.side === 'both';
                      const awayFlashed = flash?.side === 'away' || flash?.side === 'both';
                      const homeNum = Number.parseInt(m.homeScore || '0', 10);
                      const awayNum = Number.parseInt(m.awayScore || '0', 10);
                      const hasScore = m.state !== 'pre' && Number.isFinite(homeNum) && Number.isFinite(awayNum);
                      const homeWinning = hasScore && homeNum > awayNum;
                      const awayWinning = hasScore && awayNum > homeNum;
                      const followedAny =
                        isFollowing(m.homeTeam, m.leagueCode) ||
                        isFollowing(m.awayTeam, m.leagueCode) ||
                        followedTeams.some(
                          (ft) =>
                            ft.name.toLowerCase() === m.homeTeam.toLowerCase() ||
                            ft.name.toLowerCase() === m.awayTeam.toLowerCase(),
                        );
                      const matchedStream = findMatchingStream(m, liveStreams);
                      const openDetails = () => {
                        const parts = m.id.split('_');
                        const evId = parts[parts.length - 1] || '';
                        if (/^\d+$/.test(evId)) {
                          setSelectedMatch({ leagueCode: m.leagueCode, eventId: evId });
                        }
                      };
                      const shortStatus =
                        m.state === 'pre'
                          ? formatKickoffTime(m.kickoffAt)
                          : m.state === 'post'
                            ? 'FT'
                            : m.statusDetail || 'LIVE';

                      const hasQuickStats = Boolean(
                        m.stats &&
                          (m.stats.possession ||
                            m.stats.shotsOnTarget ||
                            m.stats.fouls ||
                            m.stats.corners),
                      );

                      return (
                        <div
                          key={m.id}
                          className="relative hover:bg-[var(--ao-surface-elevated)] transition-colors"
                        >
                          {flash && (
                            <span
                              key={flash.nonce}
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 ao-goal-flash"
                            />
                          )}
                          <div className="relative px-2.5 sm:px-3.5 py-2 grid grid-cols-[24px_54px_1fr_30px_auto] sm:grid-cols-[26px_64px_1fr_34px_auto] items-center gap-2 sm:gap-3">
                          {/* Pin star */}
                          <button
                            type="button"
                            onClick={() =>
                              toggleFollow({
                                id: m.homeTeam.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || m.id,
                                name: m.homeTeam,
                                shortName: m.homeTeam.slice(0, 3).toUpperCase(),
                                leagueCode: m.leagueCode,
                                leagueName: m.leagueName,
                                logo: m.homeLogo || '',
                              })
                            }
                            aria-label={followedAny ? `Unpin ${m.homeTeam}` : `Pin ${m.homeTeam}`}
                            title={followedAny ? 'Pinned in My Teams' : 'Pin home team'}
                            className={`flex items-center justify-center p-0.5 rounded-sm transition-colors cursor-pointer ${
                              followedAny
                                ? 'text-amber-500'
                                : 'text-slate-300 dark:text-slate-600 hover:text-amber-500'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${followedAny ? 'fill-current' : ''}`} />
                          </button>

                          {/* Time / Live Minute / FT */}
                          <button
                            type="button"
                            onClick={openDetails}
                            className={`text-left font-[family-name:var(--font-mono)] text-[11px] tabular-nums leading-tight truncate cursor-pointer ${
                              flash || m.state === 'in'
                                ? 'font-bold text-[#E11D48] dark:text-[#FF3366]'
                                : 'font-medium text-[var(--ao-ink-subtle)]'
                            }`}
                          >
                            {flash ? 'GOAL!' : shortStatus}
                          </button>

                          {/* Stacked Home / Away teams */}
                          <button
                            type="button"
                            onClick={openDetails}
                            className="min-w-0 flex flex-col gap-1 text-left cursor-pointer"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <TeamLogoImg src={m.homeLogo} name={m.homeTeam} size="xs" />
                              <span
                                className={`text-[13px] leading-tight truncate ${
                                  homeFlashed
                                    ? 'font-bold text-[#E11D48] dark:text-[#FF3366]'
                                    : homeWinning || m.state === 'in'
                                      ? 'font-bold text-[var(--ao-ink)]'
                                      : 'font-medium text-[var(--ao-ink-muted)]'
                                }`}
                              >
                                {m.homeTeam}
                              </span>
                            </span>
                            <span className="flex items-center gap-2 min-w-0">
                              <TeamLogoImg src={m.awayLogo} name={m.awayTeam} size="xs" />
                              <span
                                className={`text-[13px] leading-tight truncate ${
                                  awayFlashed
                                    ? 'font-bold text-[#E11D48] dark:text-[#FF3366]'
                                    : awayWinning || m.state === 'in'
                                      ? 'font-bold text-[var(--ao-ink)]'
                                      : 'font-medium text-[var(--ao-ink-muted)]'
                                }`}
                              >
                                {m.awayTeam}
                              </span>
                            </span>
                          </button>

                          {/* Stacked Tabular Scores (crimson when LIVE) */}
                          <button
                            type="button"
                            onClick={openDetails}
                            title="Open match stats and lineups"
                            className={`flex flex-col items-end gap-1 font-[family-name:var(--font-mono)] text-[13px] leading-tight tabular-nums rounded-sm px-1 py-0.5 cursor-pointer ${
                              flash
                                ? 'bg-[#E11D48] text-white font-bold ao-goal-score-flash'
                                : m.state === 'in'
                                  ? 'text-[#E11D48] dark:text-[#FF3366] font-bold'
                                  : 'text-[var(--ao-ink)]'
                            }`}
                          >
                            <span className={homeWinning || m.state === 'in' ? 'font-bold' : 'font-medium opacity-80'}>
                              {m.state === 'pre' ? '-' : m.homeScore || '0'}
                            </span>
                            <span className={awayWinning || m.state === 'in' ? 'font-bold' : 'font-medium opacity-80'}>
                              {m.state === 'pre' ? '-' : m.awayScore || '0'}
                            </span>
                          </button>

                          {/* Compact Right Actions */}
                          <div className="flex items-center justify-end gap-2 sm:gap-2.5 text-[11px] shrink-0">
                            {matchedStream && (
                              <button
                                type="button"
                                onClick={() => setActiveStream({ stream: matchedStream, match: m })}
                                className={`px-2 py-1 min-h-[26px] inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                                  matchedStream.status === 'live'
                                    ? 'bg-[#E11D48] text-white hover:bg-[#BE123C]'
                                    : 'bg-[var(--ao-band)] text-[var(--ao-ink)] hover:opacity-80'
                                }`}
                              >
                                <Play className="w-2.5 h-2.5 fill-current" />
                                <span className="hidden sm:inline">
                                  {matchedStream.status === 'live' ? 'Live' : 'Stream'}
                                </span>
                              </button>
                            )}
                            {m.broadcasts.length > 0 && (
                              <span
                                title={`Official broadcast: ${m.broadcasts.join(', ')}`}
                                className="hidden xl:inline-flex items-center gap-1 text-[var(--ao-ink-subtle)] max-w-[100px] truncate"
                              >
                                <Tv className="w-3 h-3 shrink-0" />
                                <span className="truncate">{m.broadcasts[0]}</span>
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onPredictScore(m.homeTeam, m.awayTeam)}
                              className="font-bold text-[#0F7A4A] dark:text-emerald-400 hover:underline whitespace-nowrap cursor-pointer"
                            >
                              AI
                            </button>
                            <button
                              type="button"
                              onClick={openDetails}
                              className="hidden sm:inline text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)] font-medium whitespace-nowrap cursor-pointer"
                            >
                              Stats
                            </button>
                            {m.matchUrl && isSafeHttpUrl(m.matchUrl) && (
                              <a
                                href={m.matchUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hidden md:inline-flex text-slate-400 hover:text-[var(--ao-ink)] items-center"
                                aria-label="Open external match page"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          </div>

                          {/* Inline Live/FT Visual Possession Bar & Comparative Shots on Target */}
                          {hasQuickStats && m.stats && (() => {
                            const poss = m.stats.possession;
                            const possTotal = poss ? poss.home + poss.away : 0;
                            const homePossPct = poss
                              ? possTotal > 0
                                ? Math.round((poss.home / possTotal) * 100)
                                : 50
                              : 0;
                            const awayPossPct = poss ? Math.max(0, 100 - homePossPct) : 0;
                            const homePossLeads = Boolean(poss && poss.home > poss.away);
                            const awayPossLeads = Boolean(poss && poss.away > poss.home);

                            const sot = m.stats.shotsOnTarget;
                            const sotTotal = sot ? sot.home + sot.away : 0;
                            const homeSotPct = sot
                              ? sotTotal > 0
                                ? Math.round((sot.home / sotTotal) * 100)
                                : 0
                              : 0;
                            const awaySotPct = sot
                              ? sotTotal > 0
                                ? Math.max(0, 100 - homeSotPct)
                                : 0
                              : 0;
                            const homeSotLeads = Boolean(sot && sot.home > sot.away);
                            const awaySotLeads = Boolean(sot && sot.away > sot.home);

                            return (
                              <button
                                type="button"
                                onClick={openDetails}
                                aria-label={`View full match stats for ${m.homeTeam} vs ${m.awayTeam}`}
                                className="relative w-full px-3 sm:px-3.5 py-2 pl-[34px] sm:pl-[40px] flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-6 gap-y-2 text-left border-t border-slate-100/80 dark:border-slate-800/70 hover:bg-[var(--ao-band)]/40 transition-colors cursor-pointer"
                              >
                                {poss && (
                                  <div className="flex items-center gap-2 min-w-[180px] flex-1 max-w-[300px]">
                                    <span
                                      className={`font-[family-name:var(--font-mono)] text-[11px] tabular-nums w-8 shrink-0 transition-colors duration-300 ${
                                        homePossLeads
                                          ? 'font-bold text-[#0F7A4A] dark:text-emerald-400'
                                          : 'font-medium text-[var(--ao-ink-muted)]'
                                      }`}
                                    >
                                      {poss.home}%
                                    </span>
                                    <div className="flex-1 flex flex-col gap-1 min-w-0">
                                      <span className="text-[9px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)] text-center leading-none">
                                        Possession
                                      </span>
                                      <div
                                        role="progressbar"
                                        aria-label={`${m.homeTeam} possession ${poss.home}%, ${m.awayTeam} possession ${poss.away}%`}
                                        aria-valuenow={homePossPct}
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        className="relative h-2 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800"
                                      >
                                        <div
                                          className="h-full bg-[#0F7A4A] dark:bg-emerald-500 transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] motion-reduce:transition-none"
                                          style={{ width: `${homePossPct}%` }}
                                        />
                                        <div
                                          className="h-full bg-slate-400 dark:bg-slate-500 transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] motion-reduce:transition-none"
                                          style={{ width: `${awayPossPct}%` }}
                                        />
                                        <span
                                          aria-hidden="true"
                                          className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-[1px] -translate-x-1/2 bg-white/80 dark:bg-slate-950/80"
                                        />
                                      </div>
                                    </div>
                                    <span
                                      className={`font-[family-name:var(--font-mono)] text-[11px] tabular-nums w-8 text-right shrink-0 transition-colors duration-300 ${
                                        awayPossLeads
                                          ? 'font-bold text-[var(--ao-ink)]'
                                          : 'font-medium text-[var(--ao-ink-muted)]'
                                      }`}
                                    >
                                      {poss.away}%
                                    </span>
                                  </div>
                                )}

                                {sot && (
                                  <div className="flex items-center gap-2 min-w-[160px] flex-1 max-w-[240px]">
                                    <span
                                      className={`font-[family-name:var(--font-mono)] text-[11px] tabular-nums w-5 text-right shrink-0 transition-colors duration-300 ${
                                        homeSotLeads
                                          ? 'font-bold text-[#0F7A4A] dark:text-emerald-400'
                                          : 'font-medium text-[var(--ao-ink-muted)]'
                                      }`}
                                    >
                                      {sot.home}
                                    </span>
                                    <div className="flex-1 flex flex-col gap-1 min-w-0">
                                      <span className="text-[9px] font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)] text-center leading-none whitespace-nowrap">
                                        Shots on Target
                                      </span>
                                      <div
                                        role="progressbar"
                                        aria-label={`${m.homeTeam} ${sot.home} vs ${m.awayTeam} ${sot.away} shots on target`}
                                        aria-valuenow={sot.home}
                                        aria-valuemin={0}
                                        aria-valuemax={Math.max(1, sotTotal)}
                                        className="relative h-2 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800"
                                      >
                                        {sotTotal > 0 && (
                                          <>
                                            <div
                                              className="h-full bg-[#0F7A4A] dark:bg-emerald-500 transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] motion-reduce:transition-none"
                                              style={{ width: `${homeSotPct}%` }}
                                            />
                                            <div
                                              className="h-full bg-slate-400 dark:bg-slate-500 transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] motion-reduce:transition-none"
                                              style={{ width: `${awaySotPct}%` }}
                                            />
                                          </>
                                        )}
                                        <span
                                          aria-hidden="true"
                                          className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-[1px] -translate-x-1/2 bg-white/80 dark:bg-slate-950/80"
                                        />
                                      </div>
                                    </div>
                                    <span
                                      className={`font-[family-name:var(--font-mono)] text-[11px] tabular-nums w-5 shrink-0 ${
                                        awaySotLeads
                                          ? 'font-bold text-[var(--ao-ink)]'
                                          : 'font-medium text-[var(--ao-ink-muted)]'
                                      }`}
                                    >
                                      {sot.away}
                                    </span>
                                  </div>
                                )}

                                {m.stats.fouls && (
                                  <div className="flex items-center gap-1.5 text-[10px] whitespace-nowrap shrink-0">
                                    <span className="font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)]">
                                      Fouls
                                    </span>
                                    <span className="font-[family-name:var(--font-mono)] font-semibold text-[var(--ao-ink)] tabular-nums">
                                      {m.stats.fouls.home} – {m.stats.fouls.away}
                                    </span>
                                  </div>
                                )}

                                {m.stats.corners && (
                                  <div className="flex items-center gap-1.5 text-[10px] whitespace-nowrap shrink-0">
                                    <span className="font-semibold uppercase tracking-wider text-[var(--ao-ink-subtle)]">
                                      Corners
                                    </span>
                                    <span className="font-[family-name:var(--font-mono)] font-semibold text-[var(--ao-ink)] tabular-nums">
                                      {m.stats.corners.home} – {m.stats.corners.away}
                                    </span>
                                  </div>
                                )}
                              </button>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'stats' && (
        <MatchStatsComparisonTab
          matches={matches}
          scoresLoading={scoresLoading}
          dayOffset={dayOffset}
          onSelectDayOffset={(offset) => {
            setDayOffset(offset);
            setLiveOnly(false);
          }}
          onOpenMatchDetails={(leagueCode, eventId) =>
            setSelectedMatch({ leagueCode, eventId })
          }
          onPredictScore={onPredictScore}
          onRefreshScores={() => void loadLiveScores(false, true)}
          scoresUpdatedAt={scoresUpdatedAt}
        />
      )}

      {activeTab === 'teams' && (
        <div className="space-y-6">
          {/* Autocomplete search input */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
            <div ref={searchWrapRef} className="relative">
              <label
                htmlFor="global-team-search"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Search any club or national team (pop-out suggestions with real crests)
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="global-team-search"
                  type="text"
                  autoComplete="off"
                  value={teamQuery}
                  onFocus={() => setDropdownOpen(true)}
                  onChange={(e) => {
                    setTeamQuery(e.target.value);
                    setDropdownOpen(true);
                  }}
                  placeholder="Type a team name — e.g. Arsenal, Real Madrid, Al Nassr, Inter Miami, Brazil..."
                  className="w-full pl-9 pr-10 py-2.5 min-h-[44px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
                />
                {searching && (
                  <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                )}
              </div>

              {dropdownOpen && (
                <div className="absolute z-30 left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md shadow-lg max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {searchResults.length > 0 ? (
                    searchResults.map((team) => (
                      <button
                        key={`${team.leagueCode}-${team.id}`}
                        type="button"
                        onClick={() => void openTeamSchedule(team)}
                        className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <TeamLogoImg src={team.logo} name={team.name} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {team.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{team.leagueName}</p>
                          </div>
                        </div>
                        <span className="text-xs font-medium text-[#0F7A4A] dark:text-emerald-400 whitespace-nowrap shrink-0">
                          View Matches
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="px-4 py-4 space-y-2 text-xs text-slate-600 dark:text-slate-400">
                      <p>
                        No instant match in the live league directory for{' '}
                        <span className="font-semibold text-slate-900 dark:text-slate-100">"{teamQuery}"</span>.
                      </p>
                      {teamQuery.trim().length >= 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            setDropdownOpen(false);
                            onViewHistory(teamQuery.trim(), '');
                          }}
                          className="text-[#0F7A4A] dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
                        >
                          Search "{teamQuery.trim()}" worldwide via AI Match History →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {followedTeams.length > 0 && (
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                  Following:
                </span>
                {followedTeams.map((ft) => (
                  <button
                    key={`${ft.leagueCode}-${ft.id}`}
                    type="button"
                    onClick={() => void openTeamSchedule(ft)}
                    className="px-2.5 py-1 inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <TeamLogoImg src={ft.logo} name={ft.name} size="xs" />
                    <span>{ft.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {scheduleError && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400 font-medium">
              {scheduleError}
            </p>
          )}

          {scheduleLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center">
              <Loader2 className="w-5 h-5 mx-auto text-[#0F7A4A] dark:text-emerald-400 animate-spin" />
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Fetching upcoming matches and recent results...
              </p>
            </div>
          ) : !selectedSchedule ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Select any team to inspect its full schedule
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                Click inside the search box above and pick any club or national team. You will see their next match about to play, all upcoming matches ahead, official broadcast channels, and recent results.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Team Header & Next Match Card */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <TeamLogoImg
                      src={selectedSchedule.team.logo}
                      name={selectedSchedule.team.name}
                      size="md"
                    />
                    <div className="min-w-0">
                      <h3 className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 leading-none truncate">
                        {selectedSchedule.team.name}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {selectedSchedule.team.leagueName} · Auto-updated{' '}
                        {formatUpdatedAt(selectedSchedule.updatedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => toggleFollow(selectedSchedule.team)}
                      className={`px-3.5 py-2 min-h-[38px] inline-flex items-center gap-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                        isFollowing(selectedSchedule.team.id, selectedSchedule.team.leagueCode)
                          ? 'bg-[#ECFDF5] dark:bg-emerald-950/60 border-[#0F7A4A] dark:border-emerald-500 text-[#0F7A4A] dark:text-emerald-400'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          isFollowing(selectedSchedule.team.id, selectedSchedule.team.leagueCode)
                            ? 'fill-[#0F7A4A] dark:fill-emerald-400'
                            : ''
                        }`}
                      />
                      {isFollowing(selectedSchedule.team.id, selectedSchedule.team.leagueCode)
                        ? 'Following'
                        : 'Follow'}
                    </button>
                    {nextMatch && (
                      <button
                        type="button"
                        onClick={() =>
                          onPredictScore(
                            nextMatch.isHome ? selectedSchedule.team.name : nextMatch.opponent,
                            nextMatch.isHome ? nextMatch.opponent : selectedSchedule.team.name,
                          )
                        }
                        className="px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors cursor-pointer"
                      >
                        AI Predict Next Match
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onViewHistory(selectedSchedule.team.name, '')}
                      className="px-4 py-2 min-h-[38px] text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                      AI Match History
                    </button>
                  </div>
                </div>

                {nextMatch ? (
                  <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400">
                        Next Match About to Play
                        {formatCountdown(nextMatch.date)
                          ? ` · ${formatCountdown(nextMatch.date)}`
                          : ''}
                      </p>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {nextMatch.isHome ? 'vs' : 'at'}
                        </span>
                        <TeamLogoImg
                          src={nextMatch.opponentLogo}
                          name={nextMatch.opponent}
                          size="sm"
                        />
                        <span className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900 dark:text-slate-100">
                          {nextMatch.opponent}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {formatDateTime(nextMatch.date)}
                        {nextMatch.venue ? ` · ${nextMatch.venue}` : ''}
                      </p>
                    </div>

                    <div className="text-left sm:text-right text-xs space-y-1">
                      {nextMatch.broadcasts.length > 0 && (
                        <p className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                          <Tv className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                          {nextMatch.broadcasts.join(', ')}
                        </p>
                      )}
                      {nextMatch.matchUrl && isSafeHttpUrl(nextMatch.matchUrl) && (
                        <div>
                          <a
                            href={nextMatch.matchUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#0F7A4A] dark:text-emerald-400 hover:underline font-medium"
                          >
                            Match preview
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    No upcoming scheduled fixture is currently posted for this team.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Upcoming matches ahead */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Upcoming Matches Ahead ({selectedSchedule.upcoming.length})
                    </h4>
                  </div>
                  {selectedSchedule.upcoming.length === 0 ? (
                    <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400">No upcoming fixtures listed.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedSchedule.upcoming.map((u) => (
                        <li
                          key={u.id}
                          className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <TeamLogoImg src={u.opponentLogo} name={u.opponent} size="sm" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {u.isHome ? 'Home vs' : 'Away at'} {u.opponent}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {formatDateTime(u.date)}
                                {u.broadcasts[0] ? ` · ${u.broadcasts[0]}` : ''}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onPredictScore(
                                u.isHome ? selectedSchedule.team.name : u.opponent,
                                u.isHome ? u.opponent : selectedSchedule.team.name,
                              )
                            }
                            className="text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400 hover:text-[#0B613A] dark:hover:text-emerald-300 whitespace-nowrap cursor-pointer shrink-0"
                          >
                            AI Score
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Recent results */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Recent Results ({selectedSchedule.recent.length})
                    </h4>
                  </div>
                  {selectedSchedule.recent.length === 0 ? (
                    <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400">No recent results listed.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedSchedule.recent.map((r) => (
                        <li
                          key={r.id}
                          className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <TeamLogoImg src={r.opponentLogo} name={r.opponent} size="sm" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {r.isHome ? 'vs' : 'at'} {r.opponent}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {formatDateTime(r.date)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="font-[family-name:var(--font-mono)] text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                              {r.score || 'FT'}
                            </span>
                            {r.outcome && (
                              <span
                                className={`w-5 text-center text-xs font-[family-name:var(--font-mono)] font-bold ${
                                  r.outcome === 'W'
                                    ? 'text-[#0F7A4A] dark:text-emerald-400'
                                    : r.outcome === 'L'
                                      ? 'text-red-700 dark:text-red-400'
                                      : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {r.outcome}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'videos' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={videoSearch}
                onChange={(e) => setVideoSearch(e.target.value)}
                placeholder="Filter streams & highlights by team or league..."
                className="w-full pl-9 pr-3 py-1.5 min-h-[36px] text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-sm focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30"
              />
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
                Authorized live streams &amp; official match highlights
              </span>
              <button
                type="button"
                onClick={() => void loadVideos(false)}
                disabled={videosLoading}
                className="px-3 py-1.5 min-h-[36px] inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${videosLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          {/* Live & Upcoming Authorized Streams */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                {liveStreamCount > 0 ? (
                  <span className="w-2 h-2 rounded-full bg-[#0F7A4A] dark:bg-emerald-400 animate-pulse" />
                ) : (
                  <Radio className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                )}
                Live &amp; Upcoming Streams
                {liveStreamCount > 0 && (
                  <span className="text-xs font-medium text-[#0F7A4A] dark:text-emerald-400">
                    ({liveStreamCount} live now)
                  </span>
                )}
              </h3>
              {isAdmin && (
                <a
                  href="#admin-streams"
                  className="text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400 hover:underline"
                >
                  Add / Manage Streams →
                </a>
              )}
            </div>

            {visibleStreams.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    No authorized live streams are airing right now
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Alpha Odds plays official, authorized streams (YouTube Live, Twitch, Vimeo, HLS .m3u8, MP4, or licensed broadcaster embeds) directly inside the app with live scores. Check official TV channels in Live Scores or watch verified match highlights below.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('scores')}
                    className="px-3.5 py-2 min-h-[36px] text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-sm hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                  >
                    Live TV Listings
                  </button>
                  {isAdmin && (
                    <a
                      href="#admin-streams"
                      className="px-3.5 py-2 min-h-[36px] inline-flex items-center text-xs font-semibold text-white bg-[#0F7A4A] rounded-sm hover:bg-[#0B613A] whitespace-nowrap"
                    >
                      Publish Stream
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {visibleStreams.map((stream) => {
                  const matched = matches.find(
                    (m) => findMatchingStream(m, [stream])?.id === stream.id,
                  );
                  return (
                    <button
                      key={stream.id}
                      type="button"
                      onClick={() => setActiveStream({ stream, match: matched })}
                      className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden text-left hover:border-[#0F7A4A]/60 dark:hover:border-emerald-500/60 transition-colors cursor-pointer flex flex-col"
                    >
                      <div className="relative aspect-video bg-gradient-to-br from-slate-900 to-emerald-950 overflow-hidden">
                        {stream.thumbnailUrl && isValidHttpsUrl(stream.thumbnailUrl) && (
                          <img
                            src={stream.thumbnailUrl}
                            alt={stream.title}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                          />
                        )}
                        <div className="absolute inset-0 bg-black/30 group-hover:bg-black/20 flex items-center justify-center transition-colors">
                          <span className="w-12 h-12 rounded-full bg-white/95 text-slate-900 flex items-center justify-center shadow-sm">
                            <Play className="w-5 h-5 fill-slate-900 ml-0.5" />
                          </span>
                        </div>
                        <div className="absolute top-3 left-3 flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-black/75 text-white text-[11px] font-semibold">
                          {stream.status === 'live' && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          )}
                          {stream.status === 'live'
                            ? 'Live Now'
                            : stream.status === 'upcoming'
                              ? 'Upcoming'
                              : 'Ended'}
                        </div>
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                            {stream.competition} · {getProviderLabel(stream.provider)}
                          </p>
                          <h4 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                            {stream.title}
                          </h4>
                        </div>
                        {matched ? (
                          <p className="text-xs font-[family-name:var(--font-mono)] text-[#0F7A4A] dark:text-emerald-400 font-semibold tabular-nums">
                            {matched.state === 'pre'
                              ? formatMatchDateAndTime(matched.kickoffAt)
                              : `${matched.homeScore || '0'} – ${matched.awayScore || '0'} · ${matched.statusDetail}`}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {stream.kickoffAt ? formatDateTime(stream.kickoffAt) : 'Click to watch in-app'}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-2 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Official Match Highlights &amp; Replays
            </h3>

          {videosLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center">
              <Loader2 className="w-5 h-5 mx-auto text-[#0F7A4A] dark:text-emerald-400 animate-spin" />
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Loading latest match videos...</p>
            </div>
          ) : filteredVideos.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">No highlight videos match your filter right now.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredVideos.map((vid) => (
                <button
                  key={vid.id}
                  type="button"
                  onClick={() => setActiveVideo(vid)}
                  className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden text-left hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer flex flex-col"
                >
                  <div className="relative aspect-video bg-slate-900 overflow-hidden">
                    {vid.thumbnail && (
                      <img
                        src={vid.thumbnail}
                        alt={vid.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                      />
                    )}
                    <div className="absolute inset-0 bg-black/30 group-hover:bg-black/20 flex items-center justify-center transition-colors">
                      <span className="w-11 h-11 rounded-full bg-white/95 text-slate-900 flex items-center justify-center shadow-sm">
                        <Play className="w-5 h-5 fill-slate-900 ml-0.5" />
                      </span>
                    </div>
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {vid.competition}
                      </p>
                      <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        {vid.homeTeam && (
                          <ClubShield name={vid.homeTeam} size="xs" hideFallback />
                        )}
                        <span className="truncate">{vid.title}</span>
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-[family-name:var(--font-mono)] tabular-nums">
                      {vid.date ? formatDateTime(vid.date) : vid.videoTitle}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
          </div>
        </div>
      )}

      {/* Official Highlight Video Player Modal */}
      {activeVideo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeVideo.title}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setActiveVideo(null)}
        >
          <div
            className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{activeVideo.competition}</p>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeVideo.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveVideo(null)}
                aria-label="Close video player"
                className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                src={activeVideo.embedUrl}
                title={activeVideo.title}
                allow="autoplay; fullscreen; encrypted-media"
                allowFullScreen
                referrerPolicy="no-referrer"
                className="w-full h-full border-0"
              />
            </div>
          </div>
        </div>
      )}
      {activeTab === 'standings' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(standingsLeagues.length > 0
                ? standingsLeagues
                : [
                    { code: 'eng.1', name: 'Premier League' },
                    { code: 'esp.1', name: 'La Liga' },
                    { code: 'ita.1', name: 'Serie A' },
                    { code: 'ger.1', name: 'Bundesliga' },
                    { code: 'fra.1', name: 'Ligue 1' },
                    { code: 'uefa.champions', name: 'Champions League' },
                  ]
              ).map((lg) => (
                <button
                  key={lg.code}
                  type="button"
                  onClick={() => {
                    setStandingsLeague(lg.code);
                    setStandingsZone('all');
                  }}
                  className={`px-2.5 py-1.5 min-h-[32px] text-[11px] font-bold uppercase tracking-wide rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    standingsLeague === lg.code
                      ? 'bg-[#001E28] dark:bg-[#E11D48] text-white'
                      : 'text-[var(--ao-ink-muted)] hover:bg-[var(--ao-band)] hover:text-[var(--ao-ink)]'
                  }`}
                >
                  {lg.name}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={standingsSearch}
                  onChange={(e) => setStandingsSearch(e.target.value)}
                  placeholder="Find club..."
                  aria-label="Filter standings by club name"
                  className="pl-8 pr-2.5 py-1.5 min-h-[34px] w-36 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-sm focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30"
                />
              </div>

              <select
                aria-label="Filter by table zone"
                value={standingsZone}
                onChange={(e) => setStandingsZone(e.target.value as 'all' | 'ucl' | 'europa' | 'relegation')}
                className="px-2.5 py-1.5 min-h-[34px] text-xs font-medium bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30"
              >
                <option value="all">All Clubs</option>
                <option value="ucl">Champions League</option>
                <option value="europa">Europa League</option>
                <option value="relegation">Relegation Zone</option>
              </select>
            </div>
          </div>

          {standingsError && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400 font-medium">{standingsError}</p>
          )}

          {standingsLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="px-4 py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-5 h-3.5 rounded-sm ao-skeleton" />
                    <div className="w-4 h-4 rounded-sm ao-skeleton" />
                    <div className="w-36 h-3.5 rounded-sm ao-skeleton" />
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-3.5 rounded-sm ao-skeleton" />
                    <div className="w-8 h-3.5 rounded-sm ao-skeleton" />
                    <div className="w-10 h-4 rounded-sm ao-skeleton" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredStandings.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg py-12 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
              <p>No clubs match your current filter.</p>
              {(standingsSearch.trim() || standingsZone !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setStandingsSearch('');
                    setStandingsZone('all');
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-sm hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Show Full Table
                </button>
              )}
            </div>
          ) : (
            <div className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse min-w-[580px]">
                  <thead>
                    <tr className="border-b border-[var(--ao-line)] bg-[var(--ao-band)] text-[11px] font-bold uppercase tracking-wider text-[var(--ao-ink)]">
                      <th className="py-3 pl-4 pr-2 text-left w-10">Pos</th>
                      <th className="py-3 px-2 text-left">Club</th>
                      <th className="py-3 px-2 text-left hidden md:table-cell">Status</th>
                      <th className="py-3 px-2 text-center">MP</th>
                      <th className="py-3 px-2 text-center">W</th>
                      <th className="py-3 px-2 text-center">D</th>
                      <th className="py-3 px-2 text-center">L</th>
                      <th className="py-3 px-2 text-center hidden sm:table-cell">GF</th>
                      <th className="py-3 px-2 text-center hidden sm:table-cell">GA</th>
                      <th className="py-3 px-2 text-center">GD</th>
                      <th className="py-3 pl-2 pr-4 text-right">Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredStandings.map((row) => {
                      const lowerNote = row.note.toLowerCase();
                      const zoneLabel = lowerNote.includes('champions')
                        ? 'UCL'
                        : lowerNote.includes('europa')
                          ? 'Europa'
                          : lowerNote.includes('relegation')
                            ? 'Releg.'
                            : '';
                      const rankColor = lowerNote.includes('champions')
                        ? 'text-[#0F7A4A] dark:text-emerald-400 font-semibold'
                        : lowerNote.includes('europa')
                          ? 'text-amber-700 dark:text-amber-400 font-semibold'
                          : lowerNote.includes('relegation')
                            ? 'text-red-700 dark:text-red-400 font-semibold'
                            : 'text-slate-500 dark:text-slate-400';
                      const leagueName =
                        standingsLeagues.find((l) => l.code === standingsLeague)?.name ||
                        'League';
                      return (
                        <tr
                          key={row.teamId}
                          onClick={() => {
                            void openTeamSchedule({
                              id: row.teamId,
                              name: row.teamName,
                              shortName: row.shortName || row.teamName,
                              leagueCode: standingsLeague,
                              leagueName,
                              logo: row.logo,
                            });
                          }}
                          title={`Click to view ${row.teamName} fixtures and form`}
                          className="h-10 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                        >
                          <td className={`py-2.5 pl-4 pr-2 font-[family-name:var(--font-mono)] text-xs tabular-nums ${rankColor}`}>
                            {row.rank}
                          </td>
                          <td className="py-2.5 px-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <TeamLogoImg src={row.logo} name={row.teamName} size="xs" />
                              <span className="font-medium text-slate-900 dark:text-slate-100 truncate hover:text-[#0F7A4A] dark:hover:text-emerald-400">
                                {row.teamName}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-xs hidden md:table-cell">
                            {zoneLabel ? (
                              <span className={rankColor}>{zoneLabel}</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-center font-[family-name:var(--font-mono)] text-xs text-slate-600 dark:text-slate-400 tabular-nums">{row.gamesPlayed}</td>
                          <td className="py-2.5 px-2 text-center font-[family-name:var(--font-mono)] text-xs text-slate-700 dark:text-slate-300 tabular-nums">{row.wins}</td>
                          <td className="py-2.5 px-2 text-center font-[family-name:var(--font-mono)] text-xs text-slate-600 dark:text-slate-400 tabular-nums">{row.draws}</td>
                          <td className="py-2.5 px-2 text-center font-[family-name:var(--font-mono)] text-xs text-slate-600 dark:text-slate-400 tabular-nums">{row.losses}</td>
                          <td className="py-2.5 px-2 text-center font-[family-name:var(--font-mono)] text-xs text-slate-500 dark:text-slate-400 tabular-nums hidden sm:table-cell">{row.goalsFor}</td>
                          <td className="py-2.5 px-2 text-center font-[family-name:var(--font-mono)] text-xs text-slate-500 dark:text-slate-400 tabular-nums hidden sm:table-cell">{row.goalsAgainst}</td>
                          <td className="py-2.5 px-2 text-center font-[family-name:var(--font-mono)] text-xs text-slate-700 dark:text-slate-300 tabular-nums">{row.goalDiff}</td>
                          <td className="py-2.5 pl-2 pr-4 text-right font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">{row.points}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span><strong className="font-semibold text-[#0F7A4A] dark:text-emerald-400">UCL</strong> Champions League</span>
                  <span><strong className="font-semibold text-amber-700 dark:text-amber-400">Europa</strong> Europa League</span>
                  <span><strong className="font-semibold text-red-700 dark:text-red-400">Releg.</strong> Relegation zone</span>
                </div>
                <span className="text-[11px]">Click any club to inspect upcoming fixtures</span>
              </div>
            </div>
          )}
        </div>
      )}
        </div>
      </div>

      {selectedMatch && (
        <MatchDetailsModal
          leagueCode={selectedMatch.leagueCode}
          eventId={selectedMatch.eventId}
          onClose={() => setSelectedMatch(null)}
          onPredictScore={onPredictScore}
          onViewHistory={onViewHistory}
        />
      )}

      {activeStream && (
        <LiveStreamModal
          stream={activeStream.stream}
          matchedMatch={activeStream.match}
          onClose={() => setActiveStream(null)}
          onOpenStats={(leagueCode, eventId) => setSelectedMatch({ leagueCode, eventId })}
          onPredictScore={onPredictScore}
        />
      )}
    </section>
  );
}
