/**
 * Placeholder affiliate links for sportsbook buttons shown beneath AI Lab predictions.
 * Replace "#" with your live tracking URL when approved (e.g. "https://...").
 * Any entry set to "#" is automatically hidden from the UI.
 */
export const AFFILIATE_LINKS = {
  sportybet: '#',
  betway: 'https://www.betway.com.gh/?btag=P120860-PR22903-CM59461-TS2191562',
} as const;

export type AffiliateKey = keyof typeof AFFILIATE_LINKS;

export interface AffiliateItem {
  id: AffiliateKey;
  label: string;
  href: string;
}

function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getActiveAffiliateButtons(): AffiliateItem[] {
  const entries: AffiliateItem[] = [
    { id: 'sportybet', label: 'Bet on SportyBet', href: AFFILIATE_LINKS.sportybet.trim() },
    { id: 'betway', label: 'Bet on Betway', href: AFFILIATE_LINKS.betway.trim() },
  ];
  return entries.filter((item) => item.href !== '#' && item.href.length > 0 && isSafeExternalUrl(item.href));
}
