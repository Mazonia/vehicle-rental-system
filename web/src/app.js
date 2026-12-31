import { TYPES } from './fleet.js';
import { quote, money, tierOf, EXTRAS, vehicleCost } from './pricing.js';
import { createStore, MARKS } from './store.js';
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
const ui = { vehicle: 'C002', from: today(), to: add(today(), 3), extras: [], type: 'All', view: 'book', rental: null, kind: 'Scratch', tab: 'today', said: '' };
const days = () => (isDate(ui.from) && isDate(ui.to) ? between(ui.from, ui.to) : 0);
const say = (t) => { $('#live').textContent = ''; requestAnimationFrame(() => { $('#live').textContent = t; }); };
if (!store.free(ui.vehicle, ui.from, ui.to)) ui.to = add(ui.from, 2);

/* ---------- the stage ---------- */
const stageEl = $('#stage'), canvas = $('#stage canvas'), pins = $('#pins');
let stage = null, shown = null, walking = false;
const words = (v) => ({
  front: [`${money(v.rate)} a day`],
  left: [`${v.length.toFixed(2)} m long`],
  back: [v.carry],
  right: [`${v.seats} seats, ${v.gearbox.toLowerCase()}`, v.fuel],
});
async function park(id) {
  const v = store.vehicle(id); $('#stage-poster').src = `assets/shots/${v.key}.webp`; $('#stage-poster').alt = `${v.name} parked in a bay on a rooftop car park`;
  if (!stage) return;
  stageEl.classList.add('busy');
  try {
    const g = await stage.show(v.key); if (!g) return;
    stage.setSigns(v, words(v)); shown = id; stageEl.classList.add('live'); drawPins(); kick();
  } catch { stageEl.classList.remove('live'); }
  stageEl.classList.remove('busy');
}
const still = matchMedia('(prefers-reduced-motion: reduce)');
let last = 0, running = false;
function kick() { if (!running && stage) { running = true; last = performance.now(); requestAnimationFrame(loop); } }
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (walking) stage.goal.yaw += dt * 0.34;
  if (still.matches) Object.assign(stage.view, stage.goal);
  const moving = stage.step(dt) || walking;
  if (moving || stage.dirty) { stage.draw(); movePins(); }
  if (moving && document.visibilityState === 'visible') requestAnimationFrame(loop); else running = false;
}
function turnTo(yaw, eye) { stop(); const g = stage.goal, two = Math.PI * 2; g.yaw = yaw + Math.round((g.yaw - yaw) / two) * two; if (eye) g.eye = eye; kick(); }
function stop() { walking = false; $('#walk').setAttribute('aria-pressed', 'false'); $('#walk').textContent = 'Walk round'; }
const SIDES = { front: 0.0, left: Math.PI / 2, back: Math.PI, right: -Math.PI / 2 };
function wireStage() {
  let d = null; const pts = new Map(); let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e); if (pts.size === 1) d = { x: e.clientX, y: e.clientY, yaw: stage.goal.yaw, eye: stage.goal.eye, moved: 0, id: e.pointerId }; else { d = null; pinch = 0; } try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
    if (pts.size === 2) { const [a, b] = [...pts.values()], q = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(q / pinch); pinch = q; return; }
    if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.moved = Math.max(d.moved, Math.hypot(dx, dy)); if (d.moved < 5) return;
    if (walking) stop(); $('#hint').hidden = true; canvas.classList.add('held');
    stage.goal.yaw = d.yaw - dx / stage.size[0] * 4.2; if (e.pointerType === 'mouse') stage.goal.eye = Math.min(2.7, Math.max(0.55, d.eye + dy / stage.size[1] * 2.6)); kick();
  });
  const up = (e) => { pts.delete(e.pointerId); canvas.classList.remove('held'); if (d && d.moved < 5 && e.type === 'pointerup') tap(e); d = null; pinch = 0; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: ['yaw', -0.26], ArrowRight: ['yaw', 0.26], ArrowUp: ['eye', 0.2], ArrowDown: ['eye', -0.2] }[e.key];
    if (k) { e.preventDefault(); stop(); stage.goal[k[0]] += k[1]; stage.goal.eye = Math.min(2.7, Math.max(0.55, stage.goal.eye)); kick(); }
    if (e.key === '+' || e.key === '=') zoom(1.15); if (e.key === '-') zoom(1 / 1.15);
  });
  for (const b of document.querySelectorAll('[data-side]')) b.addEventListener('click', () => turnTo(SIDES[b.dataset.side], 1.55));
  $('#walk').addEventListener('click', () => { if (walking) return stop(); walking = true; $('#hint').hidden = true; $('#walk').setAttribute('aria-pressed', 'true'); $('#walk').textContent = 'Stop'; kick(); });
  $('#zin').addEventListener('click', () => zoom(1.25)); $('#zout').addEventListener('click', () => zoom(0.8));
  new ResizeObserver(() => { stage.resize(); kick(); }).observe(stageEl);
  document.addEventListener('visibilitychange', () => { stage.dirty = true; kick(); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stageEl.classList.remove('live'); });
  canvas.addEventListener('webglcontextrestored', () => { stageEl.classList.add('live'); stage.dirty = true; kick(); });
}
function zoom(f) { stage.goal.zoom = Math.min(2.4, Math.max(0.8, stage.goal.zoom * f)); kick(); }

/* ---------- marks on the bodywork ---------- */
const active = () => (ui.view === 'rentals' ? store.booking(ui.rental) : null);
function pinList() { const b = active(); if (b?.status === 'returned') return b.marksIn || []; return store.marks(shown || ui.vehicle); }
function drawPins() {
  const b = active(), fresh = new Set(b && b.status !== 'booked' ? store.fresh(b).map((m) => m.p.join()) : []);
  pins.replaceChildren(...pinList().map((m, i) => h('span', { class: fresh.has(m.p.join()) ? 'pin new' : 'pin', title: `${m.kind}, noted ${day(m.since)}` }, String(i + 1)))); movePins();
}
function movePins() { if (!stage || !shown) return; const list = pinList(); [...pins.children].forEach((e, i) => { const q = stage.project(list[i].p, list[i].n); e.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`; e.classList.toggle('off', !q.on); }); }
function tap(e) {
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
  const box = $('#fleet'), at = box.scrollLeft;
  box.replaceChildren(...store.vehicles().filter((v) => ui.type === 'All' || v.type === ui.type).map((v) => {
    const s = status(v);
    return h('li', {}, h('button', { type: 'button', class: 'veh', 'aria-pressed': String(v.id === ui.vehicle), onclick: () => choose(v.id) },
      h('img', { src: `assets/shots/${v.key}-s.webp`, alt: '', width: '240', height: '150', loading: 'lazy' }), h('b', {}, v.name), h('span', {}, `${money(v.rate)} a day`), h('small', { class: s.ok ? 'ok' : 'no' }, s.t)));
  })); box.scrollLeft = at;
}
function choose(id, scroll) { ui.vehicle = id; strip(); panel(); charts(); park(id); if (scroll) $('#main').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' }); }
function panel() {
  const v = store.vehicle(ui.vehicle), n = days(), s = status(v), me = store.me();
  $('#v-name').textContent = v.name; $('#v-spec').textContent = spec(v);
  $('#facts').replaceChildren(...[['Seats', v.seats], ['Gearbox', v.gearbox], ['Runs on', v.fuel], ['Length', `${v.length.toFixed(2)} m`], ['Carries', v.carry]].map(([k, x]) => h('div', {}, h('dt', {}, k), h('dd', {}, String(x)))));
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
  const list = store.state.bookings.filter((b) => b.customer === me.id).sort((a, b) => ['out', 'booked', 'returned'].indexOf(a.status) - ['out', 'booked', 'returned'].indexOf(b.status) || (a.from < b.from ? -1 : 1));
  if (!list.some((b) => b.id === ui.rental)) ui.rental = list[0]?.id ?? null;
  const b = store.booking(ui.rental);
  $('#points').replaceChildren(h('p', {}, h('b', {}, `${me.points} points`), ` ${tier} member`), h('div', { class: 'meter', role: 'img', 'aria-label': next ? `${me.points} of ${next} points` : 'Gold reached' }, h('i', { style: `width:${next ? Math.max(2, (me.points - from) / (next - from) * 100) : 100}%` })),
    h('p', { class: 'quiet' }, next ? `${next - me.points} more for ${next === 500 ? 'Silver, 10% off every rental' : 'Gold, 15% off every rental'}.` : '15% off every rental.'));
  $('#my-list').replaceChildren(...(list.length ? list.map((x) => { const v = store.vehicle(x.vehicle); return h('li', {}, h('button', { type: 'button', class: 'mine', 'aria-pressed': String(x.id === ui.rental), onclick: () => { ui.rental = x.id; rentals(); } }, h('img', { src: `assets/shots/${v.key}-s.webp`, alt: '', width: '120', height: '75' }), h('span', {}, h('b', {}, v.name), h('span', {}, `${day(x.from)} to ${day(x.to)}, ${money(x.total)}`), h('small', { class: x.status }, STATUS[x.status])))); }) : [h('li', { class: 'empty' }, h('p', {}, 'No rentals yet.'), h('a', { class: 'btn', href: '#' }, 'Choose a vehicle'))]));
  $('#check').hidden = !b; $('#rent-stage').classList.toggle('none', !b); if (!b) return;
  const marks = pinListFor(b), fresh = new Set(b.status === 'booked' ? [] : store.fresh(b).map((m) => m.p.join())), v = store.vehicle(b.vehicle), can = b.status !== 'returned';
  $('#check').replaceChildren(
    h('div', { class: 'check-head' }, h('h2', {}, { booked: 'Walk round it and note what is already there', out: 'Bringing it back? Walk round it once more', returned: 'How it came back' }[b.status]),
      h('p', {}, { booked: 'Pick a kind of mark, then tap the vehicle where you see it. The sheet is kept with your rental, so old damage is never yours.', out: `Anything noted now is listed as new since ${day(b.from)}.`, returned: fresh.size ? `${fresh.size} new ${fresh.size === 1 ? 'mark' : 'marks'} on this rental.` : 'No new marks on this rental.' }[b.status])),
    can && h('div', { class: 'seg', role: 'group', 'aria-label': 'Kind of mark' }, MARKS.map((k) => h('button', { type: 'button', 'aria-pressed': String(ui.kind === k), onclick: () => { ui.kind = k; rentals(); } }, k))),
    h('ol', { class: 'marks' }, marks.length ? marks.map((m, i) => h('li', {}, h('span', { class: fresh.has(m.p.join()) ? 'no new' : 'no' }, String(i + 1)), h('button', { type: 'button', class: 'link', onclick: () => stage && turnTo(Math.atan2(m.p[0] + m.n[0] * 2, m.p[2] + m.n[2] * 2), 1.4) }, `${m.kind}, ${where(m, v)}`), h('small', {}, fresh.has(m.p.join()) ? 'New' : `Since ${day(m.since)}`), can && m.since === today() && (b.status === 'booked' || fresh.has(m.p.join())) && h('button', { type: 'button', class: 'x', 'aria-label': `Remove mark ${i + 1}`, onclick: () => store.removeMark(b.vehicle, i) }, 'Remove'))) : h('li', { class: 'quiet' }, 'No marks noted.')),
    h('div', { class: 'acts' }, b.status === 'booked' && h('button', { type: 'button', class: 'btn go', disabled: b.from > today(), onclick: () => { store.handOver(b.id); say('Sheet agreed. The vehicle is out with you.'); } }, 'Agree and take the keys'), b.status === 'booked' && h('button', { type: 'button', class: 'btn', onclick: () => { store.cancel(b.id); say('Booking cancelled.'); } }, 'Cancel booking'),
      b.status === 'out' && h('button', { type: 'button', class: 'btn go', onclick: () => { const r = store.takeBack(b.id); say(`Returned with ${r.fresh || 'no'} new ${r.fresh === 1 ? 'mark' : 'marks'}. ${r.points} points added.`); } }, 'Hand back the keys'), b.status === 'booked' && b.from > today() && h('p', { class: 'quiet' }, `The keys are ready on ${short(b.from)}.`)));
  if (shown !== b.vehicle) park(b.vehicle); else drawPins();
}
const pinListFor = (b) => (b.status === 'returned' ? b.marksIn || [] : store.marks(b.vehicle));
function where(m, v) {
  const z = m.p[2] / (v.length / 2), side = m.n[1] > 0.75 ? (z > 0.35 ? 'bonnet' : m.p[1] > v.height * 0.8 ? 'roof' : 'top') : Math.abs(m.n[2]) > Math.abs(m.n[0]) ? (m.n[2] > 0 ? 'front' : 'back') : `${m.n[0] > 0 ? 'left' : 'right'} side`;
  return side.endsWith('side') ? `${side}, ${z > 0.33 ? 'towards the front' : z < -0.33 ? 'towards the back' : 'middle'}` : side;
}

/* ---------- desk ---------- */
function desk() {
  const t = today(), B = store.state.bookings, row = (b, act) => { const v = store.vehicle(b.vehicle), late = b.status === 'out' && b.to < t; return h('tr', {}, h('th', { scope: 'row' }, v.name), h('td', {}, store.customer(b.customer).name), h('td', { class: late ? 'late' : '' }, late ? `Late since ${day(b.to)}` : b.status === 'out' ? `Back ${short(b.to)}` : `${short(b.from)}, ${between(b.from, b.to)} ${between(b.from, b.to) === 1 ? 'day' : 'days'}`), h('td', { class: 'num' }, money(b.total)), h('td', { class: 'act' }, act)); };
  const btn = (label, f) => h('button', { type: 'button', class: 'btn small', onclick: f }, label);
  const out = B.filter((b) => b.status === 'out').sort((a, b) => (a.to < b.to ? -1 : 1)), soon = B.filter((b) => b.status === 'booked').sort((a, b) => (a.from < b.from ? -1 : 1));
  $('#d-out').replaceChildren(...(out.length ? out.map((b) => row(b, btn('Take back', () => { const r = store.takeBack(b.id); say(`Taken back. ${r.points} points added.`); }))) : [none('Nothing is out.')]));
  $('#d-soon').replaceChildren(...(soon.length ? soon.map((b) => row(b, b.from <= t ? btn('Hand over', () => store.handOver(b.id)) : btn('Cancel', () => store.cancel(b.id)))) : [none('No bookings ahead.')]));
  const due = out.filter((b) => b.to <= t).length, go = soon.filter((b) => b.from <= t).length, free = store.vehicles().filter((v) => store.free(v.id, t, add(t, 1))).length;
  $('#d-sum').textContent = `${out.length} out, ${due} due back today, ${go} to hand over, ${free} of ${store.vehicles().length} free now.`;
  $('#d-veh').replaceChildren(...store.vehicles().map((v) => h('tr', {}, h('th', { scope: 'row' }, h('img', { src: `assets/shots/${v.key}-s.webp`, alt: '', width: '64', height: '40' }), v.name), h('td', {}, TYPES[v.type]), h('td', {}, String(store.marks(v.id).length)),
    h('td', {}, h('label', { class: 'rate' }, '$', h('input', { type: 'number', min: '1', max: '5000', step: '1', value: String(v.rate), 'aria-label': `Day rate for ${v.name}`, onchange: (e) => { if (!store.setRate(v.id, e.target.value)) { e.target.value = v.rate; say('Enter a rate from 1 to 5,000.'); } } }))),
    h('td', {}, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !v.off, onchange: (e) => store.setOff(v.id, !e.target.checked) }), h('span', {}, 'On the road'))))));
  $('#d-cus').replaceChildren(...store.state.customers.map((c) => h('tr', {}, h('th', { scope: 'row' }, c.name), h('td', {}, tierOf(c.points)), h('td', { class: 'num' }, c.points.toLocaleString('en-US')), h('td', { class: 'num' }, String(B.filter((b) => b.customer === c.id).length)), h('td', { class: 'act' }, c.id === store.state.me ? h('small', {}, 'Renting now') : btn('Rent as', () => store.setMe(c.id))))));
  calendar($('#cal-desk'));
}
const none = (t) => h('tr', {}, h('td', { colspan: '5', class: 'quiet' }, t));

/* ---------- pages ---------- */
function route() {
  const v = location.hash.replace(/^#\/?/, ''); ui.view = ['rentals', 'desk'].includes(v) ? v : 'book';
  for (const s of document.querySelectorAll('[data-view]')) s.hidden = s.dataset.view !== ui.view;
  for (const a of document.querySelectorAll('[data-nav]')) a.toggleAttribute('aria-current', a.dataset.nav === ui.view);
  if (ui.view !== 'desk') $(ui.view === 'rentals' ? '#rent-stage' : '#book-stage').prepend(stageEl);
  if (['cost', 'dates'].includes(v)) $(`#${v}-sec`).scrollIntoView(); else scrollTo(0, 0);
  refresh(); if (ui.view === 'book' && shown !== ui.vehicle) park(ui.vehicle); else drawPins();
}
function refresh() {
  const n = store.state.bookings.filter((b) => b.customer === store.state.me && b.status !== 'returned').length; $('#nav-n').textContent = n ? String(n) : ''; $('#nav-n').hidden = !n;
  if (ui.view === 'book') { strip(); panel(); charts(); drawPins(); } if (ui.view === 'rentals') rentals(); if (ui.view === 'desk') desk();
}
store.subscribe(refresh);
$('#from').addEventListener('change', (e) => { const n = Math.max(1, days()); if (!isDate(e.target.value) || e.target.value < today()) { e.target.value = ui.from; return; } ui.from = e.target.value; if (ui.to <= ui.from) ui.to = add(ui.from, n); refresh(); });
$('#to').addEventListener('change', (e) => { if (isDate(e.target.value)) ui.to = e.target.value; refresh(); });
$('#who').addEventListener('change', (e) => store.setMe(e.target.value));
$('#book-form').addEventListener('submit', (e) => { e.preventDefault(); const r = store.book({ vehicle: ui.vehicle, from: ui.from, to: ui.to, extras: ui.extras }); if (r.error) { $('#note').textContent = r.error; return; } ui.rental = r.booking.id; ui.extras = []; location.hash = '#rentals'; say(`${store.vehicle(r.booking.vehicle).name} booked from ${short(r.booking.from)}.`); });
$('#add-customer').addEventListener('submit', (e) => { e.preventDefault(); const i = $('#c-name'), c = store.addCustomer(i.value); if (c) { i.value = ''; say(`${c.name} added.`); } else say('Enter a name of at least two letters.'); });
$('#reset').addEventListener('click', () => { if ($('#reset').dataset.sure) { store.reset(); delete $('#reset').dataset.sure; $('#reset').textContent = 'Reset the sample data'; say('Sample data reset.'); } else { $('#reset').dataset.sure = 1; $('#reset').textContent = 'Press again to clear every change'; } });
addEventListener('hashchange', route);
let rw = innerWidth; addEventListener('resize', () => { if (innerWidth !== rw) { rw = innerWidth; if (ui.view === 'book') charts(); else if (ui.view === 'desk') desk(); } });
route();

/* ---------- start ---------- */
(async () => {
  const ready = () => dispatchEvent(new Event('stage:ready'));
  try {
    const small = Math.min(innerWidth, innerHeight) < 700, conn = navigator.connection;
    if (conn?.saveData) throw new Error('saving data');
    await document.fonts.load('800 40px Overpass').catch(() => {});
    const { createStage } = await import('./scene.js');
    stage = await createStage(canvas, { base: 'assets/', small }); window.__stage = stage;
    stage.resize(); wireStage(); if (!still.matches) stage.view.yaw = 1.25;
    await park(ui.view === 'rentals' && ui.rental ? store.booking(ui.rental).vehicle : ui.vehicle);
  } catch (e) { stage = null; stageEl.classList.add('flat'); console.info('Showing still pictures instead of the 3D view.', e && e.message); }
  ready();
})();
