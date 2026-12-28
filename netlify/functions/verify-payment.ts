// Handles POST /api/verify-payment (Paystack verification for GH₵5 unlock and VIP/VVIP/VVVIP weekly plans)
import { fixedRouteHandler } from './_shared/adapter.ts';

export const handler = fixedRouteHandler('POST', '/api/verify-payment');
