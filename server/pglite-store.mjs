// The Postgres store running on PGlite (Postgres in WebAssembly), for tests and the local preview.
import { PGlite } from '@electric-sql/pglite';
import { createPostgresStore } from './store.mjs';

export function createPgliteStore(dataDir) {
  const db = new PGlite(dataDir);
  return Object.assign(createPostgresStore(async (text, params = []) => (await db.query(text, params)).rows), { db });
}
