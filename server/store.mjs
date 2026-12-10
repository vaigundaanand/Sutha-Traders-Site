// Postgres storage for the shared records. In production `query` runs on Neon; in tests and the preview, on PGlite.
// `query(text, params)` must run one statement and resolve to its rows.
// All records are one JSON document (the same format as a backup file) in the single portal_data row.

function randomKey() {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createPostgresStore(query) {
  let ready;

  // Creates the tables on first use. Resolves to the random key that, with the staff password, signs sessions.
  function sessionKey() {
    ready ??= (async () => {
      await query('CREATE TABLE IF NOT EXISTS portal_data (id integer PRIMARY KEY CHECK (id = 1), revision integer NOT NULL, data text, updated_at timestamptz NOT NULL DEFAULT now())');
      await query('CREATE TABLE IF NOT EXISTS daily_copies (day date PRIMARY KEY, revision integer NOT NULL, data text NOT NULL)');
      await query('CREATE TABLE IF NOT EXISTS login_failures (ip text NOT NULL, at bigint NOT NULL)');
      await query('CREATE TABLE IF NOT EXISTS settings (name text PRIMARY KEY, value text NOT NULL)');
      await query('INSERT INTO portal_data (id, revision) VALUES (1, 0) ON CONFLICT (id) DO NOTHING');
      await query("INSERT INTO settings (name, value) VALUES ('session_key', $1) ON CONFLICT (name) DO NOTHING", [randomKey()]);
      const [row] = await query("SELECT value FROM settings WHERE name = 'session_key'");
      return row.value;
    })().catch((error) => {
      ready = undefined;
      throw error;
    });
    return ready;
  }

  return {
    sessionKey,

    async failures(ip, since) {
      const [row] = await query('SELECT count(*)::integer AS count FROM login_failures WHERE ip = $1 AND at > $2', [ip, since]);
      return row.count;
    },

    async addFailure(ip, at, forgetBefore) {
      await query('INSERT INTO login_failures (ip, at) VALUES ($1, $2)', [ip, at]);
      await query('DELETE FROM login_failures WHERE at < $1', [forgetBefore]);
    },

    async clearFailures(ip) {
      await query('DELETE FROM login_failures WHERE ip = $1', [ip]);
    },

    async revision() {
      const [row] = await query('SELECT revision FROM portal_data WHERE id = 1');
      return row.revision;
    },

    async load() {
      const [row] = await query('SELECT revision, data FROM portal_data WHERE id = 1');
      return { revision: row.revision, state: row.data ? JSON.parse(row.data) : null };
    },

    // Saves only if nobody saved since baseRevision. Also keeps each day's last copy, from the day keepFrom onwards.
    async save(baseRevision, text, revision, day, keepFrom) {
      const rows = await query('UPDATE portal_data SET revision = $1, data = $2, updated_at = now() WHERE id = 1 AND revision = $3 RETURNING revision',
        [revision, text, baseRevision]);
      if (!rows.length) return false;
      await query('INSERT INTO daily_copies (day, revision, data) VALUES ($1, $2, $3) ON CONFLICT (day) DO UPDATE SET revision = EXCLUDED.revision, data = EXCLUDED.data',
        [day, revision, text]);
      await query('DELETE FROM daily_copies WHERE day < $1', [keepFrom]);
      return true;
    },
  };
}
