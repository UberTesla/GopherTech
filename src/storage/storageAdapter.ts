import type { SaveStorage } from '../sim/storage';

export function createMemoryStorage(): SaveStorage {
  const store = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };
}

export function createBrowserStorageAdapter(): SaveStorage {
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
    try {
      const ls = globalThis.localStorage;
      if (!ls) return createMemoryStorage();
      ls.getItem('__storage_probe__');
      return {
        getItem: (key: string): string | null => ls.getItem(key),
        setItem: (key: string, value: string): void => ls.setItem(key, value),
        removeItem: (key: string): void => ls.removeItem(key),
      };
    } catch {
      return createMemoryStorage();
    }
  }
  return createMemoryStorage();
}

let browserStorage: SaveStorage | null = null;

export function getBrowserStorage(): SaveStorage {
  if (!browserStorage) {
    browserStorage = createBrowserStorageAdapter();
  }
  return browserStorage;
}
