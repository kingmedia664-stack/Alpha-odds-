import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Flame, Sparkles } from 'lucide-react';
import type { Competition, FeaturedLeagueMeta, Fixture } from '../types';

interface FeaturedMatchesSectionProps {
  fixtures: Fixture[];
  leagueMeta: FeaturedLeagueMeta[];
  loading: boolean;
  onPredictMatch: (homeTeam: string, awayTeam: string) => void;
  onMoreEvents: (leagueCode: string, firstKickoffAt?: string) => void;
}

const TOP_LEAGUE_ORDER: Array<{ code: string; name: Competition }> = [
  { code: 'eng.1', name: 'Premier League' },
  { code: 'esp.1', name: 'La Liga' },
  { code: 'ita.1', name: 'Serie A' },
  { code: 'ger.1', name: 'Bundesliga' },
  { code: 'uefa.champions', name: 'Champions League' },
];

const LEAGUE_CODE_BY_NAME = new Map<string, string>(
  TOP_LEAGUE_ORDER.map((l) => [l.name, l.code]),
);

function formatCardTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'TBD';
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatCardDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '--/--';
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

function getInitials(name: string, shortCode?: string): string {
  const cleanShort = (shortCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleanShort.length >= 2 && cleanShort.length <= 3) return cleanShort;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'FC';
}

function isSafeImgUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function TeamCrest({
  src,
  name,
  shortCode,
  color,
}: {
  src?: string;
  name: string;
  shortCode?: string;
  color?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (src && !failed && isSafeImgUrl(src)) {
    return (
      <img
        src={src}
        alt={`${name} crest`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-6 h-6 object-contain shrink-0"
      />
    );
  }

  return (
    <span
      style={{ backgroundColor: color || '#2B3038' }}
      className="w-6 h-6 rounded-full inline-flex items-center justify-center text-[9px] font-bold text-white border border-white/15 shrink-0 tracking-tight"
      aria-hidden="true"
    >
      {getInitials(name, shortCode).slice(0, 2)}
    </span>
  );
}

function LeagueChipLogo({
  src,
  name,
}: {
  src?: string;
  name: string;
}) {
  const [failed, setFailed] = useState(false);

  if (src && !failed && isSafeImgUrl(src)) {
    return (
      <span className="w-6 h-6 rounded-full bg-white/95 p-0.5 inline-flex items-center justify-center shrink-0 overflow-hidden">
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className="w-full h-full object-contain"
        />
      </span>
    );
  }

  return (
    <span className="w-6 h-6 rounded-full bg-[#2B2F36] border border-white/15 inline-flex items-center justify-center text-[9px] font-bold text-[#F5B82E] shrink-0">
      {getInitials(name).slice(0, 2)}
    </span>
  );
}

function WatermarkCrest({ src, name }: { src?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed || !isSafeImgUrl(src)) return null;
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className="pointer-events-none select-none absolute right-2 top-1/2 -translate-y-1/2 w-36 h-36 object-contain opacity-[0.06] grayscale brightness-200"
    />
  );
}

function GoldFootballIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="w-6 h-6 shrink-0"
    >
      <circle cx="14" cy="14" r="10.5" stroke="#F5B82E" strokeWidth="2.1" />
      <polygon
        points="14,8.6 18.2,11.6 16.6,16.4 11.4,16.4 9.8,11.6"
        fill="#F5B82E"
      />
      <path
        d="M14 3.5V8.6M23.9 10.6L18.2 11.6M20.2 22.5L16.6 16.4M7.8 22.5L11.4 16.4M4.1 10.6L9.8 11.6"
        stroke="#F5B82E"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M3.5 20.5C7 25.2 14.5 26.8 21.5 23.2"
        stroke="#F5B82E"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function FeaturedMatchesSection({
  fixtures,
  leagueMeta,
  loading,
  onPredictMatch,
  onMoreEvents,
}: FeaturedMatchesSectionProps) {
  const [selectedOdds, setSelectedOdds] = useState<Record<string, '1' | 'X' | '2'>>({});

  // Build ordered top-league tabs strictly from available fixtures / metadata
  const leagueTabs = useMemo(() => {
    const metaByCode = new Map(leagueMeta.map((m) => [m.code, m]));
    const countByCode = new Map<string, number>();
    const logoByCode = new Map<string, string>();

    for (const f of fixtures) {
      if (f.status === 'finished') continue;
      const code = f.leagueCode || LEAGUE_CODE_BY_NAME.get(f.competition) || '';
      if (!code) continue;
      countByCode.set(code, (countByCode.get(code) || 0) + 1);
      if (f.leagueLogo && !logoByCode.has(code)) {
        logoByCode.set(code, f.leagueLogo);
      }
    }

    const tabs: FeaturedLeagueMeta[] = [];
    for (const lg of TOP_LEAGUE_ORDER) {
      const meta = metaByCode.get(lg.code);
      const localCount = countByCode.get(lg.code) || 0;
      const total = Math.max(localCount, meta?.totalUpcoming || 0);
      if (localCount > 0) {
        tabs.push({
          code: lg.code,
          name: lg.name,
          logo: meta?.logo || logoByCode.get(lg.code) || '',
          totalUpcoming: total,
        });
      }
    }
    return tabs;
  }, [fixtures, leagueMeta]);

  const [selectedLeague, setSelectedLeague] = useState<string>('');

  useEffect(() => {
    if (leagueTabs.length === 0) return;
    if (!selectedLeague || !leagueTabs.some((t) => t.code === selectedLeague)) {
      setSelectedLeague(leagueTabs[0].code);
    }
  }, [leagueTabs, selectedLeague]);

  const activeTab = useMemo(
    () => leagueTabs.find((t) => t.code === selectedLeague) || leagueTabs[0] || null,
    [leagueTabs, selectedLeague],
  );

  const visibleMatches = useMemo(() => {
    if (!activeTab) return [];
    return fixtures
      .filter((f) => {
        if (f.status === 'finished') return false;
        const code = f.leagueCode || LEAGUE_CODE_BY_NAME.get(f.competition) || '';
        return code === activeTab.code;
      })
      .sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt));
  }, [fixtures, activeTab]);

  const handleToggleOdd = (fixtureId: string, pick: '1' | 'X' | '2') => {
    setSelectedOdds((prev) => {
      if (prev[fixtureId] === pick) {
        const next = { ...prev };
        delete next[fixtureId];
        return next;
      }
      return { ...prev, [fixtureId]: pick };
    });
  };

  return (
    <section
      aria-label="Featured matches"
      className="pb-6"
    >
      <div className="relative rounded-xl overflow-hidden bg-[#121417] border border-white/[0.08]">
        {/* Subtle gold top glow matching the screenshot */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_62%_95%_at_16%_0%,rgba(245,184,46,0.22),transparent_72%)]"
        />

        <div className="relative px-4 sm:px-5 pt-4 pb-5 space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <GoldFootballIcon />
              <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-[26px] font-bold uppercase tracking-wide text-white leading-none truncate">
                Featured Matches
              </h2>
            </div>
          </div>

          {/* League filter chips row */}
          {loading ? (
            <div className="flex items-center gap-2 overflow-hidden">
              <div className="h-11 w-40 rounded-lg bg-white/[0.07] animate-pulse shrink-0" />
              <div className="h-11 w-11 rounded-lg bg-white/[0.05] animate-pulse shrink-0" />
              <div className="h-11 w-11 rounded-lg bg-white/[0.05] animate-pulse shrink-0" />
              <div className="h-11 w-11 rounded-lg bg-white/[0.05] animate-pulse shrink-0" />
            </div>
          ) : leagueTabs.length > 0 ? (
            <div
              role="tablist"
              aria-label="Filter featured matches by league"
              className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {leagueTabs.map((lg) => {
                const isSelected = activeTab?.code === lg.code;
                return (
                  <button
                    key={lg.code}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-label={lg.name}
                    title={lg.name}
                    onClick={() => setSelectedLeague(lg.code)}
                    className={`min-h-[44px] rounded-lg border inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F5B82E] ${
                      isSelected
                        ? 'px-3.5 py-2 gap-2.5 bg-[#272A30] border-white/12 text-white'
                        : 'w-11 h-11 bg-[#181B20] border-white/[0.07] hover:bg-[#22262C] hover:border-white/15'
                    }`}
                  >
                    <LeagueChipLogo src={lg.logo} name={lg.name} />
                    {isSelected && (
                      <span className="text-sm font-bold whitespace-nowrap leading-none">
                        {lg.name}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Horizontal scroll-snap match cards */}
          {loading ? (
            <div className="flex gap-3 overflow-hidden">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="w-[84%] sm:w-[330px] lg:w-[356px] shrink-0 h-[196px] rounded-xl bg-[#1A1D22] border border-white/[0.06] p-4 space-y-4 animate-pulse"
                >
                  <div className="h-4 w-32 rounded bg-white/10" />
                  <div className="flex justify-between items-center gap-3">
                    <div className="space-y-2.5 flex-1">
                      <div className="h-5 w-36 rounded bg-white/10" />
                      <div className="h-5 w-32 rounded bg-white/10" />
                    </div>
                    <div className="space-y-1.5 flex flex-col items-end">
                      <div className="h-7 w-16 rounded bg-white/10" />
                      <div className="h-3 w-11 rounded bg-white/10" />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div className="h-11 rounded-lg bg-white/10" />
                    <div className="h-11 rounded-lg bg-white/10" />
                    <div className="h-11 rounded-lg bg-white/10" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleMatches.length === 0 ? (
            <div className="rounded-xl bg-[#1A1D22] border border-white/[0.07] px-5 py-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-200">
                No upcoming featured matches available right now.
              </p>
              <button
                type="button"
                onClick={() => onMoreEvents('all')}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#F5B82E] hover:bg-[#E0A720] text-[#111315] text-xs font-bold uppercase tracking-wide transition-colors cursor-pointer"
              >
                View All Live Scores
              </button>
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-1.5 pr-4 [scrollbar-width:thin]">
              {visibleMatches.map((match) => {
                const picked = selectedOdds[match.id];
                const leagueCode =
                  match.leagueCode || LEAGUE_CODE_BY_NAME.get(match.competition) || activeTab?.code || 'eng.1';
                const leagueLogo = match.leagueLogo || activeTab?.logo || '';
                const moreCount = activeTab?.totalUpcoming ?? visibleMatches.length;

                return (
                  <article
                    key={match.id}
                    className="relative w-[84%] sm:w-[332px] lg:w-[356px] shrink-0 snap-start rounded-xl bg-[#1A1D22] border border-white/[0.07] hover:border-[#F5B82E]/35 transition-colors p-4 flex flex-col justify-between overflow-hidden"
                  >
                    {/* Faint league logo watermark in card background */}
                    <WatermarkCrest src={leagueLogo} name={match.competition} />

                    {/* Main clickable area -> opens match in AI Lab */}
                    <button
                      type="button"
                      onClick={() => onPredictMatch(match.homeTeam, match.awayTeam)}
                      className="relative z-10 w-full text-left space-y-3.5 cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-[#F5B82E]"
                      aria-label={`Analyze ${match.homeTeam} vs ${match.awayTeam} in AI Lab`}
                    >
                      {/* Top row: label + fire icon */}
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-bold text-white tracking-tight">
                          Featured Matches
                        </span>
                        <span
                          aria-hidden="true"
                          className="w-6 h-5 rounded bg-[#2A2E35] inline-flex items-center justify-center"
                        >
                          <Flame className="w-3.5 h-3.5 text-[#F5B82E] fill-[#F5B82E]" />
                        </span>
                      </div>

                      {/* Middle row: Teams on left, Kickoff time + date on right */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex flex-col gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <TeamCrest
                              src={match.homeLogo}
                              name={match.homeTeam}
                              shortCode={match.homeShort}
                              color={match.homeColor}
                            />
                            <span className="text-[15px] font-semibold text-white truncate">
                              {match.homeTeam}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5 min-w-0">
                            <TeamCrest
                              src={match.awayLogo}
                              name={match.awayTeam}
                              shortCode={match.awayShort}
                              color={match.awayColor}
                            />
                            <span className="text-[15px] font-semibold text-white truncate">
                              {match.awayTeam}
                            </span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-[family-name:var(--font-mono)] text-2xl sm:text-[26px] font-bold text-white tabular-nums leading-none tracking-tight">
                            {formatCardTime(match.kickoffAt)}
                          </p>
                          <p className="font-[family-name:var(--font-mono)] text-xs font-medium text-slate-300/85 tabular-nums mt-1.5">
                            {formatCardDate(match.kickoffAt)}
                          </p>
                        </div>
                      </div>
                    </button>

                    {/* Odds 1 / X / 2 (selection only) OR AI Predict button when real odds are unavailable */}
                    <div className="relative z-10 mt-4">
                      {match.odds1x2 ? (
                        <div
                          className="grid grid-cols-3 gap-2"
                          role="group"
                          aria-label={`1X2 odds for ${match.homeTeam} vs ${match.awayTeam}`}
                        >
                          {(
                            [
                              { key: '1', label: '1', val: match.odds1x2.home },
                              { key: 'X', label: 'X', val: match.odds1x2.draw },
                              { key: '2', label: '2', val: match.odds1x2.away },
                            ] as const
                          ).map((opt) => {
                            const active = picked === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                aria-pressed={active}
                                onClick={() => handleToggleOdd(match.id, opt.key)}
                                className={`min-h-[44px] px-3 rounded-lg border flex items-center justify-between text-[13px] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#F5B82E] ${
                                  active
                                    ? 'bg-[#F5B82E] border-[#F5B82E] text-[#111315] font-bold'
                                    : 'bg-[#262930] border-white/[0.06] text-slate-100 hover:bg-[#30343D] hover:border-white/15 font-semibold'
                                }`}
                              >
                                <span className={active ? 'text-[#111315]/85' : 'text-slate-300'}>
                                  {opt.label}
                                </span>
                                <span className="font-[family-name:var(--font-mono)] tabular-nums font-bold">
                                  {opt.val}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onPredictMatch(match.homeTeam, match.awayTeam)}
                          className="w-full min-h-[44px] px-4 rounded-lg bg-[#F5B82E] hover:bg-[#E0A720] text-[#111315] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <Sparkles className="w-4 h-4" />
                          AI Predict
                        </button>
                      )}

                      {/* More Events (count) > link */}
                      <div className="pt-3 flex justify-center">
                        <button
                          type="button"
                          onClick={() => onMoreEvents(leagueCode, visibleMatches[0]?.kickoffAt)}
                          className="inline-flex items-center justify-center gap-0.5 text-xs font-medium text-slate-300 hover:text-[#F5B82E] transition-colors cursor-pointer py-1 px-2 rounded focus-visible:outline-2 focus-visible:outline-[#F5B82E]"
                        >
                          <span>More Events ({moreCount})</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
