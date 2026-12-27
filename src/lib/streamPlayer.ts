import type { LiveMatch, LiveStream, LiveStreamProvider } from '../types';

export interface ParsedStream {
  kind: 'iframe' | 'hls' | 'video' | 'invalid';
  src: string;
  provider: LiveStreamProvider;
  externalUrl: string;
  error?: string;
}

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const VIMEO_ID_RE = /^\d{6,14}$/;
const TWITCH_CHANNEL_RE = /^[a-zA-Z0-9_]{3,25}$/;
const TWITCH_VIDEO_RE = /^\d{5,15}$/;
const HOSTNAME_RE = /^[a-zA-Z0-9.-]+$/;

export function isValidHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('https://')) return false;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' && Boolean(u.hostname);
  } catch {
    return false;
  }
}

export function getProviderLabel(provider: LiveStreamProvider): string {
  switch (provider) {
    case 'youtube':
      return 'YouTube Live';
    case 'twitch':
      return 'Twitch';
    case 'vimeo':
      return 'Vimeo';
    case 'hls':
      return 'HLS Live';
    case 'mp4':
      return 'Direct Video';
    default:
      return 'Official Embed';
  }
}

export function detectStreamProvider(rawUrl: string): LiveStreamProvider {
  const parsed = parseStreamUrl(rawUrl);
  return parsed.provider;
}

export function parseStreamUrl(
  rawUrl: string,
  hostname?: string,
): ParsedStream {
  const trimmed = rawUrl.trim();
  if (!isValidHttpsUrl(trimmed)) {
    return {
      kind: 'invalid',
      src: '',
      provider: 'embed',
      externalUrl: '',
      error: 'Enter a valid https:// stream URL.',
    };
  }

  const u = new URL(trimmed);
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = u.pathname;
  const lowerPath = path.toLowerCase();

  // YouTube (watch, live, shorts, youtu.be, embed, nocookie)
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'youtu.be'
  ) {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = path.split('/').filter(Boolean)[0] || '';
    } else if (path.startsWith('/embed/')) {
      videoId = path.split('/')[2] || '';
    } else if (path.startsWith('/live/')) {
      videoId = path.split('/')[2] || '';
    } else if (path.startsWith('/shorts/')) {
      videoId = path.split('/')[2] || '';
    } else if (path === '/watch') {
      videoId = u.searchParams.get('v') || '';
    }

    if (YOUTUBE_ID_RE.test(videoId)) {
      return {
        kind: 'iframe',
        src: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1`,
        provider: 'youtube',
        externalUrl: trimmed,
      };
    }

    // Channel live stream: youtube.com/@handle/live or /channel/UC.../live
    const channelMatch = path.match(/^\/channel\/([a-zA-Z0-9_-]{20,32})(\/live)?$/);
    if (channelMatch) {
      return {
        kind: 'iframe',
        src: `https://www.youtube-nocookie.com/embed/live_stream?channel=${channelMatch[1]}&autoplay=1&rel=0`,
        provider: 'youtube',
        externalUrl: trimmed,
      };
    }

    return {
      kind: 'invalid',
      src: '',
      provider: 'youtube',
      externalUrl: trimmed,
      error: 'Paste a direct YouTube watch, live, or share link (with video ID).',
    };
  }

  // Twitch (channel or video)
  if (host === 'twitch.tv' || host === 'm.twitch.tv' || host === 'player.twitch.tv') {
    const rawParent =
      hostname ||
      (typeof window !== 'undefined' && window.location.hostname
        ? window.location.hostname
        : 'localhost');
    const safeParent = HOSTNAME_RE.test(rawParent) ? rawParent : 'localhost';

    if (host === 'player.twitch.tv') {
      const ch = u.searchParams.get('channel');
      const vid = u.searchParams.get('video');
      if (ch && TWITCH_CHANNEL_RE.test(ch)) {
        return {
          kind: 'iframe',
          src: `https://player.twitch.tv/?channel=${encodeURIComponent(ch)}&parent=${encodeURIComponent(safeParent)}&autoplay=true`,
          provider: 'twitch',
          externalUrl: trimmed,
        };
      }
      if (vid && /^v?\d{5,15}$/.test(vid)) {
        return {
          kind: 'iframe',
          src: `https://player.twitch.tv/?video=${encodeURIComponent(vid.startsWith('v') ? vid : `v${vid}`)}&parent=${encodeURIComponent(safeParent)}&autoplay=true`,
          provider: 'twitch',
          externalUrl: trimmed,
        };
      }
    }

    const segments = path.split('/').filter(Boolean);
    if (segments[0] === 'videos' && segments[1] && TWITCH_VIDEO_RE.test(segments[1])) {
      return {
        kind: 'iframe',
        src: `https://player.twitch.tv/?video=v${segments[1]}&parent=${encodeURIComponent(safeParent)}&autoplay=true`,
        provider: 'twitch',
        externalUrl: trimmed,
      };
    }
    if (segments[0] && TWITCH_CHANNEL_RE.test(segments[0])) {
      return {
        kind: 'iframe',
        src: `https://player.twitch.tv/?channel=${encodeURIComponent(segments[0])}&parent=${encodeURIComponent(safeParent)}&autoplay=true`,
        provider: 'twitch',
        externalUrl: trimmed,
      };
    }
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const segments = path.split('/').filter(Boolean);
    const id =
      host === 'player.vimeo.com' && segments[0] === 'video'
        ? segments[1]
        : segments[segments.length - 1];
    if (id && VIMEO_ID_RE.test(id)) {
      return {
        kind: 'iframe',
        src: `https://player.vimeo.com/video/${id}?autoplay=1`,
        provider: 'vimeo',
        externalUrl: trimmed,
      };
    }
  }

  // HLS live stream (.m3u8)
  if (lowerPath.endsWith('.m3u8') || u.search.toLowerCase().includes('.m3u8')) {
    return {
      kind: 'hls',
      src: trimmed,
      provider: 'hls',
      externalUrl: trimmed,
    };
  }

  // Direct HTML5 video (.mp4 / .webm / .ogv)
  if (
    lowerPath.endsWith('.mp4') ||
    lowerPath.endsWith('.webm') ||
    lowerPath.endsWith('.ogv')
  ) {
    return {
      kind: 'video',
      src: trimmed,
      provider: 'mp4',
      externalUrl: trimmed,
    };
  }

  // Generic safe HTTPS official embed
  return {
    kind: 'iframe',
    src: trimmed,
    provider: 'embed',
    externalUrl: trimmed,
  };
}

function normalizeTeamName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|as|afc|fk|cd|ud|sd|ca|club)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function namesRoughlyMatch(a: string, b: string): boolean {
  const na = normalizeTeamName(a);
  const nb = normalizeTeamName(b);
  if (na.length < 3 || nb.length < 3) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

export function findMatchingStream(
  match: LiveMatch,
  streams: LiveStream[],
): LiveStream | undefined {
  const active = streams.filter((s) => s.status === 'live' || s.status === 'upcoming');
  // Prefer genuinely live streams first
  const ordered = [
    ...active.filter((s) => s.status === 'live'),
    ...active.filter((s) => s.status === 'upcoming'),
  ];

  for (const s of ordered) {
    if (s.homeTeam && s.awayTeam) {
      const straight =
        namesRoughlyMatch(match.homeTeam, s.homeTeam) &&
        namesRoughlyMatch(match.awayTeam, s.awayTeam);
      const flipped =
        namesRoughlyMatch(match.homeTeam, s.awayTeam) &&
        namesRoughlyMatch(match.awayTeam, s.homeTeam);
      if (straight || flipped) return s;
    } else if (
      namesRoughlyMatch(s.title, match.homeTeam) &&
      namesRoughlyMatch(s.title, match.awayTeam)
    ) {
      return s;
    }
  }
  return undefined;
}
