const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), crear = require('../desktop/parches.js');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'apto-')), w = (d, o) => { for (const [k, v] of Object.entries(o)) { fs.mkdirSync(path.dirname(path.join(d, k)), { recursive: true }); fs.writeFileSync(path.join(d, k), v); } };
const h = b => crypto.createHash('sha256').update(b).digest('hex'), c = (ok, n) => { console.log(ok ? 'ok   ' : 'FALLA', n); if (!ok) process.exitCode = 1; };
const v1 = { 'index.html': 'uno', 'js/a.js': 'a1', 'vendor/grande.js': 'igual' }, inc = path.join(T, 'inc'), user = path.join(T, 'user');
const man = (version, f, programa = '1.3.0') => JSON.stringify({ version, programa, archivos: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, h(v)])) });
w(inc, { ...v1, 'version.json': man('1.3.0', v1) });
let web = {}, pedidos = []; const traer = async u => { const r = u.replace('x/', '').split('?')[0]; pedidos.push(r); return r in web ? { ok: true, arrayBuffer: async () => new TextEncoder().encode(web[r]).buffer } : { ok: false, status: 404 }; };
const nuevo = (programa = '1.3.0') => crear({ origen: 'x/', carpeta: user, incluida: inc, programa, traer }), falla = async (p, n) => { try { await p; c(false, n); } catch { c(true, n); } };
(async () => {
  web = { ...v1, 'version.json': man('1.3.0', v1) }; let p = nuevo(); c((await p.buscar()).estado === 'aldia', 'sin cambios: al día');
  const v2 = { ...v1, 'js/a.js': 'a2' }; web = { ...v2, 'version.json': man('1.3.1', v2) }; pedidos = [];
  const r = await p.buscar(); c(r.estado === 'lista' && r.bajados === 1 && pedidos.join() === 'version.json,js/a.js', 'baja solo el archivo que cambió');
  c(p.aplicar() && fs.readFileSync(path.join(p.raiz(), 'js/a.js'), 'utf8') === 'a2', 'aplica el parche'); p.abrioBien();
  p = nuevo(); c(p.raiz() !== inc, 'lo conserva al reabrir'); nuevo(); p = nuevo(); c(p.raiz() === inc, 'vuelve atrás si no abre dos veces'); c((await p.buscar()).estado === 'aldia', 'no reinstala un parche dañado');
  const v3 = { ...v2, 'index.html': 'tres' }; web = { ...v3, 'index.html': 'alterado', 'version.json': man('1.3.2', v3) }; await falla(p.buscar(), 'rechaza un archivo alterado'); c(p.raiz() === inc && !p.aplicar(), 'un parche rechazado no se aplica');
  web = { 'version.json': JSON.stringify({ version: '1.3.3', programa: '1.3.0', archivos: { 'index.html': h('x'), '../../mal.js': h('x') } }) }; await falla(p.buscar(), 'rechaza rutas fuera de la carpeta');
  web = { ...v3, 'version.json': man('2.0.0', v3, '2.0.0') }; c((await p.buscar()).estado === 'instalador', 'avisa si hace falta un instalador');
  web = { ...v3, 'version.json': man('1.3.4', v3) }; await p.buscar(); p.aplicar(); p.abrioBien(); c(nuevo('1.4.0').raiz() === inc, 'un instalador más nuevo reemplaza al parche'); fs.rmSync(T, { recursive: true });
})();
