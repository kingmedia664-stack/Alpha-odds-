import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, ChevronDown, ExternalLink, Loader2, X } from 'lucide-react';
import { ReferralRewardsCard } from './ReferralRewardsCard';
import { PLANS } from '../config/plans';
import {
  PLAN_TIERS,
  type Entitlement,
  type PaymentRequest,
  type PayoutSettings,
  type PlanDefinition,
  type PlanTier,
} from '../types';

interface PlansSectionProps {
  user: User | null;
  isAdmin: boolean;
  displayName: string;
  paystackEnabled: boolean;
  payoutSettings: PayoutSettings | null;
  entitlement: Entitlement | null;
  myRequests: PaymentRequest[];
  passActiveTier: PlanTier | null;
  referralCreditsEarned?: number;
  referralCreditsRemaining?: number;
  isReferralOnly?: boolean;
  onSignIn: () => void;
  onNotify?: (text: string, tone?: 'ok' | 'err') => void;
  onRefreshPaymentStatus?: () => void;
  onSubmitManualPayment: (
    tier: PlanTier,
    method: 'momo' | 'bank',
    senderPhone: string,
    reference: string,
  ) => Promise<void>;
  onStartPaystack: (tier: PlanTier) => Promise<{ authorizationUrl: string; reference: string } | null>;
  onVerifyPaystack: (reference: string) => Promise<boolean>;
}

export function PlansSection({
  user,
  isAdmin,
  displayName,
  paystackEnabled,
  payoutSettings,
  entitlement,
  myRequests,
  passActiveTier,
  referralCreditsEarned = 0,
  referralCreditsRemaining = 0,
  isReferralOnly = false,
  onSignIn,
  onNotify,
  onRefreshPaymentStatus,
  onSubmitManualPayment,
  onStartPaystack,
  onVerifyPaystack,
}: PlansSectionProps) {
  const [selectedPlan, setSelectedPlan] = useState<PlanDefinition | null>(null);
  const [method, setMethod] = useState<'momo' | 'bank'>('momo');
  const [senderPhone, setSenderPhone] = useState('');
  const [reference, setReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [paystackUrl, setPaystackUrl] = useState<string | null>(null);
  const [paystackRef, setPaystackRef] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState('');
  const [checkoutSuccess, setCheckoutSuccess] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const activeTier =
    (!isReferralOnly ? passActiveTier : null) ||
    (entitlement?.status === 'active' && Date.parse(entitlement.expiresAt) > Date.now()
      ? entitlement.tier
      : null);

  const openCheckout = (plan: PlanDefinition) => {
    if (!user) {
      onSignIn();
      return;
    }
    setSelectedPlan(plan);
    setPaystackUrl(null);
    setPaystackRef(null);
    setCheckoutError('');
    setCheckoutSuccess('');
    setReference('');
  };

  const handlePaystackClick = async () => {
    if (!selectedPlan) return;
    setSubmitting(true);
    setCheckoutError('');
    try {
      const result = await onStartPaystack(selectedPlan.id);
      if (result) {
        setPaystackUrl(result.authorizationUrl);
        setPaystackRef(result.reference);
      }
    } catch (error) {
      setCheckoutError(
        error instanceof Error ? error.message : 'Unable to start Paystack checkout.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyClick = async () => {
    if (!paystackRef) return;
    setVerifying(true);
    setCheckoutError('');
    try {
      const ok = await onVerifyPaystack(paystackRef);
      if (ok) {
        setSelectedPlan(null);
        setPaystackUrl(null);
        setPaystackRef(null);
      } else {
        setCheckoutError('Payment not confirmed yet. Complete checkout in Paystack and try again.');
      }
    } catch (error) {
      setCheckoutError(
        error instanceof Error ? error.message : 'Could not verify payment right now.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    if (reference.trim().length < 3) {
      setCheckoutError('Enter your Mobile Money or bank transaction reference.');
      return;
    }
    setSubmitting(true);
    setCheckoutError('');
    setCheckoutSuccess('');
    try {
      await onSubmitManualPayment(
        selectedPlan.id,
        method,
        senderPhone.trim(),
        reference.trim(),
      );
      setCheckoutSuccess(
        `Submitted GHS ${selectedPlan.priceGhs} ${selectedPlan.name} payment reference. Access unlocks once confirmed.`,
      );
      setReference('');
      setSenderPhone('');
    } catch (error) {
      setCheckoutError(
        error instanceof Error ? error.message : 'Could not submit payment reference.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const hasPayoutDetails = Boolean(
    payoutSettings && (payoutSettings.momoNumber || payoutSettings.bankAccount),
  );

  return (
    <section id="plans" className="scroll-mt-20 py-16 border-t border-slate-200 dark:border-slate-800">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            AI Prediction Plans
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-xl">
            Activate a paid plan in Ghana Cedis to unlock AI odds screenshot and team performance score predictions. Team match history stays free for every visitor.
          </p>
        </div>

        {(activeTier || isAdmin || (isReferralOnly && referralCreditsRemaining > 0)) && (
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <div className="text-right">
              <p className="font-semibold text-[#0F7A4A] dark:text-emerald-400">
                {isAdmin
                  ? 'Admin access active'
                  : activeTier
                    ? `${activeTier.toUpperCase()} plan active`
                    : `${referralCreditsRemaining} free referral ${referralCreditsRemaining === 1 ? 'credit' : 'credits'} ready`}
              </p>
              {entitlement?.expiresAt && !isAdmin && activeTier && (
                <p className="text-xs text-slate-500 dark:text-slate-400 font-[family-name:var(--font-mono)] tabular-nums">
                  Valid until {new Date(entitlement.expiresAt).toLocaleDateString('en-GB')}
                </p>
              )}
            </div>
            <a
              href="#ai-lab"
              className="px-4 py-2 min-h-[38px] inline-flex items-center justify-center text-xs font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors whitespace-nowrap"
            >
              Open AI Predictor
            </a>
          </div>
        )}
      </div>

      {/* 4-tier pricing grid including Weekly Starter Pass */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
        {PLAN_TIERS.map((plan) => {
          const isCurrent = activeTier === plan.id;
          const isMiddle = plan.id === 'vvip';
          const isStarter = plan.id === 'starter';
          return (
            <article
              key={plan.id}
              className={`bg-white dark:bg-slate-900 rounded-lg p-5 flex flex-col justify-between border ${
                isMiddle
                  ? 'border-slate-900 dark:border-emerald-500 ring-1 ring-slate-900/10 dark:ring-emerald-500/30'
                  : isStarter
                    ? 'border-[#0A7B48]/45 dark:border-emerald-600/60'
                    : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                    {plan.name}
                  </h3>
                  <span
                    className={`text-xs font-semibold whitespace-nowrap ${
                      isStarter
                        ? 'text-[#0A7B48] dark:text-emerald-400'
                        : isMiddle
                          ? 'text-slate-900 dark:text-emerald-300'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {plan.badge || (isMiddle ? 'Most popular' : plan.creditsLabel)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {plan.creditsLabel}
                </p>

                <div className="mt-4 flex items-baseline gap-1.5">
                  <span className="font-[family-name:var(--font-mono)] text-xs font-medium text-slate-500 dark:text-slate-400">
                    GHS
                  </span>
                  <span className="font-[family-name:var(--font-display)] text-4xl xl:text-5xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                    {plan.priceGhs.toLocaleString('en-US')}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    / {plan.durationDays} days
                  </span>
                </div>

                <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {plan.summary}
                </p>

                <ul className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-[#0F7A4A] dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => openCheckout(plan)}
                className={`mt-6 w-full py-2.5 min-h-[42px] text-sm font-semibold rounded-md transition-colors cursor-pointer ${
                  isMiddle || isStarter
                    ? 'bg-[#0F7A4A] text-white hover:bg-[#0B613A]'
                    : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white'
                }`}
              >
                {isCurrent
                  ? `Renew ${plan.name}`
                  : isStarter
                    ? `Try Weekly — GHS ${plan.priceGhs}`
                    : `Buy ${plan.name} — GHS ${plan.priceGhs.toLocaleString('en-US')}`}
              </button>
            </article>
          );
        })}
      </div>

      {/* Referral Rewards Program */}
      <ReferralRewardsCard
        user={user}
        displayName={displayName}
        referralCreditsEarned={referralCreditsEarned}
        referralCreditsRemaining={referralCreditsRemaining}
        onSignIn={onSignIn}
        onNotify={onNotify}
        onClaimsLoaded={onRefreshPaymentStatus}
      />

      {/* Concrete Side-by-Side Comparison Matrix */}
      <div className="mt-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Compare Plans at a Glance
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-5 pr-3 text-left">Feature</th>
                <th className="py-3 px-3 text-center">Free</th>
                <th className="py-3 px-3 text-center text-[#0A7B48] dark:text-emerald-400 font-semibold">
                  {PLANS.starter.name} (GH₵{PLANS.starter.priceGHS})
                </th>
                <th className="py-3 px-3 text-center">
                  {PLANS.vip.name} (GH₵{PLANS.vip.priceGHS}/wk)
                </th>
                <th className="py-3 px-3 text-center text-[#0F7A4A] dark:text-emerald-400 font-semibold">
                  {PLANS.vvip.name} (GH₵{PLANS.vvip.priceGHS}/wk)
                </th>
                <th className="py-3 pl-3 pr-5 text-center">
                  {PLANS.vvvip.name} (GH₵{PLANS.vvvip.priceGHS}/wk)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <tr>
                <td className="py-3 pl-5 pr-3 font-medium text-slate-900 dark:text-slate-100">Live Scores, Standings &amp; Highlight Videos</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">Included</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">Included</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">Included</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">Included</td>
                <td className="py-3 pl-3 pr-5 text-center text-slate-700 dark:text-slate-300">Included</td>
              </tr>
              <tr>
                <td className="py-3 pl-5 pr-3 font-medium text-slate-900 dark:text-slate-100">Daily Free AI Pick of the Day</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">1 / day</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">1 / day</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">1 / day</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">1 / day</td>
                <td className="py-3 pl-3 pr-5 text-center text-slate-700 dark:text-slate-300">1 / day</td>
              </tr>
              <tr>
                <td className="py-3 pl-5 pr-3 font-medium text-slate-900 dark:text-slate-100">AI Score &amp; Odds Analyses</td>
                <td className="py-3 px-3 text-center text-slate-400">—</td>
                <td className="py-3 px-3 text-center font-[family-name:var(--font-mono)] font-semibold text-[#0A7B48] dark:text-emerald-400 tabular-nums">5</td>
                <td className="py-3 px-3 text-center font-[family-name:var(--font-mono)] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">15</td>
                <td className="py-3 px-3 text-center font-[family-name:var(--font-mono)] font-semibold text-[#0F7A4A] dark:text-emerald-400 tabular-nums">40</td>
                <td className="py-3 pl-3 pr-5 text-center font-semibold text-slate-900 dark:text-slate-100">Unlimited</td>
              </tr>
              <tr>
                <td className="py-3 pl-5 pr-3 font-medium text-slate-900 dark:text-slate-100">Odds Screenshot &amp; Form Predictor</td>
                <td className="py-3 px-3 text-center text-slate-400">—</td>
                <td className="py-3 px-3 text-center text-[#0F7A4A] dark:text-emerald-400 font-medium">Unlocked</td>
                <td className="py-3 px-3 text-center text-[#0F7A4A] dark:text-emerald-400 font-medium">Unlocked</td>
                <td className="py-3 px-3 text-center text-[#0F7A4A] dark:text-emerald-400 font-medium">Unlocked</td>
                <td className="py-3 pl-3 pr-5 text-center text-[#0F7A4A] dark:text-emerald-400 font-medium">Unlocked</td>
              </tr>
              <tr>
                <td className="py-3 pl-5 pr-3 font-medium text-slate-900 dark:text-slate-100">Private Saved AI Slip History</td>
                <td className="py-3 px-3 text-center text-slate-400">—</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">Included</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">Included</td>
                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">Included</td>
                <td className="py-3 pl-3 pr-5 text-center text-slate-700 dark:text-slate-300">Included</td>
              </tr>
              <tr>
                <td className="py-3 pl-5 pr-3 font-medium text-slate-900 dark:text-slate-100">Access Window</td>
                <td className="py-3 px-3 text-center text-slate-500 dark:text-slate-400">Always free</td>
                <td className="py-3 px-3 text-center font-[family-name:var(--font-mono)] text-slate-700 dark:text-slate-300 tabular-nums">
                  {PLANS.starter.durationDays} days
                </td>
                <td className="py-3 px-3 text-center font-[family-name:var(--font-mono)] text-slate-700 dark:text-slate-300 tabular-nums">
                  {PLANS.vip.durationDays} days
                </td>
                <td className="py-3 px-3 text-center font-[family-name:var(--font-mono)] text-slate-700 dark:text-slate-300 tabular-nums">
                  {PLANS.vvip.durationDays} days
                </td>
                <td className="py-3 pl-3 pr-5 text-center font-[family-name:var(--font-mono)] text-slate-700 dark:text-slate-300 tabular-nums">
                  {PLANS.vvvip.durationDays} days
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline checkout drawer */}
      {selectedPlan && (
        <div className="mt-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900 dark:text-slate-100">
                Complete Payment — {selectedPlan.name} (GHS {selectedPlan.priceGhs.toLocaleString('en-US')})
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Funds settle directly to the Alpha Odds owner account in Ghana Cedis.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedPlan(null)}
              aria-label="Close payment panel"
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Option A: Instant Paystack GHS */}
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Instant Checkout (Mobile Money / Card)
              </h4>
              {paystackEnabled ? (
                <>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Pay GHS {selectedPlan.priceGhs.toLocaleString('en-US')} securely via Paystack using MTN MoMo, Telecel Cash, AirtelTigo Money, or bank card for immediate activation.
                  </p>
                  {paystackUrl ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href={paystackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] transition-colors"
                      >
                        Open Paystack Checkout
                        <ExternalLink className="w-4 h-4" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleVerifyClick()}
                        disabled={verifying}
                        className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {verifying ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Checking...
                          </>
                        ) : (
                          "I've Paid — Unlock Predictions"
                        )}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handlePaystackClick()}
                      disabled={submitting}
                      className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] text-sm font-semibold text-white bg-[#0F7A4A] rounded-md hover:bg-[#0B613A] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Starting Checkout...
                        </>
                      ) : (
                        `Pay GHS ${selectedPlan.priceGhs.toLocaleString('en-US')} with Paystack`
                      )}
                    </button>
                  )}
                </>
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Automated Paystack card and MoMo checkout activates automatically once the site owner adds their Paystack secret key in Settings &gt; Secrets. Use the direct Mobile Money or bank transfer form beside this panel in the meantime.
                </p>
              )}
            </div>

            {/* Option B: Direct MoMo / Bank Transfer with Admin Approval */}
            <form onSubmit={handleManualSubmit} className="space-y-3.5">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Direct Mobile Money / Bank Transfer
              </h4>

              {hasPayoutDetails ? (
                <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-md p-3.5 text-xs space-y-1 text-slate-700 dark:text-slate-300">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {payoutSettings?.momoProvider} · {payoutSettings?.accountName}
                  </p>
                  {payoutSettings?.momoNumber && (
                    <p className="font-[family-name:var(--font-mono)] tabular-nums">
                      MoMo Number: {payoutSettings.momoNumber}
                    </p>
                  )}
                  {payoutSettings?.bankName && payoutSettings?.bankAccount && (
                    <p className="font-[family-name:var(--font-mono)] tabular-nums">
                      {payoutSettings.bankName}: {payoutSettings.bankAccount}
                    </p>
                  )}
                  {payoutSettings?.instructions && (
                    <p className="text-slate-600 dark:text-slate-400 pt-1">{payoutSettings.instructions}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  The site owner has not published Mobile Money or bank details yet. Admin can add them under Admin Desk → Payout Details.
                </p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMethod('momo')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-sm border cursor-pointer ${
                    method === 'momo'
                      ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Mobile Money
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('bank')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-sm border cursor-pointer ${
                    method === 'bank'
                      ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Bank Transfer
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  maxLength={24}
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder="Sender phone (optional)"
                  className="px-3 py-2 min-h-[40px] text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={120}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Transaction ID / Reference"
                  className="px-3 py-2 min-h-[40px] text-sm font-[family-name:var(--font-mono)] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 min-h-[40px] text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-md hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? 'Submitting...' : 'Submit Payment Reference'}
              </button>

              {checkoutError && (
                <p role="alert" className="text-xs text-red-700 dark:text-red-400 font-medium">
                  {checkoutError}
                </p>
              )}
              {checkoutSuccess && (
                <p className="text-xs text-[#0F7A4A] dark:text-emerald-400 font-medium">{checkoutSuccess}</p>
              )}
            </form>
          </div>
        </div>
      )}

      {/* User's submitted payment history */}
      {myRequests.length > 0 && (
        <div className="mt-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Your Payment Submissions</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-5 pr-3">Plan</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                  <th className="py-2.5 px-3">Reference</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {myRequests.map((req) => (
                  <tr key={req.id}>
                    <td className="py-2.5 pl-5 pr-3 font-medium text-slate-900 dark:text-slate-100 uppercase">
                      {req.tier}
                    </td>
                    <td className="py-2.5 px-3 text-right font-[family-name:var(--font-mono)] text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                      GHS {req.amountGhs}
                    </td>
                    <td className="py-2.5 px-3 font-[family-name:var(--font-mono)] text-xs text-slate-600 dark:text-slate-400">
                      {req.reference}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right text-xs font-semibold">
                      <span
                        className={
                          req.status === 'approved'
                            ? 'text-[#0F7A4A] dark:text-emerald-400'
                            : req.status === 'rejected'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {req.status === 'approved'
                          ? 'Approved'
                          : req.status === 'rejected'
                            ? 'Rejected'
                            : 'Pending review'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Free vs Paid clarity + Quick FAQ */}
      <div className="mt-10 grid grid-cols-1 lg:grid-cols-[1fr_1.35fr] gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Always free on Alpha Odds
          </h3>
          <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
            {[
              'Daily live scores across major leagues worldwide',
              'Search any team for upcoming fixtures & recent results',
              'Official match highlight videos',
              'Free team match history & head-to-head research',
              'Matchday score picks & season leaderboard',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#0F7A4A] dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            Paid plans strictly unlock the AI Performance Predictor and AI Odds Image Predictor.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {[
            {
              q: 'How fast do AI predictions unlock after I pay?',
              a: 'Paystack payments unlock immediately when you return or click "I\'ve Paid — Unlock Predictions". Mobile Money and bank transfers unlock live without refreshing once confirmed by the admin.',
            },
            {
              q: 'Do my credits work on both AI tools?',
              a: 'Yes. Your Starter (5 analyses / 7 days), VIP (15 analyses), VVIP (40 analyses), or VVVIP (unlimited) balance works across both the worldwide Performance Predictor and the Odds Image Predictor.',
            },
            {
              q: 'Can I search teams outside Europe?',
              a: 'Yes. Type any club or national team in Search Any Team or the Performance Predictor. Smaller teams not in the instant directory can still be analyzed via live web search in AI Lab.',
            },
            {
              q: 'Are AI score predictions guaranteed?',
              a: 'No. Every projection is an analytical estimate grounded in verified recent performance and visible odds, designed to support smarter match reading—not guaranteed outcomes.',
            },
          ].map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={faq.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="px-5 pb-4 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {faq.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
