// Handles POST /api/payments/initialize
import { fixedRouteHandler } from './_shared/adapter.ts';

export const handler = fixedRouteHandler('POST', '/api/payments/initialize');
