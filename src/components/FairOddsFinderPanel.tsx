import { useState } from 'react';
import { Calculator, Loader2, TrendingUp } from 'lucide-react';
import { ClubShield } from './ClubShield';
import type { FairOddsResult, Fixture } from '../types';

interface FairOddsFinderPanelProps {
  fixtures?: Fixture[];
}

export function FairOddsFinderPanel({ fixtures = [] }: FairOddsFinderPanelProps) {
  const [homeTeam, setHomeTeam] = useState('');
  const [awayTeam, setAwayTeam] = useState('');
  const [neutralVenue, setNeutralVenue] = useState(false);

  const [bookHome, setBookHome] = useState('');
  const [bookDraw, setBookDraw] = useState('');
  const [bookAway, setBookAway] = useState('');
  const [bookBtts, setBookBtts] = useState('');
  const [bookOver25, setBookOver25] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<FairOddsResult | null>(null);

  const quickFixtures = fixtures.filter((f) => f.status === 'scheduled').slice(0, 4);

  const handleCalculate = async (e: React.FormEvent) => {
    e.preventDefault();
    const h = homeTeam.trim();
    const a = awayTeam.trim();
    if (h.length < 2 || a.length < 2) {
      setError('Enter both Home and Away team names.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const resp = await fetch('/api/ai/fair-odds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          homeTeam: h,
          awayTeam: a,
          neutralVenue,
          bookOdds: {
            home: bookHome.trim() || undefined,
            draw: bookDraw.trim() || undefined,
            away: bookAway.trim() || undefined,
            bttsYes: bookBtts.trim() || undefined,
            over25: bookOver25.trim() || undefined,
          },
        }),
      });
      const data = (await resp.json()) as FairOddsResult & { error?: string };
      if (!resp.ok) {
        setError(data.error || 'Could not compute fair odds for those clubs.');
        setResult(null);
        return;
      }
      setResult(data);
    } catch {
      setError('Network error while checking fair odds. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-6 items-start">
      {/* Input Form */}
      <form
        onSubmit={(e) => void handleCalculate(e)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm p-5 space-y-4"
      >
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Fair Odds vs. Bookmaker Value Finder
          </h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Compare Alpha Odds’ Poisson xG fair decimal odds against any bookmaker’s prices to spot positive mathematical EV%. Free &amp; instant.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
          <div>
            <label htmlFor="fo-home" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Home Team
            </label>
            <input
              id="fo-home"
              type="text"
              required
              maxLength={60}
              value={homeTeam}
              onChange={(e) => setHomeTeam(e.target.value)}
              placeholder="e.g. Arsenal"
              className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-sm focus:outline-none focus:border-[#0F7A4A]"
            />
          </div>
          <div>
            <label htmlFor="fo-away" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Away Team
            </label>
            <input
              id="fo-away"
              type="text"
              required
              maxLength={60}
              value={awayTeam}
              onChange={(e) => setAwayTeam(e.target.value)}
              placeholder="e.g. Chelsea"
              className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-sm focus:outline-none focus:border-[#0F7A4A]"
            />
          </div>
        </div>

        {quickFixtures.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Quick fill from slate:</p>
            <div className="flex flex-wrap gap-1.5">
              {quickFixtures.map((fix) => (
                <button
                  key={fix.id}
                  type="button"
                  onClick={() => {
                    setHomeTeam(fix.homeTeam);
                    setAwayTeam(fix.awayTeam);
                    setError('');
                  }}
                  className="px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-sm transition-colors cursor-pointer"
                >
                  {fix.homeShort} v {fix.awayShort}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={neutralVenue}
            onChange={(e) => setNeutralVenue(e.target.checked)}
            className="w-3.5 h-3.5 accent-[#0F7A4A] rounded-sm"
          />
          Neutral venue (cup final / international)
        </label>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Bookmaker Decimal Odds (optional)
          </p>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="fo-b1" className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                Home (1)
              </label>
              <input
                id="fo-b1"
                type="number"
                step="0.01"
                min="1.02"
                max="100"
                value={bookHome}
                onChange={(e) => setBookHome(e.target.value)}
                placeholder="1.85"
                className="w-full px-2.5 py-1.5 min-h-[36px] text-xs font-[family-name:var(--font-mono)] tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm"
              />
            </div>
            <div>
              <label htmlFor="fo-bx" className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                Draw (X)
              </label>
              <input
                id="fo-bx"
                type="number"
                step="0.01"
                min="1.02"
                max="100"
                value={bookDraw}
                onChange={(e) => setBookDraw(e.target.value)}
                placeholder="3.60"
                className="w-full px-2.5 py-1.5 min-h-[36px] text-xs font-[family-name:var(--font-mono)] tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm"
              />
            </div>
            <div>
              <label htmlFor="fo-b2" className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                Away (2)
              </label>
              <input
                id="fo-b2"
                type="number"
                step="0.01"
                min="1.02"
                max="100"
                value={bookAway}
                onChange={(e) => setBookAway(e.target.value)}
                placeholder="4.20"
                className="w-full px-2.5 py-1.5 min-h-[36px] text-xs font-[family-name:var(--font-mono)] tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="fo-btts" className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                BTTS Yes
              </label>
              <input
                id="fo-btts"
                type="number"
                step="0.01"
                min="1.02"
                max="100"
                value={bookBtts}
                onChange={(e) => setBookBtts(e.target.value)}
                placeholder="1.78"
                className="w-full px-2.5 py-1.5 min-h-[36px] text-xs font-[family-name:var(--font-mono)] tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm"
              />
            </div>
            <div>
              <label htmlFor="fo-o25" className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                Over 2.5 Goals
              </label>
              <input
                id="fo-o25"
                type="number"
                step="0.01"
                min="1.02"
                max="100"
                value={bookOver25}
                onChange={(e) => setBookOver25(e.target.value)}
                placeholder="1.80"
                className="w-full px-2.5 py-1.5 min-h-[36px] text-xs font-[family-name:var(--font-mono)] tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm"
              />
            </div>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 min-h-[42px] inline-flex items-center justify-center gap-2 text-sm font-bold text-white bg-[#0F7A4A] hover:bg-[#0B613A] disabled:opacity-60 rounded-sm transition-colors cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Computing Fair Odds...
            </>
          ) : (
            <>
              <Calculator className="w-4 h-4" />
              Calculate Fair Odds &amp; EV%
            </>
          )}
        </button>
      </form>

      {/* Output Panel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm p-5 sm:p-6 min-h-[340px] flex flex-col">
        {loading ? (
          <div className="flex-1 flex flex-col items-center justify-center py-14 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#0F7A4A] dark:text-emerald-400" />
            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Running Poisson xG fair-odds check
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Pulling verified recent match scores and comparing market implied edges.
            </p>
          </div>
        ) : !result ? (
          <div className="flex-1 flex flex-col items-center justify-center py-14 text-center space-y-2">
            <TrendingUp className="w-7 h-7 text-slate-400 dark:text-slate-500" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Compare fair odds against any sportsbook
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md leading-relaxed">
              Enter any two clubs to see Alpha Odds’ calculated fair decimal prices. Paste bookmaker odds on the left to highlight positive EV% discrepancies and exact bookmaker overround margin.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {result.dataSource} · {(result.latencyMs / 1000).toFixed(1)}s
                </p>
                <h4 className="mt-1 font-[family-name:var(--font-display)] text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-2">
                  <ClubShield name={result.homeTeam} size="sm" />
                  <span>{result.homeTeam}</span>
                  <span className="text-slate-400 text-lg font-normal">vs</span>
                  <ClubShield name={result.awayTeam} size="sm" />
                  <span>{result.awayTeam}</span>
                </h4>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Projected xG</p>
                <p className="font-[family-name:var(--font-mono)] text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {result.expectedGoals.home.toFixed(2)} – {result.expectedGoals.away.toFixed(2)}
                </p>
              </div>
            </div>

            {result.bestValueLabel && (
              <div className="px-3.5 py-2.5 bg-[#ECFDF5] dark:bg-emerald-950/50 border border-[#0F7A4A]/25 dark:border-emerald-700/50 rounded-sm flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#0F7A4A] dark:text-emerald-400">
                  Strongest Positive Edge: {result.bestValueLabel}
                </span>
                {result.bookmakerMarginPct !== null && (
                  <span className="font-[family-name:var(--font-mono)] text-slate-700 dark:text-slate-300 tabular-nums">
                    Bookmaker Margin: {result.bookmakerMarginPct.toFixed(1)}%
                  </span>
                )}
              </div>
            )}

            {!result.bestValueLabel && result.bookmakerMarginPct !== null && (
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-sm text-xs text-slate-600 dark:text-slate-400 font-[family-name:var(--font-mono)] tabular-nums">
                Bookmaker 1X2 overround margin: {result.bookmakerMarginPct.toFixed(1)}% · No market ≥ +2.0% EV detected.
              </div>
            )}

            <div className="border border-slate-200 dark:border-slate-800 rounded-sm overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-3.5 pr-2 text-left">Market</th>
                    <th className="py-2.5 px-2 text-right">Model %</th>
                    <th className="py-2.5 px-2 text-right">Fair Odds</th>
                    <th className="py-2.5 px-2 text-right">Book Odds</th>
                    <th className="py-2.5 pl-2 pr-3.5 text-right">EV %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-[family-name:var(--font-mono)] tabular-nums">
                  {result.markets.map((row) => (
                    <tr
                      key={row.key}
                      className={row.hasValue ? 'bg-[#ECFDF5]/60 dark:bg-emerald-950/30' : ''}
                    >
                      <td className="py-2.5 pl-3.5 pr-2 font-sans font-semibold text-slate-900 dark:text-slate-100">
                        {row.market}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-700 dark:text-slate-300">
                        {row.modelProbPct}%
                      </td>
                      <td className="py-2.5 px-2 text-right font-bold text-slate-900 dark:text-slate-100">
                        {row.fairOdds.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-400">
                        {row.bookOdds !== null ? row.bookOdds.toFixed(2) : '—'}
                      </td>
                      <td
                        className={`py-2.5 pl-2 pr-3.5 text-right font-bold ${
                          row.evPct === null
                            ? 'text-slate-400'
                            : row.hasValue
                              ? 'text-[#0F7A4A] dark:text-emerald-400'
                              : row.evPct < 0
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {row.evPct === null
                          ? '—'
                          : `${row.evPct > 0 ? '+' : ''}${row.evPct.toFixed(1)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {result.topScores.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Most Likely Poisson Scorelines
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {result.topScores.map((sc) => (
                    <div
                      key={sc.score}
                      className="px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-sm bg-slate-50/70 dark:bg-slate-950/60 text-center"
                    >
                      <p className="font-[family-name:var(--font-mono)] text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {sc.score}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {sc.pct}% prob
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              EV% compares our statistical Poisson projection against bookmaker odds. Positive EV% indicates a price discrepancy under the model—not a guaranteed outcome. Always wager responsibly.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
