// Everything is saved in this browser only (IndexedDB). Nothing is sent anywhere.
const DB = 'construction-platform', VER = 1;

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : out);
    t.onerror = () => rej(t.error);
  });
}

export const listProjects = async () =>
  (await tx('projects', 'readonly', s => s.getAll())).map(p => ({ id: p.id, name: p.name, created: p.created }))
    .sort((a, b) => (a.created < b.created ? 1 : -1));
export const getProject = id => tx('projects', 'readonly', s => s.get(id));
export const saveProject = p => tx('projects', 'readwrite', s => s.put(p));
export const deleteProject = async id => {
  const files = await tx('files', 'readonly', s => s.getAll());
  await tx('files', 'readwrite', s => files.filter(f => f.projectId === id).forEach(f => s.delete(f.id)));
  return tx('projects', 'readwrite', s => s.delete(id));
};
export const saveFile = f => tx('files', 'readwrite', s => s.put(f));
export const getFile = id => tx('files', 'readonly', s => s.get(id));
export const deleteFile = id => tx('files', 'readwrite', s => s.delete(id));
export const filesOf = async projectId => (await tx('files', 'readonly', s => s.getAll())).filter(f => f.projectId === projectId);

export const uid = (p = 'x') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Shrink a photo before saving, so the browser storage does not fill up.
export function shrinkImage(file, max = 1000) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      res(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}
