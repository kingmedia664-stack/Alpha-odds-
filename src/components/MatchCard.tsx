import { useState } from 'react';
import { ChevronRight, Flame, Sparkles } from 'lucide-react';
import type { HomeMatchItem } from '../types';

export interface MatchCardProps {
  match: HomeMatchItem;
  sectionLabel?: string;
  selectedOdd?: '1' | 'X' | '2';
  onSelectOdd: (matchId: string, pick: '1' | 'X' | '2') => void;
  onOpenAiLab: (homeTeam: string, awayTeam: string) => void;
  moreCount?: number;
  onMoreEvents?: () => void;
  layout?: 'list' | 'carousel';
}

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
  if (cleanShort.length >= 2 && cleanShort.length <= 3) return cleanShort.slice(0, 2);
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
      {getInitials(name, shortCode)}
    </span>
  );
}

function WatermarkCrest({ src }: { src?: string }) {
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

export function MatchCard({
  match,
  sectionLabel,
  selectedOdd,
  onSelectOdd,
  onOpenAiLab,
  moreCount,
  onMoreEvents,
  layout = 'list',
}: MatchCardProps) {
  const isLive = match.status === 'live';
  const liveLabel = (match.statusDetail || 'LIVE').trim();
  const topLabel = sectionLabel || match.leagueName;

  return (
    <article
      className={`relative rounded-xl bg-[#1A1D22] border transition-colors p-4 flex flex-col justify-between overflow-hidden ${
        layout === 'carousel'
          ? 'w-[84%] sm:w-[332px] lg:w-[356px] shrink-0 snap-start'
          : 'w-full'
      } ${
        isLive
          ? 'border-[#E11D48]/35 hover:border-[#FF3366]/60'
          : 'border-white/[0.07] hover:border-[#F5B82E]/40'
      }`}
    >
      <WatermarkCrest src={match.leagueLogo} />

      {/* Main clickable area opens the match in AI Lab with teams pre-filled */}
      <button
        type="button"
        onClick={() => onOpenAiLab(match.homeTeam, match.awayTeam)}
        aria-label={`Analyze ${match.homeTeam} vs ${match.awayTeam} in AI Lab`}
        className="relative z-10 w-full text-left space-y-3.5 cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-[#F5B82E]"
      >
        {/* Top row */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          {isLive ? (
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded bg-[#E11D48] text-white text-[10px] font-bold uppercase tracking-wider shrink-0">
                LIVE
              </span>
              <span className="font-[family-name:var(--font-mono)] text-xs font-bold text-[#FF4D79] tabular-nums shrink-0">
                {liveLabel}
              </span>
              <span className="text-xs text-slate-400 truncate">
                {match.leagueName}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13px] font-bold text-white tracking-tight truncate">
                {topLabel}
              </span>
              <span
                aria-hidden="true"
                className="w-6 h-5 rounded bg-[#2A2E35] inline-flex items-center justify-center shrink-0"
              >
                <Flame className="w-3.5 h-3.5 text-[#F5B82E] fill-[#F5B82E]" />
              </span>
            </div>
          )}
        </div>

        {/* Middle row: Teams on left, live score OR kickoff time + date on right */}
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

          {isLive ? (
            <div className="flex flex-col items-end justify-center gap-1.5 shrink-0 font-[family-name:var(--font-mono)] tabular-nums">
              <span className="text-xl font-bold text-white leading-none">
                {match.homeScore ?? 0}
              </span>
              <span className="text-xl font-bold text-white leading-none">
                {match.awayScore ?? 0}
              </span>
            </div>
          ) : (
            <div className="text-right shrink-0">
              <p className="font-[family-name:var(--font-mono)] text-2xl sm:text-[26px] font-bold text-white tabular-nums leading-none tracking-tight">
                {formatCardTime(match.kickoffAt)}
              </p>
              <p className="font-[family-name:var(--font-mono)] text-xs font-medium text-slate-300/85 tabular-nums mt-1.5">
                {formatCardDate(match.kickoffAt)}
              </p>
            </div>
          )}
        </div>
      </button>

      {/* Bottom: selection-only 1X2 odds OR AI Predict button when real odds are absent */}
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
              const active = selectedOdd === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectOdd(match.id, opt.key)}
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
            onClick={() => onOpenAiLab(match.homeTeam, match.awayTeam)}
            className="w-full min-h-[44px] px-4 rounded-lg bg-[#F5B82E] hover:bg-[#E0A720] text-[#111315] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            AI Predict
          </button>
        )}

        {onMoreEvents && typeof moreCount === 'number' && (
          <div className="pt-3 flex justify-center">
            <button
              type="button"
              onClick={onMoreEvents}
              className="inline-flex items-center justify-center gap-0.5 text-xs font-medium text-slate-300 hover:text-[#F5B82E] transition-colors cursor-pointer py-1 px-2 rounded focus-visible:outline-2 focus-visible:outline-[#F5B82E]"
            >
              <span>More Events ({moreCount})</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
