// Actualiza la interfaz sin reinstalar: compara la lista publicada, descarga solo los archivos que cambiaron,
// verifica cada uno con SHA-256 y cambia de versión cuando el conjunto está completo.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), fsp = fs.promises;
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const RUTA = /^(?!.*\.\.)[\w-][\w.-]*(\/[\w-][\w.-]*)*\.(html|css|js|mjs|json|png|ics|webmanifest)$/;
const comparar = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const VERSION = /^\d+\.\d+\.\d+$/;

module.exports = function crearParches({ origen, carpeta, incluida, programa, traer }) {
  const ESTADO = path.join(carpeta, 'estado.json');
  let est; try { est = JSON.parse(fs.readFileSync(ESTADO, 'utf8')); } catch { est = {}; }
  const guardar = () => { fs.mkdirSync(carpeta, { recursive: true }); fs.writeFileSync(ESTADO, JSON.stringify(est)); };
  const dir = id => path.join(carpeta, id);
  const valida = p => !!p && /^[0-9a-f]{16}$/.test(p.id) && VERSION.test(p.version) && fs.existsSync(path.join(dir(p.id), 'index.html'));
  const lista = raiz => { try { return JSON.parse(fs.readFileSync(path.join(raiz, 'version.json'), 'utf8')); } catch { return null; } };
  let enCurso = null;

  // Un instalador más nuevo que el parche manda. Un parche que no abre dos veces seguidas se descarta.
  if (est.actual && (!valida(est.actual) || comparar(est.actual.version, programa) < 0)) { est.actual = null; est.intentos = 0; guardar(); }
  if (est.actual && est.intentos >= 2) { est.malos = [...(est.malos || []), est.actual.id].slice(-10); est.actual = null; est.intentos = 0; guardar(); }
  if (est.actual) { est.intentos = (est.intentos || 0) + 1; guardar(); }
  let raiz = est.actual ? dir(est.actual.id) : incluida;

  async function bajar(ruta, max) {
    const r = await traer(`${origen}${ruta}?${Date.now()}`); if (!r.ok) throw new Error(`No se pudo descargar ${ruta} (${r.status})`);
    const b = Buffer.from(await r.arrayBuffer()); if (b.length > max) throw new Error('Archivo demasiado grande'); return b;
  }
  async function buscarAhora() {
    const m = JSON.parse((await bajar('version.json', 2e5)).toString('utf8'));
    if (!VERSION.test(m.version) || !VERSION.test(m.programa) || !m.archivos || !m.archivos['index.html']) throw new Error('Lista de versión no válida');
    for (const [r, h] of Object.entries(m.archivos)) if (!RUTA.test(r) || !/^[0-9a-f]{64}$/.test(h)) throw new Error('Lista de versión no válida');
    const id = sha(JSON.stringify(Object.entries(m.archivos).sort())).slice(0, 16), activa = est.actual?.version || lista(incluida)?.version || programa;
    if (comparar(m.programa, programa) > 0) return { estado: 'instalador', version: m.version };
    if (est.actual?.id === id || est.malos?.includes(id) || comparar(m.version, activa) <= 0) return { estado: 'aldia', version: activa };
    if (est.lista?.id === id && valida(est.lista)) return { estado: 'lista', version: m.version, bajados: 0 };
    const tmp = dir(id) + '.tmp'; await fsp.rm(tmp, { recursive: true, force: true }); let bajados = 0, bytes = 0;
    for (const [r, h] of Object.entries(m.archivos)) {
      let b = null; try { b = await fsp.readFile(path.join(raiz, r)); if (sha(b) !== h) b = null; } catch { /* archivo nuevo */ }
      if (!b) { b = await bajar(r, 2e7); if (sha(b) !== h) throw new Error(`El archivo ${r} llegó incompleto. Intenta más tarde.`); bajados++; bytes += b.length; }
      const d = path.join(tmp, r); await fsp.mkdir(path.dirname(d), { recursive: true }); await fsp.writeFile(d, b);
    }
    await fsp.writeFile(path.join(tmp, 'version.json'), JSON.stringify(m)); await fsp.rm(dir(id), { recursive: true, force: true }); await fsp.rename(tmp, dir(id));
    est.lista = { id, version: m.version }; guardar(); return { estado: 'lista', version: m.version, bajados, bytes };
  }
  return {
    raiz: () => raiz,
    buscar: () => enCurso ??= buscarAhora().finally(() => { enCurso = null; }),
    aplicar() { if (!valida(est.lista)) return false; const viejo = est.actual; est.actual = est.lista; est.lista = null; est.intentos = 1; guardar(); raiz = dir(est.actual.id);
      if (viejo && viejo.id !== est.actual.id) fs.rm(dir(viejo.id), { recursive: true, force: true }, () => {}); return true; },
    abrioBien() { if (est.intentos) { est.intentos = 0; guardar(); } },
  };
};
