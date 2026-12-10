// Cloudflare Worker: serves the portal files and runs /api/* against Neon Postgres.
// Secrets set in the Cloudflare dashboard: DATABASE_URL (from Neon) and STAFF_PASSWORD.
import { neon } from '@neondatabase/serverless';
import { handleApi } from './api.mjs';
import { createPostgresStore } from './store.mjs';

let cached = { url: '', store: null };

function storeFor(url) {
  if (!url) return null;
  // One store per Worker instance, so the tables are checked once rather than on every request.
  if (cached.url !== url) {
    const sql = neon(url);
    cached = { url, store: createPostgresStore((text, params) => sql.query(text, params)) };
  }
  return cached.store;
}

export default {
  fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    return handleApi(request, { store: storeFor(env.DATABASE_URL), password: env.STAFF_PASSWORD });
  },
};
