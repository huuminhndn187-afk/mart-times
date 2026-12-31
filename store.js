// Ảnh nằm trong IndexedDB của điện thoại: "meta" cho danh sách, "files" cho tệp gốc.
let dbp;
const open = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('mart-times', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('files'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { dbp = null; no(r.error); };
}));
const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function write(fn) {
  const tx = (await open()).transaction(['meta', 'files'], 'readwrite');
  const done = new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(tx.error); });
  fn(tx.objectStore('meta'), tx.objectStore('files'));
  return done;
}
export const addPhoto = (meta, buf) => write((m, f) => { m.put(meta); f.put(buf, meta.id); });
export const removePhotos = (ids) => write((m, f) => ids.forEach((id) => { m.delete(id); f.delete(id); }));
export const listPhotos = async () => (await req((await open()).transaction('meta').objectStore('meta').getAll())).sort((a, b) => b.ts - a.ts);
export const getFile = async (id) => req((await open()).transaction('files').objectStore('files').get(id));
