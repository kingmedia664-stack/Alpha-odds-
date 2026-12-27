import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Subtitles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  GUIDE_SCENES,
  TOTAL_GUIDE_DURATION_MS,
  renderGuideFrame,
} from '../lib/guideVideoScenes';

const CANVAS_W = 1280;
const CANVAS_H = 720;

function formatClock(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function AlphaOddsGuideVideo() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const elapsedRef = useRef<number>(0);
  const playingRef = useRef<boolean>(false);
  const spokenSceneRef = useRef<number>(-1);

  const [playing, setPlaying] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState('');

  const sceneOffsets = useMemo(() => {
    let acc = 0;
    return GUIDE_SCENES.map((scene) => {
      const start = acc;
      acc += scene.durationMs;
      return { start, end: acc };
    });
  }, []);

  const currentSceneIndex = useMemo(() => {
    for (let i = 0; i < sceneOffsets.length; i++) {
      if (elapsedMs < sceneOffsets[i].end) return i;
    }
    return GUIDE_SCENES.length - 1;
  }, [elapsedMs, sceneOffsets]);

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    spokenSceneRef.current = -1;
  }, []);

  const speakScene = useCallback(
    (index: number) => {
      if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      if (spokenSceneRef.current === index) return;
      spokenSceneRef.current = index;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(GUIDE_SCENES[index].narration);
      utter.rate = 1.02;
      utter.pitch = 1;
      window.speechSynthesis.speak(utter);
    },
    [voiceEnabled],
  );

  const drawAt = useCallback(
    (ms: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderGuideFrame(ctx, CANVAS_W, CANVAS_H, ms, captionsEnabled);
    },
    [captionsEnabled],
  );

  // Initial poster frame & redraw whenever captions toggle changes
  useEffect(() => {
    drawAt(elapsedRef.current);
  }, [drawAt]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      stopSpeech();
    };
  }, [stopSpeech]);

  const getSceneIndexForMs = useCallback(
    (ms: number) => {
      for (let i = 0; i < sceneOffsets.length; i++) {
        if (ms < sceneOffsets[i].end) return i;
      }
      return GUIDE_SCENES.length - 1;
    },
    [sceneOffsets],
  );

  const tick = useCallback(
    (now: number) => {
      if (!playingRef.current) return;
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const delta = now - lastFrameRef.current;
      lastFrameRef.current = now;
      const next = Math.min(TOTAL_GUIDE_DURATION_MS, elapsedRef.current + delta);
      elapsedRef.current = next;
      setElapsedMs(next);
      drawAt(next);

      const sIdx = getSceneIndexForMs(next);
      if (voiceEnabled && spokenSceneRef.current !== sIdx) {
        speakScene(sIdx);
      }

      if (next >= TOTAL_GUIDE_DURATION_MS) {
        playingRef.current = false;
        setPlaying(false);
        lastFrameRef.current = null;
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    },
    [drawAt, getSceneIndexForMs, speakScene, voiceEnabled],
  );

  const startPlayback = useCallback(() => {
    if (elapsedRef.current >= TOTAL_GUIDE_DURATION_MS - 100) {
      elapsedRef.current = 0;
      setElapsedMs(0);
    }
    playingRef.current = true;
    setPlaying(true);
    lastFrameRef.current = null;
    spokenSceneRef.current = -1;
    if (voiceEnabled) {
      speakScene(getSceneIndexForMs(elapsedRef.current));
    }
    rafRef.current = requestAnimationFrame(tick);
  }, [getSceneIndexForMs, speakScene, tick, voiceEnabled]);

  const pausePlayback = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    lastFrameRef.current = null;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    stopSpeech();
  }, [stopSpeech]);

  const handleTogglePlay = () => {
    if (playing) pausePlayback();
    else startPlayback();
  };

  const handleReplay = () => {
    pausePlayback();
    elapsedRef.current = 0;
    setElapsedMs(0);
    drawAt(0);
    startPlayback();
  };

  const handleSeekTo = (ms: number) => {
    const target = Math.max(0, Math.min(TOTAL_GUIDE_DURATION_MS, ms));
    elapsedRef.current = target;
    setElapsedMs(target);
    drawAt(target);
    spokenSceneRef.current = -1;
    if (playingRef.current && voiceEnabled) {
      speakScene(getSceneIndexForMs(target));
    }
  };

  const handleToggleVoice = () => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      if (!next) {
        stopSpeech();
      } else if (playingRef.current) {
        spokenSceneRef.current = -1;
        speakScene(getSceneIndexForMs(elapsedRef.current));
      }
      return next;
    });
  };

  const handleExportVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || exporting) return;
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      setExportNotice('Video download is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    pausePlayback();
    setExporting(true);
    setExportNotice('Recording full HD WebM video...');

    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_500_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: mimeType }));
        };
      });

      recorder.start();
      // Fast real-time render of the 6 scenes for crisp export (compressed to 3s per scene = 18s export)
      const exportDurationMs = 18_000;
      const startTime = performance.now();
      await new Promise<void>((resolve) => {
        const step = (now: number) => {
          const ratio = Math.min(1, (now - startTime) / exportDurationMs);
          const mappedMs = ratio * (TOTAL_GUIDE_DURATION_MS - 1);
          drawAt(mappedMs);
          if (ratio >= 1) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      recorder.stop();
      const blob = await done;
      stream.getTracks().forEach((t) => t.stop());

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'alpha-odds-guide-video.webm';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setExportNotice('Downloaded alpha-odds-guide-video.webm');
      drawAt(elapsedRef.current);
    } catch {
      setExportNotice('Could not export video right now. Try playing directly above.');
    } finally {
      setExporting(false);
    }
  };

  const progressPct = (elapsedMs / TOTAL_GUIDE_DURATION_MS) * 100;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Film className="w-4 h-4 text-[#0F7A4A] dark:text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              Interactive App Walkthrough Video
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              6-chapter narrated guide covering live scores, picks, AI tools, scoring &amp; referrals ({formatClock(TOTAL_GUIDE_DURATION_MS)})
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleExportVideo()}
          disabled={exporting}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          {exporting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          {exporting ? 'Exporting...' : 'Download Video'}
        </button>
      </div>

      {/* 16:9 Canvas Stage */}
      <div className="relative aspect-video bg-[#040C08]">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="w-full h-full block"
          aria-label="Alpha Odds animated walkthrough video"
        />
        {!playing && !exporting && (
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={elapsedMs > 0 ? 'Resume walkthrough video' : 'Play walkthrough video'}
            className="absolute inset-0 flex items-center justify-center bg-black/20 hover:bg-black/10 transition-colors cursor-pointer group"
          >
            <span className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#0F7A4A]/95 group-hover:scale-105 text-white flex items-center justify-center shadow-2xl border border-emerald-300/40 transition-transform">
              <Play className="w-7 h-7 sm:w-8 sm:h-8 ml-1 fill-current" />
            </span>
          </button>
        )}
      </div>

      {/* Controls & Chapter Rail */}
      <div className="p-4 space-y-3.5 bg-slate-50/70 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800">
        {/* Scrubber */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={exporting}
            aria-label={playing ? 'Pause video' : 'Play video'}
            className="w-9 h-9 rounded-md bg-[#0F7A4A] hover:bg-[#0B613A] text-white flex items-center justify-center shrink-0 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={handleReplay}
            disabled={exporting}
            aria-label="Replay walkthrough from start"
            className="w-9 h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <div className="flex-1 flex items-center gap-2.5 min-w-0">
            <span className="text-[11px] font-[family-name:var(--font-mono)] text-slate-600 dark:text-slate-400 tabular-nums shrink-0">
              {formatClock(elapsedMs)}
            </span>
            <input
              type="range"
              min={0}
              max={TOTAL_GUIDE_DURATION_MS}
              step={100}
              value={elapsedMs}
              onChange={(e) => handleSeekTo(Number(e.target.value))}
              aria-label="Walkthrough video progress"
              className="flex-1 accent-[#0F7A4A] cursor-pointer h-1.5"
              style={{
                background: `linear-gradient(to right, #0F7A4A ${progressPct}%, rgba(148,163,184,0.35) ${progressPct}%)`,
              }}
            />
            <span className="text-[11px] font-[family-name:var(--font-mono)] text-slate-600 dark:text-slate-400 tabular-nums shrink-0">
              {formatClock(TOTAL_GUIDE_DURATION_MS)}
            </span>
          </div>

          <button
            type="button"
            onClick={handleToggleVoice}
            aria-pressed={voiceEnabled}
            aria-label={voiceEnabled ? 'Mute voice narration' : 'Enable voice narration'}
            title={voiceEnabled ? 'Voiceover on' : 'Voiceover off'}
            className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              voiceEnabled
                ? 'border-[#0F7A4A] bg-emerald-50 dark:bg-emerald-950/60 text-[#0F7A4A] dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400'
            }`}
          >
            {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setCaptionsEnabled((prev) => !prev)}
            aria-pressed={captionsEnabled}
            aria-label={captionsEnabled ? 'Hide captions' : 'Show captions'}
            title={captionsEnabled ? 'Captions on' : 'Captions off'}
            className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              captionsEnabled
                ? 'border-[#0F7A4A] bg-emerald-50 dark:bg-emerald-950/60 text-[#0F7A4A] dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400'
            }`}
          >
            <Subtitles className="w-4 h-4" />
          </button>
        </div>

        {/* Scene Chapter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {GUIDE_SCENES.map((scene, idx) => {
            const active = idx === currentSceneIndex;
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => handleSeekTo(sceneOffsets[idx].start)}
                className={`px-3 py-1.5 min-h-[32px] text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-600'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                {scene.chapter}
              </button>
            );
          })}
        </div>

        {exportNotice && (
          <p role="status" className="text-xs font-medium text-[#0F7A4A] dark:text-emerald-400">
            {exportNotice}
          </p>
        )}
      </div>
    </div>
  );
}
