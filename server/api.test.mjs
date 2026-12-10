import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from './api.mjs';
import { createPgliteStore } from './pglite-store.mjs';
import { newState, saveProduct } from '../rewards.mjs';

const PASSWORD = 'paint-shop-2026';

function setup() {
  const env = { store: createPgliteStore(), password: PASSWORD };
  let cookie = '';
  async function call(method, path, body, { now, ip = '203.0.113.7', type = 'application/json' } = {}) {
    const headers = { 'CF-Connecting-IP': ip };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = type;
    const request = new Request(`https://rewards.example${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const response = await handleApi(request, env, now);
    const setCookie = response.headers.get('Set-Cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null, setCookie };
  }
  return { env, call, forget: () => { cookie = ''; } };
}

function withProduct(revision, name = 'Royale White') {
  const state = newState();
  saveProduct(state, { name, rate: '10' });
  state.revision = revision;
  return state;
}

test('reports a missing database binding or password instead of falling back', async () => {
  const response = await handleApi(new Request('https://rewards.example/api/data'), { store: createPgliteStore() });
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /DATABASE_URL and STAFF_PASSWORD/);
});

test('records need the staff password', async () => {
  const { call } = setup();
  assert.equal((await call('GET', '/api/data')).status, 401);
  assert.equal((await call('POST', '/api/login', { password: 'wrong' })).status, 401);
  assert.equal((await call('GET', '/api/data')).status, 401);

  const signedIn = await call('POST', '/api/login', { password: PASSWORD });
  assert.equal(signedIn.status, 204);
  assert.match(signedIn.setCookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.deepEqual((await call('GET', '/api/data')).body, { revision: 0, state: null });

  assert.equal((await call('POST', '/api/logout', {})).status, 204);
  assert.equal((await call('GET', '/api/data')).status, 401);
});

test('blocks password guessing after ten wrong tries for fifteen minutes', async () => {
  const { call } = setup();
  const now = Date.parse('2026-12-10T10:00:00Z');
  for (let index = 0; index < 10; index += 1) {
    assert.equal((await call('POST', '/api/login', { password: `guess-${index}` }, { now })).status, 401);
  }
  assert.equal((await call('POST', '/api/login', { password: PASSWORD }, { now })).status, 429);
  assert.equal((await call('POST', '/api/login', { password: PASSWORD }, { now, ip: '198.51.100.2' })).status, 204);
  assert.equal((await call('POST', '/api/login', { password: PASSWORD }, { now: now + 16 * 60 * 1000 })).status, 204);
});

test('sessions end when they expire or when the staff password changes', async () => {
  const { env, call } = setup();
  const now = Date.parse('2026-12-10T10:00:00Z');
  await call('POST', '/api/login', { password: PASSWORD }, { now });
  assert.equal((await call('GET', '/api/data', undefined, { now: now + 29 * 86400000 })).status, 200);
  assert.equal((await call('GET', '/api/data', undefined, { now: now + 31 * 86400000 })).status, 401);

  await call('POST', '/api/login', { password: PASSWORD }, { now });
  env.password = 'a-new-password';
  assert.equal((await call('GET', '/api/data', undefined, { now })).status, 401);
});

test('saves records only on top of the latest revision', async () => {
  const { env, call } = setup();
  await call('POST', '/api/login', { password: PASSWORD });

  const first = withProduct(1);
  assert.deepEqual((await call('PUT', '/api/data', { baseRevision: 0, state: first })).body, { revision: 1 });
  assert.deepEqual((await call('GET', '/api/data')).body, { revision: 1, state: first });
  assert.equal((await call('GET', '/api/data?after=1')).status, 204);
  assert.equal((await call('GET', '/api/data?after=0')).status, 200);

  const stale = await call('PUT', '/api/data', { baseRevision: 0, state: withProduct(1, 'Other') });
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body.state, first);

  const [day] = (await env.store.db.query('SELECT day, revision FROM daily_copies')).rows;
  assert.equal(day.revision, 1);
});

test('rejects records that are not valid or skip a revision', async () => {
  const { call } = setup();
  await call('POST', '/api/login', { password: PASSWORD });
  assert.equal((await call('PUT', '/api/data', { baseRevision: 0, state: { version: 1 } })).status, 400);
  assert.equal((await call('PUT', '/api/data', { baseRevision: 0, state: withProduct(5) })).status, 400);
  assert.equal((await call('PUT', '/api/data', { baseRevision: 0, state: withProduct(1) }, { type: 'text/plain' })).status, 400);
  assert.equal((await call('GET', '/api/data')).body.revision, 0);
  assert.equal((await call('GET', '/api/unknown')).status, 404);
});
