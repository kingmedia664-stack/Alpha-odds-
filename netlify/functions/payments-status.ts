// Handles GET /api/payments/status
import { fixedRouteHandler } from './_shared/adapter.ts';

export const handler = fixedRouteHandler('GET', '/api/payments/status');
