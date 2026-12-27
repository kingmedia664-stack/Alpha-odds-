import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Flame, RefreshCw, Users } from 'lucide-react';
import { ClubShield } from './ClubShield';
import { MiniLeaguesPanel } from './MiniLeaguesPanel';
import matchBallImg from '../assets/images/feature_match_ball_1798186481367.jpg';
import type { LeaderboardEntry } from '../types';

interface LeaderboardSectionProps {
  entries: LeaderboardEntry[];
  loading: boolean;
  currentUid?: string;
  user: User | null;
  displayName: string;
  onRefresh: () => void;
  onSignIn: () => void;
  onNotify: (text: string, tone?: 'ok' | 'err') => void;
}


export function LeaderboardSection({
  entries,
  loading,
  currentUid,
  user,
  displayName,
  onRefresh,
  onSignIn,
  onNotify,
}: LeaderboardSectionProps) {
  const [view, setView] = useState<'global' | 'mini'>(() => {
    if (typeof window === 'undefined') return 'global';
    return new URLSearchParams(window.location.search).has('league') ? 'mini' : 'global';
  });

  return (
    <section id="leaderboard" className="scroll-mt-20 py-16 border-t border-slate-200 dark:border-slate-800">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Season Leaderboard
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-xl">
            Compete on the global table or spin up a private mini-league with friends using an invite code.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setView('global')}
              className={`px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-md transition-all cursor-pointer ${
                view === 'global'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Global Table
            </button>
            <button
              type="button"
              onClick={() => setView('mini')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-md transition-all cursor-pointer ${
                view === 'mini'
                  ? 'bg-white dark:bg-slate-950 text-[#0A7B48] dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Mini-Leagues
            </button>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-8 items-start">
        {view === 'mini' ? (
          <MiniLeaguesPanel
            user={user}
            displayName={displayName}
            allEntries={entries}
            onSignIn={onSignIn}
            onNotify={onNotify}
          />
        ) : (
        /* Standings table */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {loading ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="px-5 py-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-5 h-4 rounded-sm ao-skeleton" />
                    <div className="w-36 h-4 rounded-sm ao-skeleton" />
                  </div>
                  <div className="w-24 h-4 rounded-sm ao-skeleton" />
                </div>
              ))}
            </div>
          ) : entries.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                The table is waiting for kickoff
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
                Sign in and submit your first matchday score prediction to claim a spot on the standings board.
              </p>
              {!currentUid && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="mt-5 px-5 py-2.5 min-h-[40px] text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors cursor-pointer"
                >
                  Join the Table
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 pl-5 pr-3 w-12">Pos</th>
                    <th className="py-3 px-3">Player</th>
                    <th className="py-3 px-3 hidden sm:table-cell">Club</th>
                    <th className="py-3 px-3 text-right">Exact</th>
                    <th className="py-3 px-3 text-right">Outcomes</th>
                    <th className="py-3 px-3 text-right hidden md:table-cell">Picks</th>
                    <th className="py-3 pl-3 pr-5 text-right">Pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {entries.map((entry, idx) => {
                    const isMe = entry.uid === currentUid;
                    return (
                      <tr
                        key={entry.uid}
                        className={`h-11 transition-colors ${
                          isMe ? 'bg-[#ECFDF5]/70 dark:bg-emerald-950/50' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 pl-5 pr-3 font-[family-name:var(--font-mono)] text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3 font-medium text-slate-900 dark:text-slate-100">
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <span>{entry.displayName}</span>
                            {(entry.currentStreak ?? 0) >= 3 && (
                              <span
                                title={`${entry.currentStreak} correct predictions in a row`}
                                aria-label={`${entry.currentStreak}-match winning streak`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-[family-name:var(--font-mono)] font-semibold tabular-nums bg-amber-100 text-amber-800 border border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                              >
                                <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>{entry.currentStreak}</span>
                              </span>
                            )}
                            {isMe && (
                              <span className="text-xs font-normal text-[#0F7A4A] dark:text-emerald-400">
                                You
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                          {entry.favoriteClub ? (
                            <span className="inline-flex items-center gap-2">
                              <ClubShield name={entry.favoriteClub} size="xs" hideFallback />
                              <span>{entry.favoriteClub}</span>
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-[family-name:var(--font-mono)] text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                          {entry.exactScores}
                        </td>
                        <td className="py-3 px-3 text-right font-[family-name:var(--font-mono)] text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                          {entry.correctOutcomes}
                        </td>
                        <td className="py-3 px-3 text-right font-[family-name:var(--font-mono)] text-xs text-slate-500 dark:text-slate-400 tabular-nums hidden md:table-cell">
                          {entry.predictionsCount}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right font-[family-name:var(--font-mono)] text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {entry.totalPoints}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        )}

        {/* Editorial matchday visual panel */}
        <aside className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="relative aspect-[4/3] bg-gradient-to-br from-slate-800 to-emerald-950">
            <img
              src={matchBallImg}
              alt="Stitched football resting on damp stadium turf beside a chalk line"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
          <div className="p-5">
            <h3 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900 dark:text-slate-100 leading-tight">
              Precision pays double
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Calling a 2–1 win when it finishes 2–1 earns five full points. Nailing the margin on a 3–2 finish still secures three points.
            </p>
            <dl className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-600 dark:text-slate-400">Exact scoreline</dt>
                <dd className="font-[family-name:var(--font-mono)] font-semibold text-[#0F7A4A] dark:text-emerald-400 tabular-nums">
                  5 pts
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-600 dark:text-slate-400">Outcome + goal diff</dt>
                <dd className="font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  3 pts
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-600 dark:text-slate-400">Correct outcome</dt>
                <dd className="font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  2 pts
                </dd>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <dt className="text-slate-600 dark:text-slate-400">3+ correct in a row</dt>
                <dd className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-[family-name:var(--font-mono)] font-semibold bg-amber-100 text-amber-800 border border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                  <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Streak</span>
                </dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </section>
  );
}
