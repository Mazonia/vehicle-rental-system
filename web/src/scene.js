import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { LOOKS } from './looks.js';
import { createRefine } from './refine.js';
import { readScan, buildScan } from './scan.js';

// The roof is a photograph taken from an empty bay, 1.15 m above the ground.
// TURN brings the bay in line with the vehicle, which always faces +z.
const HEIGHT = 1.15, TURN = THREE.MathUtils.degToRad(180 + 121.5);
const ROOF = [[-22.66, 1.49], [-18.25, 1.56], [-11.47, 2.63], [-8.08, 3.4], [-5.79, 3.85], [-4.26, 4.1], [-2.2, 4.81], [-0.72, 5.12], [0.42, 5.61], [1.35, 5.92], [2.54, 6.17], [4.17, 6.44], [5.92, 6.32], [7.64, 6.07], [10.24, 5.69], [13.39, 5.11], [16.67, 4.43]]; // [metres along the front, height of the eaves]
const BAY = new THREE.Vector3(0.05, 0, 0.1);
// Eyes of whoever is driving: [x, y, z, how far down they look, extra exposure in a dark cabin]. The vehicle faces +z, so its left is +x.
const SEATS = { civic: [0.34, 1.07, -0.3, 0.16, 5], volvo: [0.37, 1.13, -0.06, 0.13], defender: [-0.52, 1.64, 0.28, 0.22, 3.4], nissan: [0.36, 1.27, 0.3, 0.14, 2], van: [0.45, 1.62, 1.0, 0.2, 3.6], lct: [0.5, 1.95, 1.42, 0.24, 4], bike: [0, 1.52, -0.42, 0.42], vespa: [0, 1.5, -0.38, 0.4] };
// Where the rest of the fleet waits: the row across the lane, one painted bay each. [x, z]
const SPOTS = { nissan: [-0.1, -12.5], volvo: [-2.85, -12.5], civic: [-5.5, -12.1], defender: [-8.25, -12.4], van: [-11.2, -12.5], lct: [-2.75, -18.4], vespa: [1.75, -11.4], bike: [2.75, -11.6], rekord: [-13.9, -12.3] };
// 0 outside, 1 in the seat: a camera opens up indoors, so the cabin brightens and the glass clears.
const cabin = { value: 0 };

export async function createStage(canvas, { base = '', small = false, onFrame } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 500);

  const texLoader = new THREE.TextureLoader();
  const [sky, planter, parked, ground, hdr] = await Promise.all([
    texLoader.loadAsync(`${base}place/roof-${small ? 4096 : 8192}.webp`),
    texLoader.loadAsync(`${base}place/planter.webp`), texLoader.loadAsync(`${base}place/car.webp`), texLoader.loadAsync(`${base}place/ground.webp`),
    new HDRLoader().setDataType(THREE.FloatType).loadAsync(`${base}place/roof.hdr`),
  ]);
  const { sun, power, colour } = takeSun(hdr);
  hdr.mapping = THREE.EquirectangularReflectionMapping;

  sky.colorSpace = THREE.SRGBColorSpace; sky.anisotropy = renderer.capabilities.getMaxAnisotropy();
  sky.generateMipmaps = true; sky.minFilter = THREE.LinearMipmapLinearFilter;
  const pm = new THREE.PMREMGenerator(renderer), sharp = sharpSky(renderer, hdr, sky, small ? 2048 : 4096);
  const env = pm.fromEquirectangular(sharp.texture).texture; hdr.dispose(); pm.dispose(); sharp.dispose();
  scene.environment = env;
  scene.environmentRotation.y = TURN;
  ground.wrapS = ground.wrapT = THREE.RepeatWrapping; ground.anisotropy = 8;
  const roof = groundedPhoto(sky, HEIGHT, 26, ground);
  roof.rotation.y = TURN; roof.position.copy(BAY);
  for (const t of [planter, parked]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; }
  const pot = cutOut(planter, 1084, 1160, 488, 594, 590); pot.geometry.computeBoundingBox(); pot.geometry.boundingBox.getCenter(pot.position); pot.geometry.translate(-pot.position.x, 0, -pot.position.z); pot.position.y = 0;
  const potFace = Math.atan2(-pot.position.x, -pot.position.z), eye = new THREE.Vector3();
  roof.add(pot, cutOut(parked, 1400, 1546, 482, 546, 541));
  scene.add(roof);

  const lot = new THREE.Group(); scene.add(lot); let current = null, beside = null;
  const light = new THREE.DirectionalLight(colour, power);
  sun.applyAxisAngle(new THREE.Vector3(0, 1, 0), TURN);
  light.position.copy(sun).multiplyScalar(12); light.castShadow = true;
  light.shadow.mapSize.setScalar(small ? 2048 : 4096); light.shadow.autoUpdate = false; light.shadow.bias = -0.0004; light.shadow.normalBias = 0.012; light.shadow.radius = 2.5;
  light.position.multiplyScalar(2.5); scene.add(light);
  // The shadow map covers exactly what stands on the roof, and is drawn again only when that changes.
  const toSun = new THREE.Matrix4(), corner = new THREE.Vector3(), span = new THREE.Box3();
  function fitShadow() {
    toSun.lookAt(light.position, light.target.position, light.up).setPosition(light.position).invert(); span.makeEmpty();
    for (const g of [current, beside, ...lot.children]) if (g) for (let i = 0; i < 8; i++) { const b = g.userData.box; span.expandByPoint(corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).add(g.position).applyMatrix4(toSun)); }
    if (span.isEmpty()) return; const c = light.shadow.camera;
    Object.assign(c, { left: span.min.x - 0.2, right: span.max.x + 0.2, bottom: span.min.y - 0.2, top: span.max.y + 0.2, near: Math.max(0.5, -span.max.z - 1), far: -span.min.z + 1 }); c.updateProjectionMatrix(); light.shadow.needsUpdate = true;
  }

  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const cache = new Map(), scans = new Map();
  // A vehicle that has been scanned is shown as the scan. `scan` holds { url or data, far, fit, length, wide, seen }; seen is the stretch of the walk that was filmed, in degrees.
  function setScan(id, scan) { if (scan) scans.set(id, scan); else scans.delete(id); for (const k of [id, `far/${id}`]) { cache.get(k)?.then((g) => { if (g !== current) g.userData.scan?.userData.dispose(); }, () => {}); cache.delete(k); } }
  async function loadScan(id, far) {
    const it = scans.get(id), url = far ? it.far : it.url; if (far && !url) throw new Error('not parked');
    const [data, sh] = await Promise.all([it.data && !far ? it.data : fetch(url).then((r) => { if (!r.ok) throw new Error('The scan did not load.'); return r.arrayBuffer(); }), texLoader.loadAsync(`${base}vehicles/civic-shadow.webp`)]);
    const mesh = buildScan(await readScan(data), it.fit), group = new THREE.Group(); group.name = id; group.add(mesh);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial({ color: 0x0b0a08, alphaMap: sh, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.93 }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.004; shadow.scale.set((it.wide || 1.75) / 1.72, (it.length || 4.4) / 4.18, 1); shadow.renderOrder = -1; group.add(shadow);
    Object.assign(group.userData, { box: mesh.userData.box, body: mesh, scan: mesh }); mesh.userData.onsort = () => { api.dirty = true; api.wake?.(); };
    if (far) mesh.renderOrder = 0.5; mesh.userData.view(camera); await mesh.userData.started; return group;
  }
  function load(id, far = '') {
    if (!cache.has(far + id)) cache.set(far + id, scans.has(id) ? loadScan(id, far) : (async () => {
      const [g, sh] = await Promise.all([gltf.loadAsync(`${base}vehicles/${far}${id}.glb`), texLoader.loadAsync(`${base}vehicles/${id}-shadow.webp`)]);
      const group = new THREE.Group(); group.name = id;
      dress(g.scene, LOOKS[id] || {}); group.add(g.scene);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial({ color: 0x0b0a08, alphaMap: sh, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.93 }));
      shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.004; shadow.renderOrder = -1; group.add(shadow);
      group.userData.box = new THREE.Box3().setFromObject(g.scene); group.userData.body = g.scene;
      return group;
    })());
    return cache.get(far + id);
  }
  // The other vehicles that are in today, in light versions, parked across the lane.
  let row = '';
  async function park(ids) {
    const key = row = ids.join();
    const all = await Promise.all(ids.filter((k) => SPOTS[k]).map((k) => load(k, 'far/').catch(() => null))); if (row !== key) return;
    lot.clear(); for (const g of all) if (g) { g.position.set(SPOTS[g.name][0], 0, SPOTS[g.name][1]); lot.add(g); }
    fitShadow(); api.dirty = true;
  }
  const box = new THREE.Box3();
  function pickParked(px, py) {
    ray.setFromCamera(v2.set(px / W * 2 - 1, 1 - py / H * 2), camera); let best = null, near = 1e9;
    if (current && (current.userData.scan ? current.userData.scan.userData.pick(ray.ray) : ray.intersectObject(current.userData.body, true).length)) return null;
    for (const g of lot.children) if (g.visible && ray.ray.intersectBox(box.copy(g.userData.box).translate(g.position), v3)) { const d = v3.distanceTo(ray.ray.origin); if (d < near) { near = d; best = g.name; } }
    return best;
  }
  const refine = createRefine(renderer, scene, camera, light, { small });

  let wanted = null;
  // Shows one vehicle, or two in neighbouring bays when `next` is given.
  async function show(id, next = null) {
    const key = `${id} ${next}`; wanted = key; const [g, g2] = await Promise.all([load(id), next ? load(next) : null]);
    if (wanted !== key) return null;
    for (const o of [current, beside]) if (o) scene.remove(o);
    current = g; beside = g2; g.position.x = 0; const s = scans.get(id)?.seen; api.arc = s ? s.map((x) => x * Math.PI / 180) : null; const y = nearest(goal.yaw); view.yaw += y - goal.yaw; goal.yaw = inside(y); scene.add(g); if (g2) scene.add(g2);
    fitShadow(); api.dirty = true;
    return g;
  }
  // In the seat the eye stays put and only the head turns.
  let seat = null; const look = { yaw: 0, pitch: 0 };
  function sit(on) { seat = on && current && SEATS[current.name] ? SEATS[current.name] : null; cabin.value = seat && spec.length > 2.6 ? 1 : 0; look.yaw = 0; look.pitch = seat ? -seat[3] : 0; api.dirty = true; return !!seat; }

  // yaw 0 looks at the nose; the eye stays at walking height.
  const view = { yaw: 0.62, eye: 1.55, zoom: 1 };
  const goal = { yaw: 0.62, eye: 1.55, zoom: 1 };
  // The same direction, counted so that it falls inside the filmed stretch when there is one.
  function nearest(yaw, from = yaw) { const two = Math.PI * 2, a = api.arc, mid = a ? (a[0] + a[1]) / 2 : from; return yaw + Math.round((mid - yaw) / two) * two; }
  // A scan that would open at the edge of its film opens on the same corner of the other, better filmed side.
  function inside(yaw) { const a = api.arc, room = (v) => Math.min(v - a[0], a[1] - v); return a && room(yaw) < 0.5 && room(-yaw) > room(yaw) ? -yaw : yaw; }
  const signs = new THREE.Group(); scene.add(signs);
  // The vehicle on white from its sides and from above, through a very long lens, for the printed agreement. Each mark goes on the view that faces it.
  const FACES = { left: ['Left side', [1, 0, 0]], right: ['Right side', [-1, 0, 0]], top: ['From above', [0, 1, 0]], front: ['Front', [0, 0, 1]], back: ['Back', [0, 0, -1]] };
  async function views(id, marks = []) {
    const g = await load(id), b = g.userData.box, size = b.getSize(new THREE.Vector3()), at = b.getCenter(new THREE.Vector3()), scan = g.userData.scan, seen = scans.get(id)?.seen, white = new THREE.Scene(), cam = new THREE.PerspectiveCamera(5, 1, 20, 60), out = [], q = new THREE.Vector3();
    white.background = new THREE.Color(0xffffff); white.environment = scene.environment; white.environmentIntensity = 1.15; const lamp = new THREE.DirectionalLight(0xffffff, 2); white.add(lamp);
    const faces = Object.entries(FACES).filter(([k]) => !(scan && k === 'top')), best = marks.map((m) => faces.reduce((a, f) => (q.fromArray(m.n).dot(v3.fromArray(f[1][1])) > a[0] ? [q.dot(v3), f[0]] : a), [-2, ''])[1]);
    for (const [name, [label, dir]] of faces) {
      const side = name === 'left' || name === 'right', w = (name === 'front' || name === 'back' ? size.x : size.z) * 1.05, t = (name === 'top' ? size.x : size.y) * 1.05, yaw = Math.atan2(dir[0], dir[2]) * 180 / Math.PI;
      cam.up.set(name === 'top' ? 1 : 0, name === 'top' ? 0 : 1, 0); cam.position.copy(at).addScaledVector(v3.fromArray(dir), 40); cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(t / 2 / 40)); cam.aspect = w / t; cam.lookAt(at); lamp.position.fromArray(dir).multiplyScalar(2).add(v3.set(0.5, 2, 0.3)); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      const mine = marks.flatMap((m, i) => (best[i] === name ? [{ i, x: q.fromArray(m.p).project(cam).x / 2 + 0.5, y: 0.5 - q.y / 2 }] : [])), view = { name, label, w, h: t, marks: mine, canvas: null }; out.push(view);
      if (scan && seen && ![-360, 0, 360].some((k) => yaw + k > seen[0] - 20 && yaw + k < seen[1] + 20)) continue; // nobody filmed that side
      const px = Math.round(side || name === 'top' ? 1500 : 1500 * w / (size.z * 1.05)), py = Math.round(px * t / w), c = document.createElement('canvas'); c.width = px; c.height = py;
      for (let i = 0; scan && i < 40 && !scan.userData.settled(cam); i++) { scan.userData.view(cam); const told = scan.userData.onsort; await new Promise((ok) => { const end = setTimeout(ok, 250); scan.userData.onsort = () => { clearTimeout(end); ok(); }; }); scan.userData.onsort = told; }
      // Drawn and copied in one go, so the picture on the page never shows it.
      const home = g.parent, place = g.position.clone(), glow = renderer.toneMappingExposure; g.position.set(0, 0, 0); white.add(g); const shade = g.children.filter((x) => x !== g.userData.body && x !== scan); for (const x of shade) x.visible = false;
      renderer.toneMappingExposure = 1.25; renderer.setPixelRatio(1); renderer.setSize(px, py, false); if (scan) scan.userData.screen(px, py); renderer.render(white, cam); c.getContext('2d').drawImage(canvas, 0, 0);
      for (const x of shade) x.visible = true; g.position.copy(place); if (home) home.add(g); else white.remove(g); renderer.toneMappingExposure = glow; W = H = 0; resize(); if (W && current) draw(); view.canvas = c;
    }
    return out;
  }
  const api = { THREE, renderer, scene, camera, view, goal, show, load, views, setScan, hasSeat: (id) => !!SEATS[id] && !scans.has(id), park, pickParked, refine, dirty: true, arc: null, nearest, get current() { return current; }, resize, draw, step, pick, project, setSigns, sit, look, get seated() { return !!seat; }, get beside() { return beside; }, get size() { return [W, H]; } };
  let W = 0, H = 0, mid = 0, spec = { length: 4.4, wide: 1.8, height: 1.5 };
  function resize() {
    const r = canvas.parentElement.getBoundingClientRect(); if (!r.width || !r.height) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (r.width === W && r.height === H && renderer.getPixelRatio() === dpr) return;
    W = r.width; H = r.height; renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); api.dirty = true;
  }
  // Far enough back for the vehicle to fill about two thirds of the picture from any side.
  function place() {
    renderer.toneMappingExposure = 1.12 + cabin.value * (seat?.[4] ?? 1.5); camera.near = seat ? 0.04 : 0.1;
    if (seat) {
      camera.aspect = W / H; camera.fov = W / H < 1 ? 74 : 60; camera.position.set(seat[0], seat[1], seat[2]);
      camera.lookAt(seat[0] + Math.sin(look.yaw) * Math.cos(look.pitch), seat[1] + Math.sin(look.pitch), seat[2] + Math.cos(look.yaw) * Math.cos(look.pitch)); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); return;
    }
    const s = Math.abs(Math.sin(view.yaw)), c = Math.abs(Math.cos(view.yaw)), aspect = W / H;
    camera.aspect = aspect; camera.fov = aspect < 1 ? 40 : 32;
    const th = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), L = Math.max(spec.length, 2.6);
    const across = (s * L + c * spec.wide * 1.25) / 2, deep = (c * L + s * spec.wide) / 2;
    const d = Math.max(across / (th * aspect * 0.74), (spec.height + (spec.length < 2.6 ? 0.45 : 0.9)) / (th * 1.55), 3) + deep * 0.9;
    const dist = d / view.zoom, aim = Math.min(spec.height * 0.42, 0.95);
    camera.position.set(mid + Math.sin(view.yaw) * dist, view.eye, Math.cos(view.yaw) * dist);
    camera.lookAt(mid, aim - (aspect < 1 ? -0.08 : 0.05) * dist * th, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }
  // Ease towards the goal; returns true while something still moves.
  function step(dt) {
    if (api.arc) goal.yaw = Math.min(api.arc[1], Math.max(api.arc[0], goal.yaw)); let moving = false; const k = 1 - Math.exp(-dt * 6);
    for (const n of ['yaw', 'eye', 'zoom']) { const d = goal[n] - view[n]; if (Math.abs(d) > 0.0004) { view[n] += d * k; moving = true; } else view[n] = goal[n]; }
    return moving;
  }
  // A scan leaves no depth behind, so it is drawn after the glass of whatever stands behind it and before the glass of what is nearer.
  function layer(a, b) { if (a?.userData.scan) a.userData.scan.renderOrder = b && Math.abs(b.position.x - camera.position.x) < Math.abs(a.position.x - camera.position.x) ? 0.9 : 3; }
  // The planter is a cut-out: turn it towards the viewer, and leave it out once the viewer has walked past it.
  function draw() { place(); roof.worldToLocal(eye.copy(camera.position)); let q = Math.atan2(eye.x - pot.position.x, eye.z - pot.position.z) - potFace; q = Math.atan2(Math.sin(q), Math.cos(q)); pot.visible = Math.abs(q) < 1.25; pot.rotation.y = Math.max(-0.85, Math.min(0.85, q)); for (const g of lot.children) g.visible = camera.position.z > g.position.z + 3.2; for (const g of [current, beside, ...lot.children]) if (g?.userData.scan && g.visible) { renderer.getDrawingBufferSize(v2); g.userData.scan.userData.screen(v2.x, v2.y); g.userData.scan.userData.view(camera); } layer(current, beside); layer(beside, current); renderer.render(scene, camera); refine.restart(); api.dirty = false; if (onFrame) onFrame(api); }
  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(), v3 = new THREE.Vector3();
  function pick(px, py) {
    if (!current) return null;
    ray.setFromCamera(v2.set(px / W * 2 - 1, 1 - py / H * 2), camera);
    if (current.userData.scan) return seat ? null : current.userData.scan.userData.pick(ray.ray);
    const hit = ray.intersectObject(current.userData.body, true)[0]; if (!hit || seat) return null;
    const n = hit.normal ? hit.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    if (n.dot(ray.ray.direction) > 0) n.negate();
    return { p: hit.point.toArray(), n: n.toArray() };
  }
  function project(p, n) {
    v3.set(...p); const facing = n ? v3.clone().sub(camera.position).normalize().dot(new THREE.Vector3(...n)) < 0.12 : true;
    v3.project(camera); return { x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H, on: facing && v3.z < 1 };
  }
  // Facts painted on the concrete, one side of the bay each.
  function setSigns(vehicle, words, other = null, words2 = null) {
    spec = vehicle; mid = 0;
    for (const m of [...signs.children]) { signs.remove(m); m.material.alphaMap.dispose(); m.material.dispose(); m.geometry.dispose(); }
    const L = vehicle.length / 2, W2 = Math.max(vehicle.wide / 2 + 0.75, 1.62);
    const add = (yaw, near, w, h, lines, rule) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0xe4e1d3, alphaMap: roadPaint(lines, w, h, rule), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.9 }));
      m.rotation.order = 'YXZ'; m.rotation.set(-Math.PI / 2, yaw, 0); const r = near + h / 2;
      m.position.set(at + Math.sin(yaw) * r, 0.003, Math.cos(yaw) * r); m.renderOrder = -1.2; signs.add(m);
    };
    let at = 0;
    if (other && beside) { // two bays: a price in front of each, lengths on the outer sides
      const gap = vehicle.wide / 2 + other.wide / 2 + 1.25, front = (v) => Math.max(v.length / 2 + 0.5, 3.1); beside.position.x = -gap; mid = -gap / 2; fitShadow();
      add(0, front(vehicle), 2.25, 0.66, words.front); add(Math.PI, L + 0.5, 2.6, 0.5, words.back); add(Math.PI / 2, W2, vehicle.length, 0.95, words.left, true);
      at = -gap; add(0, front(other), 2.25, 0.66, words2.front); add(Math.PI, other.length / 2 + 0.5, 2.6, 0.5, words2.back); add(-Math.PI / 2, Math.max(other.wide / 2 + 0.75, 1.62), other.length, 0.95, words2.left, true);
      spec = { length: Math.max(vehicle.length, other.length), wide: gap + (vehicle.wide + other.wide) / 2, height: Math.max(vehicle.height, other.height) }; api.dirty = true; return;
    }
    add(0, Math.max(L + 0.5, 3.1), 2.25, 0.66, words.front);
    add(Math.PI / 2, W2, vehicle.length, 0.95, words.left, true);
    add(Math.PI, L + 0.5, 3.4, 0.62, words.back);
    add(-Math.PI / 2, W2, Math.max(vehicle.length, 3.4), 0.95, words.right);
    api.dirty = true;
  }
  return api;
}

let grain = null;
function roadPaint(lines, w, h, rule) {
  const px = 300, c = document.createElement('canvas'); c.width = Math.round(w * px); c.height = Math.round(h * px);
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  let y = 0; const avail = c.height - (rule ? 70 : 10), each = avail / lines.length;
  lines.forEach((t, i) => {
    let size = Math.min(each * 1.12, 300); g.font = `800 ${size}px Overpass, sans-serif`;
    const wide = g.measureText(t).width; if (wide > c.width * 0.96) { size *= c.width * 0.96 / wide; g.font = `800 ${size}px Overpass, sans-serif`; }
    y = (rule ? 70 : 0) + each * i + each / 2 + size * 0.34; g.fillText(t, c.width / 2, y);
  });
  if (rule) { g.fillRect(6, 24, c.width - 12, 13); g.fillRect(6, 2, 13, 57); g.fillRect(c.width - 19, 2, 13, 57); }
  if (!grain) {
    grain = document.createElement('canvas'); grain.width = grain.height = 512; const q = grain.getContext('2d'), d = q.createImageData(512, 512);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const coarse = Array.from({ length: 33 * 33 }, rnd), at = (x, yy) => { const i = Math.floor(x), j = Math.floor(yy), fx = x - i, fy = yy - j, k = (a, b) => coarse[(b % 32) * 33 + (a % 32)]; return (k(i, j) * (1 - fx) + k(i + 1, j) * fx) * (1 - fy) + (k(i, j + 1) * (1 - fx) + k(i + 1, j + 1) * fx) * fy; };
    for (let i = 0; i < 512 * 512; i++) { const x = i % 512, yy = Math.floor(i / 512), big = at(x / 16, yy / 16) * 0.6 + at(x / 5.1, yy / 5.1) * 0.4, f = rnd(), v = big < 0.3 ? 0.35 + f * 0.4 : 0.82 + f * 0.18; d.data.set([v * 255, v * 255, v * 255, 255], i * 4); }
    q.putImageData(d, 0, 0);
  }
  g.globalCompositeOperation = 'multiply'; g.fillStyle = g.createPattern(grain, 'repeat'); g.fillRect(0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 16; return t;
}

// Lift the sun out of the sky so it can cast real shadows across the bodywork.
function takeSun(tex) {
  const { data, width: w, height: h } = tex.image, LIMIT = 6;
  const dir = new THREE.Vector3(), rgb = [0, 0, 0]; let sum = 0;
  for (let y = 0; y < h; y++) {
    const el = (0.5 - (y + 0.5) / h) * Math.PI, sa = (2 * Math.PI / w) * (Math.PI / h) * Math.cos(el);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, m = Math.max(data[i], data[i + 1], data[i + 2]);
      if (m <= LIMIT) continue;
      const k = 1 - LIMIT / m, az = ((x + 0.5) / w - 0.5) * 2 * Math.PI, e = m * k * sa; sum += e;
      dir.x += Math.cos(az) * Math.cos(el) * e; dir.z += Math.sin(az) * Math.cos(el) * e; dir.y += Math.sin(el) * e;
      for (let c = 0; c < 3; c++) { rgb[c] += data[i + c] * k * sa; data[i + c] *= 1 - k; }
    }
  }
  const p = Math.max(...rgb);
  return { sun: dir.normalize(), power: p, colour: new THREE.Color(rgb[0] / p, rgb[1] / p, rgb[2] / p) };
}

// Reflections need a sharper sky than the small light map holds: its brightness, with the detail of the photograph on top.
function sharpSky(renderer, hdr, photo, width) {
  hdr.minFilter = hdr.magFilter = THREE.LinearFilter; hdr.needsUpdate = true;
  const rt = new THREE.WebGLRenderTarget(width, width / 2, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, wrapS: THREE.RepeatWrapping });
  const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { hdr: { value: hdr }, photo: { value: photo }, lod: { value: Math.log2(photo.image.width / hdr.image.width) + 0.6 }, own: { value: Math.log2(photo.image.width / width) } },
    vertexShader: 'varying vec2 u; void main(){ u = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'varying vec2 u; uniform sampler2D hdr, photo; uniform float lod, own; void main(){ vec3 a = textureLod(photo, u, own).rgb + .004, b = textureLod(photo, u, lod).rgb + .004; gl_FragColor = vec4(texture2D(hdr, u).rgb * clamp(a / b, .25, 4.), 1.); }' });
  const quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), m); quad.frustumCulled = false;
  renderer.setRenderTarget(rt); renderer.render(quad, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)); renderer.setRenderTarget(null);
  rt.texture.mapping = THREE.EquirectangularReflectionMapping; m.dispose(); quad.geometry.dispose(); return rt;
}

const GRADE = 'float y = dot(col, vec3(.2126, .7152, .0722)); col = mix(vec3(y), col, 1.16) * vec3(1.47, 1.5, 1.62); col = col * (1. + col * .12) / (1. + col * .28);';
// A point on the photograph (2000 x 1000 grid) where something meets the ground, as metres from the photographer.
const roofPoint = (x, y) => { const d = HEIGHT / Math.tan((y / 1000 - 0.5) * Math.PI), a = (x / 2000 - 0.5) * 2 * Math.PI; return [d * Math.cos(a), d * Math.sin(a)]; };
function cutOut(map, x0, x1, y0, y1, ground) {
  const d = HEIGHT / Math.tan((ground / 1000 - 0.5) * Math.PI), ht = (y) => HEIGHT + d * Math.tan((0.5 - y / 1000) * Math.PI);
  const a = roofPoint(x0, ground), b = roofPoint(x1, ground), top = ht(y0), low = ht(y1), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a[0], low, a[1], b[0], low, b[1], b[0], top, b[1], a[0], top, a[1]], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const mat = new THREE.ShaderMaterial({ transparent: true, side: THREE.FrontSide, depthWrite: false, uniforms: { map: { value: map } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 u; uniform sampler2D map; void main(){ vec4 t = texture2D(map, u); vec3 col = t.rgb; ${GRADE} gl_FragColor = vec4(max(col, 0.), t.a);
      #include <colorspace_fragment>
    }` });
  const m = new THREE.Mesh(g, mat); m.renderOrder = -1.5; return m;
}
// The photograph laid out as floor, sky and a few upright planes (building, planters, a parked car),
// so things stand up and shift against each other as the camera moves. Points are read off the photograph
// as (x, y) on a 2000 x 1000 grid, y being where the thing meets the ground.
function groundedPhoto(map, h, radius, ground) {
  const at = roofPoint;
  const M = at(650, 580), along = THREE.MathUtils.degToRad(31.5);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      map: { value: map }, ground: { value: ground }, h: { value: h }, r: { value: radius }, cam: { value: new THREE.Vector3() },
      wall: { value: new THREE.Vector4(M[0], M[1], Math.cos(along), Math.sin(along)) },
      roof: { value: ROOF.map((p) => new THREE.Vector2(...p)) },
    },
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 p; uniform sampler2D map, ground; uniform float h, r; uniform vec3 cam; uniform vec4 wall; uniform vec2 roof[${ROOF.length}];
      float roofAt(float k){ for (int i = 1; i < ${ROOF.length}; i++) if (k < roof[i].x) return mix(roof[i-1].y, roof[i].y, clamp((k - roof[i-1].x) / (roof[i].x - roof[i-1].x), 0., 1.)); return 0.; }
      void main(){
        vec3 d = normalize(p - cam), q; float best = 1e9, fine = 0.; vec2 spot = vec2(0.);
        // sky dome, then floor
        float b = dot(cam, d), c = dot(cam, cam) - r * r; q = cam + d * (-b + sqrt(b * b - c)); q.y -= h; if (d.y < 0.) q.y = max(q.y, -h);
        float t = d.y < 0. ? -cam.y / d.y : 1e9; vec3 g = cam + d * t;
        vec2 wn = vec2(-wall.w, wall.z); float side = dot(-wall.xy, wn); wn *= sign(side);
        float camIn = dot(cam.xz - wall.xy, wn);
        if (t < 1e8 && length(g.xz) < r) {
          best = t; float gi = dot(g.xz - wall.xy, wn) - .55;
          if (camIn < 0. && gi < 0.) g.xz -= 2. * gi * wn;                // floor under the building: more of the same concrete
          q = vec3(g.x, -h, g.z); spot = g.xz; fine = smoothstep(.8, 4.5, length(g.xz));
        }
        float den = dot(d.xz, wn);
        if (den < 0. && camIn > 0.) {
          t = -camIn / den; vec3 w = cam + d * t; float k = dot(w.xz - wall.xy, wall.zw);
          if (t < best + .001 && w.y >= 0. && k > roof[0].x && w.y < roofAt(k)) { best = t; q = w - vec3(0., h, 0.); fine = 0.; }
        }
        q = normalize(q);
        vec2 uv = vec2(atan(q.z, q.x) / 6.2831853 + .5, asin(clamp(q.y, -1., 1.)) / 3.14159265 + .5);
        vec2 dx = dFdx(uv), dy = dFdy(uv); dx.x -= floor(dx.x + .5); dy.x -= floor(dy.x + .5);
        float lim = .004; dx = clamp(dx, -lim, lim); dy = clamp(dy, -lim, lim);
        vec3 col = textureGrad(map, uv, dx, dy).rgb;
        // The photograph is coarse where the floor runs away from the camera that took it: scanned concrete puts the grain back.
        vec2 s1 = spot / 2., s2 = mat2(.8, .6, -.6, .8) * spot / 3.1;
        float grit = (texture2D(ground, s1).r * 2. - 1.) * .75 + (texture2D(ground, s2).r * 2. - 1.) * .6;
        col *= 1. + grit * fine * .62;
        ${GRADE}
        gl_FragColor = vec4(max(col, 0.), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 24), mat);
  m.renderOrder = -2; m.frustumCulled = false;
  const inv = new THREE.Matrix4();
  m.onBeforeRender = (r, s, c) => { mat.uniforms.cam.value.setFromMatrixPosition(c.matrixWorld).applyMatrix4(inv.copy(m.matrixWorld).invert()); mat.uniformsNeedUpdate = true; };
  return m;
}

// Some models carry panels whose faces point inwards, which would then stand in their own shadow.
function inside(g) {
  const n = g.attributes.normal, ix = g.index; for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
}
function dress(root, looks) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material, look = looks[src.name] || looks['*'] || null;
    const mat = new THREE.MeshPhysicalMaterial();
    THREE.MeshStandardMaterial.prototype.copy.call(mat, src);
    mat.vertexColors = false; mat.name = src.name; mat.envMapIntensity = 2.1;
    if (look) for (const [k, v] of Object.entries(look)) {
      if (k === 'flip') inside(o.geometry); else if (k === 'color' || k === 'emissive' || k === 'attenuationColor') mat[k].set(v); else mat[k] = v;
    }
    const clear = mat.transparent || mat.opacity < 1;
    if (clear) { mat.depthWrite = false; o.renderOrder = 2; }
    o.castShadow = !clear; o.receiveShadow = true;
    if (clear) glass(mat); else if (o.geometry.attributes.color) occlude(mat);
    o.material = mat;
  });
}
// Glass keeps its full reflections however clear it is.
function glass(mat) {
  Object.assign(mat, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: true });
  mat.onBeforeCompile = (s) => { s.uniforms.cabin = cabin; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float cabin;').replace('#include <opaque_fragment>', `
      outgoingLight = totalDiffuse * diffuseColor.a + totalSpecular;
      #ifdef USE_CLEARCOAT
        outgoingLight += (clearcoatSpecularDirect + clearcoatSpecularIndirect) * material.clearcoat;
      #endif
      gl_FragColor = vec4(outgoingLight + totalEmissiveRadiance * diffuseColor.a, diffuseColor.a) * (1. - .9 * cabin);`); };
  mat.customProgramCacheKey = () => 'glass';
}
// Baked shading per vertex dims both soft light and reflections.
function occlude(mat) {
  mat.customProgramCacheKey = () => 'shaded';
  mat.onBeforeCompile = (s) => {
    s.uniforms.cabin = cabin;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color; varying float vAO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAO = color.r;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAO; uniform float cabin;').replace('#include <aomap_fragment>', `
      float ao_ = clamp(vAO, 0., 1.); ao_ = mix(ao_, .3 + .7 * sqrt(ao_), cabin); reflectedLight.indirectDiffuse *= ao_;
      float so_ = smoothstep(.0, .75, ao_); reflectedLight.indirectSpecular *= so_;
      #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= so_;
      #endif`);
  };
}
