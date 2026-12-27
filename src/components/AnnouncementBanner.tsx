import { useEffect, useState } from 'react';
import { ArrowRight, Megaphone, X } from 'lucide-react';
import type { AnnouncementSettings } from '../types';

interface AnnouncementBannerProps {
  announcement: AnnouncementSettings | null;
}

function getAnnouncementKey(ann: AnnouncementSettings): string {
  const ts =
    ann.updatedAt && typeof ann.updatedAt === 'object' && 'seconds' in ann.updatedAt
      ? String((ann.updatedAt as { seconds: number }).seconds)
      : '';
  return `alpha_odds_dismissed_banner_${ann.title}_${ann.message.slice(0, 24)}_${ts}`;
}

function isSafeHref(raw?: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  return trimmed.startsWith('#') || /^https:\/\/[^\s]+$/i.test(trimmed);
}

export function AnnouncementBanner({ announcement }: AnnouncementBannerProps) {
  const [dismissed, setDismissed] = useState(false);

  const storageKey = announcement ? getAnnouncementKey(announcement) : '';

  useEffect(() => {
    if (!storageKey) return;
    try {
      setDismissed(window.sessionStorage.getItem(storageKey) === '1');
    } catch {
      setDismissed(false);
    }
  }, [storageKey]);

  if (!announcement || !announcement.enabled || !announcement.message.trim() || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage errors
    }
  };

  const toneClasses =
    announcement.tone === 'amber'
      ? 'bg-amber-50 dark:bg-amber-950/70 border-amber-200 dark:border-amber-800/80 text-amber-950 dark:text-amber-100'
      : announcement.tone === 'slate'
        ? 'bg-[#062936] dark:bg-[#062936] border-white/10 text-white'
        : 'bg-[#0F7A4A] dark:bg-emerald-950 border-[#0B613A] dark:border-emerald-800 text-white';

  const iconAccent =
    announcement.tone === 'amber'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-[#FF668A] dark:text-[#FF668A]';

  const linkClasses =
    announcement.tone === 'amber'
      ? 'text-amber-900 dark:text-amber-200 underline underline-offset-2 hover:opacity-80'
      : 'text-white underline underline-offset-2 hover:text-white/85';

  const safeHref = isSafeHref(announcement.ctaHref) ? announcement.ctaHref!.trim() : '';
  const isExternal = safeHref.startsWith('https://');

  return (
    <div
      role="status"
      className={`border-b transition-colors ${toneClasses}`}
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0 text-xs sm:text-sm">
          <Megaphone className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${iconAccent}`} aria-hidden="true" />
          <p className="min-w-0 leading-snug">
            {announcement.title.trim() && (
              <strong className="font-semibold mr-1.5">{announcement.title.trim()}</strong>
            )}
            <span className="opacity-95">{announcement.message.trim()}</span>
            {safeHref && announcement.ctaLabel?.trim() && (
              <a
                href={safeHref}
                {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className={`inline-flex items-center gap-1 ml-2 font-semibold whitespace-nowrap ${linkClasses}`}
              >
                {announcement.ctaLabel.trim()}
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss announcement"
          className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
