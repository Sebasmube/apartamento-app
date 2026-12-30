// Actualiza app/uvr.json con los valores oficiales de la UVR de los días 15 (Banco de la República).
import fs from 'node:fs';
const ARCHIVO = new URL('../app/uvr.json', import.meta.url), BASE = 'https://suameca.banrep.gov.co/estadisticas-economicas-back/rest/estadisticaEconomicaRestService/';
const actual = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
let desfase = 0; // la hora de corte puede venir en UTC o en hora de Colombia
const dia = x => typeof x === 'number' && x > 1e12 ? new Date(x + desfase).toISOString().slice(0, 10)
  : typeof x === 'string' ? (/^(\d{4})[-/](\d\d)[-/](\d\d)/.exec(x)?.slice(1).join('-') ?? (m => m ? `${m[3]}-${m[2]}-${m[1]}` : null)(/^(\d\d)[-/](\d\d)[-/](\d{4})/.exec(x))) : null;
const valores = {};
const recorrer = n => {
  if (Array.isArray(n)) { if (n.length === 2 && dia(n[0]) && Number(n[1]) > 100 && Number(n[1]) < 5000) valores[dia(n[0])] = Number(n[1]); else n.forEach(recorrer); }
  else if (n && typeof n === 'object') { const v = Object.values(n), f = v.map(dia).find(Boolean), x = Number(n.valor ?? n.value); if (f && x > 100 && x < 5000) valores[f] = x; v.forEach(recorrer); }
};
for (const id of [850, 100005]) {
  const r = await fetch(`${BASE}consultaInformacionSerieXTipoDato?idSerie=${id}&tipoDato=0&cantDatos=120`, { headers: { Accept: 'application/json', Origin: 'https://suameca.banrep.gov.co', Referer: 'https://suameca.banrep.gov.co/' }, signal: AbortSignal.timeout(30e3) }).catch(e => ({ ok: false, status: `${e.message} ${e.cause?.code || ''} ${e.cause?.message || ''}` }));
  const t = r.ok ? await r.text() : ''; console.log('serie', id, r.status, t.slice(0, 300)); let j; try { j = JSON.parse(t); } catch { continue; }
  // Se acepta la serie solo si coincide con los valores oficiales ya conocidos.
  const sirve = [0, -5 * 36e5, 5 * 36e5].some(d => {
    desfase = d; Object.keys(valores).forEach(k => delete valores[k]); recorrer(j);
    const comunes = Object.keys(actual.anclas).filter(k => valores[k]);
    return comunes.length && comunes.every(k => Math.abs(valores[k] - actual.anclas[k]) < 0.001);
  });
  if (sirve) break; Object.keys(valores).forEach(k => delete valores[k]);
}
const fechas = Object.keys(valores).sort(); console.log('leídos', fechas.length, fechas[0], fechas.at(-1));
if (!fechas.length) { console.error('No se obtuvo una serie válida; se conserva el archivo actual.'); process.exit(1); }
const nuevas = fechas.filter(f => f.endsWith('-15') && !actual.anclas[f]);
if (nuevas.length) { for (const f of nuevas) actual.anclas[f] = valores[f]; actual.anclas = Object.fromEntries(Object.entries(actual.anclas).sort()); fs.writeFileSync(ARCHIVO, JSON.stringify(actual, null, 1) + '\n'); }
console.log('nuevas', nuevas.map(f => `${f}=${valores[f]}`).join(' ') || 'ninguna');
