// Which vehicles have a scan, and where it comes from: files published with the site, the desk's own computer, or this browser.
import { isDate } from './dates.js';
import { byId } from './fleet.js';

export const helper = !!document.querySelector('meta[name="scan-helper"]');
const list = new Map(), num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi, words = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
const path = (x) => (typeof x === 'string' && /^(assets\/scans|api\/scan)\/[\w.-]+$/.test(x) ? x : null), link = (x) => (typeof x === 'string' && /^https:\/\/[\w./?=&%:,()-]+$/.test(x) ? x : null);

// What arrives from outside is copied field by field, so nothing unexpected gets through.
function clean(x) {
  if (!x || !byId(x.vehicle) || !isDate(x.date) || !path(x.file)) return null;
  const shots = (Array.isArray(x.shots) ? x.shots : []).filter((s) => s && path(s.file) && num(s.w, 1, 9e3) && num(s.h, 1, 9e3)).slice(0, 12).map((s) => ({ src: s.file, w: s.w, h: s.h, t: words(s.t, 60) }));
  const c = x.credit && link(x.credit.page) ? { by: words(x.credit.by, 60), lic: words(x.credit.lic, 30), url: link(x.credit.url), page: x.credit.page } : null;
  return { vehicle: x.vehicle, url: x.file, far: path(x.far), date: x.date, length: num(x.length, 1, 15) ? x.length : null, wide: num(x.wide, 0.3, 4) ? x.wide : null, seen: Array.isArray(x.seen) && x.seen.length === 2 && x.seen.every((d) => num(d, -540, 540)) && x.seen[1] > x.seen[0] && x.seen[1] - x.seen[0] < 360 ? x.seen : null, credit: c, shots: shots.map((s) => ({ ...s, date: x.date, ...(c || {}) })) };
}
const read = (url) => fetch(url).then((r) => (r.ok ? r.json() : [])).then((a) => (Array.isArray(a) ? a.map(clean).filter(Boolean) : [])).catch(() => []);

const db = () => new Promise((ok, no) => { const r = indexedDB.open('apexdrive', 1); r.onupgradeneeded = () => r.result.createObjectStore('scans', { keyPath: 'vehicle' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const ask = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('scans', mode), q = f(t.objectStore('scans')); t.oncomplete = () => { d.close(); ok(q.result); }; t.onerror = () => { d.close(); no(t.error); }; }); };

export const scanOf = (id) => list.get(id) || null;
export async function loadScans() {
  list.clear(); const [a, b, c] = await Promise.all([read('assets/scans/scans.json'), helper ? read('api/scans') : [], ask('readonly', (s) => s.getAll()).catch(() => [])]);
  for (const x of [...a, ...b]) list.set(x.vehicle, x);
  for (const x of c || []) if (byId(x.vehicle) && x.data instanceof ArrayBuffer && isDate(x.date)) list.set(x.vehicle, { vehicle: x.vehicle, data: x.data, fit: x.fit, date: x.date, length: byId(x.vehicle).length, wide: byId(x.vehicle).wide, shots: [], own: true });
  return list;
}
export const keep = (x) => ask('readwrite', (s) => s.put(x));
export const forget = (id) => ask('readwrite', (s) => s.delete(id));

// Scans from phone apps lie at any angle and size. This stands one on the ground at the vehicle's true length.
export function fitTo(s, length, tip = 0, turn = 0) {
  const a = turn * Math.PI / 180, c = Math.cos(a), k = Math.sin(a), P = [[], [], []], step = Math.max(1, Math.floor(s.n / 40000));
  for (let i = 0; i < s.n; i += step) {
    if (s.rgba[i * 4 + 3] < 26) continue; const x = s.pos[i * 3]; let y = s.pos[i * 3 + 1], z = s.pos[i * 3 + 2]; for (let t = 0; t < tip; t++) [y, z] = [-z, y];
    if (!(Math.abs(x) + Math.abs(y) + Math.abs(z) < 1e4)) continue; P[0].push(x * c + z * k); P[1].push(y); P[2].push(z * c - x * k);
  }
  if (P[0].length < 100) throw new Error('This file holds no scan.');
  const [X, Y, Z] = P.map((v) => { v.sort((m, n) => m - n); return [v[Math.floor(v.length * 0.01)], v[Math.floor(v.length * 0.99)]]; }), long = Z[1] - Z[0];
  // One made by the desk's own tool is in place already.
  if (!tip && !turn && Math.abs(long - length) < length * 0.12 && Math.abs(Y[0]) < 0.25 && Math.abs(Z[0] + Z[1]) < 0.4) return {};
  const size = length / Math.max(long, 1e-6); return { tip, turn, size, x: -(X[0] + X[1]) / 2 * size, y: -Y[0] * size, z: -(Z[0] + Z[1]) / 2 * size };
}

// Sends the pictures to the desk's computer and follows the work until the scan is ready.
export async function make({ vehicle, length, wide, height, turn, files, code, tell, stopped }) {
  const head = { 'X-Desk-Code': code }, call = async (url, o) => { const r = await fetch(url, o), j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'The desk computer did not answer.'), { status: r.status }); return j; };
  const { job } = await call('api/jobs', { method: 'POST', headers: { ...head, 'Content-Type': 'application/json' }, body: JSON.stringify({ vehicle, length, wide, height, turn, files: files.map(({ kind, label, file }) => ({ kind, label, size: file.size })) }) });
  const total = files.reduce((n, f) => n + f.file.size, 0); let sent = 0;
  for (let i = 0; i < files.length; i++) {
    if (stopped()) return false;
    await new Promise((ok, no) => {
      const x = new XMLHttpRequest(); x.open('PUT', `api/jobs/${job}/${i}`); x.setRequestHeader('X-Desk-Code', code); x.upload.onprogress = (e) => tell(`Sending ${files.length === 1 ? 'the film' : `picture ${i + 1} of ${files.length}`}`, (sent + e.loaded) / total);
      x.onload = () => (x.status === 200 ? ok() : no(new Error('A file did not arrive. Try again.'))); x.onerror = () => no(new Error('The connection to the desk computer broke.')); x.send(files[i].file);
    }); sent += files[i].file.size;
  }
  await call(`api/jobs/${job}/start`, { method: 'POST', headers: head });
  for (;;) {
    await new Promise((ok) => setTimeout(ok, 2500)); if (stopped()) return false; const j = await call(`api/jobs/${job}`);
    if (j.state === 'failed') throw new Error(j.step); if (j.state === 'done') return true; tell(j.state === 'waiting' ? 'Waiting for the scan before this one' : j.step || 'Starting', null);
  }
}
