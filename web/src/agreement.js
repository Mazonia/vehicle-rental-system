// The rental agreement as one A4 page: who, what, when, the price, the condition of the vehicle seen from every side, and room to write and sign.
import { money, tierOf, pointsFor } from './pricing.js';
import { between, parse, day } from './dates.js';

const KIND = { Car: 'Car', Truck: 'Truck or 4x4', Motorcycle: 'Motorcycle' };
const full = (d) => parse(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '');

export function agreement({ h, store, b, where, views, film }) {
  const v = store.vehicle(b.vehicle), who = store.customer(b.customer), n = between(b.from, b.to), back = b.status === 'returned', out = b.marksOut || store.marks(b.vehicle), fresh = b.status === 'booked' ? [] : store.fresh(b), known = back ? b.marksIn || [] : store.marks(b.vehicle), list = [...known, ...out.filter((m) => !known.some((x) => x.p.join() === m.p.join()))], isNew = (m) => fresh.some((x) => x.p.join() === m.p.join());
  const row = (k, x) => h('div', {}, h('dt', {}, k), h('dd', { class: x ? '' : 'fill' }, x || '')), electric = v.fuel === 'Electric';
  const level = () => (electric ? h('span', { class: 'unit' }, '%') : h('span', { class: 'level' }, ['Empty', '\u00bc', '\u00bd', '\u00be', 'Full'].map((t) => h('span', {}, h('i'), t))));
  const lines = b.lines.length ? b.lines : [{ label: 'Rental', amount: b.total }], sign = (t) => h('div', {}, h('h3', {}, t), h('p', {}, 'Renter'), h('p', {}, 'For ApexDrive'), h('p', {}, 'Date and time'));
  const pictures = h('div', { class: 'views' }), number = (i, m) => h('b', { class: isNew(m) ? 'no new' : 'no' }, String(i + 1));
  // Both rows share one scale, so the sides of the vehicle can be compared.
  if (views?.length) {
    const of = (k) => views.find((x) => x.name === k), rows = [[['left'], ['right']], of('top') ? [['top'], ['front', 'back']] : [['front'], ['back']]].map((r) => r.map((c) => c.map(of))), half = 88.5, mm = Math.min(47 / rows.reduce((t, r) => t + Math.max(...r.flat().map((x) => x.h)), 0), ...rows.flat().map((c) => (half - 6 * (c.length - 1)) / c.reduce((t, x) => t + x.w, 0)));
    pictures.append(...rows.map((r) => h('div', { class: 'views-row' }, r.map((c) => h('div', {}, c.map((x) => h('figure', { style: `--w:${(x.w * mm / half * 100).toFixed(2)}%;aspect-ratio:${(x.w / x.h).toFixed(4)}` }, x.canvas || h('span', { class: 'unseen' }, 'Not filmed'), x.marks.map((q) => h('span', { class: isNew(list[q.i]) ? 'no at new' : 'no at', style: `left:${(q.x * 100).toFixed(2)}%;top:${(q.y * 100).toFixed(2)}%` }, String(q.i + 1))), h('figcaption', {}, x.label))))))));
  } else if (film) pictures.append(h('div', { class: 'views-row even' }, film.src.map((src) => h('figure', {}, h('img', { src, alt: '' }))))), pictures.append(h('p', { class: 'small' }, film.note));
  return [
    h('header', {}, h('div', {}, h('h2', { id: 'pp-title' }, 'Rental agreement'), h('p', {}, `Rental ${b.id}`)), h('p', { class: 'mark-name' }, 'ApexDrive')),
    h('div', { class: 'pp-two' }, h('section', {}, h('h3', {}, 'Renter'), h('dl', {}, row('Name', who.name), row('Member', `${tierOf(who.points)}`), row('Address'), row('Phone'), row('Driving licence'))),
      h('section', {}, h('h3', {}, 'Vehicle'), h('dl', {}, row('Vehicle', `${v.name}, ${v.year}`), row('Kind', KIND[v.type]), row('Equipment', `${v.seats} seats, ${v.gearbox.toLowerCase()}`), row('Runs on', v.fuel), row('Registration')))),
    h('div', { class: 'pp-two' }, h('section', {}, h('h3', {}, 'Collection and return'), h('table', { class: 'readings' }, h('thead', {}, h('tr', {}, h('td'), h('th', { scope: 'col' }, 'Collection'), h('th', { scope: 'col' }, 'Return'))), h('tbody', {},
      h('tr', {}, h('th', { scope: 'row' }, 'Date'), h('td', {}, full(b.from)), h('td', {}, full(b.to))), h('tr', {}, h('th', { scope: 'row' }, 'Time'), h('td'), h('td')), h('tr', {}, h('th', { scope: 'row' }, 'Kilometres'), h('td'), h('td')), h('tr', {}, h('th', { scope: 'row' }, electric ? 'Charge' : 'Fuel'), h('td', {}, level()), h('td', {}, level()))))),
    h('section', {}, h('h3', {}, `Price for ${n} ${n === 1 ? 'day' : 'days'}`), h('table', { class: 'price' }, h('tbody', {}, lines.map((l) => h('tr', {}, h('td', {}, l.label), h('td', { class: 'num' }, money(l.amount)))), h('tr', { class: 'total' }, h('th', { scope: 'row' }, 'Total'), h('td', { class: 'num' }, money(b.total))))))),
    h('section', {}, h('h3', {}, back ? 'Condition at return' : 'Condition at collection'), pictures,
      list.length ? h('ol', { class: 'pp-marks' }, list.map((m, i) => h('li', {}, number(i, m), h('span', {}, `${m.kind}, ${where(m, v)}`), h('small', {}, isNew(m) ? 'New on this rental' : `Since ${day(m.since)}`)))) : h('p', {}, 'No marks were noted.'),
      h('p', { class: 'write' }, back ? 'Anything else seen at return' : 'Anything else seen at collection')),
    h('section', {}, h('h3', {}, 'What both sides agree'), h('ul', { class: 'terms' }, h('li', {}, 'Marks not listed as new were there before this rental. The renter does not pay for them.'), h('li', {}, 'At return both sides walk round the vehicle again. A mark that is not on this sheet is written down as new.'), h('li', {}, `When the vehicle is back, ${pointsFor(n)} points are added to the renter\u2019s account.`)), h('p', { class: 'write' }, 'Also agreed')),
    h('div', { class: 'pp-two sign' }, sign('Signed at collection'), sign('Signed at return')),
    h('p', { class: 'small foot' }, 'Sample document from a demonstration. It is not a contract.'),
  ];
}
