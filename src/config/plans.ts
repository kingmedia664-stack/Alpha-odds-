/**
 * Single source of truth for Alpha Odds subscription plans and GH₵5 single-match unlock.
 * Frontend, Express backend, and Netlify Functions all read prices & durations from here.
 */
export interface PlanPriceConfig {
  id: 'starter' | 'vip' | 'vvip' | 'vvvip';
  name: string;
  priceGHS: number;
  amountPesewas: number;
  durationDays: number;
  creditsTotal: number;
}

export const PLANS: Record<PlanPriceConfig['id'], PlanPriceConfig> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    priceGHS: 50,
    amountPesewas: 5000,
    durationDays: 7,
    creditsTotal: 5,
  },
  vip: {
    id: 'vip',
    name: 'VIP',
    priceGHS: 20,
    amountPesewas: 2000,
    durationDays: 7,
    creditsTotal: 15,
  },
  vvip: {
    id: 'vvip',
    name: 'VVIP',
    priceGHS: 50,
    amountPesewas: 5000,
    durationDays: 7,
    creditsTotal: 40,
  },
  vvvip: {
    id: 'vvvip',
    name: 'VVVIP',
    priceGHS: 100,
    amountPesewas: 10000,
    durationDays: 7,
    creditsTotal: 9999,
  },
};

export const SINGLE_MATCH_UNLOCK = {
  id: 'single_match_unlock',
  name: 'Single Match Unlock',
  priceGHS: 5,
  amountPesewas: 500,
  durationDays: 1,
} as const;

export const ALLOWED_PLAN_AMOUNTS_PESEWAS = [
  PLANS.vip.amountPesewas,
  PLANS.vvip.amountPesewas,
  PLANS.vvvip.amountPesewas,
] as const;

export const ALLOWED_PAYMENT_AMOUNTS_PESEWAS = [
  SINGLE_MATCH_UNLOCK.amountPesewas,
  ...ALLOWED_PLAN_AMOUNTS_PESEWAS,
] as const;

export const WEEKLY_PRICE_SUMMARY = `VIP (GH₵${PLANS.vip.priceGHS}/week), VVIP (GH₵${PLANS.vvip.priceGHS}/week), or VVVIP (GH₵${PLANS.vvvip.priceGHS}/week)`;
