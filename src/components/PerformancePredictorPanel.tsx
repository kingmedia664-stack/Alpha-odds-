import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowLeftRight, ArrowRight, Check, Copy, ExternalLink, Loader2, Lock, Share2 } from 'lucide-react';
import { ClubShield } from './ClubShield';
import { AnalysisUnlockGate } from './AnalysisUnlockGate';
import { AffiliateButtons } from './AffiliateButtons';
import {
  buildMatchUnlockKey,
  readMatchUnlock,
  resolveMatchDateKey,
  saveMatchUnlock,
} from '../lib/payPerUnlock';
import { WEEKLY_PRICE_SUMMARY } from '../config/plans';
import alphaOddsLabImg from '../assets/images/alpha_odds_lab_1798196518272.jpg';
import type { PerformancePredictionResult, TeamPerformanceSnapshot } from '../types';

interface PerformancePredictorPanelProps {
  externalPredict?: { homeTeam: string; awayTeam: string; nonce: number } | null;
  user: User | null;
  hasAiAccess: boolean;
  activeTierLabel: string | null;
  remainingCredits: number | null;
  passToken: string | null;
  onCreditsUpdate?: (remaining: number | null) => void;
  onResultSaved?: (result: PerformancePredictionResult) => void;
  onSignIn: () => void;
  onOpenHistory: (homeTeam: string, awayTeam: string) => void;
}

const QUICK_MATCHUPS = [
  { home: 'Arsenal', away: 'Liverpool' },
  { home: 'Real Madrid', away: 'Barcelona' },
  { home: 'Bayern Munich', away: 'Borussia Dortmund' },
  { home: 'Ghana', away: 'Nigeria' },
];

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function TeamPerformanceCard({
  label,
  perf,
}: {
  label: string;
  perf: TeamPerformanceSnapshot;
}) {
  const formLetters = (perf.recentForm || '')
    .toUpperCase()
    .replace(/[^WDL]/g, '')
    .slice(0, 6)
    .split('');

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <ClubShield name={perf.team} size="md" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {label}
            </p>
            <h4 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900 dark:text-slate-100 leading-tight truncate">
              {perf.team}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{perf.league || 'Global Club / Nation'}</p>
          </div>
        </div>
        {formLetters.length > 0 && (
          <div className="flex items-center gap-1 shrink-0" aria-label={`Recent form: ${formLetters.join(' ')}`}>
            {formLetters.map((letter, idx) => (
              <span
                key={`${perf.team}-form-${idx}`}
                className={`w-6 h-6 inline-flex items-center justify-center rounded-sm text-[11px] font-[family-name:var(--font-mono)] font-bold ${
                  letter === 'W'
                    ? 'bg-[#ECFDF5] dark:bg-emerald-950/70 text-[#0F7A4A] dark:text-emerald-400'
                    : letter === 'L'
                      ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {letter}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Key numbers */}
      <div className="grid grid-cols-4 gap-3 text-center">
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Record</p>
          <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {perf.wins}-{perf.draws}-{perf.losses}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">GF / GA</p>
          <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {perf.goalsScored}/{perf.goalsConceded}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Avg Goals</p>
          <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {Number(perf.avgGoalsFor || 0).toFixed(1)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Clean Sh.</p>
          <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {perf.cleanSheets}
          </p>
        </div>
      </div>

      {/* Attack & Defense Rating bars */}
      <div className="space-y-3">
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Attack Rating</span>
            <span className="font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {clampPct(perf.attackRating)}/100
            </span>
          </div>
          <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
            <div
              className="h-full bg-[#0F7A4A] dark:bg-emerald-500 transition-all"
              style={{ width: `${clampPct(perf.attackRating)}%` }}
            />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Defense Rating</span>
            <span className="font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {clampPct(perf.defenseRating)}/100
            </span>
          </div>
          <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
            <div
              className="h-full bg-slate-900 dark:bg-slate-400 transition-all"
              style={{ width: `${clampPct(perf.defenseRating)}%` }}
            />
          </div>
        </div>
      </div>

      {perf.momentum && (
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{perf.momentum}</p>
      )}

      {/* Recent matches */}
      {Array.isArray(perf.recentMatches) && perf.recentMatches.length > 0 && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Recent Form ({perf.recentMatches.length})
          </p>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {perf.recentMatches.slice(0, 6).map((m, idx) => (
              <li
                key={`${perf.team}-m-${idx}`}
                className="py-2 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ClubShield name={m.opponent} size="xs" hideFallback />
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">vs {m.opponent}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {[m.date, m.competition].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {m.score}
                  </span>
                  <span
                    className={`w-5 text-center font-[family-name:var(--font-mono)] font-bold ${
                      m.outcome === 'W'
                        ? 'text-[#0F7A4A] dark:text-emerald-400'
                        : m.outcome === 'L'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m.outcome}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function PerformancePredictorPanel({
  externalPredict,
  user,
  hasAiAccess,
  activeTierLabel,
  remainingCredits,
  passToken,
  onCreditsUpdate,
  onResultSaved,
  onSignIn,
  onOpenHistory,
}: PerformancePredictorPanelProps) {
  const [homeInput, setHomeInput] = useState('');
  const [awayInput, setAwayInput] = useState('');
  const [contextNote, setContextNote] = useState('');
  const [predictionMode, setPredictionMode] = useState<'fast' | 'deep'>('fast');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PerformancePredictionResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [unlockNonce, setUnlockNonce] = useState(0);

  const matchDateKey = resolveMatchDateKey();
  const unlockKey = result
    ? buildMatchUnlockKey(result.homeTeam, result.awayTeam, matchDateKey)
    : '';
  const hasLocalUnlock = Boolean(unlockKey && readMatchUnlock(unlockKey));
  const isAnalysisUnlocked = hasAiAccess || hasLocalUnlock;
  // Depend on unlockNonce so React re-evaluates localStorage unlock state immediately after payment
  void unlockNonce;

  const buildShareText = (r: PerformancePredictionResult) =>
    isAnalysisUnlocked
      ? `Alpha Odds AI Prediction\n${r.homeTeam} vs ${r.awayTeam}\nProjected Score: ${r.predictedHomeGoals}-${r.predictedAwayGoals}\nPick: ${r.recommendedPick} (${r.confidence} confidence)\nWin/Draw/Away: ${clampPct(r.probabilities.homePct)}% / ${clampPct(r.probabilities.drawPct)}% / ${clampPct(r.probabilities.awayPct)}%`
      : `Alpha Odds AI Prediction\n${r.homeTeam} vs ${r.awayTeam}\nProjected Score: ${r.predictedHomeGoals}-${r.predictedAwayGoals} (${r.confidence} confidence)\nWin/Draw/Away: ${clampPct(r.probabilities.homePct)}% / ${clampPct(r.probabilities.drawPct)}% / ${clampPct(r.probabilities.awayPct)}%`;

  const handleCopyResult = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(buildShareText(result));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be restricted in some browsers
    }
  };

  useEffect(() => {
    if (!externalPredict) return;
    setHomeInput(externalPredict.homeTeam);
    setAwayInput(externalPredict.awayTeam);
    setError('');
  }, [externalPredict?.nonce, externalPredict?.homeTeam, externalPredict?.awayTeam]);

  const handleSwap = () => {
    const prevHome = homeInput;
    setHomeInput(awayInput);
    setAwayInput(prevHome);
  };

  const runPrediction = async (homeTeam: string, awayTeam: string) => {
    if (!user) {
      onSignIn();
      return;
    }
    if (!hasAiAccess) {
      document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    const cleanHome = homeTeam.trim();
    const cleanAway = awayTeam.trim();
    if (cleanHome.length < 2 || cleanAway.length < 2) {
      setError('Enter both home and away team names (any club or national team).');
      return;
    }
    if (cleanHome.toLowerCase() === cleanAway.toLowerCase()) {
      setError('Choose two different teams to compare.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      };
      if (passToken) {
        headers['x-alpha-pass'] = passToken;
      }
      const resp = await fetch('/api/predict-by-performance', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          homeTeam: cleanHome,
          awayTeam: cleanAway,
          context: contextNote.trim(),
          mode: predictionMode,
        }),
      });
      const data = (await resp.json()) as PerformancePredictionResult & {
        error?: string;
        remainingCredits?: number | null;
      };
      if (!resp.ok) {
        setError(data.error || 'Could not generate a performance prediction.');
        return;
      }
      if (onCreditsUpdate && 'remainingCredits' in data) {
        onCreditsUpdate(data.remainingCredits ?? null);
      }
      setResult(data);
      onResultSaved?.(data);
    } catch {
      setError('Network error while analyzing team performances. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runPrediction(homeInput, awayInput);
  };

  const homePct = clampPct(result?.probabilities?.homePct ?? 0);
  const drawPct = clampPct(result?.probabilities?.drawPct ?? 0);
  const awayPct = clampPct(result?.probabilities?.awayPct ?? 0);
  const totalPct = Math.max(1, homePct + drawPct + awayPct);

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-end">
          <div>
            <label
              htmlFor="perf-home-team"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Home team (any league or country)
            </label>
            <input
              id="perf-home-team"
              type="text"
              maxLength={60}
              value={homeInput}
              onChange={(e) => setHomeInput(e.target.value)}
              placeholder="e.g. Arsenal, Asante Kotoko, Flamengo, Ghana"
              className="w-full px-3 py-2 min-h-[42px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
            />
          </div>

          <button
            type="button"
            onClick={handleSwap}
            title="Swap home and away teams"
            aria-label="Swap home and away teams"
            className="w-10 h-[42px] hidden md:inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>

          <div>
            <label
              htmlFor="perf-away-team"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Away team (any league or country)
            </label>
            <input
              id="perf-away-team"
              type="text"
              maxLength={60}
              value={awayInput}
              onChange={(e) => setAwayInput(e.target.value)}
              placeholder="e.g. Liverpool, Hearts of Oak, Palmeiras, Nigeria"
              className="w-full px-3 py-2 min-h-[42px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
          <div>
            <label
              htmlFor="perf-context"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Optional match context (competition, venue, injuries)
            </label>
            <input
              id="perf-context"
              type="text"
              maxLength={260}
              value={contextNote}
              onChange={(e) => setContextNote(e.target.value)}
              placeholder="e.g. Neutral venue final, key striker injured, cup leg"
              className="w-full px-3 py-2 min-h-[42px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
            />
          </div>

          {hasAiAccess ? (
            <button
              type="submit"
              disabled={loading || !homeInput.trim() || !awayInput.trim()}
              className="px-6 py-2.5 min-h-[42px] inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-55 transition-colors whitespace-nowrap cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Scouting Form...
                </>
              ) : (
                'Predict Score from Form'
              )}
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <a
                href="#plans"
                className="px-5 py-2.5 min-h-[42px] inline-flex items-center justify-center text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors whitespace-nowrap"
              >
                Unlock with Plan
              </a>
              {!user && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-4 py-2.5 min-h-[42px] text-sm font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Sign In
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-sm overflow-hidden bg-slate-50 dark:bg-slate-950/60" role="group" aria-label="Prediction speed and depth mode">
            <button
              type="button"
              onClick={() => setPredictionMode('fast')}
              className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                predictionMode === 'fast'
                  ? 'bg-[#0F7A4A] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Fast · Live Stats + xG
            </button>
            <button
              type="button"
              onClick={() => setPredictionMode('deep')}
              className={`px-3 py-1.5 text-xs font-semibold border-l border-slate-200 dark:border-slate-700 transition-colors cursor-pointer whitespace-nowrap ${
                predictionMode === 'deep'
                  ? 'bg-[#0F7A4A] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Deep Scout · Web & Injuries
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {predictionMode === 'fast'
              ? 'Skips slow web search when verified league stats are live.'
              : 'Checks breaking injuries, suspensions, and cups via web search.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Quick matchups:</span>
            {QUICK_MATCHUPS.map((m) => (
              <button
                key={`${m.home}-${m.away}`}
                type="button"
                onClick={() => {
                  setHomeInput(m.home);
                  setAwayInput(m.away);
                  setError('');
                }}
                className="px-2.5 py-1 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ClubShield name={m.home} size="xs" hideFallback />
                <span>{m.home}</span>
                <span className="text-slate-400">vs</span>
                <ClubShield name={m.away} size="xs" hideFallback />
                <span>{m.away}</span>
              </button>
            ))}
          </div>

          {hasAiAccess && activeTierLabel && (
            <p className="text-xs font-medium text-[#0F7A4A] dark:text-emerald-400 tabular-nums whitespace-nowrap">
              {activeTierLabel}
              {remainingCredits !== null ? ` · ${remainingCredits} analyses left` : ''}
            </p>
          )}
        </div>

        {!hasAiAccess && (
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Activate {WEEKLY_PRICE_SUMMARY} to run worldwide live team performance score predictions.
          </p>
        )}

        {error && (
          <p role="alert" className="text-xs text-red-700 dark:text-red-400 font-medium">
            {error}
          </p>
        )}
      </form>

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-16 text-center">
          <Loader2 className="w-6 h-6 mx-auto text-[#0F7A4A] dark:text-emerald-400 animate-spin" />
          <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Watching recent performances for {homeInput} and {awayInput}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {predictionMode === 'fast'
              ? 'Pulling live league stats and running the Poisson expected goals (xG) model.'
              : 'Running live stats, Poisson xG, and web scouting for injuries and head-to-head form.'}
          </p>
        </div>
      ) : !result ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-[1.1fr_1fr]">
          <img
            src={alphaOddsLabImg}
            alt="White and emerald football resting on the halfway line"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full min-h-[200px] max-h-[260px] md:max-h-none object-cover"
          />
          <div className="p-6 md:p-8 flex flex-col justify-center">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Worldwide Team Performance Predictor
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Enter any two clubs or national teams from anywhere in the world. Alpha Odds analyzes their latest verified results, goals scored and conceded, clean sheets, and momentum to project the likeliest full-time scoreline.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Headline Scoreline Projection */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-6 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-2 min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {result.competition || 'Global Performance Projection'}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <ClubShield name={result.homeTeam} size="md" />
                  <h3 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 leading-none">
                    {result.homeTeam} <span className="text-slate-400 font-normal text-2xl">vs</span>{' '}
                    {result.awayTeam}
                  </h3>
                  <ClubShield name={result.awayTeam} size="md" />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#0F7A4A] dark:text-emerald-400">
                  {isAnalysisUnlocked ? (
                    <span>{result.recommendedPick}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
                      <Lock className="w-3 h-3" />
                      <span>Best Bet:</span>
                      <span aria-hidden="true" className="blur-[4px] select-none pointer-events-none">
                        {result.recommendedPick}
                      </span>
                    </span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{result.confidence} confidence</span>
                </div>
              </div>

              <div className="text-left sm:text-right shrink-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">Projected Full-Time Score</p>
                <p className="mt-1 font-[family-name:var(--font-display)] text-5xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                  {result.predictedHomeGoals} – {result.predictedAwayGoals}
                </p>
              </div>
            </div>

            {/* Probabilities (Always visible teaser) */}
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{result.homeTeam} win</p>
                  <p className="mt-0.5 font-[family-name:var(--font-mono)] text-xl font-semibold text-[#0F7A4A] dark:text-emerald-400 tabular-nums">
                    {homePct}%
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Draw</p>
                  <p className="mt-0.5 font-[family-name:var(--font-mono)] text-xl font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                    {drawPct}%
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{result.awayTeam} win</p>
                  <p className="mt-0.5 font-[family-name:var(--font-mono)] text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {awayPct}%
                  </p>
                </div>
              </div>
              <div className="h-2.5 w-full rounded-sm overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                <div
                  className="bg-[#0F7A4A] dark:bg-emerald-500 h-full"
                  style={{ width: `${(homePct / totalPct) * 100}%` }}
                />
                <div
                  className="bg-slate-400 dark:bg-slate-500 h-full"
                  style={{ width: `${(drawPct / totalPct) * 100}%` }}
                />
                <div
                  className="bg-slate-900 dark:bg-slate-200 h-full"
                  style={{ width: `${(awayPct / totalPct) * 100}%` }}
                />
              </div>
            </div>

            {/* Locked / Unlocked Best Bet & Detailed Reasoning */}
            <AnalysisUnlockGate
              unlocked={isAnalysisUnlocked}
              homeTeam={result.homeTeam}
              awayTeam={result.awayTeam}
              matchDate={matchDateKey}
              onUnlocked={(reference) => {
                saveMatchUnlock(unlockKey, reference);
                setUnlockNonce((n) => n + 1);
              }}
            >
              <div className="space-y-6">
                {/* Best Bet Banner */}
                <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/60 rounded-md flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400">
                    Best Bet
                  </span>
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {result.recommendedPick}
                  </span>
                </div>

                {/* Poisson xG & Goal Market Calibration */}
                {(result.expectedGoals ||
                  typeof result.bttsPct === 'number' ||
                  typeof result.over25Pct === 'number') && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    {result.expectedGoals && (
                      <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Expected Goals (xG)</p>
                        <p className="mt-0.5 font-[family-name:var(--font-mono)] text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {result.expectedGoals.home.toFixed(2)} – {result.expectedGoals.away.toFixed(2)}
                        </p>
                      </div>
                    )}
                    {typeof result.bttsPct === 'number' && (
                      <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">BTTS (Both Score)</p>
                        <p className="mt-0.5 font-[family-name:var(--font-mono)] text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {clampPct(result.bttsPct)}%
                        </p>
                      </div>
                    )}
                    {typeof result.over25Pct === 'number' && (
                      <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Over 2.5 Goals</p>
                        <p className="mt-0.5 font-[family-name:var(--font-mono)] text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {clampPct(result.over25Pct)}%
                        </p>
                      </div>
                    )}
                    {result.quantProbabilities && (
                      <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Poisson 1X2 Model</p>
                        <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {clampPct(result.quantProbabilities.homePct)}/{clampPct(result.quantProbabilities.drawPct)}/{clampPct(result.quantProbabilities.awayPct)}%
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Analysis & Key Factors */}
                <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-6 pt-2">
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Performance Assessment
                    </h4>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{result.analysis}</p>
                    {result.headToHeadSummary && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed pt-1">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">Head-to-Head:</span>{' '}
                        {result.headToHeadSummary}
                      </p>
                    )}
                  </div>

                  {Array.isArray(result.keyFactors) && result.keyFactors.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Key Factors
                      </h4>
                      <ol className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                        {result.keyFactors.map((factor, idx) => (
                          <li key={`factor-${idx}`} className="flex items-start gap-2.5">
                            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400 pt-0.5 tabular-nums shrink-0">
                              {String(idx + 1).padStart(2, '0')}.
                            </span>
                            <span>{factor}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>

                {/* Alternative Scores */}
                {Array.isArray(result.alternativeScores) && result.alternativeScores.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-3">
                      Alternative Likely Scorelines
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {result.alternativeScores.slice(0, 3).map((alt, idx) => (
                        <div
                          key={`${alt.score}-${idx}`}
                          className="p-3 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-md"
                        >
                          <p className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                            {alt.score}
                          </p>
                          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-snug">
                            {alt.rationale}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </AnalysisUnlockGate>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {[
                  result.dataSource,
                  typeof result.latencyMs === 'number'
                    ? result.cached
                      ? 'Cached'
                      : `${(result.latencyMs / 1000).toFixed(1)}s`
                    : '',
                  'Projections do not guarantee outcomes.',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleCopyResult()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#0F7A4A] dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(buildShareText(result))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-[#0F7A4A] dark:hover:text-emerald-400"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => onOpenHistory(result.homeTeam, result.awayTeam)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400 hover:text-[#0B613A] dark:hover:text-emerald-300 cursor-pointer"
                >
                  Full match history
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Affiliate Sportsbook Buttons + 18+ notice */}
            <AffiliateButtons />
          </div>

          {/* Side-by-side Performance Cards (only shown when unlocked) */}
          {isAnalysisUnlocked && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <TeamPerformanceCard label="Home Form" perf={result.homePerformance} />
              <TeamPerformanceCard label="Away Form" perf={result.awayPerformance} />
            </div>
          )}

          {/* Grounded web sources */}
          {Array.isArray(result.sources) && result.sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-600 dark:text-slate-300">Sources:</span>
              {result.sources
                .filter((s) => isSafeHttpUrl(s.url))
                .map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-[#0F7A4A] dark:hover:text-emerald-400 underline underline-offset-2"
                  >
                    <span className="max-w-[200px] truncate">{src.title}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
