import { PLANS } from './config/plans';

export const ADMIN_EMAIL = 'kingmedia664@gmail.com';

export type Competition =
  | 'Premier League'
  | 'La Liga'
  | 'Serie A'
  | 'Bundesliga'
  | 'Champions League';

export type FixtureStatus = 'scheduled' | 'live' | 'finished';

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export type PredictionResultType = 'pending' | 'exact' | 'diff' | 'outcome' | 'miss';

export const COMPETITIONS: Competition[] = [
  'Premier League',
  'La Liga',
  'Serie A',
  'Bundesliga',
  'Champions League',
];

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  favoriteClub?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  favoriteClub?: string;
  totalPoints: number;
  exactScores: number;
  correctOutcomes: number;
  predictionsCount: number;
  currentStreak?: number;
  updatedAt?: unknown;
}

export interface FixtureOdds1x2 {
  home: string;
  draw: string;
  away: string;
  provider?: string;
}

export interface FeaturedLeagueMeta {
  code: string;
  name: string;
  logo: string;
  totalUpcoming: number;
}

export interface HomeMatchItem {
  id: string;
  leagueCode: string;
  leagueName: string;
  leagueLogo?: string;
  homeTeam: string;
  homeShort: string;
  homeColor: string;
  homeLogo?: string;
  awayTeam: string;
  awayShort: string;
  awayColor: string;
  awayLogo?: string;
  kickoffAt: string;
  status: FixtureStatus;
  statusDetail?: string;
  homeScore?: number;
  awayScore?: number;
  odds1x2?: FixtureOdds1x2;
}

export interface Fixture {
  id: string;
  matchday: number;
  competition: Competition;
  leagueCode?: string;
  leagueLogo?: string;
  homeTeam: string;
  homeShort: string;
  homeColor: string;
  homeLogo?: string;
  awayTeam: string;
  awayShort: string;
  awayColor: string;
  awayLogo?: string;
  homeForm: string;
  awayForm: string;
  stadium: string;
  kickoffAt: string;
  status: FixtureStatus;
  homeScore?: number;
  awayScore?: number;
  odds1x2?: FixtureOdds1x2;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Prediction {
  id?: string;
  fixtureId: string;
  ownerId: string;
  homeGoals: number;
  awayGoals: number;
  confidence: ConfidenceLevel;
  pointsAwarded: number;
  resultType: PredictionResultType;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DraftPick {
  homeGoals: number;
  awayGoals: number;
  confidence: ConfidenceLevel;
}

export interface OddsAnalysisResult {
  readable: boolean;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  matchDate: string;
  detectedOdds: {
    homeWin: string;
    draw: string;
    awayWin: string;
    overUnder: string;
    btts: string;
  };
  impliedProbabilities: {
    homePct: number;
    drawPct: number;
    awayPct: number;
  };
  predictedHomeGoals: number;
  predictedAwayGoals: number;
  confidence: 'Low' | 'Medium' | 'High';
  recommendedPick: string;
  alternativeScores: Array<{
    score: string;
    rationale: string;
  }>;
  analysis: string;
  bookmakerMarginPct?: number;
  dataSource?: string;
  latencyMs?: number;
}

export interface GroundedSource {
  title: string;
  url: string;
}

export interface TeamMatchItem {
  date: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  score: string;
  outcome: 'W' | 'D' | 'L';
  venue: string;
}

export interface HeadToHeadItem {
  date: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  score: string;
}

export interface TeamHistoryResult {
  team: string;
  opponent: string;
  summary: string;
  record: {
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
  };
  recentMatches: TeamMatchItem[];
  headToHead: HeadToHeadItem[];
  sources: GroundedSource[];
  dataSource?: string;
  latencyMs?: number;
  cached?: boolean;
}

export interface TeamPerformanceSnapshot {
  team: string;
  league: string;
  recentForm: string;
  matchesAnalyzed: number;
  wins: number;
  draws: number;
  losses: number;
  goalsScored: number;
  goalsConceded: number;
  cleanSheets: number;
  avgGoalsFor: number;
  avgGoalsAgainst: number;
  attackRating: number;
  defenseRating: number;
  momentum: string;
  recentMatches: Array<{
    date: string;
    opponent: string;
    score: string;
    outcome: 'W' | 'D' | 'L';
    competition: string;
  }>;
}

export interface PerformancePredictionResult {
  homeTeam: string;
  awayTeam: string;
  competition: string;
  predictedHomeGoals: number;
  predictedAwayGoals: number;
  confidence: 'Low' | 'Medium' | 'High';
  recommendedPick: string;
  probabilities: {
    homePct: number;
    drawPct: number;
    awayPct: number;
  };
  alternativeScores: Array<{
    score: string;
    rationale: string;
  }>;
  keyFactors: string[];
  analysis: string;
  homePerformance: TeamPerformanceSnapshot;
  awayPerformance: TeamPerformanceSnapshot;
  headToHeadSummary: string;
  sources: GroundedSource[];
  expectedGoals?: {
    home: number;
    away: number;
  };
  bttsPct?: number;
  over25Pct?: number;
  quantProbabilities?: {
    homePct: number;
    drawPct: number;
    awayPct: number;
  };
  predictionMode?: 'fast' | 'deep';
  dataSource?: string;
  latencyMs?: number;
  cached?: boolean;
}

export type PlanTier = 'starter' | 'vip' | 'vvip' | 'vvvip';

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  priceGhs: number;
  creditsLabel: string;
  creditsTotal: number;
  durationDays: number;
  summary: string;
  features: string[];
  badge?: string;
}

export const PLAN_TIERS: PlanDefinition[] = [
  {
    id: 'starter',
    name: PLANS.starter.name,
    priceGhs: PLANS.starter.priceGHS,
    creditsLabel: '5 score analyses',
    creditsTotal: PLANS.starter.creditsTotal,
    durationDays: PLANS.starter.durationDays,
    badge: '7-day trial',
    summary: 'Low-cost weekend pass to test both AI predictors live.',
    features: [
      '5 AI score predictions (Performance + Odds Image)',
      'Full-time scoreline & probability breakdown',
      '3 alternative scorelines per match',
      '7-day access window',
    ],
  },
  {
    id: 'vip',
    name: PLANS.vip.name,
    priceGhs: PLANS.vip.priceGHS,
    creditsLabel: '15 score analyses',
    creditsTotal: PLANS.vip.creditsTotal,
    durationDays: PLANS.vip.durationDays,
    summary: 'For regular weekend slates and key fixtures.',
    features: [
      '15 AI score predictions (Performance + Odds Image)',
      'Full-time scoreline & probability breakdown',
      '3 alternative scorelines per match',
      '7-day access window',
    ],
  },
  {
    id: 'vvip',
    name: PLANS.vvip.name,
    priceGhs: PLANS.vvip.priceGHS,
    creditsLabel: '40 score analyses',
    creditsTotal: PLANS.vvip.creditsTotal,
    durationDays: PLANS.vvip.durationDays,
    summary: 'For multi-league coverage across every round.',
    features: [
      '40 AI score predictions (Fast Live xG + Deep Scout)',
      'Worldwide team scouting & live form ratings',
      'AI Accumulator Builder & Odds Image Analyzer',
      '7-day access window',
    ],
  },
  {
    id: 'vvvip',
    name: PLANS.vvvip.name,
    priceGhs: PLANS.vvvip.priceGHS,
    creditsLabel: 'Unlimited analyses',
    creditsTotal: PLANS.vvvip.creditsTotal,
    durationDays: PLANS.vvvip.durationDays,
    summary: 'For weekly all-access without analysis caps.',
    features: [
      'Unlimited Fast Live xG & Deep Scout predictions',
      'Exclusive Instant Virtuals History Lab (OCR + Variance)',
      'AI Accumulator Builder & Odds Screenshot Analyzer',
      'All leagues, cups, and national teams worldwide',
      '7-day access window',
    ],
  },
];

export interface PayoutSettings {
  momoProvider: string;
  momoNumber: string;
  accountName: string;
  bankName?: string;
  bankAccount?: string;
  instructions?: string;
  updatedAt?: unknown;
}

export interface Entitlement {
  uid: string;
  tier: PlanTier;
  amountGhs: number;
  status: 'active' | 'expired' | 'revoked';
  source: 'manual_momo' | 'paystack';
  paymentReference: string;
  creditsTotal: number;
  expiresAt: string;
  approvedBy: string;
  updatedAt?: unknown;
}

export interface PaymentRequest {
  id: string;
  ownerId: string;
  ownerName: string;
  tier: PlanTier;
  amountGhs: number;
  method: 'momo' | 'bank' | 'paystack';
  senderPhone?: string;
  reference: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveMatchQuickStats {
  possession?: { home: number; away: number };
  shotsOnTarget?: { home: number; away: number };
  fouls?: { home: number; away: number };
  corners?: { home: number; away: number };
}

export interface LiveMatch {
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
  stats?: LiveMatchQuickStats;
}

export interface TeamDirectoryEntry {
  id: string;
  name: string;
  shortName: string;
  leagueCode: string;
  leagueName: string;
  logo: string;
}

export interface TeamScheduleItem {
  id: string;
  date: string;
  competition: string;
  opponent: string;
  opponentLogo: string;
  isHome: boolean;
  venue: string;
  state: 'pre' | 'in' | 'post';
  statusDetail: string;
  score: string;
  outcome: 'W' | 'D' | 'L' | '';
  broadcasts: string[];
  matchUrl: string;
}

export interface TeamScheduleResponse {
  team: TeamDirectoryEntry;
  upcoming: TeamScheduleItem[];
  recent: TeamScheduleItem[];
  updatedAt: string;
}

export interface MatchVideo {
  id: string;
  title: string;
  competition: string;
  date: string;
  thumbnail: string;
  homeTeam: string;
  awayTeam: string;
  embedUrl: string;
  matchviewUrl: string;
  videoTitle: string;
}

export interface StandingsRow {
  rank: number;
  teamId: string;
  teamName: string;
  shortName: string;
  logo: string;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: string;
  points: number;
  note: string;
  overall: string;
}

export interface MatchStatComparison {
  name: string;
  label: string;
  homeValue: string;
  awayValue: string;
}

export interface MatchLineupPlayer {
  name: string;
  jersey: string;
  position: string;
  starter: boolean;
}

export interface MatchTeamLineup {
  teamName: string;
  logo: string;
  formation: string;
  players: MatchLineupPlayer[];
}

export interface MatchKeyEvent {
  minute: string;
  type: string;
  team: string;
  text: string;
}

export interface MatchDetails {
  eventId: string;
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
  attendance: string;
  officials: string[];
  broadcasts: string[];
  stats: MatchStatComparison[];
  lineups: MatchTeamLineup[];
  keyEvents: MatchKeyEvent[];
  homeForm: Array<{ opponent: string; score: string; outcome: 'W' | 'D' | 'L' | ''; date: string }>;
  awayForm: Array<{ opponent: string; score: string; outcome: 'W' | 'D' | 'L' | ''; date: string }>;
  matchUrl: string;
}

export interface DailyAiPick {
  dateKey: string;
  fixtureId: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  stadium: string;
  kickoffAt: string;
  predictedHomeGoals: number;
  predictedAwayGoals: number;
  confidence: 'Low' | 'Medium' | 'High';
  recommendedPick: string;
  summary: string;
  keyFactors: string[];
  probabilities: {
    homePct: number;
    drawPct: number;
    awayPct: number;
  };
  generatedAt: string;
}

export interface AiTrackRecordItem {
  id: string;
  source: 'pick_of_the_day' | 'performance' | 'odds_image';
  competition: string;
  homeTeam: string;
  awayTeam: string;
  predictedHome: number;
  predictedAway: number;
  actualHome?: number;
  actualAway?: number;
  confidence: 'Low' | 'Medium' | 'High';
  recommendedPick: string;
  kickoffAt: string;
  status: 'pending' | 'graded';
  resultType: 'pending' | 'exact' | 'diff' | 'outcome' | 'miss';
  points: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiHistoryItem {
  id: string;
  ownerId: string;
  kind: 'performance' | 'odds';
  competition?: string;
  homeTeam: string;
  awayTeam: string;
  predictedHome: number;
  predictedAway: number;
  confidence: string;
  recommendedPick: string;
  summary: string;
  createdAt?: unknown;
}

export type LiveStreamStatus = 'live' | 'upcoming' | 'ended';

export type LiveStreamProvider = 'youtube' | 'twitch' | 'vimeo' | 'hls' | 'mp4' | 'embed';

export interface LiveStream {
  id: string;
  title: string;
  competition: string;
  homeTeam?: string;
  awayTeam?: string;
  streamUrl: string;
  provider: LiveStreamProvider;
  thumbnailUrl?: string;
  status: LiveStreamStatus;
  kickoffAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FixtureH2hFormMatch {
  date: string;
  opponent: string;
  score: string;
  outcome: 'W' | 'D' | 'L';
  isHome: boolean;
  competition: string;
}

export interface FixtureH2hMeeting {
  date: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
}

export interface FixtureTeamStatSummary {
  teamName: string;
  formString: string;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  possessionPct: number | null;
  shotsOnTarget: number | null;
  totalShots: number | null;
  corners: number | null;
  statsSampleSize: number;
  recentMatches: FixtureH2hFormMatch[];
}

export interface FixtureH2hStats {
  sourceMode: 'live_match' | 'recent_average' | 'partial';
  sampleLabel: string;
  home: FixtureTeamStatSummary;
  away: FixtureTeamStatSummary;
  meetings: FixtureH2hMeeting[];
  updatedAt: string;
}

export interface MiniLeague {
  id: string;
  name: string;
  inviteCode: string;
  creatorId: string;
  creatorName: string;
  memberIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReferralCode {
  code: string;
  ownerId: string;
  ownerName: string;
  createdAt?: unknown;
}

export interface ReferralClaim {
  refereeUid: string;
  refereeName: string;
  referrerId: string;
  code: string;
  createdAt?: unknown;
}

export interface CrowdStats {
  fixtureId: string;
  homeVotes: number;
  drawVotes: number;
  awayVotes: number;
  totalVotes: number;
  updatedAt?: unknown;
}

export type AccumulatorRisk = 'safe' | 'balanced' | 'high_reward';

export interface AccumulatorLeg {
  fixture: string;
  competition: string;
  market: string;
  predictedScore: string;
  confidence: 'Low' | 'Medium' | 'High';
  estimatedOdds: number;
  rationale: string;
}

export interface AccumulatorResult {
  title: string;
  riskProfile: AccumulatorRisk;
  combinedOdds: number;
  summary: string;
  legs: AccumulatorLeg[];
  sources?: GroundedSource[];
  remainingCredits?: number | null;
  dataSource?: string;
  latencyMs?: number;
  cached?: boolean;
}

export type AnnouncementTone = 'emerald' | 'amber' | 'slate';

export interface AnnouncementSettings {
  enabled: boolean;
  title: string;
  message: string;
  ctaLabel?: string;
  ctaHref?: string;
  tone: AnnouncementTone;
  updatedAt?: unknown;
}

export interface VirtualMatchRow {
  id: string;
  round: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
}

export interface VirtualsTelemetry {
  sampleSize: number;
  homeWinCount: number;
  drawCount: number;
  awayWinCount: number;
  homeWinPct: number;
  drawPct: number;
  awayWinPct: number;
  bttsYesCount: number;
  bttsYesPct: number;
  over15Pct: number;
  over25Pct: number;
  over35Pct: number;
  avgHomeGoals: number;
  avgAwayGoals: number;
  avgTotalGoals: number;
  streaks: {
    longestHomeWin: number;
    longestDraw: number;
    longestAwayWin: number;
    longestBttsYes: number;
    longestBttsNo: number;
    longestOver25: number;
    longestUnder25: number;
  };
  currentStreak: {
    label: string;
    count: number;
  };
  topScorelines: Array<{
    score: string;
    count: number;
    pct: number;
  }>;
  chiSquare1x2: {
    statistic: number;
    baseline: string;
    status: 'within_normal_variance' | 'mild_variance' | 'high_short_term_variance';
  };
}

export interface VirtualsAnalysisResult {
  sourceApp?: string;
  telemetry: VirtualsTelemetry;
  analysis: {
    headline: string;
    summary: string;
    keyObservations: string[];
    riskGuidance: string[];
  };
  latencyMs?: number;
}

export type SupportTicketStatus = 'open' | 'answered' | 'closed';

export interface SupportTicket {
  id: string;
  ownerId: string;
  ownerName: string;
  subject: string;
  transcript: string;
  status: SupportTicketStatus;
  adminReply?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type UserNotificationKind =
  | 'payment_approved'
  | 'payment_rejected'
  | 'support_reply'
  | 'system';

export interface UserNotification {
  id: string;
  ownerId: string;
  kind: UserNotificationKind;
  title: string;
  message: string;
  read: boolean;
  linkHref?: string;
  createdAt?: unknown;
}

export interface FairOddsMarketRow {
  market: string;
  key: 'home' | 'draw' | 'away' | 'bttsYes' | 'over25';
  modelProbPct: number;
  fairOdds: number;
  bookOdds: number | null;
  evPct: number | null;
  hasValue: boolean;
}

export interface FairOddsResult {
  homeTeam: string;
  awayTeam: string;
  expectedGoals: {
    home: number;
    away: number;
  };
  probabilities: {
    homePct: number;
    drawPct: number;
    awayPct: number;
  };
  bttsPct: number;
  over25Pct: number;
  topScores: Array<{ score: string; pct: number }>;
  bookmakerMarginPct: number | null;
  markets: FairOddsMarketRow[];
  bestValueLabel: string | null;
  dataSource: string;
  neutralVenue: boolean;
  latencyMs: number;
}




