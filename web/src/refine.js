import * as THREE from 'three';

// Once nothing moves, the picture is drawn a few dozen times with the camera a fraction of a pixel off and the sun
// at another point of its disc. The average has clean edges, thin panel gaps and shadows that soften with distance.
export function createRefine(renderer, scene, camera, light, { small = false } = {}) {
  const TOTAL = small ? 16 : 28, size = new THREE.Vector2(), at = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  // Marked like a headset's target, so the renderer finishes the colours exactly as it does for the canvas.
  const target = (samples = 0) => { const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, generateMipmaps: false }); t.texture.colorSpace = THREE.SRGBColorSpace; t.isXRRenderTarget = true; return t; };
  const plain = () => { const t = target(); t.isXRRenderTarget = false; t.texture.colorSpace = THREE.NoColorSpace; return t; };
  const one = target(); let sum = plain(), spare = plain();
  const quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))); quad.frustumCulled = false;
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (uniforms, body) => new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: body });
  const mixIn = pass({ a: { value: null }, b: { value: null }, k: { value: 0 } }, 'uniform sampler2D a, b; uniform float k; void main(){ ivec2 p = ivec2(gl_FragCoord.xy); gl_FragColor = mix(texelFetch(a, p, 0), texelFetch(b, p, 0), k); }');
  const copy = pass({ a: { value: null } }, 'uniform sampler2D a; void main(){ gl_FragColor = vec4(texelFetch(a, ivec2(gl_FragCoord.xy), 0).rgb, 1.); }');
  const run = (m, to) => { quad.material = m; renderer.setRenderTarget(to); const a = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.render(quad, flat); renderer.shadowMap.autoUpdate = a; renderer.setRenderTarget(null); };
  const vdc = (i, b) => { let f = 1, r = 0; while (i) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  let n = TOTAL, on = true, slow = 0;
  return {
    get done() { return !on || n >= TOTAL; }, get on() { return on; }, set on(x) { on = x; },
    restart() { n = 0; },
    more(dt) {
      if (!on || n >= TOTAL) return false;
      renderer.getDrawingBufferSize(size); if (size.x * size.y > 5.4e6) { on = false; return false; }
      if (one.width !== size.x || one.height !== size.y) for (const t of [one, sum, spare]) t.setSize(size.x, size.y);
      if (n > 2) { slow = dt > 0.14 ? slow + 1 : Math.max(0, slow - 1); if (slow > 5) { on = false; return false; } }
      const i = n + 1, r = Math.sqrt(vdc(i, 5)) * 0.26, a = vdc(i, 7) * Math.PI * 2;
      at.copy(light.position); u.set(-at.z, 0, at.x).normalize(); v.crossVectors(at, u).normalize();
      light.position.addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r);
      camera.setViewOffset(size.x, size.y, vdc(i, 2) - 0.5, vdc(i, 3) - 0.5, size.x, size.y);
      light.shadow.needsUpdate = true; renderer.setRenderTarget(one); renderer.render(scene, camera); renderer.setRenderTarget(null);
      camera.clearViewOffset(); light.position.copy(at); light.shadow.needsUpdate = true;
      mixIn.uniforms.a.value = sum.texture; mixIn.uniforms.b.value = one.texture; mixIn.uniforms.k.value = 1 / i; run(mixIn, spare); [sum, spare] = [spare, sum]; n++;
      if (n >= 5) { copy.uniforms.a.value = sum.texture; run(copy, null); }
      return n < TOTAL;
    },
  };
}
