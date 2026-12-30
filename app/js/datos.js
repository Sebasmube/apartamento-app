import { uvr, cuotaPara, tasaMensual, sumarMes, MESES } from './motor.js';

export const vacio = () => ({
  v: 1,
  config: { t: 0, precio: 0, inicial: 0, ingresos: 0, cesantias: 0, usaCesantias: false, mesAnual: 2, metaAnios: 10,
    inf: { anios: { 2026: 6.87, 2027: 5.34, 2028: 4 }, largoPlazo: 4 } },
  credito: { t: 0 }, uvr: { '2026-12-15': 422.0638, '2027-01-15': 423.6254 }, pagos: {}, cuotas: {}, facturas: {},
});

// Une los datos de dos equipos: en cada registro gana el cambio más reciente.
export function unir(a, b) {
  if (!b) return a;
  const r = vacio();
  for (const k of ['config', 'credito']) r[k] = { ...((b[k]?.t || 0) > (a[k]?.t || 0) ? b[k] : a[k]) };
  r.uvr = { ...r.uvr, ...a.uvr, ...b.uvr };
  for (const k of ['pagos', 'cuotas', 'facturas']) {
    r[k] = { ...a[k] };
    for (const [id, x] of Object.entries(b[k] || {})) if (!r[k][id] || (x.t || 0) > (r[k][id].t || 0)) r[k][id] = x;
  }
  return r;
}
export const vivos = o => Object.entries(o).filter(([, x]) => !x.borrado).map(([id, x]) => ({ id, ...x }));

export const nombreMedio = m => /^PAG/.test(m) ? 'Pago en banco' : /^ANTICIPO/.test(m) ? 'Aplicación de anticipo' : /^NDACESAN/.test(m) ? 'Cesantías' :
  ({ cuota: 'Pago de cuota', abonoPlazo: 'Abono para reducir plazo', abonoCuota: 'Abono para reducir cuota', futuras: 'Abono a cuotas futuras', cesantias: 'Cesantías' })[m] || m;
export const esEntrada = p => !/^ANTICIPO/.test(p.medio);
export const mesLargo = p => { const [y, m] = p.split('-'); return `${MESES[m - 1]} de ${y}`; };
export const carpetaDe = p => { const [y, m] = p.split('-'); const n = MESES[m - 1]; return `${y}/${m} - ${n[0].toUpperCase()}${n.slice(1)}`; };

export function aplicarExtracto(s, e, t = Date.now()) {
  const periodo = e.vence.slice(0, 7), vU = uvr(e.vence, s.uvr, s.config.inf).valor;
  if (!s.credito.fechaSaldo || e.fechaCorte >= s.credito.fechaSaldo || !s.credito.seguros?.incendio) {
    const viejo = s.credito.fechaSaldo && e.fechaCorte < s.credito.fechaSaldo;
    s.credito = { ...s.credito, t, ea: e.ea, eaMora: e.eaMora, cuotasTotales: e.cuotasTotales, seguros: { vida: e.vida, incendio: e.incendio, desempleo: e.desempleo } };
    if (!viejo) Object.assign(s.credito, { saldoUVR: e.saldoUVR, fechaSaldo: e.fechaCorte, periodo, cuotaUVR: e.cuota / vU, fin: sumarMes(periodo, e.pendientes),
      aFavor: Math.max(0, e.anticipos - e.subtotal) });
  }
  const c = s.cuotas[periodo] || {};
  s.cuotas[periodo] = { ...c, t, vence: e.vence, numero: e.cuotaActual, cuota: e.cuota, capital: e.capital, interes: e.interes, vida: e.vida, incendio: e.incendio,
    desempleo: e.desempleo, subtotal: e.subtotal, anticipos: e.anticipos, total: e.total,
    pagada: c.pagada || e.total === 0, cubierta: c.cubierta || (!c.pagada && e.total === 0) };
  return periodo;
}

export function aplicarEstado(s, e, t = Date.now()) {
  const periodo = e.vence.slice(0, 7);
  if (!s.credito.fechaSaldo || e.fecha >= s.credito.fechaSaldo) {
    const seg = s.credito.seguros, suma = seg ? seg.vida + seg.incendio + seg.desempleo : 0, k = suma ? e.seguro / suma : 0;
    s.credito = { ...s.credito, t, ea: e.ea, eaMora: e.eaMora, saldoUVR: e.saldoUVR, fechaSaldo: e.fecha, periodo, fin: s.credito.fin || e.vencimientoFinal.slice(0, 7),
      cuotaUVR: e.cuota / uvr(e.vence, s.uvr, s.config.inf).valor, seguros: k ? { vida: seg.vida * k, incendio: seg.incendio * k, desempleo: seg.desempleo * k } : { vida: e.seguro, incendio: 0, desempleo: 0 },
      aFavor: Math.max(0, e.anticipos - e.cuota - e.seguro), anticipoPesos: e.anticipoPesos };
  }
  Object.assign(s.credito, { t, prestamo: e.prestamo, prestamoUVR: e.desembolsos.reduce((a, d) => a + d.uvr, 0), apertura: e.apertura });
  // El reporte es la fuente oficial: reemplaza los pagos anotados a mano que coincidan.
  const usados = new Set(), vistos = {};
  for (const r of e.pagos) {
    const clave = `fna-${r.fecha}-${r.medio}-${r.valor.toFixed(2)}`; vistos[clave] = (vistos[clave] || 0) + 1;
    const id = vistos[clave] > 1 ? `${clave}-${vistos[clave]}` : clave;
    if (esEntrada(r)) {
      const m = vivos(s.pagos).find(p => p.manual && !usados.has(p.id) && Math.abs(p.valor - r.valor) <= 1 && Math.abs(Date.parse(p.fecha) - Date.parse(r.fecha)) <= 7 * 864e5);
      if (m) { usados.add(m.id); s.pagos[m.id] = { ...s.pagos[m.id], borrado: true, t }; }
    }
    s.pagos[id] = { t, oficial: true, fecha: r.fecha, medio: r.medio, valor: r.valor, capital: r.capital, capitalUVR: r.capitalUVR, interes: r.interes, mora: r.mora,
      seguros: r.seguros, anticipado: r.anticipado, saldoUVR: r.saldoUVR - r.capitalUVR };
  }
  const meses = {};
  for (const r of e.pagos) if (r.interes > 0) {
    const m = meses[r.fecha.slice(0, 7)] ||= { fecha: r.fecha, capital: 0, interes: 0, mora: 0, seguros: 0 };
    for (const k of ['capital', 'interes', 'mora', 'seguros']) m[k] += r[k];
  }
  for (const [p, m] of Object.entries(meses)) {
    const c = s.cuotas[p] || {};
    s.cuotas[p] = { ...c, t, vence: p + '-15', pagada: true, fechaPago: c.fechaPago || m.fecha, capital: m.capital, interes: m.interes, mora: m.mora,
      cuota: m.capital + m.interes, seguros: m.seguros, subtotal: m.capital + m.interes + m.mora + m.seguros };
  }
  return periodo;
}

// Situación del crédito a hoy: parte del último documento, resta abonos posteriores y avanza las cuotas ya vencidas.
export function vigente(s, hoy) {
  const c = s.credito; if (!c.saldoUVR) return null;
  const i = tasaMensual(c.ea), U = f => uvr(f, s.uvr, s.config.inf).valor;
  let saldo = c.saldoUVR, cuota = c.cuotaUVR, periodo = c.periodo;
  const abonos = vivos(s.pagos).filter(p => p.manual && /^abono/.test(p.medio) && p.fecha > c.fechaSaldo).sort((a, b) => a.fecha < b.fecha ? -1 : 1);
  const n = p => { const [a, b] = p.split('-').map(Number), [x, y] = c.fin.split('-').map(Number); return (x - a) * 12 + y - b + 1; };
  let k = 0;
  const abonar = hasta => {
    for (; k < abonos.length && abonos[k].fecha <= hasta; k++) {
      saldo = Math.max(0, saldo - abonos[k].valor / U(abonos[k].fecha));
      if (abonos[k].medio === 'abonoCuota') cuota = cuotaPara(saldo, i, n(periodo));
    }
  };
  while (periodo + '-15' < hoy && saldo > 0 && n(periodo) > 1) {
    abonar(periodo + '-15'); saldo = Math.max(0, saldo - (cuota - saldo * i)); periodo = sumarMes(periodo, 1);
  }
  abonar(hoy);
  return { saldo, ea: c.ea, cuota, n: n(periodo), inicio: periodo, seguros: c.seguros, uvrHoy: U(hoy), anclas: s.uvr, inf: s.config.inf, avanzado: periodo !== c.periodo };
}

export function resumen(s) {
  const P = vivos(s.pagos), S = (k, f = () => true) => P.filter(f).reduce((a, p) => a + (p[k] || 0), 0);
  const c = s.credito, abonosNuevos = P.filter(p => p.manual && /^abono/.test(p.medio)).reduce((a, p) => a + p.valor, 0);
  const total = s.config.precio, prestamo = c.prestamo || Math.max(0, total - s.config.inicial);
  const uvr0 = c.prestamoUVR, avance = uvr0 ? Math.max(0, 1 - c.saldoUVR / uvr0) : prestamo ? S('capital') / prestamo : 0;
  return { puesto: S('valor', esEntrada), capital: S('capital') + abonosNuevos, interes: S('interes') + S('mora'), mora: S('mora'), seguros: S('seguros'),
    porConfirmar: S('valor', p => p.manual && !/^abono/.test(p.medio)), anticipos: c.anticipoPesos || 0, prestamo, capitalPagado: Math.min(prestamo, prestamo * avance + abonosNuevos), avance };
}
