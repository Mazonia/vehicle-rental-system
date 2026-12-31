import * as THREE from 'three';

// A scan is a cloud of soft coloured ellipsoids worked out from photographs ("Gaussian splats").
// This file reads one, draws it inside the ordinary scene and finds the point under a finger.
const MAX = 1500000, SOLID = 26, C0 = 0.28209479177387814;
const clamp8 = (x) => (x < 0 ? 0 : x > 255 ? 255 : x), sigmoid = (x) => 1 / (1 + Math.exp(-x));
const blank = (n) => { if (!(n > 0 && n <= MAX)) throw new Error('This file holds no scan, or one that is too large.'); return { n, pos: new Float32Array(n * 3), scale: new Float32Array(n * 3), rot: new Float32Array(n * 4), rgba: new Uint8Array(n * 4) }; };

// Chosen files are untrusted: sizes are checked before anything is read, and numbers that make no sense are dropped later.
export async function readScan(buffer) {
  const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  if (head[0] === 0x1f && head[1] === 0x8b) return readSpz(await gunzip(buffer).catch((e) => { throw e instanceof TypeError ? new Error('This file is damaged.') : e; }));
  if (head[0] === 0x70 && head[1] === 0x6c && head[2] === 0x79) return readPly(buffer);
  if (buffer.byteLength && buffer.byteLength % 32 === 0) return readSplat(buffer);
  throw new Error('Choose a .ply, .spz or .splat file.');
}
async function gunzip(buffer) {
  const r = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(), parts = []; let size = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; size += value.length; if (size > 4e8) { r.cancel(); throw new Error('This file is too large.'); } parts.push(value); }
  const out = new Uint8Array(size); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
function readSpz(u) {
  const v = new DataView(u.buffer); if (u.length < 16 || v.getUint32(0, true) !== 0x5053474e) throw new Error('This is not a scan file.');
  const version = v.getUint32(4, true), n = v.getUint32(8, true), bits = u[13]; if (version !== 2 && version !== 3) throw new Error('This version of the scan format is not supported.');
  const s = blank(n), rb = version === 3 ? 4 : 3; if (u.length < 16 + n * (16 + rb)) throw new Error('This file is cut short.');
  let o = 16; const f = 1 / (1 << bits);
  for (let i = 0; i < n * 3; i++, o += 3) s.pos[i] = ((u[o] | (u[o + 1] << 8) | (u[o + 2] << 16)) << 8 >> 8) * f;
  for (let i = 0; i < n; i++) s.rgba[i * 4 + 3] = u[o++];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) s.rgba[i * 4 + k] = clamp8((0.5 + C0 * (u[o++] / 255 - 0.5) / 0.15) * 255);
  for (let i = 0; i < n * 3; i++) s.scale[i] = Math.exp(u[o++] / 16 - 10);
  for (let i = 0; i < n; i++, o += rb) {
    if (rb === 3) { const x = u[o] / 127.5 - 1, y = u[o + 1] / 127.5 - 1, z = u[o + 2] / 127.5 - 1; s.rot.set([x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))], i * 4); } else {
      let c = v.getUint32(o, true), sum = 0; const big = c >>> 30, q = [0, 0, 0, 0];
      for (let k = 3; k >= 0; k--) if (k !== big) { const m = c & 511, neg = (c >>> 9) & 1; c >>>= 10; q[k] = Math.SQRT1_2 * m / 511 * (neg ? -1 : 1); sum += q[k] * q[k]; }
      q[big] = Math.sqrt(Math.max(0, 1 - sum)); s.rot.set(q, i * 4);
    }
  }
  return s;
}
function readSplat(buffer) {
  const n = buffer.byteLength / 32, s = blank(n), f = new Float32Array(buffer), u = new Uint8Array(buffer);
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { s.pos[i * 3 + k] = f[i * 8 + k]; s.scale[i * 3 + k] = f[i * 8 + 3 + k]; } for (let k = 0; k < 4; k++) s.rgba[i * 4 + k] = u[i * 32 + 24 + k]; const q = (k) => (u[i * 32 + 28 + k] - 128) / 128; s.rot.set([q(1), q(2), q(3), q(0)], i * 4); }
  return s;
}
function readPly(buffer) {
  const top = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(16384, buffer.byteLength))), end = top.indexOf('end_header\n'); if (end < 0 || !/format binary_little_endian/.test(top)) throw new Error('This .ply file is not a scan.');
  const n = +(/element vertex (\d+)/.exec(top)?.[1] || 0), SIZE = { float: 4, double: 8, uchar: 1, char: 1, short: 2, ushort: 2, int: 4, uint: 4, float32: 4, uint8: 1 }, at = {}; let stride = 0;
  for (const m of top.slice(0, end).matchAll(/property (\w+) (\w+)/g)) { if (!SIZE[m[1]]) throw new Error('This .ply file is not a scan.'); at[m[2]] = m[1].startsWith('float') ? stride : -1; stride += SIZE[m[1]]; }
  const need = ['x', 'y', 'z', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3', 'opacity', 'f_dc_0', 'f_dc_1', 'f_dc_2']; if (need.some((k) => !(at[k] >= 0))) throw new Error('This .ply file holds points or a mesh, but not a scan.');
  const s = blank(n), v = new DataView(buffer, end + 11); if (v.byteLength < n * stride) throw new Error('This file is cut short.');
  const [x, y, z, a, b, c, r0, r1, r2, r3, op, d0, d1, d2] = need.map((k) => at[k]);
  for (let i = 0, o = 0; i < n; i++, o += stride) {
    const g = (k) => v.getFloat32(o + k, true); s.pos.set([g(x), g(y), g(z)], i * 3); s.scale.set([Math.exp(g(a)), Math.exp(g(b)), Math.exp(g(c))], i * 3); s.rot.set([g(r1), g(r2), g(r3), g(r0)], i * 4);
    s.rgba.set([clamp8((0.5 + C0 * g(d0)) * 255), clamp8((0.5 + C0 * g(d1)) * 255), clamp8((0.5 + C0 * g(d2)) * 255), sigmoid(g(op)) * 255], i * 4);
  }
  return s;
}

// Runs on its own thread: orders the points from far to near for the current view.
function sorter() {
  let pos = null, n = 0, depth, count, order;
  self.onmessage = (e) => {
    if (e.data.pos) { pos = e.data.pos; n = pos.length / 3; depth = new Uint16Array(n); count = new Uint32Array(65537); return; }
    const [a, b, c] = e.data.dir; let lo = Infinity, hi = -Infinity; const d = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = d[i] = pos[i * 3] * a + pos[i * 3 + 1] * b + pos[i * 3 + 2] * c; if (v < lo) lo = v; if (v > hi) hi = v; }
    const k = 65535 / (hi - lo || 1); count.fill(0); for (let i = 0; i < n; i++) count[(depth[i] = ((hi - d[i]) * k) | 0) + 1]++;
    for (let i = 1; i < 65537; i++) count[i] += count[i - 1];
    order = new Uint32Array(n); for (let i = 0; i < n; i++) order[count[depth[i]]++] = i;
    self.postMessage(order, [order.buffer]);
  };
}

// `fit` moves the scan into the bay: { tip (quarter turns forward), turn (degrees), size, x, y, z }. Everything is worked out once, so marks and scan share metres.
export function buildScan(s, fit = {}) {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(fit.turn || 0)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (fit.tip || 0) * Math.PI / 2)), size = fit.size || 1, p = new THREE.Vector3(), r = new THREE.Quaternion(), m = new THREE.Matrix4(), e = m.elements;
  const keep = []; for (let i = 0; i < s.n; i++) { let ok = s.rgba[i * 4 + 3] > 3; for (let k = 0; ok && k < 3; k++) ok = Number.isFinite(s.pos[i * 3 + k]) && Math.abs(s.pos[i * 3 + k]) < 1e4 && s.scale[i * 3 + k] < 1e3; if (ok) keep.push(i); }
  const n = keep.length; if (!n) throw new Error('This file holds no scan.');
  const W = 2048, H = Math.ceil(n * 2 / W), data = new Uint32Array(W * H * 4), f = new Float32Array(data.buffer), u8 = new Uint8Array(data.buffer), pos = new Float32Array(n * 3), thin = new Float32Array(n * 3), box = new THREE.Box3(), half = THREE.DataUtils.toHalfFloat;
  keep.forEach((i, j) => {
    p.fromArray(s.pos, i * 3).multiplyScalar(size).applyQuaternion(q); p.x += fit.x || 0; p.y += fit.y || 0; p.z += fit.z || 0; p.toArray(pos, j * 3); if (s.rgba[i * 4 + 3] > SOLID) box.expandByPoint(p);
    r.fromArray(s.rot, i * 4).normalize().premultiply(q); m.makeRotationFromQuaternion(r);
    const a = s.scale[i * 3] * size, b = s.scale[i * 3 + 1] * size, c = s.scale[i * 3 + 2] * size, cov = (x, y) => (a * a * e[x] * e[y] + b * b * e[4 + x] * e[4 + y] + c * c * e[8 + x] * e[8 + y]) * 1e4; // cm², so half floats keep their precision
    const t = a <= b && a <= c ? 0 : b <= c ? 4 : 8; thin.set([e[t], e[t + 1], e[t + 2]], j * 3);
    const o = j * 8; f[o] = p.x; f[o + 1] = p.y; f[o + 2] = p.z; for (let k = 0; k < 4; k++) u8[o * 4 + 12 + k] = s.rgba[i * 4 + k];
    data[o + 4] = half(cov(0, 0)) | (half(cov(0, 1)) << 16); data[o + 5] = half(cov(0, 2)) | (half(cov(1, 1)) << 16); data[o + 6] = half(cov(1, 2)) | (half(cov(2, 2)) << 16);
  });
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAIntegerFormat, THREE.UnsignedIntType); tex.internalFormat = 'RGBA32UI'; tex.needsUpdate = true;
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-2, -2, 0, 2, -2, 0, 2, 2, 0, -2, 2, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const id = new THREE.InstancedBufferAttribute(new Uint32Array(n), 1); id.gpuType = THREE.IntType; id.setUsage(THREE.DynamicDrawUsage); g.setAttribute('id', id); g.instanceCount = 0;
  // Photographs already carry their own light, so the colours are shown as they are.
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { data: { value: tex }, screen: { value: new THREE.Vector2(1, 1) }, gain: { value: 1 } },
    vertexShader: `precision highp usampler2D; uniform usampler2D data; uniform vec2 screen; in uint id; out vec4 c; out vec2 v;
      void main(){
        int i = int(id) * 2; uvec4 a = texelFetch(data, ivec2(i % ${W}, i / ${W}), 0), b = texelFetch(data, ivec2((i + 1) % ${W}, (i + 1) / ${W}), 0);
        vec4 cam = modelViewMatrix * vec4(uintBitsToFloat(a.xyz), 1.), at = projectionMatrix * cam; gl_Position = vec4(0., 0., 2., 1.);
        if (cam.z > -.05 || abs(at.x) > 1.3 * at.w || abs(at.y) > 1.3 * at.w) return;
        vec2 p = unpackHalf2x16(b.x), q = unpackHalf2x16(b.y), r = unpackHalf2x16(b.z);
        mat3 V = mat3(p.x, p.y, q.x, p.y, q.y, r.x, q.x, r.x, r.y) * 1e-4, R = mat3(modelViewMatrix);
        vec2 f = vec2(projectionMatrix[0][0] * screen.x, projectionMatrix[1][1] * screen.y) * .5;
        mat3 J = mat3(f.x / cam.z, 0., 0., 0., f.y / cam.z, 0., -f.x * cam.x / (cam.z * cam.z), -f.y * cam.y / (cam.z * cam.z), 0.);
        mat3 T = J * R; mat3 S = T * V * transpose(T); float A = S[0][0] + .08, D = S[1][1] + .08, B = S[0][1];
        float mid = (A + D) * .5, rad = length(vec2((A - D) * .5, B)), l1 = mid + rad, l2 = max(mid - rad, .05);
        vec2 dir = abs(B) < 1e-6 ? (A >= D ? vec2(1., 0.) : vec2(0., 1.)) : normalize(vec2(B, l1 - A));
        vec2 e1 = min(sqrt(2. * l1), 1024.) * dir, e2 = min(sqrt(2. * l2), 1024.) * vec2(dir.y, -dir.x);
        c = vec4(uvec4(a.w, a.w >> 8, a.w >> 16, a.w >> 24) & 255u) / 255.; v = position.xy;
        gl_Position = vec4(at.xy / at.w + (v.x * e1 + v.y * e2) / screen * 2., at.z / at.w, 1.);
      }`,
    fragmentShader: 'precision highp float; in vec4 c; in vec2 v; uniform float gain; out vec4 o; void main(){ float d = dot(v, v); if (d > 4.) discard; float a = exp(-d) * c.a; o = vec4(c.rgb * gain * a, a); }',
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 1;
  const worker = new Worker(URL.createObjectURL(new Blob([`(${sorter})()`], { type: 'text/javascript' }))); worker.postMessage({ pos });
  let busy = false, last = null, first = null, sorted = null; const dir = new THREE.Vector3(), started = new Promise((ok) => { first = ok; });
  mesh.userData = {
    box, count: n, started, onsort: null,
    // Asks for a new order when the view has turned enough; the old one is shown until it arrives.
    view(camera) { dir.set(0, 0, -1).transformDirection(camera.matrixWorld); if (busy || (last && last.dot(dir) > 0.9997)) return; busy = true; last = dir.clone(); worker.postMessage({ dir: dir.toArray() }); },
    // Whether the order on screen is the one this view needs.
    settled(camera) { return !!sorted && sorted.dot(dir.set(0, 0, -1).transformDirection(camera.matrixWorld)) > 0.9997; },
    screen(w, h) { mat.uniforms.screen.value.set(w, h); },
    // Surfaces are many faint layers. Going along the ray, the point where they add up to half solid is what a finger touches.
    pick(ray) {
      const o = ray.origin, d = ray.direction; const hits = [];
      for (let j = 0; j < n; j++) { const x = pos[j * 3] - o.x, y = pos[j * 3 + 1] - o.y, z = pos[j * 3 + 2] - o.z, t = x * d.x + y * d.y + z * d.z; if (t > 0.2 && x * x + y * y + z * z - t * t < 0.0004) hits.push([t, j]); }
      hits.sort((a, b) => a[0] - b[0]); let best = -1, clear = 1; for (const [, j] of hits) if ((clear *= 1 - u8[j * 32 + 15] / 255) < 0.5) { best = j; break; }
      if (best < 0) return null; const nrm = new THREE.Vector3().fromArray(thin, best * 3); if (nrm.dot(d) > 0) nrm.negate(); return { p: [pos[best * 3], pos[best * 3 + 1], pos[best * 3 + 2]], n: nrm.toArray() };
    },
    dispose() { worker.terminate(); g.dispose(); mat.dispose(); tex.dispose(); },
  };
  worker.onmessage = (ev) => { id.array.set(ev.data); id.needsUpdate = true; g.instanceCount = n; busy = false; sorted = last; first(); mesh.userData.onsort?.(); };
  return mesh;
}
