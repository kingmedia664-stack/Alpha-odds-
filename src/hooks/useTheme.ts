import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark' | 'obsidian';

export interface ThemeOption {
  id: ThemeMode;
  label: string;
  description: string;
  canvasSwatch: string;
  accentSwatch: string;
  metaColor: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'light',
    label: 'Scoreboard Light',
    description: 'Crisp white rows, dark chrome',
    canvasSwatch: '#EEF1F2',
    accentSwatch: '#E11D48',
    metaColor: '#001E28',
  },
  {
    id: 'dark',
    label: 'Flash Night',
    description: 'Deep teal-navy scoreboard',
    canvasSwatch: '#001E28',
    accentSwatch: '#FF0046',
    metaColor: '#00141C',
  },
  {
    id: 'obsidian',
    label: 'Stadium Obsidian',
    description: 'Pure broadcast charcoal',
    canvasSwatch: '#0B1114',
    accentSwatch: '#FF0046',
    metaColor: '#05090B',
  },
];

const STORAGE_KEY = 'alpha_odds_theme';

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'obsidian') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (theme === 'dark' || theme === 'obsidian') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    const option = THEME_OPTIONS.find((opt) => opt.id === theme);
    if (metaTheme && option) {
      metaTheme.setAttribute('content', option.metaColor);
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) =>
      prev === 'light' ? 'dark' : prev === 'dark' ? 'obsidian' : 'light',
    );
  }, []);

  return { theme, setTheme, toggleTheme };
}
