import assert from 'node:assert/strict';
import test from 'node:test';
import {
  splitNameAndPhone, matchPainters, matchPaints, addLitres, painterSummaries, formatLastPurchase, formatPhone,
} from './order-helpers.mjs';

const painters = [
  { id: 'p1', name: 'Ravi Kumar', phone: '919876543210', whatsapp: true },
  { id: 'p2', name: 'Suresh M', phone: '919123456789', whatsapp: false },
  { id: 'p3', name: 'Anbu Selvan', phone: '919000011111', whatsapp: true },
];

const ids = (list) => list.map((entry) => entry.id);

test('a mixed search splits into a name part and a phone part', () => {
  assert.deepEqual(splitNameAndPhone('Ravi 98765 43210'), { name: 'Ravi', phone: '98765 43210', digits: '9876543210' });
  assert.deepEqual(splitNameAndPhone('  +91 (98765) 43210 '), { name: '', phone: '+91 (98765) 43210', digits: '919876543210' });
  assert.deepEqual(splitNameAndPhone('Anbu Selvan'), { name: 'Anbu Selvan', phone: '', digits: '' });
  assert.deepEqual(splitNameAndPhone(''), { name: '', phone: '', digits: '' });
});

test('painters match by name, by phone digits, or by both', () => {
  assert.deepEqual(ids(matchPainters(painters, '')), ['p3', 'p1', 'p2'], 'empty search lists everyone by name');
  assert.deepEqual(ids(matchPainters(painters, 'ravi')), ['p1']);
  assert.deepEqual(ids(matchPainters(painters, '98765')), ['p1']);
  assert.deepEqual(ids(matchPainters(painters, '098765 43210')), ['p1'], 'a leading 0 is ignored');
  assert.deepEqual(ids(matchPainters(painters, 'Ravi 98765 43210')), ['p1']);
  assert.deepEqual(ids(matchPainters(painters, 'Suresh 98765')), [], 'name and phone must both match');
  assert.deepEqual(ids(matchPainters(painters, '9')), ['p3', 'p1', 'p2'], 'fewer than 3 digits does not filter');
});

test('paint search lists only paints in use, by name', () => {
  const products = [
    { id: 'a', name: 'Weather Coat', rate: 600, archived: false },
    { id: 'b', name: 'Premium Interior', rate: 500, archived: false },
    { id: 'c', name: 'Weatherproof Exterior', rate: 700, archived: true },
  ];
  assert.deepEqual(ids(matchPaints(products, '')), ['b', 'a']);
  assert.deepEqual(ids(matchPaints(products, 'WEA')), ['a']);
  assert.deepEqual(ids(matchPaints(products, 'gloss')), []);
});

test('quick litre buttons add exactly and respect the limit', () => {
  assert.equal(addLitres('', 4), '4');
  assert.equal(addLitres(addLitres('', 4), 4), '8');
  assert.equal(addLitres('2.5', 1), '3.5');
  assert.equal(addLitres('0.1', 0.2), '0.3', 'no floating-point drift');
  assert.equal(addLitres('abc', 10), '10', 'invalid text is replaced');
  assert.equal(addLitres('9990', 10), null, 'above 9,999.99 is refused');
  assert.equal(addLitres('9979.99', 20), '9999.99');
});

function order(id, painterId, date, points, voided = null) {
  return { id, painterId, date, points, voided };
}

test('painter summaries exclude cancelled orders and sort by total points', () => {
  const data = {
    painters: [...painters, { id: 'p4', name: 'Karthik R', phone: '919555512345', whatsapp: false }],
    orders: [
      order('o1', 'p1', '2026-11-30', 100000),
      order('o2', 'p1', '2026-12-01', 50000),
      order('o3', 'p2', '2026-12-10', 150000),
      order('o4', 'p2', '2026-12-09', 900000, { at: '2026-12-09T10:00:00.000Z', reason: 'Wrong painter' }),
      order('o5', 'p3', '2026-12-05', 0),
    ],
  };
  const summaries = painterSummaries(data, '2026-12-10');
  assert.deepEqual(ids(summaries.map((entry) => ({ id: entry.painterId }))), ['p1', 'p2', 'p3', 'p4'],
    'ties broken by name; painters with purchases before those without');
  assert.deepEqual(summaries[0], {
    painterId: 'p1', name: 'Ravi Kumar', phone: '919876543210',
    total: 150000, thisMonth: 50000, orders: 2, lastPurchase: '2026-12-01',
  });
  assert.equal(summaries[1].total, 150000);
  assert.equal(summaries[1].orders, 1, 'cancelled order not counted');
  assert.equal(summaries[1].lastPurchase, '2026-12-10');
  assert.equal(summaries[2].orders, 1, 'a zero-point order still counts as a purchase');
  assert.deepEqual([summaries[3].total, summaries[3].orders, summaries[3].lastPurchase], [0, 0, null]);
});

test('last purchase reads as today, yesterday, a date, or none', () => {
  assert.equal(formatLastPurchase('2026-12-10', '2026-12-10'), 'Today');
  assert.equal(formatLastPurchase('2026-12-09', '2026-12-10'), 'Yesterday');
  assert.equal(formatLastPurchase('2026-11-30', '2026-12-01'), 'Yesterday');
  assert.equal(formatLastPurchase('2026-12-08', '2026-12-10'), '8 Dec 2026');
  assert.equal(formatLastPurchase(null, '2026-12-10'), 'No purchases yet');
});

test('phone numbers are shown in a readable form', () => {
  assert.equal(formatPhone('919876543210'), '+91 98765 43210');
  assert.equal(formatPhone('447911123456'), '+447911123456', 'other countries are shown as stored');
});
