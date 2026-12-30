// Motor financiero: crédito FNA en UVR, cuota fija, tasa efectiva anual, base 30/360.
export const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const pad = n => String(n).padStart(2, '0');
export const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
export const utc = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const dias = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const sumarMes = (periodo, n) => {
  const [y, m] = periodo.split('-').map(Number); const t = y * 12 + m - 1 + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
};
export const tasaMensual = ea => Math.pow(1 + ea / 100, 1 / 12) - 1;
export const cuotaPara = (saldo, i, n) => i ? saldo * i / (1 - Math.pow(1 + i, -n)) : saldo / n;

// ---------- UVR ----------
// La UVR va del día 15 de un mes al 15 del siguiente: UVR_t = UVR_15 · (1 + IPC)^(t/d).
// "anclas" son valores oficiales de los días 15. Entre dos anclas el valor diario es exacto;
// después de la última se proyecta con la inflación anual esperada.
export function inflacionDe(anio, inf) {
  return (inf?.anios?.[anio] ?? inf?.largoPlazo ?? 4) / 100;
}
export function uvr(fecha, anclas, inf) {
  const f = Object.keys(anclas).filter(k => anclas[k] > 0).sort();
  if (!f.length) return { valor: 0, estimado: true };
  if (anclas[fecha]) return { valor: anclas[fecha], estimado: false };
  if (fecha < f[0]) return { valor: anclas[f[0]] * Math.pow(1 + inflacionDe(+fecha.slice(0, 4), inf), -dias(fecha, f[0]) / 365), estimado: true };
  const ant = f.filter(k => k <= fecha).pop(), sig = f.find(k => k > fecha);
  if (sig) {
    const v = anclas[ant] * Math.pow(anclas[sig] / anclas[ant], dias(ant, fecha) / dias(ant, sig));
    return { valor: v, estimado: dias(ant, sig) > 31 };
  }
  // proyección año a año
  let v = anclas[ant], desde = ant;
  while (desde < fecha) {
    const y = +desde.slice(0, 4), fin = iso(y + 1, 1, 1), hasta = fin < fecha ? fin : fecha;
    v *= Math.pow(1 + inflacionDe(y, inf), dias(desde, hasta) / 365); desde = hasta;
  }
  return { valor: v, estimado: true };
}

// ---------- Simulación ----------
/* p: { saldo (UVR), ea, cuota (UVR), n (cuotas pendientes), inicio 'AAAA-MM' (primera cuota),
        seguros:{vida,incendio,desempleo} en pesos de hoy, uvrHoy, anclas, inf,
        extra (pesos de hoy por mes), anual (pesos de hoy, una vez al año), mesAnual (1-12),
        modo 'plazo' | 'cuota' } */
export function simular(p) {
  const i = tasaMensual(p.ea), filas = [];
  const seg = p.seguros || {}, aUvr = x => (x || 0) / p.uvrHoy;
  const vida = aUvr(seg.vida) / p.saldo, fijos = aUvr(seg.incendio) + aUvr(seg.desempleo);
  let s = p.saldo, cuota = p.cuota, intT = 0, intHoy = 0, pagado = 0, segT = 0, extraT = 0;
  const tope = 720;
  for (let k = 0; k < tope && s > 1e-6; k++) {
    const periodo = sumarMes(p.inicio, k), v = uvr(periodo + '-15', p.anclas, p.inf).valor;
    const interes = s * i;
    if (cuota <= interes) return { filas, infinito: true };
    // en modo 'cuota' el plazo contratado manda: la última cuota cierra el saldo
    let pago = Math.min(cuota, s + interes);
    if (k === p.n - 1) pago = s + interes;
    const capital = pago - interes, seguros = s * vida + fijos;
    s -= capital;
    let extra = aUvr(p.extra) + (p.anual && +periodo.slice(5) === (p.mesAnual || 2) ? aUvr(p.anual) : 0);
    extra = Math.min(extra, s); s -= extra;
    if (s < 1e-6) s = 0;
    if (extra && p.modo === 'cuota' && s && p.n - k - 1 > 0) cuota = cuotaPara(s, i, p.n - k - 1);
    intT += interes * v; intHoy += interes * p.uvrHoy; segT += seguros * v; extraT += extra * v;
    pagado += (pago + seguros + extra) * v;
    filas.push({ k: k + 1, periodo, uvr: v, cuotaUvr: pago, cuota: pago * v, interes: interes * v, capital: capital * v,
      seguros: seguros * v, extra: extra * v, extraUvr: extra, saldoUvr: s, saldo: s * v });
  }
  return { filas, meses: filas.length, fin: filas.at(-1)?.periodo, intereses: intT, interesesHoy: intHoy, seguros: segT, extra: extraT, pagado };
}

// Abono mensual (pesos de hoy) para terminar en "meses", contando un abono anual opcional.
export function extraParaPlazo(p, meses) {
  let lo = 0, hi = p.saldo * p.uvrHoy;
  if (simular({ ...p, extra: 0, modo: 'plazo' }).meses <= meses) return 0;
  for (let j = 0; j < 50; j++) {
    const m = (lo + hi) / 2;
    if (simular({ ...p, extra: m, modo: 'plazo' }).meses <= meses) hi = m; else lo = m;
  }
  return hi;
}

// ---------- UVR frente a pesos ----------
// Mismo saldo y mismo plazo, sin seguros (serían parecidos en ambos). "hoy" descuenta la inflación: poder de compra actual.
export function compararPesos({ saldo, ea, eaPesos, n, inicio, uvrHoy, anclas, inf, costo = 0 }) {
  const i = tasaMensual(ea), j = tasaMensual(eaPesos), deuda = saldo * uvrHoy, cu = cuotaPara(saldo, i, n), cp = cuotaPara(deuda, j, n);
  const r = { n, deuda, cuotaUvr: cu * uvrHoy, cuotaPesos: cp, uvr: { total: 0, hoy: 0 }, pesos: { total: costo, hoy: costo }, cruceCuota: null, cruceSaldo: null, maxUvr: 0 };
  let su = saldo, sp = deuda, alt = saldo; r.antes = 0;
  for (let k = 0; k < n; k++) {
    const periodo = sumarMes(inicio, k), v = uvr(periodo + '-15', anclas, inf).valor, pu = cu * v;
    r.uvr.total += pu; r.uvr.hoy += cu * uvrHoy; r.pesos.total += cp; r.pesos.hoy += cp * uvrHoy / v;
    if (!r.cruceCuota && pu > cp) r.cruceCuota = periodo;
    su = su * (1 + i) - cu; sp = sp * (1 + j) - cp; r.maxUvr = Math.max(r.maxUvr, su * v);
    // seguir en UVR pagando la misma cuota que se pagaría en pesos
    if (alt > 0) { alt = alt * (1 + i) - cp / v; if (alt <= 0) r.antes = n - k - 1; }
  }
  r.sobra = alt > 1e-6 ? alt : 0; r.ahorroHoy = r.pesos.hoy - r.uvr.hoy; r.ahorroTotal = r.pesos.total - r.uvr.total;
  return r;
}
// Inflación anual constante con la que las dos opciones cuestan lo mismo.
export const inflacionEquilibrio = (ea, eaPesos) => ((1 + eaPesos / 100) / (1 + ea / 100) - 1) * 100;
