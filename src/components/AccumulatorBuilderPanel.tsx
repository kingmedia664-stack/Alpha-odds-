import { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  Download,
  Layers,
  Loader2,
  Lock,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { renderAccumulatorSlipPng } from '../lib/accumulatorSlipCard';
import type { AccumulatorRisk, AccumulatorResult, Fixture } from '../types';

interface AccumulatorBuilderPanelProps {
  user: User | null;
  fixtures: Fixture[];
  hasAiAccess: boolean;
  activeTierLabel: string | null;
  remainingCredits: number | null;
  passToken: string | null;
  onCreditsUpdate?: (remaining: number | null) => void;
  onSignIn: () => void;
}

const RISK_OPTIONS: Array<{
  id: AccumulatorRisk;
  label: string;
  desc: string;
}> = [
  { id: 'safe', label: 'Safe', desc: 'Lower-variance markets (Double Chance, Over 1.5)' },
  { id: 'balanced', label: 'Balanced', desc: 'Mix of match winners, BTTS & goal lines' },
  { id: 'high_reward', label: 'High Reward', desc: 'Bold scorelines, handicaps & higher odds' },
];

export function AccumulatorBuilderPanel({
  user,
  fixtures,
  hasAiAccess,
  activeTierLabel,
  remainingCredits,
  passToken,
  onCreditsUpdate,
  onSignIn,
}: AccumulatorBuilderPanelProps) {
  const [legCount, setLegCount] = useState<number>(3);
  const [riskProfile, setRiskProfile] = useState<AccumulatorRisk>('balanced');
  const [leagueFocus, setLeagueFocus] = useState<string>('All');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AccumulatorResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const openFixtures = fixtures.filter((f) => f.status === 'scheduled');

  const handleGenerate = async () => {
    if (!user) {
      onSignIn();
      return;
    }
    if (!hasAiAccess) {
      document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth' });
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

      const candidateFixtures = openFixtures
        .filter((f) => leagueFocus === 'All' || f.competition === leagueFocus)
        .slice(0, 12)
        .map((f) => ({
          homeTeam: f.homeTeam,
          awayTeam: f.awayTeam,
          competition: f.competition,
          kickoffAt: f.kickoffAt,
          homeForm: f.homeForm || '',
          awayForm: f.awayForm || '',
        }));

      const resp = await fetch('/api/ai/accumulator', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          legCount,
          riskProfile,
          leagueFocus,
          fixtures: candidateFixtures,
        }),
      });
      const data = (await resp.json()) as AccumulatorResult & {
        error?: string;
        remainingCredits?: number | null;
      };
      if (!resp.ok) {
        setError(data.error || 'Could not build matchday accumulator right now.');
        return;
      }
      if (onCreditsUpdate && 'remainingCredits' in data) {
        onCreditsUpdate(data.remainingCredits ?? null);
      }
      setResult(data);
    } catch {
      setError('Network error while generating accumulator slip. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const shareText = result
    ? [
        `Alpha Odds AI Accumulator — ${result.title}`,
        `Risk: ${result.riskProfile.replace('_', ' ').toUpperCase()} · Est. Combined Odds: ${result.combinedOdds.toFixed(2)}`,
        '',
        ...result.legs.map(
          (leg, idx) =>
            `${idx + 1}. ${leg.fixture} (${leg.competition}) — ${leg.market} [Score lean ${leg.predictedScore}] @ ~${leg.estimatedOdds.toFixed(2)}`,
        ),
        '',
        'Analytical estimate only — not guaranteed.',
      ].join('\n')
    : '';

  const handleCopy = async () => {
    if (!shareText) return;
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be restricted
    }
  };

  const handleDownloadPng = async () => {
    if (!result) return;
    setDownloadingPng(true);
    try {
      const blob = await renderAccumulatorSlipPng(result);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `alpha-odds-accumulator-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      setError('Could not export PNG slip right now.');
    } finally {
      setDownloadingPng(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-6 items-start">
      {/* Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400">
            <Layers className="w-4 h-4" />
            <span>AI Matchday Accumulator</span>
          </div>
          <h3 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900 dark:text-slate-100 leading-tight">
            Build a Multi-Leg Slip
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Combines today&apos;s top upcoming matches with live web form checks into a disciplined multi-leg accumulator slip.
          </p>
        </div>

        {/* Access badge */}
        <div className="px-3.5 py-2.5 rounded-md bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
          {hasAiAccess ? (
            <>
              <span className="font-semibold text-[#0F7A4A] dark:text-emerald-400">
                {activeTierLabel || 'AI access active'}
              </span>
              {typeof remainingCredits === 'number' && (
                <span className="font-[family-name:var(--font-mono)] text-slate-600 dark:text-slate-300 tabular-nums">
                  {remainingCredits} left
                </span>
              )}
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium">
              <Lock className="w-3.5 h-3.5 text-slate-400" />
              Requires Starter/VIP pass or referral credit
            </span>
          )}
        </div>

        {/* Number of legs */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Number of Legs
          </p>
          <div className="grid grid-cols-3 gap-2">
            {[3, 4, 5].map((count) => (
              <button
                key={count}
                type="button"
                onClick={() => setLegCount(count)}
                className={`py-2.5 min-h-[40px] rounded-md border text-xs font-semibold font-[family-name:var(--font-mono)] transition-colors cursor-pointer ${
                  legCount === count
                    ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-600'
                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                {count} Legs
              </button>
            ))}
          </div>
        </div>

        {/* Risk Profile */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Risk Profile
          </p>
          <div className="space-y-2">
            {RISK_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRiskProfile(opt.id)}
                className={`w-full px-3.5 py-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                  riskProfile === opt.id
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/50 border-[#0F7A4A] dark:border-emerald-500'
                    : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {opt.label}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Competition Focus */}
        <div className="space-y-1.5">
          <label
            htmlFor="acca-league-select"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Competition Focus
          </label>
          <select
            id="acca-league-select"
            value={leagueFocus}
            onChange={(e) => setLeagueFocus(e.target.value)}
            className="w-full px-3 py-2.5 min-h-[40px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/35"
          >
            <option value="All">All Major Leagues ({openFixtures.length} open)</option>
            <option value="Premier League">Premier League</option>
            <option value="La Liga">La Liga</option>
            <option value="Serie A">Serie A</option>
            <option value="Bundesliga">Bundesliga</option>
            <option value="Champions League">Champions League</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerate()}
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] text-sm font-semibold text-white bg-[#0F7A4A] hover:bg-[#0B613A] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Building Accumulator...
            </>
          ) : !user ? (
            'Sign in to Build Slip'
          ) : !hasAiAccess ? (
            'Unlock Plans to Build Slip'
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              Generate {legCount}-Leg Accumulator
            </>
          )}
        </button>

        {error && (
          <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
      </div>

      {/* Output Slip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        {!result ? (
          <div className="px-6 py-16 text-center space-y-3">
            <div className="w-11 h-11 mx-auto rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#0F7A4A] dark:text-emerald-400 flex items-center justify-center">
              <Layers className="w-5 h-5" />
            </div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Your AI accumulator slip appears here
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Choose 3 to 5 legs and a risk profile, then generate a structured multi-leg slip grounded in upcoming fixtures and recent club form.
            </p>
          </div>
        ) : (
          <div>
            <div className="px-5 py-4 bg-emerald-50/70 dark:bg-emerald-950/30 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0F7A4A] dark:text-emerald-400">
                  {result.riskProfile.replace('_', ' ')} Profile · {result.legs.length} Legs
                </p>
                <h3 className="mt-0.5 font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900 dark:text-slate-100">
                  {result.title}
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 max-w-xl">
                  {result.summary}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Est. Combined Odds</p>
                <p className="font-[family-name:var(--font-display)] text-4xl font-bold text-[#0F7A4A] dark:text-emerald-400 tabular-nums leading-none mt-1">
                  {result.combinedOdds.toFixed(2)}x
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {result.legs.map((leg, idx) => (
                <div key={`${leg.fixture}-${idx}`} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-[family-name:var(--font-mono)] font-semibold text-slate-700 dark:text-slate-300">
                        LEG {idx + 1}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{leg.competition}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#0F7A4A] dark:text-emerald-400">
                        {leg.confidence} confidence
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {leg.fixture}
                    </p>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {leg.market}{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        · Score lean {leg.predictedScore}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {leg.rationale}
                    </p>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <span className="inline-block font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      ~{leg.estimatedOdds.toFixed(2)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {[
                  result.dataSource,
                  typeof result.latencyMs === 'number'
                    ? result.cached
                      ? 'Cached'
                      : `${(result.latencyMs / 1000).toFixed(1)}s`
                    : '',
                  'Odds are analytical estimates — not guaranteed outcomes.',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadPng()}
                  disabled={downloadingPng}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#0A7B48] hover:bg-[#08653B] dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
                >
                  {downloadingPng ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {downloadingPng ? 'Saving...' : 'Download PNG'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 rounded-md transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy Slip'}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#178742] hover:bg-[#126D35] rounded-md transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Share on WhatsApp
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
