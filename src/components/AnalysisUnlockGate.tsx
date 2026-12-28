import { useState, type ReactNode } from 'react';
import { Loader2, Lock, X } from 'lucide-react';
import {
  UNLOCK_AMOUNT_PESEWAS,
  UNLOCK_CURRENCY,
  generateUnlockReference,
  loadPaystackInlineScript,
  verifyUnlockPayment,
} from '../lib/payPerUnlock';

interface AnalysisUnlockGateProps {
  unlocked: boolean;
  homeTeam: string;
  awayTeam: string;
  matchDate: string;
  onUnlocked: (reference: string) => void;
  children: ReactNode;
}

export function AnalysisUnlockGate({
  unlocked,
  homeTeam,
  awayTeam,
  matchDate,
  onUnlocked,
  children,
}: AnalysisUnlockGateProps) {
  const [showCheckoutForm, setShowCheckoutForm] = useState(false);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  if (unlocked) {
    return <>{children}</>;
  }

  const startPaystackCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setStatusMessage('');

    const cleanEmail = email.trim();
    const cleanPhone = phone.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage('Enter a valid email address for your Paystack receipt.');
      return;
    }

    const publicKey = (import.meta.env.VITE_PAYSTACK_PUBLIC_KEY || '').trim();
    if (!publicKey) {
      setErrorMessage(
        'Paystack public key is missing. Add VITE_PAYSTACK_PUBLIC_KEY to your environment variables.',
      );
      return;
    }

    setBusy(true);
    try {
      await loadPaystackInlineScript();
      if (!window.PaystackPop) {
        throw new Error('Paystack checkout could not be initialized.');
      }

      const ref = generateUnlockReference();
      const handler = window.PaystackPop.setup({
        key: publicKey,
        email: cleanEmail,
        amount: UNLOCK_AMOUNT_PESEWAS,
        currency: UNLOCK_CURRENCY,
        ref,
        metadata: {
          phone: cleanPhone || undefined,
          homeTeam,
          awayTeam,
          matchDate,
          product: 'ai_lab_single_match_unlock',
        },
        callback: (response) => {
          const txRef = response.reference || ref;
          setStatusMessage('Verifying payment with Paystack...');
          setErrorMessage('');
          void verifyUnlockPayment(txRef)
            .then((result) => {
              if (!result.verified) {
                setStatusMessage('');
                setErrorMessage(
                  result.error ||
                    'Payment could not be verified. Your prediction teaser remains available.',
                );
                return;
              }
              setStatusMessage('');
              setShowCheckoutForm(false);
              onUnlocked(txRef);
            })
            .catch((err) => {
              console.error('[Unlock] Verification error:', err);
              setStatusMessage('');
              setErrorMessage(
                err instanceof Error && err.message
                  ? err.message
                  : 'Network error verifying payment. Please try again.',
              );
            })
            .finally(() => {
              setBusy(false);
            });
        },
        onClose: () => {
          setBusy(false);
          setStatusMessage('');
          setErrorMessage('Payment was cancelled. You can unlock full analysis anytime.');
        },
      });

      handler.openIframe();
    } catch (err) {
      console.error('[Unlock] Checkout error:', err);
      setBusy(false);
      setStatusMessage('');
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Could not open Paystack checkout. Please try again.',
      );
    }
  };

  return (
    <div className="relative rounded-lg overflow-hidden">
      <div
        aria-hidden="true"
        className="blur-md select-none pointer-events-none opacity-65 transition-all"
      >
        {children}
      </div>

      <div className="absolute inset-0 flex items-center justify-center p-4 bg-white/55 dark:bg-slate-950/65 backdrop-blur-[2px]">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-5 text-center space-y-3">
          <div className="w-9 h-9 mx-auto rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 flex items-center justify-center text-[#0F7A4A] dark:text-emerald-400">
            <Lock className="w-4 h-4" />
          </div>

          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Best Bet &amp; Detailed Reasoning Locked
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Unlock the recommended pick, tactical reasoning, key factors, and alternative scorelines for{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {homeTeam} vs {awayTeam}
              </span>{' '}
              for 24 hours.
            </p>
          </div>

          {!showCheckoutForm ? (
            <button
              type="button"
              onClick={() => {
                setErrorMessage('');
                setStatusMessage('');
                setShowCheckoutForm(true);
              }}
              className="w-full px-5 py-2.5 min-h-[42px] inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#0F7A4A] hover:bg-[#0B613A] rounded-md transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              Unlock Full Analysis - GH₵5
            </button>
          ) : (
            <form onSubmit={(e) => void startPaystackCheckout(e)} className="space-y-2.5 text-left pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Paystack Checkout (GH₵5)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowCheckoutForm(false);
                    setErrorMessage('');
                    setStatusMessage('');
                  }}
                  aria-label="Close checkout details"
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email for receipt (required)"
                className="w-full px-3 py-2 min-h-[38px] text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
              />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Mobile Money phone (optional)"
                className="w-full px-3 py-2 min-h-[38px] text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F7A4A]/30 focus:border-[#0F7A4A]"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full px-4 py-2.5 min-h-[40px] inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0F7A4A] hover:bg-[#0B613A] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {statusMessage || 'Opening Paystack...'}
                  </>
                ) : (
                  'Pay GH₵5 with Paystack'
                )}
              </button>
            </form>
          )}

          {statusMessage && !busy && (
            <p className="text-xs font-medium text-[#0F7A4A] dark:text-emerald-400">
              {statusMessage}
            </p>
          )}

          {errorMessage && (
            <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
              {errorMessage}
            </p>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            No account needed · Secured by Paystack · 24h access
          </p>
        </div>
      </div>
    </div>
  );
}
