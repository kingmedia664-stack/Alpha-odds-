import type { PredictionResultType } from '../types';

export interface GradeResult {
  points: number;
  resultType: Exclude<PredictionResultType, 'pending'>;
}

export function gradePrediction(
  predictedHome: number,
  predictedAway: number,
  actualHome: number,
  actualAway: number,
): GradeResult {
  if (predictedHome === actualHome && predictedAway === actualAway) {
    return { points: 5, resultType: 'exact' };
  }

  const predDiff = predictedHome - predictedAway;
  const actDiff = actualHome - actualAway;
  const predSign = Math.sign(predDiff);
  const actSign = Math.sign(actDiff);

  if (predSign === actSign) {
    if (predDiff === actDiff) {
      return { points: 3, resultType: 'diff' };
    }
    return { points: 2, resultType: 'outcome' };
  }

  return { points: 0, resultType: 'miss' };
}

export function formatKickoff(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatResultLabel(resultType: PredictionResultType): string {
  switch (resultType) {
    case 'exact':
      return 'Exact score';
    case 'diff':
      return 'Goal difference';
    case 'outcome':
      return 'Correct outcome';
    case 'miss':
      return 'Missed';
    default:
      return 'Pending';
  }
}

export function sanitizeId(input: string, maxLen = 64): string {
  return input
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, maxLen);
}

export function clampGoals(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(20, Math.round(value)));
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
