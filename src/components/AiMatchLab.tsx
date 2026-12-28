import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  ImagePlus,
  Loader2,
  Lock,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { ClubShield } from './ClubShield';
import { PerformancePredictorPanel } from './PerformancePredictorPanel';
import { AccumulatorBuilderPanel } from './AccumulatorBuilderPanel';
import { InstantVirtualsLabPanel } from './InstantVirtualsLabPanel';
import { FairOddsFinderPanel } from './FairOddsFinderPanel';
import { AnalysisUnlockGate } from './AnalysisUnlockGate';
import { AffiliateButtons } from './AffiliateButtons';
import {
  buildMatchUnlockKey,
  readMatchUnlock,
  resolveMatchDateKey,
  saveMatchUnlock,
} from '../lib/payPerUnlock';
import { WEEKLY_PRICE_SUMMARY } from '../config/plans';
import type { AiHistoryItem, Fixture, OddsAnalysisResult, TeamHistoryResult } from '../types';

interface AiMatchLabProps {
  externalLookup?: { team: string; opponent: string; nonce: number } | null;
  externalPredict?: { homeTeam: string; awayTeam: string; nonce: number } | null;
  fixtures?: Fixture[];
  user: User | null;
  hasAiAccess: boolean;
  hasVvvipAccess?: boolean;
  activeTierLabel: string | null;
  remainingCredits: number | null;
  passToken: string | null;
  aiHistory: AiHistoryItem[];
  aiHistoryLoading: boolean;
  onSaveAiHistory: (entry: Omit<AiHistoryItem, 'id' | 'ownerId' | 'createdAt'>) => void;
  onDeleteAiHistory: (id: string) => void;
  onCreditsUpdate?: (remaining: number | null) => void;
  onSignIn: () => void;
}

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_FILE_BYTES = 7 * 1024 * 1024;
const QUICK_CLUBS = [
  'Arsenal',
  'Liverpool',
  'Real Madrid',
  'Barcelona',
  'Manchester City',
  'Bayern Munich',
  'Inter Milan',
];

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function AiMatchLab({
  externalLookup,
  externalPredict,
  fixtures = [],
  user,
  hasAiAccess,
  hasVvvipAccess = false,
  activeTierLabel,
  remainingCredits,
  passToken,
  aiHistory,
  aiHistoryLoading,
  onSaveAiHistory,
  onDeleteAiHistory,
  onCreditsUpdate,
  onSignIn,
}: AiMatchLabProps) {
  const [activeTab, setActiveTab] = useState<
    'performance' | 'odds' | 'fairodds' | 'accumulator' | 'virtuals' | 'history' | 'saved'
  >('performance');

  // ---- Odds Screenshot Predictor state ----
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string>('');
  const [imageMime, setImageMime] = useState<string>('');
  const [imageName, setImageName] = useState<string>('');
  const [oddsNotes, setOddsNotes] = useState<string>('');
  const [dragging, setDragging] = useState(false);
  const [analyzingOdds, setAnalyzingOdds] = useState(false);
  const [oddsError, setOddsError] = useState<string>('');
  const [oddsResult, setOddsResult] = useState<OddsAnalysisResult | null>(null);
  const [copiedOdds, setCopiedOdds] = useState(false);
  const [oddsUnlockNonce, setOddsUnlockNonce] = useState(0);

  const oddsDateKey = resolveMatchDateKey(oddsResult?.matchDate);
  const oddsUnlockKey = oddsResult
    ? buildMatchUnlockKey(oddsResult.homeTeam, oddsResult.awayTeam, oddsDateKey)
    : '';
  const hasOddsLocalUnlock = Boolean(oddsUnlockKey && readMatchUnlock(oddsUnlockKey));
  const isOddsUnlocked = hasAiAccess || hasOddsLocalUnlock;
  void oddsUnlockNonce;

  const buildOddsShareText = (r: OddsAnalysisResult) =>
    isOddsUnlocked
      ? `Alpha Odds AI Odds Analysis\n${r.homeTeam} vs ${r.awayTeam}\nProjected Score: ${r.predictedHomeGoals}-${r.predictedAwayGoals}\nPick: ${r.recommendedPick} (${r.confidence} confidence)\nImplied Probabilities: ${r.impliedProbabilities.homePct}% / ${r.impliedProbabilities.drawPct}% / ${r.impliedProbabilities.awayPct}%`
      : `Alpha Odds AI Odds Analysis\n${r.homeTeam} vs ${r.awayTeam}\nProjected Score: ${r.predictedHomeGoals}-${r.predictedAwayGoals} (${r.confidence} confidence)\nImplied Probabilities: ${r.impliedProbabilities.homePct}% / ${r.impliedProbabilities.drawPct}% / ${r.impliedProbabilities.awayPct}%`;

  const handleCopyOdds = async () => {
    if (!oddsResult) return;
    try {
      await navigator.clipboard.writeText(buildOddsShareText(oddsResult));
      setCopiedOdds(true);
      window.setTimeout(() => setCopiedOdds(false), 2000);
    } catch {
      // Clipboard may be restricted in some browsers
    }
  };

  // ---- Team Match History state ----
  const [teamQuery, setTeamQuery] = useState('');
  const [opponentQuery, setOpponentQuery] = useState('');
  const [matchLimit, setMatchLimit] = useState<number>(5);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string>('');
  const [historyResult, setHistoryResult] = useState<TeamHistoryResult | null>(null);

  const runHistoryLookup = async (team: string, opponent: string, count: number) => {
    const cleanTeam = team.trim();
    if (cleanTeam.length < 2) {
      setHistoryError('Enter a team name with at least 2 characters.');
      return;
    }
    setLoadingHistory(true);
    setHistoryError('');
    try {
      const response = await fetch('/api/team-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          team: cleanTeam,
          opponent: opponent.trim(),
          limit: count,
        }),
      });
      const data = (await response.json()) as TeamHistoryResult & { error?: string };
      if (!response.ok) {
        setHistoryError(data.error || 'Could not retrieve match history.');
        return;
      }
      setHistoryResult(data);
    } catch {
      setHistoryError('Network error while looking up match history. Please try again.');
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (!externalLookup) return;
    setActiveTab('history');
    setTeamQuery(externalLookup.team);
    setOpponentQuery(externalLookup.opponent);
    void runHistoryLookup(externalLookup.team, externalLookup.opponent, matchLimit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalLookup?.nonce]);

  useEffect(() => {
    if (!externalPredict) return;
    setActiveTab('performance');
  }, [externalPredict?.nonce]);

  const handleSelectedFile = (file: File) => {
    setOddsError('');
    setOddsResult(null);
    if (!ALLOWED_TYPES.includes(file.type)) {
      setOddsError('Please upload a PNG, JPEG, WebP, or GIF image.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setOddsError('Image must be 7 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const base64Part = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setImagePreview(dataUrl);
      setImageBase64(base64Part);
      setImageMime(file.type);
      setImageName(file.name);
    };
    reader.onerror = () => {
      setOddsError('Could not read that image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleClearImage = () => {
    setImagePreview(null);
    setImageBase64('');
    setImageMime('');
    setImageName('');
    setOddsResult(null);
    setOddsError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleAnalyzeOdds = async () => {
    if (!user) {
      onSignIn();
      return;
    }
    if (!hasAiAccess) {
      document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (!imageBase64 || !imageMime) {
      setOddsError('Upload a match or odds screenshot first.');
      return;
    }
    setAnalyzingOdds(true);
    setOddsError('');
    try {
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      };
      if (passToken) {
        headers['x-alpha-pass'] = passToken;
      }
      const response = await fetch('/api/analyze-odds-image', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64,
          mimeType: imageMime,
          notes: oddsNotes.trim(),
        }),
      });
      const data = (await response.json()) as OddsAnalysisResult & {
        error?: string;
        remainingCredits?: number | null;
      };
      if (!response.ok) {
        setOddsError(data.error || 'Analysis failed. Please try another screenshot.');
        return;
      }
      if (onCreditsUpdate && 'remainingCredits' in data) {
        onCreditsUpdate(data.remainingCredits ?? null);
      }
      setOddsResult(data);
      if (user) {
        onSaveAiHistory({
          kind: 'odds',
          competition: data.competition || '',
          homeTeam: data.homeTeam || 'Home',
          awayTeam: data.awayTeam || 'Away',
          predictedHome: data.predictedHomeGoals,
          predictedAway: data.predictedAwayGoals,
          confidence: data.confidence || 'Medium',
          recommendedPick: data.recommendedPick || 'Match Outcome',
          summary: (data.analysis || '').slice(0, 340),
        });
      }
    } catch {
      setOddsError('Network error while analyzing the image. Please try again.');
    } finally {
      setAnalyzingOdds(false);
    }
  };

  const handleHistorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runHistoryLookup(teamQuery, opponentQuery, matchLimit);
  };

  const openH2HFromOdds = () => {
    if (!oddsResult?.homeTeam) return;
    setActiveTab('history');
    setTeamQuery(oddsResult.homeTeam);
    setOpponentQuery(oddsResult.awayTeam || '');
    void runHistoryLookup(oddsResult.homeTeam, oddsResult.awayTeam || '', matchLimit);
  };

  return (
    <section id="ai-lab" className="scroll-mt-20 py-16 border-t border-slate-200 dark:border-slate-800">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Alpha Odds Analysis Lab
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-xl">
            Track live performance of any football team in the world for scoreline projections, scan odds screenshots, or pull recent verified match history and head-to-head results.
          </p>
        </div>

        {/* Mode Switcher */}
        <div
          role="tablist"
          aria-label="Analysis tools"
          className="inline-flex items-center gap-0.5 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-md overflow-x-auto max-w-full"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'performance'}
            onClick={() => setActiveTab('performance')}
            className={`px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'performance'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Performance Predictor
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'odds'}
            onClick={() => setActiveTab('odds')}
            className={`px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'odds'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Odds Image Predictor
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'fairodds'}
            onClick={() => setActiveTab('fairodds')}
            className={`px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'fairodds'
                ? 'bg-white dark:bg-slate-950 text-[#0F7A4A] dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Fair Odds Finder
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'accumulator'}
            onClick={() => setActiveTab('accumulator')}
            className={`px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'accumulator'
                ? 'bg-white dark:bg-slate-950 text-[#0F7A4A] dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Accumulator Builder
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'virtuals'}
            onClick={() => setActiveTab('virtuals')}
            className={`px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'virtuals'
                ? 'bg-white dark:bg-slate-950 text-amber-700 dark:text-amber-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Virtuals Lab (VVVIP)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'history'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Team Match History
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'saved'}
            onClick={() => setActiveTab('saved')}
            className={`px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'saved'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            My AI History{aiHistory.length > 0 ? ` (${aiHistory.length})` : ''}
          </button>
        </div>
      </div>

      {activeTab === 'performance' ? (
        <PerformancePredictorPanel
          externalPredict={externalPredict}
          user={user}
          hasAiAccess={hasAiAccess}
          activeTierLabel={activeTierLabel}
          remainingCredits={remainingCredits}
          passToken={passToken}
          onCreditsUpdate={onCreditsUpdate}
          onResultSaved={(res) => {
            if (!user) return;
            onSaveAiHistory({
              kind: 'performance',
              competition: res.competition || '',
              homeTeam: res.homeTeam,
              awayTeam: res.awayTeam,
              predictedHome: res.predictedHomeGoals,
              predictedAway: res.predictedAwayGoals,
              confidence: res.confidence || 'Medium',
              recommendedPick: res.recommendedPick || 'Match Outcome',
              summary: (res.analysis || '').slice(0, 340),
            });
          }}
          onSignIn={onSignIn}
          onOpenHistory={(home, away) => {
            setActiveTab('history');
            setTeamQuery(home);
            setOpponentQuery(away);
            void runHistoryLookup(home, away, matchLimit);
          }}
        />
      ) : activeTab === 'fairodds' ? (
        <FairOddsFinderPanel fixtures={fixtures} />
      ) : activeTab === 'accumulator' ? (
        <AccumulatorBuilderPanel
          user={user}
          fixtures={fixtures}
          hasAiAccess={hasAiAccess}
          activeTierLabel={activeTierLabel}
          remainingCredits={remainingCredits}
          passToken={passToken}
          onCreditsUpdate={onCreditsUpdate}
          onSignIn={onSignIn}
        />
      ) : activeTab === 'virtuals' ? (
        <InstantVirtualsLabPanel
          user={user}
          hasVvvipAccess={hasVvvipAccess}
          passToken={passToken}
          onSignIn={onSignIn}
        />
      ) : activeTab === 'odds' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[420px_1fr] gap-6 items-start">
          {/* Upload panel */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleSelectedFile(file);
              }}
            />

            {imagePreview ? (
              <div className="space-y-3">
                <div className="relative rounded-md overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                  <img
                    src={imagePreview}
                    alt="Uploaded match and odds screenshot preview"
                    className="w-full max-h-[280px] object-contain"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <span className="truncate">{imageName}</span>
                  <button
                    type="button"
                    onClick={handleClearImage}
                    className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleSelectedFile(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`border border-dashed rounded-md px-5 py-12 text-center transition-colors cursor-pointer ${
                  dragging
                    ? 'border-[#0F7A4A] bg-[#ECFDF5]/60 dark:bg-emerald-950/40'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-slate-400 dark:hover:border-slate-600'
                }`}
              >
                <ImagePlus className="w-7 h-7 mx-auto text-slate-500 dark:text-slate-400" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Drop match or odds image here
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  PNG, JPEG, WebP, or GIF up to 7 MB
                </p>
              </div>
            )}

            <div>
              <label
                htmlFor="odds-notes"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Optional match notes
              </label>
              <input
                id="odds-notes"
                type="text"
                maxLength={300}
                value={oddsNotes}
                onChange={(e) => setOddsNotes(e.target.value)}
                placeholder="e.g. Home striker suspended, cup second leg"
                className="w-full px-3 py-2 min-h-[40px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
              />
            </div>

            {oddsError && (
              <p role="alert" className="text-xs text-red-700 dark:text-red-400 font-medium">
                {oddsError}
              </p>
            )}

            {hasAiAccess ? (
              <>
                {activeTierLabel && (
                  <p className="text-xs font-medium text-[#0F7A4A] dark:text-emerald-400 tabular-nums">
                    {activeTierLabel}
                    {remainingCredits !== null
                      ? ` · ${remainingCredits} analyses left`
                      : ''}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void handleAnalyzeOdds()}
                  disabled={analyzingOdds || !imageBase64}
                  className="w-full py-2.5 min-h-[42px] inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-55 transition-colors cursor-pointer"
                >
                  {analyzingOdds ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Reading Odds &amp; Scoring...
                    </>
                  ) : (
                    'Generate Score Prediction'
                  )}
                </button>
              </>
            ) : (
              <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Paid plan required to generate scores
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Choose {WEEKLY_PRICE_SUMMARY} to unlock AI odds image predictions.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href="#plans"
                    className="px-4 py-2 min-h-[38px] inline-flex items-center justify-center text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors"
                  >
                    View Plans
                  </a>
                  {!user && (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="px-4 py-2 min-h-[38px] text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      Sign In
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Result panel */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 min-h-[340px] flex flex-col">
            {analyzingOdds ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
                <Loader2 className="w-6 h-6 text-[#0F7A4A] dark:text-emerald-400 animate-spin" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Extracting match odds and building score projection
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Reading teams, 1X2 market pricing, and goal lines from your image.
                </p>
              </div>
            ) : !oddsResult ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Score projection appears here
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md">
                  Upload any clear screenshot showing team names and match odds. The system extracts the pricing, calculates implied probabilities, and outputs the likeliest scoreline.
                </p>
              </div>
            ) : !oddsResult.readable ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Match details were not readable
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md">
                  {oddsResult.analysis ||
                    'Try a sharper screenshot showing both club names and their decimal, fractional, or American odds.'}
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Match & headline score */}
                <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {[oddsResult.competition, oddsResult.matchDate]
                        .filter(Boolean)
                        .join(' · ') || 'Extracted Match'}
                    </p>
                    <h3 className="mt-1 font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 leading-tight flex flex-wrap items-center gap-2.5">
                      <ClubShield name={oddsResult.homeTeam} size="sm" />
                      <span>{oddsResult.homeTeam}</span>
                      <span className="text-slate-400 text-xl font-normal">vs</span>
                      <ClubShield name={oddsResult.awayTeam} size="sm" />
                      <span>{oddsResult.awayTeam}</span>
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-medium text-[#0F7A4A] dark:text-emerald-400">
                      {isOddsUnlocked ? (
                        <span>{oddsResult.recommendedPick}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
                          <Lock className="w-3 h-3" />
                          <span>Best Bet:</span>
                          <span aria-hidden="true" className="blur-[4px] select-none pointer-events-none">
                            {oddsResult.recommendedPick}
                          </span>
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{oddsResult.confidence} confidence</span>
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Projected Full-Time</p>
                    <p className="font-[family-name:var(--font-display)] text-5xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none mt-1">
                      {oddsResult.predictedHomeGoals} – {oddsResult.predictedAwayGoals}
                    </p>
                  </div>
                </div>

                {/* Detected odds & implied probability */}
                <div className="grid grid-cols-3 gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
                      <ClubShield name={oddsResult.homeTeam} size="xs" hideFallback />
                      <span className="truncate">{oddsResult.homeTeam}</span>
                    </p>
                    <p className="mt-1 font-[family-name:var(--font-mono)] text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {oddsResult.impliedProbabilities.homePct}%
                    </p>
                    <p className="text-xs font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums">
                      Odds: {oddsResult.detectedOdds.homeWin || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Draw</p>
                    <p className="mt-1 font-[family-name:var(--font-mono)] text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {oddsResult.impliedProbabilities.drawPct}%
                    </p>
                    <p className="text-xs font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums">
                      Odds: {oddsResult.detectedOdds.draw || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
                      <ClubShield name={oddsResult.awayTeam} size="xs" hideFallback />
                      <span className="truncate">{oddsResult.awayTeam}</span>
                    </p>
                    <p className="mt-1 font-[family-name:var(--font-mono)] text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {oddsResult.impliedProbabilities.awayPct}%
                    </p>
                    <p className="text-xs font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums">
                      Odds: {oddsResult.detectedOdds.awayWin || '—'}
                    </p>
                  </div>
                </div>

                {(oddsResult.detectedOdds.overUnder ||
                  oddsResult.detectedOdds.btts ||
                  typeof oddsResult.bookmakerMarginPct === 'number' ||
                  typeof oddsResult.latencyMs === 'number') && (
                  <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    {oddsResult.detectedOdds.overUnder && (
                      <span className="font-[family-name:var(--font-mono)] tabular-nums">
                        Over/Under: {oddsResult.detectedOdds.overUnder}
                      </span>
                    )}
                    {oddsResult.detectedOdds.btts && (
                      <span className="font-[family-name:var(--font-mono)] tabular-nums">
                        BTTS: {oddsResult.detectedOdds.btts}
                      </span>
                    )}
                    {typeof oddsResult.bookmakerMarginPct === 'number' && (
                      <span className="font-[family-name:var(--font-mono)] tabular-nums text-[#0F7A4A] dark:text-emerald-400">
                        Vig removed (margin {oddsResult.bookmakerMarginPct.toFixed(1)}%)
                      </span>
                    )}
                    {typeof oddsResult.latencyMs === 'number' && (
                      <span className="font-[family-name:var(--font-mono)] tabular-nums text-slate-500 dark:text-slate-400">
                        {(oddsResult.latencyMs / 1000).toFixed(1)}s
                      </span>
                    )}
                  </div>
                )}

                {/* Locked / Unlocked Best Bet, Summary & Alternative Scorelines */}
                <AnalysisUnlockGate
                  unlocked={isOddsUnlocked}
                  homeTeam={oddsResult.homeTeam}
                  awayTeam={oddsResult.awayTeam}
                  matchDate={oddsDateKey}
                  onUnlocked={(reference) => {
                    saveMatchUnlock(oddsUnlockKey, reference);
                    setOddsUnlockNonce((n) => n + 1);
                  }}
                >
                  <div className="space-y-5">
                    <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/60 rounded-md flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400">
                        Best Bet
                      </span>
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {oddsResult.recommendedPick}
                      </span>
                    </div>

                    {/* Analysis prose */}
                    <div>
                      <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                        Projection Summary
                      </h4>
                      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {oddsResult.analysis}
                      </p>
                    </div>

                    {/* Alternative scores */}
                    {oddsResult.alternativeScores.length > 0 && (
                      <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                        <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
                          Alternative Scorelines
                        </h4>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {oddsResult.alternativeScores.slice(0, 3).map((alt, idx) => (
                            <div
                              key={`${alt.score}-${idx}`}
                              className="py-2 flex items-baseline gap-4 text-sm"
                            >
                              <span className="font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums w-14 shrink-0">
                                {alt.score}
                              </span>
                              <span className="text-slate-600 dark:text-slate-400">{alt.rationale}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </AnalysisUnlockGate>

                {/* Direct cross-link to H2H history + Share */}
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Projections are analytical estimates, not guaranteed outcomes.
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void handleCopyOdds()}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      {copiedOdds ? (
                        <Check className="w-3.5 h-3.5 text-[#0F7A4A] dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedOdds ? 'Copied' : 'Copy'}
                    </button>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(buildOddsShareText(oddsResult))}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-[#0F7A4A] dark:hover:text-emerald-400"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={openH2HFromOdds}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400 hover:text-[#0B613A] dark:hover:text-emerald-300 whitespace-nowrap cursor-pointer"
                    >
                      Check {oddsResult.homeTeam} vs {oddsResult.awayTeam} history
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Affiliate Sportsbook Buttons + 18+ notice */}
                <AffiliateButtons />
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'history' ? (
        <div className="space-y-6">
          {/* Search bar */}
          <form
            onSubmit={handleHistorySubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_120px_auto] gap-3 items-end">
              <div>
                <label
                  htmlFor="history-team"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Team Name
                </label>
                <input
                  id="history-team"
                  type="text"
                  required
                  maxLength={60}
                  value={teamQuery}
                  onChange={(e) => setTeamQuery(e.target.value)}
                  placeholder="e.g. Arsenal"
                  className="w-full px-3 py-2 min-h-[42px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
                />
              </div>
              <div>
                <label
                  htmlFor="history-opponent"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Opponent (optional H2H)
                </label>
                <input
                  id="history-opponent"
                  type="text"
                  maxLength={60}
                  value={opponentQuery}
                  onChange={(e) => setOpponentQuery(e.target.value)}
                  placeholder="e.g. Liverpool"
                  className="w-full px-3 py-2 min-h-[42px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
                />
              </div>
              <div>
                <label
                  htmlFor="history-limit"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Matches
                </label>
                <select
                  id="history-limit"
                  value={matchLimit}
                  onChange={(e) => setMatchLimit(Number(e.target.value))}
                  className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
                >
                  <option value={5}>Last 5</option>
                  <option value={8}>Last 8</option>
                  <option value={10}>Last 10</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={loadingHistory}
                className="px-5 py-2.5 min-h-[42px] inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
              >
                {loadingHistory ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Searching...
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    Fetch History
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Quick clubs:</span>
              {QUICK_CLUBS.map((club) => (
                <button
                  key={club}
                  type="button"
                  onClick={() => {
                    setTeamQuery(club);
                    setOpponentQuery('');
                    void runHistoryLookup(club, '', matchLimit);
                  }}
                  className="px-2.5 py-1 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ClubShield name={club} size="xs" hideFallback />
                  <span>{club}</span>
                </button>
              ))}
            </div>

            {historyError && (
              <p role="alert" className="text-xs text-red-700 dark:text-red-400 font-medium">
                {historyError}
              </p>
            )}
          </form>

          {/* Results */}
          {loadingHistory ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-14 text-center">
              <Loader2 className="w-6 h-6 mx-auto text-[#0F7A4A] dark:text-emerald-400 animate-spin" />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Retrieving verified match results
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Searching recent completed fixtures and scores.
              </p>
            </div>
          ) : historyResult ? (
            <div className="space-y-6">
              {/* Record summary strip */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
                  <div className="max-w-2xl">
                    <h3 className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-2.5">
                      <ClubShield name={historyResult.team} size="sm" />
                      <span>{historyResult.team}</span>
                      {historyResult.opponent && (
                        <>
                          <span className="text-slate-400 text-xl font-normal">vs</span>
                          <ClubShield name={historyResult.opponent} size="sm" />
                          <span>{historyResult.opponent}</span>
                        </>
                      )}
                    </h3>
                    <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {historyResult.summary}
                    </p>
                    {(historyResult.dataSource || typeof historyResult.latencyMs === 'number') && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-[family-name:var(--font-mono)] tabular-nums">
                        {[
                          historyResult.dataSource,
                          typeof historyResult.latencyMs === 'number'
                            ? historyResult.cached
                              ? 'Cached'
                              : `${(historyResult.latencyMs / 1000).toFixed(1)}s`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-5 grid grid-cols-2 sm:grid-cols-5 gap-4">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Wins</p>
                    <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-[#0F7A4A] dark:text-emerald-400 tabular-nums">
                      {historyResult.record.wins}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Draws</p>
                    <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                      {historyResult.record.draws}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Losses</p>
                    <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-red-700 dark:text-red-400 tabular-nums">
                      {historyResult.record.losses}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Goals For</p>
                    <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {historyResult.record.goalsFor}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Goals Against</p>
                    <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {historyResult.record.goalsAgainst}
                    </p>
                  </div>
                </div>
              </div>

              {/* Recent matches table */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Recent Matches ({historyResult.recentMatches.length})
                  </h4>
                </div>
                {historyResult.recentMatches.length === 0 ? (
                  <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400">
                    No recent completed matches found for this team.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-3 pl-5 pr-3">Date</th>
                          <th className="py-3 px-3 hidden sm:table-cell">Competition</th>
                          <th className="py-3 px-3">Match</th>
                          <th className="py-3 px-3 text-center">Score</th>
                          <th className="py-3 pl-3 pr-5 text-right">Result</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {historyResult.recentMatches.map((m, idx) => (
                          <tr key={`${m.date}-${m.homeTeam}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-3 pl-5 pr-3 text-xs font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                              {m.date}
                            </td>
                            <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                              {m.competition}
                            </td>
                            <td className="py-3 px-3 font-medium text-slate-900 dark:text-slate-100">
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                <ClubShield name={m.homeTeam} size="xs" hideFallback />
                                <span>{m.homeTeam}</span>
                                <span className="text-slate-400 font-normal text-xs">vs</span>
                                <ClubShield name={m.awayTeam} size="xs" hideFallback />
                                <span>{m.awayTeam}</span>
                              </span>
                            </td>
                            <td className="py-3 px-3 text-center font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                              {m.score}
                            </td>
                            <td className="py-3 pl-3 pr-5 text-right text-xs font-semibold">
                              <span
                                className={
                                  m.outcome === 'W'
                                    ? 'text-[#0F7A4A] dark:text-emerald-400'
                                    : m.outcome === 'L'
                                      ? 'text-red-700 dark:text-red-400'
                                      : 'text-slate-600 dark:text-slate-400'
                                }
                              >
                                {m.outcome === 'W'
                                  ? 'Win'
                                  : m.outcome === 'L'
                                    ? 'Loss'
                                    : 'Draw'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Head-to-head table if present */}
              {historyResult.headToHead.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Head-to-Head Meetings ({historyResult.headToHead.length})
                    </h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-3 pl-5 pr-3">Date</th>
                          <th className="py-3 px-3 hidden sm:table-cell">Competition</th>
                          <th className="py-3 px-3">Match</th>
                          <th className="py-3 pl-3 pr-5 text-right">Score</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {historyResult.headToHead.map((h, idx) => (
                          <tr key={`${h.date}-${h.homeTeam}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-3 pl-5 pr-3 text-xs font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                              {h.date}
                            </td>
                            <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                              {h.competition}
                            </td>
                            <td className="py-3 px-3 font-medium text-slate-900 dark:text-slate-100">
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                <ClubShield name={h.homeTeam} size="xs" hideFallback />
                                <span>{h.homeTeam}</span>
                                <span className="text-slate-400 font-normal text-xs">vs</span>
                                <ClubShield name={h.awayTeam} size="xs" hideFallback />
                                <span>{h.awayTeam}</span>
                              </span>
                            </td>
                            <td className="py-3 pl-3 pr-5 text-right font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                              {h.score}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Grounded sources */}
              {historyResult.sources?.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-600 dark:text-slate-300">Sources:</span>
                  {historyResult.sources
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
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Search any club worldwide
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Enter any club above—or add an opponent for head-to-head results—to pull verified recent scores, goals record, and form.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {!user ? (
            <div className="px-6 py-14 text-center space-y-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Sign in to view your saved AI slips</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Every performance prediction and odds screenshot analysis you run is saved privately to your account so you can revisit it anytime.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] cursor-pointer"
              >
                Sign In with Google
              </button>
            </div>
          ) : aiHistoryLoading ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Loading your saved AI predictions...</div>
          ) : aiHistory.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-1.5">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">No saved AI slips yet</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Run a Performance Predictor or Odds Image analysis and it will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {aiHistory.map((item) => {
                const shareText = `Alpha Odds AI Prediction\n${item.homeTeam} vs ${item.awayTeam}\nProjected Score: ${item.predictedHome}-${item.predictedAway}\nPick: ${item.recommendedPick} (${item.confidence} confidence)`;
                return (
                  <div key={item.id} className="p-5 flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0 flex-1">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {item.kind === 'odds' ? 'Odds Screenshot' : 'Performance Predictor'}
                        {item.competition ? ` · ${item.competition}` : ''}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <ClubShield name={item.homeTeam} size="xs" />
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.homeTeam} vs {item.awayTeam}
                        </span>
                        <ClubShield name={item.awayTeam} size="xs" />
                      </div>
                      <p className="text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400">
                        {item.recommendedPick} · {item.confidence} confidence
                      </p>
                      {item.summary && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 max-w-2xl">{item.summary}</p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                        {item.predictedHome} – {item.predictedAway}
                      </p>
                      <div className="flex items-center gap-2 text-xs">
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0F7A4A] dark:text-emerald-400 hover:underline font-medium"
                        >
                          WhatsApp
                        </a>
                        <button
                          type="button"
                          onClick={() => onDeleteAiHistory(item.id)}
                          aria-label={`Delete ${item.homeTeam} vs ${item.awayTeam}`}
                          className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
