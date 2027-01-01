// The admin: today's keys, the vehicles and their films, customers and the report.
import { GEARBOX, FUEL, usual } from './fleet.js';
import { tierOf, money } from './pricing.js';
import { report } from './store.js';
import { today, add, between, short, day } from './dates.js';
import { helper, scanOf, filmOf, shotsOf, keep, forget, fitTo, call, post, jobs } from './scans.js';
import { createCapture } from './capture.js';

export const PARTS = ['today', 'vehicles', 'add', 'film', 'customers', 'report'];
const spelled = (d) => `${day(d)} ${d.slice(0, 4)}`;

export function createAdmin({ $, h, say, store, calendar, thumb, reload, visit, off }) {
  const btn = (label, f, cls = 'small', more = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick: f, ...more }, label), none = (t) => h('tr', {}, h('td', { colspan: '5', class: 'quiet' }, t)), go = (p) => { location.hash = `#admin${p ? `/${p}` : ''}`; };
  let part = 'today', film = null, me = helper ? null : { in: true }, work = [], timer = 0, waiting = null, shownJobs = '', shownSteps = '';
  const jobOf = (id) => work.find((j) => j.vehicle === id && !['done', 'failed'].includes(j.state)), lastOf = (id) => work.find((j) => j.vehicle === id);

  const cap = createCapture({ $, h, done: async (id) => {
    if (!helper) { await reload(id); say('Saved.'); return visit(id); }
    waiting = id; await watch(); render();
  } });

  // What a visitor finds when they open this vehicle.
  function seen(v) {
    const f = filmOf(v.id), s = scanOf(v.id), j = jobOf(v.id), n = shotsOf(v.id).length, pics = `${n} ${n === 1 ? 'photograph' : 'photographs'}`;
    if (j) return j.state === 'sending' ? 'Pictures are being sent' : f ? `Film from ${day(f.date)}. The 3D scan is being made` : 'Pictures are being put in order';
    if (f) return `${s ? 'Film and 3D scan' : 'Film'}${n ? ` and ${pics}` : ''}, ${spelled(s && s.date > f.date ? s.date : f.date)}`; if (n) return `${pics}, ${spelled(shotsOf(v.id)[0].date)}`; if (s) return v.own || s.own ? `3D scan, ${spelled(s.date)}` : 'Sample photographs and a 3D scan';
    return v.own ? 'No pictures yet' : 'Sample photographs';
  }

  /* ---------- today ---------- */
  function todayPart() {
    const t = today(), B = store.state.bookings, row = (b, act) => { const v = store.vehicle(b.vehicle), late = b.status === 'out' && b.to < t, n = between(b.from, b.to); return h('tr', {}, h('th', { scope: 'row' }, v.name), h('td', {}, store.customer(b.customer).name), h('td', { class: late ? 'late' : '' }, late ? `Late since ${day(b.to)}` : b.status === 'out' ? `Back ${short(b.to)}` : `${short(b.from)}, ${n} ${n === 1 ? 'day' : 'days'}`), h('td', { class: 'num' }, money(b.total)), h('td', { class: 'act' }, act)); };
    const out = B.filter((b) => b.status === 'out').sort((a, b) => (a.to < b.to ? -1 : 1)), soon = B.filter((b) => b.status === 'booked').sort((a, b) => (a.from < b.from ? -1 : 1)), all = store.vehicles();
    $('#d-out').replaceChildren(...(out.length ? out.map((b) => row(b, btn('Take back', () => { const r = store.takeBack(b.id); say(`Taken back. ${r.points} points added.`); }))) : [none('Nothing is out.')]));
    $('#d-soon').replaceChildren(...(soon.length ? soon.map((b) => row(b, b.from <= t ? btn('Hand over', () => store.handOver(b.id)) : btn('Cancel', () => store.cancel(b.id)))) : [none('No bookings ahead.')]));
    $('#d-sum').textContent = `${out.length} out, ${out.filter((b) => b.to <= t).length} due back today, ${soon.filter((b) => b.from <= t).length} to hand over, ${all.filter((v) => store.free(v.id, t, add(t, 1))).length} of ${all.length} free now.`;
    calendar($('#cal-desk'));
  }

  /* ---------- vehicles ---------- */
  function vehiclesPart() {
    const all = store.vehicles(), n = all.filter((v) => filmOf(v.id) || shotsOf(v.id).length).length;
    $('#a-count').textContent = `${all.length} vehicles. ${n || 'None'} ${n === 1 ? 'has' : 'have'} pictures of your own.`;
    $('#a-list').replaceChildren(...all.map((v) => h('li', {}, thumb(v, 112, 70),
      h('div', { class: 'a-name' }, h('b', {}, v.name), h('span', {}, seen(v))),
      h('label', { class: 'rate' }, '$', h('input', { type: 'number', min: '1', max: '5000', step: '1', value: String(v.rate), 'aria-label': `Day rate for ${v.name}`, onchange: (e) => { if (!store.setRate(v.id, e.target.value)) { e.target.value = v.rate; say('Enter a rate from 1 to 5,000.'); } } }), h('span', {}, 'a day')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !v.off, 'aria-label': `${v.name} is on the road`, onchange: (e) => store.setOff(v.id, !e.target.checked) }), h('span', { 'aria-hidden': 'true' }, 'On the road')),
      h('a', { class: 'btn small', href: `#admin/film/${v.id}`, 'aria-label': `Pictures of the ${v.name}` }, 'Change the pictures'))));
  }
  const form = $('#a-form'); let measured = false;
  const options = (sel, list) => sel.replaceChildren(...list.map(([v, t]) => h('option', { value: v }, t)));
  options(form.elements.type, [['Car', 'Car'], ['Truck', 'Truck or 4x4'], ['Motorcycle', 'Motorcycle']]); options(form.elements.gearbox, GEARBOX.map((x) => [x, x])); options(form.elements.fuel, FUEL.map((x) => [x, x]));
  form.elements.type.addEventListener('change', () => { const t = form.elements.type.value; if (!measured) form.elements.long.value = usual(t); if (['2', '5'].includes(form.elements.seats.value)) form.elements.seats.value = t === 'Motorcycle' ? 2 : 5; });
  form.elements.long.addEventListener('input', () => { measured = true; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); const { long, ...f } = Object.fromEntries(new FormData(form)), x = { ...f, length: long }, bad = $('#a-bad'); bad.textContent = '';
    try {
      let v; if (helper) { const r = await post('api/vehicles', { ...x, year: +x.year, rate: +x.rate, seats: +x.seats, length: +x.length }); await shared(); v = store.vehicle(r.id); if (!v) throw new Error('The vehicle could not be saved.'); } else { const r = store.addVehicle(x); if (r.error) throw new Error(r.error); v = r.vehicle; }
      say(`${v.name} added.`); go(`film/${v.id}`);
    } catch (err) { bad.textContent = err.message; }
  });
  const shared = async () => { if (helper) store.setAdded(await call('api/vehicles').catch(() => store.state.added)); };

  /* ---------- one vehicle: film it, or take the film away ---------- */
  let own = null; // a scan made elsewhere, while it is being placed
  function filmPart() {
    const v = store.vehicle(film); if (!v) return go('vehicles'); const f = filmOf(v.id), s = scanOf(v.id), j = jobOf(v.id), l = lastOf(v.id), p = shotsOf(v.id), mine = f || p.length || s?.own || (helper && s && !s.url.startsWith('assets/'));
    $('#f-name').textContent = v.name; $('#f-seen').textContent = `Visitors see: ${seen(v).replace(/^./, (c) => (/^3D/.test(seen(v)) ? c : c.toLowerCase()))}.`;
    $('#f-acts').replaceChildren(...[(f || s || p.length || !v.own) && btn('See it as a visitor', () => visit(v.id), ''), mine && !j && sure('Remove these pictures', 'Press again to remove them', async () => { await forget(v.id); cap.close(); await reload(v.id); say('The pictures are removed.'); }), v.own && !j && sure('Remove the vehicle', 'Press again to remove it', () => gone(v))].filter(Boolean));
    const line = $('#f-job'); line.hidden = !(j || (l?.state === 'failed'));
    if (j) line.replaceChildren(h('b', {}, j.film ? 'The pictures are on the site.' : 'One moment.'), h('span', {}, j.film && j.state === 'waiting' ? ' The 3D scan is waiting for another one to finish.' : ` ${j.step || (j.film ? 'The 3D scan is being made' : 'The pictures are being put in order')}. You can leave this page.`));
    else if (l?.state === 'failed') line.replaceChildren(h('b', {}, l.film ? 'The film is on the site. A 3D scan could not be made from it.' : 'That did not work.'), h('span', {}, ` ${l.step}`));
    if (cap.busy) line.hidden = true; else if (j) cap.close(); else if (me?.in) cap.open(v); $('#f-more').hidden = !!j;
  }
  // Removing asks for a second press.
  const sure = (label, again, f) => btn(label, async (e) => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = again; return; } b.disabled = true; try { await f(); } catch (x) { say(x.message); b.disabled = false; } }, '');
  async function gone(v) {
    if (store.busy(v.id)) return say(`The ${v.name} is booked or out. Take it back or cancel the booking first.`);
    if (helper) { await call(`api/vehicles/${v.id}`, { method: 'DELETE' }); await shared(); } else { await forget(v.id).catch(() => {}); store.removeVehicle(v.id); } cap.close(); go('vehicles'); await reload(v.id); say(`${v.name} removed.`);
  }
  const told = $('#o-say'), place = async () => { try { const v = store.vehicle(film); own.fit = fitTo(own.read, v.length, own.tip, own.turn); await keep({ vehicle: v.id, data: own.data, fit: own.fit, date: today() }); own = null; await reload(v.id); visit(v.id); } catch (x) { told.textContent = x.message; } };
  $('#o-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 4e8) { told.textContent = 'That file is too large.'; return; } told.textContent = 'Reading the model';
    try { const { readScan } = await import('./scan.js'), data = await f.arrayBuffer(); own = { data, read: await readScan(data), tip: /\.(ply|splat)$/i.test(f.name) ? 2 : 0, turn: 0 }; fitTo(own.read, store.vehicle(film).length, own.tip); $('#o-place').hidden = false; $('#o-turn').value = 0; told.textContent = 'The model is ready.'; } catch (x) { own = null; $('#o-place').hidden = true; told.textContent = x.message; }
  });
  $('#o-tip').addEventListener('click', () => { own.tip = (own.tip + 1) % 4; told.textContent = `Tipped by ${own.tip * 90} degrees.`; }); $('#o-turn').addEventListener('input', (e) => { own.turn = +e.target.value; }); $('#o-go').addEventListener('click', place);

  /* ---------- a phone as the camera ---------- */
  $('#p-go').addEventListener('click', async () => {
    const box = $('#p-code'); box.replaceChildren(h('p', { class: 'quiet' }, 'One moment'));
    try {
      const [{ url }, { default: qrcode }] = await Promise.all([post('api/phone', { vehicle: film }), import('qrcode-generator')]), q = qrcode(0, 'M'); q.addData(url); q.make(); const n = q.getModuleCount(), k = 6, c = h('canvas', { role: 'img', 'aria-label': 'Code for the phone\u2019s camera' }); c.width = c.height = (n + 8) * k;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#171b1e'; for (let r = 0; r < n; r++) for (let i = 0; i < n; i++) if (q.isDark(r, i)) x.fillRect((i + 4) * k, (r + 4) * k, k, k);
      box.replaceChildren(c, h('p', {}, 'Point the phone\u2019s camera at this and open the link. The phone has to be on the same Wi-Fi. The link works for ten minutes. If Windows asks whether Python may accept connections, allow it for private networks.'));
    } catch (e) { box.replaceChildren(h('p', { class: 'cap-bad' }, e.message)); }
  });
  $('#f-public').hidden = helper; if (helper) $('#a-kept').textContent = 'Vehicles and pictures are shared with everyone who opens this address. Customers, bookings and changed prices are samples kept in each browser.';

  /* ---------- customers and report ---------- */
  function customersPart() { const B = store.state.bookings; $('#d-cus').replaceChildren(...store.state.customers.map((c) => h('tr', {}, h('th', { scope: 'row' }, c.name), h('td', {}, tierOf(c.points)), h('td', { class: 'num' }, c.points.toLocaleString('en-US')), h('td', { class: 'num' }, String(B.filter((b) => b.customer === c.id).length)), h('td', { class: 'act' }, c.id === store.state.me ? h('small', {}, 'Renting now') : btn('Rent as', () => store.setMe(c.id)))))); }
  function reportPart() {
    const R = report(store.vehicles(), store.state.bookings), most = Math.max(1, ...R.rows.map((x) => x.out)); $('#d-rep-sum').textContent = `${R.out} days out across the fleet. ${R.rentals} rentals finished and brought in ${money(R.taken)}.`;
    $('#d-rep tbody').replaceChildren(...R.rows.map((x) => h('tr', {}, h('th', { scope: 'row' }, x.name), h('td', { class: 'days', title: `${x.name}: out ${x.out} of ${R.span} days` }, h('span', {}, h('i', { style: `width:calc((100% - 36px)*${(x.out / most).toFixed(3)})` }), h('b', {}, String(x.out)))), h('td', { class: 'num' }, String(x.rentals)), h('td', { class: 'num' }, money(x.taken)))));
  }
  $('#add-customer').addEventListener('submit', (e) => { e.preventDefault(); const i = $('#c-name'), c = store.addCustomer(i.value); if (c) { i.value = ''; say(`${c.name} added.`); } else say('Enter a name of at least two letters.'); });
  $('#reset').addEventListener('click', (e) => { const b = e.currentTarget; if (b.dataset.sure) { store.reset(); delete b.dataset.sure; b.textContent = 'Reset the sample data'; say('The sample bookings are back as they were.'); } else { b.dataset.sure = 1; b.textContent = 'Press again to clear every booking'; } });

  /* ---------- the admin computer ---------- */
  async function watch() {
    clearTimeout(timer); if (!helper || !me?.in) return; work = await jobs(); const now = JSON.stringify(work.map((j) => [j.job, j.state, j.film]));
    if (now !== shownJobs) { const first = !shownJobs; shownJobs = now; if (!first || waiting) { await shared(); await reload(waiting); } }
    const w = waiting && lastOf(waiting); if (w && (w.film || w.state === 'failed')) { const id = waiting; waiting = null; if (w.film && (filmOf(id) || shotsOf(id).length)) { visit(id); say(w.state === 'failed' || !w.model ? 'The pictures are on the site.' : 'The film is on the site. A 3D scan is being made and appears by itself.'); return again(); } }
    // Drawn again only when something changed, so nobody loses what they are typing.
    const steps = now + work.map((j) => j.step).join('|'); if (steps !== shownSteps) { shownSteps = steps; if (!off() && !document.activeElement?.matches('#a-list input, #a-form *')) render(); } again();
  }
  function again() { clearTimeout(timer); if (!off() || work.some((j) => !['done', 'failed'].includes(j.state))) timer = setTimeout(watch, waiting ? 700 : 4000); } // a film can also arrive from a phone

  function render() {
    const parts = { today: todayPart, vehicles: vehiclesPart, film: filmPart, customers: customersPart, report: reportPart }, shut = helper && !me?.in;
    $('#a-shut').hidden = !shut || !me; for (const p of document.querySelectorAll('[data-part]')) p.hidden = shut || p.dataset.part !== part; for (const a of document.querySelectorAll('[data-menu]')) a.toggleAttribute('aria-current', a.dataset.menu === (['add', 'film'].includes(part) ? 'vehicles' : part));
    if (!shut) parts[part]?.();
  }
  return {
    async start() { if (!helper) return; me = await call('api/me').catch(() => ({ in: false })); await shared(); $('#f-phone').hidden = !me.here; if (me.in && !me.models) { $('#f-public').hidden = false; $('#f-public').textContent = 'The 3D tools are not set up on this computer, so vehicles are shown by their films and pictures. The guide in the scan folder tells how to add them.'; } await watch(); if (!off()) render(); },
    render,
    show(path) {
      const [p, id] = path.split('/'), was = part; part = PARTS.includes(p) ? p : 'today'; if (part !== 'film') { cap.close(); film = null; } else if (film !== id) { cap.close(); film = id; own = null; $('#o-place').hidden = true; told.textContent = ''; $('#p-code').replaceChildren(); }
      if (part === 'add' && was !== 'add') { form.reset(); measured = false; form.elements.long.value = usual('Car'); form.elements.seats.value = 5; $('#a-bad').textContent = ''; }
      render(); if (helper && me?.in) again(); if (part === 'add') form.elements.name.focus({ preventScroll: true });
    },
    leave() { cap.close(); film = null; },
  };
}
