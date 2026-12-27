// Verified real club crest URLs (500x500 transparent PNG) for instant frame-0 rendering
const STATIC_CLUB_LOGOS: Record<string, string> = {
  arsenal: 'https://a.espncdn.com/i/teamlogos/soccer/500/359.png',
  'aston villa': 'https://a.espncdn.com/i/teamlogos/soccer/500/362.png',
  chelsea: 'https://a.espncdn.com/i/teamlogos/soccer/500/363.png',
  liverpool: 'https://a.espncdn.com/i/teamlogos/soccer/500/364.png',
  'manchester city': 'https://a.espncdn.com/i/teamlogos/soccer/500/382.png',
  'newcastle united': 'https://a.espncdn.com/i/teamlogos/soccer/500/361.png',
  'tottenham hotspur': 'https://a.espncdn.com/i/teamlogos/soccer/500/367.png',
  'atletico madrid': 'https://a.espncdn.com/i/teamlogos/soccer/500/1068.png',
  barcelona: 'https://a.espncdn.com/i/teamlogos/soccer/500/83.png',
  'real madrid': 'https://a.espncdn.com/i/teamlogos/soccer/500/86.png',
  sevilla: 'https://a.espncdn.com/i/teamlogos/soccer/500/243.png',
  'ac milan': 'https://a.espncdn.com/i/teamlogos/soccer/500/103.png',
  internazionale: 'https://a.espncdn.com/i/teamlogos/soccer/500/110.png',
  juventus: 'https://a.espncdn.com/i/teamlogos/soccer/500/111.png',
  napoli: 'https://a.espncdn.com/i/teamlogos/soccer/500/114.png',
  'bayer leverkusen': 'https://a.espncdn.com/i/teamlogos/soccer/500/131.png',
  'bayern munich': 'https://a.espncdn.com/i/teamlogos/soccer/500/132.png',
  'borussia dortmund': 'https://a.espncdn.com/i/teamlogos/soccer/500/124.png',
  'rb leipzig': 'https://a.espncdn.com/i/teamlogos/soccer/500/11420.png',
  'paris saint germain': 'https://a.espncdn.com/i/teamlogos/soccer/500/160.png',
};

const TEAM_ALIASES: Record<string, string> = {
  tottenham: 'tottenham hotspur',
  spurs: 'tottenham hotspur',
  'inter milan': 'internazionale',
  inter: 'internazionale',
  'fc internazionale': 'internazionale',
  'fc internazionale milano': 'internazionale',
  'inter milano': 'internazionale',
  milan: 'ac milan',
  'paris sg': 'paris saint germain',
  psg: 'paris saint germain',
  dortmund: 'borussia dortmund',
  bvb: 'borussia dortmund',
  leverkusen: 'bayer leverkusen',
  'bayer 04 leverkusen': 'bayer leverkusen',
  'man city': 'manchester city',
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'atletico de madrid': 'atletico madrid',
  'atletico': 'atletico madrid',
  'club atletico de madrid': 'atletico madrid',
  'fc barcelona': 'barcelona',
  barca: 'barcelona',
  'fc bayern munich': 'bayern munich',
  'fc bayern munchen': 'bayern munich',
  bayern: 'bayern munich',
  newcastle: 'newcastle united',
  'west ham': 'west ham united',
  wolves: 'wolverhampton wanderers',
  brighton: 'brighton hove albion',
  nottingham: 'nottingham forest',
  'nott m forest': 'nottingham forest',
  leicester: 'leicester city',
  leeds: 'leeds united',
  ipswich: 'ipswich town',
  'real betis': 'real betis',
  betis: 'real betis',
  athletic: 'athletic club',
  'athletic bilbao': 'athletic club',
  'real sociedad': 'real sociedad',
  sociedad: 'real sociedad',
  'sporting cp': 'sporting cp',
  'sporting lisbon': 'sporting cp',
  porto: 'fc porto',
  benfica: 'benfica',
  ajax: 'ajax amsterdam',
  psv: 'psv eindhoven',
  feyenoord: 'feyenoord rotterdam',
  gladbach: 'borussia monchengladbach',
  frankfurt: 'eintracht frankfurt',
  stuttgart: 'vfb stuttgart',
  wolfsburg: 'vfl wolfsburg',
  hoffenheim: 'tsg hoffenheim',
  mainz: 'mainz',
  freiburg: 'sc freiburg',
  roma: 'as roma',
  lazio: 'lazio',
  fiorentina: 'fiorentina',
  atalanta: 'atalanta',
  marseille: 'olympique marseille',
  lyon: 'lyon',
  monaco: 'as monaco',
  lille: 'lille',
  galatasaray: 'galatasaray',
  fenerbahce: 'fenerbahce',
  besiktas: 'besiktas',
  celtic: 'celtic',
  rangers: 'rangers',
  'al nassr': 'al nassr',
  'al hilal': 'al hilal',
  'al ittihad': 'al ittihad',
  'inter miami': 'inter miami cf',
};

const logoCache = new Map<string, string>(Object.entries(STATIC_CLUB_LOGOS));
let remoteLoaded = false;
let remotePromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function normalizeTeamName(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSafeLogoUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && parsed.hostname === 'a.espncdn.com';
  } catch {
    return false;
  }
}

export function getCachedClubLogo(teamName?: string): string | null {
  if (!teamName) return null;
  const norm = normalizeTeamName(teamName);
  if (!norm) return null;

  const direct = logoCache.get(norm);
  if (direct) return direct;

  const alias = TEAM_ALIASES[norm];
  if (alias) {
    const aliased = logoCache.get(alias);
    if (aliased) return aliased;
  }

  // Strip common prefix/suffix noise (e.g. "FC Liverpool", "Liverpool FC", "Arsenal AFC")
  const stripped = norm
    .replace(/^(fc|cf|sc|afc|ac|as|ss|ssc|sv|vfb|vfl|tsg|cd|ud|rcd|sd|sl|fk|sk|bk|if|rb)\s+/, '')
    .replace(/\s+(fc|cf|sc|afc|ac|club|united fc|city fc)$/, '')
    .trim();
  if (stripped && stripped !== norm) {
    const strippedDirect = logoCache.get(stripped);
    if (strippedDirect) return strippedDirect;
    const strippedAlias = TEAM_ALIASES[stripped];
    if (strippedAlias) {
      const strippedAliased = logoCache.get(strippedAlias);
      if (strippedAliased) return strippedAliased;
    }
  }

  return null;
}

export function loadRemoteClubLogos(): Promise<void> {
  if (remoteLoaded) return Promise.resolve();
  if (remotePromise) return remotePromise;

  remotePromise = fetch('/api/team-logos')
    .then(async (resp) => {
      if (!resp.ok) return;
      const data = (await resp.json()) as { logos?: Record<string, string> };
      if (data.logos && typeof data.logos === 'object') {
        let added = 0;
        for (const [k, url] of Object.entries(data.logos)) {
          if (typeof url === 'string' && isSafeLogoUrl(url) && !logoCache.has(k)) {
            logoCache.set(k, url);
            added += 1;
          }
        }
        remoteLoaded = true;
        if (added > 0) {
          for (const cb of listeners) cb();
        }
      }
    })
    .catch(() => {
      remotePromise = null;
    });

  return remotePromise;
}

export function subscribeClubLogos(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
