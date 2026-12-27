import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { ExternalLink, Radio, RefreshCw, Tv, X } from 'lucide-react';
import { ClubShield } from './ClubShield';
import { getProviderLabel, isValidHttpsUrl, parseStreamUrl } from '../lib/streamPlayer';
import type { LiveMatch, LiveStream } from '../types';

interface LiveStreamModalProps {
  stream: LiveStream;
  matchedMatch?: LiveMatch;
  onClose: () => void;
  onOpenStats?: (leagueCode: string, eventId: string) => void;
  onPredictScore?: (homeTeam: string, awayTeam: string) => void;
}

export function LiveStreamModal({
  stream,
  matchedMatch,
  onClose,
  onOpenStats,
  onPredictScore,
}: LiveStreamModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playbackError, setPlaybackError] = useState('');
  const [retryKey, setRetryKey] = useState(0);

  const parsed = useMemo(() => parseStreamUrl(stream.streamUrl), [stream.streamUrl]);

  // Escape closes modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Attach HLS.js for .m3u8 live streams (native HLS fallback for Safari/iOS)
  useEffect(() => {
    setPlaybackError('');
    if (parsed.kind !== 'hls') return;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = parsed.src;
      void videoEl.play().catch(() => {
        // Autoplay may be blocked by browser policy; user can click play
      });
      return;
    }

    if (!Hls.isSupported()) {
      setPlaybackError('Your browser does not support HLS live playback. Use Open Source below.');
      return;
    }

    const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
    hls.loadSource(parsed.src);
    hls.attachMedia(videoEl);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      void videoEl.play().catch(() => {
        // Autoplay may be blocked by browser policy
      });
    });
    hls.on(Hls.Events.ERROR, (_evt, data) => {
      if (data.fatal) {
        setPlaybackError(
          'This live stream could not be loaded right now. Try retrying or opening the source link.',
        );
      }
    });

    return () => {
      hls.destroy();
    };
  }, [parsed.kind, parsed.src, retryKey]);

  const homeLabel = matchedMatch?.homeTeam || stream.homeTeam || '';
  const awayLabel = matchedMatch?.awayTeam || stream.awayTeam || '';
  const matchEventId = matchedMatch
    ? matchedMatch.id.split('_').pop() || ''
    : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={stream.title}
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden shadow-2xl max-h-[95vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2.5">
            {stream.status === 'live' ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400 shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#0F7A4A] dark:bg-emerald-400 animate-pulse" />
                Live
              </span>
            ) : (
              <Radio className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            )}
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {stream.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {stream.competition} · {getProviderLabel(parsed.provider)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isValidHttpsUrl(stream.streamUrl) && (
              <a
                href={stream.streamUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                Open Source
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close live stream player"
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Video surface */}
        <div className="relative aspect-video bg-black w-full">
          {parsed.kind === 'invalid' || playbackError ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-white gap-3">
              <Tv className="w-8 h-8 text-slate-400" />
              <p className="text-sm font-medium max-w-md">
                {playbackError || parsed.error || 'Unable to play this stream inline.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {parsed.kind === 'hls' && (
                  <button
                    type="button"
                    onClick={() => setRetryKey((k) => k + 1)}
                    className="px-4 py-2 min-h-[38px] inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Stream
                  </button>
                )}
                {isValidHttpsUrl(stream.streamUrl) && (
                  <a
                    href={stream.streamUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 min-h-[38px] inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 bg-white rounded-md hover:bg-slate-100"
                  >
                    Watch on Source Site
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>
          ) : parsed.kind === 'hls' || parsed.kind === 'video' ? (
            <video
              key={`${parsed.src}-${retryKey}`}
              ref={videoRef}
              src={parsed.kind === 'video' ? parsed.src : undefined}
              controls
              playsInline
              autoPlay
              onError={() =>
                setPlaybackError(
                  'This video stream failed to load. Check the link or open it directly.',
                )
              }
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <iframe
              key={`${parsed.src}-${retryKey}`}
              src={parsed.src}
              title={stream.title}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
              className="w-full h-full border-0"
            />
          )}
        </div>

        {/* Live Match Room Strip */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          {matchedMatch ? (
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                {matchedMatch.homeLogo ? (
                  <img
                    src={matchedMatch.homeLogo}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 object-contain shrink-0"
                  />
                ) : (
                  <ClubShield name={matchedMatch.homeTeam} size="xs" />
                )}
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {matchedMatch.homeTeam}
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                {matchedMatch.state === 'pre'
                  ? 'vs'
                  : `${matchedMatch.homeScore || '0'} – ${matchedMatch.awayScore || '0'}`}
              </span>
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {matchedMatch.awayTeam}
                </span>
                {matchedMatch.awayLogo ? (
                  <img
                    src={matchedMatch.awayLogo}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 object-contain shrink-0"
                  />
                ) : (
                  <ClubShield name={matchedMatch.awayTeam} size="xs" />
                )}
              </div>
              <span className="hidden md:inline text-xs font-[family-name:var(--font-mono)] text-[#0F7A4A] dark:text-emerald-400 font-semibold tabular-nums whitespace-nowrap">
                {matchedMatch.statusDetail}
              </span>
            </div>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {stream.status === 'live'
                ? 'Authorized live stream playing inside Alpha Odds.'
                : stream.status === 'upcoming'
                  ? 'Scheduled broadcast — stream will go live at kickoff.'
                  : 'Broadcast replay or ended stream.'}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {matchedMatch && onOpenStats && /^\d+$/.test(matchEventId) && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenStats(matchedMatch.leagueCode, matchEventId);
                }}
                className="px-3 py-1.5 min-h-[34px] text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                Stats &amp; Lineups
              </button>
            )}
            {homeLabel && awayLabel && onPredictScore && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPredictScore(homeLabel, awayLabel);
                }}
                className="px-3 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-sm hover:bg-[#0B613A] cursor-pointer whitespace-nowrap"
              >
                AI Score Prediction
              </button>
            )}
            {isValidHttpsUrl(stream.streamUrl) && (
              <a
                href={stream.streamUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sm:hidden inline-flex items-center gap-1 px-3 py-1.5 min-h-[34px] text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-sm"
              >
                Source
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
