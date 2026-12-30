// Lee los PDF del FNA (extracto y estado de cuenta) dentro del dispositivo. Nada sale del equipo.
const num = s => { const t = String(s).replace(/[$\s]/g, '').replace(/,/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; };
const mdy = s => { const m = /(\d\d)\/(\d\d)\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[1]}-${m[2]}` : null; };
const dmy = s => { const m = /(\d\d)\/(\d\d)\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

export async function leerPDF(buffer, pdfjs) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer.slice(0)), isEvalSupported: false }).promise;
  const it = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const t = await (await doc.getPage(p)).getTextContent();
    for (const i of t.items) {
      if (!i.str.trim()) continue;
      const [a, b, , , x, y] = i.transform, girado = Math.abs(b) > Math.abs(a); // el estado de cuenta viene girado 90°
      it.push({ p, x: girado ? y : x, y: girado ? x : y, s: i.str.trim() });
    }
  }
  return interpretar(it);
}

export function interpretar(it) {
  const todo = it.map(i => i.s).join(' ');
  if (/DISCRIMINACION DEL VALOR A PAGAR/.test(todo)) return estado(it);
  if (/Abono Extra Para Reducir Plazo/i.test(todo)) return extracto(it);
  return { tipo: 'otro' };
}

// En el extracto los rótulos son una imagen: se ubica cada valor por su posición en la hoja.
function extracto(it) {
  const uno = it.filter(i => i.p === 1);
  const en = (y, x0, x1) => uno.filter(i => Math.abs(i.y - y) < 5 && i.x >= x0 && i.x <= x1).sort((a, b) => a.x - b.x);
  const n = (y, x0, x1) => num(en(y, x0, x1)[0]?.s ?? '') ?? 0;
  const D = y => n(y, 480, 600), f = (x0, x1) => { const v = en(688, x0, x1).map(i => i.s); return v.length === 3 ? `${v[2]}-${v[0]}-${v[1]}` : null; };
  const e = {
    tipo: 'extracto', numero: en(654, 380, 440)[0]?.s, fechaCorte: f(380, 445), vence: f(495, 565),
    cuotasTotales: n(603, 40, 65), cuotaActual: n(603, 95, 125), pendientes: n(603, 150, 180), enMora: n(603, 222, 245),
    ea: n(603, 280, 320), eaMora: n(603, 340, 380), uvrCorte: n(603, 420, 465), saldoUVR: n(603, 466, 525), saldoPesos: n(603, 530, 600),
    capital: D(568), interes: D(556), cuota: D(544), vida: D(532), incendio: D(519), desempleo: D(507), vencido: D(493),
    honorarios: D(481), gastosJudiciales: D(468), otros: D(456), fng: D(443), subtotal: D(417), subsidio: D(405),
    antPagos: D(394), antCesantias: D(382), frech: D(371), total: D(357),
  };
  e.anticipos = e.antPagos + e.antCesantias;
  const suma = e.cuota + e.vida + e.incendio + e.desempleo + e.vencido + e.honorarios + e.gastosJudiciales + e.otros + e.fng;
  e.ok = !!(e.vence && e.fechaCorte && e.saldoUVR && e.ea && e.cuota && Math.abs(e.capital + e.interes - e.cuota) < 1 && Math.abs(suma - e.subtotal) < 1);
  return e;
}

function estado(it) {
  const pag = p => it.filter(i => i.p === p);
  const valor = (rotulo, x0, x1, p = 1) => {
    const r = pag(p).find(i => i.s.startsWith(rotulo)); if (!r) return null;
    return pag(p).filter(i => i !== r && Math.abs(i.y - r.y) < 6.5 && i.x >= x0 && i.x <= x1)
      .sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y))[0]?.s ?? null;
  };
  const e = {
    tipo: 'estado', fecha: mdy(valor('FECHA DE PROCESO', 780, 860)), uvr: num(valor('COTIZACION A LA FECHA', 780, 860)),
    numero: valor('CREDITO No', 100, 260), prestamo: num(valor('VALOR PRESTAMO', 700, 860)), apertura: mdy(valor('FECHA APERTURA', 480, 600)),
    vencimientoFinal: mdy(valor('VENCIMIENTO FINAL', 480, 600)), ea: parseFloat(valor('TASA INTERES', 480, 600)),
    eaMora: parseFloat(valor('TASA MORA', 480, 600)), facturadas: num(valor('CUOTAS FACTURADAS', 780, 860)),
    saldoUVR: num(valor('SALDO TOTAL CAPITAL', 320, 420)), saldoPesos: num(valor('SALDO TOTAL CAPITAL', 200, 319)),
    deudaTotal: num(valor('VALOR DEUDA TOTAL', 180, 319)), anticipoUVR: num(valor('CUOTA PAGADA', 320, 420)),
    anticipoPesos: Math.abs(num(valor('CUOTA PAGADA', 180, 319)) || 0), cuota: num(valor('VALOR CUOTA', 700, 860)),
    seguro: num(valor('VALOR SEGURO', 700, 860)), anticipos: num(valor('ANTICIPOS', 700, 860)), total: num(valor('VALOR TOTAL A PAGAR', 700, 860)),
    vence: dmy(valor('PAGUE ANTES DE', 700, 860)), desembolsos: [], pagos: [],
  };
  const maxP = Math.max(...it.map(i => i.p));
  // columnas de la tabla de pagos: [nombre, x izquierdo mínimo, x máximo]
  const col = [['medio', 55, 97], ['valor', 98, 142], ['capital', 143, 180], ['capitalUVR', 181, 225], ['opcion', 226, 268], ['opcionUVR', 269, 300],
    ['interes', 301, 338], ['interesUVR', 339, 371], ['mora', 372, 407], ['moraUVR', 408, 442], ['anticipado', 443, 482], ['anticipadoUVR', 483, 519],
    ['otros', 520, 556], ['otrosUVR', 557, 590], ['cxpf', 591, 630], ['cxca', 631, 670], ['cxcaUVR', 671, 705], ['seguros', 706, 755], ['saldo', 756, 808], ['saldoUVR', 809, 870]];
  for (let p = 1; p <= maxP; p++) {
    const its = pag(p), fechas = its.filter(i => i.x < 57 && /^\d\d\/\d\d\/\d{4}$/.test(i.s)).sort((a, b) => a.y - b.y);
    const yTabla = its.find(i => i.s === 'F PAGO')?.y ?? 1e9;
    fechas.forEach((f, k) => {
      const lim = Math.min(fechas[k + 1]?.y ?? 1e9, f.y + 18) - 3;
      const fila = its.filter(i => i !== f && i.y > f.y - 3 && i.y < lim).sort((a, b) => a.y - b.y);
      if (f.y < yTabla) {
        const d = { fecha: mdy(f.s), pesos: num(fila.find(i => i.x > 60 && i.x < 175)?.s ?? ''), uvr: num(fila.find(i => i.x > 176 && i.x < 260)?.s ?? '') };
        if (d.pesos) e.desembolsos.push(d); return;
      }
      const r = { fecha: dmy(f.s) };
      for (const [n, a, b] of col) {
        const t = fila.filter(i => i.x >= a && i.x <= b).map(i => i.s).join(''); // une cifras partidas en dos renglones
        r[n] = n === 'medio' ? t : num(t) ?? 0;
      }
      if (r.valor) e.pagos.push(r);
    });
  }
  e.ok = !!(e.fecha && e.saldoUVR && e.ea && e.pagos.length &&
    e.pagos.every(r => { // al recibir un anticipo el FNA suma aparte un pequeño abono a capital
      const sobra = r.capital + r.opcion + r.interes + r.mora + r.anticipado + r.otros + r.seguros - r.valor;
      return sobra > -1 && sobra < r.capital + 1;
    }));
  return e;
}
