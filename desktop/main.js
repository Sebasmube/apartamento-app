const { app, BrowserWindow, protocol, net, ipcMain, dialog, shell, safeStorage, Tray, Menu, Notification, nativeImage } = require('electron');
const path = require('path'), fs = require('fs'), fsp = fs.promises, { pathToFileURL } = require('url');
const INCLUIDA = path.join(__dirname, '..', 'app'), crearParches = require('./parches'), ICONO = path.join(__dirname, 'icon.ico'), SUB = 'Apartamento FNA';
app.setAppUserModelId('co.miapartamento.app');
protocol.registerSchemesAsPrivileged([{ scheme: 'apto', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
let parches; const raiz = () => parches ? parches.raiz() : INCLUIDA;
let ventana, bandeja, saliendo = false;
const archivo = n => path.join(app.getPath('userData'), n);
const leer = (n, d) => { try { return JSON.parse(fs.readFileSync(archivo(n), 'utf8')); } catch { return d; } };
const poner = (n, v) => fs.writeFileSync(archivo(n), JSON.stringify(v));
const base = () => { const c = leer('carpeta.json', null); return c ? path.join(c, SUB) : null; };
// Toda ruta pedida por la app debe quedar dentro de la carpeta elegida.
function dentro(rel) {
  const b = base(); if (!b) return null; const r = path.resolve(b, String(rel));
  if (r !== b && !r.startsWith(b + path.sep)) throw new Error('Ruta no permitida'); return r;
}
const mostrar = () => { if (!ventana) return crear(); ventana.show(); if (ventana.isMinimized()) ventana.restore(); ventana.focus(); };

function crear(oculta) {
  ventana = new BrowserWindow({ width: 1240, height: 820, minWidth: 420, minHeight: 600, show: false, icon: ICONO, backgroundColor: '#0a0f1e', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  ventana.removeMenu(); ventana.loadURL('apto://local/index.html');
  if (!oculta) ventana.once('ready-to-show', () => ventana.show());
  ventana.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\/github\.com\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  ventana.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('apto://local/')) e.preventDefault(); });
  ventana.on('close', e => { if (!saliendo && leer('avisos.json', {}).activo) { e.preventDefault(); ventana.hide(); } });
  ventana.on('closed', () => { ventana = null; });
}
function notificar(titulo, body) { const n = new Notification({ title: titulo, body, icon: path.join(INCLUIDA, 'icons', '192.png') }); n.on('click', mostrar); n.show(); }
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function revisar() {
  const a = leer('avisos.json', {}); if (!a.activo || !a.pendiente?.length) return;
  const h = new Date(), y = h.getFullYear(), m = h.getMonth(), d = h.getDate(), clave = p => `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, '0')}`;
  // Del 18 en adelante se avisa la cuota del mes siguiente; del 10 al 15, la de este mes. Una sola vez por periodo.
  const cual = d >= 18 ? [clave(new Date(y, m + 1, 1)), '18'] : d >= 10 && d <= 15 ? [clave(new Date(y, m, 1)), '10'] : null;
  if (!cual || h.getHours() < 8 || !a.pendiente.includes(cual[0])) return;
  const id = cual.join('/'), hechos = leer('avisados.json', []); if (hechos.includes(id)) return;
  notificar('Paga la cuota del apartamento', `La cuota de ${MES[+cual[0].slice(5) - 1]} vence el 15. Aún aparece como No cancelado.`); poner('avisados.json', [...hechos, id].slice(-24));
}

// Comprobación automática del instalador: abre la app, confirma que pinta y que cifra, escribe el resultado y sale.
function autoprueba(destino) {
  const fin = r => { fs.writeFileSync(destino, JSON.stringify(r)); saliendo = true; app.exit(0); };
  setTimeout(() => fin({ ok: false, error: 'tiempo agotado' }), 45e3);
  ventana.webContents.once('did-finish-load', () => setTimeout(async () => {
    try { const r = await ventana.webContents.executeJavaScript(`(async()=>{const e=window.equipo;await e.secreto('x1');const c=await e.secreto()==='x1';await e.secreto('');return{titulo:document.querySelector('#hoja h2')?.textContent,botones:document.querySelectorAll('#nav button').length,cifra:c}})()`);
      
      const version = () => ventana.webContents.executeJavaScript(`import('./js/config.js').then(m=>m.VERSION)`); r.version = await version();
      try { r.parche = await parches.buscar(); } catch (e) { r.parche = { error: String(e) }; }
      if (r.parche.estado === 'lista') { const cargo = new Promise(ok => ventana.webContents.once('did-finish-load', ok)); await ventana.webContents.executeJavaScript('window.equipo.aplicarParche()'); await cargo; await new Promise(ok => setTimeout(ok, 2000)); r.versionNueva = await version(); r.botonesNueva = await ventana.webContents.executeJavaScript(`document.querySelectorAll('#nav button').length`); }
      fin({ ok: r.botones === 5 && r.cifra && !!r.titulo && !r.parche.error && (!r.versionNueva || (r.versionNueva === r.parche.version && r.botonesNueva === 5)), ...r }); } catch (e) { fin({ ok: false, error: String(e) }); }
  }, 2500));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', mostrar);
  app.on('before-quit', () => { saliendo = true; });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    parches = crearParches({ origen: 'https://sebasmube.github.io/apartamento-app/', carpeta: archivo('parches'), incluida: INCLUIDA, programa: app.getVersion(), traer: u => net.fetch(u, { cache: 'no-store' }) });
    protocol.handle('apto', async q => {
      const RAIZ = raiz(), r = path.resolve(RAIZ, '.' + decodeURIComponent(new URL(q.url).pathname));
      if (!r.startsWith(RAIZ + path.sep)) return new Response('', { status: 403 });
      const res = await net.fetch(pathToFileURL(r).href), tipo = { '.mjs': 'text/javascript', '.js': 'text/javascript' }[path.extname(r)];
      return tipo ? new Response(res.body, { headers: { 'content-type': tipo } }) : res;
    });
    const h = (c, f) => ipcMain.handle(c, (e, ...a) => { if (!e.senderFrame?.url.startsWith('apto://local/')) throw new Error('Origen no permitido'); return f(...a); });
    h('carpeta', () => leer('carpeta.json', null));
    h('elegir', async () => { const r = await dialog.showOpenDialog(ventana, { title: '¿En qué carpeta guardo tus facturas?', buttonLabel: 'Usar esta carpeta', properties: ['openDirectory', 'createDirectory'], defaultPath: leer('carpeta.json', null) || app.getPath('documents') });
      if (r.canceled) return null; poner('carpeta.json', r.filePaths[0]); return r.filePaths[0]; });
    h('guardar', async (rel, buf) => { const r = dentro(rel); if (!r) return false; await fsp.mkdir(path.dirname(r), { recursive: true }); await fsp.writeFile(r + '.tmp', Buffer.from(buf)); await fsp.rename(r + '.tmp', r); return true; });
    h('existe', rel => { const r = dentro(rel); return !!r && fs.existsSync(r); });
    h('abrir', async rel => { let r = dentro(rel); if (!r) return; if (!fs.existsSync(r)) { r = base(); await fsp.mkdir(r, { recursive: true }); } return shell.openPath(r); });
    h('secreto', v => { const f = archivo('conexion.bin'); if (v === undefined) return fs.existsSync(f) ? safeStorage.decryptString(fs.readFileSync(f)) : '';
      if (!v) return fs.rmSync(f, { force: true }); if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows no permite cifrar la clave en este equipo.'); fs.writeFileSync(f, safeStorage.encryptString(v)); });
    h('recordar', a => { poner('avisos.json', a); if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!a.activo, args: ['--oculta'] }); });
    h('buscarParche', () => parches.buscar());
    h('aplicarParche', async () => { if (!parches.aplicar()) return false; await ventana.webContents.session.clearCache(); setImmediate(() => ventana.webContents.reloadIgnoringCache()); return true; });
    h('abrioBien', () => parches.abrioBien());
    h('probar', () => notificar('Paga la cuota del apartamento', 'Así se verá la alerta los días 18 y 10.'));
    bandeja = new Tray(nativeImage.createFromPath(ICONO)); bandeja.setToolTip('Mi Apartamento'); bandeja.on('click', mostrar);
    bandeja.setContextMenu(Menu.buildFromTemplate([{ label: 'Abrir', click: mostrar }, { label: 'Salir', click: () => { saliendo = true; app.quit(); } }]));
    crear(process.argv.includes('--oculta'));
    if (process.env.APTO_PRUEBA) return autoprueba(process.env.APTO_PRUEBA); setTimeout(revisar, 15e3); setInterval(revisar, 30 * 6e4);
  });
}
