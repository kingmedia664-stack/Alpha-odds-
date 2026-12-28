import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Radio } from 'lucide-react';
import { MatchCard } from './MatchCard';
import type { FeaturedLeagueMeta, HomeMatchItem } from '../types';

interface HomeMatchSectionsProps {
  matches: HomeMatchItem[];
  leagueMeta: FeaturedLeagueMeta[];
  loading: boolean;
  onOpenAiLab: (homeTeam: string, awayTeam: string) => void;
  onSeeAllCategory: (opts: {
    leagueCode: string;
    liveOnly?: boolean;
    firstKickoffAt?: string;
  }) => void;
}

type CategorySlug =
  | 'live'
  | 'featured'
  | 'premier-league'
  | 'la-liga'
  | 'serie-a'
  | 'bundesliga'
  | 'champions-league'
  | 'ghana-premier-league';

interface CategoryTab {
  slug: CategorySlug;
  label: string;
  leagueCode: string;
  isLive?: boolean;
}

const CATEGORY_TABS: CategoryTab[] = [
  { slug: 'live', label: 'Live', leagueCode: 'all', isLive: true },
  { slug: 'featured', label: 'Featured', leagueCode: 'all' },
  { slug: 'premier-league', label: 'Premier League', leagueCode: 'eng.1' },
  { slug: 'la-liga', label: 'La Liga', leagueCode: 'esp.1' },
  { slug: 'serie-a', label: 'Serie A', leagueCode: 'ita.1' },
  { slug: 'bundesliga', label: 'Bundesliga', leagueCode: 'ger.1' },
  { slug: 'champions-league', label: 'Champions League', leagueCode: 'uefa.champions' },
  { slug: 'ghana-premier-league', label: 'Ghana Premier League', leagueCode: 'gha.1' },
];

const VALID_SLUGS = new Set<CategorySlug>(CATEGORY_TABS.map((t) => t.slug));
const TOP_FEATURED_CODES = new Set([
  'eng.1',
  'esp.1',
  'ita.1',
  'ger.1',
  'uefa.champions',
]);

function readCategoryFromUrl(): CategorySlug {
  if (typeof window === 'undefined') return 'featured';
  try {
    const raw = (new URLSearchParams(window.location.search).get('category') || '')
      .trim()
      .toLowerCase() as CategorySlug;
    return VALID_SLUGS.has(raw) ? raw : 'featured';
  } catch {
    return 'featured';
  }
}

function writeCategoryToUrl(slug: CategorySlug): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('category', slug);
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Ignore history API errors in restricted contexts
  }
}

function parseMatchMinute(detail?: string): number {
  if (!detail) return 0;
  const upper = detail.toUpperCase();
  if (upper === 'HT') return 45;
  if (upper.includes('FT')) return 120;
  const plusMatch = detail.match(/(\d+)\s*\+\s*(\d+)/);
  if (plusMatch) {
    return Number(plusMatch[1]) + Number(plusMatch[2]) * 0.1;
  }
  const numMatch = detail.match(/(\d+)/);
  if (numMatch) return Number(numMatch[1]);
  return 0;
}

function getLeagueInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'LG';
}

function LeagueIcon({ logo, name }: { logo?: string; name: string }) {
  const [failed, setFailed] = useState(false);

  if (logo && !failed) {
    return (
      <span className="w-6 h-6 rounded-full bg-white/95 p-0.5 inline-flex items-center justify-center shrink-0 overflow-hidden">
        <img
          src={logo}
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
    <span className="w-6 h-6 rounded-full bg-[#262930] border border-white/15 inline-flex items-center justify-center text-[9px] font-bold text-[#F5B82E] shrink-0">
      {getLeagueInitials(name)}
    </span>
  );
}

function GoldFootballIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="w-5 h-5 shrink-0"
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

export function HomeMatchSections({
  matches,
  leagueMeta,
  loading,
  onOpenAiLab,
  onSeeAllCategory,
}: HomeMatchSectionsProps) {
  const [activeSlug, setActiveSlug] = useState<CategorySlug>(() => readCategoryFromUrl());
  const [selectedOdds, setSelectedOdds] = useState<Record<string, '1' | 'X' | '2'>>({});
  const tabRefs = useRef<Partial<Record<CategorySlug, HTMLButtonElement | null>>>({});
  const tabListRef = useRef<HTMLDivElement | null>(null);

  const centerTabHorizontally = useCallback((slug: CategorySlug, smooth: boolean) => {
    const container = tabListRef.current;
    const btn = tabRefs.current[slug];
    if (!container || !btn) return;
    const targetLeft = btn.offsetLeft - (container.clientWidth - btn.clientWidth) / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: smooth ? 'smooth' : 'auto',
    });
  }, []);

  const selectCategory = useCallback(
    (slug: CategorySlug) => {
      setActiveSlug(slug);
      writeCategoryToUrl(slug);
      centerTabHorizontally(slug, true);
    },
    [centerTabHorizontally],
  );

  useEffect(() => {
    const onPopState = () => {
      const slug = readCategoryFromUrl();
      setActiveSlug(slug);
      centerTabHorizontally(slug, true);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [centerTabHorizontally]);

  useEffect(() => {
    centerTabHorizontally(activeSlug, false);
    // Run only once on mount to keep initial URL category centered without hijacking scroll later
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectOdd = (matchId: string, pick: '1' | 'X' | '2') => {
    setSelectedOdds((prev) => {
      if (prev[matchId] === pick) {
        const next = { ...prev };
        delete next[matchId];
        return next;
      }
      return { ...prev, [matchId]: pick };
    });
  };

  const { liveMatches, featuredMatches, byLeague, moreCountByLeague, logoByCode } = useMemo(() => {
    const metaByCode = new Map(leagueMeta.map((m) => [m.code, m]));
    const logoMap = new Map<string, string>();
    const countMap = new Map<string, number>();

    const live: HomeMatchItem[] = [];
    const upcomingTop: HomeMatchItem[] = [];
    const leagueBuckets = new Map<string, HomeMatchItem[]>();

    for (const tab of CATEGORY_TABS) {
      if (tab.leagueCode === 'all') continue;
      leagueBuckets.set(tab.leagueCode, []);
      const meta = metaByCode.get(tab.leagueCode);
      if (meta?.logo) logoMap.set(tab.leagueCode, meta.logo);
      if (meta?.totalUpcoming) countMap.set(tab.leagueCode, meta.totalUpcoming);
    }

    for (const m of matches) {
      if (m.status === 'finished') continue;
      if (m.leagueLogo && !logoMap.has(m.leagueCode)) {
        logoMap.set(m.leagueCode, m.leagueLogo);
      }
      if (m.status === 'live') {
        live.push(m);
      } else if (TOP_FEATURED_CODES.has(m.leagueCode)) {
        upcomingTop.push(m);
      }
      const bucket = leagueBuckets.get(m.leagueCode);
      if (bucket) {
        bucket.push(m);
      }
    }

    live.sort((a, b) => parseMatchMinute(b.statusDetail) - parseMatchMinute(a.statusDetail));

    for (const [code, list] of leagueBuckets.entries()) {
      list.sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt));
      countMap.set(code, Math.max(countMap.get(code) || 0, list.length));
    }

    upcomingTop.sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt));
    const perLeagueCount = new Map<string, number>();
    const featured: HomeMatchItem[] = [];
    for (const m of upcomingTop) {
      const used = perLeagueCount.get(m.leagueCode) || 0;
      if (used >= 3) continue;
      featured.push(m);
      perLeagueCount.set(m.leagueCode, used + 1);
      if (featured.length >= 10) break;
    }
    featured.sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt));

    return {
      liveMatches: live,
      featuredMatches: featured,
      byLeague: leagueBuckets,
      moreCountByLeague: countMap,
      logoByCode: logoMap,
    };
  }, [matches, leagueMeta]);

  const activeTab = CATEGORY_TABS.find((t) => t.slug === activeSlug) || CATEGORY_TABS[1];

  const activeMatches = useMemo(() => {
    if (activeTab.slug === 'live') return liveMatches;
    if (activeTab.slug === 'featured') return featuredMatches;
    return byLeague.get(activeTab.leagueCode) || [];
  }, [activeTab, liveMatches, featuredMatches, byLeague]);

  return (
    <section aria-label="Match categories" className="pb-10">
      {/* Sticky WhatsApp-style category tab bar right below the 56px header */}
      <div className="sticky top-14 z-30 bg-[#121417]/98 backdrop-blur-sm border border-white/[0.08] rounded-t-xl overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-[radial-gradient(ellipse_55%_100%_at_18%_0%,rgba(245,184,46,0.18),transparent_72%)]"
        />
        <div
          ref={tabListRef}
          role="tablist"
          aria-label="Match category tabs"
          className="relative flex items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {CATEGORY_TABS.map((tab) => {
            const isActive = tab.slug === activeTab.slug;
            const hasLive = tab.slug === 'live' && liveMatches.length > 0;
            return (
              <button
                key={tab.slug}
                ref={(el) => {
                  tabRefs.current[tab.slug] = el;
                }}
                type="button"
                role="tab"
                id={`cat-tab-${tab.slug}`}
                aria-selected={isActive}
                aria-controls={`cat-panel-${tab.slug}`}
                onClick={() => selectCategory(tab.slug)}
                className={`relative min-h-[48px] px-4 inline-flex items-center gap-2 text-[13px] font-bold uppercase tracking-wide whitespace-nowrap shrink-0 border-b-[3px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F5B82E] ${
                  isActive
                    ? 'border-[#F5B82E] text-[#F5B82E] bg-[#F5B82E]/[0.06]'
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]'
                }`}
              >
                <span>{tab.label}</span>
                {hasLive && (
                  <span className="inline-flex items-center gap-1 font-[family-name:var(--font-mono)] text-[11px] font-bold text-[#FF4D79] tabular-nums">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full bg-[#E11D48]"
                    />
                    {liveMatches.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Single active category content panel (vertical list only) */}
      <div
        role="tabpanel"
        id={`cat-panel-${activeTab.slug}`}
        aria-labelledby={`cat-tab-${activeTab.slug}`}
        className="relative rounded-b-xl bg-[#121417] border border-t-0 border-white/[0.08] px-4 sm:px-5 pt-4 pb-5 space-y-4"
      >
        {/* Active category header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/[0.07]">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeTab.isLive ? (
              <span className="w-6 h-6 rounded-full bg-[#E11D48]/20 border border-[#E11D48]/40 inline-flex items-center justify-center shrink-0">
                <Radio className="w-3.5 h-3.5 text-[#FF3366]" />
              </span>
            ) : activeTab.slug === 'featured' ? (
              <GoldFootballIcon />
            ) : (
              <LeagueIcon logo={logoByCode.get(activeTab.leagueCode)} name={activeTab.label} />
            )}
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold uppercase tracking-wide text-white leading-none truncate">
              {activeTab.label}
            </h2>
            {!loading && (
              <span className="font-[family-name:var(--font-mono)] text-xs font-medium text-slate-400 tabular-nums shrink-0">
                ({activeMatches.length})
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              onSeeAllCategory({
                leagueCode: activeTab.leagueCode,
                ...(activeTab.isLive ? { liveOnly: true } : {}),
                firstKickoffAt: activeMatches[0]?.kickoffAt,
              })
            }
            className="inline-flex items-center gap-0.5 text-xs font-bold uppercase tracking-wide text-[#F5B82E] hover:text-white whitespace-nowrap shrink-0 px-2 py-1.5 min-h-[36px] rounded-md transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F5B82E]"
          >
            <span>See All</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Vertical list of match cards for the selected category ONLY */}
        {loading ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="w-full h-[176px] rounded-xl bg-[#1A1D22] border border-white/[0.06] p-4 space-y-4 animate-pulse"
              >
                <div className="h-4 w-32 rounded bg-white/10" />
                <div className="flex justify-between items-center gap-3">
                  <div className="space-y-2.5 flex-1">
                    <div className="h-5 w-40 rounded bg-white/10" />
                    <div className="h-5 w-36 rounded bg-white/10" />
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
        ) : activeMatches.length === 0 ? (
          <div className="rounded-xl bg-[#1A1D22] border border-white/[0.07] px-5 py-12 text-center space-y-3.5">
            <p className="text-sm font-semibold text-slate-200">
              No matches in this category right now
            </p>
            {activeTab.slug !== 'featured' ? (
              <button
                type="button"
                onClick={() => selectCategory('featured')}
                className="px-5 py-2.5 min-h-[42px] rounded-lg bg-[#F5B82E] hover:bg-[#E0A720] text-[#111315] text-xs font-bold uppercase tracking-wide transition-colors cursor-pointer"
              >
                Go to Featured
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSeeAllCategory({ leagueCode: 'all' })}
                className="px-5 py-2.5 min-h-[42px] rounded-lg bg-[#F5B82E] hover:bg-[#E0A720] text-[#111315] text-xs font-bold uppercase tracking-wide transition-colors cursor-pointer"
              >
                Open Live Scores
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {activeMatches.map((match) => (
              <MatchCard
                key={match.id}
                match={match}
                layout="list"
                sectionLabel={
                  activeTab.slug === 'featured' ? 'Featured Matches' : activeTab.label
                }
                selectedOdd={selectedOdds[match.id]}
                onSelectOdd={handleSelectOdd}
                onOpenAiLab={onOpenAiLab}
                moreCount={
                  activeTab.slug === 'featured'
                    ? moreCountByLeague.get(match.leagueCode)
                    : undefined
                }
                onMoreEvents={
                  activeTab.slug === 'featured'
                    ? () =>
                        onSeeAllCategory({
                          leagueCode: match.leagueCode,
                          firstKickoffAt: match.kickoffAt,
                        })
                    : undefined
                }
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
