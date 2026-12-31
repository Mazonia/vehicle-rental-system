// Filming, photographing or uploading a vehicle from the admin. The camera runs in the page where the browser allows it, and through the phone's own camera app where it does not.
import { createTurn, grey, closes } from './turn.js';
import { today } from './dates.js';
import { helper, keepFilm, send } from './scans.js';

const MOST = 72, SIDE = 1280, LIVE = !!navigator.mediaDevices?.getUserMedia, LABELS = ['Driver\u2019s seat', 'Passenger seat', 'Back seats', 'Dashboard', 'Boot', 'Wheels', 'Damage'];
export const LEAST = 8;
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

export function createCapture({ $, h, say, done }) {
  const box = $('#cap'); let v = null, got = null, stream = null, rec = null, timer = 0, turn = null, run = 0, lock = null, tag = 0, busy = false;
  const btn = (label, cls, f, more = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick: f, ...more }, label);
  const pick = (label, cls, accept, f, more = {}) => h('label', { class: `btn ${cls} file` }, label, h('input', { type: 'file', accept, ...more, onchange: (e) => { const l = [...e.target.files]; e.target.value = ''; if (l.length) f(l); } }));
  const PHOTOS = 'image/jpeg,image/png,image/webp', error = (t) => h('p', { class: 'cap-bad', role: 'alert' }, t);
  function off() { run++; clearInterval(timer); if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); } rec = null; for (const t of stream?.getTracks() || []) t.stop(); stream = null; lock?.release?.().catch(() => {}); lock = null; }

  function choose(bad) {
    off(); got = { film: null, frames: [], shots: got?.shots || [] };
    const way = (title, text, act) => h('li', {}, h('div', {}, h('h2', {}, title), h('p', {}, text)), act);
    box.replaceChildren(bad ? error(bad) : '', h('ul', { class: 'ways' },
      way('Record a film', 'Walk once round it, about a minute. This gives the smoothest result.', LIVE ? btn('Record', 'go', () => live('film')) : pick('Record', 'go', 'video/*', upload, { capture: 'environment' })),
      way('Take pictures', `${LEAST} or more, with a step to the side between each. Sixteen make a good round.`, LIVE ? btn('Take pictures', '', () => live('pictures')) : pick('Take a picture', '', PHOTOS, upload, { capture: 'environment' })),
      way('Upload', 'A film or pictures that are on this device already.', pick('Choose files', '', `video/*,${PHOTOS}`, upload, { multiple: true }))));
  }

  /* ---------- the camera in the page ---------- */
  async function live(kind, back) {
    off(); const mine = run, view = h('video', { autoplay: true, playsinline: true }), foot = h('div', { class: 'cam-foot' }), top = h('p', { class: 'cam-top', role: 'status' }, 'Opening the camera'), stage = h('div', { class: 'cam' }, view, top, foot); view.muted = true; box.replaceChildren(stage);
    const leave = () => { off(); if (back) back(); else choose(); };
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }); } catch (e) {
      if (mine !== run) return; const why = e.name === 'NotAllowedError' ? 'The camera was not allowed. Allow it in the browser\u2019s settings for this page, or upload instead.' : 'No camera was found on this device. Upload instead, or open this page on a phone.'; if (back) { back(why); return; } return choose(why);
    }
    if (mine !== run) { for (const t of stream.getTracks()) t.stop(); return; } view.srcObject = stream; await view.play().catch(() => {}); navigator.wakeLock?.request('screen').then((l) => { lock = l; }, () => {});
    stage.scrollIntoView({ block: 'nearest' }); if (kind === 'film') filming(view, top, foot, leave); else snapping(view, top, foot, leave, kind === 'close' ? back : null);
  }
  function filming(view, top, foot, leave) {
    const go = btn('', 'shutter', () => (rec || timer ? stop() : start()), { 'aria-label': 'Start filming' }); foot.replaceChildren(btn('Back', 'ghost', leave), go, h('span'));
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
      if (secs < 5 || got.frames.length < LEAST) { got.frames = []; off(); return choose('That was too short. Walk all the way round before you stop.'); }
      if (r && r.state !== 'inactive') { await new Promise((ok) => { r.onstop = ok; r.stop(); }); got.film = new Blob(parts, { type: r.mimeType }); } rec = null; off(); check();
    }
  }
  function snapping(view, top, foot, leave, close) {
    const count = h('b', {}, '0'), roll = close ? got.shots : got.frames, ready = btn('Done', 'go', () => { off(); if (close) close(); else check(); }), tell = () => { const n = roll.length; count.textContent = String(n); ready.disabled = !close && n < LEAST; top.textContent = close ? 'Fill the picture with one thing: a seat, the dashboard, a scratch.' : !n ? 'Start at the front, with the whole vehicle in view.' : n < LEAST ? `${n} taken. Step to the side and take the next.` : `${n} taken. ${n < 16 ? 'Go on until you are back at the front.' : 'Press Done when you are back at the front.'}`; };
    foot.replaceChildren(btn('Back', 'ghost', leave), btn('', 'shutter', async (e) => { if (!view.videoWidth || roll.length >= (close ? 12 : MOST)) return; const s = e.currentTarget; s.disabled = true; roll.push({ ...await drawn(view, view.videoWidth, view.videoHeight, close || helper ? 1920 : SIDE, 0.88), label: close ? 'Close-up' : '' }); s.disabled = false; stageFlash(view); tell(); }, { 'aria-label': 'Take the picture' }), h('span', { class: 'cam-end' }, count, ready)); tell();
  }
  function stageFlash(view) { view.classList.remove('flash'); void view.offsetWidth; view.classList.add('flash'); }

  /* ---------- files ---------- */
  async function upload(files) {
    off(); const mine = run, film = files.find((f) => f.type.startsWith('video/')), pics = files.filter((f) => f.type.startsWith('image/')).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })).slice(0, 200), bar = h('progress', { max: '1', value: '0' }), text = h('p', {}, film ? 'Taking pictures out of the film' : 'Reading the pictures');
    if (!film && !pics.length) return choose('That file is neither a film nor a picture.'); if (film && film.size > 1.5e9) return choose('That film is too large. A minute or two is enough.');
    box.replaceChildren(h('div', { class: 'cap-wait', role: 'status' }, text, bar)); const old = film ? [] : got.frames; got = { film: null, frames: old, shots: got.shots };
    try {
      if (film) { try { got.frames = await framesOf(film, (k) => { bar.value = k; }, () => mine !== run); } catch { if (!helper) throw new Error('This browser cannot open that film. Record it here, or save it as MP4 first.'); got.frames = []; } got.film = helper ? film : null; }
      else for (let i = 0; i < pics.length && mine === run; i++) { got.frames.push(await opened(pics[i], helper ? 1920 : SIDE)); bar.value = (i + 1) / pics.length; }
    } catch (e) { if (mine === run) choose(e.message); return; }
    if (mine !== run) return; if (!film && got.frames.length < LEAST) return few(); check();
  }
  // Phones that take one picture at a time come back here between them.
  function few() { const n = got.frames.length, url = URL.createObjectURL(got.frames[n - 1].blob); box.replaceChildren(h('div', { class: 'cap-few' }, h('img', { src: url, alt: 'The last picture', onload: () => URL.revokeObjectURL(url) }), h('div', {}, h('h2', {}, `${n} of at least ${LEAST} pictures`), h('p', {}, 'Take a step to the side and take the next one.'), h('div', { class: 'acts' }, pick(LIVE ? 'Add pictures' : 'Next picture', 'go', PHOTOS, upload, LIVE ? { multiple: true } : { capture: 'environment' }), pick('Choose files', '', PHOTOS, upload, { multiple: true }), btn('Start again', '', () => { got.frames = []; choose(); }))))); }

  /* ---------- look at it, then put it on the site ---------- */
  function check(bad) {
    off(); const canvas = h('canvas', { tabindex: '0', role: 'img', 'aria-label': `The ${v.name}. Use the left and right arrow keys to go round it.` }), urls = got.frames.map((f) => URL.createObjectURL(f.blob)), shots = h('ul', { class: 'cap-shots' }), note = h('p', { class: 'quiet', role: 'status' }), bar = h('progress', { max: '1', hidden: true }); if (bad) note.append(bad);
    const face = urls.length ? h('div', { class: 'cap-turn' }, canvas, h('p', { class: 'cam-top' }, 'Drag to check the walk')) : h('div', { class: 'cap-wait' }, h('p', {}, 'The film is ready to send. This browser cannot play it, and the admin computer can.'));
    const list = () => shots.replaceChildren(...got.shots.map((s, i) => { const u = URL.createObjectURL(s.blob); return h('li', {}, h('img', { src: u, alt: '', onload: () => URL.revokeObjectURL(u) }), h('select', { 'aria-label': `What close-up ${i + 1} shows`, onchange: (e) => { s.label = e.target.value; } }, ['Close-up', ...LABELS].map((t) => h('option', { selected: t === s.label }, t))), h('button', { type: 'button', class: 'x', 'aria-label': `Remove close-up ${i + 1}`, onclick: () => { got.shots.splice(i, 1); list(); } }, 'Remove')); }));
    const more = async (files) => { for (const f of files.slice(0, 12 - got.shots.length)) try { got.shots.push({ ...await opened(f, 1920), label: 'Close-up' }); } catch (e) { note.textContent = e.message; } list(); };
    const save = btn('Put it on the site', 'go', async () => {
      save.disabled = again.disabled = busy = true; const mine = v; note.textContent = helper ? 'Sending' : 'Saving'; try {
        if (helper) { bar.hidden = false; await send({ vehicle: v.id, length: v.length, wide: v.wide, height: v.height, closed: closes(got.frames.map((f) => f.grey)), files: [...(got.film ? [{ kind: 'video', blob: got.film }] : []), ...got.frames.map((f) => ({ kind: got.film ? 'turn' : 'outside', blob: f.blob })), ...got.shots.map((s) => ({ kind: 'close', blob: s.blob, label: s.label }))], tell: (k) => { bar.value = k; } }); }
        else await keepFilm({ vehicle: v.id, date: today(), closed: closes(got.frames.map((f) => f.grey)), frames: got.frames.map((f) => f.blob), shots: got.shots.map(({ blob, w, h: tall, label }) => ({ blob, w, h: tall, label })) });
        busy = false; if (v === mine) { got = null; close(); } done(mine.id);
      } catch (e) { busy = false; note.textContent = e.name === 'QuotaExceededError' ? 'This browser has no room left for the pictures.' : e.message || 'It could not be saved.'; save.disabled = again.disabled = false; bar.hidden = true; }
    }), again = btn('Start again', '', () => { got.frames = []; got.film = null; choose(); });
    box.replaceChildren(face, h('div', { class: 'cap-side' }, h('h2', {}, 'Close-ups'), h('p', { class: 'quiet' }, 'Seats, dashboard and any scratches, so renters see how it is today. You can leave this out.'), shots, h('div', { class: 'acts' }, LIVE ? btn('Take a close-up', '', () => live('close', check)) : pick('Take a close-up', '', PHOTOS, more, { capture: 'environment' }), pick('Upload', '', PHOTOS, more, { multiple: true })), h('div', { class: 'cap-end' }, note, bar, h('div', { class: 'acts' }, save, again)))); list();
    if (urls.length) { turn = createTurn(canvas); turn.resize(); turn.set(String(++tag), urls, closes(got.frames.map((f) => f.grey))).then(() => urls.forEach((u) => URL.revokeObjectURL(u))); }
  }
  function close() { off(); turn?.clear(); turn = null; box.replaceChildren(); v = null; }
  return { open(vehicle) { if (v?.id === vehicle.id) return; close(); got = null; v = vehicle; choose(); }, close, get busy() { return busy; }, get on() { return !!v; } };
}
