// Genera app/version.json: la lista de archivos con su huella, que usa la app de Windows para bajar solo lo que cambió.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const app = new URL('../app/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), archivos = {};
const ver = d => { for (const f of fs.readdirSync(path.join(app, d), { withFileTypes: true })) { const r = d ? `${d}/${f.name}` : f.name; if (f.isDirectory()) ver(r); else if (!['version.json', 'uvr.json', 'sw.js'].includes(r)) archivos[r] = crypto.createHash('sha256').update(fs.readFileSync(path.join(app, r))).digest('hex'); } };
ver('');
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const version = /VERSION = '([\d.]+)'/.exec(fs.readFileSync(path.join(app, 'js/config.js'), 'utf8'))[1];
// "programa": versión mínima del programa instalado que puede usar esta interfaz.
fs.writeFileSync(path.join(app, 'version.json'), JSON.stringify({ version, programa: pkg.programaMinimo, archivos }, null, 1));
console.log(version, Object.keys(archivos).length, 'archivos');
