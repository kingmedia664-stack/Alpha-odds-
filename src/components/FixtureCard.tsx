import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, BarChart3, Bell, BellRing, Check, Minus, Plus, Star, Users } from 'lucide-react';
import { ClubShield } from './ClubShield';
import { FixtureH2hPanel } from './FixtureH2hPanel';
import { clampGoals, formatKickoff, formatResultLabel } from '../lib/scoring';
import type {
  AiTrackRecordItem,
  ConfidenceLevel,
  CrowdStats,
  DraftPick,
  Fixture,
  FixtureH2hStats,
  Prediction,
} from '../types';

interface FixtureCardProps {
  fixture: Fixture;
  draft: DraftPick;
  saved?: Prediction;
  crowdStats?: CrowdStats;
  aiPick?: AiTrackRecordItem;
  isPublishedInDb: boolean;
  isSignedIn: boolean;
  isSaving: boolean;
  hasReminder?: boolean;
  isHomeFollowed?: boolean;
  isAwayFollowed?: boolean;
  onToggleFollowTeam?: (name: string, shortName: string, competition: string) => void;
  onToggleReminder?: (fixture: Fixture) => void;
  onChipTap?: () => void;
  onDraftChange: (fixtureId: string, next: DraftPick) => void;
  onSave: (fixtureId: string) => void;
  onRequestSignIn: () => void;
  onViewHistory?: (homeTeam: string, awayTeam: string) => void;
  onPredictScore?: (homeTeam: string, awayTeam: string) => void;
}

const CONFIDENCE_OPTIONS: { value: ConfidenceLevel; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const QUICK_SCORES: Array<{ home: number; away: number; label: string }> = [
  { home: 1, away: 0, label: '1–0' },
  { home: 2, away: 0, label: '2–0' },
  { home: 2, away: 1, label: '2–1' },
  { home: 1, away: 1, label: '1–1' },
  { home: 2, away: 2, label: '2–2' },
  { home: 0, away: 1, label: '0–1' },
  { home: 1, away: 2, label: '1–2' },
  { home: 0, away: 2, label: '0–2' },
];

export function FixtureCard({
  fixture,
  draft,
  saved,
  crowdStats,
  aiPick,
  isPublishedInDb,
  isSignedIn,
  isSaving,
  hasReminder = false,
  isHomeFollowed = false,
  isAwayFollowed = false,
  onToggleFollowTeam,
  onToggleReminder,
  onChipTap,
  onDraftChange,
  onSave,
  onRequestSignIn,
  onViewHistory,
  onPredictScore,
}: FixtureCardProps) {
  const [pulsedChip, setPulsedChip] = useState<{ label: string; nonce: number } | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const [activeTab, setActiveTab] = useState<'predict' | 'h2h'>('predict');
  const [h2hStats, setH2hStats] = useState<FixtureH2hStats | null>(null);
  const [h2hLoading, setH2hLoading] = useState(false);
  const [h2hError, setH2hError] = useState('');
  const h2hAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
      if (h2hAbortRef.current) {
        h2hAbortRef.current.abort();
      }
    };
  }, []);

  const loadH2hStats = useCallback(async () => {
    if (h2hAbortRef.current) h2hAbortRef.current.abort();
    const controller = new AbortController();
    h2hAbortRef.current = controller;
    setH2hLoading(true);
    setH2hError('');
    try {
      const params = new URLSearchParams({
        homeTeam: fixture.homeTeam,
        awayTeam: fixture.awayTeam,
        competition: fixture.competition,
        fixtureId: fixture.id,
        homeForm: fixture.homeForm || '',
        awayForm: fixture.awayForm || '',
      });
      const resp = await fetch(`/api/fixture-h2h-stats?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error('Unable to load head-to-head statistics.');
      const data = (await resp.json()) as FixtureH2hStats;
      if (!controller.signal.aborted) {
        setH2hStats(data);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!controller.signal.aborted) {
        setH2hError('Could not load match statistics right now.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setH2hLoading(false);
      }
    }
  }, [fixture.awayForm, fixture.awayTeam, fixture.competition, fixture.homeForm, fixture.homeTeam, fixture.id]);

  const handleTabChange = (next: 'predict' | 'h2h') => {
    setActiveTab(next);
    if (next === 'h2h' && !h2hStats && !h2hLoading) {
      void loadH2hStats();
    }
  };

  const isFinished = fixture.status === 'finished';
  const isLive = fixture.status === 'live';
  const isLocked = isFinished || isLive;
  const canRemind =
    Boolean(onToggleReminder) &&
    !isLocked &&
    Number.isFinite(Date.parse(fixture.kickoffAt)) &&
    Date.parse(fixture.kickoffAt) > Date.now();

  const isDirty =
    !saved ||
    saved.homeGoals !== draft.homeGoals ||
    saved.awayGoals !== draft.awayGoals ||
    saved.confidence !== draft.confidence;

  const statusText = isFinished
    ? 'Full Time'
    : isLive
      ? 'In Play'
      : saved && !isDirty
        ? 'Saved'
        : 'Open';

  const resultColor =
    saved?.resultType === 'exact'
      ? 'text-[#0F7A4A] dark:text-emerald-400'
      : saved?.resultType === 'diff' || saved?.resultType === 'outcome'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-slate-600 dark:text-slate-400';

  const adjustHome = (delta: number) => {
    onDraftChange(fixture.id, {
      ...draft,
      homeGoals: clampGoals(draft.homeGoals + delta),
    });
  };

  const adjustAway = (delta: number) => {
    onDraftChange(fixture.id, {
      ...draft,
      awayGoals: clampGoals(draft.awayGoals + delta),
    });
  };

  const setConfidence = (confidence: ConfidenceLevel) => {
    onDraftChange(fixture.id, { ...draft, confidence });
  };

  return (
    <article className="bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md overflow-hidden hover:border-[#E11D48]/45 dark:hover:border-[#FF3366]/45 transition-colors">
      {/* Flashscore-style league header band */}
      <div className="px-4 py-2 bg-[var(--ao-band)] border-b border-[var(--ao-line)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ao-ink-subtle)]">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="font-bold uppercase tracking-wider text-[var(--ao-ink)] truncate">
            {fixture.competition}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate max-w-[140px]">{fixture.stadium}</span>
          <span aria-hidden="true">·</span>
          <span className="font-[family-name:var(--font-mono)] tabular-nums text-[var(--ao-ink-muted)]">
            {formatKickoff(fixture.kickoffAt)}
          </span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {canRemind && onToggleReminder && (
            <button
              type="button"
              onClick={() => onToggleReminder(fixture)}
              aria-pressed={hasReminder}
              aria-label={
                hasReminder
                  ? `Remove 15-minute kickoff reminder for ${fixture.homeTeam} vs ${fixture.awayTeam}`
                  : `Remind me 15 minutes before ${fixture.homeTeam} vs ${fixture.awayTeam} kicks off`
              }
              title={hasReminder ? '15-min reminder active (click to remove)' : 'Notify me 15 min before kickoff'}
              className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                hasReminder
                  ? 'text-[#E11D48] dark:text-[#FF3366]'
                  : 'text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)]'
              }`}
            >
              {hasReminder ? (
                <BellRing className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Bell className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{hasReminder ? '15m' : 'Alert'}</span>
            </button>
          )}
          {onPredictScore && (
            <button
              type="button"
              onClick={() => onPredictScore(fixture.homeTeam, fixture.awayTeam)}
              className="text-[#0F7A4A] dark:text-emerald-400 hover:underline font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              AI
            </button>
          )}
          {onViewHistory && (
            <button
              type="button"
              onClick={() => onViewHistory(fixture.homeTeam, fixture.awayTeam)}
              className="text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              H2H
            </button>
          )}
          <span
            className={`font-bold uppercase tracking-wide whitespace-nowrap ${
              statusText === 'Saved'
                ? 'text-[#0F7A4A] dark:text-emerald-400'
                : statusText === 'In Play'
                  ? 'text-[#E11D48] dark:text-[#FF3366]'
                  : 'text-[var(--ao-ink-subtle)]'
            }`}
          >
            {statusText}
          </span>
        </div>
      </div>

      {/* Card mode underline tabs */}
      <div
        role="tablist"
        aria-label={`${fixture.homeTeam} vs ${fixture.awayTeam} card sections`}
        className="px-4 flex items-center gap-4 border-b border-[var(--ao-line)] bg-[var(--ao-surface)]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'predict'}
          onClick={() => handleTabChange('predict')}
          className={`py-2 text-[11px] font-bold uppercase tracking-wide border-b-2 transition-colors cursor-pointer ${
            activeTab === 'predict'
              ? 'border-[#E11D48] dark:border-[#FF0046] text-[var(--ao-ink)]'
              : 'border-transparent text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)]'
          }`}
        >
          {isFinished ? 'Final Score' : 'Predict Score'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'h2h'}
          onClick={() => handleTabChange('h2h')}
          className={`inline-flex items-center gap-1.5 py-2 text-[11px] font-bold uppercase tracking-wide border-b-2 transition-colors cursor-pointer ${
            activeTab === 'h2h'
              ? 'border-[#E11D48] dark:border-[#FF0046] text-[var(--ao-ink)]'
              : 'border-transparent text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)]'
          }`}
        >
          <BarChart3 className="w-3 h-3 shrink-0" />
          <span>H2H &amp; Stats</span>
        </button>
      </div>

      <div className="px-4 pb-4">

      {activeTab === 'h2h' ? (
        <FixtureH2hPanel
          fixture={fixture}
          stats={h2hStats}
          loading={h2hLoading}
          error={h2hError}
          onRetry={() => void loadH2hStats()}
          onViewHistory={onViewHistory}
          onPredictScore={onPredictScore}
        />
      ) : (
        <>
          {/* Match row */}
          <div className="py-5 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-5">
        {/* Home club */}
        <div className="flex items-center md:justify-end gap-3.5 min-w-0">
          <div className="md:text-right min-w-0 order-2 md:order-1">
            <div className="flex items-center md:justify-end gap-1.5 min-w-0">
              {onToggleFollowTeam && (
                <button
                  type="button"
                  onClick={() => onToggleFollowTeam(fixture.homeTeam, fixture.homeShort, fixture.competition)}
                  aria-pressed={isHomeFollowed}
                  aria-label={isHomeFollowed ? `Unfollow ${fixture.homeTeam}` : `Follow ${fixture.homeTeam}`}
                  title={isHomeFollowed ? 'Following team' : 'Pin favorite team'}
                  className={`p-0.5 rounded transition-colors shrink-0 cursor-pointer order-2 md:order-1 ${
                    isHomeFollowed
                      ? 'text-amber-500 dark:text-amber-400'
                      : 'text-slate-300 dark:text-slate-600 hover:text-amber-500'
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${isHomeFollowed ? 'fill-current' : ''}`} />
                </button>
              )}
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate order-1 md:order-2">
                {fixture.homeTeam}
              </h3>
            </div>
            <p className="mt-0.5 text-xs font-[family-name:var(--font-mono)] tracking-widest text-slate-500 dark:text-slate-400 tabular-nums">
              {fixture.homeForm ? fixture.homeForm.split('').join(' ') : '—'}
            </p>
          </div>
          <div className="order-1 md:order-2">
            <ClubShield
              name={fixture.homeTeam}
              short={fixture.homeShort}
              color={fixture.homeColor}
              size="md"
            />
          </div>
        </div>

        {/* Center score picker or final score */}
        {isFinished ? (
          <div className="flex flex-col items-center justify-center px-4">
            <div className="flex items-center gap-4 font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
              <span>{fixture.homeScore ?? 0}</span>
              <span className="text-slate-300 dark:text-slate-600 text-2xl">–</span>
              <span>{fixture.awayScore ?? 0}</span>
            </div>
            {saved && (
              <p className={`mt-2 text-xs font-medium tabular-nums ${resultColor}`}>
                Your pick {saved.homeGoals}–{saved.awayGoals} · +{saved.pointsAwarded} pts (
                {formatResultLabel(saved.resultType)})
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => adjustHome(-1)}
                disabled={isLocked || draft.homeGoals <= 0}
                aria-label={`Decrease ${fixture.homeTeam} goals`}
                className="w-10 h-10 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span
                key={`home-${draft.homeGoals}-${pulsedChip?.nonce ?? 0}`}
                aria-label={`${fixture.homeTeam} predicted goals`}
                className={`w-10 text-center font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none select-none inline-block ${
                  pulsedChip ? 'ao-score-pop text-[#0A7B48] dark:text-emerald-400' : ''
                }`}
              >
                {draft.homeGoals}
              </span>
              <button
                type="button"
                onClick={() => adjustHome(1)}
                disabled={isLocked || draft.homeGoals >= 20}
                aria-label={`Increase ${fixture.homeTeam} goals`}
                className="w-10 h-10 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <span className="text-slate-300 dark:text-slate-600 font-semibold text-lg px-0.5 select-none">–</span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => adjustAway(-1)}
                disabled={isLocked || draft.awayGoals <= 0}
                aria-label={`Decrease ${fixture.awayTeam} goals`}
                className="w-10 h-10 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span
                key={`away-${draft.awayGoals}-${pulsedChip?.nonce ?? 0}`}
                aria-label={`${fixture.awayTeam} predicted goals`}
                className={`w-10 text-center font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none select-none inline-block ${
                  pulsedChip ? 'ao-score-pop text-[#0A7B48] dark:text-emerald-400' : ''
                }`}
              >
                {draft.awayGoals}
              </span>
              <button
                type="button"
                onClick={() => adjustAway(1)}
                disabled={isLocked || draft.awayGoals >= 20}
                aria-label={`Increase ${fixture.awayTeam} goals`}
                className="w-10 h-10 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Away club */}
        <div className="flex items-center gap-3.5 min-w-0">
          <ClubShield
            name={fixture.awayTeam}
            short={fixture.awayShort}
            color={fixture.awayColor}
            size="md"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {fixture.awayTeam}
              </h3>
              {onToggleFollowTeam && (
                <button
                  type="button"
                  onClick={() => onToggleFollowTeam(fixture.awayTeam, fixture.awayShort, fixture.competition)}
                  aria-pressed={isAwayFollowed}
                  aria-label={isAwayFollowed ? `Unfollow ${fixture.awayTeam}` : `Follow ${fixture.awayTeam}`}
                  title={isAwayFollowed ? 'Following team' : 'Pin favorite team'}
                  className={`p-0.5 rounded transition-colors shrink-0 cursor-pointer ${
                    isAwayFollowed
                      ? 'text-amber-500 dark:text-amber-400'
                      : 'text-slate-300 dark:text-slate-600 hover:text-amber-500'
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${isAwayFollowed ? 'fill-current' : ''}`} />
                </button>
              )}
            </div>
            <p className="mt-0.5 text-xs font-[family-name:var(--font-mono)] tracking-widest text-slate-500 dark:text-slate-400 tabular-nums">
              {fixture.awayForm ? fixture.awayForm.split('').join(' ') : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* Crowd prediction consensus bar */}
      {isPublishedInDb && (
        <div className="pb-3.5 space-y-1.5">
          {crowdStats && crowdStats.totalVotes > 0 ? (() => {
            const total = crowdStats.totalVotes;
            const homePct = Math.round((crowdStats.homeVotes / total) * 100);
            const drawPct = Math.round((crowdStats.drawVotes / total) * 100);
            const awayPct = Math.max(0, 100 - homePct - drawPct);

            // Detect real divergence between crowd majority (min 3 picks) and logged AI pick
            let valueAlert: { crowdLabel: string; crowdPct: number; aiLabel: string } | null = null;
            if (aiPick && total >= 3) {
              const crowdOutcome: 'home' | 'draw' | 'away' =
                crowdStats.homeVotes >= crowdStats.drawVotes && crowdStats.homeVotes >= crowdStats.awayVotes
                  ? 'home'
                  : crowdStats.awayVotes >= crowdStats.drawVotes
                    ? 'away'
                    : 'draw';
              const aiOutcome: 'home' | 'draw' | 'away' =
                aiPick.predictedHome > aiPick.predictedAway
                  ? 'home'
                  : aiPick.predictedAway > aiPick.predictedHome
                    ? 'away'
                    : 'draw';
              if (crowdOutcome !== aiOutcome) {
                const crowdLabel =
                  crowdOutcome === 'home'
                    ? fixture.homeShort
                    : crowdOutcome === 'away'
                      ? fixture.awayShort
                      : 'Draw';
                const crowdPct =
                  crowdOutcome === 'home' ? homePct : crowdOutcome === 'away' ? awayPct : drawPct;
                const aiLabel =
                  aiOutcome === 'home'
                    ? `${fixture.homeShort} (${aiPick.predictedHome}–${aiPick.predictedAway})`
                    : aiOutcome === 'away'
                      ? `${fixture.awayShort} (${aiPick.predictedHome}–${aiPick.predictedAway})`
                      : `Draw (${aiPick.predictedHome}–${aiPick.predictedAway})`;
                valueAlert = { crowdLabel, crowdPct, aiLabel };
              }
            }

            return (
              <>
                {valueAlert && (
                  <div
                    role="note"
                    className="mb-2 px-2.5 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Value Alert: Crowd vs AI
                    </span>
                    <span className="font-[family-name:var(--font-mono)] text-[10px] text-amber-900 dark:text-amber-200 tabular-nums">
                      Crowd {valueAlert.crowdLabel} {valueAlert.crowdPct}% · AI {valueAlert.aiLabel}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                    <Users className="w-3 h-3 text-[#0A7B48] dark:text-emerald-400" />
                    Crowd Consensus
                  </span>
                  <span className="font-[family-name:var(--font-mono)] tabular-nums text-[10px]">
                    {total} {total === 1 ? 'pick' : 'picks'}
                  </span>
                </div>
                <div
                  className="h-2 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800 gap-[1px]"
                  role="img"
                  aria-label={`Crowd picks: ${fixture.homeShort} ${homePct}%, Draw ${drawPct}%, ${fixture.awayShort} ${awayPct}%`}
                >
                  {homePct > 0 && (
                    <div
                      className="h-full bg-[#0A7B48] dark:bg-emerald-500 transition-[width] duration-300"
                      style={{ width: `${homePct}%` }}
                    />
                  )}
                  {drawPct > 0 && (
                    <div
                      className="h-full bg-slate-400 dark:bg-slate-500 transition-[width] duration-300"
                      style={{ width: `${drawPct}%` }}
                    />
                  )}
                  {awayPct > 0 && (
                    <div
                      className="h-full bg-blue-600 dark:bg-blue-400 transition-[width] duration-300"
                      style={{ width: `${awayPct}%` }}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between text-[10px] font-[family-name:var(--font-mono)] tabular-nums">
                  <span className="font-semibold text-[#0A7B48] dark:text-emerald-400">
                    {fixture.homeShort} {homePct}%
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Draw {drawPct}%
                  </span>
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    {fixture.awayShort} {awayPct}%
                  </span>
                </div>
              </>
            );
          })() : (
            <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Users className="w-3 h-3" />
                No crowd picks yet — be the first
              </span>
            </div>
          )}
        </div>
      )}

      {/* Quick-select score buttons for fast mobile tapping */}
      {!isLocked && (
        <div
          aria-label="Quick score presets"
          className="pb-4 flex items-center justify-start sm:justify-center gap-1.5 overflow-x-auto"
        >
          {QUICK_SCORES.map((preset) => {
            const active = draft.homeGoals === preset.home && draft.awayGoals === preset.away;
            const isPulsing = pulsedChip?.label === preset.label;
            return (
              <button
                key={isPulsing ? `${preset.label}-${pulsedChip.nonce}` : preset.label}
                type="button"
                aria-pressed={active}
                aria-label={`Set score to ${fixture.homeTeam} ${preset.home}, ${fixture.awayTeam} ${preset.away}`}
                onClick={() => {
                  onChipTap?.();
                  onDraftChange(fixture.id, {
                    ...draft,
                    homeGoals: preset.home,
                    awayGoals: preset.away,
                  });
                  setPulsedChip({ label: preset.label, nonce: Date.now() });
                  if (pulseTimerRef.current !== null) {
                    window.clearTimeout(pulseTimerRef.current);
                  }
                  pulseTimerRef.current = window.setTimeout(() => {
                    setPulsedChip(null);
                  }, 420);
                }}
                className={`min-h-[38px] min-w-[46px] px-2.5 py-1.5 rounded-md border font-[family-name:var(--font-mono)] text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 transition-all duration-150 active:scale-95 cursor-pointer ${
                  active
                    ? 'bg-[#0A7B48] dark:bg-emerald-600 border-[#0A7B48] dark:border-emerald-400 text-white ring-2 ring-[#0A7B48]/30 dark:ring-emerald-400/35 shadow-sm shadow-emerald-950/20'
                    : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                } ${isPulsing ? 'ao-chip-pulse' : ''}`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Action footer */}
      {!isFinished && (
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">Confidence</span>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
              {CONFIDENCE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setConfidence(opt.value)}
                  disabled={isLocked}
                  className={`px-3 py-1.5 min-h-[32px] text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    draft.confidence === opt.value
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            {!isSignedIn ? (
              <button
                type="button"
                onClick={onRequestSignIn}
                className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in to save
              </button>
            ) : !isPublishedInDb ? (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Awaiting matchday publish
              </span>
            ) : saved && !isDirty ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400 whitespace-nowrap">
                <Check className="w-4 h-4" />
                Pick saved
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onSave(fixture.id)}
                disabled={isSaving || isLocked}
                className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSaving ? 'Saving...' : saved ? 'Update Pick' : 'Save Pick'}
              </button>
            )}
          </div>
        </div>
      )}
        </>
      )}
      </div>
    </article>
  );
}
