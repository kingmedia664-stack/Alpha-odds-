import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  Check,
  Copy,
  Gift,
  Loader2,
  MessageCircle,
  RefreshCw,
  Share2,
  Users,
} from 'lucide-react';
import { fetchMyReferralClaims, getOrCreateReferralCode } from '../lib/firestoreApi';
import type { ReferralClaim, ReferralCode } from '../types';

interface ReferralRewardsCardProps {
  user: User | null;
  displayName: string;
  referralCreditsEarned?: number;
  referralCreditsRemaining?: number;
  onSignIn: () => void;
  onNotify?: (text: string, tone?: 'ok' | 'err') => void;
  onClaimsLoaded?: () => void;
}

export function ReferralRewardsCard({
  user,
  displayName,
  referralCreditsEarned = 0,
  referralCreditsRemaining = 0,
  onSignIn,
  onNotify,
  onClaimsLoaded,
}: ReferralRewardsCardProps) {
  const [referral, setReferral] = useState<ReferralCode | null>(null);
  const [claims, setClaims] = useState<ReferralClaim[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const onNotifyRef = useRef(onNotify);
  const onClaimsLoadedRef = useRef(onClaimsLoaded);
  useEffect(() => {
    onNotifyRef.current = onNotify;
    onClaimsLoadedRef.current = onClaimsLoaded;
  }, [onNotify, onClaimsLoaded]);

  const loadReferralData = useCallback(
    async (notifyRefresh = false) => {
      if (!user) {
        setReferral(null);
        setClaims([]);
        setError('');
        return;
      }
      setLoading(true);
      setError('');
      try {
        const [refCode, refClaims] = await Promise.all([
          getOrCreateReferralCode(user, displayName),
          fetchMyReferralClaims(user.uid),
        ]);
        setReferral(refCode);
        setClaims(refClaims);
        onClaimsLoadedRef.current?.();
        if (notifyRefresh) {
          onNotifyRef.current?.(
            refClaims.length === 1
              ? '1 friend has joined with your VIP invite link.'
              : `${refClaims.length} friends have joined with your VIP invite link.`,
          );
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not load your referral link right now.',
        );
      } finally {
        setLoading(false);
      }
    },
    [user, displayName],
  );

  useEffect(() => {
    void loadReferralData(false);
  }, [loadReferralData]);

  const inviteUrl = referral
    ? `${window.location.origin}/?ref=${encodeURIComponent(referral.code)}#plans`
    : '';
  const whatsappUrl = inviteUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `Join me on Alpha Odds for live scores, mini-leagues, and AI match predictions using my VIP invite link: ${inviteUrl}`,
      )}`
    : '';

  const friendsJoined = Math.max(claims.length, referralCreditsEarned);
  const creditsEarned = Math.max(referralCreditsEarned, claims.length);
  const creditsReady = Math.max(0, referralCreditsRemaining);

  const handleCopyLink = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      onNotify?.('VIP invite link copied to clipboard.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('Could not copy automatically. Select the link to copy.', 'err');
    }
  };

  const handleShareLink = async () => {
    if (!inviteUrl || !referral) return;
    const shareText = `Join me on Alpha Odds for live scores, mini-leagues, and AI match predictions using my VIP invite link:`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Alpha Odds VIP Invite',
          text: shareText,
          url: inviteUrl,
        });
        return;
      } catch {
        // User cancelled or Web Share blocked; fall through to clipboard
      }
    }
    await handleCopyLink();
  };

  return (
    <div
      id="referrals"
      className="mt-8 bg-white dark:bg-slate-900 border border-[#0F7A4A]/30 dark:border-emerald-500/35 rounded-lg overflow-hidden scroll-mt-24"
    >
      <div className="p-5 sm:p-6 bg-emerald-50/60 dark:bg-emerald-950/25 border-b border-[#0F7A4A]/15 dark:border-emerald-500/20 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#0F7A4A] dark:text-emerald-400">
            <Gift className="w-4 h-4 shrink-0" />
            <span>Referral Rewards Program</span>
          </div>
          <h3 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Earn 1 Free AI Prediction Credit Per Friend
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Share your personal VIP invite link. Every unique friend who signs in through your link unlocks 1 free AI match prediction credit you can use in the Performance Predictor or Odds Screenshot Analyzer.
          </p>
        </div>

        {user && creditsReady > 0 && (
          <a
            href="#ai-lab"
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Use Free Credit ({creditsReady})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      <div className="p-5 sm:p-6">
        {!user ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-600 dark:text-slate-400">
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">1. Get Your Link</p>
                <p className="mt-0.5">Sign in once to claim your permanent VIP referral code.</p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">2. Invite Friends</p>
                <p className="mt-0.5">Send your link via WhatsApp, group chat, or social media.</p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">3. Predict Free</p>
                <p className="mt-0.5">Receive +1 free AI credit for each unique friend who joins.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSignIn}
              className="px-5 py-2.5 min-h-[42px] text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in for VIP Invite Link
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-6 items-start">
              {/* Personal Invite Link Box */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="vip-referral-link-input"
                    className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                  >
                    Your VIP Invite Link
                  </label>
                  <button
                    type="button"
                    onClick={() => void loadReferralData(true)}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {loading && !referral ? (
                  <div className="flex items-center gap-2 py-3 text-sm text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating your personal invite link...</span>
                  </div>
                ) : error && !referral ? (
                  <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
                    {error}
                  </p>
                ) : (
                  <>
                    <div className="flex flex-col gap-2.5">
                      <input
                        id="vip-referral-link-input"
                        type="text"
                        readOnly
                        value={inviteUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full px-3 py-2.5 min-h-[42px] text-xs font-[family-name:var(--font-mono)] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyLink()}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-md hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {copied ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>
                        <a
                          href={whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-[#178742] hover:bg-[#126D35] rounded-md transition-colors whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Share via WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleShareLink()}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Share</span>
                        </button>
                      </div>
                    </div>
                    {referral && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Invite code:{' '}
                        <span className="font-[family-name:var(--font-mono)] font-semibold text-slate-800 dark:text-slate-200">
                          {referral.code}
                        </span>{' '}
                        · Works even without an active paid plan.
                      </p>
                    )}
                  </>
                )}
              </div>

              {/* Reward Totals */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-md p-3">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Friends Joined
                  </p>
                  <p className="mt-1 font-[family-name:var(--font-mono)] text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {friendsJoined}
                  </p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-md p-3">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Credits Earned
                  </p>
                  <p className="mt-1 font-[family-name:var(--font-mono)] text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {creditsEarned}
                  </p>
                </div>
                <div className="bg-emerald-50/70 dark:bg-emerald-950/35 border border-[#0F7A4A]/25 dark:border-emerald-500/35 rounded-md p-3">
                  <p className="text-[11px] font-medium text-[#0F7A4A] dark:text-emerald-400">
                    Credits Ready
                  </p>
                  <p className="mt-1 font-[family-name:var(--font-mono)] text-2xl font-bold text-[#0F7A4A] dark:text-emerald-400 tabular-nums">
                    {creditsReady}
                  </p>
                </div>
              </div>
            </div>

            {/* Friends Who Joined */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
                <Users className="w-3.5 h-3.5 text-[#0F7A4A] dark:text-emerald-400" />
                <span>Recent Referrals</span>
              </div>
              {claims.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No friends have signed up with your link yet. Share it above to unlock your first free AI prediction credit.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {claims.slice(0, 6).map((claim) => (
                    <div
                      key={claim.refereeUid}
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-md text-xs"
                    >
                      <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {claim.refereeName || 'New Player'}
                      </span>
                      <span className="font-[family-name:var(--font-mono)] font-semibold text-[#0F7A4A] dark:text-emerald-400 whitespace-nowrap shrink-0">
                        +1 credit
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
