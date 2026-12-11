import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STORAGE_KEY, createRepository, parseBackup, saveProduct, setProductArchived, savePainter,
  createOrder, voidOrder, deleteOrder, painterBalance, whatsappDraft, balanceWhatsappDraft, normalizePhone,
} from './rewards.mjs';

function makeStorage() {
  const records = new Map();
  let rejectWrites = false;
  return {
    getItem: (key) => records.get(key) ?? null,
    setItem(key, value) {
      if (rejectWrites) throw new Error('Quota exceeded');
      records.set(key, value);
    },
    rejectWrites() { rejectWrites = true; },
  };
}

async function fixture(locks) {
  const storage = makeStorage();
  const repository = createRepository(storage, locks);
  const premium = await repository.transact((draft) => saveProduct(draft, { name: 'Premium interior', rate: '5' }));
  const economy = await repository.transact((draft) => saveProduct(draft, { name: 'Economy emulsion', rate: '3' }));
  const painter = await repository.transact((draft) => savePainter(draft, {
    name: 'Ravi Kumar', phone: '98765 43210', whatsapp: true,
  }));
  return { storage, repository, premiumId: premium.result, economyId: economy.result, painterId: painter.result };
}

function purchase({ painterId, premiumId, economyId }, id = 'order-1') {
  return {
    id, painterId, date: '2026-12-10',
    lines: [
      { productId: premiumId, litres: '2.5', expectedName: 'Premium interior', expectedRate: 500 },
      { productId: economyId, litres: '4', expectedName: 'Economy emulsion', expectedRate: 300 },
    ],
  };
}

test('saved orders keep exact fractional points and their original rate and product name', async () => {
  const f = await fixture();
  const { repository, storage, premiumId, painterId } = f;
  const order = await repository.transact((draft) => createOrder(draft, purchase(f)));
  assert.equal(order.result.number, 'ST-00001');
  assert.equal(order.result.points, 245000);
  await repository.transact((draft) => saveProduct(draft, { id: premiumId, name: 'Interior Paint', rate: '7.25' }));
  const reloaded = createRepository(storage).read();
  assert.equal(reloaded.orders[0].lines[0].rate, 500);
  assert.equal(reloaded.orders[0].lines[0].name, 'Premium interior');
  assert.equal(painterBalance(reloaded, painterId), 245000);
  const message = whatsappDraft(reloaded, reloaded.orders[0]);
  assert.match(message.text, /24\.5 reward points.*Sutha Traders.*ST-00001.*24\.5 points/);
  assert.equal(new URL(message.url).pathname, '/919876543210');
  assert.equal(new URL(message.url).searchParams.get('text'), message.text);
});

test('a stale or archived product cannot be silently used to award points', async () => {
  const f = await fixture();
  await f.repository.transact((draft) => saveProduct(draft, { id: f.premiumId, name: 'Premium interior', rate: '6' }));
  await assert.rejects(f.repository.transact((draft) => createOrder(draft, purchase(f))), /product changed/);
  await f.repository.transact((draft) => setProductArchived(draft, f.premiumId, true));
  await assert.rejects(f.repository.transact((draft) => createOrder(draft, purchase(f))), /unavailable/);
  assert.equal(f.repository.read().orders.length, 0);
});

test('a purchase date in the future is rejected', async () => {
  const f = await fixture();
  const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  await assert.rejects(f.repository.transact((draft) => createOrder(draft, { ...purchase(f), date: future })), /today or earlier/);
  assert.equal(f.repository.read().orders.length, 0);
});

test('retrying a saved order awards points once and voiding keeps its history', async () => {
  const f = await fixture();
  const { repository, painterId } = f;
  const inputs = purchase(f);
  const first = await repository.transact((draft) => createOrder(draft, inputs));
  const retry = await repository.transact((draft) => createOrder(draft, inputs));
  assert.equal(first.state.revision, retry.state.revision);
  assert.equal(retry.state.orders.length, 1);
  const voided = await repository.transact((draft) => voidOrder(draft, inputs.id, 'Incorrect litres'));
  assert.equal(voided.state.orders[0].voided.reason, 'Incorrect litres');
  assert.equal(voided.state.orders[0].points, 245000);
  assert.equal(painterBalance(voided.state, painterId), 0);
  assert.equal(whatsappDraft(voided.state, voided.result), null);
  await assert.rejects(repository.transact((draft) => voidOrder(draft, inputs.id, 'Retry')), /already voided/);
});

test('WhatsApp drafts are available only for painters who opted in, and use their current balance', async () => {
  const f = await fixture();
  const first = await f.repository.transact((draft) => createOrder(draft, purchase(f)));
  const second = await f.repository.transact((draft) => createOrder(draft, purchase(f, 'order-2')));
  assert.match(whatsappDraft(second.state, first.result).text, /now 49 points/);
  const optsOut = await f.repository.transact((draft) => savePainter(draft, {
    id: f.painterId, name: 'Ravi Kumar', phone: '+91-9876543210', whatsapp: false,
  }));
  assert.equal(whatsappDraft(optsOut.state, first.result), null);
  assert.match(whatsappDraft(second.state, first.result, 'KOLOR N SHINE').text, /purchase at KOLOR N SHINE on/);
});

test('a painter who opted in can be sent their points balance on WhatsApp from the painters list', async () => {
  const f = await fixture();
  const saved = await f.repository.transact((draft) => createOrder(draft, purchase(f)));
  const painter = saved.state.painters.find((entry) => entry.id === f.painterId);
  const message = balanceWhatsappDraft(saved.state, painter, 'KOLOR N SHINE');
  assert.equal(message.text, 'Hi Ravi Kumar, you have 24.5 reward points at KOLOR N SHINE. Thank you!');
  assert.equal(new URL(message.url).pathname, '/919876543210');
  assert.equal(new URL(message.url).searchParams.get('text'), message.text);
  const optsOut = await f.repository.transact((draft) => savePainter(draft, {
    id: f.painterId, name: 'Ravi Kumar', phone: '98765 43210', whatsapp: false,
  }));
  assert.equal(balanceWhatsappDraft(optsOut.state, optsOut.state.painters[0]), null);
});

test('normalized phones cannot create duplicate painters', async () => {
  const { repository } = await fixture();
  assert.equal(normalizePhone('09876543210'), '919876543210');
  await assert.rejects(repository.transact((draft) => savePainter(draft, {
    name: 'Same phone', phone: '+91 (98765) 43210', whatsapp: true,
  })), /already exists/);
});

test('restore validates point integrity and guards against replacing records changed after review', async () => {
  const f = await fixture();
  await f.repository.transact((draft) => createOrder(draft, purchase(f)));
  const snapshot = f.repository.snapshot();
  const backup = parseBackup(snapshot);
  const invalid = structuredClone(backup);
  invalid.orders[0].lines[0].points += 1;
  await assert.rejects(f.repository.restore(invalid, snapshot), /invalid line/);
  assert.equal(f.repository.snapshot(), snapshot);
  await f.repository.transact((draft) => createOrder(draft, purchase(f, 'order-2')));
  await assert.rejects(f.repository.restore(backup, snapshot), /records changed/i);
  const saved = await f.repository.restore(backup, f.repository.snapshot());
  assert.equal(saved.state.orders.length, 1);
  assert.equal(painterBalance(saved.state, f.painterId), 245000);
});

test('a backup can recover a damaged record, and a failed write preserves the original data', async () => {
  const { storage, repository } = await fixture();
  const backup = repository.read();
  storage.setItem(STORAGE_KEY, '{broken json');
  assert.throws(repository.read, /valid JSON/);
  await repository.restore(backup, repository.snapshot());
  assert.equal(repository.read().products.length, 2);
  const saved = repository.snapshot();
  storage.rejectWrites();
  await assert.rejects(repository.transact((draft) => saveProduct(draft, { name: 'Primer', rate: '2' })), /could not save/);
  assert.equal(repository.snapshot(), saved);
});

test('serialized writes from two tabs preserve both orders and their order numbers', async () => {
  let queue = Promise.resolve();
  const locks = {
    request(key, work) {
      assert.equal(key, STORAGE_KEY);
      const result = queue.then(work);
      queue = result.catch(() => {});
      return result;
    },
  };
  const f = await fixture(locks);
  const otherTab = createRepository(f.storage, locks);
  await Promise.all([
    f.repository.transact((draft) => createOrder(draft, purchase(f))),
    otherTab.transact((draft) => createOrder(draft, purchase(f, 'order-2'))),
  ]);
  const data = otherTab.read();
  assert.deepEqual(data.orders.map((order) => order.number), ['ST-00001', 'ST-00002']);
  assert.equal(painterBalance(data, f.painterId), 490000);
});

test('deleting an order removes it from storage completely and its number is never reused', async () => {
  const f = await fixture();
  const { repository, storage, painterId } = f;
  await repository.transact((draft) => createOrder(draft, purchase(f, 'order-1')));
  await repository.transact((draft) => createOrder(draft, purchase(f, 'order-2')));
  await repository.transact((draft) => createOrder(draft, purchase(f, 'order-3')));
  const deleted = await repository.transact((draft) => deleteOrder(draft, 'order-3'));
  assert.equal(deleted.result.number, 'ST-00003');
  assert.equal(storage.getItem(STORAGE_KEY).includes('order-3'), false, 'nothing of the order is left in storage');
  await repository.transact((draft) => deleteOrder(draft, 'order-1'));
  const next = await repository.transact((draft) => createOrder(draft, purchase(f, 'order-4')));
  assert.equal(next.result.number, 'ST-00004', 'a deleted number is not handed out again');
  const reloaded = createRepository(storage).read();
  assert.deepEqual(reloaded.orders.map((order) => order.number), ['ST-00002', 'ST-00004']);
  assert.equal(painterBalance(reloaded, painterId), 490000);
  await assert.rejects(repository.transact((draft) => deleteOrder(draft, 'order-1')), /could not be found/);
});

test('backups made before deletion existed still restore, and numbers continue after them', async () => {
  const f = await fixture();
  await f.repository.transact((draft) => createOrder(draft, purchase(f, 'order-1')));
  const legacy = parseBackup(f.repository.snapshot());
  delete legacy.lastOrderNumber;
  await f.repository.restore(legacy, f.repository.snapshot());
  const next = await f.repository.transact((draft) => createOrder(draft, purchase(f, 'order-2')));
  assert.equal(next.result.number, 'ST-00002');
});

test('a backup with duplicate or out-of-order numbers is rejected', async () => {
  const f = await fixture();
  await f.repository.transact((draft) => createOrder(draft, purchase(f, 'order-1')));
  await f.repository.transact((draft) => createOrder(draft, purchase(f, 'order-2')));
  const backup = parseBackup(f.repository.snapshot());
  backup.orders[1].number = 'ST-00001';
  assert.throws(() => parseBackup(JSON.stringify(backup)), /invalid order/);
  const behind = parseBackup(f.repository.snapshot());
  behind.lastOrderNumber = 1;
  assert.throws(() => parseBackup(JSON.stringify(behind)), /order number/);
});
