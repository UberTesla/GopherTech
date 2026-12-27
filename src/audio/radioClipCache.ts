export const DEFAULT_RAM_CACHE_MAX_BYTES = 48 * 1024 * 1024;
export const DEFAULT_IDB_CACHE_MAX_BYTES = 128 * 1024 * 1024;
export const RADIO_CLIP_CACHE_DB_NAME = 'slot-tech-sim-radio-cache';

const IDB_STORE_NAME = 'clips';
const IDB_VERSION = 1;

export interface RadioClipCacheInput {
  readonly samples: Float32Array | Int16Array;
  readonly sampleRate: number;
}

export interface RadioClipCacheValue {
  readonly samples: Float32Array;
  readonly sampleRate: number;
}

export interface RadioClipCacheStats {
  readonly l1Hits: number;
  readonly l2Hits: number;
  readonly misses: number;
  readonly ramClipCount: number;
  readonly ramBytes: number;
  readonly ramMaxBytes: number;
  readonly idbClipCount: number;
  readonly idbBytes: number;
  readonly idbMaxBytes: number;
  readonly idbAvailable: boolean;
}

export interface RadioClipCacheOptions {
  readonly ramMaxBytes?: number;
  readonly idbMaxBytes?: number;
  readonly dbName?: string;
  readonly disableIdb?: boolean;
}

export interface RadioClipCache {
  get(key: string): Promise<RadioClipCacheValue | null>;
  set(key: string, entry: RadioClipCacheInput): Promise<void>;
  hasInRam(key: string): boolean;
  hasCached(key: string): boolean;
  clear(): Promise<void>;
  getStats(): RadioClipCacheStats;
  syncIdbStats(): Promise<RadioClipCacheStats>;
  onChange(cb: (stats: RadioClipCacheStats) => void): () => void;
}

interface RamClipEntry {
  readonly pcm: Int16Array;
  readonly sampleRate: number;
  readonly byteLength: number;
}

interface IdbClipRecord {
  readonly key: string;
  readonly sampleRate: number;
  readonly pcm: ArrayBuffer;
  readonly byteLength: number;
  readonly lastUsedAt: number;
}

export function encodeFloat32ToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const raw = samples[i];
    const clamped = Math.max(-1, Math.min(1, Number.isFinite(raw) ? raw : 0));
    out[i] = Math.max(-32768, Math.min(32767, Math.round(clamped * 32767)));
  }
  return out;
}

export function decodeInt16ToFloat32(pcm: Int16Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) {
    out[i] = Math.max(-1, Math.min(1, pcm[i] / 32767));
  }
  return out;
}

export function makeRadioClipCacheKey(
  voiceId: string,
  speed: number,
  text: string,
  extra?: { readonly modelId?: string; readonly trailingThresholdDb?: number },
): string {
  const normalizedText = text.trim().replace(/\s+/g, ' ');
  const speedTag = Number.isFinite(speed) ? speed.toFixed(2) : '1.00';
  const modelTag = extra?.modelId ? `|m:${extra.modelId}` : '';
  const trimTag =
    typeof extra?.trailingThresholdDb === 'number' && Number.isFinite(extra.trailingThresholdDb)
      ? `|trim:${Math.round(extra.trailingThresholdDb)}`
      : '';
  return `${voiceId}|${speedTag}${modelTag}${trimTag}|${normalizedText}`;
}

function toOwnedInt16(samples: Float32Array | Int16Array): Int16Array {
  if (samples instanceof Int16Array) {
    const copy = new Int16Array(samples.length);
    copy.set(samples);
    return copy;
  }
  return encodeFloat32ToInt16(samples);
}

function toOwnedArrayBuffer(pcm: Int16Array): ArrayBuffer {
  const buf = new ArrayBuffer(pcm.byteLength);
  new Int16Array(buf).set(pcm);
  return buf;
}

export function createRadioClipCache(opts: RadioClipCacheOptions = {}): RadioClipCache {
  const ramMaxBytes = Math.max(0, Math.floor(opts.ramMaxBytes ?? DEFAULT_RAM_CACHE_MAX_BYTES));
  const idbMaxBytes = Math.max(0, Math.floor(opts.idbMaxBytes ?? DEFAULT_IDB_CACHE_MAX_BYTES));
  const dbName = opts.dbName ?? RADIO_CLIP_CACHE_DB_NAME;

  const l1 = new Map<string, RamClipEntry>();
  const knownIdbKeys = new Set<string>();
  const listeners = new Set<(stats: RadioClipCacheStats) => void>();

  let ramBytes = 0;
  let l1Hits = 0;
  let l2Hits = 0;
  let misses = 0;
  let idbClipCount = 0;
  let idbBytes = 0;
  let idbAvailable = !opts.disableIdb && typeof indexedDB !== 'undefined';
  let dbPromise: Promise<IDBDatabase | null> | null = null;

  function getStats(): RadioClipCacheStats {
    return {
      l1Hits,
      l2Hits,
      misses,
      ramClipCount: l1.size,
      ramBytes,
      ramMaxBytes,
      idbClipCount,
      idbBytes,
      idbMaxBytes,
      idbAvailable,
    };
  }

  function notify(): void {
    const snap = getStats();
    for (const cb of listeners) {
      try {
        cb(snap);
      } catch {
        // Ignore listener errors.
      }
    }
  }

  function insertL1(key: string, pcm: Int16Array, sampleRate: number): void {
    const prev = l1.get(key);
    if (prev) {
      ramBytes = Math.max(0, ramBytes - prev.byteLength);
      l1.delete(key);
    }
    const byteLength = pcm.byteLength;
    if (byteLength > ramMaxBytes) {
      return;
    }
    while (l1.size > 0 && ramBytes + byteLength > ramMaxBytes) {
      const oldestKey = l1.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = l1.get(oldestKey);
      l1.delete(oldestKey);
      if (oldest) {
        ramBytes = Math.max(0, ramBytes - oldest.byteLength);
      }
    }
    l1.set(key, { pcm, sampleRate, byteLength });
    ramBytes += byteLength;
  }

  function markIdbUnavailable(): void {
    idbAvailable = false;
    dbPromise = null;
  }

  function openDb(): Promise<IDBDatabase | null> {
    if (!idbAvailable) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(dbName, IDB_VERSION);
        req.onupgradeneeded = () => {
          try {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
              const store = db.createObjectStore(IDB_STORE_NAME, { keyPath: 'key' });
              store.createIndex('by_lastUsedAt', 'lastUsedAt', { unique: false });
            }
          } catch {
            markIdbUnavailable();
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try {
              db.close();
            } catch {
              // Ignore close errors.
            }
            dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          markIdbUnavailable();
          resolve(null);
        };
        req.onblocked = () => {
          resolve(null);
        };
      } catch {
        markIdbUnavailable();
        resolve(null);
      }
    });
    return dbPromise;
  }

  function recomputeAndEvictIdb(db: IDBDatabase): Promise<void> {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          try {
            const records = (Array.isArray(req.result) ? req.result : []) as IdbClipRecord[];
            records.sort((a, b) => (a.lastUsedAt ?? 0) - (b.lastUsedAt ?? 0));
            let totalBytes = 0;
            for (const rec of records) {
              totalBytes += typeof rec.byteLength === 'number' && Number.isFinite(rec.byteLength)
                ? rec.byteLength
                : rec.pcm instanceof ArrayBuffer
                  ? rec.pcm.byteLength
                  : 0;
            }
            let remainingCount = records.length;
            let idx = 0;
            while (idx < records.length && totalBytes > idbMaxBytes) {
              const victim = records[idx];
              idx += 1;
              const vBytes = typeof victim.byteLength === 'number' && Number.isFinite(victim.byteLength)
                ? victim.byteLength
                : victim.pcm instanceof ArrayBuffer
                  ? victim.pcm.byteLength
                  : 0;
              store.delete(victim.key);
              totalBytes = Math.max(0, totalBytes - vBytes);
              remainingCount = Math.max(0, remainingCount - 1);
            }
            idbClipCount = remainingCount;
            idbBytes = totalBytes;
            knownIdbKeys.clear();
            for (let j = idx; j < records.length; j += 1) {
              if (typeof records[j].key === 'string') {
                knownIdbKeys.add(records[j].key);
              }
            }
          } catch {
            // Keep existing counters on parse issue.
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          markIdbUnavailable();
          resolve();
        };
        tx.onabort = () => resolve();
      } catch {
        markIdbUnavailable();
        resolve();
      }
    });
  }

  function getFromIdb(key: string): Promise<IdbClipRecord | null> {
    return openDb().then((db) => {
      if (!db) return null;
      return new Promise<IdbClipRecord | null>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readonly');
          const store = tx.objectStore(IDB_STORE_NAME);
          const req = store.get(key);
          req.onsuccess = () => {
            const val = req.result as IdbClipRecord | undefined;
            if (val && val.pcm instanceof ArrayBuffer && typeof val.sampleRate === 'number') {
              resolve(val);
            } else {
              resolve(null);
            }
          };
          req.onerror = () => resolve(null);
        } catch {
          markIdbUnavailable();
          resolve(null);
        }
      });
    });
  }

  function touchIdbTimestamp(key: string, nowMs: number): void {
    void openDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => {
          const existing = req.result as IdbClipRecord | undefined;
          if (!existing) return;
          try {
            store.put({ ...existing, lastUsedAt: nowMs });
          } catch {
            markIdbUnavailable();
          }
        };
      } catch {
        markIdbUnavailable();
      }
    });
  }

  function putInIdb(record: IdbClipRecord): Promise<void> {
    if (!idbAvailable || record.byteLength > idbMaxBytes) return Promise.resolve();
    return openDb().then((db) => {
      if (!db) return;
      return new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
          const store = tx.objectStore(IDB_STORE_NAME);
          store.put(record);
          knownIdbKeys.add(record.key);
          tx.oncomplete = () => {
            void recomputeAndEvictIdb(db).then(() => {
              notify();
              resolve();
            });
          };
          tx.onerror = () => {
            markIdbUnavailable();
            resolve();
          };
          tx.onabort = () => resolve();
        } catch {
          markIdbUnavailable();
          resolve();
        }
      });
    });
  }

  async function syncIdbStats(): Promise<RadioClipCacheStats> {
    const db = await openDb();
    if (!db) return getStats();
    const prevCount = idbClipCount;
    const prevBytes = idbBytes;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readonly');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          const records = (Array.isArray(req.result) ? req.result : []) as IdbClipRecord[];
          let bytes = 0;
          knownIdbKeys.clear();
          for (const rec of records) {
            if (typeof rec.key === 'string') {
              knownIdbKeys.add(rec.key);
            }
            bytes += typeof rec.byteLength === 'number' && Number.isFinite(rec.byteLength)
              ? rec.byteLength
              : rec.pcm instanceof ArrayBuffer
                ? rec.pcm.byteLength
                : 0;
          }
          idbClipCount = records.length;
          idbBytes = bytes;
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        markIdbUnavailable();
        resolve();
      }
    });
    if (idbClipCount !== prevCount || idbBytes !== prevBytes) {
      notify();
    }
    return getStats();
  }

  async function get(key: string): Promise<RadioClipCacheValue | null> {
    const hit = l1.get(key);
    if (hit) {
      // Refresh insertion order for LRU.
      l1.delete(key);
      l1.set(key, hit);
      l1Hits += 1;
      notify();
      return {
        samples: decodeInt16ToFloat32(hit.pcm),
        sampleRate: hit.sampleRate,
      };
    }

    if (idbAvailable) {
      const idbHit = await getFromIdb(key);
      if (idbHit) {
        const pcm = new Int16Array(idbHit.pcm.slice(0));
        insertL1(key, pcm, idbHit.sampleRate);
        touchIdbTimestamp(key, Date.now());
        l2Hits += 1;
        notify();
        return {
          samples: decodeInt16ToFloat32(pcm),
          sampleRate: idbHit.sampleRate,
        };
      }
    }

    misses += 1;
    notify();
    return null;
  }

  async function set(key: string, entry: RadioClipCacheInput): Promise<void> {
    const sampleRate =
      Number.isFinite(entry.sampleRate) && entry.sampleRate > 0 ? entry.sampleRate : 24000;
    const pcm = toOwnedInt16(entry.samples);
    insertL1(key, pcm, sampleRate);
    notify();

    if (idbAvailable && pcm.byteLength <= idbMaxBytes) {
      await putInIdb({
        key,
        sampleRate,
        pcm: toOwnedArrayBuffer(pcm),
        byteLength: pcm.byteLength,
        lastUsedAt: Date.now(),
      });
    }
  }

  function hasInRam(key: string): boolean {
    return l1.has(key);
  }

  function hasCached(key: string): boolean {
    return l1.has(key) || knownIdbKeys.has(key);
  }

  async function clear(): Promise<void> {
    l1.clear();
    knownIdbKeys.clear();
    ramBytes = 0;
    l1Hits = 0;
    l2Hits = 0;
    misses = 0;
    idbClipCount = 0;
    idbBytes = 0;

    if (idbAvailable) {
      const db = await openDb();
      if (db) {
        await new Promise<void>((resolve) => {
          try {
            const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
            tx.objectStore(IDB_STORE_NAME).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => {
              markIdbUnavailable();
              resolve();
            };
            tx.onabort = () => resolve();
          } catch {
            markIdbUnavailable();
            resolve();
          }
        });
      }
    }
    notify();
  }

  function onChange(cb: (stats: RadioClipCacheStats) => void): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }

  return {
    get,
    set,
    hasInRam,
    hasCached,
    clear,
    getStats,
    syncIdbStats,
    onChange,
  };
}

export const radioClipCache: RadioClipCache = createRadioClipCache();
