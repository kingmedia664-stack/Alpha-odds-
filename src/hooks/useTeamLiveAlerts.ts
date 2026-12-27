import { useCallback, useEffect, useRef, useState } from 'react';
import type { Fixture, LiveMatch, Prediction, TeamDirectoryEntry } from '../types';
import { normalizeTeamName } from './useFavoriteTeams';

const PREF_KEY = 'alpha_odds_team_alerts_enabled_v1';
const SENT_KEY = 'alpha_odds_team_alerts_sent_v1';

function loadSentSet(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.sessionStorage.getItem(SENT_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

function saveSentSet(set: Set<string>) {
  try {
    window.sessionStorage.setItem(SENT_KEY, JSON.stringify(Array.from(set).slice(-120)));
  } catch {
    // ignore quota errors
  }
}

function dispatchAlert(
  title: string,
  body: string,
  tag: string,
  onInApp?: (message: string) => void,
) {
  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      const n = new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        tag,
      });
      n.onclick = () => {
        window.focus();
        n.close();
      };
      return;
    } catch {
      // Fallback to in-app toast
    }
  }
  onInApp?.(`${title}: ${body}`);
}

export function useTeamLiveAlerts(params: {
  followedTeams: TeamDirectoryEntry[];
  fixtures: Fixture[];
  predictions: Prediction[];
  onInAppAlert?: (message: string) => void;
}) {
  const { followedTeams, fixtures, predictions, onInAppAlert } = params;
  const [enabled, setEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(PREF_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const sentRef = useRef<Set<string>>(loadSentSet());

  const matchesFollowed = useCallback(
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

  const toggleAlerts = useCallback(async (): Promise<{ enabled: boolean; message: string }> => {
    if (enabled) {
      setEnabled(false);
      try {
        window.localStorage.setItem(PREF_KEY, 'false');
      } catch {
        // ignore
      }
      return { enabled: false, message: 'Team & kickoff alerts turned off.' };
    }

    let perm: NotificationPermission | 'unsupported' = 'unsupported';
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        try {
          perm = await Notification.requestPermission();
        } catch {
          perm = 'denied';
        }
      } else {
        perm = Notification.permission;
      }
    }

    setEnabled(true);
    try {
      window.localStorage.setItem(PREF_KEY, 'true');
    } catch {
      // ignore
    }

    if (perm === 'granted') {
      return {
        enabled: true,
        message: 'Browser alerts enabled for starred teams and unpicked kickoffs.',
      };
    }
    return {
      enabled: true,
      message: 'In-app alerts enabled for starred teams and unpicked kickoffs.',
    };
  }, [enabled]);

  // Trigger live goal / kickoff / FT alert when LiveCenterSection reports a starred team update
  const notifyMatchEvent = useCallback(
    (match: LiveMatch, kind: 'goal' | 'kickoff' | 'ft') => {
      if (!enabled) return;
      if (!matchesFollowed(match.homeTeam, match.awayTeam)) return;
      const key = `${kind}_${match.id}_${match.homeScore}_${match.awayScore}`;
      if (sentRef.current.has(key)) return;
      sentRef.current.add(key);
      saveSentSet(sentRef.current);

      const scoreStr = `${match.homeScore || '0'}–${match.awayScore || '0'}`;
      if (kind === 'goal') {
        dispatchAlert(
          `GOAL · ${match.homeTeam} ${scoreStr} ${match.awayTeam}`,
          `${match.leagueName} · ${match.statusDetail}`,
          key,
          onInAppAlert,
        );
      } else if (kind === 'kickoff') {
        dispatchAlert(
          `Kickoff · ${match.homeTeam} vs ${match.awayTeam}`,
          `${match.leagueName} match has started.`,
          key,
          onInAppAlert,
        );
      } else {
        dispatchAlert(
          `Full Time · ${match.homeTeam} ${scoreStr} ${match.awayTeam}`,
          `${match.leagueName} final result.`,
          key,
          onInAppAlert,
        );
      }
    },
    [enabled, matchesFollowed, onInAppAlert],
  );

  // Gentle reminder for unpicked matchday fixtures within 60 minutes of kickoff
  useEffect(() => {
    if (!enabled || fixtures.length === 0) return;
    const pickedIds = new Set(predictions.map((p) => p.fixtureId));

    const checkUpcoming = () => {
      const now = Date.now();
      for (const fix of fixtures) {
        if (fix.status !== 'scheduled' || pickedIds.has(fix.id)) continue;
        const ts = Date.parse(fix.kickoffAt);
        if (!Number.isFinite(ts)) continue;
        const diffMs = ts - now;
        if (diffMs > 0 && diffMs <= 60 * 60 * 1000) {
          const isStarred = matchesFollowed(fix.homeTeam, fix.awayTeam);
          const key = `unpicked_${fix.id}`;
          if (sentRef.current.has(key)) continue;
          sentRef.current.add(key);
          saveSentSet(sentRef.current);
          const mins = Math.max(1, Math.round(diffMs / 60_000));
          dispatchAlert(
            isStarred ? `Starred Match Soon` : `Unpicked Matchday Fixture`,
            `${fix.homeTeam} vs ${fix.awayTeam} kicks off in ${mins} min.`,
            key,
            onInAppAlert,
          );
          break;
        }
      }
    };

    checkUpcoming();
    const timer = window.setInterval(checkUpcoming, 60_000);
    return () => window.clearInterval(timer);
  }, [enabled, fixtures, predictions, matchesFollowed, onInAppAlert]);

  return {
    alertsEnabled: enabled,
    toggleAlerts,
    notifyMatchEvent,
  };
}
