// The photographs of a vehicle, one large and the rest in a rail beside it. With two vehicles the same view of both is shown.
const near = (a, b) => a && (a.find((p) => p.id === b?.id) || a.find((p) => p.label === b?.label) || a.find((p) => p.group === b?.group) || a[0]);

export function createGallery({ h, view, rail, label, prev, next, picked = () => {}, tapped = () => {} }) {
  let sets = [], at = 0, pins = [], key = '', run = 0;
  const main = () => sets[0]?.pics || [], now = () => main()[at] || null;
  // A picture shaped much like the stage fills it. Others, such as upright ones, are shown whole.
  function shape(fig) { const a = +fig.dataset.a, r = fig.getBoundingClientRect(); if (r.width && r.height) fig.classList.toggle('whole', Math.max(a / (r.width / r.height), r.width / r.height / a) > 1.42); }
  const sizes = new ResizeObserver((list) => { for (const e of list) shape(e.target); });
  function measure(fig, w, t) { fig.dataset.a = (w / t).toFixed(4); fig.style.setProperty('--a', fig.dataset.a); shape(fig); }

  function figure(set, p, i) {
    const img = h('img', { alt: `${set.name}: ${p.label.toLowerCase()}`, src: p.src, srcset: p.set || null, sizes: p.set ? (sets.length > 1 ? '(max-width:860px) 50vw, 36vw' : '(max-width:860px) 100vw, 64vw') : null, draggable: 'false', decoding: 'async' });
    const frame = h('div', { class: 'frame' }, img, h('div', { class: 'pins' })), fig = h('figure', { class: 'shot' }, frame, sets.length > 1 && h('figcaption', {}, h('b', {}, set.name), h('span', {}, p.label)));
    fig.style.setProperty('--y', `${p.y ?? 50}%`); measure(fig, p.w || 4, p.h || 3); if (!p.w) img.addEventListener('load', () => measure(fig, img.naturalWidth, img.naturalHeight), { once: true });
    frame.addEventListener('click', (e) => { if (moved) return; const r = frame.getBoundingClientRect(); tapped({ set: i, pic: p, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); });
    return fig;
  }
  // The old picture stays until the new one can be drawn, so nothing flashes.
  async function draw() {
    const mine = ++run, p = now(); mark(); if (!p) { view.replaceChildren(); return; }
    const figs = sets.map((s, i) => figure(s, i ? near(s.pics, p) : p, i)); label.textContent = p.label;
    await Promise.race([Promise.all(figs.map((f) => f.querySelector('img').decode().catch(() => {}))), new Promise((ok) => setTimeout(ok, 1500))]); if (mine !== run) return;
    sizes.disconnect(); view.replaceChildren(...figs); for (const f of figs) { shape(f); sizes.observe(f); } drawPins();
    for (const d of [1, -1]) { const q = main()[(at + d + main().length) % main().length]; if (q && q !== p) { const im = new Image(); if (q.set) { im.sizes = figs[0].querySelector('img').sizes; im.srcset = q.set; } im.src = q.src; } }
  }
  function drawPins() { const p = now(), box = view.querySelector('.pins'); if (box) box.replaceChildren(...(sets.length > 1 ? [] : pins.filter((m) => m.pic === p?.id).map((m) => h('span', { class: m.fresh ? 'pin new' : 'pin', title: m.title, style: `left:${(m.x * 100).toFixed(2)}%;top:${(m.y * 100).toFixed(2)}%` }, String(m.n))))); count(); }
  function count() { for (const b of rail.querySelectorAll('button')) { const n = pins.filter((m) => m.pic === b.dataset.id).length, c = b.querySelector('i'); c.textContent = n ? String(n) : ''; c.hidden = !n; } }
  function mark() {
    for (const [i, b] of [...rail.querySelectorAll('button')].entries()) { const on = i === at; b.setAttribute('aria-pressed', String(on)); if (on) { const r = rail.getBoundingClientRect(), q = b.getBoundingClientRect(); if (q.top < r.top || q.bottom > r.bottom) rail.scrollTop += q.top - r.top - (r.height - q.height) / 2; if (q.left < r.left || q.right > r.right) rail.scrollLeft += q.left - r.left - (r.width - q.width) / 2; } }
  }
  function build() {
    const groups = []; main().forEach((p, i) => { const g = groups.at(-1); if (g?.[0] === p.group) g[1].push([p, i]); else groups.push([p.group, [[p, i]]]); });
    rail.replaceChildren(...groups.map(([name, list]) => h('div', { role: 'group', 'aria-label': name }, h('h3', {}, name), h('ul', {}, list.map(([p, i]) => h('li', {}, h('button', { type: 'button', 'data-id': p.id, 'aria-label': p.label, title: p.label, onclick: () => go(i) }, h('img', { src: p.thumb || p.src, alt: '', width: '96', height: '72', draggable: 'false' }), h('i', { hidden: true }))))))));
    for (const b of [prev, next]) b.hidden = main().length < 2;
  }
  function go(i, quiet) { const n = main().length; if (!n) return; at = (i + n) % n; draw(); if (!quiet) picked(now()); }

  // A sideways stroke turns to the next picture.
  let from = null, moved = false;
  view.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; moved = false; });
  view.addEventListener('pointerup', (e) => { if (!from) return; const dx = e.clientX - from.x, dy = e.clientY - from.y; from = null; moved = Math.hypot(dx, dy) > 8; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) go(at + (dx < 0 ? 1 : -1)); });
  view.addEventListener('pointercancel', () => { from = null; });
  view.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); go(at + d); } });
  prev.addEventListener('click', () => go(at - 1)); next.addEventListener('click', () => go(at + 1));

  return {
    get now() { return now(); }, get all() { const p = now(); return p ? sets.map((s, i) => (i ? near(s.pics, p) : p)).filter(Boolean) : []; }, get index() { return at; },
    // Opens on the same view as the vehicle before, so that vehicles can be compared one after another.
    set(list, want) {
      const k = JSON.stringify(list.map((s) => [s.id, s.pics.map((p) => p.src)])); if (k === key && !want) return; const old = now(), same = list[0]?.id === sets[0]?.id; sets = list; if (k !== key) build(); key = k;
      const to = want || (old && (same || old.group !== 'Close up') ? near(main(), old) : null); at = Math.max(0, main().indexOf(typeof to === 'string' ? main().find((p) => p.id === to) : to)); return draw();
    },
    pins(list) { pins = list; drawPins(); },
    open(id) { const i = main().findIndex((p) => p.id === id); if (i >= 0) go(i); return i >= 0; },
  };
}
