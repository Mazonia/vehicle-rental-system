import { TYPES } from './fleet.js';
import { quote, money, tierOf, EXTRAS, vehicleCost } from './pricing.js';
import { createStore, MARKS } from './store.js';
import { PHOTOS } from './photos.js';
import { scanOf, filmOf, faceOf, loadScans } from './scans.js';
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
const ui = { vehicle: 'C002', from: today(), to: add(today(), 3), extras: [], type: 'All', view: 'book', rental: null, kind: 'Scratch', other: null, film: null };
const days = () => (isDate(ui.from) && isDate(ui.to) ? between(ui.from, ui.to) : 0);
const say = (t) => { $('#live').textContent = ''; requestAnimationFrame(() => { $('#live').textContent = t; }); };
if (!store.free(ui.vehicle, ui.from, ui.to)) ui.to = add(ui.from, 2);

/* ---------- the stage ---------- */
const stageEl = $('#stage'), canvas = $('#stage canvas'), pins = $('#pins');
let stage = null, shown = null, walking = false;
const words = (v) => ({
  front: [`${money(v.rate)} a day`],
  left: [`${v.length.toFixed(2)} m long`],
  back: [v.carry].filter(Boolean),
  right: [`${v.seats} seats, ${v.gearbox.toLowerCase()}`, v.fuel],
});
// A vehicle can be shown as a model in the bay, by its own film, or both. Its film comes first when it is newer than the model.
const turn = createTurn($('#turn'), { moved: () => { $('#hint').hidden = true; } }), has3d = (v) => !v.own || !!scanOf(v.id), flat = () => stageEl.classList.contains('flat');
let at = null, asked = 0;
function filmFor(v) {
  const f = filmOf(v.id), s = scanOf(v.id); if (!f || (ui.view === 'book' && ui.other)) return null; if (!has3d(v) || flat()) return f;
  return (ui.film?.id === v.id ? ui.film.on : ui.view !== 'rentals' && !(s && s.date >= f.date)) ? f : null; // marks are noted on the model, so a rental opens with that
}
const wanted = (id) => { const v = store.vehicle(id); return [id, ui.view === 'book' ? ui.other : '', filmFor(v)?.frames[0], has3d(v), scanOf(id)?.url, !!stage].join(); };
const settle = (id) => { if (wanted(id) !== at) park(id); else drawPins(); };
const thumb = (v, w, t) => { const src = faceOf(v.id) || (v.own ? null : `assets/shots/${v.key}-s.webp`); return src ? h('img', { src, alt: '', width: String(w), height: String(t), loading: 'lazy' }) : h('span', { class: 'nopic' }, has3d(v) ? '3D model' : 'No pictures yet'); };
async function park(id) {
  const v = store.vehicle(id), f = filmFor(v), bare = !f && !has3d(v), mine = ++asked, poster = $('#stage-poster'), real = $('#real'); at = wanted(id); stop();
  poster.hidden = !!v.own; if (!v.own) { poster.src = `assets/shots/${v.key}.webp`; poster.alt = `${v.name} parked in a bay on a rooftop car park`; } $('#see').hidden = !pictures(v).length; $('#bare').hidden = !bare;
  real.hidden = !filmOf(id) || !has3d(v) || !stage || (ui.view === 'book' && !!ui.other); real.textContent = f ? 'See it in the bay' : 'See the film'; stageEl.classList.toggle('turning', !!f); stageEl.classList.toggle('empty', bare);
  if (f || bare) {
    if (stage?.seated) getOut(); shown = null; pins.hidden = $('#sit').hidden = true; stageEl.classList.remove('busy'); $('#hint').textContent = 'Drag to walk round'; $('#hint').hidden = bare; fillLot();
    if (f) { turn.resize(); $('#turn').setAttribute('aria-label', `Film of the ${v.name}. Use the left and right arrow keys to go round it.`); turn.set(f.frames[0], f.frames, f.closed); } else turn.clear(); return;
  }
  turn.clear(); if (!stage) return;
  stageEl.classList.add('busy');
  try {
    const o = ui.view === 'book' && ui.other && ui.other !== id ? store.vehicle(ui.other) : null;
    const g = await stage.show(v.key, o?.key); if (!g || mine !== asked) return; sideButtons();
    if (stage.seated) getOut(); stage.setSigns(v, words(v), o, o && words(o)); shown = id; $('#sit').textContent = seatWords(v); $('#sit').hidden = !!o || !stage.hasSeat(v.key); stageEl.classList.add('live'); drawPins(); kick(); fillLot();
  } catch { stageEl.classList.remove('live'); }
  stageEl.classList.remove('busy');
}
$('#real').addEventListener('click', () => { const id = ui.view === 'rentals' ? store.booking(ui.rental)?.vehicle : ui.vehicle; if (!id) return; ui.film = { id, on: !filmFor(store.vehicle(id)) }; park(id); });
// The rest of the fleet waits across the lane. A bay is empty when its vehicle is out on the dates chosen.
let lotOn = false;
function fillLot() {
  if (!stage || !lotOn) return; const own = ui.view === 'rentals' ? store.booking(ui.rental)?.vehicle : ui.vehicle, book = ui.view !== 'rentals', from = book ? ui.from : today(), n = book ? Math.max(1, days()) : 1;
  stage.park(store.vehicles().filter((v) => has3d(v) && v.id !== own && !(book && v.id === ui.other) && store.free(v.id, from, add(from, n))).map((v) => v.key)).then(kick);
}
/* ---------- in the seat ---------- */
const seatWords = (v) => (v.type === 'Motorcycle' ? 'Sit on it' : 'Sit inside');
let blink = 0;
// The picture dips to dark for a moment, as when a door shuts, and comes back from the other side.
function through(f) { clearTimeout(blink); if (still.matches) { f(); kick(); return; } $('#veil').classList.add('on'); blink = setTimeout(() => { f(); kick(); blink = setTimeout(() => $('#veil').classList.remove('on'), 90); }, 200); }
function seatUi(on) { stageEl.classList.toggle('seated', on); const b = $('#sit'), v = store.vehicle(shown || ui.vehicle); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? (v.type === 'Motorcycle' ? 'Get off' : 'Get out') : seatWords(v); $('#hint').textContent = on ? 'Drag to look round' : 'Drag to walk round'; $('#hint').hidden = false; $('#tag').hidden = true; }
function getOut() { stage.sit(false); seatUi(false); }
function sit() { if (!stage || !shown) return; const on = !stage.seated; stop(); through(() => { if (on && stage.sit(true)) { seatUi(true); say('You are in the seat. Drag or use the arrow keys to look round, Escape to get out.'); } else getOut(); movePins(); }); }
function turnHead(yaw, pitch) { const l = stage.look; l.yaw = Math.max(-2.3, Math.min(2.3, yaw)); l.pitch = Math.max(-0.95, Math.min(0.6, pitch)); stage.dirty = true; kick(); }

const still = matchMedia('(prefers-reduced-motion: reduce)');
let last = 0, running = false;
function kick() { if (!running && stage) { running = true; last = performance.now(); requestAnimationFrame(loop); } }
function loop(t) {
  const was = last, dt = Math.min(0.05, (t - was) / 1000); last = t;
  if (walking) { stage.goal.yaw += dt * 0.34 * walking; if (stage.arc && (stage.goal.yaw >= stage.arc[1] || stage.goal.yaw <= stage.arc[0])) walking = stage.goal.yaw >= stage.arc[1] ? -1 : 1; }
  if (still.matches) Object.assign(stage.view, stage.goal);
  const moving = stage.step(dt) || walking;
  let more = false; if (moving || stage.dirty) { stage.draw(); movePins(); more = stage.refine.on; } else more = stage.refine.more((t - was) / 1000);
  if ((moving || more) && document.visibilityState === 'visible') requestAnimationFrame(loop); else running = false;
}
// A scan is only shown from where it was filmed. At either end the stage says why the walk stops.
const filmed = (yaw) => !stage?.arc || (yaw = stage.nearest(yaw), yaw > stage.arc[0] - 0.12 && yaw < stage.arc[1] + 0.12);
function edge() { const a = stage.arc; if (!a || stage.seated || (stage.goal.yaw < a[1] && stage.goal.yaw > a[0])) return; $('#hint').textContent = 'Nobody filmed further round'; $('#hint').hidden = false; }
function sideButtons() { for (const b of document.querySelectorAll('[data-side]')) { const on = filmed(SIDES[b.dataset.side]); b.disabled = !on; b.title = on ? '' : 'This side was not filmed'; } }
function turnTo(yaw, eye) { stop(); const g = stage.goal; g.yaw = stage.nearest(yaw, g.yaw); if (eye) g.eye = eye; kick(); }
function stop() { walking = false; if (turn.playing) turn.play(false); $('#walk').setAttribute('aria-pressed', 'false'); $('#walk').textContent = 'Walk round'; }
const SIDES = { front: 0.0, left: Math.PI / 2, back: Math.PI, right: -Math.PI / 2 };
function wireStage() {
  let d = null; const pts = new Map(); let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e); if (pts.size === 1) d = { x: e.clientX, y: e.clientY, look: { ...stage.look }, yaw: stage.goal.yaw, eye: stage.goal.eye, moved: 0, id: e.pointerId }; else { d = null; pinch = 0; } try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse') hover(e); return; } pts.set(e.pointerId, e);
    if (pts.size === 2) { if (stage.seated) return; const [a, b] = [...pts.values()], q = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(q / pinch); pinch = q; return; }
    if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.moved = Math.max(d.moved, Math.hypot(dx, dy)); if (d.moved < 5) return;
    if (walking) stop(); $('#hint').hidden = true; $('#tag').hidden = true; canvas.classList.add('held');
    if (stage.seated) { const f = 1.5 / stage.size[1]; turnHead(d.look.yaw + dx * f, d.look.pitch + dy * f); return; }
    stage.goal.yaw = d.yaw - dx / stage.size[0] * 4.2; if (e.pointerType === 'mouse') stage.goal.eye = Math.min(2.7, Math.max(0.55, d.eye + dy / stage.size[1] * 2.6)); edge(); kick();
  });
  const up = (e) => { pts.delete(e.pointerId); canvas.classList.remove('held'); if (d && d.moved < 5 && e.type === 'pointerup') tap(e); d = null; pinch = 0; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { $('#tag').hidden = true; });
  canvas.addEventListener('keydown', (e) => {
    if (stage.seated) { const l = stage.look, m = { ArrowLeft: [0.2, 0], ArrowRight: [-0.2, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] }[e.key]; if (m) { e.preventDefault(); turnHead(l.yaw + m[0], l.pitch + m[1]); } return; }
    const k = { ArrowLeft: ['yaw', -0.26], ArrowRight: ['yaw', 0.26], ArrowUp: ['eye', 0.2], ArrowDown: ['eye', -0.2] }[e.key];
    if (k) { e.preventDefault(); stop(); $('#hint').hidden = true; stage.goal[k[0]] += k[1]; edge(); stage.goal.eye = Math.min(2.7, Math.max(0.55, stage.goal.eye)); kick(); }
    if (e.key === '+' || e.key === '=') zoom(1.15); if (e.key === '-') zoom(1 / 1.15);
  });
  for (const b of document.querySelectorAll('[data-side]')) b.addEventListener('click', () => turnTo(SIDES[b.dataset.side], 1.55));
  $('#sit').addEventListener('click', sit); addEventListener('keydown', (e) => { if (e.key === 'Escape' && stage.seated && !document.querySelector('dialog[open]')) sit(); });
  new ResizeObserver(() => { stage.resize(); kick(); }).observe(stageEl);
  document.addEventListener('visibilitychange', () => { stage.dirty = true; kick(); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stageEl.classList.remove('live'); });
  canvas.addEventListener('webglcontextrestored', () => { stageEl.classList.add('live'); stage.dirty = true; kick(); });
}
// A scan is as sharp as its film. Closer than this it turns soft, and the close-ups show more.
function zoom(f) { if (turn.count) return turn.zoom(f); if (!stage) return; stage.goal.zoom = Math.min(stage.current?.userData.scan ? 1.6 : 2.4, Math.max(0.8, stage.goal.zoom * f)); kick(); }

$('#walk').addEventListener('click', () => { if (walking || turn.playing) return stop(); if (turn.count) turn.play(true); else if (stage) walking = 1; else return; $('#hint').hidden = true; $('#walk').setAttribute('aria-pressed', 'true'); $('#walk').textContent = 'Stop'; kick(); });
$('#zin').addEventListener('click', () => zoom(1.25)); $('#zout').addEventListener('click', () => zoom(0.8)); $('#turn').addEventListener('pointerdown', stop);

// A parked vehicle says what it is under the pointer, and comes over when pressed.
let hovering = 0;
function parkedAt(e) { if (!stage || stage.seated || ui.view !== 'book') return null; const r = canvas.getBoundingClientRect(), key = stage.pickParked(e.clientX - r.left, e.clientY - r.top); return key ? store.vehicles().find((v) => v.key === key) : null; }
function hover(e) { if (hovering) return; hovering = requestAnimationFrame(() => { hovering = 0; const v = parkedAt(e), t = $('#tag'), r = canvas.getBoundingClientRect(); t.hidden = !v; canvas.classList.toggle('over', !!v); if (v) { t.textContent = `${v.name}, ${money(v.rate)} a day`; const w = t.offsetWidth; t.style.transform = `translate(${Math.min(r.width - w - 8, Math.max(8, e.clientX - r.left - w / 2)).toFixed(0)}px,${Math.max(8, e.clientY - r.top - 48).toFixed(0)}px)`; } }); }

/* ---------- marks on the bodywork ---------- */
const active = () => (ui.view === 'rentals' ? store.booking(ui.rental) : null);
function pinList() { const b = active(); if (b?.status === 'returned') return b.marksIn || []; return store.marks(shown || ui.vehicle); }
function drawPins() {
  const b = active(), fresh = new Set(b && b.status !== 'booked' ? store.fresh(b).map((m) => m.p.join()) : []);
  pins.replaceChildren(...pinList().map((m, i) => h('span', { class: fresh.has(m.p.join()) ? 'pin new' : 'pin', title: `${m.kind}, noted ${day(m.since)}` }, String(i + 1)))); movePins();
}
function movePins() { if (!stage || !shown) return; pins.hidden = stage.seated || !!stage.beside; if (pins.hidden) return; const list = pinList(); [...pins.children].forEach((e, i) => { const q = stage.project(list[i].p, list[i].n); e.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`; e.classList.toggle('off', !q.on); }); }
function tap(e) {
  if (stage.seated) return; const near = parkedAt(e); if (near) { $('#tag').hidden = true; choose(near.id); say(`${near.name} is in the bay.`); return; }
  const b = active(); if (!b || b.status === 'returned') return;
  const r = canvas.getBoundingClientRect(), hit = stage.pick(e.clientX - r.left, e.clientY - r.top);
  if (!hit) return say('Tap on the vehicle itself to note a mark.');
  store.addMark(b.vehicle, { kind: ui.kind, ...hit }); say(`${ui.kind} noted as mark ${store.marks(b.vehicle).length}.`);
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
  const sel = $('#with'); sel.replaceChildren(h('option', { value: '' }, 'no other'), ...store.vehicles().filter((v) => v.id !== ui.vehicle && has3d(v)).map((v) => h('option', { value: v.id, selected: v.id === ui.other }, v.name)));
  $('.with').hidden = !has3d(store.vehicle(ui.vehicle)); $('#types').hidden = $('#fleet').hidden = !!ui.other; $('#versus').hidden = !ui.other; if (ui.other) versus();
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
function compare(id) { ui.other = id && id !== ui.vehicle ? id : null; strip(); park(ui.vehicle); if (stage && ui.other) { stop(); turnTo(0.5, 1.6); } }
function choose(id, scroll) { if (id === ui.other || !has3d(store.vehicle(id))) ui.other = null; ui.vehicle = id; strip(); panel(); charts(); park(id); if (scroll) $('#main').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' }); }
function panel() {
  const v = store.vehicle(ui.vehicle), n = days(), s = status(v), me = store.me();
  $('#v-name').textContent = v.name; $('#v-spec').textContent = spec(v);
  $('#facts').replaceChildren(...[['Seats', v.seats], ['Gearbox', v.gearbox], ['Runs on', v.fuel], ['Length', `${v.length.toFixed(2)} m`], v.carry && ['Carries', v.carry], (filmOf(v.id) || scanOf(v.id)) && [filmOf(v.id) ? 'Filmed' : 'Shown as scanned', (([a, b]) => `${day(a)} ${b}`)([(filmOf(v.id) || scanOf(v.id)).date, (filmOf(v.id) || scanOf(v.id)).date.slice(0, 4)])]].filter(Boolean).map(([k, x]) => h('div', {}, h('dt', {}, k), h('dd', {}, String(x)))));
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
  const marks = pinListFor(b), fresh = new Set(b.status === 'booked' ? [] : store.fresh(b).map((m) => m.p.join())), v = store.vehicle(b.vehicle), marked = has3d(v), can = b.status !== 'returned' && marked;
  $('#check').replaceChildren(...[
    h('div', { class: 'check-head' }, h('h2', {}, { booked: 'Walk round it and note what is already there', out: 'Bringing it back? Walk round it once more', returned: 'How it came back' }[b.status]),
      h('p', {}, { booked: marked ? 'Pick a kind of mark, then tap the vehicle where you see it. The sheet is kept with your rental, so old damage is never yours.' : 'This vehicle has no 3D model to mark. Its dated pictures are kept as the record of its condition.', out: `Anything noted now is listed as new since ${day(b.from)}.`, returned: fresh.size ? `${fresh.size} new ${fresh.size === 1 ? 'mark' : 'marks'} on this rental.` : 'No new marks on this rental.' }[b.status])),
    can && h('div', { class: 'seg', role: 'group', 'aria-label': 'Kind of mark' }, MARKS.map((k) => h('button', { type: 'button', 'aria-pressed': String(ui.kind === k), onclick: () => { ui.kind = k; rentals(); } }, k))),
    h('ol', { class: 'marks' }, marks.length ? marks.map((m, i) => h('li', {}, h('span', { class: fresh.has(m.p.join()) ? 'no new' : 'no' }, String(i + 1)), h('button', { type: 'button', class: 'link', onclick: () => stage && turnTo(Math.atan2(m.p[0] + m.n[0] * 2, m.p[2] + m.n[2] * 2), 1.4) }, `${m.kind}, ${where(m, v)}`), h('small', {}, fresh.has(m.p.join()) ? 'New' : `Since ${day(m.since)}`), can && m.since === today() && (b.status === 'booked' || fresh.has(m.p.join())) && h('button', { type: 'button', class: 'x', 'aria-label': `Remove mark ${i + 1}`, onclick: () => store.removeMark(b.vehicle, i) }, 'Remove'))) : h('li', { class: 'quiet' }, 'No marks noted.')),
    h('div', { class: 'acts' }, b.status === 'booked' && h('button', { type: 'button', class: 'btn go', disabled: b.from > today(), onclick: () => { store.handOver(b.id); say('Sheet agreed. The vehicle is out with you.'); } }, 'Agree and take the keys'), b.status === 'booked' && h('button', { type: 'button', class: 'btn', onclick: () => { store.cancel(b.id); say('Booking cancelled.'); } }, 'Cancel'),
      b.status === 'out' && h('button', { type: 'button', class: 'btn go', onclick: () => { const r = store.takeBack(b.id); say(`Returned with ${r.fresh || 'no'} new ${r.fresh === 1 ? 'mark' : 'marks'}. ${r.points} points added.`); } }, 'Hand back the keys'), b.status === 'returned' && h('button', { type: 'button', class: 'btn', onclick: () => { ui.view = 'book'; location.hash = ''; choose(b.vehicle, true); } }, 'Rent it again'), h('button', { type: 'button', class: 'btn', onclick: () => paper(b) }, 'Agreement'), b.status === 'booked' && b.from > today() && h('p', { class: 'quiet' }, `The keys are ready on ${short(b.from)}.`))].filter(Boolean));
  settle(b.vehicle);
}
const pinListFor = (b) => (b.status === 'returned' ? b.marksIn || [] : store.marks(b.vehicle));
function where(m, v) {
  const z = m.p[2] / (v.length / 2), side = m.n[1] > 0.75 ? (z > 0.35 ? 'bonnet' : m.p[1] > v.height * 0.8 ? 'roof' : 'top') : Math.abs(m.n[2]) > Math.abs(m.n[0]) ? (m.n[2] > 0 ? 'front' : 'back') : `${m.n[0] > 0 ? 'left' : 'right'} side`;
  return side.endsWith('side') ? `${side}, ${z > 0.33 ? 'towards the front' : z < -0.33 ? 'towards the back' : 'middle'}` : side;
}

/* ---------- the agreement on paper ---------- */
async function paper(b) {
  const v = store.vehicle(b.vehicle), f = filmOf(v.id), known = b.status === 'returned' ? b.marksIn || [] : store.marks(b.vehicle), list = [...known, ...(b.marksOut || []).filter((m) => !known.some((x) => x.p.join() === m.p.join()))], quarter = f && (f.closed ? f.frames.length / 4 : (f.frames.length - 1) / 3);
  const film = f ? { src: [0, 1, 2, 3].map((i) => f.frames[Math.round(i * quarter) % f.frames.length]), note: `Pictures of this vehicle from ${day(f.date)} ${f.date.slice(0, 4)}.` } : v.own ? null : { src: [`assets/shots/${v.key}.webp`], note: '' };
  const put = (views) => $('#sheet').replaceChildren(...agreement({ h, store, b, where, views, film })); let shut = false; $('#paper').addEventListener('close', () => { shut = true; }, { once: true });
  put(null); $('#pp-print').disabled = has3d(v) && !!stage; $('#paper').showModal(); $('#paper-page').scrollTop = 0;
  if (stage && has3d(v)) { const views = await stage.views(v.key, list).catch(() => null); if (!shut && views) put(views); $('#pp-print').disabled = false; }
}
$('#pp-print').addEventListener('click', () => { const t = document.title; document.title = `ApexDrive ${$('#sheet header p').textContent.toLowerCase()}`; print(); document.title = t; }); $('#pp-shut').addEventListener('click', () => $('#paper').close());

/* ---------- photographs ---------- */
let shot = 0, roll = [];
// Close-ups of the vehicle itself come first, then photographs of the same model.
const pictures = (v) => [...(filmOf(v.id)?.shots || []), ...(scanOf(v.id)?.shots || []).filter((s) => !filmOf(v.id)?.shots.some((x) => x.src === s.src)), ...(PHOTOS[v.key] || []).map((p, i) => ({ ...p, src: `assets/photos/${v.key}-${i + 1}.webp` }))];
function photo(i) {
  shot = (i + roll.length) % roll.length; const p = roll[shot], im = $('#ph-img');
  im.width = p.w; im.height = p.h; im.src = p.src; im.alt = p.t; $('#ph-cap').textContent = p.t; $('#ph-n').textContent = `${shot + 1} of ${roll.length}`;
  $('#ph-by').replaceChildren(p.date ? `This vehicle on ${day(p.date)} ${p.date.slice(0, 4)}. ` : '', ...(p.by ? ['Photograph by ', h('a', { href: p.page, target: '_blank', rel: 'noopener' }, p.by), ', ', p.url ? h('a', { href: p.url, target: '_blank', rel: 'noopener' }, p.lic) : p.lic.toLowerCase()] : []));
}
$('#see').addEventListener('click', () => { stop(); roll = pictures(store.vehicle(ui.view === 'rentals' ? store.booking(ui.rental)?.vehicle || ui.vehicle : ui.vehicle)); if (!roll.length) return; photo(0); $('#photos').showModal(); });
$('#ph-prev').addEventListener('click', () => photo(shot - 1)); $('#ph-next').addEventListener('click', () => photo(shot + 1)); $('#ph-shut').addEventListener('click', () => $('#photos').close());
$('#photos').addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') photo(shot - 1); if (e.key === 'ArrowRight') photo(shot + 1); });
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

/* ---------- scans ---------- */
let sc = null; // the vehicle being scanned: { v, walk, shots, own, busy }
function tellStage() { for (const v of store.vehicles()) { const x = scanOf(v.id); stage?.setScan(v.key, x && { url: x.url, data: x.data, far: x.far, fit: x.fit, length: x.length || v.length, wide: x.wide || v.wide, seen: x.seen }); } }
async function reload() { await loadScans(); tellStage(); at = null; refresh(); if (ui.view === 'book') settle(ui.vehicle); }
function visit(id) { ui.vehicle = id; ui.type = 'All'; ui.other = null; ui.film = null; at = null; if (ui.view === 'book') route(); else location.hash = ''; }

/* ---------- pages ---------- */
const admin = createAdmin({ $, h, say, store, calendar, thumb, reload, visit, off: () => ui.view !== 'admin' });
function route() {
  const v = location.hash.replace(/^#\/?/, ''), [page, ...rest] = v.split('/'); ui.view = page === 'rentals' ? page : ['admin', 'desk'].includes(page) ? 'admin' : 'book';
  for (const s of document.querySelectorAll('[data-view]')) s.hidden = s.dataset.view !== ui.view;
  for (const a of document.querySelectorAll('[data-nav]')) a.toggleAttribute('aria-current', a.dataset.nav === ui.view);
  if (stage?.seated) getOut(); $('#tag').hidden = true; canvas.classList.remove('over');
  if (ui.view === 'admin') { stop(); admin.show(rest.join('/')); } else { admin.leave(); $(ui.view === 'rentals' ? '#rent-stage' : '#book-stage').prepend(stageEl); }
  if (['cost', 'dates'].includes(v)) $(`#${v}-sec`).scrollIntoView(); else scrollTo(0, 0);
  refresh(); if (ui.view === 'book') settle(ui.vehicle);
}
function refresh() {
  if (!store.vehicle(ui.vehicle)) ui.vehicle = 'C002'; if (ui.other && !store.vehicle(ui.other)) ui.other = null;
  const n = store.state.bookings.filter((b) => b.customer === store.state.me && b.status !== 'returned').length; $('#nav-n').textContent = n ? String(n) : ''; $('#nav-n').hidden = !n;
  if (ui.view === 'book') { strip(); panel(); charts(); drawPins(); fillLot(); } if (ui.view === 'rentals') rentals(); if (ui.view === 'admin') admin.render();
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
const scansReady = loadScans().then(async () => { await admin.start(); at = null; refresh(); if (ui.view === 'book') settle(ui.vehicle); });
(async () => {
  const ready = () => dispatchEvent(new Event('stage:ready'));
  try {
    const small = Math.min(innerWidth, innerHeight) < 700, conn = navigator.connection;
    if (conn?.saveData) throw new Error('saving data');
    await document.fonts.load('800 40px Overpass').catch(() => {});
    const { createStage } = await import('./scene.js');
    stage = await createStage(canvas, { base: 'assets/', small }); window.__stage = stage;
    stage.wake = kick; await scansReady; tellStage(); stage.resize(); wireStage(); if (!still.matches) stage.view.yaw = 1.25;
    at = null; await park(ui.view === 'rentals' && ui.rental ? store.booking(ui.rental).vehicle : ui.vehicle);
    if (!small) setTimeout(() => { lotOn = true; fillLot(); }, 600);
  } catch (e) { stage = null; stageEl.classList.add('flat'); at = null; settle(ui.view === 'rentals' && ui.rental ? store.booking(ui.rental).vehicle : ui.vehicle); console.info('Showing still pictures instead of the 3D view.', e && e.message); }
  ready();
})();
