const STORAGE_KEY_PREFIX = 'secure-store:';

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

async function withStorage<T>(fn: (storage: Storage) => T): Promise<T | null> {
  const storage = getStorage();
  if (!storage) return null;
  try {
    return fn(storage);
  } catch {
    return null;
  }
}

function resolveKey(key: string) {
  return `${STORAGE_KEY_PREFIX}${key}`;
}

export async function getItemAsync(key: string) {
  const value = await withStorage((storage) => storage.getItem(resolveKey(key)));
  return value ?? null;
}

export async function setItemAsync(key: string, value: string) {
  await withStorage((storage) => storage.setItem(resolveKey(key), value));
}

export async function deleteItemAsync(key: string) {
  await withStorage((storage) => storage.removeItem(resolveKey(key)));
}

/* no default export */
