import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi, parseAccounts } from './api.mjs';
import { createPgliteStore } from './pglite-store.mjs';
import { createPostgresStore } from './store.mjs';
import { newState, saveProduct } from '../rewards.mjs';

const ACCOUNTS = [
  { username: 'sutha', name: 'Sutha', shop: 'Sutha Traders', theme: 'navy', password: 'sutha-test-pass' },
  { username: 'naz', name: 'NAZ', shop: 'KOLOR N SHINE', location: ' Nazareth ', theme: 'teal', password: 'naz-test-pass' },
  { username: 'sat', name: 'SAT', shop: 'KOLOR N SHINE', password: 'sat-test-pass' },
];

function setup(store = createPgliteStore()) {
  const env = { store, accounts: JSON.stringify(ACCOUNTS), paints: [] };
  function browser() {
    let cookie = '';
    return async function call(method, path, body, { now, ip = '203.0.113.7', type = 'application/json' } = {}) {
      const headers = {};
      if (cookie) headers.Cookie = cookie;
      if (body !== undefined) headers['Content-Type'] = type;
      const request = new Request(`https://rewards.example${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      });
      const response = await handleApi(request, { ...env, ip }, now);
      const setCookie = response.headers.get('Set-Cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null, setCookie };
    };
  }
  return { env, browser };
}

function withProduct(revision, name = 'Royale White') {
  const state = newState();
  saveProduct(state, { name, rate: '10' });
  state.revision = revision;
  return state;
}

test('explains missing or broken account settings without showing passwords', async () => {
  const missing = await handleApi(new Request('https://rewards.example/api/data'), { store: createPgliteStore() });
  assert.equal(missing.status, 500);
  assert.match((await missing.json()).error, /DATABASE_URL and STAFF_ACCOUNTS/);

  assert.match(parseAccounts('{oops'), /not valid JSON/);
  assert.match(parseAccounts('[]'), /at least one account/);
  assert.match(parseAccounts('[{"username":"a b","password":"long-enough"}]'), /username/);
  assert.match(parseAccounts('[{"username":"naz","password":"short"}]'), /naz\) needs a password of at least 8/);
  assert.match(parseAccounts('[{"username":"naz","password":"long-enough"},{"username":"NAZ","password":"long-enough"}]'), /repeats/);
  const broken = await handleApi(new Request('https://rewards.example/api/data'), { store: createPgliteStore(), accounts: '[{"username":"naz","password":"secret-value-x"' });
  assert.doesNotMatch((await broken.json()).error, /secret-value-x/);

  const [, , sat] = parseAccounts(JSON.stringify(ACCOUNTS));
  assert.deepEqual({ ...sat, password: undefined }, { username: 'sat', name: 'SAT', shop: 'KOLOR N SHINE', location: '', theme: 'plum', password: undefined });
});

test('each account signs in with its own name and password', async () => {
  const { browser } = setup();
  const call = browser();
  assert.equal((await call('GET', '/api/data')).status, 401);
  assert.equal((await call('POST', '/api/login', { username: 'naz', password: 'sutha-test-pass' })).status, 401);
  assert.equal((await call('POST', '/api/login', { username: 'nobody', password: 'naz-test-pass' })).status, 401);

  const signedIn = await call('POST', '/api/login', { username: ' NAZ ', password: 'naz-test-pass' });
  assert.equal(signedIn.status, 204);
  assert.match(signedIn.setCookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.deepEqual((await call('GET', '/api/data')).body, {
    revision: 0, state: null, account: { username: 'naz', name: 'NAZ', shop: 'KOLOR N SHINE', location: 'Nazareth', theme: 'teal' },
  });

  assert.equal((await call('POST', '/api/logout', {})).status, 204);
  assert.equal((await call('GET', '/api/data')).status, 401);
});

test('accounts never see or change each other\'s records', async () => {
  const { browser } = setup();
  const naz = browser();
  const sat = browser();
  await naz('POST', '/api/login', { username: 'naz', password: 'naz-test-pass' });
  await sat('POST', '/api/login', { username: 'sat', password: 'sat-test-pass' });

  assert.equal((await naz('PUT', '/api/data', { baseRevision: 0, state: withProduct(1, 'Teal Gloss') })).status, 200);
  assert.equal((await sat('GET', '/api/data')).body.state, null);
  assert.equal((await sat('PUT', '/api/data', { baseRevision: 0, state: withProduct(1, 'Plum Matt') })).status, 200);

  assert.equal((await naz('GET', '/api/data')).body.state.products[0].name, 'Teal Gloss');
  assert.equal((await sat('GET', '/api/data')).body.state.products[0].name, 'Plum Matt');
});

test('blocks guessing after ten wrong tries for fifteen minutes', async () => {
  const { browser } = setup();
  const call = browser();
  const now = Date.parse('2026-12-10T10:00:00Z');
  for (let index = 0; index < 10; index += 1) {
    assert.equal((await call('POST', '/api/login', { username: 'sutha', password: `guess-${index}` }, { now })).status, 401);
  }
  assert.equal((await call('POST', '/api/login', { username: 'sutha', password: 'sutha-test-pass' }, { now })).status, 429);
  assert.equal((await call('POST', '/api/login', { username: 'sutha', password: 'sutha-test-pass' }, { now, ip: '198.51.100.2' })).status, 204);
  assert.equal((await call('POST', '/api/login', { username: 'sutha', password: 'sutha-test-pass' }, { now: now + 16 * 60 * 1000 })).status, 204);
});

test('sessions expire, and a new password signs out only that account', async () => {
  const { env, browser } = setup();
  const now = Date.parse('2026-12-10T10:00:00Z');
  const naz = browser();
  const sat = browser();
  await naz('POST', '/api/login', { username: 'naz', password: 'naz-test-pass' }, { now });
  await sat('POST', '/api/login', { username: 'sat', password: 'sat-test-pass' }, { now });
  assert.equal((await naz('GET', '/api/data', undefined, { now: now + 29 * 86400000 })).status, 200);
  assert.equal((await naz('GET', '/api/data', undefined, { now: now + 31 * 86400000 })).status, 401);

  await naz('POST', '/api/login', { username: 'naz', password: 'naz-test-pass' }, { now });
  env.accounts = JSON.stringify(ACCOUNTS.map((account) => (account.username === 'naz' ? { ...account, password: 'naz-new-password' } : account)));
  assert.equal((await naz('GET', '/api/data', undefined, { now })).status, 401);
  assert.equal((await sat('GET', '/api/data', undefined, { now })).status, 200);
  assert.equal((await naz('POST', '/api/login', { username: 'naz', password: 'naz-new-password' }, { now })).status, 204);
  assert.equal((await naz('GET', '/api/data', undefined, { now })).status, 200);
});

test('saves only on top of the account\'s latest revision and keeps daily copies', async () => {
  const { env, browser } = setup();
  const call = browser();
  await call('POST', '/api/login', { username: 'sutha', password: 'sutha-test-pass' });

  const first = withProduct(1);
  assert.deepEqual((await call('PUT', '/api/data', { baseRevision: 0, state: first })).body, { revision: 1 });
  assert.deepEqual((await call('GET', '/api/data')).body.state, first);
  assert.equal((await call('GET', '/api/data?after=1')).status, 204);
  assert.equal((await call('GET', '/api/data?after=0')).status, 200);

  const stale = await call('PUT', '/api/data', { baseRevision: 0, state: withProduct(1, 'Other') });
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body.state, first);

  const [copy] = (await env.store.db.query('SELECT username, revision FROM account_daily_copies')).rows;
  assert.deepEqual({ ...copy }, { username: 'sutha', revision: 1 });
});

test('rejects records that are not valid or skip a revision', async () => {
  const { browser } = setup();
  const call = browser();
  await call('POST', '/api/login', { username: 'sutha', password: 'sutha-test-pass' });
  assert.equal((await call('PUT', '/api/data', { baseRevision: 0, state: { version: 1 } })).status, 400);
  assert.equal((await call('PUT', '/api/data', { baseRevision: 0, state: withProduct(5) })).status, 400);
  assert.equal((await call('PUT', '/api/data', { baseRevision: 0, state: withProduct(1) }, { type: 'text/plain' })).status, 400);
  assert.equal((await call('GET', '/api/data')).body.revision, 0);
  assert.equal((await call('GET', '/api/unknown')).status, 404);
});

test('records saved before accounts existed move to the first account only', async () => {
  const store = createPgliteStore();
  const legacy = withProduct(7, 'Old Shared Paint');
  await store.db.query('CREATE TABLE portal_data (id integer PRIMARY KEY CHECK (id = 1), revision integer NOT NULL, data text, updated_at timestamptz NOT NULL DEFAULT now())');
  await store.db.query('INSERT INTO portal_data (id, revision, data) VALUES (1, 7, $1)', [JSON.stringify(legacy)]);

  const { browser } = setup(store);
  const sutha = browser();
  const naz = browser();
  await sutha('POST', '/api/login', { username: 'sutha', password: 'sutha-test-pass' });
  await naz('POST', '/api/login', { username: 'naz', password: 'naz-test-pass' });
  assert.deepEqual((await sutha('GET', '/api/data')).body.state, legacy);
  assert.equal((await naz('GET', '/api/data')).body.state, null);
});

test('a new account starts once with the default paints, each account with its own copy', async () => {
  const { env, browser } = setup();
  env.paints = [['SILK GLAMOR', 50], ['LONG LIFE 10+2', 50], ['BISON', 20]];
  const naz = browser();
  const sat = browser();
  await naz('POST', '/api/login', { username: 'naz', password: 'naz-test-pass' });
  await sat('POST', '/api/login', { username: 'sat', password: 'sat-test-pass' });

  const first = (await naz('GET', '/api/data')).body;
  assert.equal(first.revision, 1);
  assert.deepEqual(first.state.products.map((paint) => [paint.name, paint.rate / 100, paint.archived]),
    [['SILK GLAMOR', 50, false], ['LONG LIFE 10+2', 50, false], ['BISON', 20, false]]);

  // Editing afterwards never brings the defaults back, and other accounts are unaffected.
  const edited = structuredClone(first.state);
  edited.products = edited.products.filter((paint) => paint.name !== 'BISON');
  edited.revision = 2;
  assert.equal((await naz('PUT', '/api/data', { baseRevision: 1, state: edited })).status, 200);
  assert.equal((await naz('GET', '/api/data')).body.state.products.length, 2);

  const satPaints = (await sat('GET', '/api/data')).body.state.products;
  assert.equal(satPaints.length, 3);
  assert.notEqual(satPaints[0].id, first.state.products[0].id);
});

test('records saved before accounts existed are kept as they are, without default paints', async () => {
  const store = createPgliteStore();
  const legacy = withProduct(4, 'Old Shared Paint');
  await store.db.query('CREATE TABLE portal_data (id integer PRIMARY KEY CHECK (id = 1), revision integer NOT NULL, data text, updated_at timestamptz NOT NULL DEFAULT now())');
  await store.db.query('INSERT INTO portal_data (id, revision, data) VALUES (1, 4, $1)', [JSON.stringify(legacy)]);
  const { env, browser } = setup(store);
  env.paints = [['SILK GLAMOR', 50]];
  const sutha = browser();
  await sutha('POST', '/api/login', { username: 'sutha', password: 'sutha-test-pass' });
  assert.deepEqual((await sutha('GET', '/api/data')).body.state, legacy);
});

test('the default paints match the shop list', async () => {
  const { DEFAULT_PAINTS } = await import('./default-paints.mjs');
  assert.equal(DEFAULT_PAINTS.length, 16);
  assert.deepEqual(DEFAULT_PAINTS.map(([, points]) => points), [50, 50, 50, 50, 50, 30, 30, 30, 30, 30, 30, 30, 20, 20, 20, 20]);
  const state = newState();
  for (const [name, rate] of DEFAULT_PAINTS) saveProduct(state, { name, rate: String(rate) });
  assert.equal(state.products.length, 16);
});

test('a restarted server reaches the database once, and a signed-out visit not at all', async () => {
  const first = createPgliteStore();
  const key = await first.sessionKey('sutha');
  const queries = [];
  const restarted = createPostgresStore(async (text, params = []) => {
    queries.push(text);
    return (await first.db.query(text, params)).rows;
  });
  const { browser } = setup(restarted);
  assert.equal((await browser()('GET', '/api/data')).status, 401);
  assert.equal(queries.length, 0);
  assert.equal(await restarted.sessionKey('sutha'), key);
  assert.equal(queries.length, 1);
});

test('a database set up by an earlier version is brought up to date once', async () => {
  const store = createPgliteStore();
  const legacy = withProduct(3, 'Old Shared Paint');
  // The shared-password version had the session key but no account tables.
  await store.db.query('CREATE TABLE settings (name text PRIMARY KEY, value text NOT NULL)');
  await store.db.query("INSERT INTO settings (name, value) VALUES ('session_key', 'older-key')");
  await store.db.query('CREATE TABLE portal_data (id integer PRIMARY KEY CHECK (id = 1), revision integer NOT NULL, data text, updated_at timestamptz NOT NULL DEFAULT now())');
  await store.db.query('INSERT INTO portal_data (id, revision, data) VALUES (1, 3, $1)', [JSON.stringify(legacy)]);
  assert.equal(await store.sessionKey('sutha'), 'older-key');
  assert.deepEqual((await store.load('sutha')).state, legacy);
});
