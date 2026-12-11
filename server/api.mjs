// The online records server: staff accounts, sign-in, and loading and saving each account's own records.
// server/worker.mjs runs it on Cloudflare with Neon; server/preview.mjs runs it locally with PGlite.
import { newState, saveProduct, validateBackup } from '../rewards.mjs';
import { DEFAULT_PAINTS } from './default-paints.mjs';

const COOKIE = 'sutha_session';
const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 30;
const MAX_FAILURES = 10;
const FAILURE_WINDOW = 15 * 60 * 1000;
const KEEP_DAILY_COPIES = 30;
export const THEMES = ['navy', 'teal', 'plum'];
const MIN_PASSWORD = 8;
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

// Sessions are signed with the account's password, so changing it signs only that account out.
async function sessionToken(secret, username, expires) {
  return `${username}.${expires}.${base64Url(await hmac(secret, `session:${username}:${expires}`))}`;
}

const secretFor = (key, account) => `${key}:${account.username}:${account.password}`;

function readCookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return '';
}

// Resolves to the signed-in account, or null.
async function signedInAccount(request, accounts, key, now) {
  const token = readCookie(request, COOKIE);
  const [username, expiresText] = token.split('.');
  const account = accounts.find((entry) => entry.username === username);
  const expires = Number(expiresText);
  if (!account || !Number.isSafeInteger(expires) || expires <= now) return null;
  const expected = await sessionToken(secretFor(key, account), username, expires);
  return sameBytes(encoder.encode(token), encoder.encode(expected)) ? account : null;
}

// STAFF_ACCOUNTS is a JSON list:
// [{"username":"sutha","name":"Sutha","shop":"Sutha Traders","location":"Udangudi","theme":"navy","password":"…"}, …].
// name, shop, location, and theme are optional.
// Returns the accounts, or a message naming the problem (never a password).
export function parseAccounts(text) {
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return 'STAFF_ACCOUNTS is not valid JSON. Check the quotes, commas, and brackets.';
  }
  if (!Array.isArray(list) || !list.length) return 'STAFF_ACCOUNTS must be a list with at least one account.';
  const accounts = [];
  for (const [index, entry] of list.entries()) {
    const where = `Account ${index + 1} in STAFF_ACCOUNTS`;
    const username = typeof entry?.username === 'string' ? entry.username.trim().toLowerCase() : '';
    if (!/^[a-z0-9_-]{2,30}$/.test(username)) return `${where} needs a username of 2 to 30 letters, digits, - or _.`;
    if (accounts.some((account) => account.username === username)) return `${where} repeats the username "${username}".`;
    if (typeof entry.password !== 'string' || entry.password.length < MIN_PASSWORD) return `${where} (${username}) needs a password of at least ${MIN_PASSWORD} characters.`;
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : username;
    const shop = typeof entry.shop === 'string' && entry.shop.trim() ? entry.shop.trim() : 'Sutha Traders';
    const location = typeof entry.location === 'string' ? entry.location.trim().slice(0, 40) : '';
    const theme = THEMES.includes(entry.theme) ? entry.theme : THEMES[index % THEMES.length];
    accounts.push({ username, name, shop, location, theme, password: entry.password });
  }
  return accounts;
}

const publicAccount = ({ username, name, shop, location, theme }) => ({ username, name, shop, location, theme });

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

async function signIn(request, store, accounts, key, now, ip) {
  if (await store.failures(ip, now - FAILURE_WINDOW) >= MAX_FAILURES) {
    return json(429, { error: 'Too many wrong tries. Wait 15 minutes, then try again.' });
  }
  const body = await readJson(request);
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const given = typeof body?.password === 'string' ? body.password : '';
  const account = accounts.find((entry) => entry.username === username);
  // An unknown name is checked against a stand-in, so it takes as long as a wrong password.
  const expected = account ? account.password : `no account:${key}`;
  const right = sameBytes(await hmac(key, `password:${given}`), await hmac(key, `password:${expected}`));
  if (!account || !right) {
    await store.addFailure(ip, now, now - DAY);
    return json(401, { error: 'That name or password is not right. Check both and try again.' });
  }
  await store.clearFailures(ip);
  const expires = now + SESSION_DAYS * DAY;
  const token = await sessionToken(secretFor(key, account), account.username, expires);
  const cookie = `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * DAY / 1000}`;
  return empty(204, { 'Set-Cookie': cookie });
}

async function saveRecords(request, store, account, now) {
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
  const saved = await store.save(account.username, baseRevision, text, state.revision, indiaDate(now), indiaDate(now - KEEP_DAILY_COPIES * DAY));
  if (!saved) return json(409, { error: 'The records were changed on another device.', ...await store.load(account.username) });
  return json(200, { revision: state.revision });
}

// A brand-new account (nothing ever saved) starts with the default paints, saved once as revision 1.
async function recordsFor(store, account, paints, now) {
  const saved = await store.load(account.username);
  if (saved.revision !== 0 || saved.state || !paints.length) return saved;
  const state = newState();
  for (const [name, rate] of paints) saveProduct(state, { name, rate: String(rate) });
  state.revision = 1;
  const stored = await store.save(account.username, 0, JSON.stringify(state), 1, indiaDate(now), indiaDate(now - KEEP_DAILY_COPIES * DAY));
  // Another device may have started this account at the same moment; then use what it saved.
  return stored ? { revision: 1, state } : store.load(account.username);
}

// `store` comes from createPostgresStore in server/store.mjs. `accounts` is the STAFF_ACCOUNTS text.
// `ip` is the visitor's address as the host reports it; wrong tries are counted per address.
// `paints` are the paints a new account starts with.
export async function handleApi(request, { store, accounts: accountsText, ip = 'unknown', paints = DEFAULT_PAINTS }, now = Date.now()) {
  if (!store || !accountsText) {
    return json(500, { error: 'The online records are not set up yet. Add the DATABASE_URL and STAFF_ACCOUNTS secrets in Cloudflare.' });
  }
  const accounts = parseAccounts(accountsText);
  if (typeof accounts === 'string') return json(500, { error: accounts });
  // Without a session cookie there is nothing to check, so answer before reaching the database.
  if (new URL(request.url).pathname === '/api/data' && !readCookie(request, COOKIE)) return json(401, { error: 'Sign in to continue.' });
  try {
    // Records saved before accounts existed belong to the first account.
    const key = await store.sessionKey(accounts[0].username);
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    if (route === 'POST /api/login') return await signIn(request, store, accounts, key, now, ip);
    if (route === 'POST /api/logout') return empty(204, { 'Set-Cookie': `${COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
    if (url.pathname !== '/api/data') return json(404, { error: 'Not found.' });
    const account = await signedInAccount(request, accounts, key, now);
    if (!account) return json(401, { error: 'Sign in to continue.' });
    if (request.method === 'GET') {
      const after = url.searchParams.get('after');
      if (after !== null && String(await store.revision(account.username)) === after) return empty(204);
      return json(200, { ...await recordsFor(store, account, paints, now), account: publicAccount(account) });
    }
    if (request.method === 'PUT') return await saveRecords(request, store, account, now);
    return json(405, { error: 'Not allowed.' });
  } catch (error) {
    // Shown in Cloudflare under Workers > sutha-traders > Observability > Logs.
    console.error(`${request.method} ${new URL(request.url).pathname} failed:`, error?.stack || error);
    return json(500, { error: 'The server could not complete this request. Try again.' });
  }
}
