import { useEffect, useState } from 'react';
import {
  COMPETITIONS,
  type AnnouncementSettings,
  type AnnouncementTone,
  type Competition,
  type Fixture,
  type LiveStream,
  type LiveStreamStatus,
  type PaymentRequest,
  type PayoutSettings,
  type SupportTicket,
} from '../types';
import { clampGoals, formatKickoff } from '../lib/scoring';
import { getProviderLabel, parseStreamUrl } from '../lib/streamPlayer';
import { ClubShield } from './ClubShield';
import type { NewFixtureInput, NewLiveStreamInput } from '../lib/firestoreApi';

interface AdminDeskProps {
  dbFixtures: Fixture[];
  hasUnpublishedSlate: boolean;
  payoutSettings: PayoutSettings | null;
  announcementSettings: AnnouncementSettings | null;
  paymentRequests: PaymentRequest[];
  paystackEnabled: boolean;
  liveStreams: LiveStream[];
  supportTickets: SupportTicket[];
  onReplyTicket: (ticket: SupportTicket, replyText: string) => Promise<void>;
  onPublishSlate: () => Promise<void>;
  onRefreshSlate: () => Promise<void>;
  onAutoSettle: () => Promise<void>;
  onCreateFixture: (input: NewFixtureInput) => Promise<void>;
  onSettleFixture: (fixtureId: string, homeScore: number, awayScore: number) => Promise<void>;
  onCreateLiveStream: (input: NewLiveStreamInput) => Promise<void>;
  onUpdateLiveStreamStatus: (id: string, status: LiveStreamStatus) => Promise<void>;
  onDeleteLiveStream: (id: string) => Promise<void>;
  onSavePayoutSettings: (input: {
    momoProvider: string;
    momoNumber: string;
    accountName: string;
    bankName?: string;
    bankAccount?: string;
    instructions?: string;
  }) => Promise<void>;
  onSaveAnnouncementSettings: (input: {
    enabled: boolean;
    title: string;
    message: string;
    ctaLabel?: string;
    ctaHref?: string;
    tone: AnnouncementTone;
  }) => Promise<void>;
  onReviewPayment: (
    request: PaymentRequest,
    decision: 'approved' | 'rejected',
  ) => Promise<void>;
}

export function AdminDesk({
  dbFixtures,
  hasUnpublishedSlate,
  payoutSettings,
  announcementSettings,
  paymentRequests,
  paystackEnabled,
  liveStreams,
  supportTickets,
  onReplyTicket,
  onPublishSlate,
  onRefreshSlate,
  onAutoSettle,
  onCreateFixture,
  onSettleFixture,
  onCreateLiveStream,
  onUpdateLiveStreamStatus,
  onDeleteLiveStream,
  onSavePayoutSettings,
  onSaveAnnouncementSettings,
  onReviewPayment,
}: AdminDeskProps) {
  const [publishing, setPublishing] = useState(false);
  const [refreshingSlate, setRefreshingSlate] = useState(false);
  const [autoSettling, setAutoSettling] = useState(false);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [ticketDrafts, setTicketDrafts] = useState<Record<string, string>>({});
  const [replyingTicketId, setReplyingTicketId] = useState<string | null>(null);
  const [scoreInputs, setScoreInputs] = useState<Record<string, { home: string; away: string }>>({});
  const [adminMessage, setAdminMessage] = useState('');

  // Custom fixture form
  const [competition, setCompetition] = useState<Competition>('Premier League');
  const [matchday, setMatchday] = useState('1');
  const [homeTeam, setHomeTeam] = useState('');
  const [homeShort, setHomeShort] = useState('');
  const [awayTeam, setAwayTeam] = useState('');
  const [awayShort, setAwayShort] = useState('');
  const [stadium, setStadium] = useState('');
  const [kickoffAt, setKickoffAt] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T16:00`;
  });
  const [creating, setCreating] = useState(false);

  // Payout settings form
  const [momoProvider, setMomoProvider] = useState(payoutSettings?.momoProvider || 'MTN Mobile Money');
  const [momoNumber, setMomoNumber] = useState(payoutSettings?.momoNumber || '');
  const [accountName, setAccountName] = useState(payoutSettings?.accountName || '');
  const [bankName, setBankName] = useState(payoutSettings?.bankName || '');
  const [bankAccount, setBankAccount] = useState(payoutSettings?.bankAccount || '');
  const [instructions, setInstructions] = useState(payoutSettings?.instructions || '');
  const [savingPayout, setSavingPayout] = useState(false);

  // Live stream form
  const [streamTitle, setStreamTitle] = useState('');
  const [streamComp, setStreamComp] = useState('Live Football');
  const [streamHome, setStreamHome] = useState('');
  const [streamAway, setStreamAway] = useState('');
  const [streamUrl, setStreamUrl] = useState('');
  const [streamThumb, setStreamThumb] = useState('');
  const [streamStatus, setStreamStatus] = useState<LiveStreamStatus>('live');
  const [streamError, setStreamError] = useState('');
  const [savingStream, setSavingStream] = useState(false);
  const [busyStreamId, setBusyStreamId] = useState<string | null>(null);

  // Announcement banner form
  const [bannerEnabled, setBannerEnabled] = useState(Boolean(announcementSettings?.enabled));
  const [bannerTitle, setBannerTitle] = useState(announcementSettings?.title || '');
  const [bannerMessage, setBannerMessage] = useState(announcementSettings?.message || '');
  const [bannerCtaLabel, setBannerCtaLabel] = useState(announcementSettings?.ctaLabel || '');
  const [bannerCtaHref, setBannerCtaHref] = useState(announcementSettings?.ctaHref || '');
  const [bannerTone, setBannerTone] = useState<AnnouncementTone>(
    announcementSettings?.tone || 'emerald',
  );
  const [savingBanner, setSavingBanner] = useState(false);

  const previewStream = streamUrl.trim() ? parseStreamUrl(streamUrl) : null;

  useEffect(() => {
    if (!payoutSettings) return;
    setMomoProvider(payoutSettings.momoProvider || 'MTN Mobile Money');
    setMomoNumber(payoutSettings.momoNumber || '');
    setAccountName(payoutSettings.accountName || '');
    setBankName(payoutSettings.bankName || '');
    setBankAccount(payoutSettings.bankAccount || '');
    setInstructions(payoutSettings.instructions || '');
  }, [payoutSettings]);

  useEffect(() => {
    if (!announcementSettings) return;
    setBannerEnabled(Boolean(announcementSettings.enabled));
    setBannerTitle(announcementSettings.title || '');
    setBannerMessage(announcementSettings.message || '');
    setBannerCtaLabel(announcementSettings.ctaLabel || '');
    setBannerCtaHref(announcementSettings.ctaHref || '');
    setBannerTone(announcementSettings.tone || 'emerald');
  }, [announcementSettings]);

  const approvedRevenueGhs = paymentRequests
    .filter((r) => r.status === 'approved')
    .reduce((sum, r) => sum + r.amountGhs, 0);
  const pendingCount = paymentRequests.filter((r) => r.status === 'pending').length;

  const handlePublish = async () => {
    setPublishing(true);
    setAdminMessage('');
    try {
      await onPublishSlate();
      setAdminMessage('Upcoming fixtures with real dates published.');
    } finally {
      setPublishing(false);
    }
  };

  const handleRefreshSlate = async () => {
    setRefreshingSlate(true);
    setAdminMessage('');
    try {
      await onRefreshSlate();
      setAdminMessage('Fixture slate refreshed to the latest real upcoming matches.');
    } finally {
      setRefreshingSlate(false);
    }
  };

  const handleAutoSettle = async () => {
    setAutoSettling(true);
    setAdminMessage('');
    try {
      await onAutoSettle();
    } finally {
      setAutoSettling(false);
    }
  };

  const handleSettle = async (fixture: Fixture) => {
    const entry = scoreInputs[fixture.id] || {
      home: String(fixture.homeScore ?? 0),
      away: String(fixture.awayScore ?? 0),
    };
    setSettlingId(fixture.id);
    setAdminMessage('');
    try {
      await onSettleFixture(
        fixture.id,
        clampGoals(Number(entry.home)),
        clampGoals(Number(entry.away)),
      );
      setAdminMessage(`Settled ${fixture.homeTeam} vs ${fixture.awayTeam}.`);
    } finally {
      setSettlingId(null);
    }
  };

  const handleAddFixture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!homeTeam.trim() || !awayTeam.trim() || !stadium.trim()) return;
    setCreating(true);
    setAdminMessage('');
    try {
      const isoKickoff = kickoffAt.endsWith('Z') ? kickoffAt : `${kickoffAt}:00Z`;
      await onCreateFixture({
        competition,
        matchday: Number(matchday) || 18,
        homeTeam: homeTeam.trim(),
        homeShort: homeShort.trim() || homeTeam.trim().slice(0, 3).toUpperCase(),
        homeColor: '#0F172A',
        awayTeam: awayTeam.trim(),
        awayShort: awayShort.trim() || awayTeam.trim().slice(0, 3).toUpperCase(),
        awayColor: '#0F7A4A',
        stadium: stadium.trim(),
        kickoffAt: isoKickoff,
      });
      setHomeTeam('');
      setHomeShort('');
      setAwayTeam('');
      setAwayShort('');
      setStadium('');
      setAdminMessage('Custom fixture added.');
    } finally {
      setCreating(false);
    }
  };

  const handleSavePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPayout(true);
    setAdminMessage('');
    try {
      await onSavePayoutSettings({
        momoProvider,
        momoNumber,
        accountName,
        bankName,
        bankAccount,
        instructions,
      });
      setAdminMessage('Payout details saved for buyers.');
    } finally {
      setSavingPayout(false);
    }
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBanner(true);
    setAdminMessage('');
    try {
      await onSaveAnnouncementSettings({
        enabled: bannerEnabled,
        title: bannerTitle,
        message: bannerMessage,
        ctaLabel: bannerCtaLabel,
        ctaHref: bannerCtaHref,
        tone: bannerTone,
      });
      setAdminMessage(
        bannerEnabled
          ? 'Announcement banner updated and live for visitors.'
          : 'Announcement banner hidden.',
      );
    } finally {
      setSavingBanner(false);
    }
  };

  const handleReview = async (req: PaymentRequest, decision: 'approved' | 'rejected') => {
    setReviewingId(req.id);
    setAdminMessage('');
    try {
      await onReviewPayment(req, decision);
      setAdminMessage(
        decision === 'approved'
          ? `Approved ${req.ownerName} for ${req.tier.toUpperCase()} (GHS ${req.amountGhs}).`
          : `Rejected payment reference ${req.reference}.`,
      );
    } finally {
      setReviewingId(null);
    }
  };

  const handleAddStream = async (e: React.FormEvent) => {
    e.preventDefault();
    setStreamError('');
    setAdminMessage('');
    const parsed = parseStreamUrl(streamUrl);
    if (parsed.kind === 'invalid') {
      setStreamError(parsed.error || 'Enter a valid https:// stream URL.');
      return;
    }
    if (streamThumb.trim() && !streamThumb.trim().startsWith('https://')) {
      setStreamError('Thumbnail URL must start with https://');
      return;
    }
    setSavingStream(true);
    try {
      await onCreateLiveStream({
        title: streamTitle.trim(),
        competition: streamComp.trim() || 'Live Football',
        homeTeam: streamHome.trim() || undefined,
        awayTeam: streamAway.trim() || undefined,
        streamUrl: streamUrl.trim(),
        thumbnailUrl: streamThumb.trim() || undefined,
        status: streamStatus,
      });
      setStreamTitle('');
      setStreamHome('');
      setStreamAway('');
      setStreamUrl('');
      setStreamThumb('');
      setStreamStatus('live');
      setAdminMessage('Live stream published to Watch & Videos.');
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : 'Could not publish stream.');
    } finally {
      setSavingStream(false);
    }
  };

  const handleStreamStatus = async (id: string, status: LiveStreamStatus) => {
    setBusyStreamId(id);
    try {
      await onUpdateLiveStreamStatus(id, status);
    } finally {
      setBusyStreamId(null);
    }
  };

  const handleStreamDelete = async (id: string) => {
    setBusyStreamId(id);
    try {
      await onDeleteLiveStream(id);
    } finally {
      setBusyStreamId(null);
    }
  };

  return (
    <section id="admin" className="scroll-mt-20 py-16 border-t border-slate-200 dark:border-slate-800 space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Admin Desk &amp; Payouts
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Configure your Mobile Money / bank payout details, approve incoming GHS plan payments, and manage fixtures.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {dbFixtures.some((f) => f.status !== 'finished') && (
            <button
              type="button"
              onClick={() => void handleAutoSettle()}
              disabled={autoSettling}
              className="px-4 py-2.5 min-h-[40px] text-xs font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {autoSettling ? 'Checking Results...' : 'Auto-Settle Finished'}
            </button>
          )}
          {dbFixtures.length > 0 && (
            <button
              type="button"
              onClick={() => void handleRefreshSlate()}
              disabled={refreshingSlate}
              className="px-4 py-2.5 min-h-[40px] text-xs font-semibold text-[#0F7A4A] dark:text-emerald-400 bg-[#ECFDF5] dark:bg-emerald-950/60 border border-[#0F7A4A]/25 dark:border-emerald-700/50 rounded-md hover:bg-[#D1FAE5] dark:hover:bg-emerald-900/60 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {refreshingSlate ? 'Refreshing...' : 'Refresh Slate Dates'}
            </button>
          )}
          {hasUnpublishedSlate && (
            <button
              type="button"
              onClick={handlePublish}
              disabled={publishing}
              className="px-4 py-2.5 min-h-[40px] text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {publishing ? 'Publishing...' : 'Publish Upcoming Fixtures'}
            </button>
          )}
        </div>
      </div>

      {adminMessage && (
        <div className="px-4 py-3 bg-[#ECFDF5] dark:bg-emerald-950/60 border border-[#0F7A4A]/20 dark:border-emerald-700/50 text-sm text-[#0F7A4A] dark:text-emerald-300 font-medium rounded-md">
          {adminMessage}
        </div>
      )}

      {/* Revenue & Payment Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-8 items-start">
        <div className="space-y-6">
          {/* Quick totals */}
          <div className="grid grid-cols-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Approved Revenue</p>
              <p className="mt-1 font-[family-name:var(--font-display)] text-3xl font-bold text-[#0F7A4A] dark:text-emerald-400 tabular-nums">
                GHS {approvedRevenueGhs.toLocaleString('en-US')}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Pending Reviews</p>
              <p className="mt-1 font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {pendingCount}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Paystack Checkout</p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {paystackEnabled ? 'Connected' : 'Manual MoMo'}
              </p>
            </div>
          </div>

          {/* Payment approval queue */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Payment Approvals ({paymentRequests.length})
              </h3>
            </div>
            {paymentRequests.length === 0 ? (
              <p className="px-5 py-10 text-sm text-slate-600 dark:text-slate-400 text-center">
                No payment submissions yet. When buyers submit VIP, VVIP, or VVVIP transfers they appear here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {paymentRequests.map((req) => (
                  <div
                    key={req.id}
                    className="px-5 py-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {req.ownerName} · {req.tier.toUpperCase()} (GHS {req.amountGhs})
                      </p>
                      <p className="text-xs font-[family-name:var(--font-mono)] text-slate-500 dark:text-slate-400 tabular-nums">
                        Ref: {req.reference}
                        {req.senderPhone ? ` · ${req.senderPhone}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {req.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleReview(req, 'approved')}
                            disabled={reviewingId === req.id}
                            className="px-3.5 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-60 cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReview(req, 'rejected')}
                            disabled={reviewingId === req.id}
                            className="px-3.5 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <span
                          className={`text-xs font-semibold ${
                            req.status === 'approved' ? 'text-[#0F7A4A] dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {req.status === 'approved' ? 'Approved' : 'Rejected'}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Payout details form */}
        <form
          onSubmit={handleSavePayout}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3.5"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Payout Details</h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Shown to buyers choosing direct Mobile Money or bank transfer so payments go directly to your account.
          </p>
          <div>
            <label htmlFor="payout-provider" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
              Mobile Money Network
            </label>
            <input
              id="payout-provider"
              type="text"
              required
              maxLength={40}
              value={momoProvider}
              onChange={(e) => setMomoProvider(e.target.value)}
              placeholder="e.g. MTN Mobile Money"
              className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="payout-number" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
              MoMo Number
            </label>
            <input
              id="payout-number"
              type="text"
              required
              maxLength={24}
              value={momoNumber}
              onChange={(e) => setMomoNumber(e.target.value)}
              placeholder="e.g. 024 XXX XXXX"
              className="w-full px-3 py-2 min-h-[38px] text-sm font-[family-name:var(--font-mono)] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="payout-name" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
              Account Name
            </label>
            <input
              id="payout-name"
              type="text"
              required
              maxLength={60}
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="Recipient name"
              className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              maxLength={60}
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Bank (optional)"
              className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
            <input
              type="text"
              maxLength={40}
              value={bankAccount}
              onChange={(e) => setBankAccount(e.target.value)}
              placeholder="Account #"
              className="px-3 py-2 min-h-[38px] text-sm font-[family-name:var(--font-mono)] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
          </div>
          <input
            type="text"
            maxLength={240}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Short note (e.g. Use your name as reference)"
            className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
          />
          <button
            type="submit"
            disabled={savingPayout}
            className="w-full py-2.5 min-h-[40px] text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-md hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
          >
            {savingPayout ? 'Saving...' : 'Save Payout Details'}
          </button>
        </form>
      </div>

      {/* Fixtures Management */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-8 items-start">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Published Fixtures ({dbFixtures.length})
            </h3>
          </div>
          {dbFixtures.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-600 dark:text-slate-400">
              No fixtures published yet. Click Publish Upcoming Fixtures to open predictions.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {dbFixtures.map((fix) => {
                const input = scoreInputs[fix.id] || {
                  home: String(fix.homeScore ?? 0),
                  away: String(fix.awayScore ?? 0),
                };
                return (
                  <div
                    key={fix.id}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate flex items-center gap-2">
                        <ClubShield
                          name={fix.homeTeam}
                          short={fix.homeShort}
                          color={fix.homeColor}
                          size="xs"
                        />
                        <span>{fix.homeTeam}</span>
                        <span className="text-slate-400 font-normal text-xs">vs</span>
                        <ClubShield
                          name={fix.awayTeam}
                          short={fix.awayShort}
                          color={fix.awayColor}
                          size="xs"
                        />
                        <span>{fix.awayTeam}</span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {fix.competition} · {formatKickoff(fix.kickoffAt)} ·{' '}
                        <span className={fix.status === 'finished' ? 'text-[#0F7A4A] dark:text-emerald-400 font-medium' : ''}>
                          {fix.status === 'finished' ? 'Finished' : 'Scheduled'}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={20}
                        aria-label={`${fix.homeTeam} final score`}
                        value={input.home}
                        onChange={(e) =>
                          setScoreInputs((prev) => ({
                            ...prev,
                            [fix.id]: { ...input, home: e.target.value },
                          }))
                        }
                        className="w-12 px-2 py-1.5 min-h-[36px] text-center font-[family-name:var(--font-mono)] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md tabular-nums"
                      />
                      <span className="text-slate-400">–</span>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        aria-label={`${fix.awayTeam} final score`}
                        value={input.away}
                        onChange={(e) =>
                          setScoreInputs((prev) => ({
                            ...prev,
                            [fix.id]: { ...input, away: e.target.value },
                          }))
                        }
                        className="w-12 px-2 py-1.5 min-h-[36px] text-center font-[family-name:var(--font-mono)] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSettle(fix)}
                        disabled={settlingId === fix.id}
                        className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-md hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {settlingId === fix.id
                          ? 'Settling...'
                          : fix.status === 'finished'
                            ? 'Update'
                            : 'Settle Match'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <form
          onSubmit={handleAddFixture}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3.5"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Add Fixture</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="admin-comp" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Competition
              </label>
              <select
                id="admin-comp"
                value={competition}
                onChange={(e) => setCompetition(e.target.value as Competition)}
                className="w-full px-2.5 py-2 min-h-[38px] text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {COMPETITIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="admin-md" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Matchday
              </label>
              <input
                id="admin-md"
                type="number"
                min={1}
                max={38}
                value={matchday}
                onChange={(e) => setMatchday(e.target.value)}
                className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-[1fr_80px] gap-2.5">
            <input
              type="text"
              placeholder="Home team"
              required
              maxLength={40}
              value={homeTeam}
              onChange={(e) => setHomeTeam(e.target.value)}
              className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
            <input
              type="text"
              placeholder="Code"
              maxLength={4}
              value={homeShort}
              onChange={(e) => setHomeShort(e.target.value.toUpperCase())}
              className="px-2.5 py-2 min-h-[38px] text-sm font-[family-name:var(--font-mono)] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md uppercase"
            />
          </div>

          <div className="grid grid-cols-[1fr_80px] gap-2.5">
            <input
              type="text"
              placeholder="Away team"
              required
              maxLength={40}
              value={awayTeam}
              onChange={(e) => setAwayTeam(e.target.value)}
              className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
            <input
              type="text"
              placeholder="Code"
              maxLength={4}
              value={awayShort}
              onChange={(e) => setAwayShort(e.target.value.toUpperCase())}
              className="px-2.5 py-2 min-h-[38px] text-sm font-[family-name:var(--font-mono)] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md uppercase"
            />
          </div>

          <input
            type="text"
            placeholder="Stadium"
            required
            maxLength={60}
            value={stadium}
            onChange={(e) => setStadium(e.target.value)}
            className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
          />

          <input
            type="datetime-local"
            required
            value={kickoffAt}
            onChange={(e) => setKickoffAt(e.target.value)}
            className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
          />

          <button
            type="submit"
            disabled={creating}
            className="w-full py-2.5 min-h-[40px] text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {creating ? 'Adding...' : 'Add Fixture'}
          </button>
        </form>
      </div>

      {/* Live Match Streams Management */}
      <div id="admin-streams" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-8 items-start">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Live &amp; Upcoming Streams ({liveStreams.length})
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Updates instantly for all viewers
            </span>
          </div>
          {liveStreams.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-600 dark:text-slate-400">
              No streams published yet. Paste an authorized YouTube Live, Twitch, Vimeo, HLS (.m3u8), MP4, or official HTTPS embed URL on the right.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {liveStreams.map((stream) => (
                <div
                  key={stream.id}
                  className="px-5 py-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      {stream.status === 'live' && (
                        <span className="w-2 h-2 rounded-full bg-[#0F7A4A] dark:bg-emerald-400 animate-pulse shrink-0" />
                      )}
                      <span className="truncate">{stream.title}</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {stream.competition} · {getProviderLabel(stream.provider)} ·{' '}
                      <span
                        className={
                          stream.status === 'live'
                            ? 'text-[#0F7A4A] dark:text-emerald-400 font-semibold'
                            : ''
                        }
                      >
                        {stream.status === 'live'
                          ? 'Live Now'
                          : stream.status === 'upcoming'
                            ? 'Upcoming'
                            : 'Ended'}
                      </span>
                      {stream.homeTeam && stream.awayTeam
                        ? ` · ${stream.homeTeam} vs ${stream.awayTeam}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {stream.status !== 'live' && (
                      <button
                        type="button"
                        disabled={busyStreamId === stream.id}
                        onClick={() => void handleStreamStatus(stream.id, 'live')}
                        className="px-3 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-60 cursor-pointer"
                      >
                        Go Live
                      </button>
                    )}
                    {stream.status !== 'ended' && (
                      <button
                        type="button"
                        disabled={busyStreamId === stream.id}
                        onClick={() => void handleStreamStatus(stream.id, 'ended')}
                        className="px-3 py-1.5 min-h-[34px] text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 cursor-pointer"
                      >
                        End
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyStreamId === stream.id}
                      onClick={() => void handleStreamDelete(stream.id)}
                      className="px-3 py-1.5 min-h-[34px] text-xs font-medium text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 rounded-md hover:bg-red-100 dark:hover:bg-red-950 disabled:opacity-60 cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <form
          onSubmit={handleAddStream}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3.5"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Publish Live Stream
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              Only paste authorized streams you have rights to embed (YouTube Live, Twitch, Vimeo, HLS .m3u8, MP4, or official HTTPS embeds).
            </p>
          </div>

          <input
            type="text"
            placeholder="Stream title (e.g. Arsenal vs Chelsea — Live)"
            required
            minLength={2}
            maxLength={100}
            value={streamTitle}
            onChange={(e) => setStreamTitle(e.target.value)}
            className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
          />

          <div className="grid grid-cols-[1fr_115px] gap-2.5">
            <input
              type="text"
              placeholder="Competition"
              required
              maxLength={48}
              value={streamComp}
              onChange={(e) => setStreamComp(e.target.value)}
              className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
            <select
              aria-label="Stream status"
              value={streamStatus}
              onChange={(e) => setStreamStatus(e.target.value as LiveStreamStatus)}
              className="px-2.5 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="live">Live Now</option>
              <option value="upcoming">Upcoming</option>
            </select>
          </div>

          <div>
            <input
              type="url"
              placeholder="https://youtube.com/live/... or .m3u8"
              required
              maxLength={500}
              value={streamUrl}
              onChange={(e) => {
                setStreamUrl(e.target.value);
                setStreamError('');
              }}
              className="w-full px-3 py-2 min-h-[38px] text-sm font-[family-name:var(--font-mono)] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
            {previewStream && previewStream.kind !== 'invalid' && (
              <p className="mt-1 text-xs text-[#0F7A4A] dark:text-emerald-400 font-medium">
                Detected player: {getProviderLabel(previewStream.provider)}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              placeholder="Home team (optional)"
              maxLength={48}
              value={streamHome}
              onChange={(e) => setStreamHome(e.target.value)}
              className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
            <input
              type="text"
              placeholder="Away team (optional)"
              maxLength={48}
              value={streamAway}
              onChange={(e) => setStreamAway(e.target.value)}
              className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
            />
          </div>

          <input
            type="url"
            placeholder="Thumbnail https://... (optional)"
            maxLength={500}
            value={streamThumb}
            onChange={(e) => setStreamThumb(e.target.value)}
            className="w-full px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
          />

          {streamError && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400 font-medium">
              {streamError}
            </p>
          )}

          <button
            type="submit"
            disabled={savingStream}
            className="w-full py-2.5 min-h-[40px] text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {savingStream ? 'Publishing...' : 'Publish Stream'}
          </button>
        </form>
      </div>

      {/* Site-wide Announcement Banner Editor */}
      <form
        onSubmit={handleSaveBanner}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Announcement Banner
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Display a live promo, matchday notice, or maintenance update directly below the header for all visitors.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={bannerEnabled}
              onChange={(e) => setBannerEnabled(e.target.checked)}
              className="w-4 h-4 accent-[#0F7A4A] rounded cursor-pointer"
            />
            {bannerEnabled ? 'Visible to visitors' : 'Hidden'}
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-3">
          <input
            type="text"
            placeholder="Headline (e.g. Weekend Promo)"
            maxLength={60}
            value={bannerTitle}
            onChange={(e) => setBannerTitle(e.target.value)}
            className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
          />
          <input
            type="text"
            placeholder="Short message shown across the banner..."
            maxLength={200}
            value={bannerMessage}
            onChange={(e) => setBannerMessage(e.target.value)}
            className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[180px_1fr_180px] gap-3">
          <input
            type="text"
            placeholder="Link label (optional)"
            maxLength={32}
            value={bannerCtaLabel}
            onChange={(e) => setBannerCtaLabel(e.target.value)}
            className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
          />
          <input
            type="text"
            placeholder="#plans or https://... (optional)"
            maxLength={240}
            value={bannerCtaHref}
            onChange={(e) => setBannerCtaHref(e.target.value)}
            className="px-3 py-2 min-h-[38px] text-sm font-[family-name:var(--font-mono)] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
          />
          <select
            aria-label="Banner color tone"
            value={bannerTone}
            onChange={(e) => setBannerTone(e.target.value as AnnouncementTone)}
            className="px-3 py-2 min-h-[38px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="emerald">Emerald (Promo)</option>
            <option value="amber">Amber (Alert)</option>
            <option value="slate">Slate (Notice)</option>
          </select>
        </div>

        {bannerMessage.trim() && (
          <div
            className={`px-4 py-2.5 rounded-md text-xs flex items-center gap-2 ${
              bannerTone === 'amber'
                ? 'bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                : bannerTone === 'slate'
                  ? 'bg-slate-900 dark:bg-slate-800 text-white'
                  : 'bg-[#0B5E3A] dark:bg-emerald-950 text-white'
            }`}
          >
            <span className="font-semibold opacity-75 shrink-0">Preview:</span>
            <span className="truncate">
              {bannerTitle.trim() && <strong className="mr-1.5">{bannerTitle.trim()}</strong>}
              {bannerMessage.trim()}
              {bannerCtaLabel.trim() && (
                <span className="ml-2 underline font-semibold">{bannerCtaLabel.trim()} →</span>
              )}
            </span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingBanner}
            className="px-5 py-2.5 min-h-[40px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
          >
            {savingBanner ? 'Saving Banner...' : 'Save Announcement Banner'}
          </button>
        </div>
      </form>

      {/* Support Tickets Queue */}
      <div id="admin-support" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Support Tickets ({supportTickets.filter((t) => t.status === 'open').length} open · {supportTickets.length} total)
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Replies send a live bell notification to the user
          </span>
        </div>
        {supportTickets.length === 0 ? (
          <p className="px-5 py-10 text-sm text-slate-500 dark:text-slate-400 text-center">
            No escalated support chats yet. When users tap “Send to Admin” inside the Support chat, tickets appear here.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {supportTickets.map((ticket) => {
              const draft = ticketDrafts[ticket.id] ?? ticket.adminReply ?? '';
              return (
                <div key={ticket.id} className="px-5 py-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {ticket.subject}{' '}
                      <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                        · {ticket.ownerName}
                      </span>
                    </p>
                    <span
                      className={`text-[11px] font-bold uppercase tracking-wide ${
                        ticket.status === 'open'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-[#0F7A4A] dark:text-emerald-400'
                      }`}
                    >
                      {ticket.status}
                    </span>
                  </div>
                  <pre className="p-3 text-xs font-sans whitespace-pre-wrap leading-relaxed bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-sm text-slate-700 dark:text-slate-300 max-h-40 overflow-y-auto">
                    {ticket.transcript}
                  </pre>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={1000}
                      value={draft}
                      onChange={(e) =>
                        setTicketDrafts((prev) => ({ ...prev, [ticket.id]: e.target.value }))
                      }
                      placeholder="Write a clear reply to notify this user..."
                      className="flex-1 px-3 py-2 min-h-[38px] text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-sm"
                    />
                    <button
                      type="button"
                      disabled={replyingTicketId === ticket.id || !draft.trim()}
                      onClick={() => {
                        setReplyingTicketId(ticket.id);
                        void onReplyTicket(ticket, draft.trim())
                          .then(() => {
                            setAdminMessage(`Replied to ${ticket.ownerName}.`);
                          })
                          .finally(() => setReplyingTicketId(null));
                      }}
                      className="px-4 py-2 min-h-[38px] text-xs font-bold text-white bg-[#0F7A4A] hover:bg-[#0B613A] disabled:opacity-55 rounded-sm transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {replyingTicketId === ticket.id
                        ? 'Sending...'
                        : ticket.status === 'answered'
                          ? 'Update Reply'
                          : 'Send Reply'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
