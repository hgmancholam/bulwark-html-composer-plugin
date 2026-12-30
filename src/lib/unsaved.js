// Changes not saved yet, kept in this browser: Bulwark lets a page be left
// without asking, so the editor offers them back the next time (FR-25).
const STORE = 'unsaved';
const KEEP_FOR = 30 * 24 * 60 * 60_000;

function run(mode, action) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('html-composer', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}

export const keepUnsaved = (key, doc) => run('readwrite', (store) => store.put({ doc, at: Date.now() }, key));
export const dropUnsaved = (key) => run('readwrite', (store) => store.delete(key));

/** The newest changes whose key starts like that, with their key. */
export async function findUnsaved(start) {
  let found;
  await run('readwrite', (store) => {
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      if (!cursor.result) return;
      const { key, value } = cursor.result;
      if (Date.now() - value.at > KEEP_FOR) cursor.result.delete();
      else if (key.startsWith(start) && !(found?.at > value.at)) found = { ...value, key };
      cursor.result.continue();
    };
    return cursor;
  });
  return found;
}
