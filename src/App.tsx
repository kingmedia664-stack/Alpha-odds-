import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { Search, Star, X } from 'lucide-react';
import { auth, db, googleProvider } from './firebase';
import {
  claimReferralInvite,
  createCustomFixture,
  createLiveStream,
  createSupportTicket,
  deleteAiTrackRecordItem,
  deleteLiveStream,
  deleteUserAiHistory,
  ensureUserDocs,
  fetchAiTrackRecord,
  fetchAllPaymentRequests,
  fetchAnnouncementSettings,
  fetchCrowdStats,
  fetchFixtures,
  fetchLeaderboard,
  fetchMyPaymentRequests,
  fetchPayoutSettings,
  fetchUserAiHistory,
  fetchUserEntitlement,
  fetchUserPredictions,
  gradeAiTrackRecordItem,
  isVerifiedAdmin,
  logDailyPickToTrackRecord,
  markAllNotificationsRead,
  markNotificationRead,
  publishInitialFixtures,
  removePrediction,
  replaceFixturesSlate,
  replyToSupportTicket,
  reviewPaymentRequest,
  saveAnnouncementSettings,
  savePayoutSettings,
  savePrediction,
  saveUserAiHistory,
  settleFixtureAndScorePredictions,
  submitPaymentRequest,
  subscribeAllSupportTickets,
  subscribeLiveStreams,
  subscribeUserNotifications,
  updateLiveStreamStatus,
  updateUserPreferences,
  type NewFixtureInput,
  type NewLiveStreamInput,
} from './lib/firestoreApi';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SupportChatWidget } from './components/SupportChatWidget';
import { Header } from './components/Header';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { AlphaOddsGuideVideo } from './components/AlphaOddsGuideVideo';
import { KickoffHeroSection } from './components/KickoffHeroSection';
import { HomeMatchSections } from './components/HomeMatchSections';
import { FixtureCard } from './components/FixtureCard';
import { LeaderboardSection } from './components/LeaderboardSection';
import { MyPicksSection } from './components/MyPicksSection';
import { AdminDesk } from './components/AdminDesk';
import { LiveCenterSection } from './components/LiveCenterSection';
import { AiMatchLab } from './components/AiMatchLab';
import { AiTrackRecordSection } from './components/AiTrackRecordSection';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlansSection } from './components/PlansSection';
import { MobileBottomNav } from './components/MobileBottomNav';
import { useTheme } from './hooks/useTheme';
import { useMatchReminders, type MatchReminder } from './hooks/useMatchReminders';
import { useSoundEffects } from './hooks/useSoundEffects';
import { normalizeTeamName, useFavoriteTeams } from './hooks/useFavoriteTeams';
import { useTeamLiveAlerts } from './hooks/useTeamLiveAlerts';
import {
  COMPETITIONS,
  type AiHistoryItem,
  type AiTrackRecordItem,
  type AnnouncementSettings,
  type Competition,
  type CrowdStats,
  type DailyAiPick,
  type DraftPick,
  type Entitlement,
  type FeaturedLeagueMeta,
  type Fixture,
  type HomeMatchItem,
  type LeaderboardEntry,
  type LiveStream,
  type LiveStreamStatus,
  type PaymentRequest,
  type PayoutSettings,
  type PlanTier,
  type Prediction,
  type SupportTicket,
  type UserNotification,
  type UserProfile,
} from './types';

function AlphaOddsApp() {
  const { theme, setTheme } = useTheme();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [liveCount, setLiveCount] = useState(0);
  const [liveStreams, setLiveStreams] = useState<LiveStream[]>([]);
  const [requestedLiveTab, setRequestedLiveTab] = useState<{
    tab: 'scores' | 'standings' | 'teams' | 'videos';
    leagueCode?: string;
    dayOffset?: number;
    liveOnly?: boolean;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return subscribeLiveStreams(
      (streams) => setLiveStreams(streams),
      () => {
        // Keep current stream list if listener encounters a transient network issue
      },
    );
  }, []);

  const liveStreamCount = useMemo(
    () => liveStreams.filter((s) => s.status === 'live').length,
    [liveStreams],
  );

  const jumpToLiveTab = useCallback((tab: 'scores' | 'standings' | 'teams' | 'videos') => {
    setRequestedLiveTab({ tab, nonce: Date.now() });
    document.getElementById('live')?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const [dbFixtures, setDbFixtures] = useState<Fixture[]>([]);
  const [liveFixtures, setLiveFixtures] = useState<Fixture[]>([]);
  const [categoryMatches, setCategoryMatches] = useState<HomeMatchItem[]>([]);
  const [featuredLeagueMeta, setFeaturedLeagueMeta] = useState<FeaturedLeagueMeta[]>([]);
  const [liveFixturesLoading, setLiveFixturesLoading] = useState(true);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [boardLoading, setBoardLoading] = useState(true);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [aiTrackRecords, setAiTrackRecords] = useState<AiTrackRecordItem[]>([]);
  const [aiTrackLoading, setAiTrackLoading] = useState(true);
  const [aiHistory, setAiHistory] = useState<AiHistoryItem[]>([]);
  const [aiHistoryLoading, setAiHistoryLoading] = useState(false);

  const [drafts, setDrafts] = useState<Record<string, DraftPick>>({});
  const [savingFixtureId, setSavingFixtureId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const [compFilter, setCompFilter] = useState<'All' | Competition>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'finished'>('all');
  const [myTeamsOnly, setMyTeamsOnly] = useState(false);
  const [fixtureSearch, setFixtureSearch] = useState('');
  const [crowdStats, setCrowdStats] = useState<Record<string, CrowdStats>>({});
  const [historyLookup, setHistoryLookup] = useState<{
    team: string;
    opponent: string;
    nonce: number;
  } | null>(null);
  const [performanceLookup, setPerformanceLookup] = useState<{
    homeTeam: string;
    awayTeam: string;
    nonce: number;
  } | null>(null);

  // Payment & Entitlement state
  const [paystackEnabled, setPaystackEnabled] = useState(false);
  const [payoutSettings, setPayoutSettings] = useState<PayoutSettings | null>(null);
  const [announcementSettings, setAnnouncementSettings] = useState<AnnouncementSettings | null>(null);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const [myRequests, setMyRequests] = useState<PaymentRequest[]>([]);
  const [allRequests, setAllRequests] = useState<PaymentRequest[]>([]);
  const [passToken, setPassToken] = useState<string | null>(null);
  const [passActiveTier, setPassActiveTier] = useState<PlanTier | null>(null);
  const [remainingCredits, setRemainingCredits] = useState<number | null>(null);
  const [referralCreditsEarned, setReferralCreditsEarned] = useState(0);
  const [referralCreditsRemaining, setReferralCreditsRemaining] = useState(0);
  const [isReferralOnly, setIsReferralOnly] = useState(false);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const prevEntActiveRef = useRef<boolean | null>(null);
  const claimedRefAttemptedRef = useRef<string | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifInitRef = useRef(false);

  const adminUser = isVerifiedAdmin(user);

  const showToast = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  }, []);

  const handleReminderDue = useCallback(
    (reminder: MatchReminder, minutesLeft: number) => {
      const msg =
        minutesLeft > 0
          ? `Kickoff in ${minutesLeft} min: ${reminder.homeTeam} vs ${reminder.awayTeam}`
          : `Kickoff now: ${reminder.homeTeam} vs ${reminder.awayTeam}`;
      showToast(msg);
    },
    [showToast],
  );

  const { isReminded, toggleReminder } = useMatchReminders(handleReminderDue);
  const {
    soundEnabled,
    toggleSound,
    playGoalAlert,
    playPredictionChime,
    playChipTick,
  } = useSoundEffects();
  const { followedTeams, toggleFollow, isFollowing, matchesFollowedTeam } = useFavoriteTeams(
    profile?.favoriteClub,
  );

  const handleToggleFixtureTeam = useCallback(
    (name: string, shortName: string, competition: string) => {
      const normalized = normalizeTeamName(name) || name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
      const leagueCode = competition.toLowerCase().replace(/[^a-z]/g, '').slice(0, 6) || 'club';
      toggleFollow({
        id: `club_${normalized}`,
        name,
        shortName: shortName || name.slice(0, 4).toUpperCase(),
        leagueCode,
        leagueName: competition,
        logo: '',
      });
    },
    [toggleFollow],
  );

  const handleToggleReminder = useCallback(
    (fixture: Fixture) => {
      void toggleReminder(fixture).then((res) => {
        showToast(res.message);
      });
    },
    [toggleReminder, showToast],
  );

  // Merged fixture list: live Firestore fixtures take priority; otherwise real upcoming fixtures from ESPN
  const publishedIdSet = useMemo(() => new Set(dbFixtures.map((f) => f.id)), [dbFixtures]);

  const allFixtures = useMemo<Fixture[]>(() => {
    if (dbFixtures.length > 0) return dbFixtures;
    return liveFixtures;
  }, [dbFixtures, liveFixtures]);

  const { alertsEnabled, toggleAlerts, notifyMatchEvent } = useTeamLiveAlerts({
    followedTeams,
    fixtures: allFixtures,
    predictions,
    onInAppAlert: (msg) => showToast(msg),
  });

  const handleToggleAlerts = useCallback(() => {
    void toggleAlerts().then((res) => showToast(res.message));
  }, [toggleAlerts, showToast]);

  const predictionsByFixture = useMemo(() => {
    const map = new Map<string, Prediction>();
    for (const p of predictions) {
      map.set(p.fixtureId, p);
    }
    return map;
  }, [predictions]);

  const filteredFixtures = useMemo(() => {
    const q = fixtureSearch.trim().toLowerCase();
    return allFixtures.filter((fix) => {
      if (myTeamsOnly && followedTeams.length > 0 && !matchesFollowedTeam(fix.homeTeam, fix.awayTeam)) {
        return false;
      }
      if (compFilter !== 'All' && fix.competition !== compFilter) return false;
      if (statusFilter === 'open' && fix.status !== 'scheduled') return false;
      if (statusFilter === 'finished' && fix.status !== 'finished') return false;
      if (q) {
        const matches =
          fix.homeTeam.toLowerCase().includes(q) ||
          fix.awayTeam.toLowerCase().includes(q) ||
          fix.homeShort.toLowerCase().includes(q) ||
          fix.awayShort.toLowerCase().includes(q) ||
          fix.competition.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [allFixtures, compFilter, statusFilter, fixtureSearch, myTeamsOnly, followedTeams.length, matchesFollowedTeam]);

  const loadPublicData = useCallback(async () => {
    setBoardLoading(true);
    setAiTrackLoading(true);
    try {
      const [fixList, boardList, payoutDoc, announcementDoc, trackList, crowdMap] = await Promise.all([
        fetchFixtures(),
        fetchLeaderboard(),
        fetchPayoutSettings().catch(() => null),
        fetchAnnouncementSettings().catch(() => null),
        fetchAiTrackRecord().catch(() => []),
        fetchCrowdStats().catch(() => ({})),
      ]);
      setDbFixtures(fixList);
      setLeaderboard(boardList);
      setPayoutSettings(payoutDoc);
      setAnnouncementSettings(announcementDoc);
      setAiTrackRecords(trackList);
      setCrowdStats(crowdMap);
    } catch {
      // Leave current state intact if public query fails during boot
    } finally {
      setBoardLoading(false);
      setAiTrackLoading(false);
    }
  }, []);

  const loadPrivateData = useCallback(async (currentUser: User) => {
    setAiHistoryLoading(true);
    const [loadedProfile, userPreds, userEnt, userReqs, savedAi] = await Promise.all([
      ensureUserDocs(currentUser),
      fetchUserPredictions(currentUser.uid),
      fetchUserEntitlement(currentUser.uid).catch(() => null),
      fetchMyPaymentRequests(currentUser.uid).catch(() => []),
      fetchUserAiHistory(currentUser.uid).catch(() => []),
    ]);
    setProfile(loadedProfile);
    setPredictions(userPreds);
    setEntitlement(userEnt);
    setMyRequests(userReqs);
    setAiHistory(savedAi);
    setAiHistoryLoading(false);
    if (isVerifiedAdmin(currentUser)) {
      const adminReqs = await fetchAllPaymentRequests().catch(() => []);
      setAllRequests(adminReqs);
    } else {
      setAllRequests([]);
    }
    setDrafts((prev) => {
      const next = { ...prev };
      for (const p of userPreds) {
        next[p.fixtureId] = {
          homeGoals: p.homeGoals,
          awayGoals: p.awayGoals,
          confidence: p.confidence,
        };
      }
      return next;
    });
    const refreshedBoard = await fetchLeaderboard();
    setLeaderboard(refreshedBoard);
  }, []);

  useEffect(() => {
    void loadPublicData();
    void fetch('/api/featured-fixtures')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            fixtures?: Fixture[];
            categoryMatches?: HomeMatchItem[];
            leagueMeta?: FeaturedLeagueMeta[];
          } | null,
        ) => {
          if (data && Array.isArray(data.fixtures)) {
            setLiveFixtures(data.fixtures);
          }
          if (data && Array.isArray(data.categoryMatches)) {
            setCategoryMatches(data.categoryMatches);
          } else if (data && Array.isArray(data.fixtures)) {
            setCategoryMatches(
              data.fixtures.map((f) => ({
                id: f.id,
                leagueCode: f.leagueCode || 'eng.1',
                leagueName: f.competition,
                leagueLogo: f.leagueLogo,
                homeTeam: f.homeTeam,
                homeShort: f.homeShort,
                homeColor: f.homeColor,
                homeLogo: f.homeLogo,
                awayTeam: f.awayTeam,
                awayShort: f.awayShort,
                awayColor: f.awayColor,
                awayLogo: f.awayLogo,
                kickoffAt: f.kickoffAt,
                status: f.status,
                homeScore: f.homeScore,
                awayScore: f.awayScore,
                odds1x2: f.odds1x2,
              })),
            );
          }
          if (data && Array.isArray(data.leagueMeta)) {
            setFeaturedLeagueMeta(data.leagueMeta);
          }
        },
      )
      .catch(() => {})
      .finally(() => setLiveFixturesLoading(false));
    void fetch('/api/payments/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { paystackEnabled?: boolean } | null) => {
        if (cfg && typeof cfg.paystackEnabled === 'boolean') {
          setPaystackEnabled(cfg.paystackEnabled);
        }
      })
      .catch(() => {});
  }, [loadPublicData]);

  const syncPaymentStatus = useCallback(async (currentUser: User) => {
    try {
      const idToken = await currentUser.getIdToken();
      const resp = await fetch('/api/payments/status', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        active?: boolean;
        tier?: PlanTier;
        isAdmin?: boolean;
        isReferralOnly?: boolean;
        remainingCredits?: number | null;
        referralCreditsEarned?: number;
        referralCreditsRemaining?: number;
        passToken?: string;
      };
      setReferralCreditsEarned(
        typeof data.referralCreditsEarned === 'number' ? data.referralCreditsEarned : 0,
      );
      setReferralCreditsRemaining(
        typeof data.referralCreditsRemaining === 'number' ? data.referralCreditsRemaining : 0,
      );
      setIsReferralOnly(Boolean(data.isReferralOnly));
      if (data.active) {
        if (data.passToken) {
          setPassToken(data.passToken);
        }
        if (!data.isAdmin && data.tier) {
          setPassActiveTier(data.tier);
        }
        setRemainingCredits(
          typeof data.remainingCredits === 'number' ? data.remainingCredits : null,
        );
      } else {
        setPassToken(null);
        setPassActiveTier(null);
        setRemainingCredits(null);
      }
    } catch {
      // Keep existing client state if status check fails temporarily
    }
  }, []);

  const verifyPaystackReference = useCallback(
    async (reference: string): Promise<boolean> => {
      if (!user) return false;
      try {
        const idToken = await user.getIdToken();
        const resp = await fetch('/api/payments/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ reference }),
        });
        const data = (await resp.json()) as {
          passToken?: string;
          tier?: PlanTier;
          amountGhs?: number;
          remainingCredits?: number | null;
          error?: string;
        };
        if (resp.ok && data.passToken && data.tier) {
          setPassToken(data.passToken);
          setPassActiveTier(data.tier);
          setRemainingCredits(
            typeof data.remainingCredits === 'number' ? data.remainingCredits : null,
          );
          showToast(
            `${data.tier.toUpperCase()} activated (GHS ${data.amountGhs ?? ''}). AI predictions unlocked!`,
          );
          document.getElementById('ai-lab')?.scrollIntoView({ behavior: 'smooth' });
          return true;
        }
        showToast(data.error || 'Could not confirm Paystack payment yet.', 'err');
        return false;
      } catch {
        showToast('Network error verifying payment.', 'err');
        return false;
      }
    },
    [user, showToast],
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        void loadPrivateData(currentUser);
        void syncPaymentStatus(currentUser);
      } else {
        prevEntActiveRef.current = null;
        setProfile(null);
        setPredictions([]);
        setEntitlement(null);
        setMyRequests([]);
        setAllRequests([]);
        setPassToken(null);
        setPassActiveTier(null);
        setRemainingCredits(null);
        setReferralCreditsEarned(0);
        setReferralCreditsRemaining(0);
        setIsReferralOnly(false);
        claimedRefAttemptedRef.current = null;
      }
    });
    return unsubscribe;
  }, [loadPrivateData, syncPaymentStatus]);

  // Real-time notifications inbox for signed-in user
  useEffect(() => {
    if (!authReady || !user) {
      setNotifications([]);
      notifInitRef.current = false;
      seenNotifIdsRef.current.clear();
      return;
    }
    return subscribeUserNotifications(
      user.uid,
      (items) => {
        if (notifInitRef.current) {
          for (const item of items) {
            if (!item.read && !seenNotifIdsRef.current.has(item.id)) {
              showToast(`${item.title}`);
            }
          }
        }
        seenNotifIdsRef.current = new Set(items.map((i) => i.id));
        notifInitRef.current = true;
        setNotifications(items);
      },
      () => {},
    );
  }, [authReady, user, showToast]);

  // Real-time support ticket queue for verified admin
  useEffect(() => {
    if (!authReady || !adminUser) {
      setSupportTickets([]);
      return;
    }
    return subscribeAllSupportTickets(
      (tickets) => setSupportTickets(tickets),
      () => {},
    );
  }, [authReady, adminUser]);

  // Capture ?ref=CODE invite parameter on arrival so it persists across sign-in
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawRef = params.get('ref');
      if (!rawRef) return;
      const cleaned = rawRef.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      if (cleaned.length >= 6) {
        window.localStorage.setItem('alpha_odds_pending_ref', cleaned);
      }
    } catch {
      // Ignore storage access errors in restricted browsers
    }
  }, []);

  // Auto-claim pending VIP referral invite once the friend finishes signing in
  useEffect(() => {
    if (!authReady || !user || !profile) return;
    let pendingCode = '';
    try {
      pendingCode = (window.localStorage.getItem('alpha_odds_pending_ref') || '').trim();
    } catch {
      return;
    }
    if (!pendingCode) return;
    const attemptKey = `${user.uid}:${pendingCode}`;
    if (claimedRefAttemptedRef.current === attemptKey) return;
    claimedRefAttemptedRef.current = attemptKey;

    void claimReferralInvite(user, profile.displayName || user.displayName || 'Player', pendingCode)
      .then((res) => {
        try {
          window.localStorage.removeItem('alpha_odds_pending_ref');
        } catch {
          // Ignore storage error
        }
        const params = new URLSearchParams(window.location.search);
        if (params.has('ref')) {
          params.delete('ref');
          const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
          window.history.replaceState({}, '', nextUrl);
        }
        if (res.claimed) {
          showToast(
            `VIP invite applied! ${res.ownerName || 'Your friend'} earned 1 free AI prediction credit.`,
          );
          void syncPaymentStatus(user);
        }
      })
      .catch(() => {
        // Leave state clean without blocking sign-in flow
      });
  }, [authReady, user, profile, showToast, syncPaymentStatus]);

  // Real-time listener so manual MoMo/bank approvals unlock predictions immediately without refreshing
  useEffect(() => {
    if (!authReady || !user) return;
    const entRef = doc(db, 'entitlements', user.uid);
    const unsubscribe = onSnapshot(
      entRef,
      (snap) => {
        if (!snap.exists()) {
          setEntitlement(null);
          prevEntActiveRef.current = false;
          return;
        }
        const data = snap.data() as Entitlement;
        setEntitlement(data);
        const isActive =
          data.status === 'active' && Date.parse(data.expiresAt) > Date.now();
        if (prevEntActiveRef.current === false && isActive) {
          void syncPaymentStatus(user);
          showToast(`${data.tier.toUpperCase()} unlocked — AI predictions are now active!`);
          document.getElementById('ai-lab')?.scrollIntoView({ behavior: 'smooth' });
        }
        prevEntActiveRef.current = isActive;
      },
      () => {
        // Ignore transient listener errors while auth settles
      },
    );
    return unsubscribe;
  }, [authReady, user, syncPaymentStatus, showToast]);

  // Verify Paystack return reference if user came back from checkout
  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const ref =
      params.get('paystack_ref') || params.get('reference') || params.get('trxref');
    if (!ref) return;

    void verifyPaystackReference(ref).finally(() => {
      params.delete('paystack_ref');
      params.delete('reference');
      params.delete('trxref');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    });
  }, [user, verifyPaystackReference]);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in to Alpha Odds.');
    } catch {
      showToast('Sign-in was cancelled or blocked. Please try again.', 'err');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showToast('Signed out.');
  };

  const getDraft = (fixtureId: string): DraftPick => {
    if (drafts[fixtureId]) return drafts[fixtureId];
    const saved = predictionsByFixture.get(fixtureId);
    if (saved) {
      return {
        homeGoals: saved.homeGoals,
        awayGoals: saved.awayGoals,
        confidence: saved.confidence,
      };
    }
    return { homeGoals: 1, awayGoals: 1, confidence: 'medium' };
  };

  const handleDraftChange = (fixtureId: string, next: DraftPick) => {
    setDrafts((prev) => ({ ...prev, [fixtureId]: next }));
  };

  const handleSavePick = async (fixtureId: string) => {
    if (!user) {
      await handleSignIn();
      return;
    }
    if (!publishedIdSet.has(fixtureId)) {
      showToast('This matchday slate has not been published by the admin yet.', 'err');
      return;
    }
    const draft = getDraft(fixtureId);
    const existing = predictionsByFixture.get(fixtureId);
    setSavingFixtureId(fixtureId);
    try {
      const updated = await savePrediction(
        user,
        fixtureId,
        draft.homeGoals,
        draft.awayGoals,
        draft.confidence,
        existing,
      );
      setPredictions((prev) => {
        const rest = prev.filter((p) => p.fixtureId !== fixtureId);
        return [...rest, updated];
      });
      playPredictionChime();
      const [boardList, nextCrowd] = await Promise.all([
        fetchLeaderboard(),
        fetchCrowdStats().catch(() => crowdStats),
      ]);
      setLeaderboard(boardList);
      setCrowdStats(nextCrowd);
      showToast(existing ? 'Prediction updated.' : 'Prediction saved.');
    } catch {
      showToast('Could not save prediction. Check connection and try again.', 'err');
    } finally {
      setSavingFixtureId(null);
    }
  };

  const handleDeletePrediction = async (fixtureId: string) => {
    if (!user) return;
    const prevPred = predictionsByFixture.get(fixtureId);
    try {
      await removePrediction(fixtureId, user.uid, prevPred);
      setPredictions((prev) => prev.filter((p) => p.fixtureId !== fixtureId));
      const nextCrowd = await fetchCrowdStats().catch(() => crowdStats);
      setCrowdStats(nextCrowd);
      showToast('Prediction removed.');
    } catch {
      showToast('Could not remove prediction.', 'err');
    }
  };

  const handleUpdateProfile = async (displayName: string, favoriteClub: string) => {
    if (!user) return;
    await updateUserPreferences(user.uid, displayName, favoriteClub);
    setProfile((prev) => (prev ? { ...prev, displayName, favoriteClub } : prev));
    const boardList = await fetchLeaderboard();
    setLeaderboard(boardList);
    showToast('Profile updated.');
  };

  const handlePublishSlate = async () => {
    if (liveFixtures.length === 0) {
      showToast('Live upcoming fixtures are still loading. Please try again.', 'err');
      return;
    }
    await publishInitialFixtures(liveFixtures);
    await loadPublicData();
    showToast(`Published ${liveFixtures.length} upcoming fixtures with real dates.`);
  };

  const handleRefreshSlate = async () => {
    const resp = await fetch('/api/featured-fixtures');
    const data = resp.ok ? ((await resp.json()) as { fixtures?: Fixture[] }) : null;
    const nextList = data?.fixtures && data.fixtures.length > 0 ? data.fixtures : liveFixtures;
    if (nextList.length === 0) {
      showToast('Could not fetch fresh upcoming fixtures right now.', 'err');
      return;
    }
    setLiveFixtures(nextList);
    await replaceFixturesSlate(dbFixtures, nextList);
    await loadPublicData();
    showToast(`Refreshed slate with ${nextList.length} upcoming fixtures.`);
  };

  const handleAutoSettleFixtures = async () => {
    const open = dbFixtures.filter((f) => f.status !== 'finished');
    if (open.length === 0) {
      showToast('No open fixtures to settle.');
      return;
    }
    const resp = await fetch('/api/fixtures/check-results', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: open.map((f) => ({
          id: f.id,
          competition: f.competition,
          homeTeam: f.homeTeam,
          awayTeam: f.awayTeam,
          kickoffAt: f.kickoffAt,
        })),
      }),
    });
    if (!resp.ok) {
      showToast('Could not check official scores right now.', 'err');
      return;
    }
    const data = (await resp.json()) as {
      results?: Array<{ id: string; homeScore: number; awayScore: number }>;
    };
    const matches = data.results || [];
    if (matches.length === 0) {
      showToast('No newly finished matches found yet.');
      return;
    }
    let totalGraded = 0;
    for (const m of matches) {
      const { gradedCount } = await settleFixtureAndScorePredictions(m.id, m.homeScore, m.awayScore);
      totalGraded += gradedCount;
    }
    await loadPublicData();
    if (user) {
      const userPreds = await fetchUserPredictions(user.uid);
      setPredictions(userPreds);
    }
    showToast(`Auto-settled ${matches.length} matches (${totalGraded} picks scored).`);
  };

  const handleLogDailyPick = async (pick: DailyAiPick) => {
    try {
      await logDailyPickToTrackRecord(pick);
      const updated = await fetchAiTrackRecord();
      setAiTrackRecords(updated);
      showToast('Daily AI Pick logged to public Track Record.');
    } catch {
      showToast('Could not log AI Pick right now.', 'err');
    }
  };

  const handleAutoGradeTrackRecord = async () => {
    const pending = aiTrackRecords.filter((r) => r.status === 'pending');
    if (pending.length === 0) {
      showToast('No pending AI picks to grade.');
      return;
    }
    const resp = await fetch('/api/fixtures/check-results', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: pending.map((r) => ({
          id: r.id,
          competition: r.competition,
          homeTeam: r.homeTeam,
          awayTeam: r.awayTeam,
          kickoffAt: r.kickoffAt,
        })),
      }),
    });
    if (!resp.ok) {
      showToast('Could not check final results right now.', 'err');
      return;
    }
    const data = (await resp.json()) as {
      results?: Array<{ id: string; homeScore: number; awayScore: number }>;
    };
    const found = data.results || [];
    if (found.length === 0) {
      showToast('No finished matches found yet for tracked AI picks.');
      return;
    }
    for (const r of found) {
      const item = pending.find((p) => p.id === r.id);
      if (item) {
        await gradeAiTrackRecordItem(item, r.homeScore, r.awayScore);
      }
    }
    const refreshed = await fetchAiTrackRecord();
    setAiTrackRecords(refreshed);
    showToast(`Graded ${found.length} tracked AI pick(s).`);
  };

  const handleDeleteTrackRecord = async (id: string) => {
    await deleteAiTrackRecordItem(id);
    setAiTrackRecords((prev) => prev.filter((r) => r.id !== id));
    showToast('Removed track record entry.');
  };

  const handleSaveAiHistory = (entry: Omit<AiHistoryItem, 'id' | 'ownerId' | 'createdAt'>) => {
    if (!user) return;
    void saveUserAiHistory(user.uid, entry)
      .then((saved) => {
        setAiHistory((prev) => [saved, ...prev].slice(0, 30));
      })
      .catch(() => {
        // Do not block prediction display if saving history fails
      });
  };

  const handleDeleteAiHistory = (id: string) => {
    void deleteUserAiHistory(id)
      .then(() => {
        setAiHistory((prev) => prev.filter((i) => i.id !== id));
      })
      .catch(() => {
        showToast('Could not delete saved slip.', 'err');
      });
  };

  const handleCreateFixture = async (input: NewFixtureInput) => {
    await createCustomFixture(input);
    await loadPublicData();
    showToast('Fixture added to matchday board.');
  };

  const handleSettleFixture = async (
    fixtureId: string,
    homeScore: number,
    awayScore: number,
  ) => {
    const { gradedCount } = await settleFixtureAndScorePredictions(
      fixtureId,
      homeScore,
      awayScore,
    );
    await loadPublicData();
    if (user) {
      const userPreds = await fetchUserPredictions(user.uid);
      setPredictions(userPreds);
    }
    showToast(`Match settled (${gradedCount} picks scored).`);
  };

  const myLeaderboardEntry = useMemo(
    () => leaderboard.find((e) => e.uid === user?.uid),
    [leaderboard, user?.uid],
  );

  const displayName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Player';

  return (
    <div id="top" className="min-h-screen bg-transparent text-[var(--ao-ink)] flex flex-col transition-colors">
      <Header
        user={user}
        displayName={displayName}
        isAdmin={adminUser}
        theme={theme}
        onSelectTheme={setTheme}
        soundEnabled={soundEnabled}
        onToggleSound={toggleSound}
        alertsEnabled={alertsEnabled}
        onToggleAlerts={handleToggleAlerts}
        notifications={notifications}
        onMarkNotificationRead={(id) => void markNotificationRead(id).catch(() => {})}
        onMarkAllNotificationsRead={() => void markAllNotificationsRead(notifications).catch(() => {})}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        signingIn={signingIn}
      />

      <AnnouncementBanner announcement={announcementSettings} />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6">
        {/* Redesigned Broadcast Kickoff Stage & 4-Column Quick Dock */}
        <KickoffHeroSection
          fixtures={allFixtures}
          nowMs={nowMs}
          liveCount={liveCount}
          liveStreamCount={liveStreamCount}
          onJumpLive={jumpToLiveTab}
          onPredictFixture={(home, away) => {
            setPerformanceLookup({ homeTeam: home, awayTeam: away, nonce: Date.now() });
            document.getElementById('ai-lab')?.scrollIntoView({ behavior: 'smooth' });
          }}
          onScrollToFixtures={() => {
            document.getElementById('fixtures')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />

        {/* Category match sections: Live Now, Featured Matches, Premier League, La Liga, Serie A, Bundesliga, Champions League, Ghana Premier League */}
        <HomeMatchSections
          matches={categoryMatches}
          leagueMeta={featuredLeagueMeta}
          loading={liveFixturesLoading}
          onOpenAiLab={(home, away) => {
            setPerformanceLookup({ homeTeam: home, awayTeam: away, nonce: Date.now() });
            document.getElementById('ai-lab')?.scrollIntoView({ behavior: 'smooth' });
          }}
          onSeeAllCategory={({ leagueCode, liveOnly, firstKickoffAt }) => {
            let dayOffset: number | undefined;
            if (!liveOnly && firstKickoffAt) {
              const targetTs = Date.parse(firstKickoffAt);
              if (Number.isFinite(targetTs)) {
                const target = new Date(targetTs);
                const now = new Date();
                const tDay = new Date(target.getFullYear(), target.getMonth(), target.getDate());
                const cDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                const diffDays = Math.round((tDay.getTime() - cDay.getTime()) / (24 * 60 * 60 * 1000));
                if (diffDays >= -1 && diffDays <= 3) {
                  dayOffset = diffDays;
                }
              }
            }
            setRequestedLiveTab({
              tab: 'scores',
              leagueCode,
              ...(typeof liveOnly === 'boolean' ? { liveOnly } : {}),
              ...(dayOffset !== undefined ? { dayOffset } : {}),
              nonce: Date.now(),
            });
            document.getElementById('live')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />

        {/* Daily Live Scores, Standings, Global Team Search, Live Streams & Official Highlights */}
        <LiveCenterSection
          requestedTab={requestedLiveTab}
          onLiveCountChange={setLiveCount}
          onGoalAlert={playGoalAlert}
          onMatchEvent={notifyMatchEvent}
          followedTeams={followedTeams}
          onToggleFollow={toggleFollow}
          liveStreams={liveStreams}
          isAdmin={adminUser}
          onPredictScore={(home, away) => {
            setPerformanceLookup({ homeTeam: home, awayTeam: away, nonce: Date.now() });
            document.getElementById('ai-lab')?.scrollIntoView({ behavior: 'smooth' });
          }}
          onViewHistory={(home, away) => {
            setHistoryLookup({ team: home, opponent: away, nonce: Date.now() });
            document.getElementById('ai-lab')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />

        {/* Fixtures & Prediction Board */}
        <section id="fixtures" className="scroll-mt-20 pb-16">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                Matchday Fixtures
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {dbFixtures.length > 0
                  ? `${dbFixtures.filter((f) => f.status === 'scheduled').length} open matches · ${predictions.length} of your picks saved`
                  : liveFixturesLoading
                    ? 'Loading real upcoming fixtures and official kickoff dates...'
                    : 'Live upcoming fixtures with official kickoff dates. Scores lock at kickoff.'}
              </p>
            </div>

            {/* Status segmented filter */}
            <div className="inline-flex items-center gap-1 p-1 bg-[var(--ao-band)] border border-[var(--ao-line)] rounded-sm">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'open', label: 'Open' },
                  { id: 'finished', label: 'Results' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 min-h-[32px] text-[11px] font-bold uppercase tracking-wide rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-[#001E28] dark:bg-[#E11D48] text-white'
                      : 'text-[var(--ao-ink-muted)] hover:text-[var(--ao-ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick-search bar */}
          <div className="mb-3 relative">
            <label htmlFor="fixtures-quick-search" className="sr-only">
              Search fixtures by team name or competition
            </label>
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              id="fixtures-quick-search"
              type="text"
              inputMode="search"
              value={fixtureSearch}
              onChange={(e) => setFixtureSearch(e.target.value)}
              placeholder="Search matches by team or competition (e.g. Arsenal, Premier League)..."
              aria-label="Search fixtures by team name or competition"
              className="w-full pl-10 pr-24 py-2 min-h-[40px] text-sm bg-[var(--ao-surface)] text-[var(--ao-ink)] placeholder:text-slate-400 border border-[var(--ao-line)] rounded-sm focus:outline-none focus:ring-2 focus:ring-[#E11D48]/30 focus:border-[#E11D48] transition-colors"
            />
            {fixtureSearch.trim() && (
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-2">
                <span className="text-[11px] font-[family-name:var(--font-mono)] text-[var(--ao-ink-subtle)] tabular-nums hidden sm:inline">
                  {filteredFixtures.length} {filteredFixtures.length === 1 ? 'match' : 'matches'}
                </span>
                <button
                  type="button"
                  onClick={() => setFixtureSearch('')}
                  aria-label="Clear search"
                  className="p-1.5 text-[var(--ao-ink-subtle)] hover:text-[var(--ao-ink)] rounded-sm hover:bg-[var(--ao-band)] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Competition filter tabs */}
          <div className="mb-5 flex items-center gap-1.5 overflow-x-auto pb-1">
            {followedTeams.length > 0 && (
              <button
                type="button"
                onClick={() => setMyTeamsOnly((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-[11px] font-bold uppercase tracking-wide rounded-sm border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  myTeamsOnly
                    ? 'bg-amber-500 text-slate-950 border-amber-500'
                    : 'bg-[var(--ao-surface)] text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700/60 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${myTeamsOnly ? 'fill-current' : ''}`} />
                My Teams ({followedTeams.length})
              </button>
            )}
            {(['All', ...COMPETITIONS] as const).map((comp) => (
              <button
                key={comp}
                type="button"
                onClick={() => setCompFilter(comp)}
                className={`px-3 py-1.5 min-h-[34px] text-[11px] font-bold uppercase tracking-wide rounded-sm border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  compFilter === comp
                    ? 'bg-[#001E28] dark:bg-[#E11D48] text-white border-[#001E28] dark:border-[#E11D48]'
                    : 'bg-[var(--ao-surface)] text-[var(--ao-ink-muted)] border-[var(--ao-line)] hover:text-[var(--ao-ink)] hover:bg-[var(--ao-band)]'
                }`}
              >
                {comp}
              </button>
            ))}
          </div>

          {adminUser && dbFixtures.length === 0 && liveFixtures.length > 0 && (
            <div className="mb-6 px-5 py-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Admin action required to open predictions
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Publish these {liveFixtures.length} real upcoming fixtures with verified dates so players can lock in picks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handlePublishSlate()}
                className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors whitespace-nowrap cursor-pointer"
              >
                Publish Upcoming Fixtures
              </button>
            </div>
          )}

          {liveFixturesLoading && dbFixtures.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                Loading real upcoming matches and kickoff dates...
              </p>
            </div>
          ) : filteredFixtures.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No fixtures match this filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCompFilter('All');
                  setStatusFilter('all');
                  setMyTeamsOnly(false);
                  setFixtureSearch('');
                }}
                className="mt-4 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Show All Fixtures
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {filteredFixtures.map((fixture) => {
                const leagueKey =
                  fixture.competition.toLowerCase().replace(/[^a-z]/g, '').slice(0, 6) || 'club';
                const homeNorm = normalizeTeamName(fixture.homeTeam);
                const awayNorm = normalizeTeamName(fixture.awayTeam);
                const matchedAiPick = aiTrackRecords.find(
                  (rec) =>
                    normalizeTeamName(rec.homeTeam) === homeNorm &&
                    normalizeTeamName(rec.awayTeam) === awayNorm,
                );
                return (
                  <FixtureCard
                    key={fixture.id}
                    fixture={fixture}
                    draft={getDraft(fixture.id)}
                    saved={predictionsByFixture.get(fixture.id)}
                    crowdStats={crowdStats[fixture.id]}
                    aiPick={matchedAiPick}
                    isPublishedInDb={publishedIdSet.has(fixture.id)}
                    isSignedIn={Boolean(authReady && user)}
                    isSaving={savingFixtureId === fixture.id}
                    hasReminder={isReminded(fixture.id)}
                    isHomeFollowed={isFollowing(
                      `club_${normalizeTeamName(fixture.homeTeam)}`,
                      leagueKey,
                      fixture.homeTeam,
                    )}
                    isAwayFollowed={isFollowing(
                      `club_${normalizeTeamName(fixture.awayTeam)}`,
                      leagueKey,
                      fixture.awayTeam,
                    )}
                    onToggleFollowTeam={handleToggleFixtureTeam}
                    onToggleReminder={handleToggleReminder}
                    onChipTap={playChipTick}
                    onDraftChange={handleDraftChange}
                    onSave={(id) => void handleSavePick(id)}
                    onRequestSignIn={() => void handleSignIn()}
                    onPredictScore={(home, away) => {
                      setPerformanceLookup({ homeTeam: home, awayTeam: away, nonce: Date.now() });
                      document.getElementById('ai-lab')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    onViewHistory={(home, away) => {
                      setHistoryLookup({ team: home, opponent: away, nonce: Date.now() });
                      document.getElementById('ai-lab')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                  />
                );
              })}
            </div>
          )}
        </section>

        {/* Free Daily AI Pick of the Day & Verified Track Record */}
        <AiTrackRecordSection
          records={aiTrackRecords}
          recordsLoading={aiTrackLoading}
          isAdmin={adminUser}
          onLogDailyPick={handleLogDailyPick}
          onAutoGradeRecords={handleAutoGradeTrackRecord}
          onDeleteRecord={handleDeleteTrackRecord}
          onNotify={(msg) => showToast(msg)}
          onPredictScore={(home, away) => {
            setPerformanceLookup({ homeTeam: home, awayTeam: away, nonce: Date.now() });
            document.getElementById('ai-lab')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />

        {/* AI Performance Predictor, Odds Image Predictor, Team Match History & Saved Slips */}
        <AiMatchLab
          fixtures={allFixtures}
          externalLookup={historyLookup}
          externalPredict={performanceLookup}
          user={user}
          hasAiAccess={
            adminUser ||
            referralCreditsRemaining > 0 ||
            ((Boolean(passActiveTier) ||
              Boolean(
                entitlement?.status === 'active' &&
                  Date.parse(entitlement.expiresAt) > Date.now(),
              )) &&
              remainingCredits !== 0)
          }
          hasVvvipAccess={
            adminUser ||
            (!isReferralOnly && passActiveTier === 'vvvip') ||
            (entitlement?.status === 'active' &&
              entitlement.tier === 'vvvip' &&
              Date.parse(entitlement.expiresAt) > Date.now())
          }
          activeTierLabel={
            adminUser
              ? 'Admin access active'
              : isReferralOnly && referralCreditsRemaining > 0
                ? 'Referral credit active'
                : remainingCredits === 0 && referralCreditsRemaining === 0
                  ? null
                  : passActiveTier && !isReferralOnly
                    ? `${passActiveTier.toUpperCase()} pass active`
                    : entitlement?.status === 'active' &&
                        Date.parse(entitlement.expiresAt) > Date.now()
                      ? `${entitlement.tier.toUpperCase()} plan active`
                      : referralCreditsRemaining > 0
                        ? 'Referral credit active'
                        : null
          }
          remainingCredits={adminUser ? null : remainingCredits}
          passToken={passToken}
          aiHistory={aiHistory}
          aiHistoryLoading={aiHistoryLoading}
          onSaveAiHistory={handleSaveAiHistory}
          onDeleteAiHistory={handleDeleteAiHistory}
          onCreditsUpdate={(nextRemaining) => {
            setRemainingCredits(nextRemaining);
            if (user) {
              void syncPaymentStatus(user);
            }
          }}
          onSignIn={() => void handleSignIn()}
        />

        {/* Paid Tiers: Starter (GHS 50), VIP (GH₵20/wk), VVIP (GH₵50/wk), VVVIP (GH₵100/wk) */}
        <PlansSection
          user={user}
          isAdmin={adminUser}
          displayName={displayName}
          paystackEnabled={paystackEnabled}
          payoutSettings={payoutSettings}
          entitlement={entitlement}
          myRequests={myRequests}
          passActiveTier={passActiveTier}
          referralCreditsEarned={referralCreditsEarned}
          referralCreditsRemaining={referralCreditsRemaining}
          isReferralOnly={isReferralOnly}
          onSignIn={() => void handleSignIn()}
          onNotify={(text, tone) => showToast(text, tone)}
          onRefreshPaymentStatus={() => {
            if (user) void syncPaymentStatus(user);
          }}
          onSubmitManualPayment={async (tier, method, senderPhone, reference) => {
            if (!user) return;
            await submitPaymentRequest(
              user,
              displayName,
              tier,
              method,
              senderPhone,
              reference,
            );
            const [reqs, adminReqs] = await Promise.all([
              fetchMyPaymentRequests(user.uid),
              adminUser ? fetchAllPaymentRequests() : Promise.resolve([]),
            ]);
            setMyRequests(reqs);
            if (adminUser) setAllRequests(adminReqs);
            showToast('Payment reference submitted for confirmation.');
          }}
          onStartPaystack={async (tier) => {
            if (!user) return null;
            const idToken = await user.getIdToken();
            const resp = await fetch('/api/payments/initialize', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({ tier }),
            });
            const data = (await resp.json()) as {
              authorizationUrl?: string;
              reference?: string;
              error?: string;
            };
            if (!resp.ok || !data.authorizationUrl || !data.reference) {
              throw new Error(data.error || 'Unable to start Paystack checkout.');
            }
            return {
              authorizationUrl: data.authorizationUrl,
              reference: data.reference,
            };
          }}
          onVerifyPaystack={verifyPaystackReference}
        />

        {/* Season Leaderboard & Private Mini-Leagues */}
        <LeaderboardSection
          entries={leaderboard}
          loading={boardLoading}
          currentUid={user?.uid}
          user={user}
          displayName={profile?.displayName || user?.displayName || 'Player'}
          onRefresh={() => void loadPublicData()}
          onSignIn={() => void handleSignIn()}
          onNotify={(text, tone) => showToast(text, tone)}
        />

        {/* My Picks & History */}
        <MyPicksSection
          userId={user?.uid}
          profile={profile}
          entry={myLeaderboardEntry}
          fixtures={allFixtures}
          predictions={predictions}
          onSignIn={() => void handleSignIn()}
          onUpdateProfile={handleUpdateProfile}
          onDeletePrediction={handleDeletePrediction}
        />

        {/* How Alpha Odds Works & Scoring */}
        <section id="rules" className="scroll-mt-20 py-16 border-t border-slate-200 dark:border-slate-800 space-y-10">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              How Alpha Odds Works
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Everything is organized around one daily matchday flow—from checking live games to locking in picks and running AI predictions.
            </p>
          </div>

          <AlphaOddsGuideVideo />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                01. Track live matches &amp; teams
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Check live scores refreshing automatically every 45 seconds, star your favorite clubs, inspect upcoming fixtures ahead, and watch official highlight clips—always free.
              </p>
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                02. Lock picks or run AI scouting
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Enter free matchday picks before kickoff to climb the leaderboard, or unlock VIP/VVIP/VVVIP to predict scores from live global team form and odds screenshots.
              </p>
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                03. Official 90-minute scoring
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Community picks settle on the official full-time score (90 minutes plus stoppage time). Ties on the leaderboard break by exact scorelines hit, then display name.
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-5">
              <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-[#0F7A4A] dark:text-emerald-400 tabular-nums leading-none">
                5 pts
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Exact final scoreline</p>
            </div>
            <div className="p-5">
              <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                3 pts
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Outcome &amp; goal difference</p>
            </div>
            <div className="p-5">
              <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                2 pts
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Correct winner or draw</p>
            </div>
            <div className="p-5">
              <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-500 dark:text-slate-400 tabular-nums leading-none">
                0 pts
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Incorrect match outcome</p>
            </div>
          </div>
        </section>

        {/* Admin Matchday Desk & Payouts (verified admin only) */}
        {adminUser && (
          <AdminDesk
            dbFixtures={dbFixtures}
            hasUnpublishedSlate={dbFixtures.length === 0}
            payoutSettings={payoutSettings}
            announcementSettings={announcementSettings}
            paymentRequests={allRequests}
            paystackEnabled={paystackEnabled}
            liveStreams={liveStreams}
            supportTickets={supportTickets}
            onReplyTicket={async (ticket, replyText) => {
              await replyToSupportTicket(ticket, replyText);
              showToast(`Reply sent to ${ticket.ownerName}.`);
            }}
            onPublishSlate={handlePublishSlate}
            onRefreshSlate={handleRefreshSlate}
            onAutoSettle={handleAutoSettleFixtures}
            onCreateFixture={handleCreateFixture}
            onSettleFixture={handleSettleFixture}
            onCreateLiveStream={async (input: NewLiveStreamInput) => {
              await createLiveStream(input);
              showToast('Live stream published.');
            }}
            onUpdateLiveStreamStatus={async (id: string, status: LiveStreamStatus) => {
              await updateLiveStreamStatus(id, status);
              showToast(
                status === 'live'
                  ? 'Stream is now Live.'
                  : status === 'ended'
                    ? 'Stream marked as ended.'
                    : 'Stream set to upcoming.',
              );
            }}
            onDeleteLiveStream={async (id: string) => {
              await deleteLiveStream(id);
              showToast('Live stream removed.');
            }}
            onSavePayoutSettings={async (input) => {
              const saved = await savePayoutSettings(input);
              setPayoutSettings(saved);
              showToast('Payout details saved.');
            }}
            onSaveAnnouncementSettings={async (input) => {
              const saved = await saveAnnouncementSettings(input);
              setAnnouncementSettings(saved);
              showToast(saved.enabled ? 'Announcement banner published.' : 'Announcement banner hidden.');
            }}
            onReviewPayment={async (request, decision) => {
              if (!user) return;
              await reviewPaymentRequest(user, request, decision);
              const refreshed = await fetchAllPaymentRequests();
              setAllRequests(refreshed);
              if (request.ownerId === user.uid) {
                const myEnt = await fetchUserEntitlement(user.uid);
                setEntitlement(myEnt);
              }
              showToast(
                decision === 'approved'
                  ? `Approved ${request.tier.toUpperCase()} access.`
                  : 'Payment request rejected.',
              );
            }}
          />
        )}
      </main>

      <footer className="border-t border-white/10 bg-[var(--ao-chrome)] text-white/75 transition-colors pb-20 md:pb-0">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-sm">
          <div className="flex items-center gap-5">
            <span className="font-[family-name:var(--font-display)] text-lg font-bold uppercase tracking-wide text-white">
              Alpha <span className="text-[#FF0046]">Odds</span>
            </span>
            <span className="text-xs text-white/55">© 2026 Alpha Odds</span>
          </div>
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-5 text-xs font-semibold uppercase tracking-wide">
            <a href="#live" className="hover:text-white transition-colors">
              Scores
            </a>
            <a href="#fixtures" className="hover:text-white transition-colors">
              Fixtures
            </a>
            <a href="#ai-lab" className="hover:text-white transition-colors">
              AI Lab
            </a>
            <a href="#plans" className="hover:text-white transition-colors">
              Plans
            </a>
            <a href="#leaderboard" className="hover:text-white transition-colors">
              Standings
            </a>
            <a href="#my-picks" className="hover:text-white transition-colors">
              My Picks
            </a>
            <a href="#rules" className="hover:text-white transition-colors">
              Rules
            </a>
          </nav>
        </div>
      </footer>

      <MobileBottomNav
        liveCount={liveCount}
        hasPaidAccess={
          adminUser ||
          Boolean(passActiveTier) ||
          Boolean(
            entitlement?.status === 'active' &&
              Date.parse(entitlement.expiresAt) > Date.now(),
          )
        }
      />

      <OfflineIndicator />

      <SupportChatWidget
        activeTierLabel={
          adminUser
            ? 'Admin access active'
            : isReferralOnly && referralCreditsRemaining > 0
              ? 'Referral credit active'
              : passActiveTier && !isReferralOnly
                ? `${passActiveTier.toUpperCase()} pass active`
                : entitlement?.status === 'active' &&
                    Date.parse(entitlement.expiresAt) > Date.now()
                  ? `${entitlement.tier.toUpperCase()} plan active`
                  : null
        }
        isSignedIn={Boolean(user)}
        onSignIn={handleSignIn}
        onEscalateToAdmin={async (subject, transcript) => {
          if (!user) return;
          await createSupportTicket(user, displayName, subject, transcript);
          showToast('Support ticket sent to Admin Desk.');
        }}
      />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-36 md:bottom-20 right-4 md:right-5 z-50 px-4 py-2.5 rounded-md text-sm font-medium border shadow-sm transition-opacity ${
            toast.tone === 'err'
              ? 'bg-red-50 dark:bg-red-950 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800'
              : 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-500'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AlphaOddsApp />
    </ErrorBoundary>
  );
}
