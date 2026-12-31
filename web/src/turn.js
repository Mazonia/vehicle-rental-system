// The film of a vehicle as a walk round it: dragging moves through the pictures, which are kept in the order they were taken.
export function createTurn(canvas, { moved = () => {} } = {}) {
  const ctx = canvas.getContext('2d'), dim = document.createElement('canvas'), dimCtx = dim.getContext('2d'); dim.width = 24; dim.height = 16;
  let pics = [], key = null, closed = false, at = 0, goal = 0, zoom = 1, playing = 0, running = false, last = 0, W = 0, H = 0, run = 0, drawn = null;
  const n = () => pics.length, wrap = (i) => ((i % n()) + n()) % n(), ready = (p) => p && p.complete && p.naturalWidth > 0;
  // While the rest is loading, the nearest picture that has arrived stands in.
  function near(i) { for (let d = 0; d < n(); d++) for (const s of [1, -1]) { const j = i + d * s, p = pics[closed ? wrap(j) : j]; if (ready(p)) return p; } return null; }
  function draw() {
    if (!n() || !W) return; const p = near(closed ? wrap(Math.round(at)) : Math.round(at)); if (!p) return; if (p === drawn && !draw.force) return; drawn = p; draw.force = false;
    const w = canvas.width, h = canvas.height, a = p.naturalWidth / p.naturalHeight, b = w / h, odd = Math.max(a / b, b / a) > 1.45;
    if (odd) { dimCtx.drawImage(p, 0, 0, dim.width, dim.height); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(dim, 1, 1, dim.width - 2, dim.height - 2, 0, 0, w, h); ctx.fillStyle = 'rgba(16,19,20,.42)'; ctx.fillRect(0, 0, w, h); }
    // An upright film on a wide screen keeps its whole height; one close to the screen's shape fills it.
    const k = (odd ? Math.min(w / p.naturalWidth, h / p.naturalHeight) : Math.max(w / p.naturalWidth, h / p.naturalHeight)) * zoom, x = p.naturalWidth * k, y = p.naturalHeight * k;
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(p, (w - x) / 2, (h - y) / 2, x, y);
  }
  function loop(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (playing) { goal += playing * dt * n() / 14; if (!closed && (goal >= n() - 1 || goal <= 0)) playing = goal <= 0 ? 1 : -1; }
    if (!closed) goal = Math.min(n() - 1, Math.max(0, goal)); at += (goal - at) * (1 - Math.exp(-dt * 14)); if (Math.abs(goal - at) < 0.01) at = goal; draw();
    if ((playing || at !== goal) && canvas.isConnected) requestAnimationFrame(loop); else running = false;
  }
  function kick() { if (running || !n()) return; running = true; last = performance.now(); requestAnimationFrame(loop); }
  const api = {
    get key() { return key; }, get count() { return n(); }, get at() { return at; }, get closed() { return closed; }, get playing() { return !!playing; },
    // Loads the first picture, then the rest a few at a time.
    async set(id, urls, ring) {
      if (id === key) return; key = id; closed = ring; at = goal = 0; zoom = 1; playing = 0; drawn = null; const mine = ++run; pics = urls.map(() => null); let i = 0;
      const next = async () => { while (i < urls.length && mine === run) { const j = i++, p = new Image(); p.src = urls[j]; try { await p.decode(); } catch { continue; } if (mine !== run) return; pics[j] = p; if (j === 0 || Math.round(at) === j) { draw.force = true; draw(); } } };
      await Promise.all([next(), next(), next(), next()]);
    },
    clear() { run++; key = null; pics = []; playing = 0; drawn = null; },
    move(by) { playing = 0; goal += by * n(); kick(); moved(); }, play(on) { playing = on ? 1 : 0; kick(); },
    zoom(f) { zoom = Math.min(2, Math.max(1, zoom * f)); draw.force = true; draw(); },
    resize() { const r = canvas.parentElement.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); if (!r.width) return; W = r.width; H = r.height; const w = Math.round(W * d), h = Math.round(H * d); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } draw.force = true; draw(); },
  };
  let from = null;
  canvas.addEventListener('pointerdown', (e) => { from = { x: e.clientX, goal }; playing = 0; try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } });
  canvas.addEventListener('pointermove', (e) => { if (!from) return; goal = from.goal - (e.clientX - from.x) / W * n() * 0.8; kick(); if (Math.abs(e.clientX - from.x) > 4) moved(); });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { from = null; });
  canvas.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); api.move(d / 24); } });
  new ResizeObserver(() => api.resize()).observe(canvas.parentElement);
  return api;
}

// Small grey copies tell whether the walk came back to where it began: first and last are then more alike than two sides are.
export function grey(source, w, h) { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(source, 0, 0, w, h, 0, 0, 16, 16); const d = x.getImageData(0, 0, 16, 16).data; return Array.from({ length: 256 }, (_, i) => (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3); }
export function closes(list) {
  const n = list.length; if (n < 8) return false; const gap = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length, quarter = Math.floor(n / 4), far = [];
  for (let i = 0; i + quarter < n; i++) far.push(gap(list[i], list[i + quarter])); far.sort((a, b) => a - b); return gap(list[0], list[n - 1]) < far[far.length >> 1] * 0.75;
}
