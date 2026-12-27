import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, Copy, Flame, Loader2, LogOut, Plus, Share2, Trash2, Users } from 'lucide-react';
import { ClubShield } from './ClubShield';
import {
  createMiniLeague,
  deleteMiniLeague,
  fetchMyMiniLeagues,
  joinMiniLeagueByCode,
  leaveMiniLeague,
  sanitizeInviteCode,
} from '../lib/firestoreApi';
import type { LeaderboardEntry, MiniLeague } from '../types';

interface MiniLeaguesPanelProps {
  user: User | null;
  displayName: string;
  allEntries: LeaderboardEntry[];
  onSignIn: () => void;
  onNotify: (text: string, tone?: 'ok' | 'err') => void;
}

export function MiniLeaguesPanel({
  user,
  displayName,
  allEntries,
  onSignIn,
  onNotify,
}: MiniLeaguesPanelProps) {
  const [leagues, setLeagues] = useState<MiniLeague[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [newName, setNewName] = useState('');
  const [joinCode, setJoinCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    const raw = new URLSearchParams(window.location.search).get('league') || '';
    return sanitizeInviteCode(raw);
  });
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [busyActionId, setBusyActionId] = useState('');
  const [copiedCode, setCopiedCode] = useState('');
  const [formError, setFormError] = useState('');

  const loadLeagues = useCallback(async () => {
    if (!user) {
      setLeagues([]);
      setSelectedId('');
      return;
    }
    setLoading(true);
    try {
      const list = await fetchMyMiniLeagues(user.uid);
      setLeagues(list);
      setSelectedId((prev) =>
        prev && list.some((l) => l.id === prev) ? prev : list[0]?.id || '',
      );
    } catch {
      onNotify('Could not load your mini-leagues right now.', 'err');
    } finally {
      setLoading(false);
    }
  }, [onNotify, user]);

  useEffect(() => {
    void loadLeagues();
  }, [loadLeagues]);

  const activeLeague = leagues.find((l) => l.id === selectedId) || leagues[0] || null;

  const entryByUid = useMemo(
    () => new Map(allEntries.map((e) => [e.uid, e])),
    [allEntries],
  );

  const leagueStandings = useMemo(() => {
    if (!activeLeague) return [];
    return activeLeague.memberIds
      .map((uid) => {
        const existing = entryByUid.get(uid);
        if (existing) return { uid, entry: existing, isPending: false };
        const fallbackLabel =
          uid === user?.uid
            ? displayName || 'You'
            : uid === activeLeague.creatorId
              ? activeLeague.creatorName
              : `Player ${uid.slice(0, 5)}`;
        return {
          uid,
          entry: {
            uid,
            displayName: fallbackLabel,
            favoriteClub: '',
            totalPoints: 0,
            exactScores: 0,
            correctOutcomes: 0,
            predictionsCount: 0,
          } satisfies LeaderboardEntry,
          isPending: true,
        };
      })
      .sort((a, b) => {
        if (b.entry.totalPoints !== a.entry.totalPoints) {
          return b.entry.totalPoints - a.entry.totalPoints;
        }
        if (b.entry.exactScores !== a.entry.exactScores) {
          return b.entry.exactScores - a.entry.exactScores;
        }
        return a.entry.displayName.localeCompare(b.entry.displayName);
      });
  }, [activeLeague, displayName, entryByUid, user?.uid]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (newName.trim().length < 2) {
      setFormError('Enter a league name of at least 2 characters.');
      return;
    }
    setCreating(true);
    setFormError('');
    try {
      const created = await createMiniLeague(user, displayName, newName);
      setLeagues((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedId(created.id);
      setNewName('');
      onNotify(`Created "${created.name}" · Invite code ${created.inviteCode}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create mini-league.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleaned = sanitizeInviteCode(joinCode);
    if (cleaned.length < 6) {
      setFormError('Enter a valid 6-character invite code.');
      return;
    }
    setJoining(true);
    setFormError('');
    try {
      const joined = await joinMiniLeagueByCode(user, cleaned);
      setLeagues((prev) => {
        const exists = prev.some((l) => l.id === joined.id);
        const next = exists
          ? prev.map((l) => (l.id === joined.id ? joined : l))
          : [...prev, joined];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
      setSelectedId(joined.id);
      setJoinCode('');
      onNotify(`Joined "${joined.name}"!`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to join mini-league.');
    } finally {
      setJoining(false);
    }
  };

  const handleCopyInvite = async (league: MiniLeague, asLink: boolean) => {
    const shareUrl = `${window.location.origin}/?league=${encodeURIComponent(league.inviteCode)}#leaderboard`;
    const text = asLink
      ? `Join my Alpha Odds mini-league "${league.name}" with code ${league.inviteCode}: ${shareUrl}`
      : league.inviteCode;
    try {
      if (asLink && typeof navigator.share === 'function') {
        await navigator.share({
          title: `Join ${league.name} on Alpha Odds`,
          text: `Use invite code ${league.inviteCode} to compete in ${league.name}.`,
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopiedCode(asLink ? `link:${league.id}` : league.id);
      onNotify(asLink ? 'Invite link copied.' : `Invite code ${league.inviteCode} copied.`);
      window.setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      onNotify(`Share code: ${league.inviteCode}`);
    }
  };

  const handleLeaveOrDelete = async (league: MiniLeague) => {
    if (!user) return;
    const isCreator = league.creatorId === user.uid;
    setBusyActionId(league.id);
    try {
      if (isCreator) {
        await deleteMiniLeague(league.id);
        onNotify(`Deleted "${league.name}".`);
      } else {
        await leaveMiniLeague(user, league.id);
        onNotify(`Left "${league.name}".`);
      }
      setLeagues((prev) => {
        const next = prev.filter((l) => l.id !== league.id);
        if (selectedId === league.id) {
          setSelectedId(next[0]?.id || '');
        }
        return next;
      });
    } catch {
      onNotify(isCreator ? 'Could not delete league.' : 'Could not leave league.', 'err');
    } finally {
      setBusyActionId('');
    }
  };

  if (!user) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center space-y-3">
        <div className="w-10 h-10 mx-auto rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-[#0A7B48] dark:text-emerald-400 flex items-center justify-center">
          <Users className="w-5 h-5" />
        </div>
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Compete in private friend mini-leagues
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Sign in with Google to create a private table, generate a 6-character invite code, and track who calls the sharpest scores among your friends.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-2 px-5 py-2.5 min-h-[40px] text-sm font-semibold text-white bg-[#0A7B48] rounded-md hover:bg-[#08653B] transition-colors cursor-pointer"
        >
          Sign in to Create or Join
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Create & Join side-by-side controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <form
          onSubmit={handleCreate}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Create Private League
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              We&apos;ll generate a unique invite code for your group.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newName}
              maxLength={40}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Accra Weekend Crew"
              aria-label="New mini-league name"
              className="flex-1 min-w-0 px-3 py-2 min-h-[40px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0A7B48]/30 focus:border-[#0A7B48]"
            />
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#0A7B48] hover:bg-[#08653B] dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Create
            </button>
          </div>
        </form>

        <form
          onSubmit={handleJoin}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Join with Invite Code
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Paste a friend&apos;s 6-character code to enter their table.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={joinCode}
              maxLength={10}
              onChange={(e) => setJoinCode(sanitizeInviteCode(e.target.value))}
              placeholder="e.g. AO8K2P"
              aria-label="Mini-league invite code"
              className="flex-1 min-w-0 px-3 py-2 min-h-[40px] text-sm font-[family-name:var(--font-mono)] tracking-widest uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0A7B48]/30 focus:border-[#0A7B48]"
            />
            <button
              type="submit"
              disabled={joining}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {joining ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              Join
            </button>
          </div>
        </form>
      </div>

      {formError && (
        <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
          {formError}
        </p>
      )}

      {/* Joined mini-leagues list & standings */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center">
          <Loader2 className="w-5 h-5 mx-auto text-[#0A7B48] dark:text-emerald-400 animate-spin" />
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Loading your mini-leagues...</p>
        </div>
      ) : leagues.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            No mini-leagues joined yet
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Create your first private league above or paste a friend&apos;s invite code.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {/* Selector tabs */}
          {leagues.length > 1 && (
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center gap-2 overflow-x-auto">
              {leagues.map((lg) => (
                <button
                  key={lg.id}
                  type="button"
                  onClick={() => setSelectedId(lg.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeLeague?.id === lg.id
                      ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  {lg.name} ({lg.memberIds.length})
                </button>
              ))}
            </div>
          )}

          {activeLeague && (
            <>
              {/* Active league header & share bar */}
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {activeLeague.name}
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {activeLeague.memberIds.length} member{activeLeague.memberIds.length === 1 ? '' : 's'}
                    <span aria-hidden="true"> · </span>
                    Code:{' '}
                    <span className="font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tracking-wider">
                      {activeLeague.inviteCode}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyInvite(activeLeague, false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {copiedCode === activeLeague.id ? (
                      <Check className="w-3.5 h-3.5 text-[#0A7B48] dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy Code
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyInvite(activeLeague, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-[#0A7B48] dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/70 rounded-md hover:bg-emerald-100 dark:hover:bg-emerald-950 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    Share Invite
                  </button>
                  <button
                    type="button"
                    disabled={busyActionId === activeLeague.id}
                    onClick={() => void handleLeaveOrDelete(activeLeague)}
                    aria-label={activeLeague.creatorId === user.uid ? 'Delete mini-league' : 'Leave mini-league'}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 rounded-md hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {activeLeague.creatorId === user.uid ? (
                      <Trash2 className="w-3.5 h-3.5" />
                    ) : (
                      <LogOut className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {activeLeague.creatorId === user.uid ? 'Delete' : 'Leave'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Filtered mini-league standings */}
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 pl-5 pr-3 w-12">Pos</th>
                      <th className="py-3 px-3">Player</th>
                      <th className="py-3 px-3 hidden sm:table-cell">Club</th>
                      <th className="py-3 px-3 text-right">Exact</th>
                      <th className="py-3 px-3 text-right">Picks</th>
                      <th className="py-3 pl-3 pr-5 text-right">Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {leagueStandings.map(({ uid, entry, isPending }, idx) => {
                      const isMe = uid === user.uid;
                      return (
                        <tr
                          key={uid}
                          className={`h-11 ${
                            isMe
                              ? 'bg-[#ECFDF5]/70 dark:bg-emerald-950/50'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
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
                                <span className="text-xs font-normal text-[#0A7B48] dark:text-emerald-400">
                                  You
                                </span>
                              )}
                              {uid === activeLeague.creatorId && (
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                  Host
                                </span>
                              )}
                            </span>
                            {isPending && (
                              <span className="block text-[10px] font-normal text-slate-400 dark:text-slate-500">
                                Waiting for settled picks
                              </span>
                            )}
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
                          <td className="py-3 px-3 text-right font-[family-name:var(--font-mono)] text-xs text-slate-500 dark:text-slate-400 tabular-nums">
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
            </>
          )}
        </div>
      )}
    </div>
  );
}
