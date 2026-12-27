import { useState, useRef, useEffect } from 'react';
import type { User } from 'firebase/auth';
import { Bell, BellRing, Check, LogOut, Menu, Palette, Volume2, VolumeX, X } from 'lucide-react';
import { getInitials } from '../lib/scoring';
import { PWAInstallButton } from './PWAInstallButton';
import { THEME_OPTIONS, type ThemeMode } from '../hooks/useTheme';
import type { UserNotification } from '../types';

interface HeaderProps {
  user: User | null;
  displayName: string;
  isAdmin: boolean;
  theme: ThemeMode;
  onSelectTheme: (theme: ThemeMode) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  alertsEnabled: boolean;
  onToggleAlerts: () => void;
  notifications: UserNotification[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  signingIn: boolean;
}

export function Header({
  user,
  displayName,
  isAdmin,
  theme,
  onSelectTheme,
  soundEnabled,
  onToggleSound,
  alertsEnabled,
  onToggleAlerts,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onSignIn,
  onSignOut,
  signingIn,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const themeRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
      if (themeRef.current && !themeRef.current.contains(event.target as Node)) {
        setThemeOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const navLinks = [
    { href: '#live', label: 'Scores' },
    { href: '#fixtures', label: 'Fixtures' },
    { href: '#ai-lab', label: 'AI Lab' },
    { href: '#plans', label: 'Plans' },
    { href: '#leaderboard', label: 'Standings' },
    ...(isAdmin ? [{ href: '#admin', label: 'Admin' }] : [{ href: '#my-picks', label: 'My Picks' }]),
  ];

  return (
    <header className="sticky top-0 z-40 bg-[var(--ao-chrome)] border-b border-white/10 text-white transition-colors">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-6">
        {/* Zone 1: Single crisp broadcast wordmark */}
        <a
          href="#top"
          className="font-[family-name:var(--font-display)] text-[22px] font-bold uppercase tracking-wide text-white whitespace-nowrap shrink-0 hover:text-white/90 transition-colors"
        >
          Alpha <span className="text-[#FF0046]">Odds</span>
        </a>

        {/* Zone 2: Single-line Flashscore-style navigation strip with crimson bottom indicator */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center h-full gap-1 text-[13px] font-semibold uppercase tracking-wide"
        >
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="h-full px-3 inline-flex items-center text-white/80 hover:text-white border-b-[3px] border-transparent hover:border-[#FF0046] transition-colors whitespace-nowrap shrink-0"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Sound, theme, install & account action */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleSound}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? 'Mute goal and prediction sounds' : 'Enable goal and prediction sounds'}
            title={soundEnabled ? 'Sound effects on (click to mute)' : 'Enable sound effects'}
            className={`w-9 h-9 flex items-center justify-center rounded-sm transition-colors shrink-0 cursor-pointer ${
              soundEnabled
                ? 'text-[#FF3366] bg-white/12 hover:bg-white/18'
                : 'text-white/75 hover:bg-white/10 hover:text-white'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              aria-label="Notifications and team alerts"
              aria-expanded={notifOpen}
              title="Notifications & team alerts"
              className="relative w-9 h-9 flex items-center justify-center rounded-sm text-white/75 hover:bg-white/10 hover:text-white transition-colors shrink-0 cursor-pointer"
            >
              {alertsEnabled ? (
                <BellRing className="w-4 h-4 text-emerald-400" />
              ) : (
                <Bell className="w-4 h-4" />
              )}
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-sm bg-[#FF0046] text-white text-[10px] font-bold flex items-center justify-center tabular-nums leading-none">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
            {notifOpen && (
              <div
                role="menu"
                aria-label="Notifications inbox"
                className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-sm shadow-xl overflow-hidden z-50 text-[var(--ao-ink)]"
              >
                <div className="px-3.5 py-2.5 border-b border-[var(--ao-line)] flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide">Alerts &amp; Inbox</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onToggleAlerts}
                      className={`px-2 py-1 text-[10px] font-bold uppercase tracking-wide rounded-sm border cursor-pointer transition-colors ${
                        alertsEnabled
                          ? 'bg-[#ECFDF5] dark:bg-emerald-950/60 border-[#0F7A4A]/30 text-[#0F7A4A] dark:text-emerald-400'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {alertsEnabled ? 'Team Alerts On' : 'Enable Alerts'}
                    </button>
                  </div>
                </div>

                {user && notifications.length > 0 && unreadCount > 0 && (
                  <div className="px-3.5 py-1.5 bg-slate-50/80 dark:bg-slate-950/40 border-b border-[var(--ao-line)] flex justify-end">
                    <button
                      type="button"
                      onClick={onMarkAllNotificationsRead}
                      className="text-[11px] font-semibold text-[#0F7A4A] dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>
                )}

                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--ao-line)]">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-6 text-center space-y-1">
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        No notifications yet
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {alertsEnabled
                          ? 'Starred-team goals, kickoffs, payment updates, and admin replies appear here.'
                          : 'Turn on Team Alerts above for live goal and kickoff alerts.'}
                      </p>
                    </div>
                  ) : (
                    notifications.slice(0, 15).map((n) => (
                      <div
                        key={n.id}
                        className={`px-3.5 py-2.5 text-xs space-y-1 ${
                          n.read ? 'opacity-70' : 'bg-[#ECFDF5]/40 dark:bg-emerald-950/25'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                            {n.title}
                          </p>
                          {!n.read && (
                            <button
                              type="button"
                              onClick={() => onMarkNotificationRead(n.id)}
                              className="text-[10px] font-bold text-[#0F7A4A] dark:text-emerald-400 shrink-0 cursor-pointer hover:underline"
                            >
                              Read
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          {n.message}
                        </p>
                        {n.linkHref && (
                          <a
                            href={n.linkHref}
                            onClick={() => {
                              setNotifOpen(false);
                              if (!n.read) onMarkNotificationRead(n.id);
                            }}
                            className="inline-block text-[11px] font-semibold text-[#0F7A4A] dark:text-emerald-400 hover:underline"
                          >
                            Open section →
                          </a>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="relative" ref={themeRef}>
            <button
              type="button"
              onClick={() => setThemeOpen((prev) => !prev)}
              aria-label="Choose theme"
              aria-expanded={themeOpen}
              title="Switch theme"
              className="w-9 h-9 flex items-center justify-center rounded-sm text-white/75 hover:bg-white/10 hover:text-white transition-colors shrink-0 cursor-pointer"
            >
              <Palette className="w-4 h-4" />
            </button>
            {themeOpen && (
              <div
                role="menu"
                aria-label="Color theme"
                className="absolute right-0 mt-2 w-56 bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md shadow-xl p-1.5 z-50 text-[var(--ao-ink)]"
              >
                <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ao-ink-subtle)]">
                  Display Theme
                </p>
                {THEME_OPTIONS.map((opt) => {
                  const active = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onSelectTheme(opt.id);
                        setThemeOpen(false);
                      }}
                      className={`w-full px-2.5 py-2 rounded-sm flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-100 dark:bg-white/10'
                          : 'hover:bg-slate-50 dark:hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className="w-5 h-5 rounded-sm border border-black/15 dark:border-white/20 flex items-center justify-center shrink-0"
                          style={{ backgroundColor: opt.canvasSwatch }}
                        >
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: opt.accentSwatch }}
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {opt.label}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {opt.description}
                          </p>
                        </div>
                      </div>
                      {active && (
                        <Check className="w-3.5 h-3.5 text-[#E11D48] dark:text-[#FF3366] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="hidden sm:flex">
            <PWAInstallButton />
          </div>

          {user ? (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-white/10 hover:bg-white/16 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-expanded={menuOpen}
              >
                <span className="w-6 h-6 rounded-sm bg-[#E11D48] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  {getInitials(displayName)}
                </span>
                <span className="max-w-[110px] truncate hidden sm:inline">{displayName}</span>
              </button>
              {menuOpen && (
                <div className="absolute right-0 mt-2 w-48 bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md shadow-xl py-1.5 text-[var(--ao-ink)]">
                  <div className="px-3.5 py-2 border-b border-[var(--ao-line)]">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {displayName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full px-3.5 py-2 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={signingIn}
              className="px-3.5 py-1.5 min-h-[36px] text-xs font-bold uppercase tracking-wide text-white bg-[#E11D48] rounded-sm hover:bg-[#BE123C] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {signingIn ? 'Signing in...' : 'Sign In'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden w-9 h-9 flex items-center justify-center text-white/85 rounded-sm hover:bg-white/10 cursor-pointer"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-white/10 bg-[#001720] px-4 py-2 flex flex-col"
        >
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="py-2.5 text-xs font-semibold uppercase tracking-wide text-white/85 hover:text-white border-b border-white/10 last:border-b-0"
            >
              {link.label}
            </a>
          ))}
          <div className="pt-2.5 pb-1">
            <PWAInstallButton />
          </div>
        </nav>
      )}
    </header>
  );
}
