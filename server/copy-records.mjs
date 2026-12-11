// Copies every account's records from one Neon database to another, for moving the live database.
//   node server/copy-records.mjs <from env file> <to env file>
// Each env file holds a DATABASE_URL line (for example .env.local and .env.singapore, both ignored by Git).
// Newer revisions win and nothing is deleted, so it is safe to run again. The sign-in key is copied too,
// so staff stay signed in after the switch. Connection strings are never printed.
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { neon } from '@neondatabase/serverless';
import { createPostgresStore } from './store.mjs';

const [fromFile, toFile] = process.argv.slice(2);
if (!fromFile || !toFile) {
  console.error('Usage: node server/copy-records.mjs <from env file> <to env file>');
  process.exit(1);
}
const connect = (file) => {
  const url = parseEnv(readFileSync(file, 'utf8')).DATABASE_URL;
  if (!url) throw new Error(`${file} has no DATABASE_URL line.`);
  return neon(url);
};
const from = connect(fromFile);
const to = connect(toFile);

await to.query('CREATE TABLE IF NOT EXISTS settings (name text PRIMARY KEY, value text NOT NULL)');
for (const row of await from.query("SELECT name, value FROM settings WHERE name = 'session_key'")) {
  await to.query('INSERT INTO settings (name, value) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value', [row.name, row.value]);
}
// Creates the remaining tables in the target, keeping the copied sign-in key.
await createPostgresStore((text, params) => to.query(text, params)).sessionKey('sutha');

for (const row of await from.query('SELECT username, revision, data, updated_at FROM account_records')) {
  await to.query(`INSERT INTO account_records (username, revision, data, updated_at) VALUES ($1, $2, $3, $4)
    ON CONFLICT (username) DO UPDATE SET revision = EXCLUDED.revision, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at
    WHERE account_records.revision < EXCLUDED.revision`, [row.username, row.revision, row.data, row.updated_at]);
}
for (const row of await from.query('SELECT username, day, revision, data FROM account_daily_copies')) {
  await to.query(`INSERT INTO account_daily_copies (username, day, revision, data) VALUES ($1, $2::date, $3, $4)
    ON CONFLICT (username, day) DO UPDATE SET revision = EXCLUDED.revision, data = EXCLUDED.data
    WHERE account_daily_copies.revision < EXCLUDED.revision`, [row.username, row.day, row.revision, row.data]);
}

const summary = async (sql) => (await sql.query('SELECT username, revision, md5(data) AS hash FROM account_records ORDER BY username'))
  .map((row) => `${row.username} rev ${row.revision} (${row.hash.slice(0, 8)})`).join(', ');
console.log(`from: ${await summary(from)}`);
console.log(`to:   ${await summary(to)}`);
console.log('The two lines match when the copy is complete.');
