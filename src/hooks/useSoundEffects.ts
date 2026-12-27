import { useCallback, useEffect, useRef, useState } from 'react';

const SOUND_STORAGE_KEY = 'alpha_odds_sound_enabled';

function readInitialSoundEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SOUND_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function useSoundEffects() {
  const [soundEnabled, setSoundEnabled] = useState<boolean>(readInitialSoundEnabled);
  const ctxRef = useRef<AudioContext | null>(null);
  const enabledRef = useRef(soundEnabled);

  useEffect(() => {
    enabledRef.current = soundEnabled;
    try {
      window.localStorage.setItem(SOUND_STORAGE_KEY, soundEnabled ? 'true' : 'false');
    } catch {
      // Ignore storage access errors
    }
  }, [soundEnabled]);

  useEffect(() => {
    return () => {
      if (ctxRef.current) {
        void ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, []);

  const getContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctxRef.current) {
      ctxRef.current = new AudioCtx();
    }
    if (ctxRef.current.state === 'suspended') {
      void ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  }, []);

  const playTone = useCallback(
    (
      ctx: AudioContext,
      freq: number,
      startOffset: number,
      duration: number,
      peakGain: number,
      type: OscillatorType = 'triangle',
    ) => {
      const now = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    },
    [],
  );

  const playGoalAlert = useCallback(() => {
    if (!enabledRef.current) return;
    const ctx = getContext();
    if (!ctx) return;
    // Bright rising stadium goal chime (E5 - G#5 - B5 - E6)
    playTone(ctx, 659.25, 0, 0.22, 0.11, 'triangle');
    playTone(ctx, 830.61, 0.1, 0.24, 0.12, 'triangle');
    playTone(ctx, 987.77, 0.2, 0.28, 0.12, 'triangle');
    playTone(ctx, 1318.51, 0.31, 0.45, 0.1, 'sine');
  }, [getContext, playTone]);

  const playPredictionChime = useCallback(() => {
    if (!enabledRef.current) return;
    const ctx = getContext();
    if (!ctx) return;
    // Clean confirmation chime (C5 -> G5)
    playTone(ctx, 523.25, 0, 0.14, 0.08, 'sine');
    playTone(ctx, 783.99, 0.07, 0.22, 0.08, 'triangle');
  }, [getContext, playTone]);

  const playChipTick = useCallback(() => {
    if (!enabledRef.current) return;
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, 620, 0, 0.06, 0.045, 'sine');
  }, [getContext, playTone]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        const ctx = getContext();
        if (ctx) {
          playTone(ctx, 587.33, 0, 0.12, 0.07, 'sine');
          playTone(ctx, 880, 0.07, 0.18, 0.07, 'triangle');
        }
      }
      return next;
    });
  }, [getContext, playTone]);

  return {
    soundEnabled,
    toggleSound,
    playGoalAlert,
    playPredictionChime,
    playChipTick,
  };
}
