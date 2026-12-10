import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudRepository } from './cloud-repository.mjs';
import { handleApi } from './server/api.mjs';
import { createPgliteStore } from './server/pglite-store.mjs';
import { saveProduct, savePainter, createOrder, today } from './rewards.mjs';

const PASSWORD = 'paint-shop-2026';
const ACCOUNTS = JSON.stringify([
  { username: 'sutha', name: 'Sutha', shop: 'Sutha Traders', location: 'Udangudi', theme: 'navy', password: PASSWORD },
  { username: 'naz', name: 'NAZ', shop: 'KOLOR N SHINE', theme: 'teal', password: 'naz-test-pass' },
]);

// Each device is a browser with its own cookie, talking to one shared server.
function sharedServer() {
  const env = { store: createPgliteStore(), accounts: ACCOUNTS, paints: [] };
  return function device({ dropNextReply = false } = {}) {
    let cookie = '';
    let drop = dropNextReply;
    async function send(path, init) {
      const headers = new Headers(init.headers);
      if (cookie) headers.set('Cookie', cookie);
      const response = await handleApi(new Request(`https://rewards.example${path}`, { ...init, headers }), env);
      const setCookie = response.headers.get('Set-Cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      if (drop && init.method === 'PUT') {
        drop = false;
        throw new TypeError('Failed to fetch');
      }
      return response;
    }
    return { repository: createCloudRepository({ fetch: send }), dropNext: () => { drop = true; } };
  };
}

async function signedIn(device) {
  assert.equal(await device.repository.connect(), 'signed-out');
  await device.repository.signIn('sutha', PASSWORD);
  assert.equal(await device.repository.connect(), 'ready');
  return device.repository;
}

test('uses browser storage when the site has no records server', async () => {
  const notFound = async () => new Response('<h1>Not found</h1>', { status: 404, headers: { 'Content-Type': 'text/html' } });
  assert.equal(await createCloudRepository({ fetch: notFound }).connect(), 'local');
});

test('a wrong password shows the server message', async () => {
  const repository = sharedServer()().repository;
  await assert.rejects(repository.signIn('sutha', 'nope'), /name or password is not right/);
});

test('two devices saving at once keep both changes', async () => {
  const device = sharedServer();
  const counter = await signedIn(device());
  const phone = await signedIn(device());

  await counter.transact((draft) => saveProduct(draft, { name: 'Royale White', rate: '10' }));
  await phone.transact((draft) => saveProduct(draft, { name: 'Apex Blue', rate: '12' }));
  assert.deepEqual(phone.read().products.map((product) => product.name), ['Royale White', 'Apex Blue']);
  assert.equal(phone.read().revision, 2);

  assert.equal(await counter.refresh(), true);
  assert.equal(counter.read().products.length, 2);
  assert.equal(await counter.refresh(), false);
});

test('a duplicate name entered on another device is still rejected', async () => {
  const device = sharedServer();
  const counter = await signedIn(device());
  const phone = await signedIn(device());
  await counter.transact((draft) => saveProduct(draft, { name: 'Royale White', rate: '10' }));
  await assert.rejects(phone.transact((draft) => saveProduct(draft, { name: 'royale white', rate: '9' })), /already exists/);
  assert.equal(phone.read().products.length, 1);
});

test('saving an order again after a lost reply does not record it twice', async () => {
  const device = sharedServer();
  const shop = device();
  const repository = await signedIn(shop);
  const { result: productId } = await repository.transact((draft) => saveProduct(draft, { name: 'Royale White', rate: '10' }));
  const { result: painterId } = await repository.transact((draft) => savePainter(draft, { name: 'Ravi', phone: '9876543210', whatsapp: true }));
  const order = {
    id: crypto.randomUUID(), painterId, date: today(),
    lines: [{ productId, litres: '4', expectedRate: 1000, expectedName: 'Royale White' }],
  };

  shop.dropNext();
  await assert.rejects(repository.transact((draft) => createOrder(draft, order)), /Could not reach the server/);
  const retried = await repository.transact((draft) => createOrder(draft, order));
  assert.equal(retried.result.number, 'ST-00001');
  assert.equal(repository.read().orders.length, 1);
});

test('restoring a backup replaces the shared records unless they changed meanwhile', async () => {
  const device = sharedServer();
  const counter = await signedIn(device());
  const phone = await signedIn(device());
  await counter.transact((draft) => saveProduct(draft, { name: 'Royale White', rate: '10' }));
  const backup = structuredClone(counter.read());

  const opened = phone.snapshot();
  await counter.transact((draft) => saveProduct(draft, { name: 'Apex Blue', rate: '12' }));
  await assert.rejects(phone.restore(backup, opened), /Records changed/);

  const restored = await phone.restore(backup, phone.snapshot());
  assert.equal(restored.state.products.length, 1);
  assert.equal(restored.state.revision, 3);
  assert.equal(await counter.refresh(), true);
  assert.equal(counter.read().products.length, 1);
});

test('knows which account is signed in, and keeps accounts apart', async () => {
  const device = sharedServer();
  const sutha = await signedIn(device());
  assert.deepEqual(sutha.account(), { username: 'sutha', name: 'Sutha', shop: 'Sutha Traders', location: 'Udangudi', theme: 'navy' });
  await sutha.transact((draft) => saveProduct(draft, { name: 'Royale White', rate: '10' }));

  const naz = device().repository;
  await naz.signIn('NAZ', 'naz-test-pass');
  assert.equal(await naz.connect(), 'ready');
  assert.equal(naz.account().shop, 'KOLOR N SHINE');
  assert.equal(naz.read().products.length, 0);
});
