/**
 * Keeps in the browser where the folders of a record are. Pages do not learn the path of a
 * folder, only a handle, which cannot be written into the record itself.
 */
const STORE = 'folders';

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('combine-video', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function use(mode, work) {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export const keepSource = (id, source) => use('readwrite', (store) => store.put(source, id));
export const forgetSource = (id) => use('readwrite', (store) => store.delete(id));

/** Undefined when the folder has to be chosen again. */
export const findSource = (id) => use('readonly', (store) => store.get(id)).catch(() => undefined);
