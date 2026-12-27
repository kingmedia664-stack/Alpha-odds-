import { useState, useEffect } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { ClubShield } from './ClubShield';
import { MyPicksAnalyticsChart } from './MyPicksAnalyticsChart';
import { PredictionSlipModal } from './PredictionSlipModal';
import { formatKickoff, formatResultLabel } from '../lib/scoring';
import tunnelImg from '../assets/images/feature_matchday_tunnel_1798186480264.jpg';
import type { Fixture, LeaderboardEntry, Prediction, UserProfile } from '../types';

interface MyPicksSectionProps {
  userId?: string;
  profile: UserProfile | null;
  entry?: LeaderboardEntry;
  fixtures: Fixture[];
  predictions: Prediction[];
  onSignIn: () => void;
  onUpdateProfile: (displayName: string, favoriteClub: string) => Promise<void>;
  onDeletePrediction: (fixtureId: string) => Promise<void>;
}


export function MyPicksSection({
  userId,
  profile,
  entry,
  fixtures,
  predictions,
  onSignIn,
  onUpdateProfile,
  onDeletePrediction,
}: MyPicksSectionProps) {
  const [nameInput, setNameInput] = useState(profile?.displayName || '');
  const [clubInput, setClubInput] = useState(profile?.favoriteClub || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState('');
  const [slipModalOpen, setSlipModalOpen] = useState(false);

  useEffect(() => {
    setNameInput(profile?.displayName || '');
    setClubInput(profile?.favoriteClub || '');
  }, [profile?.displayName, profile?.favoriteClub]);

  const fixtureById = new Map(fixtures.map((f) => [f.id, f]));

  const settled = predictions.filter((p) => p.resultType !== 'pending');
  const hitCount = settled.filter((p) => p.pointsAwarded > 0).length;
  const hitRate = settled.length > 0 ? Math.round((hitCount / settled.length) * 100) : 0;

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) return;
    setSavingProfile(true);
    setProfileNotice('');
    try {
      await onUpdateProfile(nameInput.trim(), clubInput.trim());
      setProfileNotice('Profile saved.');
    } finally {
      setSavingProfile(false);
    }
  };

  if (!userId) {
    return (
      <section id="my-picks" className="scroll-mt-20 py-16 border-t border-slate-200 dark:border-slate-800">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-2 items-stretch">
          <div className="p-8 md:p-10 flex flex-col justify-center">
            <h2 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 tracking-tight text-balance">
              Track every call across the season
            </h2>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-md">
              Sign in with Google to save your matchday predictions, edit picks before kickoff, and track your exact-score accuracy from every league.
            </p>
            <div className="mt-6">
              <button
                type="button"
                onClick={onSignIn}
                className="px-5 py-2.5 min-h-[40px] text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          </div>
          <div className="relative min-h-[260px] bg-gradient-to-br from-slate-900 to-emerald-950">
            <img
              src={tunnelImg}
              alt="Concrete football stadium player tunnel opening onto a lit green pitch"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section id="my-picks" className="scroll-mt-20 py-16 border-t border-slate-200 dark:border-slate-800">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            My Picks &amp; Record
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Review submitted predictions, edit open picks before kickoff, and update your club badge name.
          </p>
        </div>
        {predictions.length > 0 && (
          <button
            type="button"
            onClick={() => setSlipModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] text-xs font-semibold text-white bg-[#0A7B48] hover:bg-[#08653B] dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Share / Download Slip
          </button>
        )}
      </div>

      {/* Summary metrics row */}
      <div className="grid grid-cols-2 md:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 mb-8">
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Points</p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {entry?.totalPoints ?? 0}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Exact Scores</p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-4xl font-bold text-[#0F7A4A] dark:text-emerald-400 tabular-nums">
            {entry?.exactScores ?? 0}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Saved Picks</p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {predictions.length}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Hit Rate</p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {settled.length > 0 ? `${hitRate}%` : '—'}
          </p>
        </div>
      </div>

      {/* Points trend chart & confidence calibration */}
      <MyPicksAnalyticsChart
        predictions={predictions}
        fixtures={fixtures}
        currentStreak={entry?.currentStreak ?? 0}
      />

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8 items-start">
        {/* Saved predictions list */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {predictions.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                No saved predictions yet
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Set your scorelines in the fixtures board above and press Save Pick.
              </p>
              <a
                href="#fixtures"
                className="inline-block mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors"
              >
                Browse Fixtures
              </a>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 pl-5 pr-3">Fixture</th>
                    <th className="py-3 px-3 hidden sm:table-cell">Kickoff</th>
                    <th className="py-3 px-3 text-center">Pick</th>
                    <th className="py-3 px-3">Result</th>
                    <th className="py-3 pl-3 pr-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {predictions.map((pred) => {
                    const fix = fixtureById.get(pred.fixtureId);
                    const canDelete = pred.resultType === 'pending' && fix?.status === 'scheduled';
                    return (
                      <tr key={pred.fixtureId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3.5 pl-5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                          {fix ? (
                            <span className="inline-flex items-center gap-2">
                              <ClubShield
                                name={fix.homeTeam}
                                short={fix.homeShort}
                                color={fix.homeColor}
                                size="xs"
                              />
                              <span>{fix.homeTeam}</span>
                              <span className="text-slate-400 font-normal text-xs">vs</span>
                              <ClubShield
                                name={fix.awayTeam}
                                short={fix.awayShort}
                                color={fix.awayColor}
                                size="xs"
                              />
                              <span>{fix.awayTeam}</span>
                            </span>
                          ) : (
                            pred.fixtureId
                          )}
                          {fix?.status === 'finished' && (
                            <span className="block text-xs font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                              Final {fix.homeScore ?? 0}–{fix.awayScore ?? 0}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-xs font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums hidden sm:table-cell">
                          {fix ? formatKickoff(fix.kickoffAt) : '—'}
                        </td>
                        <td className="py-3.5 px-3 text-center font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {pred.homeGoals}–{pred.awayGoals}
                        </td>
                        <td className="py-3.5 px-3 text-xs">
                          <span
                            className={`font-medium ${
                              pred.resultType === 'exact'
                                ? 'text-[#0F7A4A] dark:text-emerald-400'
                                : pred.resultType === 'diff' || pred.resultType === 'outcome'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {formatResultLabel(pred.resultType)}
                          </span>
                          {pred.resultType !== 'pending' && (
                            <span className="ml-1.5 font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums">
                              +{pred.pointsAwarded}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right">
                          {canDelete ? (
                            <button
                              type="button"
                              onClick={() => void onDeletePrediction(pred.fixtureId)}
                              aria-label={`Remove prediction for ${fix?.homeTeam || pred.fixtureId}`}
                              className="inline-flex items-center justify-center p-2 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 rounded-md hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500">Locked</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Profile settings card */}
        <form
          onSubmit={handleProfileSave}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Player Profile</h3>
          <div>
            <label
              htmlFor="player-display-name"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Display Name
            </label>
            <input
              id="player-display-name"
              type="text"
              value={nameInput}
              maxLength={40}
              required
              onChange={(e) => setNameInput(e.target.value)}
              className="w-full px-3 py-2 min-h-[40px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
            />
          </div>
          <div>
            <label
              htmlFor="player-favorite-club"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Favorite Club
            </label>
            <input
              id="player-favorite-club"
              type="text"
              value={clubInput}
              maxLength={40}
              placeholder="e.g. Arsenal"
              onChange={(e) => setClubInput(e.target.value)}
              className="w-full px-3 py-2 min-h-[40px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
            />
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="w-full py-2.5 min-h-[40px] text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-md hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {savingProfile ? 'Saving...' : 'Save Profile'}
          </button>
          {profileNotice && (
            <p className="text-xs text-[#0F7A4A] dark:text-emerald-400 font-medium">{profileNotice}</p>
          )}
        </form>
      </div>

      {slipModalOpen && (
        <PredictionSlipModal
          profile={profile}
          entry={entry}
          fixtures={fixtures}
          predictions={predictions}
          hitRate={hitRate}
          hasSettled={settled.length > 0}
          onClose={() => setSlipModalOpen(false)}
        />
      )}
    </section>
  );
}
