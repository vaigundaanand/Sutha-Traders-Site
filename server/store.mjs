// Postgres storage for the online records. In production `query` runs on Neon; in tests and the preview, on PGlite.
// `query(text, params)` must run one statement and resolve to its rows.
// Each staff account has its own records: one JSON document (the backup format) in its account_records row.

function randomKey() {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Raise this when setUp changes, so existing databases run it once more.
const SCHEMA_VERSION = '2';

export function createPostgresStore(query) {
  let ready;

  async function setUp(firstAccount) {
    await query('CREATE TABLE IF NOT EXISTS account_records (username text PRIMARY KEY, revision integer NOT NULL, data text, updated_at timestamptz NOT NULL DEFAULT now())');
    await query('CREATE TABLE IF NOT EXISTS account_daily_copies (username text NOT NULL, day date NOT NULL, revision integer NOT NULL, data text NOT NULL, PRIMARY KEY (username, day))');
    await query('CREATE TABLE IF NOT EXISTS login_failures (ip text NOT NULL, at bigint NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS settings (name text PRIMARY KEY, value text NOT NULL)');
    // Before accounts, all records were one shared row in portal_data. They move once, to the first account.
    // portal_data itself is left untouched as a safety copy.
    await query('CREATE TABLE IF NOT EXISTS portal_data (id integer PRIMARY KEY CHECK (id = 1), revision integer NOT NULL, data text, updated_at timestamptz NOT NULL DEFAULT now())');
    await query(`INSERT INTO account_records (username, revision, data, updated_at)
      SELECT $1, revision, data, updated_at FROM portal_data WHERE id = 1 AND data IS NOT NULL
      ON CONFLICT (username) DO NOTHING`, [firstAccount]);
    await query("INSERT INTO settings (name, value) VALUES ('session_key', $1) ON CONFLICT (name) DO NOTHING", [randomKey()]);
    await query(`INSERT INTO settings (name, value) VALUES ('schema_version', '${SCHEMA_VERSION}')
      ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`);
    return (await settingsKey()).key;
  }

  // One query instead of the whole set-up: the database is slow to reach, so each query adds a wait.
  async function settingsKey() {
    const rows = await query("SELECT name, value FROM settings WHERE name IN ('session_key', 'schema_version')");
    const value = (name) => rows.find((row) => row.name === name)?.value;
    return { key: value('session_key'), current: value('schema_version') === SCHEMA_VERSION };
  }

  async function startUp(firstAccount) {
    try {
      const found = await settingsKey();
      if (found.key && found.current) return found.key;
    } catch {
      // No settings table yet: a new database.
    }
    return setUp(firstAccount);
  }

  async function ensureRow(username) {
    await query('INSERT INTO account_records (username, revision) VALUES ($1, 0) ON CONFLICT (username) DO NOTHING', [username]);
  }

  return {
    // Creates the tables on first use and resolves to the random key that, with each password, signs sessions.
    sessionKey(firstAccount) {
      ready ??= startUp(firstAccount).catch((error) => {
        ready = undefined;
        throw error;
      });
      return ready;
    },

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

    async revision(username) {
      const [row] = await query('SELECT revision FROM account_records WHERE username = $1', [username]);
      return row ? row.revision : 0;
    },

    async load(username) {
      const [row] = await query('SELECT revision, data FROM account_records WHERE username = $1', [username]);
      return { revision: row ? row.revision : 0, state: row?.data ? JSON.parse(row.data) : null };
    },

    // Saves only if nobody saved since baseRevision. Also keeps each day's last copy, from the day keepFrom onwards.
    async save(username, baseRevision, text, revision, day, keepFrom) {
      await ensureRow(username);
      const rows = await query('UPDATE account_records SET revision = $1, data = $2, updated_at = now() WHERE username = $3 AND revision = $4 RETURNING revision',
        [revision, text, username, baseRevision]);
      if (!rows.length) return false;
      await query(`INSERT INTO account_daily_copies (username, day, revision, data) VALUES ($1, $2, $3, $4)
        ON CONFLICT (username, day) DO UPDATE SET revision = EXCLUDED.revision, data = EXCLUDED.data`, [username, day, revision, text]);
      await query('DELETE FROM account_daily_copies WHERE username = $1 AND day < $2', [username, keepFrom]);
      return true;
    },
  };
}
