// Handles GET /api/match-details/:league/:eventId
import { createNetlifyHandler, extractQueryParam } from './_shared/adapter.ts';

export const handler = createNetlifyHandler({
  method: 'GET',
  omitQueryKeys: ['league', 'eventId'],
  resolvePath: (event) => {
    let league = extractQueryParam(event, 'league');
    let eventId = extractQueryParam(event, 'eventId');

    if ((!league || !eventId) && event.path) {
      const m = event.path.match(/\/api\/match-details\/([^/]+)\/([^/]+)\/?$/);
      if (m) {
        league = league || decodeURIComponent(m[1]);
        eventId = eventId || decodeURIComponent(m[2]);
      }
    }

    if (!league || !eventId) {
      return {
        statusCode: 400,
        error: 'Missing required league or eventId parameter.',
      };
    }

    return {
      path: `/api/match-details/${encodeURIComponent(league)}/${encodeURIComponent(eventId)}`,
    };
  },
});
