import { TYPES } from './fleet.js';
import { quote, money, tierOf, EXTRAS, vehicleCost } from './pricing.js';
import { createStore, MARKS, markKey } from './store.js';
import { PHOTOS } from './photos.js';
import { scanOf, filmOf, shotsOf, loadScans } from './scans.js';
import { createGallery } from './gallery.js';
import { createTurn } from './turn.js';
import { createAdmin } from './admin.js';
import { agreement } from './agreement.js';
import { today, add, between, isDate, short, day, parse } from './dates.js';
import { costChart } from './chart.js';

document.documentElement.classList.add('js');
const $ = (s, r = document) => r.querySelector(s);
const h = (tag, a = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(a)) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat().filter((k) => k != null && k !== false)); return e;
};
const store = createStore((() => { try { return window.localStorage; } catch { return { getItem: () => null, setItem() {} }; } })());
const ui = { vehicle: 'C002', from: today(), to: add(today(), 3), extras: [], type: 'All', view: 'book', rental: null, kind: 'Scratch', other: null, way: null };
const days = () => (isDate(ui.from) && isDate(ui.to) ? between(ui.from, ui.to) : 0);
const say = (t) => { $('#live').textContent = ''; requestAnimationFrame(() => { $('#live').textContent = t; }); };
if (!store.free(ui.vehicle, ui.from, ui.to)) ui.to = add(ui.from, 2);

/* ---------- the stage ---------- */
const stageEl = $('#stage'), canvas = $('#bay'), still = matchMedia('(prefers-reduced-motion: reduce)');
let stage = null, opening = null, shown = null, walking = false, mode = 'photos', at = null, asked = 0;
const turn = createTurn($('#turn'), { moved: () => { $('#hint').hidden = true; } });
const gallery = createGallery({ h, view: $('#view'), rail: $('#rail'), label: $('#shot-name'), prev: $('#prev'), next: $('#next'), picked: credit, tapped });

// Every picture of a vehicle in the order of the rail: outside, inside, close up. What the owner took replaces the pictures that came with the site.
const GROUPS = ['Outside', 'Inside', 'Close up'], ROUND = /^(front|back|left side|right side)( left| right)?$/i, CABIN = /seat|dash|boot|inside|cab|steering|load|handlebar/i;
const sorted = (list) => GROUPS.flatMap((g) => list.filter((p) => p.group === g)), grouped = (p) => ({ ...p, label: p.t, group: ROUND.test(p.t) ? 'Outside' : CABIN.test(p.t) ? 'Inside' : 'Close up' });
function pictures(v) {
  const f = filmOf(v.id), own = shotsOf(v.id).map(grouped), n = f ? f.frames.length : 0;
  const walk = f ? [0, 1, 2, 3].map((i) => ({ id: `walk-${f.date}-${i + 1}`, src: f.frames[Math.round(i * (f.closed ? n / 4 : (n - 1) / 3)) % n], label: `From the film, ${i + 1}`, group: 'Outside', date: f.date })) : [];
  if (walk.length || own.length) return sorted([...(own.some((p) => p.group === 'Outside') ? [] : walk), ...own]);
  const s = PHOTOS[v.key], file = (p, t = '') => `assets/photos/${v.key}-${p.id}${t}.webp`, stock = s ? s.pics.map((p) => ({ ...p, by: s.by, lic: s.lic, url: s.url, src: file(p), thumb: file(p, '-s'), set: p.w > 1200 ? `${file(p, '-m')} 1200w, ${file(p)} ${p.w}w` : null })) : [];
  return sorted([...stock, ...(scanOf(v.id)?.shots || []).map(grouped)]);
}
function face(v) { if (shotsOf(v.id).length || filmOf(v.id)) { const p = pictures(v); return p[0].src; } const s = PHOTOS[v.key]; return s ? `assets/photos/${v.key}-${s.face}-s.webp` : null; }
const thumb = (v, w, t) => { const src = face(v); return src ? h('img', { src, alt: '', width: String(w), height: String(t), loading: 'lazy' }) : h('span', { class: 'nopic' }, scanOf(v.id) ? '3D scan' : 'No pictures yet'); };

// The ways a vehicle can be looked at. Most have photographs only; a film or a scan adds a switch.
const WAYS = { photos: 'Photographs', film: 'Film', scan: '3D scan' }; let no3d = false;
const waysOf = (v) => [pictures(v).length && 'photos', filmOf(v.id) && 'film', scanOf(v.id) && !no3d && 'scan'].filter(Boolean);
function wayFor(v) { const w = waysOf(v); if (ui.view === 'rentals' || ui.other) return w.includes('photos') ? 'photos' : w[0] || null; return ui.way?.id === v.id && w.includes(ui.way.to) ? ui.way.to : w.includes('film') && !pictures(v).some((p) => p.t && p.group === 'Outside') ? 'film' : w[0] || null; }
const wanted = (id) => { const v = store.vehicle(id); return JSON.stringify([id, ui.view === 'book' ? ui.other : '', ui.view, wayFor(v), filmOf(id)?.frames[0], scanOf(id)?.url, pictures(v).map((p) => p.id)]); };
const settle = (id) => { if (wanted(id) !== at) park(id); else drawPins(); };
const look = (to) => { const id = onStage(); ui.way = { id, to }; if (to !== 'photos' && ui.view === 'rentals') { ui.view = 'book'; ui.vehicle = id; location.hash = ''; } park(id); };
const onStage = () => (ui.view === 'rentals' ? store.booking(ui.rental)?.vehicle : null) || ui.vehicle;
async function park(id) {
  const v = store.vehicle(id), way = wayFor(v), ways = ui.view === 'rentals' || ui.other ? [] : waysOf(v), mine = ++asked; at = wanted(id); stop(); mode = way;
  stageEl.dataset.way = way || 'none'; $('#bare').hidden = !!way; $('#ways').hidden = ways.length < 2;
  $('#ways').replaceChildren(...ways.map((w) => h('button', { type: 'button', 'aria-pressed': String(w === way), onclick: () => look(w) }, WAYS[w])));
  const hint = $('#hint'), marking = markable(); hint.textContent = way === 'photos' ? 'Tap the picture where you see a mark' : 'Drag to walk round'; hint.hidden = !way || (way === 'photos' && !marking); stageEl.classList.toggle('marking', way === 'photos' && marking); stageEl.classList.remove('busy');
  if (way !== 'film') turn.clear(); if (way !== 'scan') shown = null; if (way !== 'photos') $('#by').replaceChildren();
  if (way === 'photos') { const o = ui.view === 'book' && ui.other ? store.vehicle(ui.other) : null, set = (x) => ({ id: x.id, name: x.name, pics: pictures(x) }); drawPins(); const done = gallery.set([set(v), ...(o ? [set(o)] : [])]); credit(); await done; drawPins(); }
  if (way === 'film') { const f = filmOf(id); $('#turn').setAttribute('aria-label', `Film of the ${v.name}. Use the left and right arrow keys to go round it.`); turn.resize(); turn.set(f.frames[0], f.frames, f.closed); }
  if (way === 'scan') {
    stageEl.classList.add('busy'); stageEl.classList.remove('live');
    try { await openBay(); if (mine !== asked) return; stage.resize(); if (!await stage.show(v.key) || mine !== asked) return; sideButtons(); stage.setSigns(v, words(v)); shown = id; stageEl.classList.add('live'); kick(); }
    catch (e) { if (mine !== asked) return; console.info('The 3D scan cannot be shown here.', e?.message); no3d = true; say('The 3D scan cannot be shown on this device.'); at = null; return park(id); }
    stageEl.classList.remove('busy');
  }
}
// Who took the picture on the stage. Its full entry is in the picture credits.
function credit() { const all = gallery.all, p = all[0]; $('.caption').classList.toggle('pair-by', all.length > 1); $('#by').replaceChildren(...(all.some((q) => q.by) ? all.filter((q, i) => q.by && all.findIndex((o) => o.by === q.by) === i).flatMap((q, i) => [i ? '; ' : 'Photo: ', h('a', { href: q.page, target: '_blank', rel: 'noopener' }, q.by), `, ${q.lic}`]) : p?.date ? [`Taken ${day(p.date)} ${p.date.slice(0, 4)}`] : [])); }

/* ---------- a 3D scan, loaded only when somebody asks for it ---------- */
const words = (v) => ({ front: [`${money(v.rate)} a day`], left: [`${v.length.toFixed(2)} m long`], back: [v.carry].filter(Boolean), right: [`${v.seats} seats, ${v.gearbox.toLowerCase()}`, v.fuel] });
const openBay = () => (opening ||= (async () => {
  await document.fonts.load('800 40px Overpass').catch(() => {}); const { createStage } = await import('./scene.js');
  stage = await createStage(canvas, { base: 'assets/', small: Math.min(innerWidth, innerHeight) < 700 }); window.__stage = stage; stage.wake = kick; tellStage(); stage.resize(); wireStage(); if (!still.matches) stage.view.yaw = 1.25;
})());
let last = 0, running = false;
function kick() { if (!running && stage && mode === 'scan') { running = true; last = performance.now(); requestAnimationFrame(loop); } }
function loop(t) {
  const was = last, dt = Math.min(0.05, (t - was) / 1000); last = t; if (mode !== 'scan') { running = false; return; }
  if (walking) { stage.goal.yaw += dt * 0.34 * walking; if (stage.arc && (stage.goal.yaw >= stage.arc[1] || stage.goal.yaw <= stage.arc[0])) walking = stage.goal.yaw >= stage.arc[1] ? -1 : 1; }
  if (still.matches) Object.assign(stage.view, stage.goal);
  const moving = stage.step(dt) || walking;
  let more = false; if (moving || stage.dirty) { stage.draw(); more = stage.refine.on; } else more = stage.refine.more((t - was) / 1000);
  if ((moving || more) && document.visibilityState === 'visible') requestAnimationFrame(loop); else running = false;
}
// A scan is only shown from where it was filmed. At either end the stage says why the walk stops.
const filmed = (yaw) => !stage?.arc || (yaw = stage.nearest(yaw), yaw > stage.arc[0] - 0.12 && yaw < stage.arc[1] + 0.12);
function edge() { const a = stage.arc; if (!a || (stage.goal.yaw < a[1] && stage.goal.yaw > a[0])) return; $('#hint').textContent = 'Nobody filmed further round'; $('#hint').hidden = false; }
function sideButtons() { for (const b of document.querySelectorAll('[data-side]')) { const on = filmed(SIDES[b.dataset.side]); b.disabled = !on; b.title = on ? '' : 'This side was not filmed'; } }
function turnTo(yaw, eye) { stop(); const g = stage.goal; g.yaw = stage.nearest(yaw, g.yaw); if (eye) g.eye = eye; kick(); }
function stop() { walking = false; if (turn.playing) turn.play(false); $('#walk').setAttribute('aria-pressed', 'false'); $('#walk').textContent = 'Walk round'; }
const SIDES = { front: 0.0, left: Math.PI / 2, back: Math.PI, right: -Math.PI / 2 };
function wireStage() {
  let d = null; const pts = new Map(); let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e); if (pts.size === 1) d = { x: e.clientX, y: e.clientY, yaw: stage.goal.yaw, eye: stage.goal.eye, moved: 0 }; else { d = null; pinch = 0; } try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
    if (pts.size === 2) { const [a, b] = [...pts.values()], q = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(q / pinch); pinch = q; return; }
    if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.moved = Math.max(d.moved, Math.hypot(dx, dy)); if (d.moved < 5) return;
    if (walking) stop(); $('#hint').hidden = true; canvas.classList.add('held');
    stage.goal.yaw = d.yaw - dx / stage.size[0] * 4.2; if (e.pointerType === 'mouse') stage.goal.eye = Math.min(2.7, Math.max(0.55, d.eye + dy / stage.size[1] * 2.6)); edge(); kick();
  });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, (e) => { pts.delete(e.pointerId); canvas.classList.remove('held'); d = null; pinch = 0; });
  canvas.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: ['yaw', -0.26], ArrowRight: ['yaw', 0.26], ArrowUp: ['eye', 0.2], ArrowDown: ['eye', -0.2] }[e.key];
    if (k) { e.preventDefault(); stop(); $('#hint').hidden = true; stage.goal[k[0]] += k[1]; edge(); stage.goal.eye = Math.min(2.7, Math.max(0.55, stage.goal.eye)); kick(); }
    if (e.key === '+' || e.key === '=') zoom(1.15); if (e.key === '-') zoom(1 / 1.15);
  });
  for (const b of document.querySelectorAll('[data-side]')) b.addEventListener('click', () => turnTo(SIDES[b.dataset.side], 1.55));
  new ResizeObserver(() => { if (mode === 'scan') { stage.resize(); kick(); } }).observe(stageEl);
  document.addEventListener('visibilitychange', () => { stage.dirty = true; kick(); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stageEl.classList.remove('live'); });
  canvas.addEventListener('webglcontextrestored', () => { stageEl.classList.add('live'); stage.dirty = true; kick(); });
}
// A scan is as sharp as its film. Closer than this it turns soft, and the photographs show more.
function zoom(f) { if (turn.count) return turn.zoom(f); if (!stage) return; stage.goal.zoom = Math.min(1.6, Math.max(0.8, stage.goal.zoom * f)); kick(); }
$('#walk').addEventListener('click', () => { if (walking || turn.playing) return stop(); if (turn.count) turn.play(true); else if (stage) walking = 1; else return; $('#hint').hidden = true; $('#walk').setAttribute('aria-pressed', 'true'); $('#walk').textContent = 'Stop'; kick(); });
$('#zin').addEventListener('click', () => zoom(1.25)); $('#zout').addEventListener('click', () => zoom(0.8)); $('#turn').addEventListener('pointerdown', stop);

/* ---------- marks on the photographs ---------- */
const active = () => (ui.view === 'rentals' ? store.booking(ui.rental) : null);
const markable = () => { const b = active(); return !!b && b.status !== 'returned' && pictures(store.vehicle(b.vehicle)).length > 0; };
function drawPins() {
  const b = active(), fresh = new Set(b && b.status !== 'booked' ? store.fresh(b).map(markKey) : []);
  gallery.pins((b ? pinListFor(b) : store.marks(ui.vehicle)).map((m, i) => ({ ...m, n: i + 1, fresh: fresh.has(markKey(m)), title: `${m.kind}, noted ${day(m.since)}` })));
}
function tapped({ pic, x, y, set }) {
  if (!markable()) { const v = store.vehicle(set ? ui.other : onStage()); return enlarge(v, pic.id); }
  const b = active(); store.addMark(b.vehicle, { kind: ui.kind, pic: pic.id, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) }); say(`${ui.kind} noted as mark ${store.marks(b.vehicle).length}, ${pic.label.toLowerCase()}.`);
}

/* ---------- booking ---------- */
const spec = (v) => `${v.year}, ${v.seats} seats, ${v.gearbox.toLowerCase()}, ${v.fuel.toLowerCase()}`;
function status(v) {
  if (v.off) return { ok: false, t: 'Off the road' };
  const n = Math.max(days(), 1); if (store.free(v.id, ui.from, add(ui.from, n))) return { ok: true, t: 'Free on your dates' };
  const f = store.nextFree(v.id, ui.from, n); return { ok: false, t: f ? `Taken, free ${day(f)}` : 'Taken', next: f };
}
function strip() {
  $('#types').replaceChildren(...['All', ...Object.keys(TYPES)].map((t) => h('button', { type: 'button', 'aria-pressed': String(ui.type === t), onclick: () => { ui.type = t; strip(); } }, t === 'All' ? 'All' : TYPES[t])));
  const sel = $('#with'); sel.replaceChildren(h('option', { value: '' }, 'no other'), ...store.vehicles().filter((v) => v.id !== ui.vehicle && pictures(v).length).map((v) => h('option', { value: v.id, selected: v.id === ui.other }, v.name)));
  $('.with').hidden = !pictures(store.vehicle(ui.vehicle)).length; $('#types').hidden = $('#fleet').hidden = !!ui.other; $('#versus').hidden = !ui.other; if (ui.other) versus();
  const box = $('#fleet'), at = box.scrollLeft;
  box.replaceChildren(...store.vehicles().filter((v) => ui.type === 'All' || v.type === ui.type).map((v) => {
    const s = status(v);
    return h('li', {}, h('button', { type: 'button', class: 'veh', 'aria-pressed': String(v.id === ui.vehicle), onclick: () => choose(v.id) },
      thumb(v, 240, 150), h('b', {}, v.name), h('span', {}, `${money(v.rate)} a day`), h('small', { class: s.ok ? 'ok' : 'no' }, s.t)));
  })); box.scrollLeft = at;
}
// Two vehicles, fact by fact. The sums use the dates in the form.
function versus() {
  const two = [ui.vehicle, ui.other].map((id) => store.vehicle(id)), n = Math.max(1, days()), pts = store.me().points;
  const facts = [['Your dates', (v) => money(quote({ type: v.type, rate: v.rate, days: n, extras: ui.extras, points: pts }).total)], ['Status', (v) => status(v).t], ['A day', (v) => money(v.rate)], ['Seats', (v) => String(v.seats)], ['Gearbox', (v) => v.gearbox], ['Runs on', (v) => v.fuel], ['Length', (v) => `${v.length.toFixed(2)} m`], ['Height', (v) => `${v.height.toFixed(2)} m`], ['Carries', (v) => v.carry || 'Not given']];
  const cell = (v, [k, f]) => h('td', { class: k === 'Status' ? (status(v).ok ? 'ok' : 'no') : k === 'Your dates' ? 'big' : '' }, f(v)), name = (v) => (v.id === ui.vehicle ? h('span', {}, v.name) : h('button', { type: 'button', class: 'link', 'aria-label': `Book the ${v.name} instead`, onclick: () => { const a = ui.vehicle; ui.vehicle = ui.other; ui.other = a; refresh(); park(ui.vehicle); } }, 'Book this one'));
  $('#versus').replaceChildren(innerWidth > 860
    ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'sr' }, 'Vehicle')), facts.map(([k]) => h('th', { scope: 'col' }, k)))), h('tbody', {}, two.map((v) => h('tr', {}, h('th', { scope: 'row' }, h('b', {}, v.name), v.id !== ui.vehicle && h('small', {}, name(v))), facts.map((f) => cell(v, f))))))
    : h('table', {}, h('thead', {}, h('tr', {}, h('td'), two.map((v) => h('th', { scope: 'col' }, h('b', {}, v.name), v.id !== ui.vehicle && h('small', {}, name(v)))))), h('tbody', {}, facts.map((f) => h('tr', {}, h('th', { scope: 'row' }, f[0]), two.map((v) => cell(v, f)))))),
    h('button', { type: 'button', class: 'btn small', onclick: () => compare(null) }, 'Stop comparing'));
}
function compare(id) { ui.other = id && id !== ui.vehicle ? id : null; strip(); park(ui.vehicle); }
function choose(id, scroll) { if (id === ui.other || !pictures(store.vehicle(id)).length) ui.other = null; ui.vehicle = id; strip(); panel(); charts(); park(id); if (scroll) $('#main').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' }); }
// The day the pictures of this very vehicle were taken, where that is known.
const taken = (v) => filmOf(v.id)?.date || shotsOf(v.id)[0]?.date || PHOTOS[v.key]?.date || null;
function panel() {
  const v = store.vehicle(ui.vehicle), n = days(), s = status(v), me = store.me();
  $('#v-name').textContent = v.name; $('#v-spec').textContent = spec(v);
  $('#facts').replaceChildren(...[['Seats', v.seats], ['Gearbox', v.gearbox], ['Runs on', v.fuel], ['Length', `${v.length.toFixed(2)} m`], v.carry && ['Carries', v.carry], taken(v) && ['Photographed', `${day(taken(v))} ${taken(v).slice(0, 4)}`]].filter(Boolean).map(([k, x]) => h('div', {}, h('dt', {}, k), h('dd', {}, String(x)))));
  const f = $('#from'), t = $('#to'); f.min = today(); f.value = ui.from; t.min = isDate(ui.from) ? add(ui.from, 1) : today(); t.value = ui.to;
  $('#who').replaceChildren(...store.state.customers.map((c) => h('option', { value: c.id, selected: c.id === me.id }, `${c.name}, ${tierOf(c.points)}`)));
  $('#extras').replaceChildren(...Object.entries(EXTRAS).map(([k, e]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: ui.extras.includes(k), onchange: (ev) => { ui.extras = ev.target.checked ? [...ui.extras, k] : ui.extras.filter((x) => x !== k); panel(); } }), h('span', {}, e.label), h('span', { class: 'num' }, `${money(e.perDay)} a day`))));
  const bill = $('#bill'), go = $('#reserve'), note = $('#note');
  if (n < 1 || n > 60) { bill.replaceChildren(); $('#total').textContent = ''; go.disabled = true; note.textContent = n > 60 ? 'Rentals run for up to 60 days.' : 'Choose a return date after the pick-up date.'; return; }
  const q = quote({ type: v.type, rate: v.rate, days: n, extras: ui.extras, points: me.points });
  bill.replaceChildren(...q.lines.map((l) => h('div', {}, h('dt', {}, l.label), h('dd', {}, money(l.amount))))); $('#total').textContent = money(q.total);
  go.disabled = !s.ok; note.replaceChildren();
  if (s.ok) {
    const week = v.type === 'Car' && n === 7 ? vehicleCost('Car', v.rate, 8) - vehicleCost('Car', v.rate, 7) : 0;
    note.append(week ? `An eighth day would add ${money(week)}, because the 10% starts there.` : `Earns ${q.points} points on return. Nothing is charged in this demo.`);
  } else if (v.off) note.append('This vehicle is off the road.');
  else { note.append('Taken on those dates. '); if (s.next) note.append(h('button', { type: 'button', class: 'link', onclick: () => { ui.to = add(s.next, n); ui.from = s.next; refresh(); } }, `Start on ${short(s.next)}`)); }
}
function charts() {
  if (ui.view !== 'book') return; const v = store.vehicle(ui.vehicle);
  costChart($('#cost'), { vehicles: store.vehicles(), chosen: v, days: Math.max(1, days()), onPick: (d) => { ui.to = add(ui.from, d); refresh(); } });
  const sel = $('#cost-table tbody'); sel.replaceChildren(...[1, 3, 7, 8, 14, 21].map((d) => h('tr', { 'aria-current': d === days() ? 'true' : null }, h('th', { scope: 'row' }, `${d} ${d === 1 ? 'day' : 'days'}`), h('td', {}, money(vehicleCost(v.type, v.rate, d))), h('td', {}, money(Math.round(vehicleCost(v.type, v.rate, d) / d * 100) / 100)))));
  $('#cost-name').textContent = v.name; calendar($('#cal-book'));
}
function calendar(host) {
  const N = innerWidth < 700 ? 10 : 21, t = today(), cells = Array.from({ length: N }, (_, i) => add(t, i));
  host.style.setProperty('--n', N);
  host.replaceChildren(h('div', { class: 'cal-head' }, h('span'), h('div', { class: 'cal-days' }, cells.map((d) => { const o = parse(d), w = o.getDay() % 6 === 0; return h('span', { class: w ? 'we' : '' }, h('i', {}, o.toLocaleDateString('en-GB', { weekday: 'narrow' })), h('b', {}, String(o.getDate()))); }))),
    ...store.vehicles().map((v) => h('div', { class: 'cal-row', 'aria-current': v.id === ui.vehicle && ui.view === 'book' ? 'true' : null }, h('span', { class: 'cal-name' }, v.name),
      h('div', { class: 'cal-days' }, cells.map((d) => { const free = store.free(v.id, d, add(d, 1)); return h('button', { type: 'button', class: v.off ? 'cell shut' : 'cell', disabled: !free, 'aria-label': `${v.name}, ${short(d)}, ${free ? 'free' : 'taken'}`, tabindex: '-1', onclick: () => { const n = Math.max(1, days()); ui.from = d; ui.to = add(d, n); location.hash = ''; ui.view = 'book'; refresh(); choose(v.id, true); } }); }),
        store.state.bookings.filter((b) => b.vehicle === v.id && b.status !== 'returned' && between(t, b.to) >= 0 && between(t, b.from) < N).map((b) => {
          const late = b.status === 'out' && b.to < t, a = Math.max(0, between(t, b.from)), z = Math.min(N, Math.max(between(t, b.to), a + (late ? 1 : 0))); if (z <= a) return null;
          return h('span', { class: `bar ${b.status}${b.customer === store.state.me ? ' me' : ''}`, style: `--a:${a};--z:${z}`, title: `${store.customer(b.customer).name}, ${day(b.from)} to ${day(b.to)}` }, h('span', {}, b.customer === store.state.me ? 'You' : store.customer(b.customer).name.split(' ')[0]));
        })))));
}

/* ---------- my rentals ---------- */
const STATUS = { booked: 'Booked', out: 'Out with you', returned: 'Returned' };
function rentals() {
  const me = store.me(), tier = tierOf(me.points), next = tier === 'Bronze' ? 500 : tier === 'Silver' ? 1000 : null, from = tier === 'Silver' ? 500 : 0;
  const list = store.state.bookings.filter((b) => b.customer === me.id).sort((a, b) => ['out', 'booked', 'returned'].indexOf(a.status) - ['out', 'booked', 'returned'].indexOf(b.status) || (a.from < b.from ? -1 : 1) * (a.status === 'returned' ? -1 : 1));
  if (!list.some((b) => b.id === ui.rental)) ui.rental = list[0]?.id ?? null;
  const b = store.booking(ui.rental);
  $('#points').replaceChildren(h('p', {}, h('b', {}, `${me.points} points`), ` ${tier} member`), h('div', { class: 'meter', role: 'img', 'aria-label': next ? `${me.points} of ${next} points` : 'Gold reached' }, h('i', { style: `width:${next ? Math.max(2, (me.points - from) / (next - from) * 100) : 100}%` })),
    h('p', { class: 'quiet' }, next ? `${next - me.points} more for ${next === 500 ? 'Silver, 10% off every rental' : 'Gold, 15% off every rental'}.` : '15% off every rental.'));
  $('#my-list').replaceChildren(...(list.length ? list.map((x) => { const v = store.vehicle(x.vehicle); return h('li', {}, h('button', { type: 'button', class: 'mine', 'aria-pressed': String(x.id === ui.rental), onclick: () => { ui.rental = x.id; rentals(); } }, thumb(v, 120, 75), h('span', {}, h('b', {}, v.name), h('span', {}, `${day(x.from)} to ${day(x.to)}, ${money(x.total)}`), h('small', { class: x.status }, STATUS[x.status])))); }) : [h('li', { class: 'empty' }, h('p', {}, 'No rentals yet.'), h('a', { class: 'btn', href: '#' }, 'Choose a vehicle'))]));
  $('#check').hidden = !b; $('#rent-stage').classList.toggle('none', !b); if (!b) return;
  const marks = pinListFor(b), fresh = new Set(b.status === 'booked' ? [] : store.fresh(b).map(markKey)), v = store.vehicle(b.vehicle), marked = pictures(v).length > 0, can = b.status !== 'returned' && marked;
  $('#check').replaceChildren(...[
    h('div', { class: 'check-head' }, h('h2', {}, { booked: 'Look it over and note what is already there', out: 'Bringing it back? Look it over once more', returned: 'How it came back' }[b.status]),
      h('p', {}, { booked: marked ? 'Pick a kind of mark, then tap the photograph where you see it. The sheet is kept with your rental, so old damage is never yours.' : 'This vehicle has no pictures to mark yet.', out: `Anything noted now is listed as new since ${day(b.from)}.`, returned: fresh.size ? `${fresh.size} new ${fresh.size === 1 ? 'mark' : 'marks'} on this rental.` : 'No new marks on this rental.' }[b.status])),
    can && h('div', { class: 'seg', role: 'group', 'aria-label': 'Kind of mark' }, MARKS.map((k) => h('button', { type: 'button', 'aria-pressed': String(ui.kind === k), onclick: () => { ui.kind = k; rentals(); } }, k))),
    h('ol', { class: 'marks' }, marks.length ? marks.map((m, i) => h('li', {}, h('span', { class: fresh.has(markKey(m)) ? 'no new' : 'no' }, String(i + 1)), h('button', { type: 'button', class: 'link', onclick: () => gallery.open(m.pic) }, `${m.kind}, ${where(m, v)}`), h('small', {}, fresh.has(markKey(m)) ? 'New' : `Since ${day(m.since)}`), can && m.since === today() && (b.status === 'booked' || fresh.has(markKey(m))) && h('button', { type: 'button', class: 'x', 'aria-label': `Remove mark ${i + 1}`, onclick: () => store.removeMark(b.vehicle, i) }, 'Remove'))) : h('li', { class: 'quiet' }, 'No marks noted.')),
    h('div', { class: 'acts' }, b.status === 'booked' && h('button', { type: 'button', class: 'btn go', disabled: b.from > today(), onclick: () => { store.handOver(b.id); say('Sheet agreed. The vehicle is out with you.'); } }, 'Agree and take the keys'), b.status === 'booked' && h('button', { type: 'button', class: 'btn', onclick: () => { store.cancel(b.id); say('Booking cancelled.'); } }, 'Cancel'),
      b.status === 'out' && h('button', { type: 'button', class: 'btn go', onclick: () => { const r = store.takeBack(b.id); say(`Returned with ${r.fresh || 'no'} new ${r.fresh === 1 ? 'mark' : 'marks'}. ${r.points} points added.`); } }, 'Hand back the keys'), b.status === 'returned' && h('button', { type: 'button', class: 'btn', onclick: () => { ui.view = 'book'; location.hash = ''; choose(b.vehicle, true); } }, 'Rent it again'), h('button', { type: 'button', class: 'btn', onclick: () => paper(b) }, 'Agreement'), b.status === 'booked' && b.from > today() && h('p', { class: 'quiet' }, `The keys are ready on ${short(b.from)}.`))].filter(Boolean));
  settle(b.vehicle);
}
const pinListFor = (b) => (b.status === 'returned' ? b.marksIn || [] : store.marks(b.vehicle));
const where = (m, v) => (pictures(v).find((p) => p.id === m.pic)?.label || 'on an earlier picture').toLowerCase();

/* ---------- the agreement on paper ---------- */
function paper(b) {
  const v = store.vehicle(b.vehicle), all = pictures(v), known = b.status === 'returned' ? b.marksIn || [] : store.marks(b.vehicle), has = new Set(known.map(markKey)), list = [...known, ...(b.marksOut || []).filter((m) => !has.has(markKey(m)))];
  // The four sides, then any other picture with a mark on it.
  const out = all.filter((p) => p.group === 'Outside'), four = ['front', 'left', 'back', 'right'].map((id) => out.find((p) => p.id === id)).filter(Boolean), first = four.length > 2 ? four : (out.length ? out : all).slice(0, 4), more = all.filter((p) => !first.includes(p) && list.some((m) => m.pic === p.id)).slice(0, 4);
  const shots = [...first, ...more].map((p) => ({ src: p.thumb && p.set ? p.set.split(' ')[0] : p.src, label: p.label, a: p.w ? p.w / p.h : 4 / 3, marks: list.flatMap((m, i) => (m.pic === p.id ? [{ i, x: m.x, y: m.y }] : [])) }));
  $('#sheet').replaceChildren(...agreement({ h, store, b, where, list, shots })); $('#paper').showModal(); $('#paper-page').scrollTop = 0;
}
$('#pp-print').addEventListener('click', () => { const t = document.title; document.title = `ApexDrive ${$('#sheet header p').textContent.toLowerCase()}`; print(); document.title = t; }); $('#pp-shut').addEventListener('click', () => $('#paper').close());

/* ---------- photographs ---------- */
let shot = 0, roll = [];
function photo(i) {
  shot = (i + roll.length) % roll.length; const p = roll[shot], im = $('#ph-img');
  im.width = p.w || 4; im.height = p.h || 3; im.removeAttribute('srcset'); im.src = p.src; im.alt = p.label; $('#ph-cap').textContent = p.label; $('#ph-n').textContent = `${shot + 1} of ${roll.length}`;
  $('#ph-by').replaceChildren(p.date ? `This vehicle on ${day(p.date)} ${p.date.slice(0, 4)}. ` : '', ...(p.by ? ['Photograph by ', h('a', { href: p.page, target: '_blank', rel: 'noopener' }, p.by), ', ', p.url ? h('a', { href: p.url, target: '_blank', rel: 'noopener' }, p.lic) : p.lic] : []));
}
function enlarge(v, id) { roll = pictures(v); if (!roll.length) return; photo(Math.max(0, roll.findIndex((p) => p.id === id))); $('#photos').showModal(); }
$('#see').addEventListener('click', () => enlarge(store.vehicle(onStage()), gallery.now?.id));
$('#ph-prev').addEventListener('click', () => photo(shot - 1)); $('#ph-next').addEventListener('click', () => photo(shot + 1)); $('#ph-shut').addEventListener('click', () => $('#photos').close());
$('#photos').addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') photo(shot - 1); if (e.key === 'ArrowRight') photo(shot + 1); });
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

/* ---------- scans ---------- */
function tellStage() { if (stage) for (const v of store.vehicles()) { const x = scanOf(v.id); stage.setScan(v.key, x && { url: x.url, data: x.data, fit: x.fit, length: x.length || v.length, wide: x.wide || v.wide, seen: x.seen }); } }
async function reload() { await loadScans(); tellStage(); at = null; refresh(); if (ui.view === 'book') settle(ui.vehicle); }
function visit(id) { ui.vehicle = id; ui.type = 'All'; ui.other = null; ui.way = null; at = null; if (ui.view === 'book') route(); else location.hash = ''; }

/* ---------- pages ---------- */
const admin = createAdmin({ $, h, say, store, calendar, thumb, reload, visit, off: () => ui.view !== 'admin' });
function route() {
  const v = location.hash.replace(/^#\/?/, ''), [page, ...rest] = v.split('/'); ui.view = page === 'rentals' ? page : ['admin', 'desk'].includes(page) ? 'admin' : 'book';
  for (const s of document.querySelectorAll('[data-view]')) s.hidden = s.dataset.view !== ui.view;
  for (const a of document.querySelectorAll('[data-nav]')) a.toggleAttribute('aria-current', a.dataset.nav === ui.view);
  if (ui.view === 'admin') { stop(); admin.show(rest.join('/')); } else { admin.leave(); $(ui.view === 'rentals' ? '#rent-stage' : '#book-stage').prepend(stageEl); }
  if (['cost', 'dates'].includes(v)) $(`#${v}-sec`).scrollIntoView(); else scrollTo(0, 0);
  refresh(); if (ui.view === 'book') settle(ui.vehicle);
}
function refresh() {
  if (!store.vehicle(ui.vehicle)) ui.vehicle = 'C002'; if (ui.other && !store.vehicle(ui.other)) ui.other = null;
  const n = store.state.bookings.filter((b) => b.customer === store.state.me && b.status !== 'returned').length; $('#nav-n').textContent = n ? String(n) : ''; $('#nav-n').hidden = !n;
  if (ui.view === 'book') { strip(); panel(); charts(); drawPins(); } if (ui.view === 'rentals') rentals(); if (ui.view === 'admin') admin.render();
}
store.subscribe(refresh);
$('#from').addEventListener('change', (e) => { const n = Math.max(1, days()); if (!isDate(e.target.value) || e.target.value < today()) { e.target.value = ui.from; return; } ui.from = e.target.value; if (ui.to <= ui.from) ui.to = add(ui.from, n); refresh(); });
$('#to').addEventListener('change', (e) => { if (isDate(e.target.value)) ui.to = e.target.value; refresh(); });
$('#with').addEventListener('change', (e) => compare(e.target.value));
$('#who').addEventListener('change', (e) => store.setMe(e.target.value));
$('#book-form').addEventListener('submit', (e) => { e.preventDefault(); const r = store.book({ vehicle: ui.vehicle, from: ui.from, to: ui.to, extras: ui.extras }); if (r.error) { $('#note').textContent = r.error; return; } ui.rental = r.booking.id; ui.extras = []; location.hash = '#rentals'; say(`${store.vehicle(r.booking.vehicle).name} booked from ${short(r.booking.from)}.`); });
addEventListener('hashchange', route);
let rw = innerWidth; addEventListener('resize', () => { if (innerWidth !== rw) { rw = innerWidth; if (ui.view === 'book') { charts(); if (ui.other) versus(); } else if (ui.view === 'admin') admin.render(); } });
route();

/* ---------- start ---------- */
loadScans().then(async () => { await admin.start(); at = null; refresh(); if (ui.view === 'book') await park(ui.vehicle); }).catch((e) => console.error(e)).finally(() => dispatchEvent(new Event('stage:ready')));
