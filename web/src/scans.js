// What was filmed of each vehicle: a walk-round made of pictures, a 3D scan, or both. They come with the site, from the shop's own computer, or from this browser.
import { isDate } from './dates.js';
import { byId } from './fleet.js';

export const helper = !!document.querySelector('meta[name="scan-helper"]');
const list = new Map(), films = new Map(), blobs = [], num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi, words = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
const path = (x) => (typeof x === 'string' && /^(assets\/scans|api\/scan)\/[\w.-]+$/.test(x) ? x : null), link = (x) => (typeof x === 'string' && /^https:\/\/[\w./?=&%:,()-]+$/.test(x) ? x : null);

// What arrives from outside is copied field by field, so nothing unexpected gets through.
function clean(x) {
  if (!x || !byId(x.vehicle) || !isDate(x.date)) return null;
  const turn = (Array.isArray(x.turn) ? x.turn : []).map(path).filter(Boolean).slice(0, 100); if (!path(x.file) && !turn.length) return null;
  const shots = (Array.isArray(x.shots) ? x.shots : []).filter((s) => s && path(s.file) && num(s.w, 1, 9e3) && num(s.h, 1, 9e3)).slice(0, 12).map((s) => ({ src: s.file, w: s.w, h: s.h, t: words(s.t, 60) }));
  const c = x.credit && link(x.credit.page) ? { by: words(x.credit.by, 60), lic: words(x.credit.lic, 30), url: link(x.credit.url), page: x.credit.page } : null, mine = shots.map((s) => ({ ...s, date: x.date, ...(c || {}) }));
  return {
    scan: path(x.file) && { vehicle: x.vehicle, url: x.file, far: path(x.far), date: x.date, length: num(x.length, 1, 15) ? x.length : null, wide: num(x.wide, 0.3, 4) ? x.wide : null, seen: Array.isArray(x.seen) && x.seen.length === 2 && x.seen.every((d) => num(d, -540, 540)) && x.seen[1] > x.seen[0] && x.seen[1] - x.seen[0] < 360 ? x.seen : null, credit: c, shots: mine },
    film: turn.length > 0 && { vehicle: x.vehicle, date: x.date, closed: x.closed === true, frames: turn, shots: mine },
  };
}
const read = (url) => fetch(url).then((r) => (r.ok ? r.json() : [])).then((a) => (Array.isArray(a) ? a.map(clean).filter(Boolean) : [])).catch(() => []);

const db = () => new Promise((ok, no) => { const r = indexedDB.open('apexdrive', 2); r.onupgradeneeded = () => { for (const n of ['scans', 'films']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'vehicle' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const ask = async (name, mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(name, mode), q = f(t.objectStore(name)); t.oncomplete = () => { d.close(); ok(q.result); }; t.onerror = t.onabort = () => { d.close(); no(t.error); }; }); };

export const scanOf = (id) => list.get(id) || null;
export const filmOf = (id) => films.get(id) || null;
// The newest picture of the vehicle itself, for lists.
export const faceOf = (id) => films.get(id)?.frames[0] || null;
export async function loadScans() {
  const [a, b, c, d] = await Promise.all([read('assets/scans/scans.json'), helper ? read('api/scans') : [], ask('scans', 'readonly', (s) => s.getAll()).catch(() => []), helper ? [] : ask('films', 'readonly', (s) => s.getAll()).catch(() => [])]);
  list.clear(); films.clear(); for (const u of blobs.splice(0)) URL.revokeObjectURL(u); const url = (x) => { const u = URL.createObjectURL(x); blobs.push(u); return u; };
  for (const x of [...a, ...b]) { if (x.scan) list.set(x.scan.vehicle, x.scan); if (x.film) films.set(x.film.vehicle, x.film); }
  for (const x of c || []) if (byId(x.vehicle) && x.data instanceof ArrayBuffer && isDate(x.date)) list.set(x.vehicle, { vehicle: x.vehicle, data: x.data, fit: x.fit, date: x.date, length: byId(x.vehicle).length, wide: byId(x.vehicle).wide, shots: [], own: true });
  for (const x of d || []) if (byId(x.vehicle) && isDate(x.date) && Array.isArray(x.frames) && x.frames.length && x.frames.every((f) => f instanceof Blob)) films.set(x.vehicle, { vehicle: x.vehicle, date: x.date, closed: x.closed === true, frames: x.frames.map(url), shots: (x.shots || []).filter((s) => s.blob instanceof Blob).map((s) => ({ src: url(s.blob), w: s.w, h: s.h, t: words(s.label, 60) || 'Close-up', date: x.date })), own: true });
}
export const keep = (x) => ask('scans', 'readwrite', (s) => s.put(x));
export const keepFilm = (x) => ask('films', 'readwrite', (s) => s.put(x));
export async function forget(id) { await ask('scans', 'readwrite', (s) => s.delete(id)); await ask('films', 'readwrite', (s) => s.delete(id)); if (helper) await call(`api/scans/${id}`, { method: 'DELETE' }); }

// Scans from phone apps lie at any angle and size. This stands one on the ground at the vehicle's true length.
export function fitTo(s, length, tip = 0, turn = 0) {
  const a = turn * Math.PI / 180, c = Math.cos(a), k = Math.sin(a), P = [[], [], []], step = Math.max(1, Math.floor(s.n / 40000));
  for (let i = 0; i < s.n; i += step) {
    if (s.rgba[i * 4 + 3] < 26) continue; const x = s.pos[i * 3]; let y = s.pos[i * 3 + 1], z = s.pos[i * 3 + 2]; for (let t = 0; t < tip; t++) [y, z] = [-z, y];
    if (!(Math.abs(x) + Math.abs(y) + Math.abs(z) < 1e4)) continue; P[0].push(x * c + z * k); P[1].push(y); P[2].push(z * c - x * k);
  }
  if (P[0].length < 100) throw new Error('This file holds no scan.');
  const [X, Y, Z] = P.map((v) => { v.sort((m, n) => m - n); return [v[Math.floor(v.length * 0.01)], v[Math.floor(v.length * 0.99)]]; }), long = Z[1] - Z[0];
  // One made by the scan tool here is in place already.
  if (!tip && !turn && Math.abs(long - length) < length * 0.12 && Math.abs(Y[0]) < 0.25 && Math.abs(Z[0] + Z[1]) < 0.4) return {};
  const size = length / Math.max(long, 1e-6); return { tip, turn, size, x: -(X[0] + X[1]) / 2 * size, y: -Y[0] * size, z: -(Z[0] + Z[1]) / 2 * size };
}

/* ---------- the shop's own computer ---------- */
export async function call(url, o = {}) { let r; try { r = await fetch(url, o); } catch { throw new Error('The admin computer did not answer. Is it still running?'); } const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'The admin computer did not answer.'), { status: r.status }); return j; }
export const post = (url, x) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(x) });
// Sends a film or pictures. The work goes on there after this returns, and jobs() tells how far it is.
export async function send({ vehicle, length, wide, height, closed, files, tell }) {
  const { job } = await post('api/jobs', { vehicle, length, wide, height, closed, files: files.map(({ kind, label, blob }) => ({ kind, label, size: blob.size })) }), total = files.reduce((n, f) => n + f.blob.size, 0); let sent = 0;
  for (let i = 0; i < files.length; i++) {
    await new Promise((ok, no) => {
      const x = new XMLHttpRequest(); x.open('PUT', `api/jobs/${job}/${i}`); x.upload.onprogress = (e) => tell((sent + e.loaded) / total);
      x.onload = () => (x.status === 200 ? ok() : no(new Error('A file did not arrive. Try again.'))); x.onerror = () => no(new Error('The connection to the admin computer broke.')); x.send(files[i].blob);
    }); sent += files[i].blob.size;
  }
  await post(`api/jobs/${job}/start`, {});
}
export const jobs = () => (helper ? call('api/jobs').catch(() => []) : Promise.resolve([]));
