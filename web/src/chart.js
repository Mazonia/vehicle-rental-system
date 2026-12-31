import { vehicleCost, money } from './pricing.js';
const NS = 'http://www.w3.org/2000/svg';
const el = (n, a = {}, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; return e; };

// Rental cost by number of days: the chosen vehicle in ink, the rest as context.
export function costChart(host, { vehicles, chosen, days, onPick }) {
  const W = host.clientWidth || 700, H = Math.max(300, Math.min(400, W * 0.5)), small = W < 560, m = { l: 56, r: small ? 14 : 176, t: 14, b: 40 }, MAX = 21;
  const top = Math.ceil(Math.max(...vehicles.map((v) => vehicleCost(v.type, v.rate, MAX))) / 500) * 500;
  const x = (d) => m.l + (d - 1) / (MAX - 1) * (W - m.l - m.r), y = (c) => H - m.b - c / top * (H - m.t - m.b);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `Cost of ${chosen.name} for 1 to ${MAX} days compared with the other vehicles` });
  for (let c = 0; c <= top; c += 500) { svg.append(el('line', { x1: m.l, x2: W - m.r, y1: y(c), y2: y(c), class: c ? 'grid' : 'axis' }), el('text', { x: m.l - 10, y: y(c) + 4, class: 'tick', 'text-anchor': 'end' }, '$' + c.toLocaleString('en-US'))); }
  for (const d of [1, 7, 14, 21]) svg.append(el('text', { x: x(d), y: H - 14, class: 'tick', 'text-anchor': d === 1 ? 'start' : d === MAX ? 'end' : 'middle' }, d === 1 ? '1 day' : `${d} days`));
  const path = (v) => { let s = ''; for (let d = 1; d <= MAX; d++) { if (d === 8 && v.type === 'Car') s += `M${x(d)} ${y(vehicleCost(v.type, v.rate, d))}`; else s += `${d === 1 ? 'M' : 'L'}${x(d)} ${y(vehicleCost(v.type, v.rate, d))}`; } return s; };
  const ends = [];
  for (const v of vehicles) if (v.id !== chosen.id) { svg.append(el('path', { d: path(v), class: 'other' })); ends.push({ v, y: y(vehicleCost(v.type, v.rate, MAX)) }); }
  svg.append(el('path', { d: path(chosen), class: 'mine' })); ends.push({ v: chosen, y: y(vehicleCost(chosen.type, chosen.rate, MAX)), mine: true });
  if (!small) {
    ends.sort((a, b) => a.y - b.y); for (let k = 0; k < 40; k++) for (let i = 1; i < ends.length; i++) { const gap = 17 - (ends[i].y - ends[i - 1].y); if (gap > 0) { ends[i].y += gap / 2; ends[i - 1].y -= gap / 2; } }
    for (const e of ends) svg.append(el('text', { x: W - m.r + 12, y: e.y + 4, class: e.mine ? 'end mine-t' : 'end' }, e.v.name));
  }
  if (chosen.type === 'Car') { const yy = y(vehicleCost('Car', chosen.rate, 8)); svg.append(el('line', { x1: x(7), x2: x(8), y1: y(vehicleCost('Car', chosen.rate, 7)), y2: yy, class: 'step' }), el('text', { x: x(8) + 4, y: yy + 26, class: 'note' }, '10% off from day 8')); }
  const cross = el('g'), line = el('line', { y1: m.t, y2: H - m.b, class: 'cross' }), dot = el('circle', { r: 5.5, class: 'dot' }), lab = el('text', { class: 'read' }); cross.append(line, dot, lab); svg.append(cross);
  const set = (d) => { const c = vehicleCost(chosen.type, chosen.rate, d), px = x(d), right = px < W - m.r - 130; line.setAttribute('x1', px); line.setAttribute('x2', px); dot.setAttribute('cx', px); dot.setAttribute('cy', y(c)); lab.setAttribute('x', px + (right ? 12 : -12)); lab.setAttribute('text-anchor', right ? 'start' : 'end'); lab.setAttribute('y', Math.max(y(c) - 16, 26)); lab.textContent = `${d} ${d === 1 ? 'day' : 'days'}, ${money(c)}`; };
  set(Math.min(Math.max(days, 1), MAX));
  const from = (e) => { const r = svg.getBoundingClientRect(); return Math.min(MAX, Math.max(1, Math.round((((e.clientX - r.left) / r.width * W) - m.l) / (W - m.l - m.r) * (MAX - 1) + 1))); };
  svg.addEventListener('pointermove', (e) => set(from(e))); svg.addEventListener('pointerleave', () => set(Math.min(days, MAX))); svg.addEventListener('click', (e) => onPick(from(e)));
  host.replaceChildren(svg);
}
