const DB_NAME = 'HamaMiniStudioDB';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_META = 'meta';

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  return dbPromise;
}

export async function saveProject(project) {
  const db = await openDB();
  const payload = {
    ...project,
    updatedAt: Date.now()
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).put(payload);
    tx.oncomplete = () => resolve(payload);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllProjects() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).getAll();
    req.onsuccess = () => {
      const list = (req.result || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteProject(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function savePersonalStock(idSet) {
  const db = await openDB();
  const values = Array.from(idSet);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key: 'personalStock', values });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadPersonalStock() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get('personalStock');
    req.onsuccess = () => resolve(req.result?.values || null);
    req.onerror = () => reject(req.error);
  });
}

export async function buildBackupJSON() {
  const projects = await getAllProjects();
  const stock = await loadPersonalStock();

  const serializedProjects = projects.map((p) => ({
    ...p,
    grid: Array.from(p.grid || [])
  }));

  return JSON.stringify(
    {
      app: 'HamaMiniStudio',
      version: 1,
      exportedAt: new Date().toISOString(),
      personalStock: stock,
      projects: serializedProjects
    },
    null,
    2
  );
}

export async function restoreBackupJSON(text) {
  const parsed = JSON.parse(text);
  if (!parsed || !Array.isArray(parsed.projects)) {
    throw new Error('Archivo de respaldo no válido.');
  }

  for (const item of parsed.projects) {
    const restored = {
      ...item,
      grid: new Uint8Array(item.grid || [])
    };
    await saveProject(restored);
  }

  if (Array.isArray(parsed.personalStock)) {
    await savePersonalStock(new Set(parsed.personalStock));
  }

  return parsed.projects.length;
}