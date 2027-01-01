// The pictures of a vehicle, from the admin: one of each side and of the inside, more where they help, and a film to walk round it if there is time.
import { createTurn, grey, closes } from './turn.js';
import { today } from './dates.js';
import { helper, shotsOf, filmOf, keepFilm, send } from './scans.js';

const MOST = 72, SIDE = 1280, LIVE = !!navigator.mediaDevices?.getUserMedia;
export const SIDES = ['Front', 'Left side', 'Back', 'Right side'], INSIDE = ['Dashboard', 'Front seats', 'Back seats', 'Boot'], ON_TWO = ['Handlebars', 'Seat'], MORE = ['Close-up', 'Load bed', 'Wheel', 'Damage'], PICTURES = 20;
const LEAST = 8;
const toBlob = (c, q) => new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
// Pictures are drawn afresh, so the place and camera data a phone stores in them are left behind.
async function drawn(source, w, h, side = SIDE, q = 0.82) { const k = Math.min(1, side / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(source, 0, 0, c.width, c.height); return { blob: await toBlob(c, q), w: c.width, h: c.height, grey: grey(c, c.width, c.height) }; }
async function opened(file, side) { const url = URL.createObjectURL(file); try { const im = new Image(); im.src = url; await im.decode(); return await drawn(im, im.naturalWidth, im.naturalHeight, side); } catch { throw new Error(`${file.name || 'A picture'} could not be opened. Use JPEG, PNG or WebP.`); } finally { URL.revokeObjectURL(url); } }
const once = (e, t, ms = 9000) => new Promise((ok, no) => { const end = setTimeout(() => no(new Error('slow')), ms); e.addEventListener(t, () => { clearTimeout(end); ok(); }, { once: true }); e.addEventListener('error', () => { clearTimeout(end); no(new Error('unreadable')); }, { once: true }); });
// Evenly spaced pictures out of a film that was made elsewhere.
async function framesOf(file, tell, gone) {
  const v = document.createElement('video'), url = URL.createObjectURL(file); v.muted = v.playsInline = true; v.preload = 'auto';
  try {
    v.src = url; await once(v, 'loadeddata', 20000); if (!v.videoWidth) throw new Error('unreadable');
    if (!Number.isFinite(v.duration)) { v.currentTime = 1e7; await once(v, 'seeked', 20000); } const long = Number.isFinite(v.duration) ? v.duration : v.currentTime, n = Math.min(MOST, Math.max(LEAST, Math.round(long * 1.6))), out = [];
    for (let i = 0; i < n && !gone(); i++) { const t = Math.min(long - 0.05, (i + 0.5) / n * long); v.currentTime = t; await once(v, 'seeked'); out.push(await drawn(v, v.videoWidth, v.videoHeight)); tell((i + 1) / n); } return out;
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}

export function createCapture({ $, h, done }) {
  const box = $('#cap'), FILES = 'image/jpeg,image/png,image/webp'; let v = null, got = null, stream = null, rec = null, timer = 0, turn = null, run = 0, lock = null, tag = 0, busy = false, urls = [];
  const btn = (label, cls, f, more = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick: f, ...more }, label);
  const input = (accept, f, more = {}) => h('input', { type: 'file', accept, ...more, onchange: (e) => { const l = [...e.target.files]; e.target.value = ''; if (l.length) f(l); } });
  const pick = (label, cls, accept, f, more = {}) => h('label', { class: `btn ${cls} file` }, label, input(accept, f, more));
  const named = () => [...SIDES, ...(v.type === 'Motorcycle' ? ON_TWO : INSIDE)], at = (label) => got.shots.findIndex((s) => s.label === label);
  function off() { run++; clearInterval(timer); timer = 0; if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); } rec = null; for (const t of stream?.getTracks() || []) t.stop(); stream = null; lock?.release?.().catch(() => {}); lock = null; for (const u of urls.splice(0)) URL.revokeObjectURL(u); turn?.clear(); turn = null; }
  const shown = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };

  /* ---------- everything on one screen ---------- */
  function screen(bad) {
    off(); const note = h('p', { class: bad ? 'cap-bad' : 'quiet', role: 'status' }, bad || ''), bar = h('progress', { max: '1', hidden: true }), tiles = h('ul', { class: 'tiles' }), extra = h('ul', { class: 'tiles' }), tell = (t, wrong) => { note.textContent = t; note.className = wrong ? 'cap-bad' : 'quiet'; };
    const take = async (files, label) => {
      const mine = run; tell('Reading the pictures');
      for (const f of files) {
        const i = label ? at(label) : -1; if (i < 0 && got.shots.length >= PICTURES) { draw(); return tell(`${PICTURES} pictures is the most for one vehicle.`, true); }
        let s; try { s = { ...await opened(f, 1920), label: label || MORE[0] }; } catch (e) { if (mine === run) { draw(); tell(e.message, true); } return; } if (mine !== run) return;
        if (i < 0) got.shots.push(s); else got.shots[i] = s; got.changed = true;
      } draw(); tell('');
    };
    const remove = (s, name) => h('button', { type: 'button', class: 'x', 'aria-label': `Remove the picture: ${name}`, onclick: () => { got.shots.splice(got.shots.indexOf(s), 1); got.changed = true; draw(); } }, 'Remove');
    function draw() {
      for (const u of urls.splice(0)) URL.revokeObjectURL(u); const names = named(), first = new Set(names.map(at).filter((i) => i >= 0).map((i) => got.shots[i])), rest = got.shots.filter((s) => !first.has(s));
      tiles.replaceChildren(...names.map((t) => { const s = got.shots[at(t)]; return h('li', { class: s ? 'has' : '' }, h('label', { class: 'tile file' }, s ? h('img', { src: shown(s.blob), alt: '' }) : h('span', { 'aria-hidden': 'true' }, 'Add'), input(FILES, (l) => take(l.slice(0, 1), t), { 'aria-label': s ? `Change the picture: ${t}` : `Add a picture: ${t}` })), h('div', {}, h('b', {}, t), s ? remove(s, t) : '')); }));
      extra.replaceChildren(...rest.map((s, i) => h('li', { class: 'has' }, h('span', { class: 'tile' }, h('img', { src: shown(s.blob), alt: '' })), h('div', {}, h('select', { 'aria-label': `What extra picture ${i + 1} shows`, onchange: (e) => { s.label = e.target.value; got.changed = true; draw(); } }, [...new Set([s.label, ...MORE, ...names.filter((t) => at(t) < 0)])].map((t) => h('option', { selected: t === s.label }, t))), remove(s, `extra ${i + 1}`)))));
      extra.hidden = !rest.length; save.disabled = !got.changed || !(got.shots.length || got.frames.length || got.film);
    }
    const save = btn('Put them on the site', 'go', async () => {
      save.disabled = busy = true; const mine = v, film = got.film || got.frames.length; tell(helper ? 'Sending' : 'Saving'); try {
        const closed = closes(got.frames.map((f) => f.grey));
        if (helper) { bar.hidden = false; await send({ vehicle: v.id, length: v.length, wide: v.wide, height: v.height, closed, files: [...(got.film ? [{ kind: 'video', blob: got.film }] : []), ...got.frames.map((f) => ({ kind: got.film ? 'turn' : 'outside', blob: f.blob })), ...got.shots.map((s) => ({ kind: 'close', blob: s.blob, label: s.label }))], tell: (k) => { bar.value = k; } }); }
        else await keepFilm({ vehicle: v.id, date: today(), closed, frames: got.frames.map((f) => f.blob), shots: got.shots.map(({ blob, w, h: tall, label }) => ({ blob, w, h: tall, label })) }, !film);
        busy = false; if (v === mine) close(); done(mine.id);
      } catch (e) { busy = false; tell(e.name === 'QuotaExceededError' ? 'This browser has no room left for the pictures.' : e.message || 'They could not be saved.', true); save.disabled = false; bar.hidden = true; }
    });
    box.replaceChildren(
      h('div', { class: 'card' }, h('h3', {}, 'Photographs'), h('p', { class: 'quiet' }, 'One of each side and of the inside. Take the whole vehicle from the height of its windows, in daylight. Leave out what you do not have.'), tiles, extra, h('div', { class: 'acts' }, pick('Add more pictures', '', FILES, (l) => take(l), { multiple: true }))),
      h('div', { class: 'card' }, h('h3', {}, 'A film to walk round it'), ...film()), h('div', { class: 'cap-end' }, save, note, bar)); draw();
    if (got.frames.length) { const mine = run, l = got.frames.map((f) => shown(f.blob)); urls = urls.filter((u) => !l.includes(u)); turn = createTurn(box.querySelector('canvas')); turn.resize(); turn.set(String(++tag), l, closes(got.frames.map((f) => f.grey))).then(() => l.forEach((u) => URL.revokeObjectURL(u))).catch(() => mine === run && tell('The film could not be shown.', true)); }
  }
  function film() {
    const drop = btn('Remove the film', '', () => { got.film = null; got.frames = []; screen(); });
    if (got.frames.length) return [h('div', { class: 'cap-turn' }, h('canvas', { tabindex: '0', role: 'img', 'aria-label': `The ${v.name}. Use the left and right arrow keys to go round it.` }), h('p', { class: 'cam-top' }, 'Drag to check the walk')), h('div', { class: 'acts' }, drop)];
    if (got.film) return [h('p', {}, 'The film is ready to send. This browser cannot play it, and the admin computer can.'), h('div', { class: 'acts' }, drop)];
    return [h('p', { class: 'quiet' }, `${filmOf(v.id) ? 'There is one on the site. A new one takes its place. ' : 'This can be left out. '}Walk once round the vehicle for about a minute. Eight or more pictures taken step by step work as well.`), h('div', { class: 'acts' }, LIVE ? btn('Record a film', '', live) : pick('Record a film', '', 'video/*', upload, { capture: 'environment' }), pick('Upload a film or a round of pictures', '', `video/*,${FILES}`, upload, { multiple: true }))];
  }

  /* ---------- the camera in the page ---------- */
  async function live() {
    off(); const mine = run, view = h('video', { autoplay: true, playsinline: true }), foot = h('div', { class: 'cam-foot' }), top = h('p', { class: 'cam-top', role: 'status' }, 'Opening the camera'), stage = h('div', { class: 'cam' }, view, top, foot); view.muted = true; box.replaceChildren(stage);
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }); } catch (e) {
      if (mine === run) screen(e.name === 'NotAllowedError' ? 'The camera was not allowed. Allow it in the browser\u2019s settings for this page, or upload instead.' : 'No camera was found on this device. Upload instead, or open this page on a phone.'); return;
    }
    if (mine !== run) { for (const t of stream?.getTracks() || []) t.stop(); return; } view.srcObject = stream; await view.play().catch(() => {}); navigator.wakeLock?.request('screen').then((l) => { lock = l; }, () => {});
    stage.scrollIntoView({ block: 'nearest' }); filming(view, top, foot);
  }
  function filming(view, top, foot) {
    const go = btn('', 'shutter', () => (rec || timer ? stop() : start()), { 'aria-label': 'Start filming' }); foot.replaceChildren(btn('Back', 'ghost', () => screen()), go, h('span'));
    const tip = () => { if (began) return; top.textContent = view.videoHeight > view.videoWidth ? 'Hold the phone sideways, stand at the front and get the whole vehicle in view.' : 'Stand at the front, two steps away, with the whole vehicle in view.'; };
    let began = 0, every = 0.5, next = 0, busy = false; const parts = [], mine = run; tip(); view.addEventListener('resize', tip);
    function start() {
      began = performance.now(); got.frames = []; go.classList.add('on'); go.setAttribute('aria-label', 'Stop filming');
      // The film itself is only needed where a 3D scan can be made from it.
      if (helper && window.MediaRecorder) { const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)); rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 16e6 }); rec.ondataavailable = (e) => e.data.size && parts.push(e.data); rec.start(1000); }
      timer = setInterval(async () => {
        const t = (performance.now() - began) / 1000; top.textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}  ${t < 6 ? 'Walk slowly to one side and keep going round.' : t < 50 ? 'Keep the whole vehicle in view.' : 'Stop when you are back at the front.'}`;
        if (t > 240) return stop(); if (busy || t < next || !view.videoWidth) return; busy = true; next = t + every; const f = await drawn(view, view.videoWidth, view.videoHeight); busy = false; if (mine !== run) return; got.frames.push(f);
        if (got.frames.length > MOST) { got.frames = got.frames.filter((_, i) => i % 2 === 0); every *= 2; } // a longer walk keeps every other picture
      }, 100);
    }
    async function stop() {
      clearInterval(timer); timer = 0; const secs = (performance.now() - began) / 1000, r = rec;
      if (secs < 5 || got.frames.length < LEAST) { got.frames = []; off(); return screen('That was too short. Walk all the way round before you stop.'); }
      if (r && r.state !== 'inactive') { await new Promise((ok) => { r.onstop = ok; r.stop(); }); got.film = new Blob(parts, { type: r.mimeType }); } rec = null; got.changed = true; off(); screen();
    }
  }

  /* ---------- files ---------- */
  async function upload(files) {
    off(); const mine = run, film = files.find((f) => f.type.startsWith('video/')), pics = files.filter((f) => f.type.startsWith('image/')).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })).slice(0, 200), bar = h('progress', { max: '1', value: '0' });
    if (!film && !pics.length) return screen('That file is neither a film nor a picture.'); if (film && film.size > 1.5e9) return screen('That film is too large. A minute or two is enough.');
    if (!film && pics.length < LEAST) return screen(`A walk round it needs ${LEAST} pictures or more. Use the places above for single ones.`);
    box.replaceChildren(h('div', { class: 'cap-wait', role: 'status' }, h('p', {}, film ? 'Taking pictures out of the film' : 'Reading the pictures'), bar)); let frames = [];
    try {
      if (film) { try { frames = await framesOf(film, (k) => { bar.value = k; }, () => mine !== run); } catch { if (!helper) throw new Error('This browser cannot open that film. Record it here, or save it as MP4 first.'); frames = []; } }
      else for (let i = 0; i < pics.length && mine === run; i++) { frames.push(await opened(pics[i], helper ? 1920 : SIDE)); bar.value = (i + 1) / pics.length; }
    } catch (e) { if (mine === run) screen(e.message); return; }
    if (mine !== run) return; got.frames = frames; got.film = film && helper ? film : null; got.changed = true; screen();
  }

  function close() { off(); box.replaceChildren(); v = got = null; }
  // What the owner took before is laid out again, so one side can be replaced without taking the rest anew.
  async function open(vehicle) {
    if (v?.id === vehicle.id) return; close(); v = vehicle; got = { film: null, frames: [], shots: [], changed: false }; const mine = got, old = [];
    for (const s of shotsOf(v.id)) try { const r = await fetch(s.src); if (r.ok) old.push({ blob: await r.blob(), w: s.w, h: s.h, label: s.t }); } catch { /* gone from this browser */ }
    if (got !== mine) return; got.shots = old; screen();
  }
  return { open, close, get busy() { return busy; }, get on() { return !!v; } };
}
