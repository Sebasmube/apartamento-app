// Comprueba que una versión instalada pasa sola a la actual sin perder datos. Uso: node test/actualizacion.mjs <motor> <ref>...
import { createRequire } from 'node:module'; import { execSync } from 'node:child_process'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const pw = createRequire(process.env.PW || import.meta.url)('playwright'), [, , motor, ...refs] = process.argv, raiz = new URL('../', import.meta.url).pathname, T = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-'));
const tipos = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', png: 'image/png', webmanifest: 'application/manifest+json' };
const meta = /VERSION = '([\d.]+)'/.exec(fs.readFileSync(raiz + 'app/js/config.js', 'utf8'))[1], espera = ms => new Promise(r => setTimeout(r, ms));
let puerto = 8200;
for (const ref of refs) {
  let dir = path.join(T, ref); fs.mkdirSync(dir); execSync(`git archive ${ref} app | tar -x -C ${dir}`, { cwd: raiz }); dir += '/app';
  const srv = http.createServer((q, r) => { const f = path.join(dir, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': tipos[f.split('.').pop()] || 'text/plain', 'cache-control': 'max-age=600' }); r.end(b); }); }).listen(++puerto);
  const b = await pw[motor].launch(), c = await b.newContext(), U = `http://localhost:${puerto}/`, ver = async p => { try { return await p.evaluate(() => import('./js/config.js').then(m => m.VERSION)); } catch { return '…'; } };
  let p = await c.newPage(); await p.goto(U); await p.fill('#b1', '123000000'); await p.click('#si'); await espera(2500); const antes = await ver(p); await p.close();
  dir = raiz + 'app'; p = await c.newPage(); await p.goto(U); let s = 0, v; for (; s < 15; s++) { await espera(1000); v = await ver(p); if (v === meta) break; } const sola = v === meta;
  if (!sola) { await p.close(); p = await c.newPage(); await p.goto(U); await espera(2500); v = await ver(p); }
  const precio = await p.evaluate(() => new Promise(r => { const q = indexedDB.open('apartamento', 1); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('datos'); g.onsuccess = () => r(g.result?.config.precio); }; }));
  const ok = v === meta && precio === 123000000; console.log(ok ? 'ok   ' : 'FALLA', motor, `${antes} → ${v}`, sola ? `sola, en la primera apertura (${s + 1} s)` : 'en la segunda apertura', '| datos', precio); if (!ok) process.exitCode = 1;
  await b.close(); srv.close();
}
