// Libreria dei brani: gli spartiti aperti restano salvati nel browser (IndexedDB) con
// le impostazioni di studio (sezione, velocità, mani) e lo storico degli esercizi.

const DB = 'piano-spartiti';
const STORE = 'brani';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB non disponibile')); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const st = t.objectStore(STORE);
    let out;
    const req = fn(st);
    if (req) req.onsuccess = () => { out = req.result; };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const libGet = (id) => run('readonly', (st) => st.get(id));
export const libPut = (rec) => run('readwrite', (st) => st.put(rec));
export const libDelete = (id) => run('readwrite', (st) => st.delete(id));
export async function libAll() {
  const all = (await run('readonly', (st) => st.getAll())) || [];
  return all.sort((a, b) => (b.opened || 0) - (a.opened || 0));
}

/** Identificativo stabile di uno spartito (impronta del contenuto). */
export function pieceId(content) {
  let h1 = 0x811c9dc5, h2 = 0;
  for (let i = 0; i < content.length; i++) {
    const c = content.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = (h2 * 31 + c) | 0;
  }
  return 'p' + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16) + content.length.toString(36);
}
