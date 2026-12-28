const UNLOCK_PREFIX = 'alpha_odds_match_unlock_v1:';
const UNLOCK_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const UNLOCK_AMOUNT_PESEWAS = 500; // GH₵5.00
export const UNLOCK_CURRENCY = 'GHS';

export interface StoredMatchUnlock {
  reference: string;
  unlockedAt: number;
  expiresAt: number;
}

function normalizeTeam(name: string): string {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function resolveMatchDateKey(matchDate?: string): string {
  const trimmed = (matchDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return new Date().toISOString().slice(0, 10);
}

export function buildMatchUnlockKey(
  homeTeam: string,
  awayTeam: string,
  matchDate?: string,
): string {
  const h = normalizeTeam(homeTeam);
  const a = normalizeTeam(awayTeam);
  const d = resolveMatchDateKey(matchDate);
  return `${UNLOCK_PREFIX}${h}__${a}__${d}`;
}

export function readMatchUnlock(key: string): StoredMatchUnlock | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredMatchUnlock>;
    if (
      typeof parsed.reference !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isFinite(parsed.expiresAt)
    ) {
      window.localStorage.removeItem(key);
      return null;
    }
    if (Date.now() >= parsed.expiresAt) {
      window.localStorage.removeItem(key);
      return null;
    }
    return {
      reference: parsed.reference,
      unlockedAt: typeof parsed.unlockedAt === 'number' ? parsed.unlockedAt : Date.now(),
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

export function saveMatchUnlock(key: string, reference: string): StoredMatchUnlock {
  const now = Date.now();
  const entry: StoredMatchUnlock = {
    reference,
    unlockedAt: now,
    expiresAt: now + UNLOCK_TTL_MS,
  };
  try {
    window.localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Ignore storage quota issues; session state still reflects unlock
  }
  return entry;
}

interface PaystackInlineHandler {
  openIframe: () => void;
}

interface PaystackPopGlobal {
  setup: (options: {
    key: string;
    email: string;
    amount: number;
    currency: string;
    ref: string;
    metadata?: Record<string, unknown>;
    callback: (response: { reference?: string; status?: string }) => void;
    onClose: () => void;
  }) => PaystackInlineHandler;
}

declare global {
  interface Window {
    PaystackPop?: PaystackPopGlobal;
  }
}

let paystackScriptPromise: Promise<void> | null = null;

export function loadPaystackInlineScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Paystack checkout is only available in the browser.'));
  }
  if (window.PaystackPop) return Promise.resolve();
  if (paystackScriptPromise) return paystackScriptPromise;

  paystackScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://js.paystack.co/v1/inline.js"]',
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => {
        paystackScriptPromise = null;
        reject(new Error('Failed to load Paystack checkout script. Check your connection.'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://js.paystack.co/v1/inline.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      paystackScriptPromise = null;
      reject(new Error('Failed to load Paystack checkout script. Check your connection.'));
    };
    document.head.appendChild(script);
  });

  return paystackScriptPromise;
}

export async function verifyUnlockPayment(reference: string): Promise<{
  verified: boolean;
  error?: string;
}> {
  const resp = await fetch('/api/verify-payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reference }),
  });
  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return {
      verified: false,
      error: `Payment verification endpoint returned an unexpected response (HTTP ${resp.status}).`,
    };
  }
  const data = (await resp.json()) as { verified?: boolean; error?: string };
  if (!resp.ok || !data.verified) {
    return {
      verified: false,
      error: data.error || `Payment could not be verified (HTTP ${resp.status}).`,
    };
  }
  return { verified: true };
}

export function generateUnlockReference(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `ao_unlock_${Date.now()}_${rand}`;
}
