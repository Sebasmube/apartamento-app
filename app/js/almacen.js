// Guardado local (IndexedDB): funciona sin internet en iPhone y Windows.
let db;
const abrir = () => db ??= new Promise((ok, mal) => {
  const r = indexedDB.open('apartamento', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('archivos'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
});
const op = async (tienda, modo, f) => {
  const d = await abrir();
  return new Promise((ok, mal) => { const tx = d.transaction(tienda, modo), r = f(tx.objectStore(tienda));
    tx.oncomplete = () => ok(r?.result); tx.onerror = tx.onabort = () => mal(tx.error); });
};
export const leer = k => op('kv', 'readonly', s => s.get(k));
export const poner = (k, v) => op('kv', 'readwrite', s => s.put(v, k));
export const leerArchivo = id => op('archivos', 'readonly', s => s.get(id));
export const ponerArchivo = (id, buf) => op('archivos', 'readwrite', s => s.put(buf, id));
export const quitarArchivo = id => op('archivos', 'readwrite', s => s.delete(id));
export const borrarTodo = async () => { await op('kv', 'readwrite', s => s.clear()); await op('archivos', 'readwrite', s => s.clear()); };
