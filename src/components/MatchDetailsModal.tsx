import { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  MapPin,
  Share2,
  Shield,
  Tv,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { ClubShield } from './ClubShield';
import { formatKickoff } from '../lib/scoring';
import type { MatchDetails, StandingsRow } from '../types';

interface MatchDetailsModalProps {
  leagueCode: string;
  eventId: string;
  onClose: () => void;
  onPredictScore: (homeTeam: string, awayTeam: string) => void;
  onViewHistory: (homeTeam: string, awayTeam: string) => void;
}

function parseStatNumber(raw: string): number {
  const num = Number.parseFloat(raw.replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const p = new URL(raw);
    return p.protocol === 'https:' || p.protocol === 'http:';
  } catch {
    return false;
  }
}

function normTeam(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(fc|cf|afc|sc|ac|as|ssc|ud|cd|rc|sv|bv|rb)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function MatchDetailsModal({
  leagueCode,
  eventId,
  onClose,
  onPredictScore,
  onViewHistory,
}: MatchDetailsModalProps) {
  const [details, setDetails] = useState<MatchDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'overview' | 'stats' | 'lineups' | 'table'>('overview');
  const [shared, setShared] = useState(false);

  const [standings, setStandings] = useState<StandingsRow[]>([]);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [standingsLoadedFor, setStandingsLoadedFor] = useState('');

  const handleShare = async () => {
    if (!details) return;
    const score =
      details.state === 'pre' ? 'vs' : `${details.homeScore || '0'}–${details.awayScore || '0'}`;
    const text = `${details.homeTeam} ${score} ${details.awayTeam} (${details.leagueName} · ${details.statusDetail})`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: text, text, url: details.matchUrl || window.location.origin });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setShared(true);
      window.setTimeout(() => setShared(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/match-details/${encodeURIComponent(leagueCode)}/${encodeURIComponent(eventId)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error('Match details unavailable.');
        return (await r.json()) as MatchDetails;
      })
      .then((data) => {
        if (!active) return;
        setDetails(data);
        if (data.keyEvents.length === 0 && data.stats.length > 0) setTab('stats');
        else if (data.keyEvents.length === 0 && data.lineups.length > 0) setTab('lineups');
        else setTab('overview');
      })
      .catch(() => {
        if (!active) return;
        setError('Match details are not available yet for this fixture.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [leagueCode, eventId]);

  useEffect(() => {
    if (tab !== 'table' || !leagueCode || standingsLoadedFor === leagueCode) return;
    let active = true;
    setStandingsLoading(true);
    fetch(`/api/standings?league=${encodeURIComponent(leagueCode)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error('No table');
        return (await r.json()) as { rows?: StandingsRow[] };
      })
      .then((d) => {
        if (!active) return;
        setStandings(Array.isArray(d.rows) ? d.rows : []);
        setStandingsLoadedFor(leagueCode);
      })
      .catch(() => {
        if (!active) return;
        setStandings([]);
        setStandingsLoadedFor(leagueCode);
      })
      .finally(() => {
        if (active) setStandingsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, leagueCode, standingsLoadedFor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const homeKey = details ? normTeam(details.homeTeam) : '';
  const awayKey = details ? normTeam(details.awayTeam) : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Match details drawer"
      className="fixed inset-0 z-50 flex justify-end items-end sm:items-stretch bg-black/60 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full sm:w-[520px] max-w-full max-h-[92vh] sm:max-h-full sm:h-full bg-white dark:bg-slate-900 rounded-t-md sm:rounded-none border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3 bg-[#001E28] text-white shrink-0">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wide truncate">
              {details?.leagueName || 'Match Center'}
            </p>
            {details?.kickoffAt && (
              <p className="text-[11px] text-white/70 font-[family-name:var(--font-mono)] tabular-nums">
                {formatKickoff(details.kickoffAt)}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {details && (
              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label="Share match summary"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm text-xs font-medium text-white/85 hover:bg-white/10 transition-colors cursor-pointer"
              >
                {shared ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
                <span>{shared ? 'Copied' : 'Share'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close match details"
              className="p-1.5 rounded-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto flex-1">
          {loading ? (
            <div className="py-16 text-center">
              <Loader2 className="w-6 h-6 mx-auto text-[#0F7A4A] dark:text-emerald-400 animate-spin" />
              <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400">
                Loading match timeline, stats &amp; lineups...
              </p>
            </div>
          ) : error || !details ? (
            <div className="py-14 px-6 text-center space-y-2">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {error || 'Details unavailable.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Lineups and live stats typically appear closer to kickoff.
              </p>
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-4">
              {/* Scoreboard Header */}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="flex flex-col items-center text-center gap-2 min-w-0">
                  {details.homeLogo && isSafeHttpUrl(details.homeLogo) ? (
                    <img
                      src={details.homeLogo}
                      alt={`${details.homeTeam} crest`}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 object-contain"
                    />
                  ) : (
                    <ClubShield name={details.homeTeam} size="md" />
                  )}
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                    {details.homeTeam}
                  </p>
                </div>

                <div className="text-center px-2">
                  <p className="font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                    {details.state === 'pre'
                      ? 'VS'
                      : `${details.homeScore || '0'} – ${details.awayScore || '0'}`}
                  </p>
                  <p
                    className={`mt-1.5 text-[11px] font-bold uppercase tracking-wide font-[family-name:var(--font-mono)] ${
                      details.state === 'in'
                        ? 'text-[#E11D48] dark:text-[#FF3366]'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {details.statusDetail}
                  </p>
                </div>

                <div className="flex flex-col items-center text-center gap-2 min-w-0">
                  {details.awayLogo && isSafeHttpUrl(details.awayLogo) ? (
                    <img
                      src={details.awayLogo}
                      alt={`${details.awayTeam} crest`}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 object-contain"
                    />
                  ) : (
                    <ClubShield name={details.awayTeam} size="md" />
                  )}
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                    {details.awayTeam}
                  </p>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onPredictScore(details.homeTeam, details.awayTeam);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] text-xs font-bold text-white bg-[#0F7A4A] rounded-sm hover:bg-[#0B613A] cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Run AI Fast xG
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewHistory(details.homeTeam, details.awayTeam);
                  }}
                  className="px-3.5 py-2 min-h-[36px] text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-sm hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  H2H History
                </button>
                {details.matchUrl && isSafeHttpUrl(details.matchUrl) && (
                  <a
                    href={details.matchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-2 min-h-[36px] text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Report
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {/* Meta strip */}
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {details.venue && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {details.venue}
                  </span>
                )}
                {details.attendance && (
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    {details.attendance}
                  </span>
                )}
                {details.officials.length > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5" />
                    Ref: {details.officials[0]}
                  </span>
                )}
                {details.broadcasts.length > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Tv className="w-3.5 h-3.5" />
                    {details.broadcasts.join(', ')}
                  </span>
                )}
              </div>

              {/* Sub-tabs */}
              <div className="inline-flex w-full items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-sm">
                {(
                  [
                    { id: 'overview', label: 'Timeline' },
                    { id: 'stats', label: `Stats (${details.stats.length})` },
                    { id: 'lineups', label: 'Lineups' },
                    { id: 'table', label: 'Table' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`flex-1 py-1.5 text-[11px] font-bold uppercase tracking-wide rounded-sm transition-colors cursor-pointer ${
                      tab === item.id
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {tab === 'overview' && (
                <div className="space-y-4">
                  {details.keyEvents.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                        Goals &amp; Cards Timeline
                      </h4>
                      <div className="border border-slate-200 dark:border-slate-800 rounded-sm divide-y divide-slate-100 dark:divide-slate-800">
                        {details.keyEvents.map((ev, idx) => (
                          <div key={idx} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-[family-name:var(--font-mono)] font-semibold text-slate-500 dark:text-slate-400 w-9 shrink-0 tabular-nums">
                                {ev.minute || '—'}
                              </span>
                              <span
                                className={`font-bold shrink-0 ${
                                  ev.type === 'Goal'
                                    ? 'text-[#0F7A4A] dark:text-emerald-400'
                                    : ev.type === 'Red Card'
                                      ? 'text-red-700 dark:text-red-400'
                                      : ev.type === 'Yellow Card'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {ev.type}
                              </span>
                              <span className="text-slate-800 dark:text-slate-200 truncate">{ev.text}</span>
                            </div>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 truncate max-w-[95px]">
                              {ev.team}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(details.homeForm.length > 0 || details.awayForm.length > 0) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {[
                        { title: `${details.homeTeam} Form`, rows: details.homeForm },
                        { title: `${details.awayTeam} Form`, rows: details.awayForm },
                      ].map((side) => (
                        <div key={side.title} className="border border-slate-200 dark:border-slate-800 rounded-sm overflow-hidden">
                          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate">
                            {side.title}
                          </div>
                          {side.rows.length === 0 ? (
                            <p className="px-3 py-4 text-xs text-slate-500 dark:text-slate-400">
                              No recent matches listed.
                            </p>
                          ) : (
                            <div className="divide-y divide-slate-100 dark:divide-slate-800">
                              {side.rows.map((r, i) => (
                                <div key={i} className="px-3 py-1.5 flex items-center justify-between text-xs gap-2">
                                  <span className="text-slate-700 dark:text-slate-300 truncate">{r.opponent}</span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="font-[family-name:var(--font-mono)] text-slate-600 dark:text-slate-400 tabular-nums">
                                      {r.score || '—'}
                                    </span>
                                    {r.outcome && (
                                      <span
                                        className={`w-4.5 h-4.5 inline-flex items-center justify-center rounded-sm text-[10px] font-bold ${
                                          r.outcome === 'W'
                                            ? 'bg-[#ECFDF5] dark:bg-emerald-950/70 text-[#0F7A4A] dark:text-emerald-400'
                                            : r.outcome === 'L'
                                              ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400'
                                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                        }`}
                                      >
                                        {r.outcome}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {details.keyEvents.length === 0 &&
                    details.homeForm.length === 0 &&
                    details.awayForm.length === 0 && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
                        Match events and recent form will appear here as kickoff approaches.
                      </p>
                    )}
                </div>
              )}

              {tab === 'stats' && (
                <div className="space-y-3">
                  {details.stats.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                      Live team stats (possession, shots, corners) appear once the match kicks off.
                    </p>
                  ) : (
                    details.stats.map((st) => {
                      const hNum = parseStatNumber(st.homeValue);
                      const aNum = parseStatNumber(st.awayValue);
                      const total = hNum + aNum;
                      const hPct = total > 0 ? Math.round((hNum / total) * 100) : 50;
                      return (
                        <div key={st.name} className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-[family-name:var(--font-mono)] tabular-nums">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">{st.homeValue}</span>
                            <span className="text-slate-500 dark:text-slate-400 font-sans font-medium">{st.label}</span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">{st.awayValue}</span>
                          </div>
                          <div className="h-1.5 rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                            <div className="h-full bg-[#0F7A4A] dark:bg-emerald-500" style={{ width: `${hPct}%` }} />
                            <div className="h-full bg-slate-700 dark:bg-slate-500" style={{ width: `${100 - hPct}%` }} />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {tab === 'lineups' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {details.lineups.length === 0 ? (
                    <p className="sm:col-span-2 text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                      Starting lineups are typically confirmed 45–60 minutes before kickoff.
                    </p>
                  ) : (
                    details.lineups.map((team) => {
                      const starters = team.players.filter((p) => p.starter);
                      const bench = team.players.filter((p) => !p.starter);
                      return (
                        <div key={team.teamName} className="border border-slate-200 dark:border-slate-800 rounded-sm overflow-hidden">
                          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {team.teamName}
                            </span>
                            {team.formation && (
                              <span className="text-[11px] font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400">
                                {team.formation}
                              </span>
                            )}
                          </div>
                          <div className="divide-y divide-slate-100 dark:divide-slate-800">
                            {(starters.length > 0 ? starters : team.players).map((p, i) => (
                              <div key={i} className="px-3 py-1.5 flex items-center justify-between text-xs gap-2">
                                <span className="text-slate-800 dark:text-slate-200 truncate">
                                  <span className="inline-block w-5 font-[family-name:var(--font-mono)] text-slate-400 dark:text-slate-500">
                                    {p.jersey || '—'}
                                  </span>
                                  {p.name}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                                  {p.position}
                                </span>
                              </div>
                            ))}
                            {bench.length > 0 && starters.length > 0 && (
                              <>
                                <div className="px-3 py-1 bg-slate-50 dark:bg-slate-950 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  Substitutes
                                </div>
                                {bench.slice(0, 7).map((p, i) => (
                                  <div key={`b-${i}`} className="px-3 py-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 gap-2">
                                    <span className="truncate">
                                      <span className="inline-block w-5 font-[family-name:var(--font-mono)] text-slate-400 dark:text-slate-500">
                                        {p.jersey || '—'}
                                      </span>
                                      {p.name}
                                    </span>
                                    <span className="text-[10px] shrink-0">{p.position}</span>
                                  </div>
                                ))}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {tab === 'table' && (
                <div className="space-y-2">
                  {standingsLoading ? (
                    <div className="py-10 text-center">
                      <Loader2 className="w-5 h-5 mx-auto animate-spin text-[#0F7A4A] dark:text-emerald-400" />
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Loading league table...</p>
                    </div>
                  ) : standings.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                      No league table is available for this competition right now.
                    </p>
                  ) : (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-sm overflow-hidden">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                            <th className="py-2 pl-3 pr-2 text-left w-7">#</th>
                            <th className="py-2 px-2 text-left">Club</th>
                            <th className="py-2 px-2 text-center w-8">P</th>
                            <th className="py-2 px-2 text-center w-10">GD</th>
                            <th className="py-2 pl-2 pr-3 text-right w-10">Pts</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {standings.map((row) => {
                            const rKey = normTeam(row.teamName);
                            const isMatchClub =
                              (homeKey && (rKey === homeKey || rKey.includes(homeKey) || homeKey.includes(rKey))) ||
                              (awayKey && (rKey === awayKey || rKey.includes(awayKey) || awayKey.includes(rKey)));
                            return (
                              <tr
                                key={`${row.rank}-${row.teamId}`}
                                className={
                                  isMatchClub
                                    ? 'bg-[#ECFDF5] dark:bg-emerald-950/50 font-semibold'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                }
                              >
                                <td className="py-2 pl-3 pr-2 font-[family-name:var(--font-mono)] tabular-nums text-slate-500 dark:text-slate-400">
                                  {row.rank}
                                </td>
                                <td className="py-2 px-2 text-slate-900 dark:text-slate-100 truncate max-w-[190px]">
                                  {row.teamName}
                                </td>
                                <td className="py-2 px-2 text-center font-[family-name:var(--font-mono)] tabular-nums text-slate-600 dark:text-slate-400">
                                  {row.gamesPlayed}
                                </td>
                                <td className="py-2 px-2 text-center font-[family-name:var(--font-mono)] tabular-nums text-slate-600 dark:text-slate-400">
                                  {row.goalDiff}
                                </td>
                                <td className="py-2 pl-2 pr-3 text-right font-[family-name:var(--font-mono)] font-bold tabular-nums text-slate-900 dark:text-slate-100">
                                  {row.points}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
