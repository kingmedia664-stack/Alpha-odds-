// Handles GET /api/teams/:league/:id/schedule
import { createNetlifyHandler, extractQueryParam } from './_shared/adapter.ts';

export const handler = createNetlifyHandler({
  method: 'GET',
  omitQueryKeys: ['league', 'id'],
  resolvePath: (event) => {
    let league = extractQueryParam(event, 'league');
    let id = extractQueryParam(event, 'id');

    if ((!league || !id) && event.path) {
      const m = event.path.match(/\/api\/teams\/([^/]+)\/([^/]+)\/schedule\/?$/);
      if (m) {
        league = league || decodeURIComponent(m[1]);
        id = id || decodeURIComponent(m[2]);
      }
    }

    if (!league || !id) {
      return {
        statusCode: 400,
        error: 'Missing required league or team id parameter.',
      };
    }

    return {
      path: `/api/teams/${encodeURIComponent(league)}/${encodeURIComponent(id)}/schedule`,
    };
  },
});
