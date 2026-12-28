import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import firebaseConfigJson from './firebase-applet-config.json' with { type: 'json' };
import {
  ALLOWED_PAYMENT_AMOUNTS_PESEWAS,
  PLANS,
  SINGLE_MATCH_UNLOCK,
  WEEKLY_PRICE_SUMMARY,
} from './src/config/plans.ts';

const ADMIN_EMAIL = 'kingmedia664@gmail.com';

interface FirebaseClientConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

const firebaseConfig: FirebaseClientConfig = firebaseConfigJson as FirebaseClientConfig;

const PASS_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const TIER_CONFIG = {
  starter: { ...PLANS.starter, priceGhs: PLANS.starter.priceGHS },
  vip: { ...PLANS.vip, priceGhs: PLANS.vip.priceGHS },
  vvip: { ...PLANS.vvip, priceGhs: PLANS.vvip.priceGHS },
  vvvip: { ...PLANS.vvvip, priceGhs: PLANS.vvvip.priceGHS },
} as const;

type TierId = keyof typeof TIER_CONFIG;

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const MAX_BASE64_LENGTH = 9_500_000; // ~7MB decoded image limit

// Tracks Paystack references and active passes to prevent cross-account reuse and survive refreshes
const verifiedPaystackRefs = new Map<string, string>();
const verifiedPassesByUid = new Map<string, PassPayload>();
const usageByRef = new Map<string, number>();

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey = '';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (cachedGeminiClient && cachedGeminiKey === apiKey) {
    return cachedGeminiClient;
  }
  cachedGeminiKey = apiKey;
  cachedGeminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedGeminiClient;
}

function getPaystackKey(): string | null {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim();
  return key || null;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafePaystackUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'checkout.paystack.com' || parsed.hostname.endsWith('.paystack.com'))
    );
  } catch {
    return false;
  }
}

interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

async function verifyFirebaseCaller(req: Request): Promise<VerifiedCaller | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 4096) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user?.email) return null;
    return {
      uid: user.localId,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      idToken,
    };
  } catch {
    return null;
  }
}

interface PassPayload {
  uid: string;
  tier: TierId;
  amountGhs: number;
  reference: string;
  expiresAt: string;
}

function signPassToken(payload: PassPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', PASS_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyPassToken(token: string, expectedUid: string): PassPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', PASS_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PassPayload;
    if (parsed.uid !== expectedUid) return null;
    if (!(parsed.tier in TIER_CONFIG)) return null;
    if (Date.parse(parsed.expiresAt) <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function hasActiveFirestoreEntitlement(
  uid: string,
  idToken: string,
): Promise<{ active: boolean; tier?: TierId }> {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents/entitlements/${encodeURIComponent(uid)}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return { active: false };
    const doc = (await resp.json()) as {
      fields?: {
        status?: { stringValue?: string };
        tier?: { stringValue?: string };
        expiresAt?: { stringValue?: string };
      };
    };
    const status = doc.fields?.status?.stringValue;
    const tier = doc.fields?.tier?.stringValue;
    const expiresAt = doc.fields?.expiresAt?.stringValue;
    if (
      status === 'active' &&
      tier &&
      tier in TIER_CONFIG &&
      expiresAt &&
      Date.parse(expiresAt) > Date.now()
    ) {
      return { active: true, tier: tier as TierId };
    }
    return { active: false };
  } catch {
    return { active: false };
  }
}

async function countFirestoreReferralClaims(
  uid: string,
  idToken: string,
): Promise<number> {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'referralClaims' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'referrerId' },
              op: 'EQUAL',
              value: { stringValue: uid },
            },
          },
          select: {
            fields: [{ fieldPath: 'refereeUid' }],
          },
          limit: 100,
        },
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return 0;
    const rows = (await resp.json()) as Array<{ document?: { name?: string } }>;
    if (!Array.isArray(rows)) return 0;
    return rows.filter((r) => Boolean(r.document?.name)).length;
  } catch {
    return 0;
  }
}

function getSafeCallbackUrl(req: Request): string {
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && isSafeHttpUrl(appUrl)) {
    return appUrl;
  }
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = (req.headers['x-forwarded-proto'] as string) || 'https';
  if (typeof host === 'string' && /^[a-zA-Z0-9.:-]+$/.test(host)) {
    return `${proto === 'http' ? 'http' : 'https'}://${host}`;
  }
  return 'http://localhost:3000';
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim()) as Record<string, unknown>;
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('Model returned an unreadable response format.');
  }
}

function sanitizeErrorMessage(raw: string): string {
  let msg = raw.trim();
  const secrets = [
    process.env.GEMINI_API_KEY?.trim(),
    process.env.PAYSTACK_SECRET_KEY?.trim(),
    process.env.SESSION_SECRET?.trim(),
  ].filter((v): v is string => Boolean(v && v.length >= 6));
  for (const secret of secrets) {
    msg = msg.split(secret).join('[REDACTED]');
  }
  return msg.slice(0, 600);
}

function formatUpstreamError(error: unknown): { status: number; message: string } {
  const raw = sanitizeErrorMessage(error instanceof Error ? error.message : String(error));
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: raw || 'API key check failed. Please verify GEMINI_API_KEY.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message: raw || 'Rate limit or quota exceeded. Please try again in a moment.',
    };
  }
  if (lower.includes('400') || lower.includes('invalid_argument')) {
    return {
      status: 400,
      message: raw || 'Invalid request sent to upstream API.',
    };
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      status: 404,
      message: raw || 'Selected AI model or resource was not found.',
    };
  }
  return {
    status: 502,
    message: raw || 'Upstream API request failed.',
  };
}

function extractSources(interaction: { steps?: unknown[] }): Array<{ title: string; url: string }> {
  const seen = new Set<string>();
  const sources: Array<{ title: string; url: string }> = [];
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as { type?: string; content?: unknown[] };
    if (s.type !== 'model_output' || !Array.isArray(s.content)) continue;
    for (const block of s.content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as { type?: string; annotations?: unknown[] };
      if (b.type !== 'text' || !Array.isArray(b.annotations)) continue;
      for (const ann of b.annotations) {
        if (!ann || typeof ann !== 'object') continue;
        const a = ann as { type?: string; url?: string; title?: string };
        if (a.type === 'url_citation' && typeof a.url === 'string' && isSafeHttpUrl(a.url)) {
          if (!seen.has(a.url)) {
            seen.add(a.url);
            sources.push({
              url: a.url,
              title: (typeof a.title === 'string' && a.title.trim()) || a.url,
            });
          }
        }
      }
    }
  }
  return sources.slice(0, 8);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '10mb' }));

// ---- Payment Configuration (public, no secrets) ----
app.get('/api/payments/config', (_req: Request, res: Response) => {
  res.json({
    paystackEnabled: Boolean(getPaystackKey()),
    currency: 'GHS',
    tiers: Object.values(TIER_CONFIG).map((t) => ({
      id: t.id,
      name: t.name,
      priceGhs: t.priceGhs,
      durationDays: t.durationDays,
      creditsTotal: t.creditsTotal,
    })),
  });
});

// ---- Real Club & National Team Directory & Logo Cache (cached 6h) ----
const LEAGUE_META: Array<{ code: string; name: string }> = [
  { code: 'eng.1', name: 'Premier League' },
  { code: 'esp.1', name: 'La Liga' },
  { code: 'ita.1', name: 'Serie A' },
  { code: 'ger.1', name: 'Bundesliga' },
  { code: 'fra.1', name: 'Ligue 1' },
  { code: 'uefa.champions', name: 'Champions League' },
  { code: 'uefa.europa', name: 'Europa League' },
  { code: 'uefa.europa.conf', name: 'Conference League' },
  { code: 'eng.2', name: 'Championship' },
  { code: 'ned.1', name: 'Eredivisie' },
  { code: 'por.1', name: 'Primeira Liga' },
  { code: 'sco.1', name: 'Scottish Premiership' },
  { code: 'tur.1', name: 'Super Lig' },
  { code: 'usa.1', name: 'MLS' },
  { code: 'bra.1', name: 'Brasileirao' },
  { code: 'ksa.1', name: 'Saudi Pro League' },
  { code: 'gha.1', name: 'Ghana Premier League' },
  { code: 'fifa.world', name: 'International' },
];
const LEAGUE_NAME_BY_CODE = new Map(LEAGUE_META.map((l) => [l.code, l.name]));
const ALLOWED_LEAGUE_CODES = new Set(LEAGUE_META.map((l) => l.code));

interface DirectoryTeam {
  id: string;
  name: string;
  shortName: string;
  leagueCode: string;
  leagueName: string;
  logo: string;
  searchKeys: string;
}

interface GlobalDirectoryCache {
  logos: Record<string, string>;
  teams: DirectoryTeam[];
}

let cachedDirectory: GlobalDirectoryCache | null = null;
let cachedDirectoryAt = 0;
let pendingDirectoryPromise: Promise<GlobalDirectoryCache> | null = null;

function normalizeClubKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSafeLogoCdnUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && parsed.hostname === 'a.espncdn.com';
  } catch {
    return false;
  }
}

function isSafeScorebatEmbedUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'www.scorebat.com' || parsed.hostname === 'scorebat.com') &&
      parsed.pathname.startsWith('/embed/')
    );
  } catch {
    return false;
  }
}

function extractScorebatEmbedSrc(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const match = rawHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  const src = match?.[1]?.trim() || '';
  return src && isSafeScorebatEmbedUrl(src) ? src : '';
}

async function fetchGlobalDirectory(): Promise<GlobalDirectoryCache> {
  const now = Date.now();
  if (cachedDirectory && now - cachedDirectoryAt < 6 * 60 * 60 * 1000) {
    return cachedDirectory;
  }
  if (pendingDirectoryPromise) return pendingDirectoryPromise;

  pendingDirectoryPromise = (async () => {
    const logos: Record<string, string> = {};
    const teamByKey = new Map<string, DirectoryTeam>();

    const results = await Promise.allSettled(
      LEAGUE_META.map(async (lg) => {
        const resp = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.code}/teams?limit=100`,
          { signal: AbortSignal.timeout(5000) },
        );
        if (!resp.ok) return [] as Array<{ keys: string[]; team: DirectoryTeam }>;
        const data = (await resp.json()) as {
          sports?: Array<{
            leagues?: Array<{
              teams?: Array<{
                team?: {
                  id?: string;
                  displayName?: string;
                  shortDisplayName?: string;
                  name?: string;
                  logos?: Array<{ href?: string }>;
                };
              }>;
            }>;
          }>;
        };
        const entries: Array<{ keys: string[]; team: DirectoryTeam }> = [];
        const list = data.sports?.[0]?.leagues?.[0]?.teams || [];
        for (const item of list) {
          const t = item.team;
          const logo = t?.logos?.[0]?.href;
          if (!t?.id || !t?.displayName || !logo || !isSafeLogoCdnUrl(logo)) continue;
          const keys = [t.displayName, t.shortDisplayName, t.name]
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 1)
            .map(normalizeClubKey)
            .filter(Boolean);
          const dirTeam: DirectoryTeam = {
            id: String(t.id),
            name: t.displayName,
            shortName: t.shortDisplayName || t.displayName,
            leagueCode: lg.code,
            leagueName: lg.name,
            logo,
            searchKeys: `${keys.join(' ')} ${normalizeClubKey(lg.name)}`,
          };
          entries.push({ keys, team: dirTeam });
        }
        return entries;
      }),
    );

    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      for (const entry of r.value) {
        for (const key of entry.keys) {
          if (!logos[key]) logos[key] = entry.team.logo;
        }
        // Keep primary domestic league entry first (since LEAGUE_META puts top domestic leagues before UEFA)
        const dedupeKey = `${entry.team.id}_${normalizeClubKey(entry.team.name)}`;
        if (!teamByKey.has(dedupeKey)) {
          teamByKey.set(dedupeKey, entry.team);
        }
      }
    }

    const cache: GlobalDirectoryCache = {
      logos,
      teams: Array.from(teamByKey.values()).sort((a, b) => a.name.localeCompare(b.name)),
    };
    if (cache.teams.length > 0) {
      cachedDirectory = cache;
      cachedDirectoryAt = Date.now();
    }
    pendingDirectoryPromise = null;
    return cache;
  })();

  return pendingDirectoryPromise;
}

app.get('/api/team-logos', async (_req: Request, res: Response) => {
  try {
    const dir = await fetchGlobalDirectory();
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ logos: dir.logos });
  } catch {
    res.json({ logos: {} });
  }
});

const SEARCH_ALIASES: Record<string, string> = {
  barca: 'barcelona',
  psg: 'paris saint germain',
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'man city': 'manchester city',
  spurs: 'tottenham',
  inter: 'internazionale',
  'inter milan': 'internazionale',
  bvb: 'borussia dortmund',
  dortmund: 'borussia dortmund',
  bayern: 'bayern munich',
  leverkusen: 'bayer leverkusen',
  atletico: 'atletico madrid',
  wolves: 'wolverhampton',
};

// ---- Instant Worldwide Team Search Autocomplete ----
app.get('/api/teams/search', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  const rawNorm = normalizeClubKey(q);
  const norm = SEARCH_ALIASES[rawNorm] || rawNorm;
  try {
    const dir = await fetchGlobalDirectory();
    if (!norm) {
      const popular = [
        'Arsenal',
        'Liverpool',
        'Manchester City',
        'Real Madrid',
        'Barcelona',
        'Bayern Munich',
        'Internazionale',
        'Paris Saint-Germain',
        'Chelsea',
        'Juventus',
      ];
      const defaults = popular
        .map((name) => dir.teams.find((t) => normalizeClubKey(t.name) === normalizeClubKey(name)))
        .filter((t): t is DirectoryTeam => Boolean(t))
        .map(({ searchKeys: _sk, ...rest }) => rest);
      res.json({ teams: defaults });
      return;
    }

    const scored = dir.teams
      .map((team) => {
        const nameNorm = normalizeClubKey(team.name);
        const shortNorm = normalizeClubKey(team.shortName);
        let score = 0;
        if (nameNorm === norm || shortNorm === norm) score = 100;
        else if (nameNorm.startsWith(norm) || shortNorm.startsWith(norm)) score = 80;
        else if (nameNorm.includes(norm) || shortNorm.includes(norm)) score = 60;
        else if (team.searchKeys.includes(norm)) score = 40;
        return { team, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.team.name.localeCompare(b.team.name))
      .slice(0, 12)
      .map(({ team: { searchKeys: _sk, ...rest } }) => rest);

    res.json({ teams: scored });
  } catch {
    res.json({ teams: [] });
  }
});

// ---- Team Upcoming Matches & Recent Results (cached 2 min) ----
interface EspnCompetitorStat {
  name?: string;
  displayValue?: string;
}

interface EspnCompetitor {
  homeAway?: string;
  score?: { displayValue?: string; value?: number } | string;
  winner?: boolean;
  form?: string;
  statistics?: EspnCompetitorStat[];
  team?: {
    id?: string;
    displayName?: string;
    shortDisplayName?: string;
    abbreviation?: string;
    color?: string;
    logos?: Array<{ href?: string }>;
    logo?: string;
  };
}

interface QuickMatchStats {
  possession?: { home: number; away: number };
  shotsOnTarget?: { home: number; away: number };
  fouls?: { home: number; away: number };
  corners?: { home: number; away: number };
}

function readStatNum(
  stats: EspnCompetitorStat[] | undefined,
  name: string,
): number | null {
  if (!Array.isArray(stats)) return null;
  const entry = stats.find((s) => s?.name === name);
  if (!entry || entry.displayValue === undefined) return null;
  const cleaned = String(entry.displayValue).replace(/[^0-9.\-]/g, '');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function extractQuickMatchStats(
  homeStats: EspnCompetitorStat[] | undefined,
  awayStats: EspnCompetitorStat[] | undefined,
): QuickMatchStats | undefined {
  const result: QuickMatchStats = {};

  const hPoss = readStatNum(homeStats, 'possessionPct');
  const aPoss = readStatNum(awayStats, 'possessionPct');
  if (hPoss !== null && aPoss !== null && hPoss + aPoss > 0) {
    const roundedHome = Math.max(0, Math.min(100, Math.round(hPoss)));
    result.possession = { home: roundedHome, away: Math.max(0, 100 - roundedHome) };
  }

  const hSot = readStatNum(homeStats, 'shotsOnTarget');
  const aSot = readStatNum(awayStats, 'shotsOnTarget');
  if (hSot !== null && aSot !== null) {
    result.shotsOnTarget = { home: Math.round(hSot), away: Math.round(aSot) };
  }

  const hFouls = readStatNum(homeStats, 'foulsCommitted');
  const aFouls = readStatNum(awayStats, 'foulsCommitted');
  if (hFouls !== null && aFouls !== null) {
    result.fouls = { home: Math.round(hFouls), away: Math.round(aFouls) };
  }

  const hCorners = readStatNum(homeStats, 'wonCorners');
  const aCorners = readStatNum(awayStats, 'wonCorners');
  if (hCorners !== null && aCorners !== null) {
    result.corners = { home: Math.round(hCorners), away: Math.round(aCorners) };
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

interface EspnOddsMoneylineEntry {
  close?: { odds?: string | number };
  open?: { odds?: string | number };
}

interface EspnOddsEntry {
  provider?: { name?: string };
  drawOdds?: { moneyLine?: string | number };
  homeTeamOdds?: { moneyLine?: string | number };
  awayTeamOdds?: { moneyLine?: string | number };
  moneyline?: {
    home?: EspnOddsMoneylineEntry;
    draw?: EspnOddsMoneylineEntry;
    away?: EspnOddsMoneylineEntry;
  };
}

interface EspnEvent {
  id?: string;
  date?: string;
  name?: string;
  links?: Array<{ href?: string; text?: string }>;
  season?: { slug?: string };
  competitions?: Array<{
    venue?: { fullName?: string };
    status?: {
      type?: {
        state?: string;
        shortDetail?: string;
        detail?: string;
      };
    };
    broadcasts?: Array<{ names?: string[] }>;
    competitors?: EspnCompetitor[];
    odds?: EspnOddsEntry[];
  }>;
}

const scheduleCache = new Map<string, { at: number; data: unknown }>();

function readCompetitorScore(c?: EspnCompetitor): string {
  if (!c) return '';
  if (typeof c.score === 'string') return c.score;
  if (c.score && typeof c.score === 'object') {
    if (typeof c.score.displayValue === 'string') return c.score.displayValue;
    if (typeof c.score.value === 'number') return String(c.score.value);
  }
  return '';
}

function readCompetitorLogo(c?: EspnCompetitor): string {
  const url = c?.team?.logos?.[0]?.href || c?.team?.logo || '';
  return isSafeLogoCdnUrl(url) ? url : '';
}

function mapScheduleEvents(events: EspnEvent[], teamId: string, defaultLeagueName: string) {
  return events
    .map((ev) => {
      const comp = ev.competitions?.[0];
      const competitors = comp?.competitors || [];
      const self = competitors.find((c) => String(c.team?.id) === teamId) || competitors[0];
      const opp = competitors.find((c) => c !== self) || competitors[1];
      if (!self || !opp) return null;
      const isHome = self.homeAway === 'home';
      const rawState = comp?.status?.type?.state || 'pre';
      const state: 'pre' | 'in' | 'post' =
        rawState === 'in' ? 'in' : rawState === 'post' ? 'post' : 'pre';
      const home = competitors.find((c) => c.homeAway === 'home') || self;
      const away = competitors.find((c) => c.homeAway === 'away') || opp;
      const homeScore = readCompetitorScore(home);
      const awayScore = readCompetitorScore(away);
      const hasScore = homeScore !== '' && awayScore !== '';
      let outcome: 'W' | 'D' | 'L' | '' = '';
      if (state === 'post' && hasScore) {
        const sVal = Number(readCompetitorScore(self));
        const oVal = Number(readCompetitorScore(opp));
        if (Number.isFinite(sVal) && Number.isFinite(oVal)) {
          outcome = sVal > oVal ? 'W' : sVal < oVal ? 'L' : 'D';
        }
      }
      const matchLink = ev.links?.find((l) => typeof l.href === 'string' && isSafeHttpUrl(l.href))?.href || '';
      const broadcasts = (comp?.broadcasts || [])
        .flatMap((b) => (Array.isArray(b.names) ? b.names : []))
        .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
        .slice(0, 4);
      return {
        id: String(ev.id || `${teamId}-${ev.date}`),
        date: ev.date || '',
        competition: defaultLeagueName,
        opponent: opp.team?.displayName || opp.team?.shortDisplayName || 'TBD',
        opponentLogo: readCompetitorLogo(opp),
        isHome,
        venue: comp?.venue?.fullName || '',
        state,
        statusDetail: comp?.status?.type?.shortDetail || comp?.status?.type?.detail || '',
        score: hasScore ? `${homeScore} - ${awayScore}` : '',
        outcome,
        broadcasts,
        matchUrl: matchLink,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
}

app.get('/api/teams/:league/:id/schedule', async (req: Request, res: Response) => {
  const league = String(req.params.league || '').trim();
  const teamId = String(req.params.id || '').trim();
  if (!ALLOWED_LEAGUE_CODES.has(league) || !/^\d{1,10}$/.test(teamId)) {
    res.status(400).json({ error: 'Invalid team identifier.' });
    return;
  }

  const cacheKey = `${league}:${teamId}`;
  const cached = scheduleCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 2 * 60 * 1000) {
    res.json(cached.data);
    return;
  }

  try {
    const dir = await fetchGlobalDirectory();
    const matched = dir.teams.find((t) => t.id === teamId && t.leagueCode === league) ||
      dir.teams.find((t) => t.id === teamId);
    const leagueName = LEAGUE_NAME_BY_CODE.get(league) || league;

    const [upResp, pastResp] = await Promise.all([
      fetch(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(league)}/teams/${encodeURIComponent(teamId)}/schedule?fixture=true`,
        { signal: AbortSignal.timeout(6000) },
      ),
      fetch(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(league)}/teams/${encodeURIComponent(teamId)}/schedule`,
        { signal: AbortSignal.timeout(6000) },
      ),
    ]);

    const upJson = upResp.ok ? ((await upResp.json()) as { events?: EspnEvent[]; team?: { displayName?: string; logo?: string; shortDisplayName?: string } }) : {};
    const pastJson = pastResp.ok ? ((await pastResp.json()) as { events?: EspnEvent[]; team?: { displayName?: string; logo?: string; shortDisplayName?: string } }) : {};

    const upcoming = mapScheduleEvents(upJson.events || [], teamId, leagueName)
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
      .slice(0, 12);
    const recent = mapScheduleEvents(pastJson.events || [], teamId, leagueName)
      .filter((m) => m.state === 'post')
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .slice(0, 10);

    const teamInfo = matched
      ? {
          id: matched.id,
          name: matched.name,
          shortName: matched.shortName,
          leagueCode: matched.leagueCode,
          leagueName: matched.leagueName,
          logo: matched.logo,
        }
      : {
          id: teamId,
          name: upJson.team?.displayName || pastJson.team?.displayName || 'Team',
          shortName: upJson.team?.shortDisplayName || pastJson.team?.shortDisplayName || 'Team',
          leagueCode: league,
          leagueName,
          logo: isSafeLogoCdnUrl(upJson.team?.logo || pastJson.team?.logo || '')
            ? (upJson.team?.logo || pastJson.team?.logo || '')
            : '',
        };

    const payload = {
      team: teamInfo,
      upcoming,
      recent,
      updatedAt: new Date().toISOString(),
    };
    scheduleCache.set(cacheKey, { at: Date.now(), data: payload });
    res.json(payload);
  } catch (err) {
    console.error('[TeamsSchedule] Error:', err);
    const detail = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
    res.status(502).json({ error: detail ? `Unable to load team fixtures: ${detail}` : 'Unable to load team fixtures right now.' });
  }
});

// ---- Live Daily Scores Across Major Leagues (auto-cached 60s live / 120s idle + dedup) ----
const SCOREBOARD_LEAGUES = LEAGUE_META.filter((l) => l.code !== 'fifa.world');
interface ScoreboardPayload {
  matches: Array<{
    id: string;
    leagueCode: string;
    leagueName: string;
    homeTeam: string;
    homeLogo: string;
    homeScore: string;
    awayTeam: string;
    awayLogo: string;
    awayScore: string;
    kickoffAt: string;
    state: 'pre' | 'in' | 'post';
    statusDetail: string;
    venue: string;
    broadcasts: string[];
    matchUrl: string;
    stats?: ReturnType<typeof extractQuickMatchStats>;
  }>;
  updatedAt: string;
  leagues: typeof SCOREBOARD_LEAGUES;
  requestedDate: string;
  nextAvailableDate: string;
}
const scoreboardCache = new Map<string, { at: number; ttlMs: number; data: ScoreboardPayload }>();
const scoreboardInFlight = new Map<
  string,
  Promise<{ status: number; retryAfterSec?: number; payload?: ScoreboardPayload; error?: string }>
>();

function setScoreboardCacheEntry(key: string, data: ScoreboardPayload) {
  const hasLive = data.matches.some((m) => m.state === 'in');
  const ttlMs = hasLive ? 60 * 1000 : 120 * 1000;
  scoreboardCache.set(key, { at: Date.now(), ttlMs, data });
  if (scoreboardCache.size > 40) {
    const oldestKey = scoreboardCache.keys().next().value;
    if (oldestKey !== undefined) scoreboardCache.delete(oldestKey);
  }
}

app.get('/api/live-scores', async (req: Request, res: Response) => {
  const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
  const dateParam = /^\d{8}$/.test(rawDate) ? rawDate : '';
  const rawLeague = typeof req.query.league === 'string' ? req.query.league.trim() : 'all';
  const targetLeagues =
    rawLeague !== 'all' && ALLOWED_LEAGUE_CODES.has(rawLeague)
      ? [{ code: rawLeague, name: LEAGUE_NAME_BY_CODE.get(rawLeague) || rawLeague }]
      : SCOREBOARD_LEAGUES;

  const cacheKey = `${rawLeague}:${dateParam || 'today'}`;
  const cached = scoreboardCache.get(cacheKey);
  if (cached && Date.now() - cached.at < cached.ttlMs) {
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    res.json(cached.data);
    return;
  }

  let inFlight = scoreboardInFlight.get(cacheKey);
  if (!inFlight) {
    inFlight = (async () => {
      let sawRateLimit = false;
      let anyNonOk = false;
      const queryStr = dateParam ? `?dates=${encodeURIComponent(dateParam)}` : '';
      const settled = await Promise.allSettled(
        targetLeagues.map(async (lg) => {
          const resp = await fetch(
            `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.code}/scoreboard${queryStr}`,
            { signal: AbortSignal.timeout(5000) },
          );
          if (resp.status === 429) {
            sawRateLimit = true;
            throw new Error(`HTTP 429 from ${lg.code}`);
          }
          if (!resp.ok) {
            anyNonOk = true;
            return [];
          }
          const data = (await resp.json()) as { events?: EspnEvent[] };
          const events = data.events || [];
          return events.map((ev) => {
            const comp = ev.competitions?.[0];
            const competitors = comp?.competitors || [];
            const home = competitors.find((c) => c.homeAway === 'home') || competitors[0];
            const away = competitors.find((c) => c.homeAway === 'away') || competitors[1];
            const rawState = comp?.status?.type?.state || 'pre';
            const state: 'pre' | 'in' | 'post' =
              rawState === 'in' ? 'in' : rawState === 'post' ? 'post' : 'pre';
            const broadcasts = (comp?.broadcasts || [])
              .flatMap((b) => (Array.isArray(b.names) ? b.names : []))
              .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
              .slice(0, 4);
            const matchUrl =
              ev.links?.find((l) => typeof l.href === 'string' && isSafeHttpUrl(l.href))?.href || '';
            const quickStats =
              state === 'in' || state === 'post'
                ? extractQuickMatchStats(home?.statistics, away?.statistics)
                : undefined;
            return {
              id: `${lg.code}_${ev.id || ev.date}`,
              leagueCode: lg.code,
              leagueName: lg.name,
              homeTeam: home?.team?.displayName || home?.team?.shortDisplayName || 'Home',
              homeLogo: readCompetitorLogo(home),
              homeScore: readCompetitorScore(home),
              awayTeam: away?.team?.displayName || away?.team?.shortDisplayName || 'Away',
              awayLogo: readCompetitorLogo(away),
              awayScore: readCompetitorScore(away),
              kickoffAt: ev.date || '',
              state,
              statusDetail:
                comp?.status?.type?.shortDetail || comp?.status?.type?.detail || 'Scheduled',
              venue: comp?.venue?.fullName || '',
              broadcasts,
              matchUrl,
              ...(quickStats ? { stats: quickStats } : {}),
            };
          });
        }),
      );

      const stateOrder: Record<'in' | 'pre' | 'post', number> = { in: 0, pre: 1, post: 2 };
      const matches = settled
        .flatMap((s) => (s.status === 'fulfilled' ? s.value : []))
        .sort((a, b) => {
          if (stateOrder[a.state] !== stateOrder[b.state]) {
            return stateOrder[a.state] - stateOrder[b.state];
          }
          return Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt);
        });

      const allRejected = settled.length > 0 && settled.every((s) => s.status === 'rejected');
      if (allRejected || (matches.length === 0 && (sawRateLimit || anyNonOk))) {
        if (cached?.data) {
          return { status: 200, payload: cached.data };
        }
        if (sawRateLimit) {
          return {
            status: 429,
            retryAfterSec: 30,
            error: 'Live scores are temporarily rate-limited. Please wait a moment.',
          };
        }
        if (allRejected) {
          const firstErr = (settled[0] as PromiseRejectedResult).reason;
          const message =
            firstErr instanceof Error && firstErr.message
              ? firstErr.message
              : 'All upstream live score requests failed.';
          console.error('[LiveScores] All upstream fetches rejected:', firstErr);
          return { status: 502, error: `Unable to load live scores: ${message}` };
        }
      }

      // Fallback: if any live (in-progress) matches lack possession, fouls, or corners, pull ESPN summary in parallel (cap 6)
      const liveNeedingStats = matches
        .filter(
          (m) =>
            m.state === 'in' &&
            (!m.stats || !m.stats.possession || !m.stats.fouls || !m.stats.corners),
        )
        .slice(0, 6);
      if (liveNeedingStats.length > 0) {
        await Promise.allSettled(
          liveNeedingStats.map(async (m) => {
            const parts = m.id.split('_');
            const evId = parts[parts.length - 1] || '';
            if (!/^\d+$/.test(evId)) return;
            const sr = await fetch(
              `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(m.leagueCode)}/summary?event=${encodeURIComponent(evId)}`,
              { signal: AbortSignal.timeout(3500) },
            );
            if (!sr.ok) return;
            const sj = (await sr.json()) as {
              boxscore?: { teams?: Array<{ homeAway?: string; statistics?: EspnCompetitorStat[] }> };
            };
            const teams = sj.boxscore?.teams || [];
            const h = teams.find((t) => t.homeAway === 'home') || teams[0];
            const a = teams.find((t) => t.homeAway === 'away') || teams[1];
            const qs = extractQuickMatchStats(h?.statistics, a?.statistics);
            if (qs) {
              m.stats = { ...(m.stats || {}), ...qs };
            }
          }),
        );
      }

      let nextAvailableDate = '';
      if (matches.length === 0 && dateParam && !sawRateLimit) {
        const targetIso = `${dateParam.slice(0, 4)}-${dateParam.slice(4, 6)}-${dateParam.slice(6, 8)}`;
        const calendarDates: string[] = [];
        await Promise.allSettled(
          targetLeagues.slice(0, 5).map(async (lg) => {
            const r = await fetch(
              `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.code}/scoreboard`,
              { signal: AbortSignal.timeout(4000) },
            );
            if (!r.ok) return;
            const json = (await r.json()) as { leagues?: Array<{ calendar?: unknown[] }> };
            const cal = json.leagues?.[0]?.calendar || [];
            for (const entry of cal) {
              if (typeof entry === 'string' && /^\d{4}-\d{2}-\d{2}/.test(entry)) {
                const d = entry.slice(0, 10);
                if (d > targetIso) calendarDates.push(d);
              }
            }
          }),
        );
        if (calendarDates.length > 0) {
          calendarDates.sort();
          nextAvailableDate = calendarDates[0].replace(/-/g, '');
        }
      }

      const payload: ScoreboardPayload = {
        matches,
        updatedAt: new Date().toISOString(),
        leagues: SCOREBOARD_LEAGUES,
        requestedDate: dateParam,
        nextAvailableDate,
      };
      setScoreboardCacheEntry(cacheKey, payload);
      return { status: 200, payload };
    })().finally(() => {
      scoreboardInFlight.delete(cacheKey);
    });
    scoreboardInFlight.set(cacheKey, inFlight);
  }

  try {
    const result = await inFlight;
    if (result.status === 200 && result.payload) {
      res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
      res.json(result.payload);
      return;
    }
    if (cached?.data) {
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
      res.json(cached.data);
      return;
    }
    if (result.status === 429) {
      res.setHeader('Retry-After', String(result.retryAfterSec ?? 30));
    }
    res.status(result.status).json({ error: result.error || 'Unable to load live scores right now.' });
  } catch (err) {
    if (cached?.data) {
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
      res.json(cached.data);
      return;
    }
    console.error('[LiveScores] Server error:', err);
    const message = err instanceof Error && err.message ? err.message : 'Unexpected server error.';
    res.status(502).json({ error: `Unable to load live scores: ${message}` });
  }
});

// ---- Real Featured Upcoming Fixtures Across Top Competitions (cached 5 min) ----
const FEATURED_COMPETITIONS: Array<{
  code: string;
  name: 'Premier League' | 'La Liga' | 'Serie A' | 'Bundesliga' | 'Champions League';
  maxItems: number;
  prefix: string;
}> = [
  { code: 'eng.1', name: 'Premier League', maxItems: 6, prefix: 'pl' },
  { code: 'esp.1', name: 'La Liga', maxItems: 5, prefix: 'll' },
  { code: 'ita.1', name: 'Serie A', maxItems: 5, prefix: 'sa' },
  { code: 'ger.1', name: 'Bundesliga', maxItems: 4, prefix: 'bl' },
  { code: 'uefa.champions', name: 'Champions League', maxItems: 4, prefix: 'cl' },
];

const HOME_EXTRA_COMPETITIONS: Array<{
  code: string;
  name: string;
  maxItems: number;
  prefix: string;
}> = [
  { code: 'gha.1', name: 'Ghana Premier League', maxItems: 6, prefix: 'gh' },
];

let featuredCache: { at: number; ttlMs: number; data: unknown } | null = null;

function sanitizeShortCode(raw: string | undefined, fallbackName: string): string {
  const cleaned = (raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
  if (cleaned.length >= 2) return cleaned;
  const fromName = fallbackName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3);
  return fromName.length >= 2 ? fromName : 'FC';
}

function sanitizeHexColor(raw: string | undefined, fallback: string): string {
  const hex = (raw || '').replace(/[^0-9A-Fa-f]/g, '');
  if (hex.length === 6 && hex.toLowerCase() !== 'ffffff') {
    return `#${hex.toUpperCase()}`;
  }
  return fallback;
}

function sanitizeFormString(raw: string | undefined): string {
  return (raw || '')
    .toUpperCase()
    .replace(/[^WDL]/g, '')
    .slice(0, 5);
}

function americanToDecimal(raw: string | number | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const str = String(raw).trim().toUpperCase();
  if (!str) return null;
  if (str === 'EV' || str === 'EVEN') return '2.00';
  const num = Number(str.replace(/,/g, ''));
  if (!Number.isFinite(num) || num === 0) return null;
  const dec = num > 0 ? 1 + num / 100 : 1 + 100 / Math.abs(num);
  if (!Number.isFinite(dec) || dec <= 1.0 || dec > 100) return null;
  return dec.toFixed(2);
}

function extractEspn1x2Odds(
  oddsArr?: EspnOddsEntry[],
): { home: string; draw: string; away: string; provider?: string } | undefined {
  if (!Array.isArray(oddsArr) || oddsArr.length === 0) return undefined;
  for (const entry of oddsArr) {
    const ml = entry.moneyline;
    const rawHome =
      ml?.home?.close?.odds ?? ml?.home?.open?.odds ?? entry.homeTeamOdds?.moneyLine;
    const rawDraw =
      ml?.draw?.close?.odds ?? ml?.draw?.open?.odds ?? entry.drawOdds?.moneyLine;
    const rawAway =
      ml?.away?.close?.odds ?? ml?.away?.open?.odds ?? entry.awayTeamOdds?.moneyLine;
    const home = americanToDecimal(rawHome);
    const draw = americanToDecimal(rawDraw);
    const away = americanToDecimal(rawAway);
    if (home && draw && away) {
      const provider =
        typeof entry.provider?.name === 'string' && entry.provider.name.trim()
          ? entry.provider.name.trim().slice(0, 40)
          : undefined;
      return provider ? { home, draw, away, provider } : { home, draw, away };
    }
  }
  return undefined;
}

app.get('/api/featured-fixtures', async (_req: Request, res: Response) => {
  if (featuredCache && Date.now() - featuredCache.at < featuredCache.ttlMs) {
    res.json(featuredCache.data);
    return;
  }

  try {
    const todayIso = new Date().toISOString().slice(0, 10);
    const nowMs = Date.now() - 2 * 60 * 60 * 1000;

    const allHomeComps: Array<{
      code: string;
      name: string;
      maxItems: number;
      prefix: string;
      isCore: boolean;
    }> = [
      ...FEATURED_COMPETITIONS.map((c) => ({ ...c, isCore: true })),
      ...HOME_EXTRA_COMPETITIONS.map((c) => ({ ...c, isCore: false })),
    ];

    const results = await Promise.allSettled(
      allHomeComps.map(async (comp) => {
        const baseResp = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${comp.code}/scoreboard`,
          { signal: AbortSignal.timeout(5500) },
        );
        if (!baseResp.ok) {
          return {
            isCore: comp.isCore,
            fixtures: [] as Array<Record<string, unknown>>,
            categoryMatches: [] as Array<Record<string, unknown>>,
            meta: { code: comp.code, name: comp.name, logo: '', totalUpcoming: 0 },
          };
        }
        const baseJson = (await baseResp.json()) as {
          events?: EspnEvent[];
          leagues?: Array<{
            calendar?: unknown[];
            logos?: Array<{ href?: string; rel?: string[] }>;
          }>;
        };

        const rawLeagueLogo =
          baseJson.leagues?.[0]?.logos?.find((l) => l.rel?.includes('full'))?.href ||
          baseJson.leagues?.[0]?.logos?.[0]?.href ||
          '';
        const leagueLogo = isSafeLogoCdnUrl(rawLeagueLogo) ? rawLeagueLogo : '';

        const rawEvents: EspnEvent[] = [];
        const seenIds = new Set<string>();
        const pushEvents = (evs?: EspnEvent[]) => {
          for (const ev of evs || []) {
            const idKey = String(ev.id || ev.date || '');
            if (!idKey || seenIds.has(idKey)) continue;
            seenIds.add(idKey);
            rawEvents.push(ev);
          }
        };

        pushEvents(baseJson.events);

        const upcomingDates = (baseJson.leagues?.[0]?.calendar || [])
          .filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d))
          .map((d) => d.slice(0, 10))
          .filter((d) => d >= todayIso)
          .slice(0, 2);

        const hasFutureAlready = rawEvents.some((ev) => {
          const ts = Date.parse(ev.date || '');
          const st = ev.competitions?.[0]?.status?.type?.state;
          return Number.isFinite(ts) && ts >= nowMs && st !== 'post';
        });

        if (!hasFutureAlready && upcomingDates.length > 0) {
          const dateResps = await Promise.allSettled(
            upcomingDates.map(async (dateIso) => {
              const param = dateIso.replace(/-/g, '');
              const r = await fetch(
                `https://site.api.espn.com/apis/site/v2/sports/soccer/${comp.code}/scoreboard?dates=${param}`,
                { signal: AbortSignal.timeout(5000) },
              );
              if (!r.ok) return [];
              const j = (await r.json()) as { events?: EspnEvent[] };
              return j.events || [];
            }),
          );
          for (const dr of dateResps) {
            if (dr.status === 'fulfilled') pushEvents(dr.value);
          }
        }

        const futureSorted = rawEvents
          .filter((ev) => {
            const ts = Date.parse(ev.date || '');
            const st = ev.competitions?.[0]?.status?.type?.state;
            if (st === 'in') return true;
            return Number.isFinite(ts) && ts >= nowMs && st !== 'post';
          })
          .sort((a, b) => Date.parse(a.date || '') - Date.parse(b.date || ''));

        const mapped = futureSorted.slice(0, comp.maxItems).map((ev) => {
          const c = ev.competitions?.[0];
          const competitors = c?.competitors || [];
          const home = competitors.find((x) => x.homeAway === 'home') || competitors[0];
          const away = competitors.find((x) => x.homeAway === 'away') || competitors[1];
          const homeTeam = (home?.team?.displayName || home?.team?.shortDisplayName || 'Home')
            .trim()
            .slice(0, 40);
          const awayTeam = (away?.team?.displayName || away?.team?.shortDisplayName || 'Away')
            .trim()
            .slice(0, 40);
          const rawState = c?.status?.type?.state || 'pre';
          const status: 'scheduled' | 'live' | 'finished' =
            rawState === 'in' ? 'live' : rawState === 'post' ? 'finished' : 'scheduled';
          const stadium = (c?.venue?.fullName || comp.name).trim().slice(0, 60);
          const parsedKickoff = Date.parse(ev.date || '');
          const kickoffAt = Number.isFinite(parsedKickoff)
            ? new Date(parsedKickoff).toISOString()
            : new Date().toISOString();
          const safeEvId = String(ev.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
          const homeLogo = readCompetitorLogo(home);
          const awayLogo = readCompetitorLogo(away);
          const odds1x2 = extractEspn1x2Odds(c?.odds);
          const statusDetail =
            c?.status?.type?.shortDetail || c?.status?.type?.detail || '';
          const fixtureObj: Record<string, unknown> = {
            id: `${comp.prefix}_${safeEvId || `${Date.parse(kickoffAt)}`}`.slice(0, 64),
            matchday: 1,
            competition: comp.name,
            leagueCode: comp.code,
            leagueName: comp.name,
            ...(leagueLogo ? { leagueLogo } : {}),
            homeTeam: homeTeam.length >= 2 ? homeTeam : 'Home FC',
            homeShort: sanitizeShortCode(home?.team?.abbreviation, homeTeam),
            homeColor: sanitizeHexColor(home?.team?.color, '#0F172A'),
            ...(homeLogo ? { homeLogo } : {}),
            awayTeam: awayTeam.length >= 2 ? awayTeam : 'Away FC',
            awayShort: sanitizeShortCode(away?.team?.abbreviation, awayTeam),
            awayColor: sanitizeHexColor(away?.team?.color, '#0F7A4A'),
            ...(awayLogo ? { awayLogo } : {}),
            homeForm: sanitizeFormString(home?.form),
            awayForm: sanitizeFormString(away?.form),
            stadium: stadium.length >= 2 ? stadium : comp.name,
            kickoffAt,
            status,
            ...(statusDetail ? { statusDetail } : {}),
            ...(odds1x2 ? { odds1x2 } : {}),
          };
          if (status === 'live') {
            const hs = Number(readCompetitorScore(home));
            const as = Number(readCompetitorScore(away));
            if (Number.isFinite(hs)) fixtureObj.homeScore = Math.max(0, Math.min(20, Math.round(hs)));
            if (Number.isFinite(as)) fixtureObj.awayScore = Math.max(0, Math.min(20, Math.round(as)));
          }
          return fixtureObj;
        });

        return {
          isCore: comp.isCore,
          fixtures: comp.isCore ? mapped : [],
          categoryMatches: mapped,
          meta: {
            code: comp.code,
            name: comp.name,
            logo: leagueLogo,
            totalUpcoming: futureSorted.length,
          },
        };
      }),
    );

    const fulfilled = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));

    const fixtures = fulfilled
      .filter((r) => r.isCore)
      .flatMap((r) => r.fixtures)
      .sort((a, b) => Date.parse(String(a.kickoffAt)) - Date.parse(String(b.kickoffAt)));
    const categoryMatches = fulfilled
      .flatMap((r) => r.categoryMatches)
      .sort((a, b) => Date.parse(String(a.kickoffAt)) - Date.parse(String(b.kickoffAt)));
    const leagueMeta = fulfilled.map((r) => r.meta);
    const hasAnyLive = categoryMatches.some((m) => m.status === 'live');

    const payload = {
      fixtures,
      categoryMatches,
      leagueMeta,
      hasRealOdds: categoryMatches.some((f) => Boolean(f.odds1x2)),
      updatedAt: new Date().toISOString(),
    };
    featuredCache = { at: Date.now(), ttlMs: hasAnyLive ? 60 * 1000 : 5 * 60 * 1000, data: payload };
    res.json(payload);
  } catch (err) {
    console.error('[FeaturedFixtures] Error:', err);
    const detail = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
    res.status(502).json({ error: detail ? `Unable to load featured fixtures: ${detail}` : 'Unable to load real upcoming fixtures right now.' });
  }
});

// ---- Live League Standings (ESPN, cached 5 min) ----
const standingsCache = new Map<string, { at: number; data: unknown }>();
const STANDINGS_LEAGUES = [
  { code: 'eng.1', name: 'Premier League' },
  { code: 'esp.1', name: 'La Liga' },
  { code: 'ita.1', name: 'Serie A' },
  { code: 'ger.1', name: 'Bundesliga' },
  { code: 'fra.1', name: 'Ligue 1' },
  { code: 'uefa.champions', name: 'Champions League' },
  { code: 'ned.1', name: 'Eredivisie' },
  { code: 'por.1', name: 'Primeira Liga' },
  { code: 'usa.1', name: 'MLS' },
];

app.get('/api/standings', async (req: Request, res: Response) => {
  const rawLeague = typeof req.query.league === 'string' ? req.query.league.trim() : 'eng.1';
  const league = STANDINGS_LEAGUES.some((l) => l.code === rawLeague) ? rawLeague : 'eng.1';
  const leagueName = STANDINGS_LEAGUES.find((l) => l.code === league)?.name || 'Premier League';

  const cached = standingsCache.get(league);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
    res.json(cached.data);
    return;
  }

  try {
    const resp = await fetch(
      `https://site.api.espn.com/apis/v2/sports/soccer/${encodeURIComponent(league)}/standings`,
      { signal: AbortSignal.timeout(6000) },
    );
    if (!resp.ok) {
      res.status(502).json({ error: 'Could not load standings right now.' });
      return;
    }
    const json = (await resp.json()) as {
      children?: Array<{
        standings?: {
          entries?: Array<{
            team?: {
              id?: string;
              displayName?: string;
              shortDisplayName?: string;
              abbreviation?: string;
              logos?: Array<{ href?: string }>;
            };
            note?: { description?: string };
            stats?: Array<{ name?: string; value?: number; displayValue?: string }>;
          }>;
        };
      }>;
    };

    const entries = json.children?.[0]?.standings?.entries || [];
    const readStat = (stats: Array<{ name?: string; value?: number; displayValue?: string }>, name: string) =>
      stats.find((s) => s.name === name);

    const rows = entries
      .map((entry, idx) => {
        const stats = entry.stats || [];
        const rawLogo = entry.team?.logos?.[0]?.href || '';
        return {
          rank: Number(readStat(stats, 'rank')?.value ?? idx + 1),
          teamId: String(entry.team?.id || idx),
          teamName: entry.team?.displayName || entry.team?.shortDisplayName || 'Team',
          shortName: entry.team?.abbreviation || '',
          logo: isSafeLogoCdnUrl(rawLogo) ? rawLogo : '',
          gamesPlayed: Number(readStat(stats, 'gamesPlayed')?.value ?? 0),
          wins: Number(readStat(stats, 'wins')?.value ?? 0),
          draws: Number(readStat(stats, 'ties')?.value ?? 0),
          losses: Number(readStat(stats, 'losses')?.value ?? 0),
          goalsFor: Number(readStat(stats, 'pointsFor')?.value ?? 0),
          goalsAgainst: Number(readStat(stats, 'pointsAgainst')?.value ?? 0),
          goalDiff: String(readStat(stats, 'pointDifferential')?.displayValue || '0'),
          points: Number(readStat(stats, 'points')?.value ?? 0),
          note: entry.note?.description || '',
          overall: String(readStat(stats, 'overall')?.displayValue || ''),
        };
      })
      .sort((a, b) => a.rank - b.rank || b.points - a.points);

    const payload = {
      league,
      leagueName,
      leagues: STANDINGS_LEAGUES,
      rows,
      updatedAt: new Date().toISOString(),
    };
    standingsCache.set(league, { at: Date.now(), data: payload });
    res.json(payload);
  } catch (err) {
    console.error('[Standings] Error:', err);
    const detail = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
    res.status(502).json({ error: detail ? `Unable to load league standings: ${detail}` : 'Unable to load league standings right now.' });
  }
});

// ---- Match Details, Lineups, Key Events & Stats (ESPN summary, cached 2 min) ----
const matchDetailsCache = new Map<string, { at: number; ttlMs: number; data: unknown }>();
const matchDetailsInFlight = new Map<string, Promise<unknown>>();

app.get('/api/match-details/:league/:eventId', async (req: Request, res: Response) => {
  const league = String(req.params.league || '').trim();
  const eventId = String(req.params.eventId || '').trim();
  if (!ALLOWED_LEAGUE_CODES.has(league) || !/^\d{1,12}$/.test(eventId)) {
    res.status(400).json({ error: 'Invalid match identifier.' });
    return;
  }

  const cacheKey = `${league}:${eventId}`;
  const cached = matchDetailsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < cached.ttlMs) {
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    res.json(cached.data);
    return;
  }

  try {
    let promise = matchDetailsInFlight.get(cacheKey);
    if (!promise) {
      promise = (async () => {
        const resp = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(league)}/summary?event=${encodeURIComponent(eventId)}`,
          { signal: AbortSignal.timeout(6500) },
        );
        if (!resp.ok) {
          throw new Error(resp.status === 429 ? 'HTTP_429' : 'NOT_AVAILABLE');
        }
        return resp.json();
      })().finally(() => {
        matchDetailsInFlight.delete(cacheKey);
      });
      matchDetailsInFlight.set(cacheKey, promise);
    }

    const rawData = await promise;
    const data = rawData as {
      header?: {
        links?: Array<{ href?: string }>;
        competitions?: Array<{
          date?: string;
          status?: { type?: { state?: string; shortDetail?: string; detail?: string } };
          competitors?: EspnCompetitor[];
          details?: Array<{
            clock?: { displayValue?: string };
            type?: { text?: string };
            team?: { displayName?: string; id?: string };
            athletesInvolved?: Array<{ displayName?: string }>;
            scoringPlay?: boolean;
            yellowCard?: boolean;
            redCard?: boolean;
          }>;
        }>;
      };
      boxscore?: {
        teams?: Array<{
          team?: { id?: string; displayName?: string };
          statistics?: Array<{ name?: string; label?: string; displayValue?: string }>;
        }>;
      };
      rosters?: Array<{
        team?: { displayName?: string; logo?: string; logos?: Array<{ href?: string }> };
        formation?: string;
        roster?: Array<{
          starter?: boolean;
          jersey?: string;
          position?: { abbreviation?: string; name?: string };
          athlete?: { displayName?: string };
        }>;
      }>;
      lastFiveGames?: Array<{
        team?: { id?: string; displayName?: string };
        events?: Array<{
          atVs?: string;
          gameDate?: string;
          score?: string;
          gameResult?: string;
          opponent?: { displayName?: string; shortDisplayName?: string };
        }>;
      }>;
      gameInfo?: {
        venue?: { fullName?: string };
        attendance?: number;
        officials?: Array<{ fullName?: string }>;
      };
      broadcasts?: Array<{ names?: string[] }>;
    };

    const comp = data.header?.competitions?.[0];
    const competitors = comp?.competitors || [];
    const home = competitors.find((c) => c.homeAway === 'home') || competitors[0];
    const away = competitors.find((c) => c.homeAway === 'away') || competitors[1];
    const rawState = comp?.status?.type?.state || 'pre';
    const state: 'pre' | 'in' | 'post' =
      rawState === 'in' ? 'in' : rawState === 'post' ? 'post' : 'pre';

    const desiredStats = [
      { name: 'possessionPct', label: 'Possession %' },
      { name: 'totalShots', label: 'Total Shots' },
      { name: 'shotsOnTarget', label: 'Shots on Target' },
      { name: 'wonCorners', label: 'Corners' },
      { name: 'foulsCommitted', label: 'Fouls' },
      { name: 'yellowCards', label: 'Yellow Cards' },
      { name: 'saves', label: 'Saves' },
    ];
    const bxTeams = data.boxscore?.teams || [];
    const homeBx = bxTeams.find((t) => t.team?.id === home?.team?.id) || bxTeams[0];
    const awayBx = bxTeams.find((t) => t.team?.id === away?.team?.id) || bxTeams[1];

    const stats = desiredStats
      .map((ds) => {
        const hs = homeBx?.statistics?.find((s) => s.name === ds.name)?.displayValue;
        const as = awayBx?.statistics?.find((s) => s.name === ds.name)?.displayValue;
        if (hs === undefined && as === undefined) return null;
        return {
          name: ds.name,
          label: ds.label,
          homeValue: hs ?? '0',
          awayValue: as ?? '0',
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const lineups = (data.rosters || []).slice(0, 2).map((r) => {
      const rawLogo = r.team?.logo || r.team?.logos?.[0]?.href || '';
      return {
        teamName: r.team?.displayName || 'Team',
        logo: isSafeLogoCdnUrl(rawLogo) ? rawLogo : '',
        formation: r.formation || '',
        players: (r.roster || [])
          .filter((p) => Boolean(p.athlete?.displayName))
          .slice(0, 18)
          .map((p) => ({
            name: p.athlete?.displayName || '',
            jersey: String(p.jersey || ''),
            position: p.position?.abbreviation || '',
            starter: Boolean(p.starter),
          })),
      };
    });

    const keyEvents = (comp?.details || []).slice(0, 20).map((ev) => {
      const actor = ev.athletesInvolved?.map((a) => a.displayName).filter(Boolean).join(', ') || '';
      const eventType = ev.scoringPlay
        ? 'Goal'
        : ev.redCard
          ? 'Red Card'
          : ev.yellowCard
            ? 'Yellow Card'
            : ev.type?.text || 'Event';
      return {
        minute: ev.clock?.displayValue || '',
        type: eventType,
        team: ev.team?.displayName || '',
        text: actor || ev.type?.text || '',
      };
    });

    const mapForm = (entry?: { events?: Array<{ atVs?: string; gameDate?: string; score?: string; gameResult?: string; opponent?: { displayName?: string; shortDisplayName?: string } }> }) =>
      (entry?.events || []).slice(0, 5).map((e) => ({
        opponent: e.opponent?.shortDisplayName || e.opponent?.displayName || 'Opponent',
        score: e.score || '',
        outcome: (e.gameResult === 'W' || e.gameResult === 'D' || e.gameResult === 'L' ? e.gameResult : '') as 'W' | 'D' | 'L' | '',
        date: e.gameDate || '',
      }));

    const l5 = data.lastFiveGames || [];
    const homeL5 = l5.find((x) => x.team?.id === home?.team?.id) || l5[0];
    const awayL5 = l5.find((x) => x.team?.id === away?.team?.id) || l5[1];

    const broadcasts = (data.broadcasts || [])
      .flatMap((b) => (Array.isArray(b.names) ? b.names : []))
      .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
      .slice(0, 5);

    const matchUrl =
      data.header?.links?.find((l) => typeof l.href === 'string' && isSafeHttpUrl(l.href))?.href || '';

    const payload = {
      eventId,
      leagueCode: league,
      leagueName: LEAGUE_NAME_BY_CODE.get(league) || league,
      homeTeam: home?.team?.displayName || home?.team?.shortDisplayName || 'Home',
      homeLogo: readCompetitorLogo(home),
      homeScore: readCompetitorScore(home),
      awayTeam: away?.team?.displayName || away?.team?.shortDisplayName || 'Away',
      awayLogo: readCompetitorLogo(away),
      awayScore: readCompetitorScore(away),
      kickoffAt: comp?.date || '',
      state,
      statusDetail: comp?.status?.type?.shortDetail || comp?.status?.type?.detail || 'Scheduled',
      venue: data.gameInfo?.venue?.fullName || '',
      attendance: data.gameInfo?.attendance ? data.gameInfo.attendance.toLocaleString('en-US') : '',
      officials: (data.gameInfo?.officials || [])
        .map((o) => o.fullName || '')
        .filter(Boolean)
        .slice(0, 3),
      broadcasts,
      stats,
      lineups,
      keyEvents,
      homeForm: mapForm(homeL5),
      awayForm: mapForm(awayL5),
      matchUrl,
    };

    const ttlMs = state === 'in' ? 60 * 1000 : 3 * 60 * 1000;
    matchDetailsCache.set(cacheKey, { at: Date.now(), ttlMs, data: payload });
    if (matchDetailsCache.size > 80) {
      const oldest = matchDetailsCache.keys().next().value;
      if (oldest !== undefined) matchDetailsCache.delete(oldest);
    }
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    res.json(payload);
  } catch (err) {
    if (cached?.data) {
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
      res.json(cached.data);
      return;
    }
    if (err instanceof Error && err.message === 'HTTP_429') {
      res.setHeader('Retry-After', '20');
      res.status(429).json({ error: 'Match stats are temporarily rate-limited. Please wait a moment.' });
      return;
    }
    if (err instanceof Error && err.message === 'NOT_AVAILABLE') {
      res.status(502).json({ error: 'Match details are not available yet.' });
      return;
    }
    console.error('[MatchDetails] Error:', err);
    const detail = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
    res.status(502).json({ error: detail ? `Unable to load match details: ${detail}` : 'Unable to load match details right now.' });
  }
});

// ---- Auto-Check Final Scores for Published Fixtures & AI Track Record ----
const COMP_TO_ESPN: Record<string, string> = {
  'premier league': 'eng.1',
  'la liga': 'esp.1',
  'serie a': 'ita.1',
  bundesliga: 'ger.1',
  'champions league': 'uefa.champions',
  'ligue 1': 'fra.1',
  mls: 'usa.1',
};

interface CachedTeamBoxscore {
  possessionPct: number | null;
  shotsOnTarget: number | null;
  totalShots: number | null;
  corners: number | null;
}

const eventBoxscoreCache = new Map<
  string,
  { at: number; byTeamId: Record<string, CachedTeamBoxscore>; byTeamKey: Record<string, CachedTeamBoxscore> }
>();
const fixtureH2hCache = new Map<string, { at: number; data: unknown }>();

function stripClubSuffix(key: string): string {
  return key
    .replace(/\b(fc|cf|sc|ac|afc|bc|cd|ud|fk|sk|sv|vfb|vfl|tsg|rb|rc|as|ss|us|ssc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clubKeysMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  const sa = stripClubSuffix(a);
  const sb = stripClubSuffix(b);
  if (!sa || !sb) return false;
  return sa === sb || sa.includes(sb) || sb.includes(sa);
}

function parseOptionalMetric(raw: string | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const num = Number.parseFloat(raw.replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? num : null;
}

function averageMetric(values: Array<number | null>, digits = 1): number | null {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return null;
  const avg = valid.reduce((sum, v) => sum + v, 0) / valid.length;
  const factor = Math.pow(10, digits);
  return Math.round(avg * factor) / factor;
}

async function fetchEventBoxscores(
  leagueCode: string,
  eventId: string,
): Promise<{ byTeamId: Record<string, CachedTeamBoxscore>; byTeamKey: Record<string, CachedTeamBoxscore> } | null> {
  if (!ALLOWED_LEAGUE_CODES.has(leagueCode) || !/^\d{1,12}$/.test(eventId)) return null;
  const key = `${leagueCode}:${eventId}`;
  const cached = eventBoxscoreCache.get(key);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
    return { byTeamId: cached.byTeamId, byTeamKey: cached.byTeamKey };
  }
  try {
    const resp = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueCode)}/summary?event=${encodeURIComponent(eventId)}`,
      { signal: AbortSignal.timeout(5500) },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      boxscore?: {
        teams?: Array<{
          team?: { id?: string; displayName?: string; shortDisplayName?: string };
          statistics?: Array<{ name?: string; displayValue?: string }>;
        }>;
      };
    };
    const byTeamId: Record<string, CachedTeamBoxscore> = {};
    const byTeamKey: Record<string, CachedTeamBoxscore> = {};
    for (const entry of data.boxscore?.teams || []) {
      const stats = entry.statistics || [];
      const readStat = (name: string) =>
        parseOptionalMetric(stats.find((s) => s.name === name)?.displayValue);
      const parsed: CachedTeamBoxscore = {
        possessionPct: readStat('possessionPct'),
        shotsOnTarget: readStat('shotsOnTarget'),
        totalShots: readStat('totalShots'),
        corners: readStat('wonCorners'),
      };
      if (
        parsed.possessionPct === null &&
        parsed.shotsOnTarget === null &&
        parsed.totalShots === null &&
        parsed.corners === null
      ) {
        continue;
      }
      if (entry.team?.id) byTeamId[String(entry.team.id)] = parsed;
      const dn = normalizeClubKey(entry.team?.displayName || '');
      const sn = normalizeClubKey(entry.team?.shortDisplayName || '');
      if (dn) byTeamKey[dn] = parsed;
      if (sn) byTeamKey[sn] = parsed;
    }
    const stored = { at: Date.now(), byTeamId, byTeamKey };
    eventBoxscoreCache.set(key, stored);
    return { byTeamId, byTeamKey };
  } catch {
    return null;
  }
}

function findDirectoryTeam(
  teams: DirectoryTeam[],
  rawName: string,
  preferredLeagueCode: string,
): DirectoryTeam | null {
  const target = normalizeClubKey(rawName);
  if (!target) return null;
  const preferredPool = preferredLeagueCode
    ? teams.filter((t) => t.leagueCode === preferredLeagueCode)
    : [];
  const checkPool = (pool: DirectoryTeam[]) => {
    const exact = pool.find((t) => normalizeClubKey(t.name) === target || normalizeClubKey(t.shortName) === target);
    if (exact) return exact;
    return (
      pool.find(
        (t) =>
          clubKeysMatch(normalizeClubKey(t.name), target) ||
          clubKeysMatch(normalizeClubKey(t.shortName), target),
      ) || null
    );
  };
  return checkPool(preferredPool) || checkPool(teams);
}

app.get('/api/fixture-h2h-stats', async (req: Request, res: Response) => {
  const homeTeam = typeof req.query.homeTeam === 'string' ? req.query.homeTeam.trim().slice(0, 60) : '';
  const awayTeam = typeof req.query.awayTeam === 'string' ? req.query.awayTeam.trim().slice(0, 60) : '';
  const competition = typeof req.query.competition === 'string' ? req.query.competition.trim().slice(0, 60) : '';
  const fixtureId = typeof req.query.fixtureId === 'string' ? req.query.fixtureId.trim().slice(0, 64) : '';
  const fallbackHomeForm = sanitizeFormString(
    typeof req.query.homeForm === 'string' ? req.query.homeForm : undefined,
  );
  const fallbackAwayForm = sanitizeFormString(
    typeof req.query.awayForm === 'string' ? req.query.awayForm : undefined,
  );

  if (homeTeam.length < 2 || awayTeam.length < 2) {
    res.status(400).json({ error: 'Both home and away team names are required.' });
    return;
  }

  const preferredLeagueCode = COMP_TO_ESPN[competition.toLowerCase()] || '';
  const cacheKey = `${preferredLeagueCode}|${normalizeClubKey(homeTeam)}|${normalizeClubKey(awayTeam)}|${fixtureId}`;
  const cached = fixtureH2hCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
    res.json(cached.data);
    return;
  }

  const emptySide = (teamName: string, formString: string) => {
    let wins = 0;
    let draws = 0;
    let losses = 0;
    for (const ch of formString) {
      if (ch === 'W') wins += 1;
      else if (ch === 'D') draws += 1;
      else if (ch === 'L') losses += 1;
    }
    return {
      teamName,
      formString,
      wins,
      draws,
      losses,
      goalsFor: 0,
      goalsAgainst: 0,
      possessionPct: null as number | null,
      shotsOnTarget: null as number | null,
      totalShots: null as number | null,
      corners: null as number | null,
      statsSampleSize: 0,
      recentMatches: [] as Array<{
        date: string;
        opponent: string;
        score: string;
        outcome: 'W' | 'D' | 'L';
        isHome: boolean;
        competition: string;
      }>,
    };
  };

  try {
    const dir = await fetchGlobalDirectory();
    const homeDir = findDirectoryTeam(dir.teams, homeTeam, preferredLeagueCode);
    const awayDir = findDirectoryTeam(dir.teams, awayTeam, preferredLeagueCode);
    const eventIdMatch = fixtureId.match(/_(\d{4,12})$/);
    const fixtureEventId = eventIdMatch ? eventIdMatch[1] : '';

    const fetchTeamRecentEvents = async (team: DirectoryTeam | null): Promise<EspnEvent[]> => {
      if (!team || !ALLOWED_LEAGUE_CODES.has(team.leagueCode)) return [];
      const resp = await fetch(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(team.leagueCode)}/teams/${encodeURIComponent(team.id)}/schedule`,
        { signal: AbortSignal.timeout(5500) },
      ).catch(() => null);
      if (!resp || !resp.ok) return [];
      const json = (await resp.json()) as { events?: EspnEvent[] };
      return json.events || [];
    };

    const [fixtureBox, homeEvents, awayEvents] = await Promise.all([
      fixtureEventId && preferredLeagueCode
        ? fetchEventBoxscores(preferredLeagueCode, fixtureEventId)
        : Promise.resolve(null),
      fetchTeamRecentEvents(homeDir),
      fetchTeamRecentEvents(awayDir),
    ]);

    const parseCompletedForTeam = (
      events: EspnEvent[],
      teamId: string,
      teamNameKey: string,
      fallbackComp: string,
    ) => {
      const completed = events
        .filter((ev) => ev.competitions?.[0]?.status?.type?.state === 'post' && Boolean(ev.id))
        .sort((a, b) => Date.parse(b.date || '') - Date.parse(a.date || ''));

      const matches: Array<{
        eventId: string;
        date: string;
        opponent: string;
        score: string;
        outcome: 'W' | 'D' | 'L';
        isHome: boolean;
        competition: string;
        goalsFor: number;
        goalsAgainst: number;
      }> = [];

      for (const ev of completed.slice(0, 6)) {
        const cs = ev.competitions?.[0]?.competitors || [];
        const mine =
          cs.find((c) => String(c.team?.id || '') === teamId) ||
          cs.find((c) => clubKeysMatch(normalizeClubKey(c.team?.displayName || ''), teamNameKey));
        const opp = cs.find((c) => c !== mine);
        if (!mine || !opp) continue;
        const gf = Number(readCompetitorScore(mine));
        const ga = Number(readCompetitorScore(opp));
        if (!Number.isFinite(gf) || !Number.isFinite(ga)) continue;
        const outcome: 'W' | 'D' | 'L' = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
        matches.push({
          eventId: String(ev.id || '').replace(/[^0-9]/g, ''),
          date: ev.date || '',
          opponent: opp.team?.shortDisplayName || opp.team?.displayName || 'Opponent',
          score: `${Math.round(gf)}–${Math.round(ga)}`,
          outcome,
          isHome: mine.homeAway === 'home',
          competition: ev.season?.slug || fallbackComp,
          goalsFor: Math.round(gf),
          goalsAgainst: Math.round(ga),
        });
      }
      return matches.slice(0, 5);
    };

    const homeKey = normalizeClubKey(homeDir?.name || homeTeam);
    const awayKey = normalizeClubKey(awayDir?.name || awayTeam);

    const homeRecent = homeDir
      ? parseCompletedForTeam(homeEvents, homeDir.id, homeKey, homeDir.leagueName)
      : [];
    const awayRecent = awayDir
      ? parseCompletedForTeam(awayEvents, awayDir.id, awayKey, awayDir.leagueName)
      : [];

    // Extract real head-to-head meetings from both teams' schedules
    const meetingMap = new Map<
      string,
      {
        date: string;
        competition: string;
        homeTeam: string;
        awayTeam: string;
        homeScore: number;
        awayScore: number;
      }
    >();
    const scanMeetings = (events: EspnEvent[], fallbackComp: string) => {
      for (const ev of events) {
        const comp = ev.competitions?.[0];
        if (comp?.status?.type?.state !== 'post') continue;
        const cs = comp.competitors || [];
        const h = cs.find((c) => c.homeAway === 'home') || cs[0];
        const a = cs.find((c) => c.homeAway === 'away') || cs[1];
        const eh = normalizeClubKey(h?.team?.displayName || h?.team?.shortDisplayName || '');
        const ea = normalizeClubKey(a?.team?.displayName || a?.team?.shortDisplayName || '');
        const matchesPair =
          (clubKeysMatch(eh, homeKey) && clubKeysMatch(ea, awayKey)) ||
          (clubKeysMatch(eh, awayKey) && clubKeysMatch(ea, homeKey));
        if (!matchesPair) continue;
        const hs = Number(readCompetitorScore(h));
        const as = Number(readCompetitorScore(a));
        if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;
        const mKey = String(ev.id || `${ev.date}_${eh}_${ea}`);
        if (meetingMap.has(mKey)) continue;
        meetingMap.set(mKey, {
          date: ev.date || '',
          competition: ev.season?.slug || fallbackComp,
          homeTeam: h?.team?.shortDisplayName || h?.team?.displayName || 'Home',
          awayTeam: a?.team?.shortDisplayName || a?.team?.displayName || 'Away',
          homeScore: Math.round(hs),
          awayScore: Math.round(as),
        });
      }
    };
    scanMeetings(homeEvents, homeDir?.leagueName || competition || 'Match');
    scanMeetings(awayEvents, awayDir?.leagueName || competition || 'Match');

    const meetings = Array.from(meetingMap.values())
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .slice(0, 4);

    // Check if the current fixture itself already has live/final boxscore stats
    const lookupBox = (
      box: { byTeamId: Record<string, CachedTeamBoxscore>; byTeamKey: Record<string, CachedTeamBoxscore> } | null,
      dirTeam: DirectoryTeam | null,
      teamKey: string,
    ): CachedTeamBoxscore | null => {
      if (!box) return null;
      if (dirTeam?.id && box.byTeamId[dirTeam.id]) return box.byTeamId[dirTeam.id];
      if (box.byTeamKey[teamKey]) return box.byTeamKey[teamKey];
      const fuzzyKey = Object.keys(box.byTeamKey).find((k) => clubKeysMatch(k, teamKey));
      return fuzzyKey ? box.byTeamKey[fuzzyKey] : null;
    };

    const liveHomeBox = lookupBox(fixtureBox, homeDir, homeKey);
    const liveAwayBox = lookupBox(fixtureBox, awayDir, awayKey);

    let sourceMode: 'live_match' | 'recent_average' | 'partial' = 'recent_average';
    let sampleLabel = 'Avg per match (recent games)';
    let homeStats: CachedTeamBoxscore[] = [];
    let awayStats: CachedTeamBoxscore[] = [];

    if (liveHomeBox && liveAwayBox) {
      sourceMode = 'live_match';
      sampleLabel = 'Current match boxscore';
      homeStats = [liveHomeBox];
      awayStats = [liveAwayBox];
    } else {
      const fetchSideSamples = async (
        recent: typeof homeRecent,
        dirTeam: DirectoryTeam | null,
        teamKey: string,
      ) => {
        if (!dirTeam || !ALLOWED_LEAGUE_CODES.has(dirTeam.leagueCode)) return [] as CachedTeamBoxscore[];
        const sampleEvents = recent.slice(0, 3).filter((m) => /^\d{1,12}$/.test(m.eventId));
        const fetched = await Promise.all(
          sampleEvents.map((m) => fetchEventBoxscores(dirTeam.leagueCode, m.eventId)),
        );
        return fetched
          .map((bx) => lookupBox(bx, dirTeam, teamKey))
          .filter((item): item is CachedTeamBoxscore => Boolean(item));
      };

      [homeStats, awayStats] = await Promise.all([
        fetchSideSamples(homeRecent, homeDir, homeKey),
        fetchSideSamples(awayRecent, awayDir, awayKey),
      ]);

      const maxSample = Math.max(homeStats.length, awayStats.length);
      if (homeStats.length === 0 && awayStats.length === 0) {
        sourceMode = 'partial';
        sampleLabel = 'Match stats update close to kickoff';
      } else {
        sourceMode = 'recent_average';
        sampleLabel = `Avg over last ${maxSample} match${maxSample === 1 ? '' : 'es'}`;
      }
    }

    const buildSummary = (
      teamName: string,
      recent: typeof homeRecent,
      samples: CachedTeamBoxscore[],
      fallbackForm: string,
    ) => {
      if (recent.length === 0) {
        const base = emptySide(teamName, fallbackForm);
        return {
          ...base,
          possessionPct: averageMetric(samples.map((s) => s.possessionPct), 0),
          shotsOnTarget: averageMetric(samples.map((s) => s.shotsOnTarget), 1),
          totalShots: averageMetric(samples.map((s) => s.totalShots), 1),
          corners: averageMetric(samples.map((s) => s.corners), 1),
          statsSampleSize: samples.length,
        };
      }
      const formString = recent.map((m) => m.outcome).join('');
      return {
        teamName,
        formString,
        wins: recent.filter((m) => m.outcome === 'W').length,
        draws: recent.filter((m) => m.outcome === 'D').length,
        losses: recent.filter((m) => m.outcome === 'L').length,
        goalsFor: recent.reduce((s, m) => s + m.goalsFor, 0),
        goalsAgainst: recent.reduce((s, m) => s + m.goalsAgainst, 0),
        possessionPct: averageMetric(samples.map((s) => s.possessionPct), sourceMode === 'live_match' ? 0 : 1),
        shotsOnTarget: averageMetric(samples.map((s) => s.shotsOnTarget), sourceMode === 'live_match' ? 0 : 1),
        totalShots: averageMetric(samples.map((s) => s.totalShots), sourceMode === 'live_match' ? 0 : 1),
        corners: averageMetric(samples.map((s) => s.corners), sourceMode === 'live_match' ? 0 : 1),
        statsSampleSize: samples.length,
        recentMatches: recent.map(({ date, opponent, score, outcome, isHome, competition: compName }) => ({
          date,
          opponent,
          score,
          outcome,
          isHome,
          competition: compName,
        })),
      };
    };

    const payload = {
      sourceMode,
      sampleLabel,
      home: buildSummary(homeTeam, homeRecent, homeStats, fallbackHomeForm),
      away: buildSummary(awayTeam, awayRecent, awayStats, fallbackAwayForm),
      meetings,
      updatedAt: new Date().toISOString(),
    };

    fixtureH2hCache.set(cacheKey, { at: Date.now(), data: payload });
    res.json(payload);
  } catch {
    res.json({
      sourceMode: 'partial',
      sampleLabel: 'Stats temporarily unavailable',
      home: emptySide(homeTeam, fallbackHomeForm),
      away: emptySide(awayTeam, fallbackAwayForm),
      meetings: [],
      updatedAt: new Date().toISOString(),
    });
  }
});


app.post('/api/fixtures/check-results', async (req: Request, res: Response) => {
  const body = req.body as {
    items?: Array<{
      id?: unknown;
      competition?: unknown;
      homeTeam?: unknown;
      awayTeam?: unknown;
      kickoffAt?: unknown;
    }>;
  };
  const items = Array.isArray(body?.items) ? body.items.slice(0, 40) : [];
  if (items.length === 0) {
    res.json({ results: [] });
    return;
  }

  // Group needed (league, yyyymmdd) scoreboard fetches
  const fetchesNeeded = new Set<string>();
  const normalizedItems = items
    .map((item) => {
      const id = typeof item.id === 'string' ? item.id.trim().slice(0, 64) : '';
      const comp = typeof item.competition === 'string' ? item.competition.trim().toLowerCase() : '';
      const homeTeam = typeof item.homeTeam === 'string' ? item.homeTeam.trim() : '';
      const awayTeam = typeof item.awayTeam === 'string' ? item.awayTeam.trim() : '';
      const kickoffAt = typeof item.kickoffAt === 'string' ? item.kickoffAt.trim() : '';
      const leagueCode = COMP_TO_ESPN[comp] || '';
      const ts = Date.parse(kickoffAt);
      const dateStr = Number.isFinite(ts)
        ? new Date(ts).toISOString().slice(0, 10).replace(/-/g, '')
        : '';
      if (id && leagueCode && dateStr) {
        fetchesNeeded.add(`${leagueCode}:${dateStr}`);
      }
      return { id, leagueCode, dateStr, homeTeam, awayTeam };
    })
    .filter((x) => x.id && x.leagueCode && x.dateStr);

  const eventsByKey = new Map<string, EspnEvent[]>();
  await Promise.allSettled(
    Array.from(fetchesNeeded).slice(0, 15).map(async (key) => {
      const [lg, dt] = key.split(':');
      const r = await fetch(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(lg)}/scoreboard?dates=${encodeURIComponent(dt)}`,
        { signal: AbortSignal.timeout(5500) },
      );
      if (!r.ok) return;
      const d = (await r.json()) as { events?: EspnEvent[] };
      eventsByKey.set(key, d.events || []);
    }),
  );

  const matchedResults: Array<{
    id: string;
    homeScore: number;
    awayScore: number;
    status: 'finished';
  }> = [];

  for (const item of normalizedItems) {
    const events = eventsByKey.get(`${item.leagueCode}:${item.dateStr}`) || [];
    const targetH = normalizeClubKey(item.homeTeam);
    const targetA = normalizeClubKey(item.awayTeam);
    const found = events.find((ev) => {
      const cs = ev.competitions?.[0]?.competitors || [];
      const h = cs.find((c) => c.homeAway === 'home') || cs[0];
      const a = cs.find((c) => c.homeAway === 'away') || cs[1];
      const eh = normalizeClubKey(h?.team?.displayName || h?.team?.shortDisplayName || '');
      const ea = normalizeClubKey(a?.team?.displayName || a?.team?.shortDisplayName || '');
      return (
        (eh === targetH || eh.includes(targetH) || targetH.includes(eh)) &&
        (ea === targetA || ea.includes(targetA) || targetA.includes(ea))
      );
    });
    if (!found) continue;
    const comp = found.competitions?.[0];
    if (comp?.status?.type?.state !== 'post') continue;
    const cs = comp.competitors || [];
    const h = cs.find((c) => c.homeAway === 'home') || cs[0];
    const a = cs.find((c) => c.homeAway === 'away') || cs[1];
    const hs = Number(readCompetitorScore(h));
    const as = Number(readCompetitorScore(a));
    if (Number.isFinite(hs) && Number.isFinite(as)) {
      matchedResults.push({
        id: item.id,
        homeScore: Math.max(0, Math.min(20, Math.round(hs))),
        awayScore: Math.max(0, Math.min(20, Math.round(as))),
        status: 'finished',
      });
    }
  }

  res.json({ results: matchedResults, checkedCount: normalizedItems.length });
});

// ---- Quantitative Prediction Engine, Live ESPN Stats & Bounded Caches ----
const AI_CACHE_MAX = 100;
const PERF_CACHE_TTL_MS = 30 * 60 * 1000;
const ACCA_CACHE_TTL_MS = 5 * 60 * 1000;
const HISTORY_CACHE_TTL_MS = 10 * 60 * 1000;

interface CacheEntry<T> {
  at: number;
  data: T;
}

const perfCache = new Map<string, CacheEntry<Record<string, unknown>>>();
const perfInFlight = new Map<string, Promise<Record<string, unknown> | null>>();
const accaCache = new Map<string, CacheEntry<Record<string, unknown>>>();
const historyCache = new Map<string, CacheEntry<Record<string, unknown>>>();
const historyInFlight = new Map<string, Promise<Record<string, unknown> | null>>();

function setBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, data: T): void {
  if (map.size >= AI_CACHE_MAX) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { at: Date.now(), data });
}

function getBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, ttlMs: number): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > ttlMs) {
    map.delete(key);
    return null;
  }
  return entry.data;
}

function normalizeProbabilities(home: number, draw: number, away: number): {
  homePct: number;
  drawPct: number;
  awayPct: number;
} {
  const h = Number.isFinite(home) && home >= 0 ? home : 0;
  const d = Number.isFinite(draw) && draw >= 0 ? draw : 0;
  const a = Number.isFinite(away) && away >= 0 ? away : 0;
  const total = h + d + a;
  if (total <= 0) return { homePct: 40, drawPct: 28, awayPct: 32 };
  const hPct = Math.round((h / total) * 100);
  const dPct = Math.round((d / total) * 100);
  let aPct = 100 - hPct - dPct;
  if (aPct < 0) {
    const adjust = -aPct;
    aPct = 0;
    if (hPct >= dPct) return { homePct: Math.max(0, hPct - adjust), drawPct: dPct, awayPct: 0 };
    return { homePct: hPct, drawPct: Math.max(0, dPct - adjust), awayPct: 0 };
  }
  return { homePct: hPct, drawPct: dPct, awayPct: aPct };
}

function parseOddsToDecimal(raw: string): number | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;
  // Fractional e.g. "6/4"
  const fracMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den > 0 && num > 0) return 1 + num / den;
  }
  // American e.g. "+150" or "-120"
  if (/^[+-]\d{3,}$/.test(cleaned)) {
    const am = Number(cleaned);
    if (am >= 100) return 1 + am / 100;
    if (am <= -100) return 1 + 100 / Math.abs(am);
  }
  // Decimal e.g. "2.15"
  const decMatch = cleaned.match(/\d+(?:\.\d+)?/);
  if (decMatch) {
    const val = Number(decMatch[0]);
    if (Number.isFinite(val) && val > 1.01 && val <= 100) return val;
  }
  return null;
}

function computeVigFreeProbabilities(
  homeOddsRaw: string,
  drawOddsRaw: string,
  awayOddsRaw: string,
): {
  probabilities: { homePct: number; drawPct: number; awayPct: number };
  bookmakerMarginPct: number;
} | null {
  const hDec = parseOddsToDecimal(homeOddsRaw);
  const dDec = parseOddsToDecimal(drawOddsRaw);
  const aDec = parseOddsToDecimal(awayOddsRaw);
  if (!hDec || !dDec || !aDec) return null;
  const hImp = 1 / hDec;
  const dImp = 1 / dDec;
  const aImp = 1 / aDec;
  const overround = hImp + dImp + aImp;
  if (!Number.isFinite(overround) || overround < 0.8 || overround > 1.5) return null;
  return {
    probabilities: normalizeProbabilities(hImp, dImp, aImp),
    bookmakerMarginPct: Number(((overround - 1) * 100).toFixed(1)),
  };
}

interface VerifiedMatchRow {
  date: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  opponent: string;
  score: string;
  teamGoals: number;
  oppGoals: number;
  outcome: 'W' | 'D' | 'L';
  isHome: boolean;
  venue: string;
}

interface VerifiedTeamStats {
  team: DirectoryTeam;
  recentMatches: VerifiedMatchRow[];
  recentForm: string;
  wins: number;
  draws: number;
  losses: number;
  goalsScored: number;
  goalsConceded: number;
  cleanSheets: number;
  avgGoalsFor: number;
  avgGoalsAgainst: number;
  weightedGF: number;
  weightedGA: number;
  attackRating: number;
  defenseRating: number;
  standingRank?: number;
  standingPpg?: number;
  standingRecord?: string;
}

interface MatchQuantModel {
  expectedGoals: { home: number; away: number };
  probabilities: { homePct: number; drawPct: number; awayPct: number };
  bttsPct: number;
  over25Pct: number;
  topScores: Array<{ score: string; pct: number }>;
  predictedHomeGoals: number;
  predictedAwayGoals: number;
}

function poissonPmf(lambda: number, k: number): number {
  const safeLambda = Math.max(0.05, lambda);
  let fact = 1;
  for (let i = 2; i <= k; i += 1) fact *= i;
  return (Math.pow(safeLambda, k) * Math.exp(-safeLambda)) / fact;
}

function computeMatchQuantModel(
  home: VerifiedTeamStats,
  away: VerifiedTeamStats,
  options?: { neutralVenue?: boolean },
): MatchQuantModel {
  const leagueAvgGoals = 1.38;
  // Blend recent weighted output with baseline to avoid extreme small-sample spikes
  const homeAttRatio = (0.72 * home.weightedGF + 0.28 * leagueAvgGoals) / leagueAvgGoals;
  const homeDefRatio = (0.72 * home.weightedGA + 0.28 * leagueAvgGoals) / leagueAvgGoals;
  const awayAttRatio = (0.72 * away.weightedGF + 0.28 * leagueAvgGoals) / leagueAvgGoals;
  const awayDefRatio = (0.72 * away.weightedGA + 0.28 * leagueAvgGoals) / leagueAvgGoals;

  // Gentle strength adjustment from standings points-per-game when available for both teams
  let ppgEdge = 0;
  if (
    typeof home.standingPpg === 'number' &&
    typeof away.standingPpg === 'number' &&
    home.standingPpg > 0 &&
    away.standingPpg > 0
  ) {
    ppgEdge = Math.max(-0.22, Math.min(0.22, (home.standingPpg - away.standingPpg) * 0.14));
  }

  const homeAdv = options?.neutralVenue ? 1.0 : 1.12;
  const awayPen = options?.neutralVenue ? 1.0 : 0.92;

  const homeXg = Math.max(
    0.35,
    Math.min(3.45, leagueAvgGoals * homeAttRatio * awayDefRatio * homeAdv * (1 + ppgEdge)),
  );
  const awayXg = Math.max(
    0.3,
    Math.min(3.2, leagueAvgGoals * awayAttRatio * homeDefRatio * awayPen * (1 - ppgEdge)),
  );

  const maxGoals = 6;
  let pHome = 0;
  let pDraw = 0;
  let pAway = 0;
  let pBtts = 0;
  let pOver25 = 0;
  const scores: Array<{ score: string; prob: number; h: number; a: number }> = [];

  for (let h = 0; h <= maxGoals; h += 1) {
    const ph = poissonPmf(homeXg, h);
    for (let a = 0; a <= maxGoals; a += 1) {
      const pa = poissonPmf(awayXg, a);
      // Slight Dixon-Coles low-score correlation adjustment
      let rho = 1.0;
      if (h === 0 && a === 0) rho = 1.08;
      else if (h === 1 && a === 1) rho = 1.06;
      else if ((h === 1 && a === 0) || (h === 0 && a === 1)) rho = 0.96;
      const p = ph * pa * rho;

      if (h > a) pHome += p;
      else if (h === a) pDraw += p;
      else pAway += p;

      if (h > 0 && a > 0) pBtts += p;
      if (h + a >= 3) pOver25 += p;
      scores.push({ score: `${h}-${a}`, prob: p, h, a });
    }
  }

  const sumMass = Math.max(0.0001, pHome + pDraw + pAway);
  scores.sort((x, y) => y.prob - x.prob);
  const best = scores[0] || { h: 1, a: 1, score: '1-1', prob: 0.12 };

  return {
    expectedGoals: {
      home: Number(homeXg.toFixed(2)),
      away: Number(awayXg.toFixed(2)),
    },
    probabilities: normalizeProbabilities(pHome, pDraw, pAway),
    bttsPct: Math.round((pBtts / sumMass) * 100),
    over25Pct: Math.round((pOver25 / sumMass) * 100),
    topScores: scores.slice(0, 4).map((s) => ({
      score: s.score,
      pct: Math.round((s.prob / sumMass) * 100),
    })),
    predictedHomeGoals: best.h,
    predictedAwayGoals: best.a,
  };
}

function findTeamInDirectory(dir: GlobalDirectoryCache, rawName: string): DirectoryTeam | null {
  const rawNorm = normalizeClubKey(rawName);
  if (!rawNorm) return null;
  const norm = SEARCH_ALIASES[rawNorm] || rawNorm;

  const exact = dir.teams.find(
    (t) => normalizeClubKey(t.name) === norm || normalizeClubKey(t.shortName) === norm,
  );
  if (exact) return exact;

  const starts = dir.teams.find(
    (t) => normalizeClubKey(t.name).startsWith(norm) || normalizeClubKey(t.shortName).startsWith(norm),
  );
  if (starts) return starts;

  const contains = dir.teams.find(
    (t) => normalizeClubKey(t.name).includes(norm) || norm.includes(normalizeClubKey(t.shortName)),
  );
  return contains || null;
}

async function fetchStandingsEntryForTeam(
  leagueCode: string,
  teamId: string,
): Promise<{ rank?: number; ppg?: number; record?: string } | null> {
  try {
    const cached = standingsCache.get(leagueCode) as { at: number; data?: { rows?: Array<Record<string, unknown>> } } | undefined;
    let jsonEntries: Array<{
      team?: { id?: string };
      stats?: Array<{ name?: string; value?: number }>;
    }> | null = null;

    if (cached && Date.now() - cached.at < 10 * 60 * 1000 && Array.isArray(cached.data?.rows)) {
      const row = cached.data.rows.find((r) => String(r.teamId || '') === teamId);
      if (row) {
        const gp = Number(row.played || 0);
        const pts = Number(row.points || 0);
        return {
          rank: Number(row.rank || 0) || undefined,
          ppg: gp > 0 ? Number((pts / gp).toFixed(2)) : undefined,
          record: `${row.wins ?? 0}W-${row.draws ?? 0}D-${row.losses ?? 0}L (${pts} pts)`,
        };
      }
    }

    const resp = await fetch(
      `https://site.api.espn.com/apis/v2/sports/soccer/${encodeURIComponent(leagueCode)}/standings`,
      { signal: AbortSignal.timeout(3500) },
    );
    if (!resp.ok) return null;
    const stJson = (await resp.json()) as {
      children?: Array<{
        standings?: {
          entries?: Array<{
            team?: { id?: string };
            stats?: Array<{ name?: string; value?: number }>;
          }>;
        };
      }>;
    };
    jsonEntries = stJson.children?.[0]?.standings?.entries || [];
    const hit = jsonEntries.find((e) => String(e.team?.id || '') === teamId);
    if (!hit?.stats) return null;
    const getVal = (n: string) => Number(hit.stats?.find((s) => s.name === n)?.value ?? NaN);
    const rank = getVal('rank');
    const gp = getVal('gamesPlayed');
    const wins = getVal('wins');
    const draws = getVal('ties');
    const losses = getVal('losses');
    const pts = getVal('points');
    return {
      rank: Number.isFinite(rank) ? rank : undefined,
      ppg: Number.isFinite(gp) && gp > 0 && Number.isFinite(pts) ? Number((pts / gp).toFixed(2)) : undefined,
      record:
        Number.isFinite(wins) && Number.isFinite(draws) && Number.isFinite(losses) && Number.isFinite(pts)
          ? `${wins}W-${draws}D-${losses}L (${pts} pts)`
          : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchVerifiedTeamStats(
  rawTeamName: string,
  maxMatches = 8,
): Promise<VerifiedTeamStats | null> {
  try {
    const dir = await fetchGlobalDirectory();
    const team = findTeamInDirectory(dir, rawTeamName);
    if (!team) return null;

    const leagueCode = team.leagueCode;
    const teamId = team.id;

    const [schedResp, standing] = await Promise.all([
      fetch(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueCode)}/teams/${encodeURIComponent(teamId)}/schedule?limit=15`,
        { signal: AbortSignal.timeout(4000) },
      ).catch(() => null),
      fetchStandingsEntryForTeam(leagueCode, teamId),
    ]);

    if (!schedResp || !schedResp.ok) return null;
    const data = (await schedResp.json()) as { events?: EspnEvent[] };
    const events = Array.isArray(data.events) ? data.events : [];

    const completed: VerifiedMatchRow[] = [];
    for (const ev of events) {
      const comp = ev.competitions?.[0];
      if (!comp || comp.status?.type?.state !== 'post') continue;
      const competitors = comp.competitors || [];
      const self = competitors.find((c) => String(c.team?.id) === teamId) || competitors[0];
      const opp = competitors.find((c) => c !== self) || competitors[1];
      if (!self || !opp) continue;
      const selfScore = Number(readCompetitorScore(self));
      const oppScore = Number(readCompetitorScore(opp));
      if (!Number.isFinite(selfScore) || !Number.isFinite(oppScore)) continue;
      const isHome = self.homeAway === 'home';
      const home = competitors.find((c) => c.homeAway === 'home') || self;
      const away = competitors.find((c) => c.homeAway === 'away') || opp;
      const hGoals = readCompetitorScore(home);
      const aGoals = readCompetitorScore(away);
      const outcome: 'W' | 'D' | 'L' =
        selfScore > oppScore ? 'W' : selfScore < oppScore ? 'L' : 'D';
      const rawDate = ev.date ? new Date(ev.date) : null;
      const dateStr =
        rawDate && Number.isFinite(rawDate.getTime())
          ? rawDate.toISOString().slice(0, 10)
          : '';
      completed.push({
        date: dateStr,
        competition: ev.season?.slug?.includes('champions')
          ? 'Champions League'
          : team.leagueName,
        homeTeam: home.team?.displayName || home.team?.shortDisplayName || team.name,
        awayTeam: away.team?.displayName || away.team?.shortDisplayName || 'Opponent',
        opponent: opp.team?.displayName || opp.team?.shortDisplayName || 'Opponent',
        score: `${hGoals}-${aGoals}`,
        teamGoals: selfScore,
        oppGoals: oppScore,
        outcome,
        isHome,
        venue: comp.venue?.fullName || '',
      });
    }

    // Most recent first
    completed.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const slice = completed.slice(0, Math.max(3, Math.min(10, maxMatches)));
    if (slice.length === 0) return null;

    let wins = 0;
    let draws = 0;
    let losses = 0;
    let goalsScored = 0;
    let goalsConceded = 0;
    let cleanSheets = 0;
    let wSum = 0;
    let wGf = 0;
    let wGa = 0;

    slice.forEach((m, idx) => {
      if (m.outcome === 'W') wins += 1;
      else if (m.outcome === 'D') draws += 1;
      else losses += 1;
      goalsScored += m.teamGoals;
      goalsConceded += m.oppGoals;
      if (m.oppGoals === 0) cleanSheets += 1;
      const weight = Math.pow(0.86, idx);
      wSum += weight;
      wGf += m.teamGoals * weight;
      wGa += m.oppGoals * weight;
    });

    const n = slice.length;
    const avgGF = goalsScored / n;
    const avgGA = goalsConceded / n;
    const weightedGF = wSum > 0 ? wGf / wSum : avgGF;
    const weightedGA = wSum > 0 ? wGa / wSum : avgGA;
    const csRate = cleanSheets / n;

    const attackRating = Math.max(25, Math.min(96, Math.round(40 + weightedGF * 22)));
    const defenseRating = Math.max(
      25,
      Math.min(96, Math.round(88 - weightedGA * 24 + csRate * 14)),
    );

    return {
      team,
      recentMatches: slice,
      recentForm: slice
        .slice(0, 6)
        .map((m) => m.outcome)
        .join(''),
      wins,
      draws,
      losses,
      goalsScored,
      goalsConceded,
      cleanSheets,
      avgGoalsFor: Number(avgGF.toFixed(2)),
      avgGoalsAgainst: Number(avgGA.toFixed(2)),
      weightedGF: Number(weightedGF.toFixed(2)),
      weightedGA: Number(weightedGA.toFixed(2)),
      attackRating,
      defenseRating,
      standingRank: standing?.rank,
      standingPpg: standing?.ppg,
      standingRecord: standing?.record,
    };
  } catch {
    return null;
  }
}

// ---- Free Daily AI Pick of the Day (1 Gemini call cached per UTC day) ----
let dailyPickCache: { dateKey: string; pick: Record<string, unknown> } | null = null;
let dailyPickInFlight: Promise<Record<string, unknown> | null> | null = null;

async function buildDailyAiPick(dateKey: string): Promise<Record<string, unknown> | null> {
  const ai = getGeminiClient();
  if (!ai) return null;

  // Fetch the next real upcoming fixture across top leagues
  const candidateLeagues = [
    { code: 'eng.1', name: 'Premier League' },
    { code: 'esp.1', name: 'La Liga' },
    { code: 'ita.1', name: 'Serie A' },
    { code: 'ger.1', name: 'Bundesliga' },
    { code: 'uefa.champions', name: 'Champions League' },
    { code: 'fra.1', name: 'Ligue 1' },
  ];

  let target: {
    id: string;
    eventId: string;
    leagueCode: string;
    competition: string;
    homeTeam: string;
    awayTeam: string;
    homeForm: string;
    awayForm: string;
    stadium: string;
    kickoffAt: string;
  } | null = null;

  const nowMs = Date.now() - 30 * 60 * 1000;
  for (const lg of candidateLeagues) {
    const baseResp = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.code}/scoreboard`,
      { signal: AbortSignal.timeout(5500) },
    ).catch(() => null);
    if (!baseResp || !baseResp.ok) continue;
    const json = (await baseResp.json()) as { events?: EspnEvent[] };
    const nextEv = (json.events || [])
      .filter((ev) => {
        const ts = Date.parse(ev.date || '');
        const st = ev.competitions?.[0]?.status?.type?.state;
        return Number.isFinite(ts) && ts >= nowMs && st !== 'post';
      })
      .sort((a, b) => Date.parse(a.date || '') - Date.parse(b.date || ''))[0];
    if (nextEv && nextEv.id) {
      const c = nextEv.competitions?.[0];
      const cs = c?.competitors || [];
      const h = cs.find((x) => x.homeAway === 'home') || cs[0];
      const a = cs.find((x) => x.homeAway === 'away') || cs[1];
      target = {
        id: `potd_${dateKey.replace(/-/g, '')}_${String(nextEv.id).slice(0, 12)}`,
        eventId: String(nextEv.id),
        leagueCode: lg.code,
        competition: lg.name,
        homeTeam: h?.team?.displayName || 'Home Team',
        awayTeam: a?.team?.displayName || 'Away Team',
        homeForm: sanitizeFormString(h?.form),
        awayForm: sanitizeFormString(a?.form),
        stadium: c?.venue?.fullName || lg.name,
        kickoffAt: new Date(Date.parse(nextEv.date || '')).toISOString(),
      };
      break;
    }
  }

  if (!target && featuredCache && typeof featuredCache.data === 'object' && featuredCache.data !== null) {
    const list = (featuredCache.data as { fixtures?: Array<Record<string, unknown>> }).fixtures || [];
    const first = list[0];
    if (first) {
      const rawComp = String(first.competition || 'Premier League');
      const matchedLg = candidateLeagues.find((l) => l.name.toLowerCase() === rawComp.toLowerCase());
      target = {
        id: `potd_${dateKey.replace(/-/g, '')}_${String(first.id || '').slice(0, 16)}`,
        eventId: '',
        leagueCode: matchedLg?.code || 'eng.1',
        competition: rawComp,
        homeTeam: String(first.homeTeam || 'Home Team'),
        awayTeam: String(first.awayTeam || 'Away Team'),
        homeForm: sanitizeFormString(typeof first.homeForm === 'string' ? first.homeForm : undefined),
        awayForm: sanitizeFormString(typeof first.awayForm === 'string' ? first.awayForm : undefined),
        stadium: String(first.stadium || ''),
        kickoffAt: String(first.kickoffAt || new Date().toISOString()),
      };
    }
  }

  if (!target) return null;

  // Pull real verified recent form and standings directly from ESPN so analysis is grounded and fast
  const contextLines: string[] = [];
  if (target.homeForm || target.awayForm) {
    contextLines.push(
      `Current form codes (W/D/L): ${target.homeTeam}: ${target.homeForm || 'N/A'}, ${target.awayTeam}: ${target.awayForm || 'N/A'}.`,
    );
  }

  const [summaryResp, standingsResp] = await Promise.allSettled([
    target.eventId
      ? fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(target.leagueCode)}/summary?event=${encodeURIComponent(target.eventId)}`,
          { signal: AbortSignal.timeout(5500) },
        )
      : Promise.resolve(null),
    fetch(
      `https://site.api.espn.com/apis/v2/sports/soccer/${encodeURIComponent(target.leagueCode)}/standings`,
      { signal: AbortSignal.timeout(5500) },
    ),
  ]);

  if (summaryResp.status === 'fulfilled' && summaryResp.value && summaryResp.value.ok) {
    const sJson = (await summaryResp.value.json()) as {
      lastFiveGames?: Array<{
        team?: { displayName?: string };
        events?: Array<{
          score?: string;
          gameResult?: string;
          opponent?: { shortDisplayName?: string; displayName?: string };
          gameDate?: string;
        }>;
      }>;
    };
    for (const block of sJson.lastFiveGames || []) {
      const tName = block.team?.displayName || '';
      const evs = (block.events || [])
        .slice(0, 5)
        .map((e) => `${e.gameResult || '?'} ${e.score || ''} vs ${e.opponent?.shortDisplayName || e.opponent?.displayName || 'opp'}`)
        .join('; ');
      if (tName && evs) {
        contextLines.push(`${tName} last 5: ${evs}.`);
      }
    }
  }

  if (standingsResp.status === 'fulfilled' && standingsResp.value.ok) {
    const stJson = (await standingsResp.value.json()) as {
      children?: Array<{
        standings?: {
          entries?: Array<{
            team?: { displayName?: string };
            stats?: Array<{ name?: string; value?: number; displayValue?: string }>;
          }>;
        };
      }>;
    };
    const entries = stJson.children?.[0]?.standings?.entries || [];
    const hKey = normalizeClubKey(target.homeTeam);
    const aKey = normalizeClubKey(target.awayTeam);
    for (const entry of entries) {
      const name = entry.team?.displayName || '';
      const nk = normalizeClubKey(name);
      if (!nk || (nk !== hKey && nk !== aKey && !nk.includes(hKey) && !hKey.includes(nk) && !nk.includes(aKey) && !aKey.includes(nk))) {
        continue;
      }
      const st = entry.stats || [];
      const val = (n: string) => st.find((x) => x.name === n)?.value ?? '?';
      contextLines.push(
        `Standings - ${name}: #${val('rank')}, ${val('gamesPlayed')} GP, ${val('wins')}W-${val('ties')}D-${val('losses')}L, GF ${val('pointsFor')} / GA ${val('pointsAgainst')}, ${val('points')} pts.`,
      );
    }
  }

  const [homeStats, awayStats] = await Promise.all([
    fetchVerifiedTeamStats(target.homeTeam, 6),
    fetchVerifiedTeamStats(target.awayTeam, 6),
  ]);
  const quantModel =
    homeStats && awayStats ? computeMatchQuantModel(homeStats, awayStats) : null;
  if (quantModel) {
    contextLines.push(
      `Poisson xG model: ${target.homeTeam} ${quantModel.expectedGoals.home} xG vs ${target.awayTeam} ${quantModel.expectedGoals.away} xG | Win/Draw/Away: ${quantModel.probabilities.homePct}%/${quantModel.probabilities.drawPct}%/${quantModel.probabilities.awayPct}% | BTTS: ${quantModel.bttsPct}% | Over 2.5: ${quantModel.over25Pct}% | Top scores: ${quantModel.topScores.map((s) => `${s.score} (${s.pct}%)`).join(', ')}.`,
    );
  }

  const interaction = await ai.interactions.create(
    {
      model: 'gemini-helium',
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
      system_instruction:
        'You are Alpha Odds’ chief football analyst creating one concise free Daily Match Spotlight. Base your prediction strictly on the verified fixture, standings, recent results, and Poisson xG metrics provided. Do not invent facts or claim guaranteed wins.',
      input: [
        `Analyze the upcoming ${target.competition} match: ${target.homeTeam} (home) vs ${target.awayTeam} (away) at ${target.stadium}, kickoff ${target.kickoffAt}.`,
        contextLines.length > 0 ? `Verified live match data:\n${contextLines.join('\n')}` : '',
        'Return one realistic full-time scoreline prediction (integer goals 0..8), normalized probabilities summing to 100, confidence (Low/Medium/High), a concise recommendedPick (e.g. "Home Win & Under 3.5" or "Draw"), a 2-sentence summary grounded in the stats above, and 3 crisp keyFactors.',
      ]
        .filter(Boolean)
        .join('\n\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            predictedHomeGoals: { type: 'integer' },
            predictedAwayGoals: { type: 'integer' },
            confidence: { type: 'string', enum: ['Low', 'Medium', 'High'] },
            recommendedPick: { type: 'string' },
            summary: { type: 'string' },
            keyFactors: { type: 'array', items: { type: 'string' } },
            probabilities: {
              type: 'object',
              properties: {
                homePct: { type: 'integer' },
                drawPct: { type: 'integer' },
                awayPct: { type: 'integer' },
              },
              required: ['homePct', 'drawPct', 'awayPct'],
            },
          },
          required: [
            'predictedHomeGoals',
            'predictedAwayGoals',
            'confidence',
            'recommendedPick',
            'summary',
            'keyFactors',
            'probabilities',
          ],
        },
      },
    },
    { signal: AbortSignal.timeout(18000) },
  );

  if (!interaction.output_text) return null;
  const parsed = extractJsonObject(interaction.output_text);
  const rawProbs =
    parsed.probabilities && typeof parsed.probabilities === 'object'
      ? (parsed.probabilities as { homePct?: number; drawPct?: number; awayPct?: number })
      : null;
  const normalizedProbs = rawProbs
    ? normalizeProbabilities(
        Number(rawProbs.homePct ?? 40),
        Number(rawProbs.drawPct ?? 30),
        Number(rawProbs.awayPct ?? 30),
      )
    : quantModel?.probabilities || { homePct: 40, drawPct: 30, awayPct: 30 };

  return {
    dateKey,
    fixtureId: target.id,
    competition: target.competition,
    homeTeam: target.homeTeam,
    awayTeam: target.awayTeam,
    stadium: target.stadium,
    kickoffAt: target.kickoffAt,
    predictedHomeGoals: Math.max(0, Math.min(8, Math.round(Number(parsed.predictedHomeGoals ?? quantModel?.predictedHomeGoals ?? 1)))),
    predictedAwayGoals: Math.max(0, Math.min(8, Math.round(Number(parsed.predictedAwayGoals ?? quantModel?.predictedAwayGoals ?? 1)))),
    confidence:
      parsed.confidence === 'High' || parsed.confidence === 'Low' ? parsed.confidence : 'Medium',
    recommendedPick: String(parsed.recommendedPick || 'Match Outcome').slice(0, 80),
    summary: String(parsed.summary || '').slice(0, 420),
    keyFactors: Array.isArray(parsed.keyFactors)
      ? parsed.keyFactors.map((f) => String(f)).slice(0, 4)
      : [],
    probabilities: normalizedProbs,
    ...(quantModel
      ? {
          expectedGoals: quantModel.expectedGoals,
          bttsPct: quantModel.bttsPct,
          over25Pct: quantModel.over25Pct,
        }
      : {}),
    generatedAt: new Date().toISOString(),
  };
}

app.get('/api/pick-of-the-day', async (_req: Request, res: Response) => {
  const dateKey = new Date().toISOString().slice(0, 10);
  if (dailyPickCache && dailyPickCache.dateKey === dateKey) {
    res.json({ pick: dailyPickCache.pick });
    return;
  }

  try {
    if (!dailyPickInFlight) {
      dailyPickInFlight = buildDailyAiPick(dateKey).finally(() => {
        dailyPickInFlight = null;
      });
    }
    const pick = await dailyPickInFlight;
    if (!pick) {
      res.status(503).json({ error: 'Daily AI Pick is temporarily unavailable.' });
      return;
    }
    dailyPickCache = { dateKey, pick };
    res.json({ pick });
  } catch (error) {
    const mapped = formatUpstreamError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- Official Match Video Highlights Feed (ScoreBat v3, cached 3 min) ----
let cachedVideos: { at: number; videos: unknown[] } | null = null;

app.get('/api/match-videos', async (_req: Request, res: Response) => {
  if (cachedVideos && Date.now() - cachedVideos.at < 3 * 60 * 1000) {
    res.json({ videos: cachedVideos.videos, updatedAt: new Date(cachedVideos.at).toISOString() });
    return;
  }

  try {
    const resp = await fetch('https://www.scorebat.com/video-api/v3/', {
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) {
      res.json({ videos: [], updatedAt: new Date().toISOString() });
      return;
    }
    const data = (await resp.json()) as {
      response?: Array<{
        title?: string;
        competition?: string;
        date?: string;
        thumbnail?: string;
        matchviewUrl?: string;
        videos?: Array<{ title?: string; embed?: string }>;
      }>;
    };

    const videos = (data.response || [])
      .map((item, idx) => {
        const firstVideo = item.videos?.[0];
        const embedUrl = firstVideo?.embed ? extractScorebatEmbedSrc(firstVideo.embed) : '';
        const title = (item.title || '').trim();
        if (!title || !embedUrl) return null;
        const parts = title.split(/\s+[-–]\s+/);
        const homeTeam = (parts[0] || '').trim();
        const awayTeam = (parts.slice(1).join(' - ') || '').trim();
        const thumbnail =
          typeof item.thumbnail === 'string' && isSafeHttpUrl(item.thumbnail)
            ? item.thumbnail
            : '';
        const matchviewUrl =
          typeof item.matchviewUrl === 'string' && isSafeScorebatEmbedUrl(item.matchviewUrl)
            ? item.matchviewUrl
            : embedUrl;
        return {
          id: `vid_${idx}_${Buffer.from(title).toString('base64url').slice(0, 12)}`,
          title,
          competition: (item.competition || 'Football').trim(),
          date: item.date || '',
          thumbnail,
          homeTeam,
          awayTeam,
          embedUrl,
          matchviewUrl,
          videoTitle: (firstVideo?.title || 'Highlights').trim(),
        };
      })
      .filter((v): v is NonNullable<typeof v> => Boolean(v))
      .slice(0, 30);

    cachedVideos = { at: Date.now(), videos };
    res.json({ videos, updatedAt: new Date(cachedVideos.at).toISOString() });
  } catch {
    res.json({ videos: [], updatedAt: new Date().toISOString() });
  }
});

// ---- Check Signed-In User's Current Paid Status ----
app.get('/api/payments/status', async (req: Request, res: Response) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller || !caller.emailVerified) {
    res.json({ active: false });
    return;
  }

  if (caller.email === ADMIN_EMAIL && caller.emailVerified) {
    res.json({ active: true, tier: 'vvvip', isAdmin: true, remainingCredits: null });
    return;
  }

  const earnedReferralCredits = await countFirestoreReferralClaims(caller.uid, caller.idToken);
  const referralUsed = usageByRef.get(`ref_${caller.uid}`) || 0;
  const referralRemaining = Math.max(0, earnedReferralCredits - referralUsed);

  const storedPass = verifiedPassesByUid.get(caller.uid);
  if (storedPass && Date.parse(storedPass.expiresAt) > Date.now()) {
    const tierCfg = TIER_CONFIG[storedPass.tier];
    const used = usageByRef.get(storedPass.reference) || 0;
    const isUnlimited = storedPass.tier === 'vvvip';
    const remaining = isUnlimited ? null : Math.max(0, tierCfg.creditsTotal - used);
    if (isUnlimited || (remaining !== null && remaining > 0)) {
      res.json({
        active: true,
        tier: storedPass.tier,
        expiresAt: storedPass.expiresAt,
        remainingCredits: remaining,
        referralCreditsEarned: earnedReferralCredits,
        referralCreditsRemaining: referralRemaining,
        passToken: signPassToken(storedPass),
      });
      return;
    }
  }

  const ent = await hasActiveFirestoreEntitlement(caller.uid, caller.idToken);
  if (ent.active && ent.tier) {
    const tierCfg = TIER_CONFIG[ent.tier];
    const refKey = `ent_${caller.uid}_${ent.tier}`;
    const used = usageByRef.get(refKey) || 0;
    const isUnlimited = ent.tier === 'vvvip';
    const remaining = isUnlimited ? null : Math.max(0, tierCfg.creditsTotal - used);
    if (isUnlimited || (remaining !== null && remaining > 0)) {
      res.json({
        active: true,
        tier: ent.tier,
        remainingCredits: remaining,
        referralCreditsEarned: earnedReferralCredits,
        referralCreditsRemaining: referralRemaining,
      });
      return;
    }
  }

  if (referralRemaining > 0) {
    res.json({
      active: true,
      tier: 'starter',
      isReferralOnly: true,
      remainingCredits: referralRemaining,
      referralCreditsEarned: earnedReferralCredits,
      referralCreditsRemaining: referralRemaining,
    });
    return;
  }

  res.json({
    active: false,
    referralCreditsEarned: earnedReferralCredits,
    referralCreditsRemaining: 0,
  });
});

// ---- Initialize Paystack GHS Checkout ----
app.post('/api/payments/initialize', async (req: Request, res: Response) => {
  const paystackKey = getPaystackKey();
  if (!paystackKey) {
    res.status(503).json({
      error: 'Instant Paystack checkout is not configured yet. Add PAYSTACK_SECRET_KEY in Settings > Secrets, or pay via Mobile Money transfer below.',
    });
    return;
  }

  const caller = await verifyFirebaseCaller(req);
  if (!caller || !caller.emailVerified) {
    res.status(401).json({ error: 'Please sign in with a verified Google account to purchase a plan.' });
    return;
  }

  const body = req.body as { tier?: unknown };
  const tierId = typeof body?.tier === 'string' ? body.tier : '';
  if (!(tierId in TIER_CONFIG)) {
    res.status(400).json({ error: 'Invalid plan selected.' });
    return;
  }

  const tier = TIER_CONFIG[tierId as TierId];
  const reference = `ao_${tier.id}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const callbackUrl = getSafeCallbackUrl(req);

  try {
    const resp = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${paystackKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: caller.email,
        amount: tier.amountPesewas,
        currency: 'GHS',
        reference,
        callback_url: `${callbackUrl}?paystack_ref=${encodeURIComponent(reference)}`,
        channels: ['mobile_money', 'card', 'bank'],
        metadata: {
          uid: caller.uid,
          tier: tier.id,
          plan: tier.name,
          priceGhs: tier.priceGhs,
          durationDays: tier.durationDays,
        },
      }),
    });

    const data = (await resp.json()) as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string; reference?: string };
    };

    if (!resp.ok || !data.status || !data.data?.authorization_url || !isSafePaystackUrl(data.data.authorization_url)) {
      res.status(502).json({
        error: data.message || 'Could not start Paystack checkout. Please try again.',
      });
      return;
    }

    res.json({
      authorizationUrl: data.data.authorization_url,
      reference: data.data.reference || reference,
      tier: tier.id,
      amountGhs: tier.priceGhs,
    });
  } catch (err) {
    console.error('[PaymentsInit] Error:', err);
    const detail = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
    res.status(502).json({ error: detail ? `Unable to reach Paystack: ${detail}` : 'Unable to reach Paystack right now.' });
  }
});

// ---- Verify Paystack GHS Transaction & Issue Server-Signed Pass ----
app.post('/api/payments/verify', async (req: Request, res: Response) => {
  const paystackKey = getPaystackKey();
  if (!paystackKey) {
    res.status(503).json({
      error: 'Paystack verification is not configured on this server.',
    });
    return;
  }

  const caller = await verifyFirebaseCaller(req);
  if (!caller || !caller.emailVerified) {
    res.status(401).json({ error: 'Please sign in to verify your payment.' });
    return;
  }

  const body = req.body as { reference?: unknown };
  const reference = typeof body?.reference === 'string' ? body.reference.trim() : '';
  if (!/^[a-zA-Z0-9_-]{6,120}$/.test(reference)) {
    res.status(400).json({ error: 'Invalid payment reference.' });
    return;
  }

  const existingOwner = verifiedPaystackRefs.get(reference);
  if (existingOwner && existingOwner !== caller.uid) {
    res.status(403).json({ error: 'This payment reference belongs to another account.' });
    return;
  }

  try {
    const resp = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: { Authorization: `Bearer ${paystackKey}` },
      },
    );
    const data = (await resp.json()) as {
      status?: boolean;
      data?: {
        status?: string;
        amount?: number;
        currency?: string;
        reference?: string;
        metadata?: { uid?: string; tier?: string };
      };
    };

    const tx = data.data;
    if (!resp.ok || !data.status || !tx || tx.status !== 'success') {
      res.status(402).json({ error: 'Payment has not been completed yet.' });
      return;
    }

    const metaTier = tx.metadata?.tier || '';
    const metaUid = tx.metadata?.uid || '';
    if (!(metaTier in TIER_CONFIG)) {
      res.status(400).json({ error: 'Payment tier could not be verified.' });
      return;
    }
    if (metaUid && metaUid !== caller.uid) {
      res.status(403).json({ error: 'This transaction does not belong to the signed-in account.' });
      return;
    }

    const tier = TIER_CONFIG[metaTier as TierId];
    if (tx.currency !== 'GHS' || tx.amount !== tier.amountPesewas) {
      res.status(402).json({
        error: `Expected GHS ${tier.priceGhs} payment for ${tier.name}. Verification failed.`,
      });
      return;
    }

    verifiedPaystackRefs.set(reference, caller.uid);

    const expiresAt = new Date(Date.now() + tier.durationDays * 24 * 60 * 60 * 1000).toISOString();
    const passPayload: PassPayload = {
      uid: caller.uid,
      tier: tier.id,
      amountGhs: tier.priceGhs,
      reference,
      expiresAt,
    };
    verifiedPassesByUid.set(caller.uid, passPayload);
    if (!usageByRef.has(reference)) {
      usageByRef.set(reference, 0);
    }
    const passToken = signPassToken(passPayload);
    const used = usageByRef.get(reference) || 0;
    const remainingCredits = tier.id === 'vvvip' ? null : Math.max(0, tier.creditsTotal - used);

    res.json({
      verified: true,
      passToken,
      tier: tier.id,
      amountGhs: tier.priceGhs,
      creditsTotal: tier.creditsTotal,
      remainingCredits,
      reference,
      expiresAt,
    });
  } catch (err) {
    console.error('[PaymentsVerify] Error:', err);
    const detail = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
    res.status(502).json({ error: detail ? `Unable to verify payment with Paystack: ${detail}` : 'Unable to verify payment with Paystack right now.' });
  }
});

// ---- Pay-Per-Unlock Verification (GH₵5 / 500 pesewas, no login required) ----
app.post('/api/verify-payment', async (req: Request, res: Response) => {
  const paystackKey = getPaystackKey();
  if (!paystackKey) {
    res.status(503).json({
      verified: false,
      error: 'PAYSTACK_SECRET_KEY is not configured on this server.',
    });
    return;
  }

  const body = req.body as { reference?: unknown };
  const reference = typeof body?.reference === 'string' ? body.reference.trim() : '';
  if (!/^[a-zA-Z0-9_-]{6,120}$/.test(reference)) {
    res.status(400).json({
      verified: false,
      error: 'Invalid Paystack transaction reference.',
    });
    return;
  }

  try {
    const resp = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: { Authorization: `Bearer ${paystackKey}` },
        signal: AbortSignal.timeout(10000),
      },
    );
    const data = (await resp.json()) as {
      status?: boolean;
      message?: string;
      data?: {
        status?: string;
        amount?: number;
        currency?: string;
        reference?: string;
      };
    };

    const tx = data.data;
    if (!resp.ok || !data.status || !tx) {
      res.status(402).json({
        verified: false,
        error: data.message || 'Transaction could not be confirmed with Paystack.',
      });
      return;
    }

    if (tx.status !== 'success') {
      res.status(402).json({
        verified: false,
        error: `Payment status is "${tx.status || 'incomplete'}". Please complete payment to unlock.`,
      });
      return;
    }

    const verifiedAmount = Number(tx.amount);
    const allowedAmounts: readonly number[] = ALLOWED_PAYMENT_AMOUNTS_PESEWAS;
    if (tx.currency !== 'GHS' || !allowedAmounts.includes(verifiedAmount)) {
      res.status(402).json({
        verified: false,
        error: `Invalid payment amount or currency. Received ${tx.currency || 'unknown'} ${tx.amount ?? 0}. Allowed amounts (pesewas): ${allowedAmounts.join(', ')}.`,
      });
      return;
    }

    const durationDays =
      verifiedAmount === SINGLE_MATCH_UNLOCK.amountPesewas
        ? SINGLE_MATCH_UNLOCK.durationDays
        : 7;

    res.json({
      verified: true,
      reference: tx.reference || reference,
      amount: verifiedAmount,
      currency: 'GHS',
      durationDays,
      unlockedUntil: new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString(),
    });
  } catch (err) {
    console.error('[VerifyUnlockPayment] Error:', err);
    const detail = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
    res.status(502).json({
      verified: false,
      error: detail
        ? `Unable to verify payment with Paystack: ${detail}`
        : 'Unable to verify payment with Paystack right now.',
    });
  }
});

interface PaidAiAuth {
  isAdmin: boolean;
  activeTier: TierId;
  usageKey: string | null;
  creditSource: 'admin' | 'plan' | 'referral';
  referralTotal: number;
}

async function authorizePaidAiRequest(
  req: Request,
  res: Response,
): Promise<PaidAiAuth | null> {
  const caller = await verifyFirebaseCaller(req);
  if (!caller || !caller.emailVerified) {
    res.status(401).json({
      error: 'Sign in with Google and activate a plan (or earn referral credits) before generating AI score predictions.',
    });
    return null;
  }

  const isAdmin = caller.email === ADMIN_EMAIL && caller.emailVerified;
  if (isAdmin) {
    return {
      isAdmin: true,
      activeTier: 'vvvip',
      usageKey: null,
      creditSource: 'admin',
      referralTotal: 0,
    };
  }

  let authorized = false;
  let activeTier: TierId | null = null;
  let usageKey: string | null = null;

  const passHeader = req.headers['x-alpha-pass'];
  if (typeof passHeader === 'string' && passHeader.trim()) {
    const validPass = verifyPassToken(passHeader.trim(), caller.uid);
    if (validPass) {
      authorized = true;
      activeTier = validPass.tier;
      usageKey = validPass.reference;
    }
  }

  if (!authorized) {
    const storedPass = verifiedPassesByUid.get(caller.uid);
    if (storedPass && Date.parse(storedPass.expiresAt) > Date.now()) {
      authorized = true;
      activeTier = storedPass.tier;
      usageKey = storedPass.reference;
    }
  }

  if (!authorized) {
    const ent = await hasActiveFirestoreEntitlement(caller.uid, caller.idToken);
    if (ent.active && ent.tier) {
      authorized = true;
      activeTier = ent.tier;
      usageKey = `ent_${caller.uid}_${ent.tier}`;
    }
  }

  // If user has an active plan with credits remaining (or unlimited VVVIP), use plan credit first
  if (authorized && activeTier) {
    if (activeTier === 'vvvip') {
      return {
        isAdmin: false,
        activeTier,
        usageKey,
        creditSource: 'plan',
        referralTotal: 0,
      };
    }
    const tierCfg = TIER_CONFIG[activeTier];
    const used = usageKey ? usageByRef.get(usageKey) || 0 : 0;
    if (used < tierCfg.creditsTotal) {
      return {
        isAdmin: false,
        activeTier,
        usageKey,
        creditSource: 'plan',
        referralTotal: 0,
      };
    }
  }

  // Otherwise check earned free referral credits
  const earnedReferralCredits = await countFirestoreReferralClaims(caller.uid, caller.idToken);
  const referralKey = `ref_${caller.uid}`;
  const referralUsed = usageByRef.get(referralKey) || 0;
  if (earnedReferralCredits > referralUsed) {
    return {
      isAdmin: false,
      activeTier: 'starter',
      usageKey: referralKey,
      creditSource: 'referral',
      referralTotal: earnedReferralCredits,
    };
  }

  if (authorized && activeTier) {
    const tierCfg = TIER_CONFIG[activeTier];
    res.status(402).json({
      error: `You have used all ${tierCfg.creditsTotal} analyses in your ${tierCfg.name} plan. Renew, upgrade, or invite a friend to earn a free credit.`,
    });
    return null;
  }

  res.status(402).json({
    error: `Payment required: Activate Starter (GH₵${PLANS.starter.priceGHS}), ${WEEKLY_PRICE_SUMMARY}, or invite a friend to earn free AI credits.`,
  });
  return null;
}

function peekRemainingCredits(auth: PaidAiAuth): number | null {
  if (auth.isAdmin || auth.creditSource === 'admin' || !auth.usageKey) {
    return null;
  }
  if (auth.creditSource === 'referral') {
    const used = usageByRef.get(auth.usageKey) || 0;
    return Math.max(0, auth.referralTotal - used);
  }
  if (auth.activeTier === 'vvvip') {
    return null;
  }
  const used = usageByRef.get(auth.usageKey) || 0;
  return Math.max(0, TIER_CONFIG[auth.activeTier].creditsTotal - used);
}

function consumeAiCredit(auth: PaidAiAuth): number | null {
  if (auth.isAdmin || auth.creditSource === 'admin' || !auth.usageKey) {
    return null;
  }
  if (auth.creditSource === 'referral') {
    const nextUsed = (usageByRef.get(auth.usageKey) || 0) + 1;
    usageByRef.set(auth.usageKey, nextUsed);
    return Math.max(0, auth.referralTotal - nextUsed);
  }
  if (auth.activeTier === 'vvvip') {
    return null;
  }
  const nextUsed = (usageByRef.get(auth.usageKey) || 0) + 1;
  usageByRef.set(auth.usageKey, nextUsed);
  return Math.max(0, TIER_CONFIG[auth.activeTier].creditsTotal - nextUsed);
}

// ---- AI Odds Screenshot Predictor (STRICTLY PAYWALL-GATED) ----
app.post('/api/analyze-odds-image', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI analysis.',
    });
    return;
  }

  const paidAuth = await authorizePaidAiRequest(req, res);
  if (!paidAuth) return;

  // 3. Validate image payload
  const body = req.body as {
    imageBase64?: unknown;
    mimeType?: unknown;
    notes?: unknown;
  };

  if (typeof body?.mimeType !== 'string' || !ALLOWED_IMAGE_MIME.has(body.mimeType)) {
    res.status(400).json({
      error: 'Unsupported image format. Please upload a PNG, JPEG, WebP, or GIF image.',
    });
    return;
  }

  if (typeof body?.imageBase64 !== 'string' || body.imageBase64.trim().length === 0) {
    res.status(400).json({ error: 'Please attach a match or odds image first.' });
    return;
  }

  const cleanBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!cleanBase64 || cleanBase64.length > MAX_BASE64_LENGTH || !/^[A-Za-z0-9+/=\s]+$/.test(cleanBase64)) {
    res.status(400).json({ error: 'Invalid or oversized image file (max 7 MB).' });
    return;
  }

  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';

  const promptText = [
    'Read this football match & betting odds image. Output compact JSON only.',
    'Extract homeTeam, awayTeam, competition, matchDate, detectedOdds (homeWin, draw, awayWin, overUnder, btts; "" if missing).',
    'Normalize impliedProbabilities (sum=100). Predict realistic 90-min score (0-8), up to 3 alternativeScores (<=8-word rationale), concise 2-sentence analysis. Do not invent stats.',
    notes ? `Note: ${notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const startedAt = Date.now();
  try {
    const geminiStartedAt = Date.now();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      generation_config: {
        thinking_level: 'minimal',
        max_output_tokens: 900,
      },
      system_instruction:
        'Alpha Odds football analyst. Read odds screenshots accurately, return compact strict JSON only, never claim guaranteed wins.',
      input: [
        {
          type: 'image',
          mime_type: body.mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: promptText,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            readable: { type: 'boolean', description: 'Whether a football match or odds are visible.' },
            homeTeam: { type: 'string' },
            awayTeam: { type: 'string' },
            competition: { type: 'string' },
            matchDate: { type: 'string' },
            detectedOdds: {
              type: 'object',
              properties: {
                homeWin: { type: 'string' },
                draw: { type: 'string' },
                awayWin: { type: 'string' },
                overUnder: { type: 'string' },
                btts: { type: 'string' },
              },
              required: ['homeWin', 'draw', 'awayWin', 'overUnder', 'btts'],
            },
            impliedProbabilities: {
              type: 'object',
              properties: {
                homePct: { type: 'integer' },
                drawPct: { type: 'integer' },
                awayPct: { type: 'integer' },
              },
              required: ['homePct', 'drawPct', 'awayPct'],
            },
            predictedHomeGoals: { type: 'integer' },
            predictedAwayGoals: { type: 'integer' },
            confidence: { type: 'string', enum: ['Low', 'Medium', 'High'] },
            recommendedPick: { type: 'string' },
            alternativeScores: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  score: { type: 'string' },
                  rationale: { type: 'string' },
                },
                required: ['score', 'rationale'],
              },
            },
            analysis: { type: 'string' },
          },
          required: [
            'readable',
            'homeTeam',
            'awayTeam',
            'competition',
            'matchDate',
            'detectedOdds',
            'impliedProbabilities',
            'predictedHomeGoals',
            'predictedAwayGoals',
            'confidence',
            'recommendedPick',
            'alternativeScores',
            'analysis',
          ],
        },
      },
    });

    const outputText = interaction.output_text;
    if (!outputText) {
      res.status(502).json({ error: 'The model did not return an analysis.' });
      return;
    }

    const parsed = extractJsonObject(outputText) as Record<string, unknown>;
    const detectedOdds =
      parsed.detectedOdds && typeof parsed.detectedOdds === 'object'
        ? (parsed.detectedOdds as { homeWin?: string; draw?: string; awayWin?: string; overUnder?: string; btts?: string })
        : {};
    const vigFree = computeVigFreeProbabilities(
      String(detectedOdds.homeWin || ''),
      String(detectedOdds.draw || ''),
      String(detectedOdds.awayWin || ''),
    );
    const rawProbs =
      parsed.impliedProbabilities && typeof parsed.impliedProbabilities === 'object'
        ? (parsed.impliedProbabilities as { homePct?: number; drawPct?: number; awayPct?: number })
        : { homePct: 40, drawPct: 28, awayPct: 32 };
    const normalizedImplied = vigFree
      ? vigFree.probabilities
      : normalizeProbabilities(
          Number(rawProbs.homePct ?? 40),
          Number(rawProbs.drawPct ?? 28),
          Number(rawProbs.awayPct ?? 32),
        );

    const remainingCredits = consumeAiCredit(paidAuth);
    const totalMs = Date.now() - startedAt;
    console.log(
      `[AnalyzeOdds] gemini=${Date.now() - geminiStartedAt}ms total=${totalMs}ms outputChars=${outputText.length}`,
    );
    res.json({
      ...parsed,
      impliedProbabilities: normalizedImplied,
      predictedHomeGoals: Math.max(0, Math.min(8, Math.round(Number(parsed.predictedHomeGoals ?? 1)))),
      predictedAwayGoals: Math.max(0, Math.min(8, Math.round(Number(parsed.predictedAwayGoals ?? 1)))),
      ...(vigFree ? { bookmakerMarginPct: vigFree.bookmakerMarginPct } : {}),
      dataSource: vigFree ? 'Vision OCR + Vig-Free Math' : 'Vision OCR',
      latencyMs: totalMs,
      remainingCredits,
    });
  } catch (error) {
    const mapped = formatUpstreamError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- AI Worldwide Team Performance Score Predictor (STRICTLY PAYWALL-GATED) ----
app.post('/api/predict-by-performance', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI performance predictions.',
    });
    return;
  }

  const paidAuth = await authorizePaidAiRequest(req, res);
  if (!paidAuth) return;

  const body = req.body as {
    homeTeam?: unknown;
    awayTeam?: unknown;
    context?: unknown;
    mode?: unknown;
    matchDate?: unknown;
  };

  const homeTeam = typeof body?.homeTeam === 'string' ? body.homeTeam.trim().slice(0, 60) : '';
  const awayTeam = typeof body?.awayTeam === 'string' ? body.awayTeam.trim().slice(0, 60) : '';
  const context = typeof body?.context === 'string' ? body.context.trim().slice(0, 260) : '';
  const rawMatchDate = typeof body?.matchDate === 'string' ? body.matchDate.trim().slice(0, 20) : '';
  const matchDateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawMatchDate)
    ? rawMatchDate
    : new Date().toISOString().slice(0, 10);
  const requestedMode: 'fast' | 'deep' = body?.mode === 'deep' ? 'deep' : 'fast';

  if (homeTeam.length < 2 || awayTeam.length < 2) {
    res.status(400).json({ error: 'Please enter both the home team and away team names.' });
    return;
  }
  if (homeTeam.toLowerCase() === awayTeam.toLowerCase()) {
    res.status(400).json({ error: 'Please select two different teams to compare.' });
    return;
  }

  const startedAt = Date.now();
  const cacheKey = `${requestedMode}|${normalizeClubKey(homeTeam)}|${normalizeClubKey(awayTeam)}|${matchDateKey}|${context.toLowerCase().slice(0, 80)}`;
  const cachedResult = getBoundedCache(perfCache, cacheKey, PERF_CACHE_TTL_MS);
  if (cachedResult) {
    const totalMs = Date.now() - startedAt;
    console.log(`[PerfPredict] cache=HIT key="${cacheKey}" total=${totalMs}ms`);
    res.setHeader('X-Prediction-Cache', 'HIT');
    res.json({
      ...cachedResult,
      cached: true,
      latencyMs: totalMs,
      remainingCredits: peekRemainingCredits(paidAuth),
    });
    return;
  }

  const teamPerfSchema = {
    type: 'object',
    properties: {
      team: { type: 'string' },
      league: { type: 'string' },
      recentForm: { type: 'string', description: 'Up to 6 letters using W, D, L from most recent to oldest.' },
      matchesAnalyzed: { type: 'integer' },
      wins: { type: 'integer' },
      draws: { type: 'integer' },
      losses: { type: 'integer' },
      goalsScored: { type: 'integer' },
      goalsConceded: { type: 'integer' },
      cleanSheets: { type: 'integer' },
      avgGoalsFor: { type: 'number' },
      avgGoalsAgainst: { type: 'number' },
      attackRating: { type: 'integer', description: '0 to 100 based on recent scoring output and opposition quality.' },
      defenseRating: { type: 'integer', description: '0 to 100 based on recent goals conceded and clean sheets.' },
      momentum: { type: 'string' },
      recentMatches: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            date: { type: 'string' },
            opponent: { type: 'string' },
            score: { type: 'string' },
            outcome: { type: 'string', enum: ['W', 'D', 'L'] },
            competition: { type: 'string' },
          },
          required: ['date', 'opponent', 'score', 'outcome', 'competition'],
        },
      },
    },
    required: [
      'team',
      'league',
      'recentForm',
      'matchesAnalyzed',
      'wins',
      'draws',
      'losses',
      'goalsScored',
      'goalsConceded',
      'cleanSheets',
      'avgGoalsFor',
      'avgGoalsAgainst',
      'attackRating',
      'defenseRating',
      'momentum',
      'recentMatches',
    ],
  };

  try {
    let inflight = perfInFlight.get(cacheKey);
    if (!inflight) {
      inflight = (async () => {
        const espnStartedAt = Date.now();
        const neutralVenue = /\bneutral\b/i.test(context);
        const contextNeedsWeb = /\b(injur|suspend|lineup|xi|manager|sack|weather|derby|ban)\b/i.test(context);

        // Pre-fetch verified ESPN stats in parallel so Fast mode skips slow web search
        const [homeStats, awayStats] = await Promise.all([
          fetchVerifiedTeamStats(homeTeam, 8),
          fetchVerifiedTeamStats(awayTeam, 8),
        ]);
        const espnMs = Date.now() - espnStartedAt;

        const quantStartedAt = Date.now();
        const hasVerifiedBoth = Boolean(
          homeStats && awayStats && homeStats.recentMatches.length >= 3 && awayStats.recentMatches.length >= 3,
        );
        const quantModel = hasVerifiedBoth && homeStats && awayStats
          ? computeMatchQuantModel(homeStats, awayStats, { neutralVenue })
          : null;
        const quantMs = Date.now() - quantStartedAt;

        const useWebSearch = requestedMode === 'deep' || !hasVerifiedBoth || contextNeedsWeb;
        const effectiveMode: 'fast' | 'deep' = useWebSearch ? 'deep' : 'fast';
        const selectedModel = useWebSearch ? 'gemini-helium' : 'gemini-3.5-flash-lite';
        const selectedThinking = 'minimal' as const;

        const compactStats = (s: VerifiedTeamStats) =>
          `${s.team.name} (${s.team.leagueName}${s.standingRank ? ` #${s.standingRank}` : ''}): form ${s.recentForm} ${s.wins}W-${s.draws}D-${s.losses}L GF${s.goalsScored}/GA${s.goalsConceded} avg${s.avgGoalsFor}/${s.avgGoalsAgainst} atk${s.attackRating} def${s.defenseRating}`;

        const verifiedBlock: string[] = [];
        if (homeStats) verifiedBlock.push(compactStats(homeStats));
        if (awayStats) verifiedBlock.push(compactStats(awayStats));
        if (quantModel && homeStats && awayStats) {
          verifiedBlock.push(
            `xG${neutralVenue ? '(N)' : '(H)'}: ${quantModel.expectedGoals.home}-${quantModel.expectedGoals.away} | 1X2:${quantModel.probabilities.homePct}/${quantModel.probabilities.drawPct}/${quantModel.probabilities.awayPct} | BTTS:${quantModel.bttsPct}% | O2.5:${quantModel.over25Pct}% | Top:${quantModel.topScores.slice(0, 3).map((s) => `${s.score}(${s.pct}%)`).join(',')}`,
          );
        }

        const deriveMomentum = (s: VerifiedTeamStats): string => {
          const pts = s.wins * 3 + s.draws;
          const maxPts = Math.max(1, s.recentMatches.length * 3);
          const ratio = pts / maxPts;
          if (ratio >= 0.72) return 'Very Strong';
          if (ratio >= 0.55) return 'Strong';
          if (ratio >= 0.38) return 'Steady';
          return 'Poor';
        };

        let outputText: string | undefined;
        let sources: Array<{ title: string; url: string }> = [];
        const geminiStartedAt = Date.now();

        if (hasVerifiedBoth && homeStats && awayStats) {
          // Fast path: ESPN already supplies all 12 recentMatches & team totals, so request ONLY compact tactical JSON
          const compactPrompt = [
            `${homeStats.team.name}(H) vs ${awayStats.team.name}(A).`,
            verifiedBlock.join('\n'),
            useWebSearch ? 'Use 1 brief search for key injuries/team news only.' : '',
            context ? `Context:${context}` : '',
            'Return minified JSON only (no markdown): {"predictedHomeGoals":int,"predictedAwayGoals":int,"confidence":"Low|Medium|High","recommendedPick":str,"probabilities":{"homePct":int,"drawPct":int,"awayPct":int},"alternativeScores":[{"score":str,"rationale":str}],"keyFactors":[str],"analysis":str,"homeMomentum":str,"awayMomentum":str,"headToHeadSummary":str}',
            'Rules: sum=100 anchored to xG, goals 0-6, 3 alt scores w/ <=8-word rationale, 3-4 short keyFactors, 2-sentence analysis, 1-2 word momentum, 1-sentence H2H.',
          ]
            .filter(Boolean)
            .join('\n');

          const interaction = await ai.interactions.create({
            model: selectedModel,
            store: false,
            generation_config: {
              thinking_level: selectedThinking,
              max_output_tokens: useWebSearch ? 1000 : 700,
            },
            ...(useWebSearch ? { tools: [{ type: 'google_search' }] } : {}),
            system_instruction:
              'Alpha Odds analyst. Return minified JSON only, concise wording, no markdown, never claim guaranteed wins.',
            input: compactPrompt,
          });
          outputText = interaction.output_text;
          if (useWebSearch) {
            sources = extractSources(interaction as { steps?: unknown[] });
          }
        } else {
          // Fallback full search path when one or both teams are missing from ESPN directory
          const promptText = [
            `Search latest results & news for ${homeTeam}(H) vs ${awayTeam}(A).`,
            verifiedBlock.length > 0 ? verifiedBlock.join('\n') : '',
            context ? `Context:${context}` : '',
            'Compact JSON only: up to 6 recentMatches per team, probabilities sum=100, goals 0-6, 3 alt scores (<=8-word rationale), 3-4 short keyFactors, 2-sentence analysis. Do not fabricate stats.',
          ]
            .filter(Boolean)
            .join('\n');

          const interaction = await ai.interactions.create({
            model: 'gemini-helium',
            store: false,
            generation_config: {
              thinking_level: 'minimal',
              max_output_tokens: 1600,
            },
            tools: [{ type: 'google_search' }],
            system_instruction:
              'Alpha Odds analyst. Return compact strict JSON only, concise wording, never claim guaranteed wins.',
            input: promptText,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  homeTeam: { type: 'string' },
                  awayTeam: { type: 'string' },
                  competition: { type: 'string' },
                  predictedHomeGoals: { type: 'integer' },
                  predictedAwayGoals: { type: 'integer' },
                  confidence: { type: 'string', enum: ['Low', 'Medium', 'High'] },
                  recommendedPick: { type: 'string' },
                  probabilities: {
                    type: 'object',
                    properties: {
                      homePct: { type: 'integer' },
                      drawPct: { type: 'integer' },
                      awayPct: { type: 'integer' },
                    },
                    required: ['homePct', 'drawPct', 'awayPct'],
                  },
                  alternativeScores: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        score: { type: 'string' },
                        rationale: { type: 'string' },
                      },
                      required: ['score', 'rationale'],
                    },
                  },
                  keyFactors: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  analysis: { type: 'string' },
                  homePerformance: teamPerfSchema,
                  awayPerformance: teamPerfSchema,
                  headToHeadSummary: { type: 'string' },
                },
                required: [
                  'homeTeam',
                  'awayTeam',
                  'competition',
                  'predictedHomeGoals',
                  'predictedAwayGoals',
                  'confidence',
                  'recommendedPick',
                  'probabilities',
                  'alternativeScores',
                  'keyFactors',
                  'analysis',
                  'homePerformance',
                  'awayPerformance',
                  'headToHeadSummary',
                ],
              },
            },
          });
          outputText = interaction.output_text;
          sources = extractSources(interaction as { steps?: unknown[] });
        }

        const geminiMs = Date.now() - geminiStartedAt;
        console.log(
          `[PerfPredict] espnStats=${espnMs}ms quant=${quantMs}ms gemini=${geminiMs}ms model=${selectedModel} thinking=${selectedThinking} useWebSearch=${useWebSearch} hasVerifiedBoth=${hasVerifiedBoth} mode=${effectiveMode} outputChars=${(outputText || '').length}`,
        );

        if (!outputText) return null;

        const parsed = extractJsonObject(outputText) as Record<string, unknown>;

        const rawProbs =
          parsed.probabilities && typeof parsed.probabilities === 'object'
            ? (parsed.probabilities as { homePct?: number; drawPct?: number; awayPct?: number })
            : null;
        const normalizedProbs = rawProbs
          ? normalizeProbabilities(
              Number(rawProbs.homePct ?? 40),
              Number(rawProbs.drawPct ?? 28),
              Number(rawProbs.awayPct ?? 32),
            )
          : quantModel?.probabilities || { homePct: 40, drawPct: 28, awayPct: 32 };

        // Lock factual match rows & totals to verified ESPN data whenever available
        const mergeVerifiedTeam = (
          aiPerf: unknown,
          verified: VerifiedTeamStats | null,
          momentumOverride?: unknown,
        ): Record<string, unknown> => {
          const base =
            aiPerf && typeof aiPerf === 'object' ? { ...(aiPerf as Record<string, unknown>) } : {};
          if (!verified) return base;
          const momentumText =
            typeof momentumOverride === 'string' && momentumOverride.trim()
              ? momentumOverride.trim()
              : typeof base.momentum === 'string' && base.momentum.trim()
                ? base.momentum.trim()
                : deriveMomentum(verified);
          return {
            ...base,
            team: verified.team.name,
            league: verified.team.leagueName,
            recentForm: verified.recentForm,
            matchesAnalyzed: verified.recentMatches.length,
            wins: verified.wins,
            draws: verified.draws,
            losses: verified.losses,
            goalsScored: verified.goalsScored,
            goalsConceded: verified.goalsConceded,
            cleanSheets: verified.cleanSheets,
            avgGoalsFor: verified.avgGoalsFor,
            avgGoalsAgainst: verified.avgGoalsAgainst,
            attackRating: verified.attackRating,
            defenseRating: verified.defenseRating,
            momentum: momentumText,
            recentMatches: verified.recentMatches.slice(0, 6).map((m) => ({
              date: m.date,
              opponent: m.opponent,
              score: m.score,
              outcome: m.outcome,
              competition: m.competition,
            })),
          };
        };

        const dataSource = hasVerifiedBoth
          ? useWebSearch
            ? 'Live ESPN + xG + Web Scout'
            : 'Live ESPN + Poisson xG'
          : 'Web Scout';

        const defaultCompetition =
          homeStats?.team.leagueName && awayStats?.team.leagueName
            ? homeStats.team.leagueName === awayStats.team.leagueName
              ? homeStats.team.leagueName
              : `${homeStats.team.leagueName} vs ${awayStats.team.leagueName}`
            : String(parsed.competition || 'International / Club Friendly');

        const { homeMomentum, awayMomentum, ...restParsed } = parsed;

        const payload: Record<string, unknown> = {
          ...restParsed,
          homeTeam: homeStats?.team.name || String(parsed.homeTeam || homeTeam),
          awayTeam: awayStats?.team.name || String(parsed.awayTeam || awayTeam),
          competition: String(parsed.competition || defaultCompetition),
          predictedHomeGoals: Math.max(
            0,
            Math.min(8, Math.round(Number(parsed.predictedHomeGoals ?? quantModel?.predictedHomeGoals ?? 1))),
          ),
          predictedAwayGoals: Math.max(
            0,
            Math.min(8, Math.round(Number(parsed.predictedAwayGoals ?? quantModel?.predictedAwayGoals ?? 1))),
          ),
          probabilities: normalizedProbs,
          homePerformance: mergeVerifiedTeam(parsed.homePerformance, homeStats, homeMomentum),
          awayPerformance: mergeVerifiedTeam(parsed.awayPerformance, awayStats, awayMomentum),
          ...(quantModel
            ? {
                expectedGoals: quantModel.expectedGoals,
                bttsPct: quantModel.bttsPct,
                over25Pct: quantModel.over25Pct,
                quantProbabilities: quantModel.probabilities,
              }
            : {}),
          predictionMode: effectiveMode,
          dataSource,
          sources,
        };

        setBoundedCache(perfCache, cacheKey, payload);
        return payload;
      })().finally(() => {
        perfInFlight.delete(cacheKey);
      });
      perfInFlight.set(cacheKey, inflight);
    }

    const resultPayload = await inflight;
    if (!resultPayload) {
      res.status(502).json({ error: 'The model did not return a performance prediction.' });
      return;
    }

    const remainingCredits = consumeAiCredit(paidAuth);
    const totalMs = Date.now() - startedAt;
    console.log(`[PerfPredict] cache=MISS key="${cacheKey}" total=${totalMs}ms`);
    res.setHeader('X-Prediction-Cache', 'MISS');
    res.json({
      ...resultPayload,
      cached: false,
      latencyMs: totalMs,
      remainingCredits,
    });
  } catch (error) {
    const mapped = formatUpstreamError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- AI Matchday Accumulator Builder (Paid / Referral Credit Feature) ----
app.post('/api/ai/accumulator', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI analysis is unavailable right now because the Gemini API key is not configured.',
    });
    return;
  }

  const paidAuth = await authorizePaidAiRequest(req, res);
  if (!paidAuth) return;

  const body = req.body as {
    legCount?: unknown;
    riskProfile?: unknown;
    leagueFocus?: unknown;
    fixtures?: unknown;
  };

  const legCount = Math.max(3, Math.min(5, Math.round(Number(body.legCount) || 3)));
  const riskProfile =
    body.riskProfile === 'safe' || body.riskProfile === 'high_reward'
      ? body.riskProfile
      : 'balanced';
  const leagueFocus =
    typeof body.leagueFocus === 'string' && body.leagueFocus.trim()
      ? body.leagueFocus.trim().slice(0, 48)
      : 'All';

  const startedAt = Date.now();
  const rawFixtures = Array.isArray(body.fixtures) ? body.fixtures.slice(0, 12) : [];
  const parsedFixtures = rawFixtures
    .map((f) => {
      if (!f || typeof f !== 'object') return null;
      const row = f as Record<string, unknown>;
      const home = typeof row.homeTeam === 'string' ? row.homeTeam.trim().slice(0, 40) : '';
      const away = typeof row.awayTeam === 'string' ? row.awayTeam.trim().slice(0, 40) : '';
      const comp = typeof row.competition === 'string' ? row.competition.trim().slice(0, 40) : '';
      const hf = typeof row.homeForm === 'string' ? row.homeForm.trim().slice(0, 6) : '';
      const af = typeof row.awayForm === 'string' ? row.awayForm.trim().slice(0, 6) : '';
      if (!home || !away) return null;
      return { home, away, comp: comp || 'Match', hf, af };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const accaCacheKey = `${legCount}|${riskProfile}|${leagueFocus.toLowerCase()}|${parsedFixtures
    .slice(0, 8)
    .map((f) => `${normalizeClubKey(f.home)}-${normalizeClubKey(f.away)}`)
    .join(',')}`;
  const cachedAcca = getBoundedCache(accaCache, accaCacheKey, ACCA_CACHE_TTL_MS);
  if (cachedAcca) {
    res.json({
      ...cachedAcca,
      cached: true,
      latencyMs: Date.now() - startedAt,
      remainingCredits: peekRemainingCredits(paidAuth),
    });
    return;
  }

  try {
    // Enrich up to 8 open candidate fixtures with live ESPN form + Poisson xG in parallel
    const toEnrich = parsedFixtures.slice(0, 8);
    const statsCache = new Map<string, VerifiedTeamStats | null>();
    const uniqueNames = Array.from(
      new Set(toEnrich.flatMap((f) => [f.home, f.away])),
    ).slice(0, 14);
    await Promise.allSettled(
      uniqueNames.map(async (name) => {
        const resStats = await fetchVerifiedTeamStats(name, 6);
        statsCache.set(normalizeClubKey(name), resStats);
      }),
    );

    let verifiedFixtureCount = 0;
    const fixtureLines = parsedFixtures.map((f) => {
      const hs = statsCache.get(normalizeClubKey(f.home));
      const as = statsCache.get(normalizeClubKey(f.away));
      if (hs && as && hs.recentMatches.length >= 3 && as.recentMatches.length >= 3) {
        verifiedFixtureCount += 1;
        const q = computeMatchQuantModel(hs, as);
        return `- ${hs.team.name} vs ${as.team.name} (${f.comp}) [Form: ${hs.recentForm} vs ${as.recentForm} | xG: ${q.expectedGoals.home}-${q.expectedGoals.away} | 1X2: ${q.probabilities.homePct}%/${q.probabilities.drawPct}%/${q.probabilities.awayPct}% | BTTS: ${q.bttsPct}% | O2.5: ${q.over25Pct}%]`;
      }
      return `- ${f.home} vs ${f.away} (${f.comp})${f.hf || f.af ? ` [Form: ${f.hf || '?'} vs ${f.af || '?'}]` : ''}`;
    });

    const useWebSearch = verifiedFixtureCount < legCount;

    const riskGuide =
      riskProfile === 'safe'
        ? 'Prioritize lower-variance markets (Double Chance, Draw No Bet, Over 1.5 Goals, or strong home favorite wins). Estimated individual leg odds typically 1.25 to 1.60.'
        : riskProfile === 'high_reward'
          ? 'Target ambitious high-upside angles (Clean Sheet Wins, BTTS & Over 2.5, Asian Handicap -1, or Correct Score lean). Estimated individual leg odds typically 1.90 to 3.40.'
          : 'Use a balanced blend of Match Result (1X2), BTTS Yes/No, and Over 2.5 Goals. Estimated individual leg odds typically 1.55 to 2.20.';

    const promptText = [
      `Build a disciplined ${legCount}-leg football Matchday Accumulator slip with a "${riskProfile}" risk profile.`,
      riskGuide,
      leagueFocus !== 'All' ? `Focus on matches from ${leagueFocus} where possible.` : 'Select across major competitions worldwide.',
      fixtureLines.length > 0
        ? useWebSearch
          ? `Prefer selecting from these currently open Alpha Odds fixtures:\n${fixtureLines.join('\n')}\nUse Google Search to double-check current form, injuries, and upcoming schedules.`
          : `Select strictly from these verified Alpha Odds fixtures using their live form and Poisson xG metrics:\n${fixtureLines.join('\n')}`
        : 'Use Google Search to pick real upcoming football matches taking place over the next 24–72 hours across major leagues.',
      'Return realistic decimal estimatedOdds consistent with the probabilities, and calculate combinedOdds as the product of each leg’s estimatedOdds (rounded to 2 decimal places).',
      'Never guarantee outcomes; give concise 1-sentence tactical rationales grounded in form and xG.',
    ].join('\n\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      generation_config: {
        thinking_level: useWebSearch ? 'medium' : 'low',
      },
      ...(useWebSearch ? { tools: [{ type: 'google_search' }] } : {}),
      system_instruction:
        'You are Alpha Odds’ senior accumulator strategist. Assemble structured, evidence-based multi-leg football slips in strict JSON with realistic decimal odds calibrated to Poisson xG and club form. Never invent fake teams or claim guaranteed wins.',
      input: promptText,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            riskProfile: { type: 'string', enum: ['safe', 'balanced', 'high_reward'] },
            combinedOdds: { type: 'number' },
            summary: { type: 'string' },
            legs: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  fixture: { type: 'string' },
                  competition: { type: 'string' },
                  market: { type: 'string' },
                  predictedScore: { type: 'string' },
                  confidence: { type: 'string', enum: ['Low', 'Medium', 'High'] },
                  estimatedOdds: { type: 'number' },
                  rationale: { type: 'string' },
                },
                required: [
                  'fixture',
                  'competition',
                  'market',
                  'predictedScore',
                  'confidence',
                  'estimatedOdds',
                  'rationale',
                ],
              },
            },
          },
          required: ['title', 'riskProfile', 'combinedOdds', 'summary', 'legs'],
        },
      },
    });

    const outputText = interaction.output_text;
    if (!outputText) {
      res.status(502).json({ error: 'The model did not return an accumulator slip.' });
      return;
    }

    const parsed = extractJsonObject(outputText) as {
      title?: string;
      riskProfile?: string;
      combinedOdds?: number;
      summary?: string;
      legs?: Array<{ estimatedOdds?: number }>;
    };
    const legs = Array.isArray(parsed.legs) ? parsed.legs.slice(0, legCount) : [];
    const computedCombined = legs.reduce((acc, leg) => {
      const val = Number(leg.estimatedOdds);
      return Number.isFinite(val) && val >= 1.01 ? acc * val : acc;
    }, 1);
    const sources = useWebSearch ? extractSources(interaction as { steps?: unknown[] }) : [];
    const dataSource =
      verifiedFixtureCount >= legCount
        ? 'Live ESPN + Poisson xG'
        : verifiedFixtureCount > 0
          ? 'Live ESPN + Web Scout'
          : 'Web Scout';
    const payload: Record<string, unknown> = {
      title: parsed.title || `${legCount}-Leg ${leagueFocus === 'All' ? 'Matchday' : leagueFocus} Slip`,
      riskProfile,
      combinedOdds: Number((computedCombined > 1 ? computedCombined : Number(parsed.combinedOdds || 1)).toFixed(2)),
      summary: parsed.summary || 'Multi-leg slip built from recent club form and Poisson xG matchups.',
      legs,
      dataSource,
      sources,
    };
    setBoundedCache(accaCache, accaCacheKey, payload);
    const remainingCredits = consumeAiCredit(paidAuth);
    res.json({
      ...payload,
      cached: false,
      latencyMs: Date.now() - startedAt,
      remainingCredits,
    });
  } catch (error) {
    const mapped = formatUpstreamError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- Team Match History Lookup (Free Research Tool) ----
app.post('/api/team-history', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable match history lookup.',
    });
    return;
  }

  const body = req.body as {
    team?: unknown;
    opponent?: unknown;
    limit?: unknown;
  };

  const team = typeof body?.team === 'string' ? body.team.trim().slice(0, 60) : '';
  const opponent = typeof body?.opponent === 'string' ? body.opponent.trim().slice(0, 60) : '';
  const rawLimit = typeof body?.limit === 'number' ? body.limit : Number(body?.limit);
  const matchLimit = Number.isFinite(rawLimit)
    ? Math.max(3, Math.min(10, Math.round(rawLimit)))
    : 5;

  if (team.length < 2) {
    res.status(400).json({ error: 'Please enter a valid team name (at least 2 characters).' });
    return;
  }

  const startedAt = Date.now();
  const histCacheKey = `${normalizeClubKey(team)}|${normalizeClubKey(opponent)}|${matchLimit}`;
  const cachedHist = getBoundedCache(historyCache, histCacheKey, HISTORY_CACHE_TTL_MS);
  if (cachedHist) {
    res.json({
      ...cachedHist,
      cached: true,
      latencyMs: Date.now() - startedAt,
    });
    return;
  }

  try {
    let inflight = historyInFlight.get(histCacheKey);
    if (!inflight) {
      inflight = (async () => {
        const verifiedTeam = await fetchVerifiedTeamStats(team, matchLimit);
        const oppNorm = normalizeClubKey(opponent);

        if (verifiedTeam && verifiedTeam.recentMatches.length >= Math.min(3, matchLimit)) {
          const directH2h = oppNorm
            ? verifiedTeam.recentMatches.filter((m) =>
                normalizeClubKey(m.opponent).includes(oppNorm) ||
                oppNorm.includes(normalizeClubKey(m.opponent)),
              )
            : [];

          // Instant ESPN path when no opponent H2H is requested or direct H2H exists in recent schedule
          if (!oppNorm || directH2h.length > 0) {
            const payload: Record<string, unknown> = {
              team: verifiedTeam.team.name,
              opponent: opponent || '',
              summary: `${verifiedTeam.team.name} recorded ${verifiedTeam.wins}W-${verifiedTeam.draws}D-${verifiedTeam.losses}L across their last ${verifiedTeam.recentMatches.length} verified matches (${verifiedTeam.goalsScored} scored, ${verifiedTeam.goalsConceded} conceded, ${verifiedTeam.cleanSheets} clean sheet${verifiedTeam.cleanSheets === 1 ? '' : 's'}).`,
              record: {
                wins: verifiedTeam.wins,
                draws: verifiedTeam.draws,
                losses: verifiedTeam.losses,
                goalsFor: verifiedTeam.goalsScored,
                goalsAgainst: verifiedTeam.goalsConceded,
              },
              recentMatches: verifiedTeam.recentMatches.slice(0, matchLimit).map((m) => ({
                date: m.date,
                competition: m.competition,
                homeTeam: m.homeTeam,
                awayTeam: m.awayTeam,
                score: m.score,
                outcome: m.outcome,
                venue: m.venue,
              })),
              headToHead: directH2h.slice(0, 5).map((m) => ({
                date: m.date,
                competition: m.competition,
                homeTeam: m.homeTeam,
                awayTeam: m.awayTeam,
                score: m.score,
              })),
              dataSource: 'Live ESPN',
              sources: [],
            };
            setBoundedCache(historyCache, histCacheKey, payload);
            return payload;
          }
        }

        // Fallback to fast Gemini + Google Search (tuned to thinking_level: 'low')
        const promptText = [
          verifiedTeam
            ? `Use web search ONLY to retrieve up to 5 recent official head-to-head completed matches between ${verifiedTeam.team.name} and ${opponent}.`
            : `Use web search to retrieve the ${matchLimit} most recent official completed football match results for ${team}.`,
          !verifiedTeam && opponent
            ? `Also retrieve up to 5 recent head-to-head official completed matches between ${team} and ${opponent}.`
            : !opponent
              ? 'No opponent specified, so return an empty headToHead array.'
              : '',
          'List matches strictly in reverse chronological order (most recent first).',
          'Score must be written strictly as "HomeGoals-AwayGoals" matching homeTeam and awayTeam order.',
          'outcome must be "W", "D", or "L" from the perspective of the searched team.',
          'Compute record (wins, draws, losses, goalsFor, goalsAgainst) directly from the listed recentMatches.',
          'Only include verified match results from search results; never fabricate matches or dates.',
        ]
          .filter(Boolean)
          .join('\n');

        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          store: false,
          generation_config: {
            thinking_level: 'low',
          },
          tools: [{ type: 'google_search' }],
          system_instruction:
            'You are a factual football statistics researcher for Alpha Odds. Always ground match scores, dates, and competitions in Google Search results and return strict valid JSON matching the requested schema.',
          input: promptText,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                team: { type: 'string' },
                opponent: { type: 'string' },
                summary: { type: 'string' },
                record: {
                  type: 'object',
                  properties: {
                    wins: { type: 'integer' },
                    draws: { type: 'integer' },
                    losses: { type: 'integer' },
                    goalsFor: { type: 'integer' },
                    goalsAgainst: { type: 'integer' },
                  },
                  required: ['wins', 'draws', 'losses', 'goalsFor', 'goalsAgainst'],
                },
                recentMatches: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      date: { type: 'string' },
                      competition: { type: 'string' },
                      homeTeam: { type: 'string' },
                      awayTeam: { type: 'string' },
                      score: { type: 'string' },
                      outcome: { type: 'string', enum: ['W', 'D', 'L'] },
                      venue: { type: 'string' },
                    },
                    required: ['date', 'competition', 'homeTeam', 'awayTeam', 'score', 'outcome', 'venue'],
                  },
                },
                headToHead: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      date: { type: 'string' },
                      competition: { type: 'string' },
                      homeTeam: { type: 'string' },
                      awayTeam: { type: 'string' },
                      score: { type: 'string' },
                    },
                    required: ['date', 'competition', 'homeTeam', 'awayTeam', 'score'],
                  },
                },
              },
              required: ['team', 'opponent', 'summary', 'record', 'recentMatches', 'headToHead'],
            },
          },
        });

        const outputText = interaction.output_text;
        if (!outputText) return null;

        const parsed = extractJsonObject(outputText) as Record<string, unknown>;
        const sources = extractSources(interaction as { steps?: unknown[] });
        const payload: Record<string, unknown> = verifiedTeam
          ? {
              ...parsed,
              team: verifiedTeam.team.name,
              opponent: opponent || '',
              record: {
                wins: verifiedTeam.wins,
                draws: verifiedTeam.draws,
                losses: verifiedTeam.losses,
                goalsFor: verifiedTeam.goalsScored,
                goalsAgainst: verifiedTeam.goalsConceded,
              },
              recentMatches: verifiedTeam.recentMatches.slice(0, matchLimit).map((m) => ({
                date: m.date,
                competition: m.competition,
                homeTeam: m.homeTeam,
                awayTeam: m.awayTeam,
                score: m.score,
                outcome: m.outcome,
                venue: m.venue,
              })),
              dataSource: 'Live ESPN + Web H2H',
              sources,
            }
          : {
              ...parsed,
              dataSource: 'Web Scout',
              sources,
            };

        setBoundedCache(historyCache, histCacheKey, payload);
        return payload;
      })().finally(() => {
        historyInFlight.delete(histCacheKey);
      });
      historyInFlight.set(histCacheKey, inflight);
    }

    const resultPayload = await inflight;
    if (!resultPayload) {
      res.status(502).json({ error: 'The model did not return match history data.' });
      return;
    }

    res.json({
      ...resultPayload,
      cached: false,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    const mapped = formatUpstreamError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- VVVIP Instant Virtuals History Importer & Statistical Risk Lab ----
async function authorizeVvvipRequest(
  req: Request,
  res: Response,
): Promise<PaidAiAuth | null> {
  const paidAuth = await authorizePaidAiRequest(req, res);
  if (!paidAuth) return null;
  if (!paidAuth.isAdmin && paidAuth.activeTier !== 'vvvip') {
    res.status(403).json({
      error: `Instant Virtuals History Lab is exclusive to VVVIP (GH₵${PLANS.vvvip.priceGHS}/week) members.`,
    });
    return null;
  }
  return paidAuth;
}

interface CleanVirtualMatch {
  round: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
}

function sanitizeVirtualMatches(raw: unknown): CleanVirtualMatch[] {
  if (!Array.isArray(raw)) return [];
  const clean: CleanVirtualMatch[] = [];
  for (const item of raw.slice(0, 150)) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const hs = Number(row.homeScore);
    const as = Number(row.awayScore);
    if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;
    const homeScore = Math.max(0, Math.min(15, Math.round(hs)));
    const awayScore = Math.max(0, Math.min(15, Math.round(as)));
    const round = typeof row.round === 'string' ? row.round.trim().slice(0, 24) : '';
    const homeTeam = typeof row.homeTeam === 'string' && row.homeTeam.trim()
      ? row.homeTeam.trim().slice(0, 40)
      : 'Home';
    const awayTeam = typeof row.awayTeam === 'string' && row.awayTeam.trim()
      ? row.awayTeam.trim().slice(0, 40)
      : 'Away';
    clean.push({ round, homeTeam, awayTeam, homeScore, awayScore });
  }
  return clean;
}

function longestRun(flags: boolean[]): number {
  let best = 0;
  let cur = 0;
  for (const f of flags) {
    if (f) {
      cur += 1;
      if (cur > best) best = cur;
    } else {
      cur = 0;
    }
  }
  return best;
}

function computeVirtualsTelemetry(matches: CleanVirtualMatch[]) {
  const n = matches.length;
  let homeWins = 0;
  let draws = 0;
  let awayWins = 0;
  let bttsYes = 0;
  let over15 = 0;
  let over25 = 0;
  let over35 = 0;
  let sumHome = 0;
  let sumAway = 0;
  const scoreMap = new Map<string, number>();

  const homeFlags: boolean[] = [];
  const drawFlags: boolean[] = [];
  const awayFlags: boolean[] = [];
  const bttsFlags: boolean[] = [];
  const bttsNoFlags: boolean[] = [];
  const over25Flags: boolean[] = [];
  const under25Flags: boolean[] = [];

  for (const m of matches) {
    const total = m.homeScore + m.awayScore;
    sumHome += m.homeScore;
    sumAway += m.awayScore;
    const isH = m.homeScore > m.awayScore;
    const isD = m.homeScore === m.awayScore;
    const isA = m.homeScore < m.awayScore;
    const isBtts = m.homeScore > 0 && m.awayScore > 0;
    const isO25 = total >= 3;

    if (isH) homeWins += 1;
    else if (isD) draws += 1;
    else awayWins += 1;
    if (isBtts) bttsYes += 1;
    if (total >= 2) over15 += 1;
    if (isO25) over25 += 1;
    if (total >= 4) over35 += 1;

    homeFlags.push(isH);
    drawFlags.push(isD);
    awayFlags.push(isA);
    bttsFlags.push(isBtts);
    bttsNoFlags.push(!isBtts);
    over25Flags.push(isO25);
    under25Flags.push(!isO25);

    const key = `${m.homeScore}-${m.awayScore}`;
    scoreMap.set(key, (scoreMap.get(key) || 0) + 1);
  }

  const pct = (c: number) => (n > 0 ? Math.round((c / n) * 100) : 0);
  const normalized1x2 = normalizeProbabilities(homeWins, draws, awayWins);

  // Chi-square goodness-of-fit against typical balanced virtual league baseline (42% / 27% / 31%)
  const expH = Math.max(0.01, n * 0.42);
  const expD = Math.max(0.01, n * 0.27);
  const expA = Math.max(0.01, n * 0.31);
  const chiSq =
    Math.pow(homeWins - expH, 2) / expH +
    Math.pow(draws - expD, 2) / expD +
    Math.pow(awayWins - expA, 2) / expA;
  const chiRounded = Number(chiSq.toFixed(2));
  const varianceStatus: 'within_normal_variance' | 'mild_variance' | 'high_short_term_variance' =
    n < 15 || chiSq < 5.99
      ? 'within_normal_variance'
      : chiSq < 9.21
        ? 'mild_variance'
        : 'high_short_term_variance';

  const topScorelines = Array.from(scoreMap.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([score, count]) => ({ score, count, pct: pct(count) }));

  // Current active streak from the latest match (index 0 assumed most recent)
  const leadingStreak = (flags: boolean[], label: string) => {
    let count = 0;
    for (const f of flags) {
      if (f) count += 1;
      else break;
    }
    return { label, count };
  };
  const candidates = [
    leadingStreak(homeFlags, 'Home Win'),
    leadingStreak(drawFlags, 'Draw'),
    leadingStreak(awayFlags, 'Away Win'),
    leadingStreak(bttsFlags, 'BTTS Yes'),
    leadingStreak(bttsNoFlags, 'BTTS No'),
    leadingStreak(over25Flags, 'Over 2.5'),
    leadingStreak(under25Flags, 'Under 2.5'),
  ].sort((a, b) => b.count - a.count);

  return {
    sampleSize: n,
    homeWinCount: homeWins,
    drawCount: draws,
    awayWinCount: awayWins,
    homeWinPct: normalized1x2.homePct,
    drawPct: normalized1x2.drawPct,
    awayWinPct: normalized1x2.awayPct,
    bttsYesCount: bttsYes,
    bttsYesPct: pct(bttsYes),
    over15Pct: pct(over15),
    over25Pct: pct(over25),
    over35Pct: pct(over35),
    avgHomeGoals: n > 0 ? Number((sumHome / n).toFixed(2)) : 0,
    avgAwayGoals: n > 0 ? Number((sumAway / n).toFixed(2)) : 0,
    avgTotalGoals: n > 0 ? Number(((sumHome + sumAway) / n).toFixed(2)) : 0,
    streaks: {
      longestHomeWin: longestRun(homeFlags),
      longestDraw: longestRun(drawFlags),
      longestAwayWin: longestRun(awayFlags),
      longestBttsYes: longestRun(bttsFlags),
      longestBttsNo: longestRun(bttsNoFlags),
      longestOver25: longestRun(over25Flags),
      longestUnder25: longestRun(under25Flags),
    },
    currentStreak: candidates[0] || { label: 'None', count: 0 },
    topScorelines,
    chiSquare1x2: {
      statistic: chiRounded,
      baseline: '42% H / 27% D / 31% A',
      status: varianceStatus,
    },
  };
}

app.post('/api/ai/virtuals-extract', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable screenshot reading.',
    });
    return;
  }

  const paidAuth = await authorizeVvvipRequest(req, res);
  if (!paidAuth) return;

  const body = req.body as {
    imageBase64?: unknown;
    mimeType?: unknown;
  };
  if (typeof body?.mimeType !== 'string' || !ALLOWED_IMAGE_MIME.has(body.mimeType)) {
    res.status(400).json({ error: 'Unsupported image format. Upload a PNG, JPEG, WebP, or GIF screenshot.' });
    return;
  }
  if (typeof body?.imageBase64 !== 'string' || !body.imageBase64.trim()) {
    res.status(400).json({ error: 'Please attach an Instant Virtuals history screenshot.' });
    return;
  }
  const cleanBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!cleanBase64 || cleanBase64.length > MAX_BASE64_LENGTH || !/^[A-Za-z0-9+/=\s]+$/.test(cleanBase64)) {
    res.status(400).json({ error: 'Invalid or oversized image file (max 7 MB).' });
    return;
  }

  const startedAt = Date.now();
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      generation_config: {
        thinking_level: 'medium',
      },
      system_instruction:
        'You extract completed Instant Virtuals football match results from betting app screenshots into strict JSON. Read every clearly visible scoreline top-to-bottom (most recent first). Never invent or guess unreadable matches.',
      input: [
        {
          type: 'image',
          mime_type: body.mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: 'Extract every visible completed virtual football match result from this screenshot. Include round/matchday label if visible (else ""), homeTeam, awayTeam, integer homeScore and awayScore, and the sportsbook/source app name if visible (else ""). Return readable: false if no virtual match scores are visible.',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            readable: { type: 'boolean' },
            sourceApp: { type: 'string' },
            matches: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  round: { type: 'string' },
                  homeTeam: { type: 'string' },
                  awayTeam: { type: 'string' },
                  homeScore: { type: 'integer' },
                  awayScore: { type: 'integer' },
                },
                required: ['round', 'homeTeam', 'awayTeam', 'homeScore', 'awayScore'],
              },
            },
          },
          required: ['readable', 'sourceApp', 'matches'],
        },
      },
    });

    const outputText = interaction.output_text;
    if (!outputText) {
      res.status(502).json({ error: 'Could not read results from this screenshot.' });
      return;
    }

    const parsed = extractJsonObject(outputText) as {
      readable?: boolean;
      sourceApp?: string;
      matches?: unknown;
    };
    const matches = sanitizeVirtualMatches(parsed.matches);
    res.json({
      readable: Boolean(parsed.readable) && matches.length > 0,
      sourceApp: typeof parsed.sourceApp === 'string' ? parsed.sourceApp.trim().slice(0, 40) : '',
      matches,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    const mapped = formatUpstreamError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/ai/virtuals-analyze', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable analysis.',
    });
    return;
  }

  const paidAuth = await authorizeVvvipRequest(req, res);
  if (!paidAuth) return;

  const body = req.body as {
    matches?: unknown;
    sourceApp?: unknown;
    note?: unknown;
  };
  const matches = sanitizeVirtualMatches(body?.matches);
  if (matches.length < 5) {
    res.status(400).json({ error: 'Add at least 5 Instant Virtuals results to analyze patterns and variance.' });
    return;
  }

  const sourceApp = typeof body?.sourceApp === 'string' ? body.sourceApp.trim().slice(0, 40) : '';
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 220) : '';
  const telemetry = computeVirtualsTelemetry(matches);
  const startedAt = Date.now();

  try {
    const promptText = [
      `Analyze this user-imported sample of ${telemetry.sampleSize} Instant Virtuals football results${sourceApp ? ` from ${sourceApp}` : ''}.`,
      `Exact telemetry (DO NOT change these numbers):`,
      `- 1X2: Home ${telemetry.homeWinPct}% (${telemetry.homeWinCount}), Draw ${telemetry.drawPct}% (${telemetry.drawCount}), Away ${telemetry.awayWinPct}% (${telemetry.awayWinCount}).`,
      `- Goals: Avg ${telemetry.avgTotalGoals}/match (Home ${telemetry.avgHomeGoals}, Away ${telemetry.avgAwayGoals}). BTTS Yes ${telemetry.bttsYesPct}%, Over 1.5 ${telemetry.over15Pct}%, Over 2.5 ${telemetry.over25Pct}%, Over 3.5 ${telemetry.over35Pct}%.`,
      `- Current streak: ${telemetry.currentStreak.label} (${telemetry.currentStreak.count} in a row).`,
      `- Longest streaks: Home ${telemetry.streaks.longestHomeWin}, Draw ${telemetry.streaks.longestDraw}, Away ${telemetry.streaks.longestAwayWin}, BTTS Yes ${telemetry.streaks.longestBttsYes}, BTTS No ${telemetry.streaks.longestBttsNo}, Over 2.5 ${telemetry.streaks.longestOver25}, Under 2.5 ${telemetry.streaks.longestUnder25}.`,
      `- Top scorelines: ${telemetry.topScorelines.map((s) => `${s.score} (${s.count}x, ${s.pct}%)`).join(', ')}.`,
      `- Chi-square 1X2 variance test vs ${telemetry.chiSquare1x2.baseline}: χ²=${telemetry.chiSquare1x2.statistic} (${telemetry.chiSquare1x2.status}).`,
      note ? `User note: ${note}` : '',
      'CRITICAL HONESTY RULE: Instant Virtuals use independent RNG draws. NEVER claim past streaks predict the next outcome, never suggest martingale doubling, and never promise profit. Give an objective statistical variance summary, 3–4 crisp descriptive observations, and 2–3 disciplined bankroll/exposure risk reminders.',
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
      system_instruction:
        'You are Alpha Odds’ quantitative risk analyst for VVVIP members. Summarize imported Instant Virtuals history accurately and honestly: explain sample variance, debunk streak-chasing/gambler’s fallacy clearly, and give practical stake-discipline guidance in strict JSON.',
      input: promptText,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            summary: { type: 'string' },
            keyObservations: { type: 'array', items: { type: 'string' } },
            riskGuidance: { type: 'array', items: { type: 'string' } },
          },
          required: ['headline', 'summary', 'keyObservations', 'riskGuidance'],
        },
      },
    });

    const outputText = interaction.output_text;
    if (!outputText) {
      res.status(502).json({ error: 'The model did not return a virtuals analysis.' });
      return;
    }

    const parsed = extractJsonObject(outputText) as {
      headline?: string;
      summary?: string;
      keyObservations?: unknown[];
      riskGuidance?: unknown[];
    };

    res.json({
      sourceApp,
      telemetry,
      analysis: {
        headline: String(parsed.headline || '').slice(0, 140),
        summary: String(parsed.summary || '').slice(0, 500),
        keyObservations: Array.isArray(parsed.keyObservations)
          ? parsed.keyObservations.map((x) => String(x)).slice(0, 5)
          : [],
        riskGuidance: Array.isArray(parsed.riskGuidance)
          ? parsed.riskGuidance.map((x) => String(x)).slice(0, 4)
          : [],
      },
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    const mapped = formatUpstreamError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- AI Support Chat (Free, Rate-Limited, Grounded in Real Alpha Odds Features) ----
const supportRateMap = new Map<string, { windowStart: number; count: number }>();
const SUPPORT_RATE_WINDOW_MS = 5 * 60 * 1000;
const SUPPORT_RATE_MAX = 25;

function allowSupportRequest(ip: string): boolean {
  const now = Date.now();
  const key = ip || 'unknown';
  const entry = supportRateMap.get(key);
  if (!entry || now - entry.windowStart > SUPPORT_RATE_WINDOW_MS) {
    if (supportRateMap.size > 500) {
      const oldest = supportRateMap.keys().next().value;
      if (oldest !== undefined) supportRateMap.delete(oldest);
    }
    supportRateMap.set(key, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= SUPPORT_RATE_MAX) return false;
  entry.count += 1;
  return true;
}

app.post('/api/support/chat', async (req: Request, res: Response) => {
  const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
  if (!allowSupportRequest(ip)) {
    res.status(429).json({
      error: 'Too many messages sent quickly. Please wait a minute and try again.',
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Support assistant is temporarily offline. Please try again shortly.',
    });
    return;
  }

  const body = req.body as {
    messages?: unknown;
    activeTier?: unknown;
  };
  const rawMessages = Array.isArray(body?.messages) ? body.messages.slice(-10) : [];
  const conversation: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const m of rawMessages) {
    if (!m || typeof m !== 'object') continue;
    const row = m as Record<string, unknown>;
    const role = row.role === 'assistant' ? 'assistant' : row.role === 'user' ? 'user' : null;
    const content = typeof row.content === 'string' ? row.content.trim().slice(0, 600) : '';
    if (role && content) conversation.push({ role, content });
  }

  if (conversation.length === 0 || conversation[conversation.length - 1].role !== 'user') {
    res.status(400).json({ error: 'Please type a question to send.' });
    return;
  }

  const activeTierNote =
    typeof body?.activeTier === 'string' && body.activeTier.trim()
      ? `Current user plan status shown in app: ${body.activeTier.trim().slice(0, 60)}.`
      : 'Current user plan status: visitor or free account.';

  const paystackReady = Boolean(getPaystackKey());
  const transcript = conversation
    .map((m) => `${m.role === 'user' ? 'User' : 'Support'}: ${m.content}`)
    .join('\n');

  const startedAt = Date.now();
  try {
    const interaction = await ai.interactions.create(
      {
        model: 'gemini-3.5-flash-lite',
        store: false,
        system_instruction: [
        'You are Alpha Odds Support — a calm, friendly, accurate human-style support assistant who clears up misunderstandings about the Alpha Odds football scores and prediction app.',
        'Always respond in clear, plain English in 2 to 4 short sentences (no jargon, no hype, no robotic disclaimers). Be respectful and patient if the user is confused or frustrated.',
        'FACTS YOU MUST STICK TO (never invent features, prices, phone numbers, emails, or guarantees):',
        '- Free features: Daily Live Scores (refreshes every 45s), League Standings, Team Search & Match History, Official Match Highlights, Free Matchday Pick Competition & Leaderboard, Mini-Leagues, Daily AI Pick of the Day, Favorite Teams star pinning, Goal Alert Sound toggle (top header), Crowd Consensus bars, Value Alert badges (when crowd and AI disagree), and Referral Credits (invite a friend to earn a free AI credit).',
        `- Paid Plans (GHS): Starter = GH₵${PLANS.starter.priceGHS} (5 AI analyses, ${PLANS.starter.durationDays} days). VIP = GH₵${PLANS.vip.priceGHS}/week (15 AI analyses, ${PLANS.vip.durationDays} days). VVIP = GH₵${PLANS.vvip.priceGHS}/week (40 AI analyses, ${PLANS.vvip.durationDays} days). VVVIP = GH₵${PLANS.vvvip.priceGHS}/week (Unlimited AI analyses, ${PLANS.vvvip.durationDays} days, plus exclusive Instant Virtuals History Lab). Single-match unlock = GH₵${SINGLE_MATCH_UNLOCK.priceGHS} (24-hour access).`,
        paystackReady
          ? '- Payments: Both instant Paystack checkout (Mobile Money/Card) and manual Mobile Money transfer verification in the Plans section are available.'
          : '- Payments: Manual Mobile Money transfer is active right now — users send payment to the account shown in Plans, submit the transfer reference, and wait for admin approval to unlock their plan.',
        '- AI Prediction Lab: Performance Predictor has two modes — "Fast · Live Stats + xG" (pulls verified live league stats and runs a recency-weighted Poisson xG model without slow web search) and "Deep Scout · Web & Injuries" (adds live web search for breaking injuries, suspensions, and smaller/cup teams). Odds Image Predictor reads betting screenshots and removes bookmaker vig to show fair implied probabilities and margin %. Accumulator Builder creates 3–5 leg slips with downloadable PNG sharing. Identical repeat cached lookups do not double-charge credits.',
        '- Instant Virtuals Lab (VVVIP only): Third-party betting apps do NOT allow auto-fetching live virtual feeds, so members import history by uploading screenshots, pasting text/CSV rows, or quick manual entry. Clear honesty rule: Instant Virtuals run on independent RNG draws, so past streaks describe short-term variance ONLY — they do not reliably predict the next RNG roll.',
        '- Security & Honesty: NEVER guarantee winning bets or profits. NEVER ask for passwords, MoMo PINs, card numbers, or API keys. If someone needs manual payment approval, account verification, or a dispute reviewed, advise them to copy the chat summary and follow up with the Alpha Odds admin.',
        '- If the user writes in simple English, Pidgin, or asks a short question, reply warmly and clearly in matching accessible tone.',
        activeTierNote,
      ].join('\n'),
      input: [
        'Conversation so far:',
        transcript,
        'Reply to the latest User message directly, clearing up any misunderstanding accurately. Also suggest 2 to 3 short follow-up questions the user might want to tap next.',
      ].join('\n\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: { type: 'string' },
            suggestions: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['reply', 'suggestions'],
        },
      },
    },
    { signal: AbortSignal.timeout(15000) },
    );

    const outputText = interaction.output_text;
    if (!outputText) {
      res.status(502).json({ error: 'Support could not generate a reply right now.' });
      return;
    }

    const parsed = extractJsonObject(outputText) as {
      reply?: string;
      suggestions?: unknown[];
    };
    const reply = String(parsed.reply || '').trim().slice(0, 900);
    const suggestions = Array.isArray(parsed.suggestions)
      ? parsed.suggestions
          .map((s) => String(s).trim().slice(0, 70))
          .filter(Boolean)
          .slice(0, 3)
      : [];

    res.json({
      reply: reply || 'Happy to help — could you tell me a bit more about what looks confusing in the app?',
      suggestions,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    const mapped = formatUpstreamError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- Fair Odds vs. Bookmaker Value Finder (Deterministic Quant Calculator) ----
const fairOddsHits = new Map<string, { count: number; resetAt: number }>();

function checkFairOddsRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = fairOddsHits.get(ip);
  if (!entry || now > entry.resetAt) {
    fairOddsHits.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 30) return false;
  entry.count += 1;
  return true;
}

app.post('/api/ai/fair-odds', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const clientIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local')
    .split(',')[0]
    .trim();
  if (!checkFairOddsRateLimit(clientIp)) {
    res.status(429).json({ error: 'Too many fair-odds checks. Please wait a minute and try again.' });
    return;
  }

  const body = (req.body || {}) as {
    homeTeam?: unknown;
    awayTeam?: unknown;
    neutralVenue?: unknown;
    bookOdds?: {
      home?: unknown;
      draw?: unknown;
      away?: unknown;
      bttsYes?: unknown;
      over25?: unknown;
    };
  };

  const homeTeam = String(body.homeTeam || '').trim().slice(0, 60);
  const awayTeam = String(body.awayTeam || '').trim().slice(0, 60);
  const neutralVenue = Boolean(body.neutralVenue);

  if (homeTeam.length < 2 || awayTeam.length < 2) {
    res.status(400).json({ error: 'Enter both Home and Away team names.' });
    return;
  }
  if (homeTeam.toLowerCase() === awayTeam.toLowerCase()) {
    res.status(400).json({ error: 'Please choose two different teams.' });
    return;
  }

  try {
    const [homeStats, awayStats] = await Promise.all([
      fetchVerifiedTeamStats(homeTeam, 8),
      fetchVerifiedTeamStats(awayTeam, 8),
    ]);

    if (!homeStats || !awayStats) {
      res.status(404).json({
        error:
          'Could not locate recent verified stats for one or both teams. Try standard club names (e.g., Arsenal, Real Madrid, Liverpool).',
      });
      return;
    }

    const model = computeMatchQuantModel(homeStats, awayStats, { neutralVenue });

    const parseOdd = (val: unknown): number | null => {
      if (val === undefined || val === null || val === '') return null;
      const n = Number(val);
      return Number.isFinite(n) && n >= 1.02 && n <= 100 ? Number(n.toFixed(2)) : null;
    };

    const bookHome = parseOdd(body.bookOdds?.home);
    const bookDraw = parseOdd(body.bookOdds?.draw);
    const bookAway = parseOdd(body.bookOdds?.away);
    const bookBtts = parseOdd(body.bookOdds?.bttsYes);
    const bookOver25 = parseOdd(body.bookOdds?.over25);

    let bookmakerMarginPct: number | null = null;
    if (bookHome && bookDraw && bookAway) {
      const overround = 1 / bookHome + 1 / bookDraw + 1 / bookAway;
      bookmakerMarginPct = Number(((overround - 1) * 100).toFixed(1));
    }

    const buildRow = (
      key: 'home' | 'draw' | 'away' | 'bttsYes' | 'over25',
      market: string,
      probPct: number,
      bookOdds: number | null,
    ) => {
      const p = Math.max(0.01, Math.min(0.99, probPct / 100));
      const fairOdds = Number((1 / p).toFixed(2));
      const evPct = bookOdds !== null ? Number(((p * bookOdds - 1) * 100).toFixed(1)) : null;
      return {
        key,
        market,
        modelProbPct: probPct,
        fairOdds,
        bookOdds,
        evPct,
        hasValue: evPct !== null && evPct >= 2.0,
      };
    };

    const resolvedHomeName =
      typeof homeStats.team === 'string' ? homeStats.team : homeStats.team.name;
    const resolvedAwayName =
      typeof awayStats.team === 'string' ? awayStats.team : awayStats.team.name;

    const markets = [
      buildRow('home', `${resolvedHomeName} Win (1)`, model.probabilities.homePct, bookHome),
      buildRow('draw', 'Draw (X)', model.probabilities.drawPct, bookDraw),
      buildRow('away', `${resolvedAwayName} Win (2)`, model.probabilities.awayPct, bookAway),
      buildRow('bttsYes', 'BTTS — Yes', model.bttsPct, bookBtts),
      buildRow('over25', 'Over 2.5 Goals', model.over25Pct, bookOver25),
    ];

    const bestValue = markets
      .filter((m) => m.evPct !== null && m.evPct >= 2.0)
      .sort((a, b) => (b.evPct || 0) - (a.evPct || 0))[0];

    res.json({
      homeTeam: resolvedHomeName,
      awayTeam: resolvedAwayName,
      expectedGoals: model.expectedGoals,
      probabilities: model.probabilities,
      bttsPct: model.bttsPct,
      over25Pct: model.over25Pct,
      topScores: model.topScores,
      bookmakerMarginPct,
      markets,
      bestValueLabel: bestValue ? `${bestValue.market} (+${bestValue.evPct}% EV)` : null,
      dataSource: 'Verified ESPN Recent Form + Poisson xG',
      neutralVenue,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    const mapped = formatUpstreamError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[API] Unhandled error:', err);
  const raw = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
  const status =
    typeof (err as { status?: unknown })?.status === 'number' &&
    (err as { status: number }).status >= 400 &&
    (err as { status: number }).status < 600
      ? (err as { status: number }).status
      : 500;
  res.status(status).json({ error: raw || 'Unexpected server error.' });
});

export { app };

