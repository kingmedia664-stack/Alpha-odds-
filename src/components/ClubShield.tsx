import { useEffect, useState } from 'react';
import {
  getCachedClubLogo,
  loadRemoteClubLogos,
  subscribeClubLogos,
} from '../lib/clubLogos';

interface ClubShieldProps {
  name?: string;
  short?: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  variant?: 'default' | 'hero';
  hideFallback?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<ClubShieldProps['size']>, string> = {
  xs: 'w-4 h-4',
  sm: 'w-6 h-6',
  md: 'w-10 h-10',
  lg: 'w-12 h-12',
};

export function ClubShield({
  name,
  short = '',
  color = '#334155',
  size = 'md',
  variant = 'default',
  hideFallback = false,
}: ClubShieldProps) {
  const [logoUrl, setLogoUrl] = useState<string | null>(() => getCachedClubLogo(name));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    const cached = getCachedClubLogo(name);
    setLogoUrl(cached);
    if (!cached && name) {
      void loadRemoteClubLogos();
      return subscribeClubLogos(() => {
        const next = getCachedClubLogo(name);
        if (next) setLogoUrl(next);
      });
    }
    return undefined;
  }, [name]);

  const dims = SIZE_CLASSES[size];

  if (logoUrl && !failed) {
    if (variant === 'hero') {
      return (
        <span
          className="inline-flex items-center justify-center rounded-md bg-white/95 p-1 shadow-xs shrink-0"
          title={name}
        >
          <img
            src={logoUrl}
            alt={name ? `${name} crest` : 'Club crest'}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setFailed(true)}
            className={`${dims} object-contain`}
          />
        </span>
      );
    }

    return (
      <img
        src={logoUrl}
        alt={name ? `${name} crest` : 'Club crest'}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${dims} object-contain shrink-0`}
      />
    );
  }

  if (hideFallback) return null;

  const fallbackLabel = (short || name || 'FC').replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase();
  const fontSize = size === 'xs' ? '12' : size === 'sm' ? '10' : '11';

  return (
    <svg
      viewBox="0 0 40 44"
      className={`${dims} shrink-0`}
      aria-hidden="true"
    >
      <path
        d="M20 2 L37 7 V22 C37 32.5 29.5 39.5 20 42 C10.5 39.5 3 32.5 3 22 V7 Z"
        fill={color}
      />
      <path
        d="M20 5 L34 9.2 V21.8 C34 30.6 27.9 36.7 20 38.9 C12.1 36.7 6 30.6 6 21.8 V9.2 Z"
        fill="none"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.25"
      />
      <text
        x="20"
        y="25.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize={fontSize}
        fontWeight="700"
        fontFamily="Barlow Condensed, sans-serif"
        letterSpacing="0.5"
      >
        {fallbackLabel}
      </text>
    </svg>
  );
}
