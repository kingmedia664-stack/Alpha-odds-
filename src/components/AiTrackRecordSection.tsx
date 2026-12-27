import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, RefreshCw, Share2, Trash2 } from 'lucide-react';
import { ClubShield } from './ClubShield';
import { formatKickoff, formatResultLabel } from '../lib/scoring';
import type { AiTrackRecordItem, DailyAiPick } from '../types';

interface AiTrackRecordSectionProps {
  records: AiTrackRecordItem[];
  recordsLoading: boolean;
  isAdmin: boolean;
  onLogDailyPick: (pick: DailyAiPick) => Promise<void>;
  onAutoGradeRecords: () => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
  onPredictScore: (homeTeam: string, awayTeam: string) => void;
  onNotify?: (message: string) => void;
}

function AccuracyRing({ pct, hasData }: { pct: number; hasData: boolean }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const offset = hasData ? circumference - (Math.max(0, Math.min(100, pct)) / 100) * circumference : circumference;

  return (
    <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
      <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          className="stroke-slate-200 dark:stroke-slate-700"
          strokeWidth="5"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          className="stroke-[#0F7A4A] dark:stroke-emerald-400 transition-[stroke-dashoffset] duration-500"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute font-[family-name:var(--font-display)] text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
        {hasData ? `${pct}%` : '—'}
      </span>
    </div>
  );
}

export function AiTrackRecordSection({
  records,
  recordsLoading,
  isAdmin,
  onLogDailyPick,
  onAutoGradeRecords,
  onDeleteRecord,
  onPredictScore,
  onNotify,
}: AiTrackRecordSectionProps) {
  const [dailyPick, setDailyPick] = useState<DailyAiPick | null>(null);
  const [pickLoading, setPickLoading] = useState(true);
  const [pickError, setPickError] = useState('');
  const [logging, setLogging] = useState(false);
  const [grading, setGrading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [recordFilter, setRecordFilter] = useState<'all' | 'graded' | 'pending'>('all');
  const autoCheckedRef = useRef(false);

  useEffect(() => {
    let active = true;
    setPickLoading(true);
    setPickError('');
    fetch('/api/pick-of-the-day')
      .then(async (r) => {
        if (!r.ok) throw new Error('Unavailable');
        return (await r.json()) as { pick?: DailyAiPick };
      })
      .then((d) => {
        if (!active) return;
        setDailyPick(d.pick || null);
      })
      .catch(() => {
        if (!active) return;
        setPickError('Today’s free AI spotlight is refreshing. Check back in a moment.');
      })
      .finally(() => {
        if (active) setPickLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Automatically check finished results once per mount for admin when pending picks are >2h15m past kickoff
  useEffect(() => {
    if (!isAdmin || recordsLoading || autoCheckedRef.current) return;
    const cutoff = Date.now() - 135 * 60 * 1000;
    const hasOverduePending = records.some((r) => {
      if (r.status !== 'pending') return false;
      const ts = Date.parse(r.kickoffAt);
      return Number.isFinite(ts) && ts <= cutoff;
    });
    if (!hasOverduePending) return;
    autoCheckedRef.current = true;
    setGrading(true);
    void onAutoGradeRecords().finally(() => setGrading(false));
  }, [isAdmin, records, recordsLoading, onAutoGradeRecords]);

  const graded = records.filter((r) => r.status === 'graded');
  const gradedWithScores = graded.filter(
    (r) => typeof r.actualHome === 'number' && typeof r.actualAway === 'number',
  );
  const exactHits = graded.filter((r) => r.resultType === 'exact').length;
  const correctOutcomes = graded.filter(
    (r) => r.resultType === 'exact' || r.resultType === 'diff' || r.resultType === 'outcome',
  ).length;
  const accuracyPct = graded.length > 0 ? Math.round((correctOutcomes / graded.length) * 100) : 0;

  const bttsHits = gradedWithScores.filter((r) => {
    const predBtts = r.predictedHome > 0 && r.predictedAway > 0;
    const actualBtts = (r.actualHome || 0) > 0 && (r.actualAway || 0) > 0;
    return predBtts === actualBtts;
  }).length;
  const bttsPct =
    gradedWithScores.length > 0 ? Math.round((bttsHits / gradedWithScores.length) * 100) : 0;

  const ou25Hits = gradedWithScores.filter((r) => {
    const predOver = r.predictedHome + r.predictedAway >= 3;
    const actualOver = (r.actualHome || 0) + (r.actualAway || 0) >= 3;
    return predOver === actualOver;
  }).length;
  const ou25Pct =
    gradedWithScores.length > 0 ? Math.round((ou25Hits / gradedWithScores.length) * 100) : 0;

  const sortedGraded = [...graded].sort((a, b) => Date.parse(b.kickoffAt) - Date.parse(a.kickoffAt));
  let currentStreak = 0;
  for (const item of sortedGraded) {
    if (item.resultType === 'exact' || item.resultType === 'diff' || item.resultType === 'outcome') {
      currentStreak += 1;
    } else {
      break;
    }
  }

  const alreadyLogged = Boolean(dailyPick && records.some((r) => r.id === dailyPick.fixtureId));

  const visibleRecords = records.filter((r) => {
    if (recordFilter === 'graded') return r.status === 'graded';
    if (recordFilter === 'pending') return r.status === 'pending';
    return true;
  });

  const handleLog = async () => {
    if (!dailyPick) return;
    setLogging(true);
    try {
      await onLogDailyPick(dailyPick);
    } finally {
      setLogging(false);
    }
  };

  const handleGrade = async () => {
    setGrading(true);
    try {
      await onAutoGradeRecords();
    } finally {
      setGrading(false);
    }
  };

  const handleSharePick = async () => {
    if (!dailyPick) return;
    const shareText = [
      `Alpha Odds · Free AI Pick of the Day (${dailyPick.dateKey})`,
      `${dailyPick.homeTeam} vs ${dailyPick.awayTeam} (${dailyPick.competition})`,
      `Predicted Score: ${dailyPick.predictedHomeGoals}–${dailyPick.predictedAwayGoals} · ${dailyPick.recommendedPick}`,
      `Win/Draw/Away: ${dailyPick.probabilities.homePct}% / ${dailyPick.probabilities.drawPct}% / ${dailyPick.probabilities.awayPct}%`,
      dailyPick.summary,
    ].join('\n');

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Alpha Odds: ${dailyPick.homeTeam} vs ${dailyPick.awayTeam}`,
          text: shareText,
          url: window.location.origin,
        });
        return;
      } catch {
        // Fallback to clipboard copy if user dismissed or browser denied
      }
    }

    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      onNotify?.('Pick copied — paste anywhere to share.');
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      onNotify?.('Could not copy automatically. Try selecting the prediction text.');
    }
  };

  return (
    <section id="track-record" className="scroll-mt-20 pb-16 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Free Pick of the Day &amp; AI Track Record
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            One unlocked AI projection every day so anyone can preview the analysis before upgrading to VIP, VVIP, or VVVIP.
          </p>
        </div>
        {isAdmin && records.some((r) => r.status === 'pending') && (
          <button
            type="button"
            onClick={() => void handleGrade()}
            disabled={grading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${grading ? 'animate-spin' : ''}`} />
            {grading ? 'Checking Scores...' : 'Auto-Grade Finished'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-6 items-start">
        {/* Free Daily AI Pick Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3 bg-[#0F7A4A] text-white flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold">Unlocked Today · Free AI Spotlight</span>
            <span className="font-[family-name:var(--font-mono)] opacity-90 tabular-nums">
              {dailyPick?.dateKey || new Date().toISOString().slice(0, 10)}
            </span>
          </div>

          {pickLoading ? (
            <div className="p-6 space-y-4">
              <div className="h-4 w-48 rounded-sm ao-skeleton" />
              <div className="h-8 w-72 rounded-sm ao-skeleton" />
              <div className="h-14 w-full rounded-sm ao-skeleton" />
              <div className="h-2 w-full rounded-full ao-skeleton" />
            </div>
          ) : !dailyPick ? (
            <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              {pickError || 'No upcoming spotlight fixture found right now.'}
            </div>
          ) : (
            <div className="p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="space-y-1.5 min-w-0">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {dailyPick.competition} · {dailyPick.stadium} · {formatKickoff(dailyPick.kickoffAt)}
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <ClubShield name={dailyPick.homeTeam} size="sm" />
                    <h3 className="font-[family-name:var(--font-display)] text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 leading-none">
                      {dailyPick.homeTeam} <span className="text-slate-400 font-normal text-xl">vs</span>{' '}
                      {dailyPick.awayTeam}
                    </h3>
                    <ClubShield name={dailyPick.awayTeam} size="sm" />
                  </div>
                  <p className="text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400">
                    {dailyPick.recommendedPick} · {dailyPick.confidence} confidence
                  </p>
                </div>

                <div className="text-left sm:text-right shrink-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">AI Projected Score</p>
                  <p className="font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none mt-1">
                    {dailyPick.predictedHomeGoals} – {dailyPick.predictedAwayGoals}
                  </p>
                </div>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{dailyPick.summary}</p>

              {/* Probability split */}
              <div className="space-y-1.5">
                <div className="grid grid-cols-3 text-xs font-[family-name:var(--font-mono)] tabular-nums">
                  <span className="text-[#0F7A4A] dark:text-emerald-400 font-semibold">Home {dailyPick.probabilities.homePct}%</span>
                  <span className="text-center text-slate-600 dark:text-slate-400">Draw {dailyPick.probabilities.drawPct}%</span>
                  <span className="text-right text-slate-900 dark:text-slate-200 font-semibold">Away {dailyPick.probabilities.awayPct}%</span>
                </div>
                <div className="h-2 rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                  <div className="h-full bg-[#0F7A4A] dark:bg-emerald-500" style={{ width: `${dailyPick.probabilities.homePct}%` }} />
                  <div className="h-full bg-slate-400 dark:bg-slate-500" style={{ width: `${dailyPick.probabilities.drawPct}%` }} />
                  <div className="h-full bg-slate-800 dark:bg-slate-300" style={{ width: `${dailyPick.probabilities.awayPct}%` }} />
                </div>
              </div>

              {dailyPick.keyFactors.length > 0 && (
                <ol className="space-y-2 text-xs text-slate-600 dark:text-slate-400 pt-1">
                  {dailyPick.keyFactors.map((f, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <span className="font-[family-name:var(--font-mono)] font-semibold text-[#0F7A4A] dark:text-emerald-400 shrink-0 tabular-nums">
                        0{i + 1}.
                      </span>
                      <span className="leading-relaxed">{f}</span>
                    </li>
                  ))}
                </ol>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => onPredictScore(dailyPick.homeTeam, dailyPick.awayTeam)}
                  className="px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-md hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Open Full Breakdown
                </button>
                <button
                  type="button"
                  onClick={() => void handleSharePick()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#0F7A4A] dark:text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Share Pick'}
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={alreadyLogged || logging}
                    onClick={() => void handleLog()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-[#0F7A4A] dark:text-emerald-300 bg-[#ECFDF5] dark:bg-emerald-950/60 border border-[#0F7A4A]/25 dark:border-emerald-500/40 rounded-md hover:bg-[#D1FAE5] dark:hover:bg-emerald-950 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {alreadyLogged ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Logged
                      </>
                    ) : logging ? (
                      'Saving...'
                    ) : (
                      'Log to Track Record'
                    )}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Public Verified Track Record */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm overflow-hidden">
          <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="p-4 text-center flex flex-col justify-center gap-1">
              <AccuracyRing pct={accuracyPct} hasData={graded.length > 0} />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">1X2 Hit Rate</p>
            </div>
            <div className="p-4 text-center flex flex-col justify-center">
              <p className="font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                {exactHits}
              </p>
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">Exact Scores</p>
            </div>
            <div className="p-4 text-center flex flex-col justify-center">
              <p className="font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                {records.length}
              </p>
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">Tracked Picks</p>
            </div>
          </div>

          <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 divide-x divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
            <div className="px-3 py-2.5 text-center">
              <p className="font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {gradedWithScores.length > 0 ? `${bttsPct}%` : '—'}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                BTTS Accuracy
              </p>
            </div>
            <div className="px-3 py-2.5 text-center">
              <p className="font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {gradedWithScores.length > 0 ? `${ou25Pct}%` : '—'}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                O/U 2.5 Accuracy
              </p>
            </div>
            <div className="px-3 py-2.5 text-center">
              <p className="font-[family-name:var(--font-mono)] text-sm font-bold text-[#0F7A4A] dark:text-emerald-400 tabular-nums">
                {graded.length > 0 ? `${currentStreak}W` : '—'}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Active Streak
              </p>
            </div>
          </div>

          {records.length > 0 && (
            <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-950/30">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Filter history</span>
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/60 dark:bg-slate-800 rounded-sm">
                {(['all', 'graded', 'pending'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setRecordFilter(f)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-sm capitalize transition-colors cursor-pointer ${
                      recordFilter === f
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          )}

          {recordsLoading ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="h-3 w-36 rounded-sm ao-skeleton" />
                    <div className="h-2.5 w-24 rounded-sm ao-skeleton" />
                  </div>
                  <div className="h-3 w-12 rounded-sm ao-skeleton" />
                </div>
              ))}
            </div>
          ) : visibleRecords.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-1.5">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {records.length === 0 ? 'Track record ready to log' : `No ${recordFilter} picks yet`}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {records.length === 0
                  ? isAdmin
                    ? 'Click “Log to Track Record” on the Pick of the Day to start building public accuracy stats.'
                    : 'Verified AI picks and graded full-time outcomes will appear here automatically after kickoff.'
                  : 'Switch filter above to view all logged AI picks.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
              {visibleRecords.slice(0, 20).map((rec) => (
                <div key={rec.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {rec.homeTeam} vs {rec.awayTeam}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-[family-name:var(--font-mono)] tabular-nums">
                      {rec.competition} · AI {rec.predictedHome}–{rec.predictedAway}
                      {rec.status === 'graded' && typeof rec.actualHome === 'number'
                        ? ` · FT ${rec.actualHome}–${rec.actualAway}`
                        : ` · ${formatKickoff(rec.kickoffAt)}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-semibold ${
                        rec.resultType === 'exact'
                          ? 'text-[#0F7A4A] dark:text-emerald-400'
                          : rec.resultType === 'diff' || rec.resultType === 'outcome'
                            ? 'text-amber-700 dark:text-amber-400'
                            : rec.resultType === 'miss'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {rec.status === 'graded' ? formatResultLabel(rec.resultType) : 'Pending'}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void onDeleteRecord(rec.id)}
                        aria-label={`Remove ${rec.homeTeam} vs ${rec.awayTeam}`}
                        className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
