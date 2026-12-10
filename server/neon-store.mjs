// The Postgres store running on Neon, for the Cloudflare Worker.
import { neon } from '@neondatabase/serverless';
import { createPostgresStore } from './store.mjs';

let cached = { url: '', store: null };

// One store per running server instance, so the tables are checked once rather than on every request.
export function neonStore(url) {
  if (!url) return null;
  if (cached.url !== url) {
    const sql = neon(url);
    cached = { url, store: createPostgresStore((text, params) => sql.query(text, params)) };
  }
  return cached.store;
}
