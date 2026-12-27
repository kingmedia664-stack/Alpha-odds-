import { useCallback, useEffect, useState } from 'react';
import type { Fixture } from '../types';

export interface MatchReminder {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoffAt: string;
  notified?: boolean;
}

const STORAGE_KEY = 'alpha_odds_match_reminders';
const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const STALE_AFTER_MS = 3 * 60 * 60 * 1000;

function loadReminders(): Record<string, MatchReminder> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const now = Date.now();
    const cleaned: Record<string, MatchReminder> = {};
    for (const [id, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const item = val as Partial<MatchReminder>;
      if (typeof item.kickoffAt !== 'string' || !item.homeTeam || !item.awayTeam) continue;
      const ts = Date.parse(item.kickoffAt);
      if (Number.isFinite(ts) && now - ts < STALE_AFTER_MS) {
        cleaned[id] = {
          fixtureId: id,
          homeTeam: item.homeTeam,
          awayTeam: item.awayTeam,
          competition: item.competition || 'Football',
          kickoffAt: item.kickoffAt,
          notified: Boolean(item.notified),
        };
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function persistReminders(next: Record<string, MatchReminder>) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function useMatchReminders(
  onReminderDue?: (reminder: MatchReminder, minutesLeft: number) => void,
) {
  const [reminders, setReminders] = useState<Record<string, MatchReminder>>(loadReminders);

  // Periodically check active reminders and fire browser + in-app alert 15 min before kickoff
  useEffect(() => {
    const checkDue = () => {
      const now = Date.now();
      let changed = false;
      const dueList: Array<{ reminder: MatchReminder; minutesLeft: number }> = [];

      setReminders((prev) => {
        const next: Record<string, MatchReminder> = {};
        for (const [id, rem] of Object.entries(prev)) {
          const ts = Date.parse(rem.kickoffAt);
          if (!Number.isFinite(ts) || now - ts > STALE_AFTER_MS) {
            changed = true;
            continue;
          }
          const diff = ts - now;
          if (!rem.notified && diff <= FIFTEEN_MIN_MS && diff > -5 * 60 * 1000) {
            const updated = { ...rem, notified: true };
            next[id] = updated;
            changed = true;
            dueList.push({
              reminder: updated,
              minutesLeft: Math.max(0, Math.round(diff / 60_000)),
            });
          } else {
            next[id] = rem;
          }
        }
        if (!changed) return prev;
        persistReminders(next);
        return next;
      });

      if (dueList.length > 0) {
        for (const { reminder, minutesLeft } of dueList) {
          const body =
            minutesLeft > 0
              ? `Kicks off in ${minutesLeft} min (${reminder.competition}).`
              : `Kickoff is starting now (${reminder.competition}).`;
          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              const notif = new Notification(`${reminder.homeTeam} vs ${reminder.awayTeam}`, {
                body,
                icon: '/icon.svg',
                tag: `alpha-odds-kickoff-${reminder.fixtureId}`,
              });
              notif.onclick = () => {
                window.focus();
                document.getElementById('fixtures')?.scrollIntoView({ behavior: 'smooth' });
                notif.close();
              };
            } catch {
              // Ignore Notification constructor errors in restricted contexts
            }
          }
          if (onReminderDue) {
            onReminderDue(reminder, minutesLeft);
          }
        }
      }
    };

    checkDue();
    const timer = window.setInterval(checkDue, 15_000);
    return () => window.clearInterval(timer);
  }, [onReminderDue]);

  const isReminded = useCallback(
    (fixtureId: string) => Boolean(reminders[fixtureId]),
    [reminders],
  );

  const toggleReminder = useCallback(
    async (fixture: Fixture): Promise<{ enabled: boolean; message: string }> => {
      if (reminders[fixture.id]) {
        setReminders((prev) => {
          const next = { ...prev };
          delete next[fixture.id];
          persistReminders(next);
          return next;
        });
        return {
          enabled: false,
          message: `Reminder removed for ${fixture.homeTeam} vs ${fixture.awayTeam}.`,
        };
      }

      const kickoffTs = Date.parse(fixture.kickoffAt);
      if (!Number.isFinite(kickoffTs) || kickoffTs <= Date.now()) {
        return {
          enabled: false,
          message: 'This match has already started or finished.',
        };
      }

      let permissionState: NotificationPermission | 'unsupported' = 'unsupported';
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'default') {
          try {
            permissionState = await Notification.requestPermission();
          } catch {
            permissionState = 'denied';
          }
        } else {
          permissionState = Notification.permission;
        }
      }

      const entry: MatchReminder = {
        fixtureId: fixture.id,
        homeTeam: fixture.homeTeam,
        awayTeam: fixture.awayTeam,
        competition: fixture.competition,
        kickoffAt: fixture.kickoffAt,
        notified: false,
      };

      setReminders((prev) => {
        const next = { ...prev, [fixture.id]: entry };
        persistReminders(next);
        return next;
      });

      const minutesUntil = Math.round((kickoffTs - Date.now()) / 60_000);
      if (minutesUntil <= 15) {
        return {
          enabled: true,
          message: `Kickoff is in ${Math.max(1, minutesUntil)} min — reminder active for ${fixture.homeTeam} vs ${fixture.awayTeam}.`,
        };
      }

      if (permissionState === 'granted') {
        return {
          enabled: true,
          message: `Reminder set! You'll be notified 15 min before ${fixture.homeTeam} vs ${fixture.awayTeam}.`,
        };
      }

      return {
        enabled: true,
        message: `In-app reminder set for 15 min before ${fixture.homeTeam} vs ${fixture.awayTeam}.`,
      };
    },
    [reminders],
  );

  return {
    reminders,
    reminderCount: Object.keys(reminders).length,
    isReminded,
    toggleReminder,
  };
}
