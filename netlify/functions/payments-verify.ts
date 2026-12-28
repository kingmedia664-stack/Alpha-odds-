// Handles POST /api/payments/verify
import { fixedRouteHandler } from './_shared/adapter.ts';

export const handler = fixedRouteHandler('POST', '/api/payments/verify');
