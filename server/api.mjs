// The shared-records server: staff sign-in, and loading and saving the records.
// server/worker.mjs runs it on Cloudflare with Neon; server/preview.mjs runs it locally with PGlite.
import { validateBackup } from '../rewards.mjs';

const COOKIE = 'sutha_session';
const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 30;
const MAX_FAILURES = 10;
const FAILURE_WINDOW = 15 * 60 * 1000;
const KEEP_DAILY_COPIES = 30;
// Far above what one shop records in years; it keeps each save within Neon's limits for one query.
export const MAX_RECORD_BYTES = 8_000_000;

const encoder = new TextEncoder();

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

function empty(status, headers = {}) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

function sameBytes(first, second) {
  if (first.length !== second.length) return false;
  let difference = 0;
  for (let index = 0; index < first.length; index += 1) difference |= first[index] ^ second[index];
  return difference === 0;
}

function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Sessions are signed with the staff password, so changing it signs every device out.
async function sessionToken(secret, expires) {
  return `${expires}.${base64Url(await hmac(secret, `session:${expires}`))}`;
}

function readCookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return '';
}

async function isSignedIn(request, secret, now) {
  const token = readCookie(request, COOKIE);
  const expires = Number(token.split('.')[0]);
  if (!Number.isSafeInteger(expires) || expires <= now) return false;
  return sameBytes(encoder.encode(token), encoder.encode(await sessionToken(secret, expires)));
}

// Only JSON bodies are read. A form on another website cannot send one, which blocks cross-site requests.
async function readJson(request) {
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return undefined;
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

function indiaDate(time) {
  return new Date(time + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function signIn(request, store, password, secret, now, ip) {
  if (await store.failures(ip, now - FAILURE_WINDOW) >= MAX_FAILURES) {
    return json(429, { error: 'Too many wrong passwords. Wait 15 minutes, then try again.' });
  }
  const body = await readJson(request);
  const given = typeof body?.password === 'string' ? body.password : '';
  if (!sameBytes(await hmac(secret, `password:${given}`), await hmac(secret, `password:${password}`))) {
    await store.addFailure(ip, now, now - DAY);
    return json(401, { error: 'That password is not right. Check it and try again.' });
  }
  await store.clearFailures(ip);
  const expires = now + SESSION_DAYS * DAY;
  const cookie = `${COOKIE}=${await sessionToken(secret, expires)}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * DAY / 1000}`;
  return empty(204, { 'Set-Cookie': cookie });
}

async function saveRecords(request, store, now) {
  const body = await readJson(request);
  const baseRevision = body?.baseRevision;
  const state = body?.state;
  if (!Number.isSafeInteger(baseRevision)) return json(400, { error: 'This change could not be read. Reload the page and try again.' });
  try {
    validateBackup(state);
  } catch (error) {
    return json(400, { error: error.message });
  }
  if (state.revision !== baseRevision + 1) return json(400, { error: 'This change does not follow the saved records. Reload the page and try again.' });
  const text = JSON.stringify(state);
  if (encoder.encode(text).length > MAX_RECORD_BYTES) {
    return json(413, { error: 'The records are too large to save online. Download a backup and ask for help.' });
  }
  const saved = await store.save(baseRevision, text, state.revision, indiaDate(now), indiaDate(now - KEEP_DAILY_COPIES * DAY));
  if (!saved) return json(409, { error: 'The records were changed on another device.', ...await store.load() });
  return json(200, { revision: state.revision });
}

// `store` comes from createPostgresStore in server/store.mjs. `password` is the shared staff password.
// `ip` is the visitor's address as the host reports it; wrong passwords are counted per address.
export async function handleApi(request, { store, password, ip = 'unknown' }, now = Date.now()) {
  if (!store || !password) {
    return json(500, { error: 'The online records are not set up yet. Add the DATABASE_URL and STAFF_PASSWORD secrets in Cloudflare.' });
  }
  try {
    const secret = `${await store.sessionKey()}:${password}`;
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    if (route === 'POST /api/login') return await signIn(request, store, password, secret, now, ip);
    if (route === 'POST /api/logout') return empty(204, { 'Set-Cookie': `${COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
    if (url.pathname !== '/api/data') return json(404, { error: 'Not found.' });
    if (!await isSignedIn(request, secret, now)) return json(401, { error: 'Sign in to continue.' });
    if (request.method === 'GET') {
      const after = url.searchParams.get('after');
      if (after !== null && String(await store.revision()) === after) return empty(204);
      return json(200, await store.load());
    }
    if (request.method === 'PUT') return await saveRecords(request, store, now);
    return json(405, { error: 'Not allowed.' });
  } catch {
    return json(500, { error: 'The server could not complete this request. Try again.' });
  }
}
