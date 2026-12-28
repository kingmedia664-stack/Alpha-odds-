import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Play, Target } from 'lucide-react';
import { ClubShield } from './ClubShield';
import { AFFILIATE_LINKS } from '../config/affiliates';
import { formatKickoff } from '../lib/scoring';
import type { Fixture } from '../types';

import kickoffStageImg from '../assets/images/kickoff_broadcast_stage_1798306890125.jpg';

interface KickoffHeroSectionProps {
  fixtures: Fixture[];
  nowMs: number;
  liveCount: number;
  liveStreamCount: number;
  onJumpLive: (tab: 'scores' | 'standings' | 'teams' | 'videos') => void;
  onPredictFixture: (homeTeam: string, awayTeam: string) => void;
  onScrollToFixtures: () => void;
}

interface CountdownParts {
  days: string;
  hours: string;
  mins: string;
  secs: string;
  started: boolean;
  valid: boolean;
}

function getCountdownParts(iso: string, nowMs: number): CountdownParts {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) {
    return { days: '00', hours: '00', mins: '00', secs: '00', started: false, valid: false };
  }
  const diff = ts - nowMs;
  if (diff <= 0) {
    return { days: '00', hours: '00', mins: '00', secs: '00', started: true, valid: true };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    days: pad(days),
    hours: pad(hours),
    mins: pad(mins),
    secs: pad(secs),
    started: false,
    valid: true,
  };
}

export function KickoffHeroSection({
  fixtures,
  nowMs,
  liveCount,
  liveStreamCount,
  onJumpLive,
  onPredictFixture,
  onScrollToFixtures,
}: KickoffHeroSectionProps) {
  const featuredList = useMemo(() => {
    const scheduled = fixtures.filter((f) => f.status === 'scheduled');
    const source = scheduled.length > 0 ? scheduled : fixtures;
    return source.slice(0, 4);
  }, [fixtures]);

  const [activeIndex, setActiveIndex] = useState(0);
  const safeIndex = featuredList.length > 0 ? activeIndex % featuredList.length : 0;
  const current = featuredList[safeIndex] || null;
  const countdown = current ? getCountdownParts(current.kickoffAt, nowMs) : null;

  const todayLabel = useMemo(
    () =>
      new Date(nowMs).toLocaleDateString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }),
    [Math.floor(nowMs / 3600_000)],
  );

  const handlePrev = () => {
    if (featuredList.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + featuredList.length) % featuredList.length);
  };

  const handleNext = () => {
    if (featuredList.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % featuredList.length);
  };

  const hasLiveAction = liveStreamCount > 0 || liveCount > 0;

  return (
    <section aria-label="Featured matchday kickoff" className="pt-4 pb-6 space-y-3">
      {/* Compact Flashscore-style matchday strip */}
      <div className="relative rounded-md overflow-hidden border border-[#0D3240] bg-[#001E28]">
        <img
          src={kickoffStageImg}
          alt="Packed European football stadium at twilight before kickoff"
          fetchPriority="high"
          decoding="async"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-28"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#001A22]/96 via-[#001E28]/88 to-[#001A22]/92"
        />
        <div aria-hidden="true" className="absolute inset-0 ao-pitch-lines opacity-40" />

        <div className="relative z-10 px-4 sm:px-6 py-4 sm:py-5 grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-5 items-center">
          {/* Left: Tight scoreboard headline & CTAs */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-[family-name:var(--font-mono)] uppercase tracking-wider text-white/70 tabular-nums">
              <span>{todayLabel}</span>
              {hasLiveAction && (
                <>
                  <span aria-hidden="true" className="text-white/30">·</span>
                  <span className="font-bold text-[#FF3366]">
                    {liveStreamCount > 0
                      ? `${liveStreamCount} LIVE STREAM${liveStreamCount > 1 ? 'S' : ''}`
                      : `${liveCount} LIVE NOW`}
                  </span>
                </>
              )}
            </div>

            <h1 className="font-[family-name:var(--font-display)] text-[clamp(2rem,3.6vw,2.9rem)] font-bold uppercase leading-[0.95] tracking-tight text-white">
              Live football scores &amp; AI predictions
            </h1>
            <p className="text-xs sm:text-sm text-white/75 max-w-xl leading-relaxed">
              Fast league-grouped scoreboards updating every 45 seconds, official highlights, team schedules, and exact-score AI forecasting.
            </p>

            <div className="pt-1 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onJumpLive(liveStreamCount > 0 ? 'videos' : 'scores')}
                className="px-4 py-2 min-h-[38px] inline-flex items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-wide text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-white" />
                {liveStreamCount > 0
                  ? `Watch Live (${liveStreamCount})`
                  : liveCount > 0
                    ? `Live Scores (${liveCount})`
                    : 'Live Scores'}
              </button>
              <a
                href="#ai-lab"
                className="px-3.5 py-2 min-h-[38px] inline-flex items-center justify-center text-xs font-semibold uppercase tracking-wide text-white bg-white/10 hover:bg-white/18 border border-white/15 rounded-sm transition-colors whitespace-nowrap"
              >
                AI Predictor
              </a>
              <a
                href={AFFILIATE_LINKS.betway}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="px-4 py-2 min-h-[38px] inline-flex items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-wide text-white bg-[#009944] hover:bg-[#007D37] rounded-sm transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                <span>Join Betway Ghana</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
              <a
                href="#track-record"
                className="px-2 py-2 text-xs font-semibold text-[#FF668A] hover:text-white underline underline-offset-4 transition-colors whitespace-nowrap"
              >
                Free Daily Pick
              </a>
            </div>
            <p className="text-[11px] text-white/55">18+ | Bet responsibly</p>
          </div>

          {/* Right: Compact Featured Match ticker box */}
          {current && (
            <div className="bg-[#00131A]/90 border border-white/12 rounded-sm p-3.5 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#FF3366] truncate">
                    {countdown?.started ? 'Match Underway' : 'Next Featured Kickoff'}
                  </p>
                  <p className="text-[11px] text-white/65 truncate">
                    {current.competition} · {formatKickoff(current.kickoffAt)}
                  </p>
                </div>
                {featuredList.length > 1 && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={handlePrev}
                      aria-label="Previous featured fixture"
                      className="w-7 h-7 flex items-center justify-center rounded-sm bg-white/8 hover:bg-white/16 text-white/85 transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNext}
                      aria-label="Next featured fixture"
                      className="w-7 h-7 flex items-center justify-center rounded-sm bg-white/8 hover:bg-white/16 text-white/85 transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                <div className="flex items-center justify-end gap-2 min-w-0">
                  <span className="font-[family-name:var(--font-display)] text-lg font-bold text-white truncate text-right">
                    {current.homeTeam}
                  </span>
                  <ClubShield
                    name={current.homeTeam}
                    short={current.homeShort}
                    color={current.homeColor}
                    size="sm"
                    variant="hero"
                  />
                </div>

                <span className="font-[family-name:var(--font-mono)] text-xs font-bold text-white/60 tabular-nums px-1">
                  {countdown?.valid && !countdown.started
                    ? `${countdown.days !== '00' ? `${countdown.days}d ` : ''}${countdown.hours}:${countdown.mins}:${countdown.secs}`
                    : 'VS'}
                </span>

                <div className="flex items-center gap-2 min-w-0">
                  <ClubShield
                    name={current.awayTeam}
                    short={current.awayShort}
                    color={current.awayColor}
                    size="sm"
                    variant="hero"
                  />
                  <span className="font-[family-name:var(--font-display)] text-lg font-bold text-white truncate">
                    {current.awayTeam}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onPredictFixture(current.homeTeam, current.awayTeam)}
                  className="py-1.5 px-2.5 min-h-[34px] inline-flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-white bg-[#0F7A4A] hover:bg-[#0B613A] rounded-sm transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Target className="w-3 h-3" />
                  Predict Score
                </button>
                <button
                  type="button"
                  onClick={onScrollToFixtures}
                  className="py-1.5 px-2.5 min-h-[34px] inline-flex items-center justify-center text-[11px] font-semibold uppercase tracking-wide text-white bg-white/10 hover:bg-white/18 border border-white/12 rounded-sm transition-colors cursor-pointer whitespace-nowrap"
                >
                  Make Free Pick
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Dense 4-cell Flashscore quick strip */}
      <div
        aria-label="Quick navigation"
        className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--ao-line)] overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onJumpLive('scores')}
          className="px-4 py-2.5 hover:bg-[var(--ao-surface-elevated)] transition-colors text-left cursor-pointer"
        >
          <p className="font-[family-name:var(--font-display)] text-lg font-bold uppercase tracking-tight text-[#E11D48] dark:text-[#FF3366] leading-tight tabular-nums">
            {liveCount > 0 ? `${liveCount} Live Now` : 'Live Scores'}
          </p>
          <p className="text-[11px] text-[var(--ao-ink-subtle)] truncate">
            Auto-refresh every 45s
          </p>
        </button>

        <button
          type="button"
          onClick={() => onJumpLive('videos')}
          className="px-4 py-2.5 hover:bg-[var(--ao-surface-elevated)] transition-colors text-left cursor-pointer"
        >
          <p className="font-[family-name:var(--font-display)] text-lg font-bold uppercase tracking-tight text-[var(--ao-ink)] leading-tight tabular-nums">
            {liveStreamCount > 0 ? `${liveStreamCount} On Air` : 'Watch & Clips'}
          </p>
          <p className="text-[11px] text-[var(--ao-ink-subtle)] truncate">
            Streams &amp; official highlights
          </p>
        </button>

        <button
          type="button"
          onClick={() => onJumpLive('standings')}
          className="px-4 py-2.5 hover:bg-[var(--ao-surface-elevated)] transition-colors text-left cursor-pointer"
        >
          <p className="font-[family-name:var(--font-display)] text-lg font-bold uppercase tracking-tight text-[var(--ao-ink)] leading-tight">
            League Tables
          </p>
          <p className="text-[11px] text-[var(--ao-ink-subtle)] truncate">
            Standings &amp; European spots
          </p>
        </button>

        <a
          href="#ai-lab"
          className="px-4 py-2.5 hover:bg-[var(--ao-surface-elevated)] transition-colors block"
        >
          <p className="font-[family-name:var(--font-display)] text-lg font-bold uppercase tracking-tight text-[var(--ao-ink)] leading-tight">
            AI Predictor
          </p>
          <p className="text-[11px] text-[var(--ao-ink-subtle)] truncate">
            Form &amp; odds slip analysis
          </p>
        </a>
      </div>
    </section>
  );
}
