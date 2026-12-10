// Cloudflare Worker: serves the portal files and runs /api/* against Neon Postgres.
// Secrets set in the Cloudflare dashboard: DATABASE_URL (from Neon) and STAFF_PASSWORD.
import { handleApi } from './api.mjs';
import { neonStore } from './neon-store.mjs';

export default {
  fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    return handleApi(request, {
      store: neonStore(env.DATABASE_URL),
      password: env.STAFF_PASSWORD,
      ip: request.headers.get('CF-Connecting-IP') || 'unknown',
    });
  },
};
