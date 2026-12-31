import * as M from './motor.js';
import * as D from './datos.js';
import * as A from './almacen.js';
import * as N from './nube.js';
import { GRUPOS } from './diccionario.js';
import * as F from './inflacion.js';
import { PAGINA, REPO_DATOS, VERSION } from './config.js';

const PC = window.equipo || null; // puente de Windows
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nf = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const pesos = n => (n < 0 ? '-$' : '$') + nf.format(Math.abs(Math.round(n || 0)));
const corto = n => Math.abs(n) >= 1e6 ? `$${(n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: n >= 1e8 ? 0 : 1 })} M` : pesos(n);
const dec = (n, d = 2) => Number(n || 0).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d });
const hoy = () => { const d = new Date(); return M.iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
const fecha = f => { const [y, m, d] = f.split('-'); return `${+d} ${M.MESES[m - 1].slice(0, 3)} ${y}`; };
const cap = s => s[0].toUpperCase() + s.slice(1);
const aNum = s => { const t = String(s).replace(/[^\d,.-]/g, ''); return Number(/,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/[.,](?=\d{3}(\D|$))/g, '')) || 0; };
const duracion = n => { const a = Math.floor(n / 12), m = n % 12; return [a && `${a} año${a > 1 ? 's' : ''}`, m && `${m} mes${m > 1 ? 'es' : ''}`].filter(Boolean).join(' y ') || '0 meses'; };
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

let S = D.vacio(), local = { tema: 'oscuro', neon: 'suave', carpeta: null, inicio: false, avisos: true }, nube = null, sucio = false, vista = 'inicio';
const ui = { plan: 'antes', plazo: null, infl: 'esperada', mes: null, pagos: 'tabla', extra: null, buscar: '' };

// ---------- guardado ----------
const persistir = () => A.poner('datos', S);
const guardarLocal = () => A.poner('local', local);
function cambio() { sucio = true; persistir().catch(() => avisar('No se pudo guardar en este equipo. Revisa el espacio libre.')); marcar(); pintar(); }
function marcar(t) {
  $('#estado').textContent = t || (sucio ? 'Cambios sin guardar' : local.guardado ? `Guardado ${new Date(local.guardado).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : S.credito.saldoUVR ? 'Aún sin guardar' : 'Sin datos todavía');
}
let relojAviso;
function avisar(t) { const a = $('#aviso'); a.textContent = t; a.classList.add('ver'); clearTimeout(relojAviso); relojAviso = setTimeout(() => a.classList.remove('ver'), 4200); }

async function copiaEnCarpeta() {
  if (!PC || !local.carpeta) return;
  for (const f of D.vivos(S.facturas)) {
    if (await PC.existe(N.rutaFactura(f))) continue;
    let b = await A.leerArchivo(f.id);
    if (!b && nube) try { b = await N.bajarFactura(nube, f); await A.ponerArchivo(f.id, b); } catch { continue; }
    if (b) await PC.guardar(N.rutaFactura(f), b);
  }
  await PC.guardar('datos.json', new TextEncoder().encode(JSON.stringify(S, null, 1)).buffer);
  await PC.guardar('pagos.csv', new TextEncoder().encode(csv()).buffer);
}
async function subirPendientes() {
  let faltan = 0; const subidas = new Set((await A.leer('subidas')) || []);
  for (const f of D.vivos(S.facturas)) {
    if (subidas.has(f.id)) continue;
    const b = await A.leerArchivo(f.id); if (!b) continue;
    try { await N.subirFactura(nube, f, b); subidas.add(f.id); await A.poner('subidas', [...subidas]); } catch (e) { if (e.codigo === 401 || e.codigo === 0) throw e; faltan++; }
  }
  return faltan;
}
async function ocupado(b, f) {
  if (b.disabled) return; b.disabled = true; b.classList.add('girando');
  try { await f(); } catch (e) { console.error(e); marcar(); avisar(e.message || 'Algo falló. Intenta de nuevo.'); } finally { b.disabled = false; b.classList.remove('girando'); }
}
async function guardar() {
  await pedirCarpeta(); await persistir(); let nota = nube ? 'Guardado en tus dos equipos' : 'Guardado en este equipo';
  if (nube) {
    marcar('Guardando…'); const antes = S, r = await N.sincronizar(nube, S);
    S = S === antes ? r : D.unir(r, S); await persistir();
    const faltan = await subirPendientes(); if (faltan) nota = `Datos guardados, pero ${faltan} factura(s) no subieron. Pulsa Guardar otra vez.`;
  }
  await copiaEnCarpeta(); sucio = false; local.guardado = Date.now(); await guardarLocal(); marcar(); pintar(); avisar(nota);
}
async function actualizar() {
  marcar('Actualizando…'); let u = false, err;
  try { u = await traerUVR(); } catch { /* sin internet se usa el último valor */ }
  if (nube) try { S = await N.traer(nube, S); } catch (e) { err = e; }
  await persistir(); if (!err) await copiaEnCarpeta(); buscarParche().catch(() => {}); navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {});
  marcar(); pintar(); if (err) throw err;
  avisar(u ? 'Todo al día' : 'Actualizado. No se pudo consultar la UVR; se usa el último valor.');
}
async function traerUVR() {
  const r = await fetch((PC ? PAGINA : './') + 'uvr.json?' + Date.now(), { cache: 'no-store' }); if (!r.ok) return false;
  const j = await r.json(), ok = Object.entries(j.anclas || {}).filter(([k, v]) => /^\d{4}-\d\d-15$/.test(k) && v > 100 && v < 5000);
  if (!ok.length) return false; S.uvr = { ...S.uvr, ...Object.fromEntries(ok) }; return true;
}
async function pedirCarpeta(cambiar) {
  if (!PC || (local.carpeta && !cambiar)) return true;
  const c = await PC.elegirCarpeta(); if (!c) { if (!local.carpeta) avisar('Sin carpeta: las facturas quedan solo dentro de la app.'); return false; }
  local.carpeta = c; await guardarLocal(); return true;
}

// ---------- parches de Windows ----------
let parche = null;
async function buscarParche(avisa) {
  if (!PC?.buscarParche) return; const r = await PC.buscarParche(); parche = r.estado === 'aldia' ? null : r;
  $('#parche').innerHTML = !parche ? '' : parche.estado === 'lista' ? `<span>Nueva versión ${esc(parche.version)} lista.</span><button class="btn primario" id="ap">Aplicar ahora</button>` : `<span>La versión ${esc(parche.version)} cambia el programa y necesita un instalador nuevo.</span>`;
  $('#parche').hidden = !parche; if ($('#ap')) $('#ap').onclick = async () => { await persistir(); await PC.aplicarParche(); };
  if (avisa) avisar(parche ? 'Hay una versión nueva' : 'Ya tienes la última versión');
}

// ---------- versión nueva en el iPhone ----------
let hayNueva = false, revisado = 0, tocado = false;
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { tocado = true; }, { capture: true });
async function recargar() { await persistir(); location.reload(); }
async function vigilarVersion() {
  if (PC || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker, yaTenia = !!sw.controller, reg = await sw.register('sw.js', { updateViaCache: 'none' });
  sw.addEventListener('controllerchange', () => {
    if (!yaTenia) return; hayNueva = true; if (!tocado) return recargar(); // recién abierta: pasa sola a la versión nueva
    const p = $('#parche'); p.innerHTML = '<span>Hay una versión nueva lista.</span><button class="btn primario" id="ap">Aplicar ahora</button>'; p.hidden = false; $('#ap').onclick = recargar;
  });
  sw.ready.then(r => r.active?.postMessage('completar')); reg.update().catch(() => {});
  // El iPhone deja la app abierta en segundo plano: se revisa cada vez que vuelve a la pantalla.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return; if (hayNueva && !$('#hoja').open) return recargar();
    if (Date.now() - revisado > 6e4) { revisado = Date.now(); reg.update().catch(() => {}); }
  });
}

// ---------- hoja modal ----------
function hoja(html, alListo) {
  const d = $('#hoja'); d.innerHTML = html; if (!d.open) d.showModal(); d.scrollTop = 0;
  $$('[data-cerrar]', d).forEach(b => b.onclick = () => d.close()); $$('input[data-pesos]', d).forEach(formatoPesos); alListo?.(d); return d;
}
const cerrar = () => $('#hoja').close();
const formatoPesos = i => i.addEventListener('input', () => { const n = i.value.replace(/\D/g, ''); i.value = n ? nf.format(+n) : ''; });
const campo = (id, t, v = '', extra = '') => `<label class="campo"><span>${t}</span><input id="${id}" value="${esc(v)}" ${extra}></label>`;
const campoPesos = (id, t, v, ej = '') => campo(id, t, v ? nf.format(Math.round(v)) : '', `data-pesos inputmode="numeric" placeholder="${ej}"`);
const pie = (si, extra = '') => `<div class="pie"><button class="btn" data-cerrar>Cerrar</button><button class="btn primario" id="si" ${extra}>${si}</button></div>`;

// ---------- cuotas ----------
function mesPorDefecto() {
  const p = hoy().slice(0, 7), actual = hoy().slice(8) <= '15' ? p : M.sumarMes(p, 1);
  const atrasada = D.vivos(S.cuotas).filter(c => !c.pagada && c.id < actual).map(c => c.id).sort()[0];
  return atrasada || actual;
}
function cuota(p) {
  const r = S.cuotas[p] && !S.cuotas[p].borrado ? S.cuotas[p] : {}, base = { vence: p + '-15', ...r, periodo: p };
  if (r.subtotal != null) return base;
  const v = D.vigente(S, hoy()); if (!v) return base;
  const f = M.simular({ ...v, modo: 'plazo' }).filas?.find(x => x.periodo === p); if (!f) return base;
  const primero = M.sumarMes(S.credito.periodo, 1) === p, anticipos = primero ? S.credito.aFavor || 0 : 0, sub = f.cuota + f.seguros;
  return { ...base, estimada: true, cuota: f.cuota, capital: f.capital, interes: f.interes, seguros: f.seguros, subtotal: sub, anticipos, total: Math.max(0, sub - anticipos) };
}
function hojaPagar(p) {
  const c = cuota(p);
  hoja(`<h2>Marcar ${D.mesLargo(p)} como cancelado</h2>${campo('f', 'Fecha en que pagaste', hoy(), `type="date" max="${hoy()}"`)}${campoPesos('v', 'Valor que pagaste', c.total ?? c.subtotal, '0')}
  <label class="campo"><span>Factura o comprobante (opcional)</span><input id="a" type="file" accept="application/pdf,image/*"></label>${pie('Marcar cancelado')}`, d => {
    $('#si', d).onclick = async () => {
      const f = $('#f', d).value || hoy(), v = aNum($('#v', d).value), a = $('#a', d).files[0], t = Date.now(), id = uid();
      if (v) S.pagos[id] = { t, manual: true, fecha: f, medio: 'cuota', valor: v, periodo: p };
      S.cuotas[p] = { ...S.cuotas[p], t, vence: c.vence, pagada: true, cubierta: false, fechaPago: f, valorPagado: v, pagoId: v ? id : null };
      cerrar(); cambio(); if (a) await adjuntar(a, p, 'comprobante'); avisar('Cuota marcada como cancelada');
    };
  });
}
function hojaDesmarcar(p) {
  hoja(`<h2>¿Volver a "No cancelado"?</h2><p>La cuota de ${D.mesLargo(p)} quedará pendiente${S.cuotas[p]?.pagoId ? ' y se quitará el pago que anotaste con ella' : ''}. Las facturas se conservan.</p>${pie('Dejar pendiente')}`, d => {
    $('#si', d).onclick = () => { const t = Date.now(), c = S.cuotas[p]; if (c.pagoId && S.pagos[c.pagoId]) S.pagos[c.pagoId] = { ...S.pagos[c.pagoId], borrado: true, t };
      S.cuotas[p] = { ...c, t, pagada: false, cubierta: false, fechaPago: null, pagoId: null }; cerrar(); cambio(); };
  });
}

// ---------- facturas ----------
async function adjuntar(file, periodo, tipo) {
  if (file.size > 25e6) return avisar('El archivo pesa más de 25 MB. Usa uno más liviano.');
  const buf = await file.arrayBuffer(), id = uid(); await A.ponerArchivo(id, buf);
  S.facturas[id] = { t: Date.now(), nombre: file.name || 'factura', periodo, tipo, mime: file.type || 'application/pdf', tam: file.size, fecha: hoy() }; cambio();
}
let pdfjs;
async function leerDocumento(file) {
  if (!/pdf$/i.test(file.type || file.name)) return { tipo: 'otro' };
  if (!pdfjs) { pdfjs = await import('../vendor/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href; }
  const { leerPDF } = await import('./lector.js'); return leerPDF(await file.arrayBuffer(), pdfjs);
}
async function cargarFacturas(files) {
  await pedirCarpeta();
  for (const f of files) {
    let r = { tipo: 'otro' }; try { avisar('Leyendo el documento…'); r = await leerDocumento(f); } catch (e) { console.error(e); }
    await new Promise(fin => {
      const ok = r.ok, esE = r.tipo === 'extracto', p = ok ? r.vence.slice(0, 7) : ui.mes || mesPorDefecto();
      const filas = ok ? (esE ? [['Cuota de', cap(D.mesLargo(p))], ['Total a pagar', pesos(r.total)], ['Cuota más seguros', pesos(r.subtotal)], ['Saldo de capital', pesos(r.saldoPesos)], ['Fecha de corte', fecha(r.fechaCorte)]]
        : [['Fecha del reporte', fecha(r.fecha)], ['Movimientos', r.pagos.length], ['Saldo de capital', pesos(r.saldoPesos)], ['Anticipos a favor', pesos(r.anticipoPesos)]]) : [];
      const d = hoja(`<h2>${ok ? (esE ? 'Extracto del FNA' : 'Estado de cuenta del FNA') : 'Guardar factura'}</h2><p class="nota">${esc(f.name)}</p>
        ${ok ? `<ul class="lista">${filas.map(([a, b]) => `<li><div>${a}</div><b class="num">${b}</b></li>`).join('')}</ul><p class="nota">Revisa que coincida con tu documento antes de registrarlo.</p>`
        : `<div class="alerta">No pude leer valores en este archivo. Lo guardo como soporte del mes que elijas.</div>${campo('per', 'Mes de la cuota', p, 'type="month"')}`}${pie(ok ? 'Registrar' : 'Guardar factura')}`);
      const salir = () => { d.removeEventListener('close', salir); fin(); }; d.addEventListener('close', salir);
      $('#si', d).onclick = async () => {
        const per = ok ? p : $('#per', d).value || p;
        if (ok) { esE ? D.aplicarExtracto(S, r) : D.aplicarEstado(S, r); if (!S.config.precio && r.prestamo) S.config.precio = 0; ui.mes = null; ui.extra = null; }
        const carp = ok && !esE ? r.fecha.slice(0, 7) : per; await adjuntar(f, carp, ok ? r.tipo : 'comprobante'); d.close(); avisar('Listo. Pulsa Guardar para conservarlo en todos tus equipos.');
      };
    });
  }
}
async function abrirFactura(id) {
  const f = { id, ...S.facturas[id] }; let b = await A.leerArchivo(id);
  if (!b) { if (!nube) return avisar('Este archivo está en el otro equipo. Activa la conexión para verlo.'); avisar('Descargando…'); b = await N.bajarFactura(nube, f); await A.ponerArchivo(id, b); }
  const mime = /^(application\/pdf|image\/(png|jpe?g|webp|gif|heic|heif))$/.test(f.mime) ? f.mime : 'application/octet-stream', blob = new Blob([b], { type: mime }), url = URL.createObjectURL(blob);
  const d = hoja(`<h2>${esc(f.nombre)}</h2>${/^image/.test(mime) ? `<img class="visor" src="${url}" alt="Factura">` : PC && mime.endsWith('pdf') ? `<iframe class="visor" src="${url}" title="Factura"></iframe>` : '<p>Ábrela o guárdala en Archivos con el botón de abajo.</p>'}
    <div class="pie"><button class="btn" id="borrar">Quitar</button><button class="btn primario" id="comp">${PC ? 'Abrir carpeta' : 'Abrir o compartir'}</button></div><button class="btn ancho" data-cerrar style="margin-top:10px">Cerrar</button>`);
  d.addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
  $('#comp', d).onclick = () => PC ? PC.abrirCarpeta(`facturas/${D.carpetaDe(f.periodo)}`) : entregar(new File([b], f.nombre, { type: mime }));
  $('#borrar', d).onclick = function () { if (!this.dataset.seguro) { this.dataset.seguro = 1; this.textContent = '¿Seguro? Quitar'; return; } S.facturas[id] = { ...S.facturas[id], borrado: true, t: Date.now() }; cerrar(); cambio(); };
}
async function entregar(file) {
  if (!PC && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') avisar('No se pudo compartir.'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3e4);
}
function csv() {
  const c = s => /[;"\n]/.test(s) || /^[=+@]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : s, n = x => x == null ? '' : dec(x).replace(/\./g, '');
  return '\ufeff' + [['Fecha', 'Concepto', 'Dinero que pusiste', 'Capital', 'Intereses', 'Mora', 'Seguros', 'Anticipado', 'Saldo UVR'],
    ...D.vivos(S.pagos).sort((a, b) => a.fecha < b.fecha ? -1 : 1).map(p => [p.fecha, D.nombreMedio(p.medio), D.esEntrada(p) ? n(p.valor) : '', n(p.capital), n(p.interes), n(p.mora), n(p.seguros), n(p.anticipado), n(p.saldoUVR)])].map(r => r.map(c).join(';')).join('\r\n');
}

// ---------- gráficas ----------
function dona(partes, centro, sub, id) {
  const tot = partes.reduce((a, p) => a + p.v, 0) || 1, R = 62, C = 2 * Math.PI * R; let o = 0;
  const arcos = partes.filter(p => p.v > 0).map(p => { const L = p.v / tot * C, g = L > 6 ? 2 : 0, s = `<circle cx="80" cy="80" r="${R}" stroke="var(--${p.c})" stroke-width="19" stroke-dasharray="${Math.max(L - g, 1.2)} ${C}" stroke-dashoffset="${-o}" transform="rotate(-90 80 80)"><title>${p.n}: ${pesos(p.v)}</title></circle>`; o += L; return s; }).join('');
  return `<div class="dona"><svg viewBox="0 0 160 160" role="img" aria-label="${id}: ${partes.map(p => `${p.n} ${dec(p.v / tot * 100, 1)} %`).join(', ')}">${arcos}<text class="cen" x="80" y="82">${centro}</text><text class="sub" x="80" y="97">${sub}</text></svg>
  <ul class="ley">${partes.map(p => `<li><i style="background:var(--${p.c})"></i><span>${p.n}</span><b class="num">${pesos(p.v)}<small>${dec(p.v / tot * 100, 1)} %</small></b></li>`).join('')}</ul></div>`;
}
function lineas(el, series, etiqueta = 'Deuda en pesos de hoy según cada opción') {
  const W = Math.max(320, Math.min(900, el.clientWidth || 700)), H = 250, L = 52, R = 12, T = 10, B = 28, n = Math.max(...series.map(s => s.d.length)) - 1, max = Math.max(...series.flatMap(s => s.d)) * 1.04;
  const x = i => L + i / n * (W - L - R), y = v => T + (1 - v / max) * (H - T - B), paso = [2e5, 5e5, 1e6, 2e6, 5e6, 1e7, 2e7, 5e7, 1e8].find(p => max / p <= 6) || 2e8; let g = '';
  for (let v = 0; v <= max; v += paso) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--borde)" stroke-width="1"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${(v / 1e6).toLocaleString('es-CO')} M</text>`;
  for (let a = 0; a * 12 <= n; a += n <= 72 ? 1 : n <= 144 ? 2 : 5) g += `<text x="${x(a * 12)}" y="${H - 8}" text-anchor="${a ? 'middle' : 'start'}">${a ? `${a} año${a > 1 ? 's' : ''}` : 'Hoy'}</text>`;
  el.innerHTML = `<div class="ll">${series.map(s => `<span><i style="background:var(--${s.c})"></i>${s.n}</span>`).join('')}</div><div style="position:relative"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${etiqueta}">${g}${series.map(s => `<path d="M${s.d.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('L')}" stroke="var(--${s.c})" stroke-width="2"/>`).join('')}<line id="cruz" y1="${T}" y2="${H - B}" stroke="var(--txt2)" stroke-width="1" hidden/></svg><div class="tip" hidden></div></div>`;
  const svg = $('svg', el), tip = $('.tip', el), cruz = $('#cruz', el);
  const mover = e => { const b = svg.getBoundingClientRect(), i = Math.max(0, Math.min(n, Math.round(((e.clientX - b.left) / b.width * W - L) / (W - L - R) * n)));
    cruz.removeAttribute('hidden'); cruz.setAttribute('x1', x(i)); cruz.setAttribute('x2', x(i)); tip.hidden = false;
    tip.innerHTML = `<b>${i ? 'En ' + duracion(i) : 'Hoy'}</b>${series.map(s => `<div><i style="background:var(--${s.c})"></i>${pesos(s.d[i] || 0)}</div>`).join('')}`;
    const px = x(i) / W * b.width; tip.style.left = (px > b.width / 2 ? px - tip.offsetWidth - 10 : px + 10) + 'px'; };
  const fuera = () => { tip.hidden = true; cruz.setAttribute('hidden', ''); };
  svg.onpointermove = svg.onpointerdown = mover; svg.onpointerleave = fuera;
}

// ---------- pantallas ----------
const I = { si: '<svg viewBox="0 0 24 24"><path d="M4 13l5 5L20 6"/></svg>', no: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>', izq: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>', der: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>' };
const VISTAS = {
  inicio: ['Inicio', '<path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/>'], pagos: ['Pagos', '<path d="M3 5h18v14H3zM3 10h18M9 10v9M15 10v9"/>'], plan: ['Plan', '<path d="M3 20h18M4 5l6 6 4-3 6 8"/>'],
  diccionario: ['Diccionario', '<path d="M5 3h14v18H7a2 2 0 0 1-2-2zM5 18h14M9 7h6"/>'], opciones: ['Opciones', '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'] };
const botonCargar = t => `<label class="btn primario">${t}<input type="file" class="cargar" accept="application/pdf,image/*" multiple hidden></label>`;
const enSafari = !PC && navigator.standalone === false; // solo iOS define este valor
const sinDatos = () => `<div class="carta vacio"><h2>Este ${PC ? 'equipo' : 'iPhone'} todavía no tiene tus datos</h2><p>Con ellos aparecen los pagos, el plan y la comparación entre UVR y pesos. Elige una forma de traerlos:</p>
  <div class="fila" style="justify-content:center;margin-top:16px">${nube ? '<button class="btn primario" data-traer>Traer mis datos</button>' : '<button class="btn primario" data-conectar>Ya la uso en otro equipo</button>'}<label class="btn">Cargar copia<input type="file" class="copia" accept="application/json,.json" hidden></label>${botonCargar('Elegir PDF del FNA').replace(' primario', '')}</div>
  ${enSafari ? '<p class="nota" style="margin-top:16px">Estás en Safari. La app que abres desde el ícono guarda sus datos aparte: si ya los cargaste allá, ábrela desde el ícono. Si no tienes el ícono, toca Compartir → Agregar a inicio y carga los datos allá.</p>' : ''}</div>`;

function tarjetaTasa(v) {
  const h = hoy(), f = `${+h.slice(0, 4) + 1}${h.slice(4) === '-02-29' ? '-02-28' : h.slice(4)}`, inf = M.uvr(f, S.uvr, S.config.inf).valor / v.uvrHoy - 1, mes = M.tasaMensual(v.ea), d = (t, x) => `<div class="dato"><small>${t}</small><b class="num">${x}</b></div>`;
  return `<section class="carta"><h2>Tu tasa de interés</h2><div class="datos">${d('Tasa anual, además de la UVR', `${dec(v.ea)} % E.A.`)}${d('Equivale cada mes a', `${dec(mes * 100, 3)} %`)}${d('Costo anual en pesos, estimado', `${dec(((1 + v.ea / 100) * (1 + inf) - 1) * 100)} %`)}${d('Tasa si pagas tarde (mora)', `${dec(S.credito.eaMora)} % E.A.`)}</div>
    <p class="nota">E.A. significa efectivo anual. La tasa se cobra sobre lo que debes en UVR, y la UVR sube con la inflación. El costo en pesos suma las dos cosas, con una inflación esperada de ${dec(inf * 100)} % para los próximos 12 meses.</p></section>`;
}
// Explica, con los datos del usuario, por qué al comienzo se paga más interés que capital.
function explicacion(v, r) {
  const f = D.vivos(S.pagos).filter(p => p.interes > 0).sort((a, b) => a.fecha < b.fecha ? -1 : 1); if (!f.length || !r.capital) return '';
  const s0 = M.simular({ ...v, modo: 'plazo' }), q = s0.filas[0], cruce = s0.filas.find(x => x.capital > x.interes), veces = r.interes / r.capital;
  const suma = k => f.reduce((a, p) => a + (p[k] || 0), 0), otros = r.capital - suma('capital'), ant = r.anticipos;
  const con = ant > 0 && ant / v.uvrHoy < v.saldo ? M.simular({ ...v, saldo: v.saldo - ant / v.uvrHoy, modo: 'plazo' }) : null;
  const c = S.config, anual = c.usaCesantias ? c.cesantias || c.ingresos : 0, extra = Math.ceil(M.extraParaPlazo({ ...v, anual, mesAnual: c.mesAnual }, c.metaAnios * 12) / 1000) * 1000;
  const anio = (x, k) => x.filas.slice(0, 12).reduce((a, y) => a + k(y), 0), sp = M.simular({ ...v, extra, anual, mesAnual: c.mesAnual, modo: 'plazo' });
  const fila = (t, i, k) => `<tr><td>${t}</td><td>${i ? pesos(i) : '–'}</td><td>${k ? pesos(k) : '–'}</td></tr>`;
  return `<section class="carta"><h2>¿Pago más intereses que capital?</h2>
    <p>${veces > 1 ? `Sí. Por cada $1 que ha bajado tu deuda, <b>has pagado $${dec(veces, 1)} en intereses</b>` : 'No. Hasta hoy has pagado <b>más capital que intereses</b>'}: ${pesos(r.interes)} en intereses y ${pesos(r.capital)} en capital.</p>
    <details><summary><span>De dónde salen estos valores</span></summary><p>De las columnas CAPITAL, INT. CORRIENTE e INT. MORA de la tabla de pagos en tu estado de cuenta del FNA.</p>
      <div class="tabla compacta" style="margin-bottom:12px"><table><thead><tr><th>Cuota aplicada</th><th>Intereses</th><th>Capital</th></tr></thead><tbody>${f.map(p => fila(fecha(p.fecha), p.interes, p.capital)).join('')}${r.mora ? fila('Mora', r.mora, 0) : ''}${otros > 1 ? fila('Otros abonos', 0, otros) : ''}</tbody><tfoot><tr><td>Total</td><td>${pesos(r.interes)}</td><td>${pesos(r.capital)}</td></tr></tfoot></table></div>
      <p>Los intereses de un mes suben si el FNA hace otro desembolso, porque la deuda crece.</p></details>
    <details><summary><span>Por qué pasa</span></summary><p>Así funciona la cuota fija al comienzo: el interés se cobra sobre toda la deuda. En la cuota de ${D.mesLargo(q.periodo)}, ${pesos(q.interes)} son intereses y ${pesos(q.capital)} son capital.${q.capital < q.interes && cruce ? ` Si solo pagas la cuota normal, el capital superará a los intereses en ${D.mesLargo(cruce.periodo)}.` : ''}</p></details>
    <details><summary><span>Qué puedes hacer</span></summary>${extra + anual > 0 ? `<p>Con tu plan de ${c.metaAnios} años (${pesos(extra)} extra al mes${anual ? ` y ${pesos(anual)} al año` : ''}), en las próximas 12 cuotas irían ${pesos(anio(sp, x => x.capital + x.extra))} a capital y ${pesos(anio(sp, x => x.interes))} a intereses. Sin abonos serían ${pesos(anio(s0, x => x.capital))} a capital y ${pesos(anio(s0, x => x.interes))} a intereses.</p>` : ''}
      ${con ? `<p>Tienes ${pesos(ant)} guardados como cuotas anticipadas. Como abono para reducir plazo ahorrarían unos ${pesos(s0.interesesHoy - con.interesesHoy)} en intereses, en pesos de hoy, y ${duracion(s0.meses - con.meses)}. Pregúntale al FNA si puede cambiar esa aplicación. Si lo cambia, ese dinero deja de cubrir tus próximas cuotas y tendrías que pagarlas.</p>` : ''}
      <p>Paga antes del vencimiento para no sumar mora y usa el código "Abono Extra Para Reducir Plazo" para el dinero extra.</p></details></section>`;
}

// Qué conviene: compara las cuatro proyecciones y decide con la de los analistas.
function veredicto(v, b, n, esc, px, seg) {
  const R = esc.map(x => ({ ...x, r: M.compararPesos({ ...b, inf: x.inf, n }) })), base = R.find(x => x.id === 'esperada').r, rel = base.ahorroHoy / base.pesos.hoy, igual = Math.abs(rel) < .02;
  const pct = x => S.config.ingresos ? (x + seg) / S.config.ingresos * 100 : 0, pp = pct(base.cuotaPesos), uvrGana = igual || rel > 0;
  const abonando = !uvrGana && base.antes > 0, titulo = abonando ? 'Te conviene más la UVR, si abonas a capital' : uvrGana ? 'Te conviene más quedarte en UVR' : pp > 40 ? 'Pesos sale más barato, pero la cuota sería muy alta' : 'Te conviene más pasar a pesos';
  const texto = abonando ? `Con la cuota normal, pesos te ahorraría ${pesos(-base.ahorroHoy)} en ${duracion(n)}, porque te obliga a pagar ${pesos(base.cuotaPesos - base.cuotaUvr)} más al mes desde el comienzo. Si pagas esa misma cuota en UVR, terminas ${duracion(base.antes)} antes. Si no vas a hacer abonos, pesos cuesta menos en total.`
    : igual ? `Con la inflación que esperan los analistas, las dos opciones cuestan casi lo mismo en ${duracion(n)}. Lo que inclina la balanza es la cuota: en UVR empiezas pagando ${pesos(base.cuotaPesos - base.cuotaUvr)} menos al mes y no necesitas hacer el trámite.`
    : rel > 0 ? `Con la inflación que esperan los analistas ahorrarías ${pesos(base.ahorroHoy)} en ${duracion(n)}, y la cuota empieza ${pesos(base.cuotaPesos - base.cuotaUvr)} más baja.`
    : `Con la inflación que esperan los analistas ahorrarías ${pesos(-base.ahorroHoy)} en ${duracion(n)}, pero la cuota empieza ${pesos(base.cuotaPesos - base.cuotaUvr)} más alta${pp ? ` y sería el ${dec(pp, 0)} % de tu salario con seguros` : ''}.`;
  return `<section class="carta heroe"><h2>${titulo}</h2><p>${texto}</p><div class="tabla compacta" style="margin:12px 0"><table><thead><tr><th>Si la inflación es</th><th>Conviene</th><th>Ahorras*</th></tr></thead><tbody>${R.map(x => `<tr><td><b>${x.n}</b><br><small>${x.d}</small></td><td>${Math.abs(x.r.ahorroHoy) < x.r.pesos.hoy * .02 ? 'Casi igual' : x.r.ahorroHoy > 0 ? 'UVR' : 'Pesos'}</td><td>${pesos(Math.abs(x.r.ahorroHoy))}</td></tr>`).join('')}</tbody></table></div>
    <p class="nota">*En pesos de hoy, pagando la cuota de cada opción durante ${duracion(n)}.</p><p>Revisa la decisión cada año. Cambia a pesos si el FNA te ofrece una tasa menor que la indicada arriba, o si la inflación deja de bajar.</p></section>`;
}
function proyeccion(v, esc, eq) {
  const a0 = +hoy().slice(0, 4), an = esc[1].inf, br = esc[0].inf, val = (x, a) => x.anios[a] ?? x.largoPlazo, fin = a => M.uvr(`${a}-12-15`, v.anclas, an).valor, anios = Array.from({ length: 11 }, (_, k) => a0 + k);
  const hist = Object.entries(F.HISTORIA).map(([a, x]) => [+a, x]), ult = hist.at(-1), futuro = x => [ult, ...anios.filter(a => a > ult[0]).map(a => [a, val(x, a)])];
  ui.inflacion = { eq, series: [{ n: 'Inflación real', c: 's1', d: hist }, { n: 'Analistas', c: 's2', d: futuro(an), p: 1 }, { n: 'Banco de la República', c: 's3', d: futuro(br), p: 1 }] };
  return `<section class="carta"><h2>Proyección de la inflación en Colombia</h2><p>La inflación anual iba en <b>${dec(F.ULTIMA.valor)} %</b> en ${F.ULTIMA.mes}. Los analistas y el Banco de la República esperan que baje.</p><div class="linea" id="ginf"></div>
    <p>La línea punteada es tu punto de equilibrio, <b>${dec(eq)} %</b>. Si pagas lo mismo cada mes en las dos opciones, gana la UVR cuando la inflación promedio queda por debajo, y pesos cuando queda por encima. De 2010 a 2025 el promedio fue ${dec(F.promedio(2010, 2025))} %, y en la última década, ${dec(F.DECADA)} %.</p>
    <div class="tabla compacta"><table><thead><tr><th>Año</th><th>Analistas</th><th>BanRep</th><th>UVR en diciembre</th><th>Tu cuota normal</th></tr></thead><tbody>${anios.map(a => `<tr><td>${a}</td><td>${dec(val(an, a))} %</td><td>${dec(val(br, a))} %</td><td>$${dec(fin(a))}</td><td>${pesos(v.cuota * fin(a))}</td></tr>`).join('')}</tbody></table></div>
    <p class="nota">La UVR y la cuota usan la proyección de los analistas; la cuota va sin seguros. Fuentes: DANE, encuesta de expectativas del Banco de la República de diciembre de 2026 e Informe de Política Monetaria de octubre de 2026. Los analistas llegan hasta 2028: después uso ${dec(an.largoPlazo)} % como supuesto. Para el Banco de la República uso su meta de 3 % desde 2028. Nadie puede asegurar la inflación a 10 años.</p></section>`;
}
function grafInflacion(el, { series, eq }) {
  const W = Math.max(320, Math.min(900, el.clientWidth || 700)), H = 260, L = 42, R = 12, T = 12, B = 28, a0 = series[0].d[0][0], a1 = Math.max(...series.map(s => s.d.at(-1)[0])), max = Math.ceil(Math.max(eq, ...series.flatMap(s => s.d.map(p => p[1]))) / 2) * 2;
  const x = a => L + (a - a0) / (a1 - a0) * (W - L - R), y = z => T + (1 - z / max) * (H - T - B); let g = '';
  for (let z = 0; z <= max; z += max > 8 ? 4 : 2) g += `<line x1="${L}" x2="${W - R}" y1="${y(z)}" y2="${y(z)}" stroke="var(--borde)" stroke-width="1"/><text x="${L - 7}" y="${y(z) + 4}" text-anchor="end">${z} %</text>`;
  for (let a = Math.ceil(a0 / 5) * 5; a <= a1; a += 5) g += `<text x="${x(a)}" y="${H - 8}" text-anchor="${a === a0 ? 'start' : 'middle'}">${a}</text>`;
  g += `<line x1="${L}" x2="${W - R}" y1="${y(eq)}" y2="${y(eq)}" stroke="var(--txt2)" stroke-width="1.5" stroke-dasharray="2 5"/><text x="${W - R}" y="${y(eq) - 6}" text-anchor="end">Equilibrio ${dec(eq)} %</text>`;
  el.innerHTML = `<div class="ll">${series.map(s => `<span><i style="background:var(--${s.c})"></i>${s.n}</span>`).join('')}</div><div style="position:relative"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Inflación anual de Colombia y proyecciones">${g}${series.map(s => `<path d="M${s.d.map(p => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('L')}" stroke="var(--${s.c})" stroke-width="2"/>`).join('')}<line class="cz" y1="${T}" y2="${H - B}" stroke="var(--txt2)" stroke-width="1" hidden/></svg><div class="tip" hidden></div></div>`;
  const svg = $('svg', el), tip = $('.tip', el), cz = $('.cz', el);
  svg.onpointermove = svg.onpointerdown = e => { const b = svg.getBoundingClientRect(), a = Math.max(a0, Math.min(a1, Math.round(a0 + ((e.clientX - b.left) / b.width * W - L) / (W - L - R) * (a1 - a0))));
    cz.removeAttribute('hidden'); cz.setAttribute('x1', x(a)); cz.setAttribute('x2', x(a)); tip.hidden = false;
    tip.innerHTML = `<b>${a}</b>${series.map(s => { const p = s.d.find(q => q[0] === a); return !p || (s.p && a === s.d[0][0]) ? '' : `<div><i style="background:var(--${s.c})"></i>${dec(p[1])} %</div>`; }).join('')}`;
    const px = x(a) / W * b.width; tip.style.left = (px > b.width / 2 ? px - tip.offsetWidth - 10 : px + 10) + 'px'; };
  svg.onpointerleave = () => { tip.hidden = true; cz.setAttribute('hidden', ''); };
}

// Compara seguir en UVR con pasar a pesos por el mismo saldo y el mismo plazo.
function uvrOPesos(v) {
  const c = S.config, px = c.pesos || { ea: 12.1, costo: 0 }, esc = F.escenarios(c.inf), e0 = esc.find(x => x.id === ui.infl) || esc[1], inf = e0.inf;
  const b = { ...v, inf, eaPesos: px.ea, costo: px.costo }, n = Math.min(v.n, ui.plazo || c.metaAnios * 12), r = M.compararPesos({ ...b, n }), eq = M.inflacionEquilibrio(v.ea, px.ea);
  let hasta = 0; for (let k = 60; k <= v.n; k++) if (M.compararPesos({ ...b, n: k }).ahorroHoy > 0) hasta = k;
  // tasa en pesos con la que ambas opciones cuestan lo mismo en este plazo
  let lo = v.ea, hi = 40; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (M.compararPesos({ ...b, n, eaPesos: m }).ahorroHoy > 0) hi = m; else lo = m; }
  const gana = x => Math.abs(x.ahorroHoy) < x.pesos.hoy * .02 ? 'Casi igual' : x.ahorroHoy > 0 ? 'UVR' : 'Pesos', seg = v.seguros.vida + v.seguros.incendio + v.seguros.desempleo, pct = c.ingresos ? (r.cuotaPesos + seg) / c.ingresos * 100 : 0;
  const plazos = [60, 120, 180, 240, 300].filter(x => x < v.n - 6).concat(v.n), dif = x => `${x > 0 ? 'UVR' : 'Pesos'}: ${pesos(Math.abs(x))}`, g = gana(r);
  ui.etiqueta = 'Cuota mensual en UVR y en pesos'; const cu = r.cuotaUvr / v.uvrHoy;
  ui.series = [{ n: 'Cuota en UVR', c: 's1', d: Array.from({ length: n }, (_, k) => cu * M.uvr(M.sumarMes(v.inicio, k) + '-15', v.anclas, inf).valor) }, { n: 'Cuota en pesos', c: 's2', d: Array(n).fill(r.cuotaPesos) }];
  const fila = (t, a, z) => `<tr><td>${t}</td><td>${a}</td><td>${z}</td></tr>`;
  return `<h1>¿Sigo en UVR o paso a pesos?</h1><div class="rejilla"><section class="carta heroe c6"><label class="campo" style="margin-top:0"><span>Pagar todo en <output id="op">${duracion(n)}</output></span><input type="range" id="plazo" min="60" max="${v.n}" step="1" value="${n}"></label>
      <p><small>${r.ahorroHoy > 0 ? 'Quedándote en UVR ahorrarías' : 'Pasando a pesos ahorrarías'}, en pesos de hoy</small></p><div class="grande num">${pesos(Math.abs(r.ahorroHoy))}</div>
      <p>${g === 'Casi igual' ? 'Es una diferencia pequeña: en este plazo las dos opciones cuestan casi lo mismo.' : `En este plazo conviene más <b>${g === 'UVR' ? 'quedarte en UVR' : 'pesos'}</b> con esta inflación.`}</p>
      <h3>Proyección de inflación</h3><div class="seg">${esc.map(x => `<button data-infl="${x.id}" aria-pressed="${e0.id === x.id}">${x.c}</button>`).join('')}</div><p class="nota">${e0.n}: ${e0.d[0].toLowerCase() + e0.d.slice(1)}.</p></section>
    <section class="carta c6"><h2>Oferta en pesos</h2>${campo('eap', 'Tasa en pesos (% efectivo anual)', String(px.ea).replace('.', ','), 'inputmode="decimal"')}${campoPesos('costo', 'Costos del cambio, si los hay', px.costo, '0')}<button class="btn primario" id="gp">Comparar</button>
      <p class="nota">La tasa inicial de 12,1 % es la publicada para afiliados al FNA por cesantías con ingresos de 2 a 4 salarios mínimos (diciembre de 2026). Cámbiala por la que te ofrezcan.</p>
      <div class="alerta">En este plazo te conviene pasar a pesos solo si te ofrecen <b>menos de ${dec(lo)} %</b>.</div></section>
    ${veredicto(v, b, n, esc, px, seg)}
    <section class="carta"><h2>Comparativo a ${duracion(n)}</h2><div class="tabla compacta"><table><thead><tr><th>Concepto</th><th>UVR</th><th>Pesos</th></tr></thead><tbody>
      ${fila('Primera cuota', pesos(ui.series[0].d[0]), pesos(r.cuotaPesos))}${fila('Última cuota', pesos(ui.series[0].d.at(-1)), pesos(r.cuotaPesos))}${fila('Total que pagas', pesos(r.uvr.total), pesos(r.pesos.total))}${fila('Total en pesos de hoy', pesos(r.uvr.hoy), pesos(r.pesos.hoy))}${fila('Costo sobre la deuda*', pesos(r.uvr.hoy - r.deuda), pesos(r.pesos.hoy - r.deuda))}</tbody></table></div><p class="nota">*En pesos de hoy. No incluye seguros, que serían parecidos en las dos opciones.</p>
      ${r.cruceCuota ? `<p>La cuota en UVR empieza más baja y supera a la de pesos en <b>${D.mesLargo(r.cruceCuota)}</b>.</p>` : ''}${r.antes > 0 ? `<p>Si te quedas en UVR y pagas lo mismo que pagarías en pesos, terminas <b>${duracion(r.antes)} antes</b>.</p>` : r.sobra ? '<p>Con esta inflación, pagar en UVR la misma cuota que en pesos no alcanza para terminar en este plazo.</p>' : ''}
      ${pct ? `<div class="alerta ${pct > 40 ? 'roja' : ''}">En pesos pagarías ${pesos(r.cuotaPesos + seg)} al mes con seguros, el <b>${dec(pct, 0)} % de tu salario</b>. El FNA revisa tu capacidad de pago antes de aprobar el cambio.</div>` : ''}</section>
    <section class="carta"><h2>Cómo cambia la cuota</h2><div class="linea" id="graf"></div></section>
    ${proyeccion(v, esc, eq)}
    <section class="carta"><h2>¿Hasta qué plazo conviene la UVR?</h2><p>${hasta >= v.n ? 'Con esta inflación, la UVR cuesta menos en todos los plazos.' : hasta ? `Con esta inflación, la UVR cuesta menos si terminas en <b>${duracion(hasta)}</b> o antes. En plazos más largos pagas menos en pesos.` : 'Con esta inflación, pesos cuesta menos en todos los plazos desde 5 años.'}</p>
      <div class="tabla compacta"><table><thead><tr><th>Plazo</th><th>Cuota hoy UVR</th><th>Cuota pesos</th><th>Quién ahorra (pesos de hoy)</th><th>Quién ahorra (suma de cuotas)</th></tr></thead><tbody>${plazos.map(k => { const x = M.compararPesos({ ...b, n: k }); return `<tr><td>${duracion(k)}</td><td>${pesos(x.cuotaUvr)}</td><td>${pesos(x.cuotaPesos)}</td><td>${dif(x.ahorroHoy)}</td><td>${dif(x.ahorroTotal)}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="nota">"Pesos de hoy" descuenta la inflación, porque $1 de una cuota lejana vale menos. "Suma de cuotas" suma los pesos tal como se pagan.</p></section>
    <section class="carta c6"><h2>Cómo decidir</h2><p>El punto de equilibrio es una inflación promedio de <b>${dec(eq)} %</b> al año. Si pagas lo mismo cada mes en las dos opciones, por debajo gana la UVR y por encima gana pesos.</p><p>En pesos la cuota queda fija y no te afecta la inflación. En UVR empiezas pagando menos y asumes ese riesgo.</p><p>En plazos largos, parte del ahorro en pesos viene de pagar cuotas más altas desde el comienzo. Con abonos a capital logras algo parecido en UVR.</p></section>
    <section class="carta c6"><h2>Cómo pedir el cambio al FNA</h2><ol><li>Pide una simulación con tasa, cuota y costos. El trámite se llama <b>Cambio de condiciones iniciales</b>, modalidad UVR a pesos.</li><li>Ten el crédito al día y lleva los soportes de ingresos. Un empleado necesita certificación laboral de máximo 30 días.</li><li>Escribe aquí la tasa que te ofrezcan y compara antes de firmar.</li><li>Sigue pagando normalmente mientras lo estudian.</li></ol><p class="nota">FNA: línea gratuita 01 8000 52 7070. Requisitos consultados en diciembre de 2026.</p></section></div>`;
}

const P = {
  inicio() {
    const v = D.vigente(S, hoy()); if (!v) return `<h1>Tu apartamento</h1>${sinDatos()}`;
    const p = ui.mes || mesPorDefecto(), c = cuota(p), r = D.resumen(S), d = M.dias(hoy(), c.vence), pag = !!c.pagada, sig = M.sumarMes(p, 1), cs = cuota(sig);
    const falta = d < 0 ? `Venció hace ${-d} día${d === -1 ? '' : 's'}` : d === 0 ? 'Vence hoy' : `Vence en ${d} día${d === 1 ? '' : 's'}`;
    const total = S.config.precio || r.prestamo, ini = Math.max(0, total - r.prestamo), debe = r.prestamo - r.capitalPagado;
    return `<div class="rejilla"><section class="carta heroe c7"><div class="fila entre"><button class="btn icono" data-mes="-1" aria-label="Mes anterior">${I.izq}</button><b>Cuota de ${D.mesLargo(p)}</b><button class="btn icono" data-mes="1" aria-label="Mes siguiente">${I.der}</button></div>
      <p style="margin-top:16px"><small>${pag && c.subtotal != null ? 'Valor de la cuota con seguros' : 'Total a pagar'}${c.estimada ? ' (estimado)' : ''}</small></p><div class="grande num">${c.subtotal == null ? 'Sin datos' : pesos(pag ? c.subtotal : c.total ?? c.subtotal)}</div>
      <p>${pag ? (c.cubierta ? 'Cubierta con tus anticipos y cesantías: no tienes que pagar.' : `Pagada${c.fechaPago ? ` el ${fecha(c.fechaPago)}` : ''}`) : `${falta}, el ${fecha(c.vence)}`}</p>
      <button class="pago ${pag ? 'si' : 'no'}" data-pago="${p}" aria-pressed="${pag}">${pag ? I.si + 'Cancelado' : I.no + 'No cancelado'}</button><p class="nota">${pag ? 'Toca para volver a dejarla pendiente.' : 'Toca cuando ya hayas pagado.'}</p></section>
    <section class="carta c5"><h2>Próxima cuota y UVR</h2><div class="datos"><div class="dato"><small>${cap(D.mesLargo(sig))}${cs.estimada ? ', estimada' : ''}</small><b class="num">${pesos(cs.subtotal)}</b></div><div class="dato"><small>UVR hoy</small><b class="num">$${dec(v.uvrHoy, 4)}</b></div>
      <div class="dato"><small>UVR al ${fecha(cs.vence)}${M.uvr(cs.vence, S.uvr, S.config.inf).estimado ? ', estimada' : ''}</small><b class="num">$${dec(M.uvr(cs.vence, S.uvr, S.config.inf).valor, 4)}</b></div><div class="dato"><small>Anticipos que sobran para ${D.mesLargo(M.sumarMes(S.credito.periodo, 1)).split(' ')[0]}</small><b class="num">${pesos(S.credito.aFavor)}</b></div></div><p style="margin-top:14px">${botonCargar('Agregar factura')}</p></section>
    <section class="carta c6"><h2>Cuánto del apartamento ya es tuyo</h2>${dona([{ n: 'Cuota inicial', v: ini, c: 's1' }, { n: 'Capital pagado', v: r.capitalPagado, c: 's3' }, { n: 'Por pagar', v: debe, c: 'resto' }], `${dec((ini + r.capitalPagado) / total * 100, 1)} %`, 'ya es tuyo', 'Avance')}<p class="nota">Sobre el precio de compra. Hoy debes ${pesos(v.saldo * v.uvrHoy)} de capital, porque la UVR sube con la inflación.</p></section>
    <section class="carta c6"><h2>En qué se han ido tus pagos</h2>${dona([{ n: 'Capital', v: r.capital, c: 's1' }, { n: 'Intereses', v: r.interes, c: 's2' }, { n: 'Seguros', v: r.seguros, c: 's3' }, { n: 'Anticipos guardados', v: r.anticipos, c: 's4' }, ...(r.porConfirmar ? [{ n: 'Por confirmar con el FNA', v: r.porConfirmar, c: 'resto' }] : [])], corto(r.puesto), 'has puesto', 'Pagos')}<p class="nota">Las partes suman un poco más que lo que pusiste porque los anticipos crecen con la UVR.</p></section>${tarjetaTasa(v)}${explicacion(v, r)}</div>`;
  },
  pagos() {
    const seg = `<div class="seg" style="margin-bottom:14px">${[['tabla', 'Tabla de pagos'], ['cuotas', 'Cuotas'], ['facturas', 'Facturas']].map(([k, t]) => `<button data-seg="${k}" aria-pressed="${ui.pagos === k}">${t}</button>`).join('')}</div>`;
    const acc = `<div class="fila" style="margin-bottom:14px">${botonCargar('Agregar factura')}<button class="btn" id="nuevo">Anotar pago</button><button class="btn" id="excel">Exportar a Excel</button></div>`; let h = '';
    if (ui.pagos === 'tabla') {
      const f = D.vivos(S.pagos).sort((a, b) => a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (a.saldoUVR || 0) - (b.saldoUVR || 0)), T = k => f.reduce((a, p) => a + (p[k] || 0), 0), o = x => x ? pesos(x) : '–';
      h = f.length ? `<div class="tabla" tabindex="0"><table><thead><tr><th>Fecha</th><th class="izq">Concepto</th><th>Dinero que pusiste</th><th>Capital</th><th>Intereses</th><th>Mora</th><th>Seguros</th><th>Anticipado</th><th>Saldo UVR</th></tr></thead><tbody>${f.map(p => `<tr class="${D.esEntrada(p) ? '' : 'gris'}"><td>${fecha(p.fecha)}</td><td class="izq">${p.manual ? `<button class="enlace" data-editar="${esc(p.id)}">${D.nombreMedio(p.medio)}</button>` : esc(D.nombreMedio(p.medio))}</td><td>${D.esEntrada(p) ? pesos(p.valor) : '–'}</td><td>${o(p.capital)}</td><td>${o(p.interes)}</td><td>${o(p.mora)}</td><td>${o(p.seguros)}</td><td>${o(p.anticipado)}</td><td>${p.saldoUVR ? dec(p.saldoUVR) : '–'}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td></td><td>${pesos(D.resumen(S).puesto)}</td><td>${pesos(T('capital'))}</td><td>${pesos(T('interes'))}</td><td>${pesos(T('mora'))}</td><td>${pesos(T('seguros'))}</td><td>–</td><td></td></tr></tfoot></table></div><p class="nota">Las filas grises no son dinero nuevo: es el FNA usando un anticipo para cubrir la cuota.</p>` : '<div class="carta vacio">Aún no hay pagos. Agrega tu estado de cuenta o anota uno.</div>';
    } else if (ui.pagos === 'cuotas') {
      const c = D.vivos(S.cuotas).sort((a, b) => a.id < b.id ? 1 : -1);
      h = c.length ? `<div class="tabla"><table><thead><tr><th>Cuota</th><th>Valor</th><th>Capital</th><th>Intereses</th><th class="izq">Estado</th></tr></thead><tbody>${c.map(x => `<tr><td>${cap(D.mesLargo(x.id))}</td><td>${x.subtotal ? pesos(x.subtotal) : '–'}</td><td>${x.capital ? pesos(x.capital) : '–'}</td><td>${x.interes ? pesos(x.interes) : '–'}</td><td class="izq"><button class="enlace" data-ir="${esc(x.id)}">${x.pagada ? '✓ Cancelado' : '✕ No cancelado'}</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="carta vacio">Aún no hay cuotas registradas.</div>';
    } else {
      const g = {}; D.vivos(S.facturas).sort((a, b) => b.t - a.t).forEach(f => (g[f.periodo] ||= []).push(f)); const k = Object.keys(g).sort().reverse();
      h = k.length ? `<div class="rejilla">${k.map(p => `<section class="carta c6"><h2>📁 ${D.carpetaDe(p).replace('/', ' / ')}</h2><ul class="lista">${g[p].map(f => `<li><div>${esc(f.nombre)}<br><small>${({ extracto: 'Extracto', estado: 'Estado de cuenta' })[f.tipo] || 'Comprobante'}, ${fecha(f.fecha)}</small></div><button class="btn" data-fac="${esc(f.id)}">Ver</button></li>`).join('')}</ul></section>`).join('')}</div>` : '<div class="carta vacio">Aquí verás tus facturas ordenadas por año y mes.</div>';
    }
    return `<h1>Pagos y facturas</h1>${seg}${acc}${h}`;
  },
  plan() {
    const v = D.vigente(S, hoy());
    const pest = `<div class="seg" style="margin-bottom:14px">${[['antes', 'Terminar antes'], ['pesos', 'UVR o pesos']].map(([k, t]) => `<button data-plan="${k}" aria-pressed="${ui.plan === k}">${t}</button>`).join('')}</div>`;
    if (!v) return `${pest}<h1>${ui.plan === 'pesos' ? '¿Sigo en UVR o paso a pesos?' : 'Plan para terminar antes'}</h1>${sinDatos()}`;
    if (ui.plan === 'pesos') return pest + uvrOPesos(v);
    const c = S.config, meses = c.metaAnios * 12, anual = c.usaCesantias ? c.cesantias || c.ingresos : 0, b = { ...v, anual, mesAnual: c.mesAnual };
    const nec = Math.ceil(M.extraParaPlazo(b, meses) / 1000) * 1000, normal = v.cuota * v.uvrHoy + v.seguros.vida + v.seguros.incendio + v.seguros.desempleo;
    const extra = ui.extra ?? nec, s0 = M.simular({ ...v, modo: 'plazo' }), sp = M.simular({ ...b, extra, modo: 'plazo' }), sc = M.simular({ ...b, extra, modo: 'cuota' });
    const pct = x => c.ingresos ? x / c.ingresos * 100 : 0, tot = normal + extra, clase = pct(tot) <= 30 ? 'verde' : pct(tot) <= 40 ? '' : 'roja', hay = extra + anual > 0;
    const fila = (n, s) => `<tr><td>${n}</td><td>${cap(M.MESES[s.fin.slice(5) - 1].slice(0, 3))} ${s.fin.slice(0, 4)}</td><td>${duracion(s.meses)}</td><td>${pesos(s.interesesHoy)}</td><td>${pesos(s0.interesesHoy - s.interesesHoy)}</td><td>${pesos((s.filas[Math.min(60, s.meses - 2)]?.cuotaUvr || 0) * v.uvrHoy)}</td></tr>`;
    ui.etiqueta = undefined; ui.series = [{ n: 'Sin abonos', c: 's1', s: s0 }, { n: 'Reducir cuota', c: 's2', s: sc }, { n: 'Reducir plazo', c: 's3', s: sp }].map(x => ({ n: x.n, c: x.c, d: [v.saldo * v.uvrHoy, ...x.s.filas.map(f => f.saldoUvr * v.uvrHoy)] })).filter((x, i) => !i || hay);
    return `${pest}<h1>Plan para terminar antes</h1><div class="rejilla"><section class="carta heroe c6"><label class="campo" style="margin-top:0"><span>Quiero terminar en <output id="oa">${c.metaAnios}</output> años</span><input type="range" id="meta" min="5" max="25" value="${c.metaAnios}"></label>
      <p><small>Paga de más cada mes</small></p><div class="grande num">${pesos(nec)}</div><p>Cuota de hoy ${pesos(normal)} + abono = <b>${pesos(normal + nec)}</b> al mes${c.ingresos ? `, el <b>${dec(pct(normal + nec), 0)} %</b> de tu salario` : ''}.</p>
      <label class="check"><input type="checkbox" id="ces" ${c.usaCesantias ? 'checked' : ''}><span>Abonar también ${pesos(c.cesantias || c.ingresos)} al año (cesantías, en ${M.MESES[c.mesAnual - 1]})</span></label><p class="nota">Son pesos de hoy: el abono debe subir cada año con la inflación, igual que la cuota.</p></section>
    <section class="carta c6"><h2>Prueba otro abono</h2><label class="campo"><span>Abono extra al mes: <output id="oe" class="num">${pesos(extra)}</output></span><input type="range" id="extra" min="0" max="2500000" step="10000" value="${extra}"></label>${ui.extra != null ? '<button class="btn" id="volver">Volver al abono de la meta</button>' : ''}
      ${c.ingresos ? `<div class="alerta ${clase}"><b>Pagarías ${pesos(tot)} al mes, el ${dec(pct(tot), 0)} % de tu salario.</b> ${clase === 'roja' ? 'Es alto. Conserva primero un ahorro para emergencias y usa cesantías o primas para bajar el abono mensual.' : clase === 'verde' ? 'Es un nivel cómodo.' : 'Es exigente pero posible si no tienes otras deudas.'}</div>` : '<p class="nota">Escribe tu salario en Opciones para saber si es cómodo.</p>'}
      <p>Terminarías en <b>${D.mesLargo(sp.fin)}</b> y ahorrarías <b>${pesos(s0.interesesHoy - sp.interesesHoy)}</b> en intereses, en pesos de hoy.</p></section>
    <section class="carta"><h2>Recomendación: abona para reducir plazo</h2><p>${hay ? `Con el mismo abono, reducir plazo ahorra ${pesos(sc.interesesHoy - sp.interesesHoy)} más en intereses y termina ${duracion(Math.max(0, sc.meses - sp.meses))} antes que reducir cuota.` : 'Con cualquier abono, reducir plazo ahorra más intereses que reducir cuota.'} Las dos opciones bajan el capital. Reducir cuota solo conviene si necesitas pagar menos cada mes.</p><p>En tu extracto usa el código de barras <b>"Abono Extra Para Reducir Plazo"</b> (empieza por 02). Si pagas de más con "Pago Normal", el dinero puede quedar como cuotas anticipadas y casi no ahorra intereses.</p>
      <div class="tabla" style="margin:14px 0"><table><thead><tr><th>Opción</th><th>Terminas</th><th>Tiempo</th><th>Intereses*</th><th>Ahorro*</th><th>Cuota* en 5 años</th></tr></thead><tbody>${fila('Sin abonos', s0)}${hay ? fila('Reducir cuota', sc) + fila('Reducir plazo', sp) : ''}</tbody></table></div><p class="nota">*En pesos de hoy, sin seguros.</p></section>
    <section class="carta"><h2>¿UVR o pesos?</h2><p>Mira hasta qué plazo te conviene quedarte en UVR y cuánto ahorrarías con cada opción.</p><button class="btn" data-ver-pesos>Comparar UVR y pesos</button></section>
    <section class="carta"><h2>Cómo baja tu deuda, en pesos de hoy</h2><div class="linea" id="graf"></div></section>
    <section class="carta"><h2>Tus próximas 12 cuotas con este plan</h2><div class="tabla"><table><thead><tr><th>Mes</th><th>UVR</th><th>Cuota</th><th>Intereses</th><th>Capital</th><th>Seguros</th><th>Abono extra</th><th>Total</th><th>Saldo</th></tr></thead><tbody>${sp.filas.slice(0, 12).map(f => `<tr><td>${cap(D.mesLargo(f.periodo))}</td><td>${dec(f.uvr, 4)}</td><td>${pesos(f.cuota)}</td><td>${pesos(f.interes)}</td><td>${pesos(f.capital)}</td><td>${pesos(f.seguros)}</td><td>${f.extra ? pesos(f.extra) : '–'}</td><td>${pesos(f.cuota + f.seguros + f.extra)}</td><td>${pesos(f.saldo)}</td></tr>`).join('')}</tbody></table></div><p class="nota">Desde ${fecha(Object.keys(S.uvr).sort().at(-1))} la UVR se estima con una inflación de ${Object.entries(c.inf.anios).filter(([a]) => a > hoy().slice(0, 4) || a === hoy().slice(0, 4)).map(([a, x]) => `${dec(x)} % en ${a}`).join(', ')} y ${dec(c.inf.largoPlazo)} % después. Puedes cambiarla en Opciones.</p></section></div>`;
  },
  diccionario() {
    const v = D.vigente(S, hoy()), c = S.credito, q = S.cuotas[c.periodo] || {}, u = c.seguros, V = v ? { uvr: '$' + dec(v.uvrHoy, 4), prestamo: c.prestamo && pesos(c.prestamo), corte: c.fechaSaldo && fecha(c.fechaSaldo), vence: q.vence && fecha(q.vence), cuotas: q.numero && c.cuotasTotales && `${q.numero} de ${c.cuotasTotales}`, capital: q.capital && pesos(q.capital), interes: q.interes && pesos(q.interes), ea: `${dec(c.ea)} %`, eaMora: `${dec(c.eaMora)} %`, cuota: q.cuota && pesos(q.cuota), subtotal: q.subtotal && pesos(q.subtotal), total: q.total != null && pesos(q.total), vida: pesos(u.vida), incendio: pesos(u.incendio), desempleo: pesos(u.desempleo), seguros: pesos(u.vida + u.incendio + u.desempleo), anticipos: q.anticipos && pesos(q.anticipos), saldo: pesos(v.saldo * v.uvrHoy) } : {};
    const n = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), b = n(ui.buscar);
    const h = GRUPOS.map(([g, t]) => { const f = t.filter(x => !b || n(x[0] + ' ' + x[2]).includes(b)); return f.length ? `<section class="carta"><h2>${g}</h2>${f.map(([a, d, e, k]) => `<details ${b ? 'open' : ''}><summary><span>${a}</span><span class="chip">${!d ? 'General' : d === 'E' ? 'Extracto' : d === 'R' ? 'Estado de cuenta' : 'Ambos'}</span></summary><p>${e}${k && V[k] ? ` <b style="color:var(--txt)">En tu crédito: ${V[k]}.</b>` : ''}</p></details>`).join('')}</section>` : ''; }).join('');
    return `<h1>Diccionario del FNA</h1><label class="campo"><span>Buscar un concepto</span><input id="buscar" type="search" value="${esc(ui.buscar)}" placeholder="Ej.: anticipos" autocomplete="off"></label><div class="rejilla">${h || '<div class="carta vacio">No encontré ese concepto. Prueba con otra palabra.</div>'}</div>`;
  },
  opciones() {
    const c = S.config, seg = (k, o) => `<div class="seg">${o.map(([v, t]) => `<button data-op="${k}" data-v="${v}" aria-pressed="${local[k] === v}">${t}</button>`).join('')}</div>`;
    return `<h1>Opciones</h1><div class="rejilla"><section class="carta c6"><h2>Apariencia</h2>${seg('tema', [['oscuro', 'Oscuro'], ['claro', 'Claro'], ['auto', 'Automático']])}<h3>Luz neón</h3>${seg('neon', [['apagado', 'Apagada'], ['suave', 'Sutil'], ['intenso', 'Intensa']])}</section>
    <section class="carta c6"><h2>Alerta de pago</h2>${PC ? `<label class="check"><input type="checkbox" id="avisos" ${local.avisos ? 'checked' : ''}><span>Avisarme el día 18 y el día 10 si la cuota está pendiente</span></label><p class="nota">La app se queda junto al reloj de Windows y arranca con el equipo para poder avisarte.</p><button class="btn" id="probar">Probar alerta</button>` : `<p>Agrega los recordatorios al Calendario del iPhone. Suenan a las 9:00 a. m. aunque la app esté cerrada: el 18, cuando sale el extracto, y el 10, antes del vencimiento.</p><a class="btn primario" href="alerta-fna.ics" target="_blank" rel="noopener">Agregar al Calendario</a>`}</section>
    <section class="carta c6"><h2>Conexión entre iPhone y Windows</h2>${nube ? `<div class="alerta verde">Conectado a tu repositorio privado como <b>${esc(nube.usuario)}</b>.</div><div class="fila"><button class="btn primario" id="vincular">Conectar otro equipo</button><button class="btn" id="desconectar">Desconectar</button></div>` : `<p>Guarda tus datos en tu repositorio privado de GitHub para verlos en los dos equipos.</p><button class="btn primario" id="conectar">Conectar</button>`}</section>
    <section class="carta c6"><h2>Carpeta de facturas</h2>${PC ? `<p style="overflow-wrap:anywhere">${local.carpeta ? esc(local.carpeta) : 'Te la pediré una sola vez, al guardar la primera factura.'}</p><div class="fila">${local.carpeta ? '<button class="btn" id="abrirc">Abrir carpeta</button>' : ''}<button class="btn" id="carpeta">${local.carpeta ? 'Cambiar' : 'Elegir carpeta'}</button></div>` : '<p>El iPhone no deja que una app web escriba sola en una carpeta. Aquí las facturas quedan dentro de la app, ordenadas por año y mes, y la app de Windows las guarda en tu carpeta.</p>'}</section>
    <section class="carta c6"><h2>Mis datos</h2>${campoPesos('precio', 'Precio del apartamento', c.precio, 'Ej.: 200.000.000')}${campoPesos('inicial', 'Cuota inicial', c.inicial, 'Ej.: 20.000.000')}${campoPesos('ingresos', 'Salario mensual', c.ingresos, 'Ej.: 3.000.000')}${campoPesos('cesantias', 'Abono anual con cesantías (si lo dejas vacío, uso un salario)', c.cesantias)}<button class="btn primario" id="gd">Aplicar</button></section>
    <section class="carta c6"><h2>Inflación esperada</h2><p class="nota">Sirve para estimar la UVR futura. Los valores iniciales vienen de la encuesta de expectativas del Banco de la República de diciembre de 2026; el de largo plazo es un supuesto.</p>${Object.entries(c.inf.anios).map(([a, x]) => campo('i' + a, `${a} (%)`, String(x).replace('.', ','), 'inputmode="decimal"')).join('')}${campo('ilp', 'Después (%)', String(c.inf.largoPlazo).replace('.', ','), 'inputmode="decimal"')}<button class="btn primario" id="gi">Aplicar</button></section>
    <section class="carta"><h2>Copia de seguridad</h2><div class="fila"><button class="btn" id="exportar">Descargar copia</button><label class="btn">Cargar copia<input type="file" id="importar" accept="application/json,.json" hidden></label><button class="btn" id="borrarTodo">Borrar de este equipo</button></div><p class="nota">Versión ${VERSION}</p>${!PC ? '<p class="nota">La app se actualiza sola cuando la abres con internet. No hay que volver a instalarla.</p>' : ''}${PC?.buscarParche ? '<button class="btn" id="bparche">Buscar actualizaciones</button><p class="nota">La app busca versiones nuevas al abrir y descarga solo lo que cambió.</p>' : ''}</section></div>`;
  },
};

// ---------- acciones ----------
const config = x => { S.config = { ...S.config, ...x, t: Date.now() }; cambio(); };
function pintar() {
  const f = document.activeElement?.id, pos = f === 'buscar' ? document.activeElement.selectionStart : null;
  document.documentElement.toggleAttribute('data-osc', local.tema === 'oscuro' || (local.tema === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches));
  document.documentElement.dataset.neon = local.neon; $('meta[name=theme-color]').content = document.documentElement.hasAttribute('data-osc') ? '#0a0f1e' : '#eef2f8';
  $('#nav').innerHTML = Object.entries(VISTAS).map(([k, [t, i]]) => `<button data-v="${k}" ${k === vista ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24">${i}</svg>${t}</button>`).join('');
  $('#vista').innerHTML = P[vista](); enlazar(); if (f && f !== 'vista') { const e = document.getElementById(f); e?.focus({ preventScroll: true }); if (pos != null) e.setSelectionRange(pos, pos); }
  PC?.recordar({ activo: local.avisos, pendiente: pendientes() });
}
// Cuotas aún no pagadas de los próximos meses, para que Windows avise sin abrir la ventana.
function pendientes() { const p = hoy().slice(0, 7); return Array.from({ length: 14 }, (_, k) => M.sumarMes(p, k - 1)).filter(x => S.credito.periodo && x >= S.credito.periodo && !S.cuotas[x]?.pagada); }
function enlazar() {
  const v = $('#vista'), on = (s, f, e = 'onclick') => { const x = $(s, v); if (x) x[e] = f; };
  $$('#nav button').forEach(b => b.onclick = () => { vista = b.dataset.v; pintar(); scrollTo(0, 0); $('#vista').focus({ preventScroll: true }); });
  $$('.cargar', v).forEach(i => i.onchange = () => { const f = [...i.files]; i.value = ''; cargarFacturas(f); }); $$('input[data-pesos]', v).forEach(formatoPesos);
  $$('[data-mes]', v).forEach(b => b.onclick = () => { ui.mes = M.sumarMes(ui.mes || mesPorDefecto(), +b.dataset.mes); pintar(); });
  $$('[data-pago]', v).forEach(b => b.onclick = () => S.cuotas[b.dataset.pago]?.pagada ? hojaDesmarcar(b.dataset.pago) : hojaPagar(b.dataset.pago));
  $$('[data-seg]', v).forEach(b => b.onclick = () => { ui.pagos = b.dataset.seg; pintar(); }); $$('[data-ir]', v).forEach(b => b.onclick = () => { ui.mes = b.dataset.ir; vista = 'inicio'; pintar(); });
  $$('[data-fac]', v).forEach(b => b.onclick = () => abrirFactura(b.dataset.fac).catch(e => avisar(e.message))); $$('[data-editar]', v).forEach(b => b.onclick = () => hojaPago(b.dataset.editar));
  $$('[data-op]', v).forEach(b => b.onclick = () => { local[b.dataset.op] = b.dataset.v; guardarLocal(); pintar(); });
  on('[data-conectar]', hojaConectar); on('[data-traer]', e => ocupado(e.currentTarget, actualizar)); on('.copia', e => importar(e.target.files[0]), 'onchange');
  on('[data-ver-pesos]', () => { ui.plan = 'pesos'; pintar(); scrollTo(0, 0); });
  on('#nuevo', () => hojaPago()); on('#excel', () => entregar(new File([csv()], 'pagos-apartamento.csv', { type: 'text/csv' })));
  on('#meta', e => $('#oa').textContent = e.target.value, 'oninput'); on('#meta', e => { ui.extra = null; config({ metaAnios: +e.target.value }); }, 'onchange'); on('#ces', e => { ui.extra = null; config({ usaCesantias: e.target.checked }); }, 'onchange');
  on('#extra', e => $('#oe').textContent = pesos(+e.target.value), 'oninput'); on('#extra', e => { ui.extra = +e.target.value; pintar(); }, 'onchange'); on('#volver', () => { ui.extra = null; pintar(); });
  if ($('#graf')) lineas($('#graf'), ui.series, ui.etiqueta); if ($('#ginf')) grafInflacion($('#ginf'), ui.inflacion);
  $$('[data-plan]', v).forEach(b => b.onclick = () => { ui.plan = b.dataset.plan; pintar(); }); $$('[data-infl]', v).forEach(b => b.onclick = () => { ui.infl = b.dataset.infl; pintar(); });
  on('#plazo', e => $('#op').textContent = duracion(+e.target.value), 'oninput'); on('#plazo', e => { ui.plazo = +e.target.value; pintar(); }, 'onchange');
  on('#gp', () => { const ea = Math.max(1, Math.min(40, parseFloat($('#eap').value.replace(',', '.')) || 12.1)); config({ pesos: { ea, costo: aNum($('#costo').value) } }); avisar('Comparativo actualizado'); }); on('#buscar', e => { ui.buscar = e.target.value; pintar(); }, 'oninput');
  on('#gd', () => { config({ precio: aNum($('#precio').value), inicial: aNum($('#inicial').value), ingresos: aNum($('#ingresos').value), cesantias: aNum($('#cesantias').value) }); avisar('Datos aplicados'); });
  on('#gi', () => { const n = id => Math.max(-5, Math.min(40, parseFloat($(id).value.replace(',', '.')) || 0)); config({ inf: { anios: Object.fromEntries(Object.keys(S.config.inf.anios).map(a => [a, n('#i' + a)])), largoPlazo: n('#ilp') } }); avisar('Inflación aplicada'); });
  on('#avisos', e => { local.avisos = e.target.checked; guardarLocal(); pintar(); }, 'onchange'); on('#probar', () => PC.probarAviso()); on('#carpeta', async () => { if (await pedirCarpeta(true)) { await copiaEnCarpeta(); pintar(); } }); on('#abrirc', () => PC.abrirCarpeta(''));
  on('#bparche', e => ocupado(e.currentTarget, () => buscarParche(true))); on('#conectar', hojaConectar); on('#vincular', hojaVincular); on('#desconectar', async () => { nube = null; await ponerNube(null); pintar(); avisar('Este equipo quedó desconectado. Tus datos siguen aquí.'); });
  on('#exportar', exportar); on('#importar', e => importar(e.target.files[0]), 'onchange');
  on('#borrarTodo', () => hoja(`<h2>¿Borrar los datos de este equipo?</h2><p>${nube ? 'Lo que ya guardaste sigue en tu repositorio privado.' : 'No hay conexión activa: si no descargaste una copia, se pierden.'}</p>${pie('Borrar')}`, d => $('#si', d).onclick = async () => { await ponerNube(null); await A.borrarTodo(); location.reload(); }));
}
function hojaPago(id) {
  const p = id ? S.pagos[id] : { fecha: hoy(), medio: 'abonoPlazo' };
  hoja(`<h2>${id ? 'Editar' : 'Anotar'} pago</h2><label class="campo"><span>Tipo</span><select id="m">${['abonoPlazo', 'abonoCuota', 'cuota', 'futuras', 'cesantias'].map(k => `<option value="${k}" ${k === p.medio ? 'selected' : ''}>${D.nombreMedio(k)}</option>`).join('')}</select></label>${campo('f', 'Fecha', p.fecha, `type="date" max="${hoy()}"`)}${campoPesos('v', 'Valor', p.valor, '0')}
  <p class="nota">Cuando cargues el siguiente estado de cuenta, el dato oficial del FNA reemplaza al que anotes aquí.</p><div class="pie"><button class="btn" id="q">${id ? 'Borrar' : 'Cerrar'}</button><button class="btn primario" id="si">Guardar pago</button></div>`, d => {
    $('#q', d).onclick = () => { if (id) { S.pagos[id] = { ...p, borrado: true, t: Date.now() }; cambio(); } cerrar(); };
    $('#si', d).onclick = () => { const v = aNum($('#v', d).value); if (!v || !$('#f', d).value) return avisar('Escribe la fecha y el valor.'); S.pagos[id || uid()] = { ...p, manual: true, t: Date.now(), medio: $('#m', d).value, fecha: $('#f', d).value, valor: v }; cerrar(); cambio(); };
  });
}

// ---------- conexión ----------
const ponerNube = async n => PC ? PC.secreto(n ? JSON.stringify(n) : '') : A.poner('nube', n);
const leerNube = async () => { try { return PC ? JSON.parse(await PC.secreto() || 'null') : await A.leer('nube'); } catch { return null; } };
const codigo = n => 'APTO1.' + btoa(JSON.stringify(n));
const deCodigo = s => { const t = s.trim(); if (!t.startsWith('APTO1.')) return t; try { return JSON.parse(atob(t.slice(6))).clave; } catch { return ''; } };
async function conectarCon(txt) {
  const clave = deCodigo(txt); if (!clave) throw new Error('Ese código no es válido.');
  nube = await N.verificar(clave); await ponerNube(nube); S = await N.sincronizar(nube, S); await persistir(); await subirPendientes(); await copiaEnCarpeta();
  sucio = false; local.inicio = true; local.guardado = Date.now(); await guardarLocal(); marcar(); pintar();
}
function hojaConectar() {
  const url = `https://github.com/settings/personal-access-tokens/new?name=Mi+Apartamento&description=Sincronizar+iPhone+y+Windows&contents=write&expires_in=366`;
  hoja(`<h2>Conectar este equipo</h2><h3>Si ya conectaste el otro equipo</h3><p>Ábrelo en Opciones → Conectar otro equipo y toma una foto del código, o pega su texto abajo.</p><label class="btn ancho">Leer código con la cámara<input id="foto" type="file" accept="image/*" capture="environment" hidden></label>
  <h3>Si es el primero</h3><ol><li><a href="${url}" target="_blank" rel="noopener">Crea una clave en GitHub</a>.</li><li>En "Repository access" elige <b>Only select repositories</b> y marca <b>${REPO_DATOS}</b>.</li><li>Confirma que en permisos diga <b>Contents: Read and write</b>, genera la clave y pégala aquí.</li></ol>${campo('cl', 'Clave o código', '', 'type="password" autocomplete="off" autocapitalize="off" spellcheck="false"')}<p class="nota">La clave se guarda en este equipo y solo se envía a GitHub. No se la compartas a nadie.</p>${pie('Conectar')}`, d => {
    const ir = t => ocupado($('#si', d), async () => { await conectarCon(t); cerrar(); avisar('Conectado. Tus datos ya están en este equipo.'); });
    $('#si', d).onclick = () => $('#cl', d).value.trim() ? ir($('#cl', d).value) : avisar('Pega la clave o lee el código.');
    $('#foto', d).onchange = async e => { try { const t = await leerQR(e.target.files[0]); t ? ir(t) : avisar('No pude leer el código. Acerca la cámara y evita reflejos.'); } catch { avisar('No pude abrir la foto.'); } };
  });
}
async function leerQR(file) {
  if (!file) return ''; if (!window.jsQR) await new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'vendor/jsQR.js'; s.onload = ok; s.onerror = mal; document.head.append(s); });
  const url = URL.createObjectURL(file), im = new Image(); im.src = url; await im.decode();
  for (const lado of [1000, 1600, 600]) { const k = Math.min(1, lado / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; const x = c.getContext('2d'); x.drawImage(im, 0, 0, c.width, c.height); const r = window.jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (r) { URL.revokeObjectURL(url); return r.data; } }
  URL.revokeObjectURL(url); return '';
}
async function hojaVincular() {
  const { default: qr } = await import('../vendor/qrcode.mjs'), q = qr(0, 'M'), t = codigo(nube); q.addData(t); q.make();
  hoja(`<h2>Conectar otro equipo</h2><p>En el otro equipo abre Opciones → Conectar y lee este código con la cámara.</p><img class="qr" alt="Código de conexión" src="data:image/svg+xml,${encodeURIComponent(q.createSvgTag({ cellSize: 4, margin: 4, scalable: true }))}"><div class="alerta">Este código da acceso a tus datos. No lo compartas ni le tomes captura.</div><div class="pie"><button class="btn" data-cerrar>Cerrar</button><button class="btn" id="cop">Copiar como texto</button></div>`, d => $('#cop', d).onclick = async () => { try { await navigator.clipboard.writeText(t); avisar('Copiado. Pégalo en el otro equipo.'); } catch { avisar('No se pudo copiar.'); } });
}
async function exportar() {
  const archivos = {}; for (const f of D.vivos(S.facturas)) { const b = await A.leerArchivo(f.id); if (b) archivos[f.id] = N.aB64(b); }
  await entregar(new File([JSON.stringify({ app: 'mi-apartamento', datos: S, archivos })], `copia-apartamento-${hoy()}.json`, { type: 'application/json' }));
}
async function importar(f) {
  if (!f) return; try {
    const j = JSON.parse(await f.text()); if (j.app !== 'mi-apartamento' || !j.datos) throw 0; S = D.unir(S, j.datos);
    for (const [id, b] of Object.entries(j.archivos || {})) if (S.facturas[id]) await A.ponerArchivo(id, N.deB64(b).buffer);
    local.inicio = true; await guardarLocal(); if ($('#hoja').open) cerrar(); cambio(); avisar('Copia cargada');
  } catch { avisar('Ese archivo no es una copia de esta app.'); }
}
function bienvenida() {
  hoja(`<h2>Bienvenido a Mi Apartamento</h2><p>Cuéntame lo básico. Lo demás sale de tus documentos del FNA.</p>${campoPesos('b1', 'Precio del apartamento', 0, 'Ej.: 200.000.000')}${campoPesos('b2', 'Cuota inicial', 0, 'Ej.: 20.000.000')}${campoPesos('b3', 'Salario mensual', 0, 'Ej.: 3.000.000')}<button class="btn primario ancho" id="si">Empezar</button>
  <div class="pie"><label class="btn">Cargar copia<input type="file" id="bi" accept="application/json,.json" hidden></label><button class="btn" id="bc">Ya la uso en otro equipo</button></div>`, d => {
    const listo = () => { local.inicio = true; guardarLocal(); };
    $('#si', d).onclick = () => { listo(); cerrar(); config({ precio: aNum($('#b1', d).value), inicial: aNum($('#b2', d).value), ingresos: aNum($('#b3', d).value) }); };
    $('#bi', d).onchange = e => importar(e.target.files[0]); $('#bc', d).onclick = () => { listo(); hojaConectar(); };
  });
}

// ---------- arranque ----------
(async () => {
  try { S = D.unir(D.vacio(), await A.leer('datos')); local = { ...local, ...await A.leer('local') }; nube = await leerNube(); } catch (e) { console.error(e); avisar('No pude abrir los datos guardados.'); }
  if (PC) local.carpeta = await PC.carpeta();
  $('#guardar').onclick = e => ocupado(e.currentTarget, guardar); $('#actualizar').onclick = e => ocupado(e.currentTarget, actualizar);
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', pintar); let w = innerWidth; addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; if ($('#graf')) lineas($('#graf'), ui.series, ui.etiqueta); if ($('#ginf')) grafInflacion($('#ginf'), ui.inflacion); } });
  addEventListener('beforeunload', () => persistir()); marcar(); pintar(); navigator.storage?.persist?.().catch(() => {});
  vigilarVersion().catch(() => {});
  PC?.abrioBien?.(); buscarParche().catch(() => {}); setInterval(() => buscarParche().catch(() => {}), 6 * 36e5);
  if (!local.inicio) bienvenida(); traerUVR().then(ok => ok && (persistir(), !$('#hoja').open && pintar())).catch(() => {});
})();
