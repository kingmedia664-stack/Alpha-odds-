import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { INITIAL_FIXTURE_SLATE } from '../data/fixtures';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { clampGoals, gradePrediction, sanitizeId } from './scoring';
import { detectStreamProvider, isValidHttpsUrl } from './streamPlayer';
import {
  PLAN_TIERS,
  type AiHistoryItem,
  type AiTrackRecordItem,
  type AnnouncementSettings,
  type AnnouncementTone,
  type Competition,
  type ConfidenceLevel,
  type CrowdStats,
  type DailyAiPick,
  type Entitlement,
  type Fixture,
  type LeaderboardEntry,
  type LiveStream,
  type LiveStreamStatus,
  type MiniLeague,
  type PaymentRequest,
  type PayoutSettings,
  type PlanTier,
  type Prediction,
  type ReferralClaim,
  type ReferralCode,
  type SupportTicket,
  type SupportTicketStatus,
  type UserNotification,
  type UserNotificationKind,
  type UserProfile,
} from '../types';

export function isVerifiedAdmin(user: User | null): boolean {
  return Boolean(user && user.emailVerified && user.email === 'kingmedia664@gmail.com');
}

export async function ensureUserDocs(user: User): Promise<UserProfile> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  const boardPath = `leaderboard/${uid}`;
  const fallbackName = (user.displayName || user.email?.split('@')[0] || 'Player')
    .trim()
    .slice(0, 40);
  const safeEmail = (user.email || '').trim().slice(0, 120);

  let profile: UserProfile | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      profile = snap.data() as UserProfile;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!profile) {
    const payload = {
      uid,
      displayName: fallbackName,
      email: safeEmail,
      favoriteClub: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'users', uid), payload);
      profile = {
        uid,
        displayName: fallbackName,
        email: safeEmail,
        favoriteClub: '',
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  }

  try {
    const boardSnap = await getDoc(doc(db, 'leaderboard', uid));
    if (!boardSnap.exists()) {
      await setDoc(doc(db, 'leaderboard', uid), {
        uid,
        displayName: (profile.displayName || fallbackName).slice(0, 40),
        favoriteClub: (profile.favoriteClub || '').slice(0, 40),
        totalPoints: 0,
        exactScores: 0,
        correctOutcomes: 0,
        predictionsCount: 0,
        currentStreak: 0,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, boardPath);
  }

  return profile;
}

export async function updateUserPreferences(
  uid: string,
  displayName: string,
  favoriteClub: string,
): Promise<void> {
  const safeName = displayName.trim().slice(0, 40) || 'Player';
  const safeClub = favoriteClub.trim().slice(0, 40);
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: safeName,
      favoriteClub: safeClub,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }

  try {
    const boardRef = doc(db, 'leaderboard', uid);
    const snap = await getDoc(boardRef);
    if (snap.exists()) {
      await updateDoc(boardRef, {
        displayName: safeName,
        favoriteClub: safeClub,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `leaderboard/${uid}`);
  }
}

export async function fetchFixtures(): Promise<Fixture[]> {
  try {
    const q = query(
      collection(db, 'fixtures'),
      where('matchday', '>=', 1),
      orderBy('matchday', 'asc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Fixture)
      .sort((a, b) => a.kickoffAt.localeCompare(b.kickoffAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'fixtures');
  }
}

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  try {
    const q = query(
      collection(db, 'leaderboard'),
      where('totalPoints', '>=', 0),
      orderBy('totalPoints', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as LeaderboardEntry)
      .sort((a, b) => {
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        if (b.exactScores !== a.exactScores) return b.exactScores - a.exactScores;
        return a.displayName.localeCompare(b.displayName);
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'leaderboard');
  }
}

export async function fetchUserPredictions(uid: string): Promise<Prediction[]> {
  try {
    const q = query(
      collection(db, 'predictions'),
      where('ownerId', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Prediction) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'predictions');
  }
}

type CrowdBucket = 'homeVotes' | 'drawVotes' | 'awayVotes';

function outcomeBucket(homeGoals: number, awayGoals: number): CrowdBucket {
  if (homeGoals > awayGoals) return 'homeVotes';
  if (homeGoals < awayGoals) return 'awayVotes';
  return 'drawVotes';
}

export async function fetchCrowdStats(): Promise<Record<string, CrowdStats>> {
  try {
    const q = query(
      collection(db, 'crowdStats'),
      where('totalVotes', '>=', 0),
      limit(60),
    );
    const snap = await getDocs(q);
    const map: Record<string, CrowdStats> = {};
    for (const d of snap.docs) {
      const data = d.data() as CrowdStats;
      if (data.fixtureId) {
        map[data.fixtureId] = data;
      }
    }
    return map;
  } catch {
    return {};
  }
}

async function syncCrowdStatsDelta(
  fixtureId: string,
  prevBucket: CrowdBucket | null,
  nextBucket: CrowdBucket | null,
): Promise<CrowdStats | null> {
  if (prevBucket === nextBucket) return null;
  const statsRef = doc(db, 'crowdStats', fixtureId);
  try {
    const snap = await getDoc(statsRef);
    if (!snap.exists()) {
      if (!nextBucket) return null;
      const created: CrowdStats = {
        fixtureId,
        homeVotes: nextBucket === 'homeVotes' ? 1 : 0,
        drawVotes: nextBucket === 'drawVotes' ? 1 : 0,
        awayVotes: nextBucket === 'awayVotes' ? 1 : 0,
        totalVotes: 1,
      };
      await setDoc(statsRef, { ...created, updatedAt: serverTimestamp() });
      return created;
    }

    const curr = snap.data() as CrowdStats;
    const next = {
      homeVotes: Math.max(0, Math.min(100000, curr.homeVotes || 0)),
      drawVotes: Math.max(0, Math.min(100000, curr.drawVotes || 0)),
      awayVotes: Math.max(0, Math.min(100000, curr.awayVotes || 0)),
    };
    if (prevBucket) {
      next[prevBucket] = Math.max(0, next[prevBucket] - 1);
    }
    if (nextBucket) {
      next[nextBucket] = Math.min(100000, next[nextBucket] + 1);
    }
    const totalVotes = next.homeVotes + next.drawVotes + next.awayVotes;
    await updateDoc(statsRef, {
      ...next,
      totalVotes,
      updatedAt: serverTimestamp(),
    });
    return {
      fixtureId,
      ...next,
      totalVotes,
    };
  } catch {
    // Non-fatal so a user's prediction save always completes smoothly
    return null;
  }
}

export async function savePrediction(
  user: User,
  fixtureId: string,
  homeGoals: number,
  awayGoals: number,
  confidence: ConfidenceLevel,
  existingPrediction?: Prediction,
): Promise<Prediction> {
  const uid = user.uid;
  const safeFixtureId = sanitizeId(fixtureId, 64);
  const predictionId = `${safeFixtureId}_${uid}`;
  const safeHome = clampGoals(homeGoals);
  const safeAway = clampGoals(awayGoals);
  const predRef = doc(db, 'predictions', predictionId);

  if (existingPrediction) {
    const prevBucket = outcomeBucket(existingPrediction.homeGoals, existingPrediction.awayGoals);
    const nextBucket = outcomeBucket(safeHome, safeAway);
    try {
      await updateDoc(predRef, {
        homeGoals: safeHome,
        awayGoals: safeAway,
        confidence,
        updatedAt: serverTimestamp(),
      });
      await syncCrowdStatsDelta(safeFixtureId, prevBucket, nextBucket);
      return {
        ...existingPrediction,
        id: predictionId,
        homeGoals: safeHome,
        awayGoals: safeAway,
        confidence,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `predictions/${predictionId}`);
    }
  } else {
    try {
      await setDoc(predRef, {
        fixtureId: safeFixtureId,
        ownerId: uid,
        homeGoals: safeHome,
        awayGoals: safeAway,
        confidence,
        pointsAwarded: 0,
        resultType: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `predictions/${predictionId}`);
    }

    await syncCrowdStatsDelta(safeFixtureId, null, outcomeBucket(safeHome, safeAway));

    // Increment public predictionsCount by 1
    try {
      const boardRef = doc(db, 'leaderboard', uid);
      const snap = await getDoc(boardRef);
      if (snap.exists()) {
        const current = snap.data() as LeaderboardEntry;
        await updateDoc(boardRef, {
          predictionsCount: Math.min(1000, (current.predictionsCount || 0) + 1),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `leaderboard/${uid}`);
    }

    return {
      id: predictionId,
      fixtureId: safeFixtureId,
      ownerId: uid,
      homeGoals: safeHome,
      awayGoals: safeAway,
      confidence,
      pointsAwarded: 0,
      resultType: 'pending',
    };
  }
}

export async function removePrediction(
  fixtureId: string,
  uid: string,
  prevPrediction?: Prediction,
): Promise<void> {
  const safeFixtureId = sanitizeId(fixtureId, 64);
  const predictionId = `${safeFixtureId}_${uid}`;
  try {
    await deleteDoc(doc(db, 'predictions', predictionId));
    if (prevPrediction) {
      await syncCrowdStatsDelta(
        safeFixtureId,
        outcomeBucket(prevPrediction.homeGoals, prevPrediction.awayGoals),
        null,
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `predictions/${predictionId}`);
  }
}

export async function publishInitialFixtures(
  customSlate?: Omit<Fixture, 'createdAt' | 'updatedAt'>[],
): Promise<void> {
  const source = customSlate && customSlate.length > 0 ? customSlate : INITIAL_FIXTURE_SLATE;
  const batch = writeBatch(db);
  for (const item of source) {
    const safeId = sanitizeId(item.id, 64);
    const ref = doc(db, 'fixtures', safeId);
    const docData: Record<string, unknown> = {
      id: safeId,
      matchday: Math.max(1, Math.min(38, Math.round(item.matchday || 1))),
      competition: item.competition,
      homeTeam: item.homeTeam.trim().slice(0, 40),
      homeShort: item.homeShort.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'HOM',
      homeColor: /^#[0-9A-Fa-f]{6}$/.test(item.homeColor) ? item.homeColor : '#0F172A',
      awayTeam: item.awayTeam.trim().slice(0, 40),
      awayShort: item.awayShort.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'AWY',
      awayColor: /^#[0-9A-Fa-f]{6}$/.test(item.awayColor) ? item.awayColor : '#0F7A4A',
      homeForm: (item.homeForm || '').toUpperCase().replace(/[^WDL]/g, '').slice(0, 12),
      awayForm: (item.awayForm || '').toUpperCase().replace(/[^WDL]/g, '').slice(0, 12),
      stadium: item.stadium.trim().slice(0, 60) || item.competition,
      kickoffAt: item.kickoffAt.trim().slice(0, 32),
      status: item.status === 'live' || item.status === 'finished' ? item.status : 'scheduled',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof item.homeScore === 'number' && Number.isFinite(item.homeScore)) {
      docData.homeScore = clampGoals(item.homeScore);
    }
    if (typeof item.awayScore === 'number' && Number.isFinite(item.awayScore)) {
      docData.awayScore = clampGoals(item.awayScore);
    }
    batch.set(ref, docData);
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'fixtures');
  }
}

export interface NewFixtureInput {
  matchday: number;
  competition: Competition;
  homeTeam: string;
  homeShort: string;
  homeColor: string;
  awayTeam: string;
  awayShort: string;
  awayColor: string;
  stadium: string;
  kickoffAt: string;
}

export async function createCustomFixture(input: NewFixtureInput): Promise<Fixture> {
  const homeShort = input.homeShort.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'HOM';
  const awayShort = input.awayShort.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'AWY';
  const compPrefix = input.competition.toLowerCase().replace(/[^a-z]/g, '').slice(0, 2);
  const matchday = Math.max(1, Math.min(38, Math.round(input.matchday || 18)));
  const id = sanitizeId(`${compPrefix}_m${matchday}_${homeShort.toLowerCase()}_${awayShort.toLowerCase()}_${Date.now().toString(36).slice(-3)}`, 64);

  const fixtureData = {
    id,
    matchday,
    competition: input.competition,
    homeTeam: input.homeTeam.trim().slice(0, 40),
    homeShort,
    homeColor: /^#[0-9A-Fa-f]{6}$/.test(input.homeColor) ? input.homeColor : '#0F172A',
    awayTeam: input.awayTeam.trim().slice(0, 40),
    awayShort,
    awayColor: /^#[0-9A-Fa-f]{6}$/.test(input.awayColor) ? input.awayColor : '#334155',
    homeForm: 'WWDLW',
    awayForm: 'DWLWW',
    stadium: input.stadium.trim().slice(0, 60),
    kickoffAt: input.kickoffAt.trim().slice(0, 32),
    status: 'scheduled' as const,
  };

  try {
    await setDoc(doc(db, 'fixtures', id), {
      ...fixtureData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return fixtureData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `fixtures/${id}`);
  }
}

function computeCurrentStreak(
  userPredictions: Prediction[],
  kickoffByFixture: Map<string, string>,
): number {
  const settled = userPredictions
    .filter((p) => p.resultType !== 'pending')
    .sort((a, b) => {
      const aTime = kickoffByFixture.get(a.fixtureId) || '';
      const bTime = kickoffByFixture.get(b.fixtureId) || '';
      if (aTime !== bTime) return bTime.localeCompare(aTime);
      return b.fixtureId.localeCompare(a.fixtureId);
    });

  let streak = 0;
  for (const p of settled) {
    if ((p.pointsAwarded || 0) > 0) {
      streak += 1;
    } else {
      break;
    }
  }
  return Math.max(0, Math.min(1000, streak));
}

export async function settleFixtureAndScorePredictions(
  fixtureId: string,
  homeScore: number,
  awayScore: number,
): Promise<{ gradedCount: number }> {
  const safeHome = clampGoals(homeScore);
  const safeAway = clampGoals(awayScore);

  // 1. Mark fixture as finished with final score
  try {
    await updateDoc(doc(db, 'fixtures', fixtureId), {
      status: 'finished',
      homeScore: safeHome,
      awayScore: safeAway,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `fixtures/${fixtureId}`);
  }

  // 2. Fetch fixture kickoff timestamps once for deterministic streak ordering
  const fixturesList = await fetchFixtures().catch(() => [] as Fixture[]);
  const kickoffByFixture = new Map<string, string>();
  for (const fix of fixturesList) {
    kickoffByFixture.set(fix.id, fix.kickoffAt || '');
  }

  // 3. Fetch all predictions for this fixture (admin only list)
  let fixturePredictions: Prediction[] = [];
  try {
    const q = query(
      collection(db, 'predictions'),
      where('fixtureId', '==', fixtureId),
      limit(200),
    );
    const snap = await getDocs(q);
    fixturePredictions = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Prediction),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'predictions');
  }

  // 4. Grade every prediction, recompute streak, and update each user's leaderboard doc
  let gradedCount = 0;
  for (const pred of fixturePredictions) {
    if (!pred.id) continue;
    const prevPoints = pred.pointsAwarded || 0;
    const prevExact = pred.resultType === 'exact' ? 1 : 0;
    const prevOutcome =
      pred.resultType === 'exact' || pred.resultType === 'diff' || pred.resultType === 'outcome'
        ? 1
        : 0;

    const grade = gradePrediction(pred.homeGoals, pred.awayGoals, safeHome, safeAway);
    const nextExact = grade.resultType === 'exact' ? 1 : 0;
    const nextOutcome = grade.points > 0 ? 1 : 0;

    try {
      await updateDoc(doc(db, 'predictions', pred.id), {
        pointsAwarded: grade.points,
        resultType: grade.resultType,
        updatedAt: serverTimestamp(),
      });
      gradedCount += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `predictions/${pred.id}`);
    }

    const deltaPoints = grade.points - prevPoints;
    const deltaExact = nextExact - prevExact;
    const deltaOutcome = nextOutcome - prevOutcome;

    let nextStreak: number | null = null;
    try {
      const userPredsSnap = await getDocs(
        query(collection(db, 'predictions'), where('ownerId', '==', pred.ownerId), limit(200)),
      );
      const userPreds = userPredsSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Prediction),
      }));
      nextStreak = computeCurrentStreak(userPreds, kickoffByFixture);
    } catch {
      // Keep points update moving even if streak query fails transiently
    }

    try {
      const boardRef = doc(db, 'leaderboard', pred.ownerId);
      const snap = await getDoc(boardRef);
      if (snap.exists()) {
        const entry = snap.data() as LeaderboardEntry;
        const prevStreak = entry.currentStreak ?? 0;
        const streakChanged = nextStreak !== null && nextStreak !== prevStreak;
        if (deltaPoints !== 0 || deltaExact !== 0 || deltaOutcome !== 0 || streakChanged) {
          const updatePayload: Record<string, unknown> = {
            totalPoints: Math.max(0, Math.min(10000, (entry.totalPoints || 0) + deltaPoints)),
            exactScores: Math.max(0, Math.min(1000, (entry.exactScores || 0) + deltaExact)),
            correctOutcomes: Math.max(0, Math.min(1000, (entry.correctOutcomes || 0) + deltaOutcome)),
            updatedAt: serverTimestamp(),
          };
          if (nextStreak !== null) {
            updatePayload.currentStreak = nextStreak;
          }
          await updateDoc(boardRef, updatePayload);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `leaderboard/${pred.ownerId}`);
    }
  }

  return { gradedCount };
}

// ---- Payout Settings (Public read, Admin write) ----
export async function fetchPayoutSettings(): Promise<PayoutSettings | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'payout'));
    if (!snap.exists()) return null;
    return snap.data() as PayoutSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/payout');
  }
}

export async function savePayoutSettings(input: {
  momoProvider: string;
  momoNumber: string;
  accountName: string;
  bankName?: string;
  bankAccount?: string;
  instructions?: string;
}): Promise<PayoutSettings> {
  const payload = {
    momoProvider: input.momoProvider.trim().slice(0, 40),
    momoNumber: input.momoNumber.trim().slice(0, 24),
    accountName: input.accountName.trim().slice(0, 60),
    bankName: (input.bankName || '').trim().slice(0, 60),
    bankAccount: (input.bankAccount || '').trim().slice(0, 40),
    instructions: (input.instructions || '').trim().slice(0, 240),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'settings', 'payout'), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/payout');
  }
}

// ---- Announcement Banner Settings (Public read, Admin write) ----
export async function fetchAnnouncementSettings(): Promise<AnnouncementSettings | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'announcement'));
    if (!snap.exists()) return null;
    return snap.data() as AnnouncementSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/announcement');
  }
}

export async function saveAnnouncementSettings(input: {
  enabled: boolean;
  title: string;
  message: string;
  ctaLabel?: string;
  ctaHref?: string;
  tone: AnnouncementTone;
}): Promise<AnnouncementSettings> {
  const rawHref = (input.ctaHref || '').trim().slice(0, 240);
  const safeHref =
    rawHref === '' || /^#[a-zA-Z0-9_-]+$/.test(rawHref) || isValidHttpsUrl(rawHref)
      ? rawHref
      : '';
  const payload = {
    enabled: Boolean(input.enabled),
    title: input.title.trim().slice(0, 60),
    message: input.message.trim().slice(0, 200),
    ctaLabel: (input.ctaLabel || '').trim().slice(0, 32),
    ctaHref: safeHref,
    tone: input.tone,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'settings', 'announcement'), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/announcement');
  }
}

// ---- Entitlements (Owner/Admin read, Admin write only) ----
export async function fetchUserEntitlement(uid: string): Promise<Entitlement | null> {
  try {
    const snap = await getDoc(doc(db, 'entitlements', uid));
    if (!snap.exists()) return null;
    return snap.data() as Entitlement;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `entitlements/${uid}`);
  }
}

// ---- Payment Requests (Owner submit pending, Admin approve/reject) ----
export async function submitPaymentRequest(
  user: User,
  displayName: string,
  tier: PlanTier,
  method: 'momo' | 'bank',
  senderPhone: string,
  reference: string,
): Promise<PaymentRequest> {
  const plan = PLAN_TIERS.find((p) => p.id === tier);
  if (!plan) {
    throw new Error('Invalid plan tier selected.');
  }
  const id = sanitizeId(`pay_${tier}_${Date.now().toString(36)}_${user.uid.slice(0, 6)}`, 64);
  const safeName = (displayName || user.displayName || 'Player').trim().slice(0, 40);
  const safeRef = reference.trim().slice(0, 120);
  const safePhone = senderPhone.trim().slice(0, 24);

  const payload = {
    id,
    ownerId: user.uid,
    ownerName: safeName,
    tier: plan.id,
    amountGhs: plan.priceGhs,
    method,
    senderPhone: safePhone,
    reference: safeRef,
    status: 'pending' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'paymentRequests', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `paymentRequests/${id}`);
  }
}

export async function fetchMyPaymentRequests(uid: string): Promise<PaymentRequest[]> {
  try {
    const q = query(
      collection(db, 'paymentRequests'),
      where('ownerId', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PaymentRequest);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'paymentRequests');
  }
}

export async function fetchAllPaymentRequests(): Promise<PaymentRequest[]> {
  try {
    const q = query(
      collection(db, 'paymentRequests'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PaymentRequest)
      .sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (b.status === 'pending' && a.status !== 'pending') return 1;
        return 0;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'paymentRequests');
  }
}

export async function reviewPaymentRequest(
  adminUser: User,
  request: PaymentRequest,
  decision: 'approved' | 'rejected',
  adminNote = '',
): Promise<void> {
  const safeNote = adminNote.trim().slice(0, 180);

  try {
    await updateDoc(doc(db, 'paymentRequests', request.id), {
      status: decision,
      adminNote: safeNote,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `paymentRequests/${request.id}`);
  }

  if (decision === 'approved') {
    const plan = PLAN_TIERS.find((p) => p.id === request.tier);
    if (!plan) return;
    const expiresAt = new Date(Date.now() + plan.durationDays * 24 * 60 * 60 * 1000).toISOString();

    try {
      await setDoc(doc(db, 'entitlements', request.ownerId), {
        uid: request.ownerId,
        tier: plan.id,
        amountGhs: plan.priceGhs,
        status: 'active',
        source: request.method === 'paystack' ? 'paystack' : 'manual_momo',
        paymentReference: request.reference.slice(0, 120),
        creditsTotal: plan.creditsTotal,
        expiresAt,
        approvedBy: (adminUser.email || 'admin').slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `entitlements/${request.ownerId}`);
    }
  }
}

export async function replaceFixturesSlate(
  oldFixtures: Fixture[],
  newSlate: Omit<Fixture, 'createdAt' | 'updatedAt'>[],
): Promise<void> {
  if (newSlate.length === 0) return;
  const batch = writeBatch(db);
  for (const old of oldFixtures) {
    if (!newSlate.some((n) => sanitizeId(n.id, 64) === old.id)) {
      batch.delete(doc(db, 'fixtures', old.id));
    }
  }
  for (const item of newSlate) {
    const safeId = sanitizeId(item.id, 64);
    const ref = doc(db, 'fixtures', safeId);
    const docData: Record<string, unknown> = {
      id: safeId,
      matchday: Math.max(1, Math.min(38, Math.round(item.matchday || 1))),
      competition: item.competition,
      homeTeam: item.homeTeam.trim().slice(0, 40),
      homeShort: item.homeShort.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'HOM',
      homeColor: /^#[0-9A-Fa-f]{6}$/.test(item.homeColor) ? item.homeColor : '#0F172A',
      awayTeam: item.awayTeam.trim().slice(0, 40),
      awayShort: item.awayShort.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'AWY',
      awayColor: /^#[0-9A-Fa-f]{6}$/.test(item.awayColor) ? item.awayColor : '#0F7A4A',
      homeForm: (item.homeForm || '').toUpperCase().replace(/[^WDL]/g, '').slice(0, 12),
      awayForm: (item.awayForm || '').toUpperCase().replace(/[^WDL]/g, '').slice(0, 12),
      stadium: item.stadium.trim().slice(0, 60) || item.competition,
      kickoffAt: item.kickoffAt.trim().slice(0, 32),
      status: item.status === 'live' || item.status === 'finished' ? item.status : 'scheduled',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof item.homeScore === 'number' && Number.isFinite(item.homeScore)) {
      docData.homeScore = clampGoals(item.homeScore);
    }
    if (typeof item.awayScore === 'number' && Number.isFinite(item.awayScore)) {
      docData.awayScore = clampGoals(item.awayScore);
    }
    batch.set(ref, docData);
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'fixtures');
  }
}

export async function fetchAiTrackRecord(): Promise<AiTrackRecordItem[]> {
  try {
    const q = query(
      collection(db, 'aiTrackRecord'),
      where('status', 'in', ['pending', 'graded']),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AiTrackRecordItem)
      .sort((a, b) => Date.parse(b.kickoffAt) - Date.parse(a.kickoffAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'aiTrackRecord');
  }
}

export async function logDailyPickToTrackRecord(pick: DailyAiPick): Promise<void> {
  const id = sanitizeId(pick.fixtureId, 64);
  try {
    await setDoc(doc(db, 'aiTrackRecord', id), {
      id,
      source: 'pick_of_the_day',
      competition: pick.competition.slice(0, 48),
      homeTeam: pick.homeTeam.slice(0, 48),
      awayTeam: pick.awayTeam.slice(0, 48),
      predictedHome: clampGoals(pick.predictedHomeGoals),
      predictedAway: clampGoals(pick.predictedAwayGoals),
      confidence: pick.confidence === 'High' || pick.confidence === 'Low' ? pick.confidence : 'Medium',
      recommendedPick: pick.recommendedPick.slice(0, 80) || 'Match Outcome',
      kickoffAt: pick.kickoffAt.slice(0, 32),
      status: 'pending',
      resultType: 'pending',
      points: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `aiTrackRecord/${id}`);
  }
}

export async function gradeAiTrackRecordItem(
  item: AiTrackRecordItem,
  actualHome: number,
  actualAway: number,
): Promise<void> {
  const safeH = clampGoals(actualHome);
  const safeA = clampGoals(actualAway);
  const grade = gradePrediction(item.predictedHome, item.predictedAway, safeH, safeA);
  try {
    await updateDoc(doc(db, 'aiTrackRecord', item.id), {
      actualHome: safeH,
      actualAway: safeA,
      status: 'graded',
      resultType: grade.resultType,
      points: grade.points,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `aiTrackRecord/${item.id}`);
  }
}

export async function deleteAiTrackRecordItem(id: string): Promise<void> {
  const safeId = sanitizeId(id, 64);
  try {
    await deleteDoc(doc(db, 'aiTrackRecord', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `aiTrackRecord/${safeId}`);
  }
}

export async function fetchUserAiHistory(uid: string): Promise<AiHistoryItem[]> {
  try {
    const q = query(
      collection(db, 'aiHistory'),
      where('ownerId', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AiHistoryItem)
      .reverse();
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'aiHistory');
  }
}

export async function saveUserAiHistory(
  uid: string,
  entry: Omit<AiHistoryItem, 'id' | 'ownerId' | 'createdAt'>,
): Promise<AiHistoryItem> {
  const id = sanitizeId(`ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, 64);
  const payload: Record<string, unknown> = {
    id,
    ownerId: uid,
    kind: entry.kind,
    homeTeam: entry.homeTeam.trim().slice(0, 48) || 'Home',
    awayTeam: entry.awayTeam.trim().slice(0, 48) || 'Away',
    predictedHome: clampGoals(entry.predictedHome),
    predictedAway: clampGoals(entry.predictedAway),
    confidence: (entry.confidence || 'Medium').slice(0, 16),
    recommendedPick: (entry.recommendedPick || 'Match Outcome').slice(0, 80),
    summary: (entry.summary || 'AI score projection').slice(0, 360),
    createdAt: serverTimestamp(),
  };
  if (entry.competition && entry.competition.trim()) {
    payload.competition = entry.competition.trim().slice(0, 48);
  }
  try {
    await setDoc(doc(db, 'aiHistory', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `aiHistory/${id}`);
  }
  return {
    id,
    ownerId: uid,
    kind: entry.kind,
    competition: entry.competition,
    homeTeam: String(payload.homeTeam),
    awayTeam: String(payload.awayTeam),
    predictedHome: Number(payload.predictedHome),
    predictedAway: Number(payload.predictedAway),
    confidence: String(payload.confidence),
    recommendedPick: String(payload.recommendedPick),
    summary: String(payload.summary),
  };
}

export async function deleteUserAiHistory(id: string): Promise<void> {
  const safeId = sanitizeId(id, 64);
  try {
    await deleteDoc(doc(db, 'aiHistory', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `aiHistory/${safeId}`);
  }
}

// ---- Live Streams (Public read, Admin write only) ----
export interface NewLiveStreamInput {
  title: string;
  competition: string;
  homeTeam?: string;
  awayTeam?: string;
  streamUrl: string;
  thumbnailUrl?: string;
  status: LiveStreamStatus;
  kickoffAt?: string;
}

export function subscribeLiveStreams(
  onData: (streams: LiveStream[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'liveStreams'),
    where('status', 'in', ['live', 'upcoming', 'ended']),
    limit(40),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rank: Record<LiveStreamStatus, number> = { live: 0, upcoming: 1, ended: 2 };
      const list = snap.docs
        .map((d) => d.data() as LiveStream)
        .sort((a, b) => rank[a.status] - rank[b.status] || a.title.localeCompare(b.title));
      onData(list);
    },
    (err) => {
      if (onError) {
        onError(err);
      }
    },
  );
}

export async function createLiveStream(input: NewLiveStreamInput): Promise<LiveStream> {
  const url = input.streamUrl.trim().slice(0, 500);
  if (!isValidHttpsUrl(url)) {
    throw new Error('Stream URL must start with https://');
  }
  const thumb = (input.thumbnailUrl || '').trim().slice(0, 500);
  if (thumb && !isValidHttpsUrl(thumb)) {
    throw new Error('Thumbnail URL must start with https://');
  }
  const id = sanitizeId(
    `str_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    64,
  );
  const provider = detectStreamProvider(url);
  const title = input.title.trim().slice(0, 100);
  const competition = input.competition.trim().slice(0, 48) || 'Live Football';
  const payload: Record<string, unknown> = {
    id,
    title,
    competition,
    streamUrl: url,
    provider,
    status: input.status,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.homeTeam?.trim()) {
    payload.homeTeam = input.homeTeam.trim().slice(0, 48);
  }
  if (input.awayTeam?.trim()) {
    payload.awayTeam = input.awayTeam.trim().slice(0, 48);
  }
  if (thumb) {
    payload.thumbnailUrl = thumb;
  }
  if (input.kickoffAt?.trim()) {
    payload.kickoffAt = input.kickoffAt.trim().slice(0, 32);
  }

  try {
    await setDoc(doc(db, 'liveStreams', id), payload);
    return {
      id,
      title,
      competition,
      homeTeam: input.homeTeam?.trim() || undefined,
      awayTeam: input.awayTeam?.trim() || undefined,
      streamUrl: url,
      provider,
      thumbnailUrl: thumb || undefined,
      status: input.status,
      kickoffAt: input.kickoffAt?.trim() || undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `liveStreams/${id}`);
  }
}

export async function updateLiveStreamStatus(
  id: string,
  status: LiveStreamStatus,
): Promise<void> {
  const safeId = sanitizeId(id, 64);
  try {
    await updateDoc(doc(db, 'liveStreams', safeId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `liveStreams/${safeId}`);
  }
}

export async function deleteLiveStream(id: string): Promise<void> {
  const safeId = sanitizeId(id, 64);
  try {
    await deleteDoc(doc(db, 'liveStreams', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `liveStreams/${safeId}`);
  }
}

// ---- Private Friend Mini-Leagues (Keyed by Uppercase Invite Code) ----
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function sanitizeInviteCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

function generateInviteCode(length = 6): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

export async function fetchMyMiniLeagues(uid: string): Promise<MiniLeague[]> {
  try {
    const q = query(
      collection(db, 'miniLeagues'),
      where('memberIds', 'array-contains', uid),
      limit(20),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as MiniLeague)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'miniLeagues');
  }
}

export async function createMiniLeague(
  user: User,
  displayName: string,
  leagueName: string,
): Promise<MiniLeague> {
  const safeName = leagueName.trim().slice(0, 40);
  if (safeName.length < 2) {
    throw new Error('League name must be at least 2 characters.');
  }
  const safeCreatorName = (displayName || user.displayName || 'Player').trim().slice(0, 40) || 'Player';

  let code = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = generateInviteCode(6);
    const existingSnap = await getDoc(doc(db, 'miniLeagues', candidate));
    if (!existingSnap.exists()) {
      code = candidate;
      break;
    }
  }
  if (!code) {
    code = generateInviteCode(8);
  }

  const payload = {
    id: code,
    name: safeName,
    inviteCode: code,
    creatorId: user.uid,
    creatorName: safeCreatorName,
    memberIds: [user.uid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'miniLeagues', code), payload);
    return {
      id: code,
      name: safeName,
      inviteCode: code,
      creatorId: user.uid,
      creatorName: safeCreatorName,
      memberIds: [user.uid],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `miniLeagues/${code}`);
  }
}

export async function joinMiniLeagueByCode(
  user: User,
  rawCode: string,
): Promise<MiniLeague> {
  const code = sanitizeInviteCode(rawCode);
  if (code.length < 6) {
    throw new Error('Enter a valid 6-character invite code.');
  }
  const leagueRef = doc(db, 'miniLeagues', code);
  let snap;
  try {
    snap = await getDoc(leagueRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `miniLeagues/${code}`);
  }
  if (!snap || !snap.exists()) {
    throw new Error('No private league found with that invite code.');
  }
  const data = snap.data() as MiniLeague;
  if (data.memberIds.includes(user.uid)) {
    return data;
  }
  if (data.memberIds.length >= 50) {
    throw new Error('This mini-league has reached its 50-player limit.');
  }

  try {
    await updateDoc(leagueRef, {
      memberIds: arrayUnion(user.uid),
      updatedAt: serverTimestamp(),
    });
    return {
      ...data,
      memberIds: [...data.memberIds, user.uid],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `miniLeagues/${code}`);
  }
}

export async function leaveMiniLeague(user: User, leagueId: string): Promise<void> {
  const code = sanitizeInviteCode(leagueId);
  try {
    await updateDoc(doc(db, 'miniLeagues', code), {
      memberIds: arrayRemove(user.uid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `miniLeagues/${code}`);
  }
}

export async function deleteMiniLeague(leagueId: string): Promise<void> {
  const code = sanitizeInviteCode(leagueId);
  try {
    await deleteDoc(doc(db, 'miniLeagues', code));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `miniLeagues/${code}`);
  }
}

// ---- Referral Rewards (1 free AI prediction credit per unique friend signup) ----
export async function getOrCreateReferralCode(
  user: User,
  displayName: string,
): Promise<ReferralCode> {
  try {
    const q = query(
      collection(db, 'referrals'),
      where('ownerId', '==', user.uid),
      limit(1),
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      return snap.docs[0].data() as ReferralCode;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'referrals');
  }

  let code = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `AO${generateInviteCode(6)}`;
    const existingSnap = await getDoc(doc(db, 'referrals', candidate)).catch(() => null);
    if (!existingSnap || !existingSnap.exists()) {
      code = candidate;
      break;
    }
  }
  if (!code) {
    code = `AO${generateInviteCode(8)}`;
  }

  const safeName = (displayName || user.displayName || 'Player').trim().slice(0, 40) || 'Player';
  const payload = {
    code,
    ownerId: user.uid,
    ownerName: safeName,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'referrals', code), payload);
    return {
      code,
      ownerId: user.uid,
      ownerName: safeName,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `referrals/${code}`);
  }
}

export async function fetchMyReferralClaims(uid: string): Promise<ReferralClaim[]> {
  try {
    const q = query(
      collection(db, 'referralClaims'),
      where('referrerId', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ReferralClaim);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'referralClaims');
  }
}

export async function claimReferralInvite(
  user: User,
  displayName: string,
  rawCode: string,
): Promise<{ claimed: boolean; reason?: 'invalid' | 'self' | 'already_claimed'; ownerName?: string }> {
  const code = sanitizeInviteCode(rawCode);
  if (code.length < 6) return { claimed: false, reason: 'invalid' };

  const claimRef = doc(db, 'referralClaims', user.uid);
  const existingClaim = await getDoc(claimRef).catch(() => null);
  if (existingClaim && existingClaim.exists()) {
    return { claimed: false, reason: 'already_claimed' };
  }

  const refSnap = await getDoc(doc(db, 'referrals', code)).catch(() => null);
  if (!refSnap || !refSnap.exists()) {
    return { claimed: false, reason: 'invalid' };
  }

  const refData = refSnap.data() as ReferralCode;
  if (refData.ownerId === user.uid) {
    return { claimed: false, reason: 'self' };
  }

  const safeRefereeName = (displayName || user.displayName || 'Player').trim().slice(0, 40) || 'Player';
  try {
    await setDoc(claimRef, {
      refereeUid: user.uid,
      refereeName: safeRefereeName,
      referrerId: refData.ownerId,
      code,
      createdAt: serverTimestamp(),
    });
    return { claimed: true, ownerName: refData.ownerName };
  } catch {
    return { claimed: false, reason: 'already_claimed' };
  }
}

// ---- Support Tickets (Escalated from Support Chat to Admin Desk) ----
export async function createSupportTicket(
  user: User,
  displayName: string,
  subject: string,
  transcript: string,
): Promise<SupportTicket> {
  const id = sanitizeId(`tkt_${Date.now().toString(36)}_${user.uid.slice(0, 6)}`, 64);
  const safeName = (displayName || user.displayName || 'Player').trim().slice(0, 40) || 'Player';
  const safeSubject = subject.trim().slice(0, 100) || 'Support request';
  const safeTranscript = transcript.trim().slice(0, 2000) || safeSubject;
  const payload = {
    id,
    ownerId: user.uid,
    ownerName: safeName,
    subject: safeSubject.length >= 3 ? safeSubject : `${safeSubject} info`,
    transcript: safeTranscript.length >= 3 ? safeTranscript : `${safeTranscript} details`,
    status: 'open' as SupportTicketStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'supportTickets', id), payload);
    return {
      id,
      ownerId: user.uid,
      ownerName: payload.ownerName,
      subject: payload.subject,
      transcript: payload.transcript,
      status: 'open',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `supportTickets/${id}`);
  }
}

export function subscribeAllSupportTickets(
  onData: (tickets: SupportTicket[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'supportTickets'),
    where('status', 'in', ['open', 'answered', 'closed']),
    limit(40),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rank: Record<SupportTicketStatus, number> = { open: 0, answered: 1, closed: 2 };
      const list = snap.docs
        .map((d) => d.data() as SupportTicket)
        .sort((a, b) => rank[a.status] - rank[b.status] || b.id.localeCompare(a.id));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function replyToSupportTicket(
  ticket: SupportTicket,
  adminReply: string,
  status: SupportTicketStatus = 'answered',
): Promise<void> {
  const safeReply = adminReply.trim().slice(0, 1000);
  try {
    await updateDoc(doc(db, 'supportTickets', ticket.id), {
      status,
      adminReply: safeReply,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `supportTickets/${ticket.id}`);
  }

  if (safeReply) {
    await createUserNotification({
      ownerId: ticket.ownerId,
      kind: 'support_reply',
      title: `Support reply: ${ticket.subject}`.slice(0, 80),
      message: safeReply.slice(0, 360),
      linkHref: '',
    });
  }
}

// ---- User Notifications (Admin-authored real-time inbox) ----
export async function createUserNotification(input: {
  ownerId: string;
  kind: UserNotificationKind;
  title: string;
  message: string;
  linkHref?: string;
}): Promise<void> {
  const id = sanitizeId(`ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, 64);
  const safeTitle = input.title.trim().slice(0, 80) || 'Alpha Odds update';
  const safeMessage = input.message.trim().slice(0, 360) || 'Check your account for details.';
  const rawHref = (input.linkHref || '').trim().slice(0, 80);
  const safeHref = rawHref && /^#[a-zA-Z0-9_-]+$/.test(rawHref) ? rawHref : '';
  const payload: Record<string, unknown> = {
    id,
    ownerId: input.ownerId,
    kind: input.kind,
    title: safeTitle.length >= 2 ? safeTitle : 'Update',
    message: safeMessage.length >= 2 ? safeMessage : 'Open Alpha Odds to view.',
    read: false,
    createdAt: serverTimestamp(),
  };
  if (safeHref) {
    payload.linkHref = safeHref;
  }
  try {
    await setDoc(doc(db, 'notifications', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

export function subscribeUserNotifications(
  uid: string,
  onData: (items: UserNotification[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'notifications'),
    where('ownerId', '==', uid),
    limit(25),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as UserNotification)
        .sort((a, b) => {
          if (a.read !== b.read) return a.read ? 1 : -1;
          return b.id.localeCompare(a.id);
        });
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function markNotificationRead(id: string): Promise<void> {
  const safeId = sanitizeId(id, 64);
  try {
    await updateDoc(doc(db, 'notifications', safeId), {
      read: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${safeId}`);
  }
}

export async function markAllNotificationsRead(items: UserNotification[]): Promise<void> {
  const unread = items.filter((n) => !n.read);
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  for (const item of unread.slice(0, 25)) {
    batch.update(doc(db, 'notifications', sanitizeId(item.id, 64)), { read: true });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export async function deleteUserNotification(id: string): Promise<void> {
  const safeId = sanitizeId(id, 64);
  try {
    await deleteDoc(doc(db, 'notifications', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `notifications/${safeId}`);
  }
}


