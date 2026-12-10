// Keeps the signed-in account's records on the server (server/api.mjs) instead of in this browser.
// It offers the same read/snapshot/transact/restore methods as createRepository in rewards.mjs.
import { newState, validateBackup } from './rewards.mjs';

const LOCK = 'sutha-traders-cloud';
const MAX_ATTEMPTS = 5;
const OFFLINE = 'Could not reach the server. Check the internet connection and try again.';
const RESTORE_CHANGED = 'Records changed while this backup was open. Select the file again before restoring.';

export class SignedOutError extends Error {
  constructor() {
    super('You were signed out. Sign in again to keep working.');
    this.signedOut = true;
  }
}

function expectOk(response) {
  if (response.status >= 200 && response.status < 300) return;
  throw new Error(response.data?.error || 'The server could not complete this request. Try again.');
}

export function createCloudRepository({ fetch: send, locks }) {
  let current = newState();
  let account = null;
  const exclusive = (work) => (locks ? locks.request(LOCK, work) : work());

  async function call(method, path, body) {
    let response;
    try {
      response = await send(path, {
        method,
        cache: 'no-store',
        credentials: 'same-origin',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error(OFFLINE);
    }
    const isJson = (response.headers.get('Content-Type') || '').includes('application/json');
    const data = isJson ? await response.json().catch(() => null) : null;
    if (response.status === 401 && path.startsWith('/api/data')) throw new SignedOutError();
    return { status: response.status, data, isJson };
  }

  function accept(data) {
    current = data?.state ? validateBackup(data.state) : newState();
    if (data?.account) account = data.account;
  }

  return {
    read: () => current,
    // The signed-in account: { username, name, shop, location, theme }.
    account: () => account,
    snapshot: () => JSON.stringify(current),

    // 'local' when this site has no records server (the shop-computer launchers), else 'signed-out' or 'ready'.
    async connect() {
      let response;
      try {
        response = await call('GET', '/api/data');
      } catch (error) {
        if (error.signedOut) return 'signed-out';
        throw error;
      }
      if (response.status === 404 || !response.isJson) return 'local';
      expectOk(response);
      accept(response.data);
      return 'ready';
    },

    async signIn(username, password) {
      const response = await call('POST', '/api/login', { username, password });
      expectOk(response);
    },

    async signOut() {
      await call('POST', '/api/logout', {});
    },

    load() {
      return exclusive(async () => {
        const response = await call('GET', '/api/data');
        expectOk(response);
        accept(response.data);
        return current;
      });
    },

    // Fetches the records only when another device changed them. Returns true when they changed.
    refresh() {
      return exclusive(async () => {
        const response = await call('GET', `/api/data?after=${current.revision}`);
        if (response.status === 204) return false;
        expectOk(response);
        const before = current.revision;
        accept(response.data);
        return current.revision !== before;
      });
    },

    transact(change) {
      return exclusive(async () => {
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
          const previous = current;
          const draft = structuredClone(previous);
          const { result, unchanged } = change(draft);
          if (unchanged) return { state: previous, result };
          draft.revision = previous.revision + 1;
          validateBackup(draft);
          const response = await call('PUT', '/api/data', { baseRevision: previous.revision, state: draft });
          if (response.status === 409) {
            // Another device saved first: apply this change again to the newer records.
            accept(response.data);
            continue;
          }
          expectOk(response);
          current = draft;
          return { state: draft, result };
        }
        throw new Error('The records keep changing on another device. Try saving again.');
      });
    },

    restore(backup, expectedSnapshot) {
      return exclusive(async () => {
        if (JSON.stringify(current) !== expectedSnapshot) throw new Error(RESTORE_CHANGED);
        const state = structuredClone(validateBackup(backup));
        state.revision = current.revision + 1;
        const response = await call('PUT', '/api/data', { baseRevision: current.revision, state });
        if (response.status === 409) {
          accept(response.data);
          throw new Error(RESTORE_CHANGED);
        }
        expectOk(response);
        current = state;
        return { state };
      });
    },
  };
}
