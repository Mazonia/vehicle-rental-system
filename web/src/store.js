import { all, byId, setOwn, cleanVehicle, checkVehicle, freshId } from './fleet.js';
import { quote, pointsFor, EXTRAS } from './pricing.js';
import { today, add, between, isDate } from './dates.js';

const KEY = 'apexdrive.v2';
export const MARKS = ['Scratch', 'Dent', 'Chip', 'Crack'];
const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '');

// Rentals already over, so the admin and the renters have a past: [vehicle, customer, days ago out, days ago back, extras].
const PAST = [
  ['C001', 'K2', 88, 85], ['T001', 'K3', 86, 77, 'cover'], ['M001', 'K4', 84, 82], ['T004', 'K2', 80, 78, 'cover'], ['C002', 'K3', 79, 74, 'gps'], ['T003', 'K1', 73, 71],
  ['M002', 'K4', 70, 66], ['C001', 'K4', 68, 60], ['T002', 'K2', 63, 59], ['T001', 'K2', 61, 54, 'cover'], ['M001', 'K1', 57, 55, 'cover'], ['C002', 'K2', 52, 49],
  ['T004', 'K3', 50, 47, 'cover'], ['T002', 'K3', 43, 40], ['C001', 'K3', 41, 30], ['T003', 'K2', 38, 35], ['T001', 'K4', 33, 29], ['M002', 'K3', 27, 25],
  ['T004', 'K4', 24, 21, 'cover'], ['C002', 'K1', 20, 16, 'cover'], ['M001', 'K2', 15, 12], ['C001', 'K2', 11, 6], ['T002', 'K4', 9, 6], ['C003', 'K4', 46, 42],
];
export function past(t = today()) {
  return PAST.map(([vehicle, customer, a, z, extra], i) => {
    const v = byId(vehicle), extras = extra ? [extra] : [], q = quote({ type: v.type, rate: v.rate, days: a - z, extras });
    const found = SEEDED(t)[vehicle]?.filter((m) => m.since === add(t, -z)) || [];
    return { id: 1017 + i, vehicle, customer, from: add(t, -a), to: add(t, -z), status: 'returned', extras, lines: q.lines, total: q.total, marksOut: [], marksIn: found };
  });
}
// Both can be seen on the photographs of the Opel.
const SEEDED = (t) => ({
  C003: [{ kind: 'Crack', pic: 'rekord-3', x: 0.425, y: 0.656, since: add(t, -42) }, { kind: 'Chip', pic: 'rekord-4', x: 0.31, y: 0.5, since: add(t, -42) }],
});
// A mark is a point on one of the vehicle's pictures, as a share of its width and height.
export const markKey = (m) => `${m.pic} ${m.x} ${m.y}`;
export function seed(t = today()) {
  const customers = [
    { id: 'K1', name: 'Ama Mensah', points: 480 },
    { id: 'K2', name: 'Kojo Asante', points: 620 },
    { id: 'K3', name: 'Efua Boateng', points: 1140 },
    { id: 'K4', name: 'Yaw Darko', points: 310 },
  ];
  const b = (id, vehicle, customer, from, to, status, extras = []) => {
    const v = byId(vehicle), q = quote({ type: v.type, rate: v.rate, days: to - from, extras });
    return { id, vehicle, customer, from: add(t, from), to: add(t, to), status, extras, lines: q.lines, total: q.total, marksOut: null, marksIn: null };
  };
  return {
    v: 2, history: true, me: 'K1', rates: {}, off: {}, nextId: 1049,
    customers, added: [],
    bookings: [...past(t),
      b(1041, 'T004', 'K2', -2, 3, 'out', ['cover']), b(1042, 'M002', 'K4', -3, 0, 'out'), b(1043, 'C002', 'K3', 2, 6, 'booked', ['cover', 'gps']),
      b(1044, 'T001', 'K2', 5, 13, 'booked', ['cover']), b(1045, 'T002', 'K4', 8, 10, 'booked'), b(1046, 'C001', 'K3', 10, 19, 'booked'), b(1047, 'T003', 'K4', 14, 17, 'booked'),
      b(1048, 'C001', 'K1', 0, 3, 'booked', ['cover']),
    ],
    marks: SEEDED(t),
  };
}

// Whatever is in the browser's storage is checked before use.
export function clean(raw, t = today()) {
  if (!raw || raw.v !== 2 || !Array.isArray(raw.customers) || !Array.isArray(raw.bookings)) return null;
  const num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi;
  const mark = (m) => m && MARKS.includes(m.kind) && typeof m.pic === 'string' && /^[\w.-]{1,80}$/.test(m.pic) && num(m.x, 0, 1) && num(m.y, 0, 1) && isDate(m.since);
  const list = (a) => (Array.isArray(a) ? a.filter(mark).slice(0, 60).map(({ kind, pic, x, y, since }) => ({ kind, pic, x, y, since })) : null);
  const line = (l) => l && text(l.label, 60) && num(l.amount, -1e6, 1e6);
  const customers = raw.customers.filter((c) => c && typeof c.id === 'string' && text(c.name, 60) && num(c.points, 0, 1e6)).map((c) => ({ id: c.id.slice(0, 12), name: text(c.name, 60), points: Math.floor(c.points) })).slice(0, 200);
  if (!customers.length) return null;
  const has = new Set(customers.map((c) => c.id)), added = []; for (const x of Array.isArray(raw.added) ? raw.added.slice(0, 60) : []) { const v = cleanVehicle(x); if (v && !added.some((o) => o.id === v.id)) added.push(v); }
  setOwn(added);
  const bookings = raw.bookings.filter((b) => b && Number.isInteger(b.id) && byId(b.vehicle) && has.has(b.customer) && isDate(b.from) && isDate(b.to) && between(b.from, b.to) > 0 && ['booked', 'out', 'returned'].includes(b.status) && num(b.total, 0, 1e7))
    .map((b) => ({ id: b.id, vehicle: b.vehicle, customer: b.customer, from: b.from, to: b.to, status: b.status, total: b.total, lines: (Array.isArray(b.lines) ? b.lines : []).filter(line).slice(0, 8).map((l) => ({ label: text(l.label, 60), amount: l.amount })), extras: (Array.isArray(b.extras) ? b.extras : []).filter((k) => Object.hasOwn(EXTRAS, k)), marksOut: list(b.marksOut), marksIn: list(b.marksIn) })).slice(0, 500);
  // Data saved before rentals had a past gets one, where the sample customers are still there.
  if (raw.history !== true) bookings.unshift(...past(t).filter((p) => has.has(p.customer) && !bookings.some((b) => b.id === p.id || (b.vehicle === p.vehicle && b.from < p.to && p.from < b.to))));
  const rates = {}, off = {}, marks = {};
  for (const v of all()) {
    if (num(raw.rates?.[v.id], 1, 5000)) rates[v.id] = raw.rates[v.id];
    if (raw.off?.[v.id] === true) off[v.id] = true;
    const m = list(raw.marks?.[v.id]); if (m?.length) marks[v.id] = m;
  }
  return { v: 2, history: true, me: has.has(raw.me) ? raw.me : customers[0].id, rates, off, marks, added, customers, bookings, nextId: Math.max(1048, ...bookings.map((b) => b.id + 1)) };
}

// Days each vehicle spent out in the last `span` days, and what its finished rentals brought in.
export function report(vehicles, bookings, t = today(), span = 90) {
  const start = add(t, -span), later = (a, b) => (a > b ? a : b), sooner = (a, b) => (a < b ? a : b);
  const rows = vehicles.map((v) => {
    const mine = bookings.filter((b) => b.vehicle === v.id && b.status !== 'booked'), done = mine.filter((b) => b.status === 'returned' && b.to > start && b.to <= t);
    const out = mine.reduce((n, b) => n + Math.max(0, between(later(b.from, start), sooner(b.status === 'out' ? t : b.to, t))), 0);
    return { id: v.id, name: v.name, out: Math.min(out, span), rentals: done.length, taken: done.reduce((n, b) => n + b.total, 0) };
  }).sort((a, b) => b.out - a.out || b.taken - a.taken);
  return { rows, span, rentals: rows.reduce((n, x) => n + x.rentals, 0), out: rows.reduce((n, x) => n + x.out, 0), taken: rows.reduce((n, x) => n + x.taken, 0) };
}

export function createStore(storage) {
  let s = null; const subs = new Set();
  try { s = clean(JSON.parse(storage.getItem(KEY))); } catch { /* start fresh */ }
  if (!s) { s = seed(); setOwn([]); }
  const save = () => { try { storage.setItem(KEY, JSON.stringify(s)); } catch { /* storage is off: keep going in memory */ } subs.forEach((f) => f()); };
  const api = {
    get state() { return s; }, subscribe: (f) => subs.add(f),
    vehicles: () => all().map((v) => ({ ...v, rate: s.rates[v.id] ?? v.rate, off: !!s.off[v.id] })),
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
      const b = { id: s.nextId++, vehicle, customer: s.me, from, to, status: 'booked', extras: q.lines && extras.filter((k) => Object.hasOwn(EXTRAS, k)), lines: q.lines, total: q.total, marksOut: null, marksIn: null };
      s.bookings.push(b); save(); return { booking: b };
    },
    cancel(id) { const b = api.booking(id); if (b?.status === 'booked') { s.bookings = s.bookings.filter((x) => x !== b); save(); } },
    addMark(vehicle, m) { (s.marks[vehicle] ||= []).push({ kind: m.kind, pic: m.pic, x: +m.x.toFixed(4), y: +m.y.toFixed(4), since: today() }); save(); },
    removeMark(vehicle, i) { s.marks[vehicle]?.splice(i, 1); save(); },
    handOver(id) { const b = api.booking(id); if (b?.status !== 'booked') return; b.status = 'out'; b.marksOut = structuredClone(api.marks(b.vehicle)); save(); },
    takeBack(id) {
      const b = api.booking(id); if (b?.status !== 'out') return null;
      const c = api.customer(b.customer), pts = pointsFor(between(b.from, b.to));
      b.status = 'returned'; b.marksIn = structuredClone(api.marks(b.vehicle)); c.points += pts; save();
      return { points: pts, fresh: api.fresh(b).length };
    },
    fresh: (b) => { const then = new Set((b.marksOut || api.marks(b.vehicle)).map(markKey)); return (b.marksIn || api.marks(b.vehicle)).filter((m) => !then.has(markKey(m))); },
    setRate(id, r) { const n = Number(r); if (byId(id) && n >= 1 && n <= 5000) { s.rates[id] = Math.round(n * 100) / 100; save(); return true; } return false; },
    setOff(id, v) { if (byId(id)) { if (v) s.off[id] = true; else delete s.off[id]; save(); } },
    addCustomer(name) { const n = text(name, 60); if (n.length < 2 || s.customers.length >= 200) return null; const c = { id: 'K' + (Math.max(0, ...s.customers.map((x) => parseInt(x.id.slice(1), 10) || 0)) + 1), name: n, points: 0 }; s.customers.push(c); save(); return c; },
    // Vehicles added in the admin. On the shop's own computer the list comes from there, and setAdded takes it over.
    setAdded(list) { const now = list.map(cleanVehicle).filter(Boolean); if (JSON.stringify(now) === JSON.stringify(s.added)) return; s.added = now; setOwn(now); s.bookings = s.bookings.filter((b) => byId(b.vehicle)); save(); },
    addVehicle(x) { const r = checkVehicle(x); if (r.error) return r; const id = s.added.length < 60 && freshId(r.vehicle.type); if (!id) return { error: 'The fleet is full.' }; api.setAdded([...s.added, { id, ...r.vehicle }]); return { vehicle: api.vehicle(id) }; },
    busy: (id) => s.bookings.some((b) => b.vehicle === id && b.status !== 'returned'),
    removeVehicle(id) { if (!s.added.some((v) => v.id === id) || api.busy(id)) return false; delete s.rates[id]; delete s.off[id]; delete s.marks[id]; api.setAdded(s.added.filter((v) => v.id !== id)); return true; },
    reset() { const { added } = s; s = seed(); s.added = added; save(); },
  };
  return api;
}
