import { FLEET, byId } from './fleet.js';
import { quote, pointsFor, EXTRAS } from './pricing.js';
import { today, add, between, isDate } from './dates.js';

const KEY = 'apexdrive.v2';
export const MARKS = ['Scratch', 'Dent', 'Chip', 'Crack'];
const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '');

export function seed(t = today()) {
  const customers = [
    { id: 'K1', name: 'Ama Mensah', points: 480 },
    { id: 'K2', name: 'Kojo Asante', points: 620 },
    { id: 'K3', name: 'Efua Boateng', points: 1140 },
    { id: 'K4', name: 'Yaw Darko', points: 90 },
  ];
  const b = (id, vehicle, customer, from, to, status, extras = []) => {
    const v = byId(vehicle), days = to - from;
    return { id, vehicle, customer, from: add(t, from), to: add(t, to), status, extras, total: quote({ type: v.type, rate: v.rate, days, extras }).total, marksOut: null, marksIn: null };
  };
  return {
    v: 2, me: 'K1', rates: {}, off: {}, nextId: 1049,
    customers,
    bookings: [
      b(1041, 'T004', 'K2', -2, 3, 'out', ['cover']), b(1042, 'M002', 'K4', -3, 0, 'out'), b(1043, 'C002', 'K3', 2, 6, 'booked', ['cover', 'gps']),
      b(1044, 'T001', 'K2', 5, 13, 'booked', ['cover']), b(1045, 'T002', 'K4', 8, 10, 'booked'), b(1046, 'C001', 'K3', 10, 19, 'booked'), b(1047, 'T003', 'K4', 14, 17, 'booked'),
      b(1048, 'C001', 'K1', 0, 3, 'booked', ['cover']),
    ],
    marks: {
      T002: [{ kind: 'Dent', p: [0.02, 0.52, -2.42], n: [0, 0, -1], since: add(t, -40) }],
      T004: [{ kind: 'Scratch', p: [1.06, 1.62, -0.6], n: [1, 0, 0], since: add(t, -21) }],
    },
  };
}

// Whatever is in the browser's storage is checked before use.
export function clean(raw) {
  if (!raw || raw.v !== 2 || !Array.isArray(raw.customers) || !Array.isArray(raw.bookings)) return null;
  const num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi;
  const mark = (m) => m && MARKS.includes(m.kind) && [m.p, m.n].every((a) => Array.isArray(a) && a.length === 3 && a.every((x) => num(x, -9, 9))) && isDate(m.since);
  const list = (a) => (Array.isArray(a) ? a.filter(mark).slice(0, 60) : null);
  const customers = raw.customers.filter((c) => c && typeof c.id === 'string' && text(c.name, 60) && num(c.points, 0, 1e6)).map((c) => ({ id: c.id.slice(0, 12), name: text(c.name, 60), points: Math.floor(c.points) })).slice(0, 200);
  if (!customers.length) return null;
  const has = new Set(customers.map((c) => c.id));
  const bookings = raw.bookings.filter((b) => b && Number.isInteger(b.id) && byId(b.vehicle) && has.has(b.customer) && isDate(b.from) && isDate(b.to) && between(b.from, b.to) > 0 && ['booked', 'out', 'returned'].includes(b.status) && num(b.total, 0, 1e7))
    .map((b) => ({ id: b.id, vehicle: b.vehicle, customer: b.customer, from: b.from, to: b.to, status: b.status, total: b.total, extras: (Array.isArray(b.extras) ? b.extras : []).filter((k) => Object.hasOwn(EXTRAS, k)), marksOut: list(b.marksOut), marksIn: list(b.marksIn) })).slice(0, 500);
  const rates = {}, off = {}, marks = {};
  for (const v of FLEET) {
    if (num(raw.rates?.[v.id], 1, 5000)) rates[v.id] = raw.rates[v.id];
    if (raw.off?.[v.id] === true) off[v.id] = true;
    const m = list(raw.marks?.[v.id]); if (m?.length) marks[v.id] = m;
  }
  return { v: 2, me: has.has(raw.me) ? raw.me : customers[0].id, rates, off, marks, customers, bookings, nextId: Math.max(1048, ...bookings.map((b) => b.id + 1)) };
}

export function createStore(storage) {
  let s = null; const subs = new Set();
  try { s = clean(JSON.parse(storage.getItem(KEY))); } catch { /* start fresh */ }
  if (!s) s = seed();
  const save = () => { try { storage.setItem(KEY, JSON.stringify(s)); } catch { /* storage is off: keep going in memory */ } subs.forEach((f) => f()); };
  const api = {
    get state() { return s; }, subscribe: (f) => subs.add(f),
    vehicles: () => FLEET.map((v) => ({ ...v, rate: s.rates[v.id] ?? v.rate, off: !!s.off[v.id] })),
    vehicle: (id) => api.vehicles().find((v) => v.id === id),
    customer: (id) => s.customers.find((c) => c.id === id), me: () => api.customer(s.me),
    booking: (id) => s.bookings.find((b) => b.id === id),
    marks: (id) => s.marks[id] || [],
    clash: (id, from, to) => s.bookings.filter((b) => b.vehicle === id && b.status !== 'returned' && b.from < to && from < (b.status === 'out' && b.to < today() ? add(today(), 1) : b.to)).sort((a, b) => (a.from < b.from ? -1 : 1))[0] || null,
    free: (id, from, to) => !s.off[id] && !api.clash(id, from, to),
    nextFree(id, from, days) { for (let i = 0, d = from; i < 120; i++, d = add(d, 1)) if (!api.clash(id, d, add(d, days))) return d; return null; },
    setMe(id) { if (api.customer(id)) { s.me = id; save(); } },
    book({ vehicle, from, to, extras }) {
      const v = api.vehicle(vehicle), days = isDate(from) && isDate(to) ? between(from, to) : 0;
      if (!v || days < 1 || days > 60 || from < today()) return { error: 'Choose a return date after the pick-up date, up to 60 days.' };
      if (!api.free(vehicle, from, to)) return { error: 'That vehicle is taken on those dates.' };
      const q = quote({ type: v.type, rate: v.rate, days, extras, points: api.me().points });
      const b = { id: s.nextId++, vehicle, customer: s.me, from, to, status: 'booked', extras: q.lines && extras.filter((k) => Object.hasOwn(EXTRAS, k)), total: q.total, marksOut: null, marksIn: null };
      s.bookings.push(b); save(); return { booking: b };
    },
    cancel(id) { const b = api.booking(id); if (b?.status === 'booked') { s.bookings = s.bookings.filter((x) => x !== b); save(); } },
    addMark(vehicle, m) { (s.marks[vehicle] ||= []).push({ kind: m.kind, p: m.p.map((x) => +x.toFixed(3)), n: m.n.map((x) => +x.toFixed(2)), since: today() }); save(); },
    removeMark(vehicle, i) { s.marks[vehicle]?.splice(i, 1); save(); },
    handOver(id) { const b = api.booking(id); if (b?.status !== 'booked') return; b.status = 'out'; b.marksOut = structuredClone(api.marks(b.vehicle)); save(); },
    takeBack(id) {
      const b = api.booking(id); if (b?.status !== 'out') return null;
      const c = api.customer(b.customer), pts = pointsFor(between(b.from, b.to));
      b.status = 'returned'; b.marksIn = structuredClone(api.marks(b.vehicle)); c.points += pts; save();
      return { points: pts, fresh: api.fresh(b).length };
    },
    fresh: (b) => { const then = new Set((b.marksOut || api.marks(b.vehicle)).map((m) => m.p.join())); return (b.marksIn || api.marks(b.vehicle)).filter((m) => !then.has(m.p.join())); },
    setRate(id, r) { const n = Number(r); if (byId(id) && n >= 1 && n <= 5000) { s.rates[id] = Math.round(n * 100) / 100; save(); return true; } return false; },
    setOff(id, v) { if (byId(id)) { if (v) s.off[id] = true; else delete s.off[id]; save(); } },
    addCustomer(name) { const n = text(name, 60); if (n.length < 2 || s.customers.length >= 200) return null; const c = { id: 'K' + (Math.max(0, ...s.customers.map((x) => parseInt(x.id.slice(1), 10) || 0)) + 1), name: n, points: 0 }; s.customers.push(c); save(); return c; },
    reset() { s = seed(); save(); },
  };
  return api;
}
