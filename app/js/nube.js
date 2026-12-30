// Sincronización con un repositorio PRIVADO de GitHub. La clave solo se guarda en cada equipo.
import { REPO_DATOS } from './config.js';
import { unir, carpetaDe } from './datos.js';
const API = 'https://api.github.com';

export const aB64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
export const deB64 = s => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0));
export class ErrorNube extends Error { constructor(m, codigo) { super(m); this.codigo = codigo; } }

async function pedir(clave, ruta, op = {}) {
  let r;
  try {
    r = await fetch(API + ruta, { cache: 'no-store', ...op, headers: { Authorization: `Bearer ${clave}`, Accept: op.crudo ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  } catch { throw new ErrorNube('No hay conexión a internet. Tus datos siguen guardados en este equipo.', 0); }
  if (r.status === 401) throw new ErrorNube('La clave de GitHub venció o no es válida. Crea una nueva en Opciones → Conexión.', 401);
  return r;
}
const leerJSON = async r => { if (!r.ok) throw new ErrorNube(`GitHub respondió con el error ${r.status}.`, r.status); return r.json(); };

export async function verificar(clave) {
  const yo = await leerJSON(await pedir(clave, '/user'));
  const r = await pedir(clave, `/repos/${yo.login}/${REPO_DATOS}`);
  if (r.status === 404) throw new ErrorNube(`La clave no tiene acceso al repositorio ${REPO_DATOS}. Al crearla, elígelo en "Only select repositories".`, 404);
  const repo = await leerJSON(r);
  if (!repo.private) throw new ErrorNube(`El repositorio ${REPO_DATOS} es público. Cámbialo a privado antes de conectar: ahí van tus datos.`, 409);
  if (repo.permissions && !repo.permissions.push) throw new ErrorNube('La clave es de solo lectura. Dale permiso "Contents: Read and write".', 403);
  return { usuario: yo.login, clave };
}
const base = n => `/repos/${n.usuario}/${REPO_DATOS}/contents/`;
const ruta = p => p.split('/').map(encodeURIComponent).join('/');
export const rutaFactura = f => `facturas/${carpetaDe(f.periodo)}/${f.id.slice(0, 8)}-${f.nombre.replace(/[^\p{L}\p{N}. _-]/gu, '_')}`;

async function bajarDatos(n) {
  const r = await pedir(n.clave, base(n) + 'datos.json');
  if (r.status === 404) return { datos: null };
  const j = await leerJSON(r);
  if (j.content) return { datos: JSON.parse(new TextDecoder().decode(deB64(j.content))), sha: j.sha };
  return { datos: await leerJSON(await pedir(n.clave, base(n) + 'datos.json', { crudo: true })), sha: j.sha }; // más de 1 MB
}
export async function traer(n, local) { const { datos } = await bajarDatos(n); return unir(local, datos); }

const orden = x => Array.isArray(x) ? x.map(orden) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, orden(x[k])])) : x;
const igual = (a, b) => JSON.stringify(orden(a)) === JSON.stringify(orden(b));

export async function sincronizar(n, local) {
  for (let intento = 0; intento < 4; intento++) {
    const { datos, sha } = await bajarDatos(n), junto = unir(local, datos);
    if (datos && igual(datos, junto)) return junto;
    const r = await pedir(n.clave, base(n) + 'datos.json', { method: 'PUT', body: JSON.stringify({ message: 'Actualizar datos', content: aB64(new TextEncoder().encode(JSON.stringify(junto, null, 1))), ...(sha && { sha }) }) });
    if (r.ok) return junto;
    if (r.status !== 409 && r.status !== 422) await leerJSON(r); // 409/422: el otro equipo guardó a la vez → se vuelve a unir
  }
  throw new ErrorNube('El otro equipo está guardando al mismo tiempo. Intenta de nuevo en un momento.', 409);
}
export async function subirFactura(n, f, buf) {
  const p = base(n) + ruta(rutaFactura(f)), r = await pedir(n.clave, p, { method: 'PUT', body: JSON.stringify({ message: 'Agregar factura', content: aB64(buf) }) });
  if (r.ok) return;
  if (r.status === 422 || r.status === 409) { const ya = await pedir(n.clave, p); if (ya.ok) return; }
  await leerJSON(r);
}
export async function bajarFactura(n, f) {
  const r = await pedir(n.clave, base(n) + ruta(rutaFactura(f)), { crudo: true });
  if (!r.ok) throw new ErrorNube(r.status === 404 ? 'Esta factura aún no se ha guardado desde el otro equipo.' : `GitHub respondió con el error ${r.status}.`, r.status);
  return r.arrayBuffer();
}
