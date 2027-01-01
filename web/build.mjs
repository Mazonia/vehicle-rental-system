// node build.mjs : writes ../index.html, ../assets/app.js and ../assets/app.css
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir, unlink } from 'node:fs/promises';
import { FLEET } from './src/fleet.js';
import { PHOTOS } from './src/photos.js';

const out = '../assets/';
for (const f of await readdir(out)) if (/^(app|chunk|scene)-?.*\.js$/.test(f)) await unlink(out + f);
await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, splitting: true, format: 'esm', target: 'es2022', outdir: out, chunkNames: 'chunk-[hash]', legalComments: 'none' });
await build({ entryPoints: ['src/app.css'], bundle: true, minify: true, outdir: out, external: ['fonts/*'] });
const boot = (await readFile('src/boot.html', 'utf8')).trim(), sha = (t) => `'sha256-${createHash('sha256').update(t).digest('base64')}'`;
const inline = [...boot.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => sha(m[1]));
const styles = [...boot.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => sha(m[1]));
const csp = ["default-src 'none'", `script-src 'self' 'wasm-unsafe-eval' ${inline.join(' ')}`, `style-src 'self' ${styles.join(' ')}`, "img-src 'self' data: blob:", "media-src 'self' blob:", "font-src 'self'", "connect-src 'self' data: blob:", "worker-src 'self' blob:", "base-uri 'none'", "form-action 'self'"].join('; ');
const v = createHash('sha256').update(await readFile(out + 'app.js')).update(await readFile(out + 'app.css')).digest('hex').slice(0, 10);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fleet = FLEET.map((f) => `<li><span class="veh"><img src="assets/photos/${f.key}-${PHOTOS[f.key].face}-s.webp" alt="" width="240" height="150"><b>${esc(f.name)}</b><span>$${f.rate} a day</span></span></li>`).join('');
const credits = FLEET.map((f) => { const p = PHOTOS[f.key], l = p.url ? `<a href="${esc(p.url)}">${esc(p.lic)}</a>` : esc(p.lic); return `<a href="${esc(p.pics[0].page)}">${esc(f.name)}</a> by ${esc(p.by)}, ${l}`; }).join('; ');
let page = await readFile('src/page.html', 'utf8');
for (const [k, t] of Object.entries({ csp, boot, v, fleet, credits })) page = page.replaceAll(`{{${k}}}`, () => t);
await writeFile('../index.html', page);
console.log('built', v, (await readdir(out)).filter((f) => /\.(js|css)$/.test(f)).join(' '));
