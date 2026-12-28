import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BarChart3,
  ClipboardPaste,
  ImagePlus,
  Loader2,
  Lock,
  Plus,
  Trash2,
} from 'lucide-react';
import { PLANS } from '../config/plans';
import type { VirtualMatchRow, VirtualsAnalysisResult } from '../types';

interface InstantVirtualsLabPanelProps {
  user: User | null;
  hasVvvipAccess: boolean;
  passToken: string | null;
  onSignIn: () => void;
}

const STORAGE_KEY = 'alpha_odds_virtuals_history_v1';
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_FILE_BYTES = 7 * 1024 * 1024;
const MAX_ROWS = 150;

function makeId(): string {
  return `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function parsePastedVirtuals(raw: string): VirtualMatchRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const parsed: VirtualMatchRow[] = [];
  for (const line of lines) {
    // CSV format: round,home,away,homeScore,awayScore OR home,away,homeScore,awayScore
    if (line.includes(',')) {
      const parts = line.split(',').map((p) => p.trim());
      if (parts.length >= 5 && /^\d{1,2}$/.test(parts[3]) && /^\d{1,2}$/.test(parts[4])) {
        parsed.push({
          id: makeId(),
          round: parts[0].slice(0, 24),
          homeTeam: (parts[1] || 'Home').slice(0, 40),
          awayTeam: (parts[2] || 'Away').slice(0, 40),
          homeScore: Math.min(15, Number(parts[3])),
          awayScore: Math.min(15, Number(parts[4])),
        });
        continue;
      }
      if (parts.length >= 4 && /^\d{1,2}$/.test(parts[2]) && /^\d{1,2}$/.test(parts[3])) {
        parsed.push({
          id: makeId(),
          round: '',
          homeTeam: (parts[0] || 'Home').slice(0, 40),
          awayTeam: (parts[1] || 'Away').slice(0, 40),
          homeScore: Math.min(15, Number(parts[2])),
          awayScore: Math.min(15, Number(parts[3])),
        });
        continue;
      }
    }

    // Flexible score match: optional round prefix | Home 2-1 Away | Home vs Away 2:1
    let working = line;
    let round = '';
    const pipeMatch = working.match(/^([^|]{1,20})\|\s*(.+)$/);
    if (pipeMatch) {
      round = pipeMatch[1].trim().slice(0, 24);
      working = pipeMatch[2].trim();
    } else {
      const rPrefix = working.match(/^(R\d+|MD\d+|Round\s*\d+|#\d+)[\s:.-]+(.+)$/i);
      if (rPrefix) {
        round = rPrefix[1].trim().slice(0, 24);
        working = rPrefix[2].trim();
      }
    }

    // Pattern: TeamA 2 - 1 TeamB
    const inlineScore = working.match(/^([A-Za-z0-9 .'-]{2,36}?)\s+(\d{1,2})\s*[-:]\s*(\d{1,2})\s+([A-Za-z0-9 .'-]{2,36})$/);
    if (inlineScore) {
      parsed.push({
        id: makeId(),
        round,
        homeTeam: inlineScore[1].trim().slice(0, 40),
        homeScore: Math.min(15, Number(inlineScore[2])),
        awayScore: Math.min(15, Number(inlineScore[3])),
        awayTeam: inlineScore[4].trim().slice(0, 40),
      });
      continue;
    }

    // Pattern: TeamA vs TeamB | 2 - 1 (or trailing score)
    const vsScore = working.match(/^([A-Za-z0-9 .'-]{2,36}?)\s+(?:vs?\.?|-)\s+([A-Za-z0-9 .'-]{2,36}?)\s*[\s|]+\s*(\d{1,2})\s*[-:]\s*(\d{1,2})$/i);
    if (vsScore) {
      parsed.push({
        id: makeId(),
        round,
        homeTeam: vsScore[1].trim().slice(0, 40),
        awayTeam: vsScore[2].trim().slice(0, 40),
        homeScore: Math.min(15, Number(vsScore[3])),
        awayScore: Math.min(15, Number(vsScore[4])),
      });
      continue;
    }

    // Score only fallback: e.g. "2-1" or "0:0"
    const scoreOnly = working.match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);
    if (scoreOnly) {
      parsed.push({
        id: makeId(),
        round,
        homeTeam: 'Home',
        awayTeam: 'Away',
        homeScore: Math.min(15, Number(scoreOnly[1])),
        awayScore: Math.min(15, Number(scoreOnly[2])),
      });
    }
  }
  return parsed.slice(0, MAX_ROWS);
}

export function InstantVirtualsLabPanel({
  user,
  hasVvvipAccess,
  passToken,
  onSignIn,
}: InstantVirtualsLabPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [matches, setMatches] = useState<VirtualMatchRow[]>([]);
  const [sourceApp, setSourceApp] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [userNote, setUserNote] = useState('');
  const [manualRound, setManualRound] = useState('');
  const [manualHome, setManualHome] = useState('');
  const [manualAway, setManualAway] = useState('');
  const [manualHomeScore, setManualHomeScore] = useState('1');
  const [manualAwayScore, setManualAwayScore] = useState('1');

  const [extracting, setExtracting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<VirtualsAnalysisResult | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { sourceApp?: string; matches?: VirtualMatchRow[] };
        if (Array.isArray(parsed.matches)) setMatches(parsed.matches.slice(0, MAX_ROWS));
        if (typeof parsed.sourceApp === 'string') setSourceApp(parsed.sourceApp.slice(0, 40));
      }
    } catch {
      // ignore invalid localStorage data
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ sourceApp, matches: matches.slice(0, MAX_ROWS) }),
      );
    } catch {
      // ignore quota errors
    }
  }, [matches, sourceApp]);

  const buildAuthHeaders = async () => {
    if (!user) throw new Error('Please sign in first.');
    const idToken = await user.getIdToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    };
    if (passToken) headers['x-alpha-pass'] = passToken;
    return headers;
  };

  const handleScreenshotSelected = async (file?: File | null) => {
    if (!file) return;
    setError('');
    setNotice('');
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Upload a PNG, JPEG, WebP, or GIF screenshot.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Screenshot is too large (max 7 MB).');
      return;
    }

    setExtracting(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const headers = await buildAuthHeaders();
      const resp = await fetch('/api/ai/virtuals-extract', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: file.type,
        }),
      });
      const data = (await resp.json()) as {
        readable?: boolean;
        sourceApp?: string;
        matches?: Array<Omit<VirtualMatchRow, 'id'>>;
        latencyMs?: number;
        error?: string;
      };
      if (!resp.ok) {
        setError(data.error || 'Could not read screenshot.');
        return;
      }
      if (!data.readable || !Array.isArray(data.matches) || data.matches.length === 0) {
        setError('No clear completed virtual match scores found in that image.');
        return;
      }
      const imported: VirtualMatchRow[] = data.matches.map((m) => ({
        id: makeId(),
        round: m.round || '',
        homeTeam: m.homeTeam || 'Home',
        awayTeam: m.awayTeam || 'Away',
        homeScore: Number(m.homeScore) || 0,
        awayScore: Number(m.awayScore) || 0,
      }));
      setMatches((prev) => [...imported, ...prev].slice(0, MAX_ROWS));
      if (data.sourceApp && !sourceApp) setSourceApp(data.sourceApp);
      setResult(null);
      setNotice(
        `Imported ${imported.length} result${imported.length === 1 ? '' : 's'} from screenshot${
          typeof data.latencyMs === 'number' ? ` in ${(data.latencyMs / 1000).toFixed(1)}s` : ''
        }.`,
      );
    } catch {
      setError('Failed to extract virtual results. Please try again.');
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImportPaste = () => {
    setError('');
    setNotice('');
    const parsed = parsePastedVirtuals(pasteText);
    if (parsed.length === 0) {
      setError('No match scores detected. Try lines like "Arsenal 2-1 Chelsea" or "R12,Home,Away,2,0".');
      return;
    }
    setMatches((prev) => [...parsed, ...prev].slice(0, MAX_ROWS));
    setPasteText('');
    setResult(null);
    setNotice(`Added ${parsed.length} pasted result${parsed.length === 1 ? '' : 's'}.`);
  };

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const hs = Math.max(0, Math.min(15, Math.round(Number(manualHomeScore) || 0)));
    const as = Math.max(0, Math.min(15, Math.round(Number(manualAwayScore) || 0)));
    const row: VirtualMatchRow = {
      id: makeId(),
      round: manualRound.trim().slice(0, 24),
      homeTeam: manualHome.trim().slice(0, 40) || 'Home',
      awayTeam: manualAway.trim().slice(0, 40) || 'Away',
      homeScore: hs,
      awayScore: as,
    };
    setMatches((prev) => [row, ...prev].slice(0, MAX_ROWS));
    setManualRound('');
    setManualHome('');
    setManualAway('');
    setResult(null);
  };

  const handleAnalyze = async () => {
    if (matches.length < 5) {
      setError('Import or add at least 5 virtual results before running analysis.');
      return;
    }
    setAnalyzing(true);
    setError('');
    setNotice('');
    try {
      const headers = await buildAuthHeaders();
      const resp = await fetch('/api/ai/virtuals-analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          matches: matches.map(({ id: _id, ...rest }) => rest),
          sourceApp: sourceApp.trim(),
          note: userNote.trim(),
        }),
      });
      const data = (await resp.json()) as VirtualsAnalysisResult & { error?: string };
      if (!resp.ok) {
        setError(data.error || 'Could not analyze virtual history.');
        return;
      }
      setResult(data);
    } catch {
      setError('Network error while analyzing imported virtual history.');
    } finally {
      setAnalyzing(false);
    }
  };

  if (!user || !hasVvvipAccess) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-8 text-center space-y-4">
        <div className="w-10 h-10 mx-auto rounded-sm bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-300">
          <Lock className="w-5 h-5" />
        </div>
        <div className="max-w-lg mx-auto space-y-1.5">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            VVVIP Instant Virtuals History Lab
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Exclusive to VVVIP (GH₵{PLANS.vvvip.priceGHS}/week) members. Upload screenshots or paste Instant Virtuals history from any betting app to extract match tables, measure scoring frequencies, check Chi-Square randomness variance, and get disciplined bankroll risk analysis.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {!user ? (
            <button
              type="button"
              onClick={onSignIn}
              className="px-5 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-[#0F7A4A] hover:bg-[#0B613A] rounded-sm cursor-pointer"
            >
              Sign In with Google
            </button>
          ) : null}
          <a
            href="#plans"
            className="px-5 py-2.5 min-h-[42px] inline-flex items-center text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-sm"
          >
            View VVVIP Plan (GH₵{PLANS.vvvip.priceGHS}/week)
          </a>
        </div>
      </div>
    );
  }

  const t = result?.telemetry;

  return (
    <div className="space-y-5">
      {/* Honesty / RNG Disclosure Banner */}
      <div className="flex items-start gap-2.5 p-3.5 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-sm text-xs text-amber-900 dark:text-amber-200">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <p className="leading-relaxed">
          Other betting apps do not provide live virtual feeds, so import history via screenshot, paste, or manual entry below. Instant Virtuals run on independent RNG draws — past streaks describe variance only and cannot reliably predict the next outcome.
        </p>
      </div>

      {/* Importers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Screenshot OCR + Paste */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Import History from Betting App
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Saved privately in this browser (up to {MAX_ROWS} rounds).
              </p>
            </div>
            <input
              type="text"
              maxLength={40}
              value={sourceApp}
              onChange={(e) => setSourceApp(e.target.value)}
              placeholder="App name (optional)"
              aria-label="Source betting app name"
              className="w-36 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0F7A4A]"
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => void handleScreenshotSelected(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={extracting}
            onClick={() => fileInputRef.current?.click()}
            className="w-full px-4 py-3 min-h-[44px] flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0F7A4A] hover:bg-[#0B613A] disabled:opacity-60 rounded-sm transition-colors cursor-pointer"
          >
            {extracting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Reading Screenshot Results...
              </>
            ) : (
              <>
                <ImagePlus className="w-4 h-4" />
                Upload Instant Virtuals Screenshot (AI Reader)
              </>
            )}
          </button>

          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label htmlFor="virtuals-paste" className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <ClipboardPaste className="w-3.5 h-3.5 text-slate-500" />
              Or paste text / CSV rows (one match per line)
            </label>
            <textarea
              id="virtuals-paste"
              rows={3}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'ARS 2-1 CHE\nR14 | LIV vs MCI | 1-3\nR15,Real,Barca,0,0'}
              className="w-full px-3 py-2 text-xs font-[family-name:var(--font-mono)] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0F7A4A]"
            />
            <button
              type="button"
              onClick={handleImportPaste}
              disabled={!pasteText.trim()}
              className="px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-50 rounded-sm cursor-pointer"
            >
              Parse & Add Pasted Rows
            </button>
          </div>
        </div>

        {/* Manual Round Entry + Analyze */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4 flex flex-col justify-between gap-4">
          <form onSubmit={handleManualAdd} className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Quick Round Entry
            </h3>
            <div className="grid grid-cols-[72px_1fr_54px_54px_1fr] gap-2 items-end">
              <div>
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">Round</label>
                <input
                  type="text"
                  maxLength={16}
                  value={manualRound}
                  onChange={(e) => setManualRound(e.target.value)}
                  placeholder="R1"
                  className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">Home</label>
                <input
                  type="text"
                  maxLength={40}
                  value={manualHome}
                  onChange={(e) => setManualHome(e.target.value)}
                  placeholder="Home"
                  className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1 text-center">H</label>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={manualHomeScore}
                  onChange={(e) => setManualHomeScore(e.target.value)}
                  className="w-full px-1.5 py-1.5 text-xs text-center font-[family-name:var(--font-mono)] tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1 text-center">A</label>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={manualAwayScore}
                  onChange={(e) => setManualAwayScore(e.target.value)}
                  className="w-full px-1.5 py-1.5 text-xs text-center font-[family-name:var(--font-mono)] tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">Away</label>
                <input
                  type="text"
                  maxLength={40}
                  value={manualAway}
                  onChange={(e) => setManualAway(e.target.value)}
                  placeholder="Away"
                  className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-sm cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Round
            </button>
          </form>

          <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <input
              type="text"
              maxLength={220}
              value={userNote}
              onChange={(e) => setUserNote(e.target.value)}
              placeholder="Optional note (e.g. market you're tracking: BTTS / O2.5)"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
            <button
              type="button"
              disabled={analyzing || matches.length < 5}
              onClick={() => void handleAnalyze()}
              className="w-full px-4 py-2.5 min-h-[42px] inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#001E28] dark:bg-emerald-600 hover:bg-[#0B2D39] dark:hover:bg-emerald-500 disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Running Variance & Risk Check...
                </>
              ) : (
                <>
                  <BarChart3 className="w-4 h-4" />
                  Analyze {matches.length} Imported Round{matches.length === 1 ? '' : 's'}
                </>
              )}
            </button>
            {matches.length < 5 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Add at least {5 - matches.length} more result{5 - matches.length === 1 ? '' : 's'} to run analysis.
              </p>
            )}
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      {notice && (
        <p className="text-xs font-medium text-[#0F7A4A] dark:text-emerald-400">
          {notice}
        </p>
      )}

      {/* Analysis Result */}
      {t && result && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0F7A4A] dark:text-emerald-400">
                VVVIP Statistical Variance Report{result.sourceApp ? ` · ${result.sourceApp}` : ''}
              </p>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {result.analysis.headline}
              </h3>
            </div>
            <span className="text-[11px] font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums">
              n={t.sampleSize}
              {typeof result.latencyMs === 'number' ? ` · ${(result.latencyMs / 1000).toFixed(1)}s` : ''}
            </span>
          </div>

          <div className="p-4 space-y-5">
            {/* Key numeric grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                <p className="text-[10px] text-slate-500 dark:text-slate-400">Home / Draw / Away</p>
                <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {t.homeWinPct}/{t.drawPct}/{t.awayWinPct}%
                </p>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                <p className="text-[10px] text-slate-500 dark:text-slate-400">Avg Goals / Round</p>
                <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {t.avgTotalGoals.toFixed(2)}
                </p>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                <p className="text-[10px] text-slate-500 dark:text-slate-400">BTTS Yes</p>
                <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {t.bttsYesPct}%
                </p>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                <p className="text-[10px] text-slate-500 dark:text-slate-400">Over 2.5 Goals</p>
                <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {t.over25Pct}%
                </p>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                <p className="text-[10px] text-slate-500 dark:text-slate-400">Active Streak</p>
                <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums truncate">
                  {t.currentStreak.label} ({t.currentStreak.count})
                </p>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-sm">
                <p className="text-[10px] text-slate-500 dark:text-slate-400">Chi-Square (χ²)</p>
                <p className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {t.chiSquare1x2.statistic}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {t.chiSquare1x2.status.replace(/_/g, ' ')}
                </p>
              </div>
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {result.analysis.summary}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Key Sample Observations
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {result.analysis.keyObservations.map((obs, idx) => (
                    <li key={`obs-${idx}`} className="flex items-start gap-2">
                      <span className="font-[family-name:var(--font-mono)] font-bold text-[#0F7A4A] dark:text-emerald-400">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span>{obs}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Risk & Stake Discipline
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {result.analysis.riskGuidance.map((tip, idx) => (
                    <li key={`risk-${idx}`} className="flex items-start gap-2">
                      <span className="font-[family-name:var(--font-mono)] font-bold text-amber-600 dark:text-amber-400">
                        !
                      </span>
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Top Scorelines
                </h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-sm">
                  {t.topScorelines.map((s) => (
                    <div
                      key={s.score}
                      className="px-2.5 py-1.5 flex items-center justify-between text-xs font-[family-name:var(--font-mono)] tabular-nums"
                    >
                      <span className="font-bold text-slate-900 dark:text-slate-100">{s.score}</span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {s.count}x ({s.pct}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Imported History Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/60">
          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
            Imported Virtual History ({matches.length})
          </h4>
          {matches.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMatches([]);
                setResult(null);
              }}
              className="text-[11px] font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
            >
              Clear all
            </button>
          )}
        </div>

        {matches.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No virtual rounds added yet. Upload a screenshot, paste rows, or add rounds above.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-left text-[11px] text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 pl-4 pr-2">Round</th>
                  <th className="py-2 px-2">Match</th>
                  <th className="py-2 px-2 text-center">Score</th>
                  <th className="py-2 px-2 text-center">BTTS</th>
                  <th className="py-2 pl-2 pr-4 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {matches.map((m) => {
                  const btts = m.homeScore > 0 && m.awayScore > 0;
                  return (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2 pl-4 pr-2 font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {m.round || '—'}
                      </td>
                      <td className="py-2 px-2 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {m.homeTeam} vs {m.awayTeam}
                      </td>
                      <td className="py-2 px-2 text-center font-[family-name:var(--font-mono)] font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {m.homeScore}–{m.awayScore}
                      </td>
                      <td className="py-2 px-2 text-center font-[family-name:var(--font-mono)] text-slate-600 dark:text-slate-400">
                        {btts ? 'Yes' : 'No'}
                      </td>
                      <td className="py-2 pl-2 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setMatches((prev) => prev.filter((x) => x.id !== m.id));
                            setResult(null);
                          }}
                          aria-label={`Remove ${m.homeTeam} vs ${m.awayTeam}`}
                          className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
