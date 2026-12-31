import test from 'node:test';
import assert from 'node:assert/strict';
import { vehicleCost, quote, tierOf, pointsFor } from '../src/pricing.js';
import { createStore, clean, seed, past, report } from '../src/store.js';
import { today, add } from '../src/dates.js';

const box = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

test('prices follow the Java classes', () => {
  assert.equal(vehicleCost('Car', 50, 7), 350); assert.equal(vehicleCost('Car', 50, 8), 360);
  assert.equal(vehicleCost('Truck', 80, 3), 290); assert.equal(vehicleCost('Motorcycle', 40, 10), 400);
  assert.throws(() => vehicleCost('Car', 50, 0));
});
test('tiers and points', () => {
  assert.deepEqual([499, 500, 999, 1000].map(tierOf), ['Bronze', 'Silver', 'Silver', 'Gold']); assert.equal(pointsFor(5), 50);
});
test('a quote adds up', () => {
  for (const type of ['Car', 'Truck', 'Motorcycle']) for (const days of [1, 7, 8, 30]) for (const points of [0, 500, 1000]) {
    const q = quote({ type, rate: 45, days, points, extras: ['cover', 'gps'] });
    assert.ok(Math.abs(q.lines.reduce((s, l) => s + l.amount, 0) - q.total) < 0.011);
  }
});
test('no double booking', () => {
  const s = createStore(box()), t = today();
  assert.equal(s.free('T004', t, add(t, 2)), false); assert.equal(s.free('T004', add(t, 3), add(t, 5)), true);
  const r = s.book({ vehicle: 'M001', from: t, to: add(t, 2), extras: ['cover', 'nonsense'] });
  assert.deepEqual(r.booking.extras, ['cover']); assert.ok(s.book({ vehicle: 'M001', from: add(t, 1), to: add(t, 3), extras: [] }).error);
  assert.ok(s.book({ vehicle: 'M001', from: add(t, -5), to: add(t, -3), extras: [] }).error);
});
test('a vehicle that is late stays taken today', () => {
  const s = createStore(box()), t = today(); assert.equal(s.free('M002', t, add(t, 1)), true);
  s.state.bookings.find((b) => b.vehicle === 'M002' && b.status === 'out').to = add(t, -1); assert.equal(s.free('M002', t, add(t, 1)), false);
});
test('marks made while a vehicle is out are new on return', () => {
  const s = createStore(box()), t = today(), { booking } = s.book({ vehicle: 'M001', from: t, to: add(t, 2), extras: [] });
  s.addMark('M001', { kind: 'Dent', p: [0, 1, 0], n: [0, 1, 0] }); s.handOver(booking.id);
  s.addMark('M001', { kind: 'Scratch', p: [0, 1, 0.5], n: [0, 1, 0] });
  const before = s.me().points, r = s.takeBack(booking.id); assert.equal(r.fresh, 1); assert.equal(s.me().points, before + 20);
  assert.equal(s.takeBack(booking.id), null);
});
test('damaged or hostile storage is rejected or trimmed', () => {
  assert.equal(clean({ v: 1 }), null); assert.equal(clean(null), null);
  const x = seed(); x.customers[0].name = 'A'.repeat(500); x.rates.C001 = '<img>'; x.bookings[0].vehicle = '__proto__'; x.marks.C001 = [{ kind: 'x' }];
  const c = clean(JSON.parse(JSON.stringify(x))); assert.equal(c.customers[0].name.length, 60); assert.deepEqual(c.rates, {}); assert.equal(c.bookings.length, x.bookings.length - 1); assert.equal(c.marks.C001, undefined);
});
test('past rentals never overlap and end before today', () => {
  const t = today(), p = past(t);
  for (const a of p) { assert.ok(a.from < a.to && a.to < t); for (const b of p) if (a !== b && a.vehicle === b.vehicle) assert.ok(a.to <= b.from || b.to <= a.from, `${a.id} ${b.id}`); }
  assert.equal(new Set(seed(t).bookings.map((b) => b.id)).size, seed(t).bookings.length);
});
test('the lines of every booking add up to its total', () => {
  for (const b of seed().bookings) assert.ok(Math.abs(b.lines.reduce((n, l) => n + l.amount, 0) - b.total) < 0.011);
});
test('data saved before the past was added gets it once', () => {
  const x = JSON.parse(JSON.stringify(seed())); x.bookings = x.bookings.filter((b) => b.status !== 'returned'); delete x.history;
  const c = clean(x), n = past().length; assert.equal(c.bookings.filter((b) => b.status === 'returned').length, n); assert.equal(clean(JSON.parse(JSON.stringify(c))).bookings.length, c.bookings.length);
});
test('the desk report counts days inside the window only', () => {
  const t = today(), v = [{ id: 'C001', name: 'x' }], b = (from, to, status, total) => ({ vehicle: 'C001', from: add(t, from), to: add(t, to), status, total });
  const r = report(v, [b(-95, -85, 'returned', 100), b(-10, -4, 'returned', 200), b(-2, 3, 'out', 50), b(5, 9, 'booked', 70)], t).rows[0];
  assert.equal(r.out, 5 + 6 + 2); assert.equal(r.taken, 300); assert.equal(r.rentals, 2);
});
