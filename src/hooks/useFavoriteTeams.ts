import { useCallback, useEffect, useState } from 'react';
import type { TeamDirectoryEntry } from '../types';

export const FOLLOWED_TEAMS_KEY = 'alpha_odds_followed_teams';

function loadFollowedTeams(): TeamDirectoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FOLLOWED_TEAMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (t): t is TeamDirectoryEntry =>
          Boolean(t && typeof t === 'object' && 'id' in t && 'name' in t && 'leagueCode' in t),
      )
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function normalizeTeamName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(fc|cf|afc|sc|ac|as|ssc|ud|cd|rc|sv|bv|rb|1\.)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function useFavoriteTeams(seedClubName?: string) {
  const [followedTeams, setFollowedTeams] = useState<TeamDirectoryEntry[]>(loadFollowedTeams);

  const persist = useCallback((next: TeamDirectoryEntry[]) => {
    try {
      window.localStorage.setItem(FOLLOWED_TEAMS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  // Optionally include a user's saved profile favoriteClub if they have no pinned teams yet
  useEffect(() => {
    const club = (seedClubName || '').trim();
    if (!club || club.length < 2) return;
    setFollowedTeams((prev) => {
      if (prev.length > 0) return prev;
      const seeded: TeamDirectoryEntry[] = [
        {
          id: `club_${normalizeTeamName(club) || club.toLowerCase().slice(0, 12)}`,
          name: club.slice(0, 40),
          shortName: club.slice(0, 4).toUpperCase(),
          leagueCode: 'profile',
          leagueName: 'Favorite Club',
          logo: '',
        },
      ];
      persist(seeded);
      return seeded;
    });
  }, [persist, seedClubName]);

  const toggleFollow = useCallback(
    (team: TeamDirectoryEntry) => {
      setFollowedTeams((prev) => {
        const targetKey = normalizeTeamName(team.name);
        const exists = prev.some(
          (t) =>
            (t.id === team.id && t.leagueCode === team.leagueCode) ||
            (targetKey.length >= 3 && normalizeTeamName(t.name) === targetKey),
        );
        const next = exists
          ? prev.filter(
              (t) =>
                !(
                  (t.id === team.id && t.leagueCode === team.leagueCode) ||
                  (targetKey.length >= 3 && normalizeTeamName(t.name) === targetKey)
                ),
            )
          : [team, ...prev].slice(0, 12);
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const isFollowing = useCallback(
    (id: string, leagueCode: string, teamName?: string) => {
      const targetKey = teamName ? normalizeTeamName(teamName) : '';
      return followedTeams.some(
        (t) =>
          (t.id === id && t.leagueCode === leagueCode) ||
          (targetKey.length >= 3 && normalizeTeamName(t.name) === targetKey),
      );
    },
    [followedTeams],
  );

  const matchesFollowedTeam = useCallback(
    (homeTeam: string, awayTeam: string) => {
      if (followedTeams.length === 0) return false;
      const hKey = normalizeTeamName(homeTeam);
      const aKey = normalizeTeamName(awayTeam);
      return followedTeams.some((t) => {
        const fKey = normalizeTeamName(t.name);
        if (fKey.length < 3) return false;
        return (
          (hKey && (hKey.includes(fKey) || fKey.includes(hKey))) ||
          (aKey && (aKey.includes(fKey) || fKey.includes(aKey)))
        );
      });
    },
    [followedTeams],
  );

  return {
    followedTeams,
    toggleFollow,
    isFollowing,
    matchesFollowedTeam,
  };
}
