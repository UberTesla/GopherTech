import type { RadioClipCacheStats } from './radioClipCache';

export interface KokoroVoiceMemorySnapshot {
  readonly loadedCount: number;
  readonly loadedBytes: number;
  readonly estimated: boolean;
}

export interface KokoroModelStorageStat {
  readonly bytes: number;
  readonly entryCount: number;
  readonly estimated: boolean;
  readonly available: boolean;
}

export interface KokoroVoiceStorageStat {
  readonly loadedCount: number;
  readonly loadedBytes: number;
  readonly cachedCount: number;
  readonly cachedBytes: number;
  readonly estimated: boolean;
}

export interface ClipCacheBucketStat {
  readonly clipCount: number;
  readonly bytes: number;
  readonly maxBytes: number;
  readonly available?: boolean;
}

export interface LocalStorageStat {
  readonly keyCount: number;
  readonly bytes: number;
  readonly available: boolean;
}

export interface OriginStorageStat {
  readonly usage: number;
  readonly quota: number;
  readonly available: boolean;
}

export interface JsHeapStat {
  readonly used: number;
  readonly total: number;
  readonly limit: number;
  readonly available: boolean;
}

export interface AudioStorageTelemetry {
  readonly ramCache: ClipCacheBucketStat;
  readonly idbCache: ClipCacheBucketStat;
  readonly cacheHitRate: number;
  readonly l1Hits: number;
  readonly l2Hits: number;
  readonly misses: number;
  readonly kokoroModel: KokoroModelStorageStat;
  readonly kokoroVoices: KokoroVoiceStorageStat;
  readonly localStorage: LocalStorageStat;
  readonly originStorage: OriginStorageStat;
  readonly jsHeap: JsHeapStat;
}

export interface CollectStorageStatsOptions {
  readonly clipCacheStats: RadioClipCacheStats;
  readonly voiceMemory?: KokoroVoiceMemorySnapshot;
  readonly modelStatus?: 'off' | 'loading' | 'ready' | 'error';
  readonly modelDevice?: 'webgpu' | 'wasm';
  readonly cacheStorage?: CacheStorage | null;
  readonly localStore?: Pick<Storage, 'length' | 'key' | 'getItem'> | null;
  readonly storageManager?: { estimate?: () => Promise<{ usage?: number; quota?: number }> } | null;
  readonly performanceObj?: unknown;
}

interface ChromiumPerformanceMemory {
  readonly usedJSHeapSize: number;
  readonly totalJSHeapSize: number;
  readonly jsHeapSizeLimit: number;
}

const ESTIMATED_WASM_MODEL_BYTES = 86 * 1024 * 1024;
const ESTIMATED_WEBGPU_MODEL_BYTES = 326 * 1024 * 1024;
const ESTIMATED_VOICE_BIN_BYTES = 510 * 1024;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function measureLocalStorage(
  store?: Pick<Storage, 'length' | 'key' | 'getItem'> | null,
): LocalStorageStat {
  try {
    const target = store === undefined
      ? typeof globalThis !== 'undefined' && 'localStorage' in globalThis
        ? globalThis.localStorage
        : null
      : store;
    if (!target) {
      return { keyCount: 0, bytes: 0, available: false };
    }
    const count = target.length;
    let bytes = 0;
    for (let i = 0; i < count; i += 1) {
      const k = target.key(i);
      if (k === null) continue;
      const v = target.getItem(k) ?? '';
      bytes += (k.length + v.length) * 2;
    }
    return { keyCount: count, bytes, available: true };
  } catch {
    return { keyCount: 0, bytes: 0, available: false };
  }
}

export function readJsHeapStat(perf?: unknown): JsHeapStat {
  try {
    const source = perf === undefined
      ? typeof globalThis !== 'undefined' && 'performance' in globalThis
        ? globalThis.performance
        : null
      : perf;
    if (!source || typeof source !== 'object') {
      return { used: 0, total: 0, limit: 0, available: false };
    }
    const mem = (source as { memory?: Partial<ChromiumPerformanceMemory> }).memory;
    if (
      !mem ||
      typeof mem.usedJSHeapSize !== 'number' ||
      typeof mem.totalJSHeapSize !== 'number' ||
      typeof mem.jsHeapSizeLimit !== 'number' ||
      !Number.isFinite(mem.usedJSHeapSize)
    ) {
      return { used: 0, total: 0, limit: 0, available: false };
    }
    return {
      used: Math.max(0, mem.usedJSHeapSize),
      total: Math.max(0, mem.totalJSHeapSize),
      limit: Math.max(0, mem.jsHeapSizeLimit),
      available: true,
    };
  } catch {
    return { used: 0, total: 0, limit: 0, available: false };
  }
}

function isVoiceAssetUrl(url: string): boolean {
  return /voices\/|\.bin($|\?)/i.test(url);
}

function isKokoroAssetUrl(url: string, cacheName: string): boolean {
  return (
    /kokoro/i.test(url) ||
    /kokoro/i.test(cacheName) ||
    /transformers-cache/i.test(cacheName) ||
    /onnx-community\/kokoro/i.test(url)
  );
}

async function inspectKokoroCacheStorage(
  opts: CollectStorageStatsOptions,
): Promise<{
  readonly model: KokoroModelStorageStat;
  readonly cachedVoiceCount: number;
  readonly cachedVoiceBytes: number;
  readonly voicesEstimated: boolean;
}> {
  const defaultModelEstimate =
    opts.modelDevice === 'webgpu' ? ESTIMATED_WEBGPU_MODEL_BYTES : ESTIMATED_WASM_MODEL_BYTES;
  const cacheStorage = opts.cacheStorage === undefined
    ? typeof globalThis !== 'undefined' && 'caches' in globalThis
      ? globalThis.caches
      : null
    : opts.cacheStorage;

  if (!cacheStorage || typeof cacheStorage.keys !== 'function') {
    if (opts.modelStatus === 'ready') {
      return {
        model: { bytes: defaultModelEstimate, entryCount: 1, estimated: true, available: false },
        cachedVoiceCount: 0,
        cachedVoiceBytes: 0,
        voicesEstimated: true,
      };
    }
    return {
      model: { bytes: 0, entryCount: 0, estimated: true, available: false },
      cachedVoiceCount: 0,
      cachedVoiceBytes: 0,
      voicesEstimated: true,
    };
  }

  let modelBytes = 0;
  let modelEntries = 0;
  let modelEstimated = false;
  let opaqueOnnxSeen = false;
  let voiceCount = 0;
  let voiceBytes = 0;
  let voicesEstimated = false;

  try {
    const cacheNames = await cacheStorage.keys();
    for (const cacheName of cacheNames) {
      const cache = await cacheStorage.open(cacheName);
      const requests = await cache.keys();
      for (const req of requests) {
        const url = req.url || '';
        if (!isKokoroAssetUrl(url, cacheName)) continue;
        const isVoice = isVoiceAssetUrl(url);
        const res = await cache.match(req);
        if (!res) continue;

        let entryBytes: number | null = null;
        if (res.type === 'opaque' || res.status === 0) {
          entryBytes = null;
        } else {
          const contentLen = res.headers?.get?.('content-length');
          if (contentLen) {
            const parsed = Number.parseInt(contentLen, 10);
            if (Number.isFinite(parsed) && parsed > 0) {
              entryBytes = parsed;
            }
          }
          if (entryBytes === null && typeof res.blob === 'function') {
            try {
              const blob = await res.blob();
              if (Number.isFinite(blob.size) && blob.size > 0) {
                entryBytes = blob.size;
              }
            } catch {
              entryBytes = null;
            }
          }
        }

        if (isVoice) {
          voiceCount += 1;
          if (entryBytes !== null) {
            voiceBytes += entryBytes;
          } else {
            voiceBytes += ESTIMATED_VOICE_BIN_BYTES;
            voicesEstimated = true;
          }
        } else {
          modelEntries += 1;
          if (entryBytes !== null) {
            modelBytes += entryBytes;
          } else {
            modelEstimated = true;
            if (/\.onnx($|\?)/i.test(url)) {
              opaqueOnnxSeen = true;
            }
          }
        }
      }
    }

    if (opaqueOnnxSeen) {
      modelBytes += defaultModelEstimate;
      modelEstimated = true;
    } else if (modelEntries > 0 && modelBytes === 0 && modelEstimated) {
      modelBytes = defaultModelEstimate;
    } else if (modelEntries === 0 && opts.modelStatus === 'ready') {
      modelBytes = defaultModelEstimate;
      modelEntries = 1;
      modelEstimated = true;
    }

    return {
      model: {
        bytes: modelBytes,
        entryCount: modelEntries,
        estimated: modelEstimated,
        available: true,
      },
      cachedVoiceCount: voiceCount,
      cachedVoiceBytes: voiceBytes,
      voicesEstimated,
    };
  } catch {
    return {
      model: {
        bytes: opts.modelStatus === 'ready' ? defaultModelEstimate : 0,
        entryCount: opts.modelStatus === 'ready' ? 1 : 0,
        estimated: true,
        available: false,
      },
      cachedVoiceCount: 0,
      cachedVoiceBytes: 0,
      voicesEstimated: true,
    };
  }
}

export async function collectAudioStorageTelemetry(
  opts: CollectStorageStatsOptions,
): Promise<AudioStorageTelemetry> {
  const c = opts.clipCacheStats;
  const totalLookups = c.l1Hits + c.l2Hits + c.misses;
  const cacheHitRate = totalLookups > 0 ? (c.l1Hits + c.l2Hits) / totalLookups : 0;

  const [cacheInfo, originStorage] = await Promise.all([
    inspectKokoroCacheStorage(opts),
    (async (): Promise<OriginStorageStat> => {
      try {
        const manager = opts.storageManager === undefined
          ? typeof navigator !== 'undefined' && 'storage' in navigator
            ? navigator.storage
            : null
          : opts.storageManager;
        if (!manager || typeof manager.estimate !== 'function') {
          return { usage: 0, quota: 0, available: false };
        }
        const est = await manager.estimate();
        return {
          usage: typeof est.usage === 'number' && Number.isFinite(est.usage) ? est.usage : 0,
          quota: typeof est.quota === 'number' && Number.isFinite(est.quota) ? est.quota : 0,
          available: true,
        };
      } catch {
        return { usage: 0, quota: 0, available: false };
      }
    })(),
  ]);

  const vm = opts.voiceMemory ?? { loadedCount: 0, loadedBytes: 0, estimated: true };

  return {
    ramCache: {
      clipCount: c.ramClipCount,
      bytes: c.ramBytes,
      maxBytes: c.ramMaxBytes,
      available: true,
    },
    idbCache: {
      clipCount: c.idbClipCount,
      bytes: c.idbBytes,
      maxBytes: c.idbMaxBytes,
      available: c.idbAvailable,
    },
    cacheHitRate,
    l1Hits: c.l1Hits,
    l2Hits: c.l2Hits,
    misses: c.misses,
    kokoroModel: cacheInfo.model,
    kokoroVoices: {
      loadedCount: vm.loadedCount,
      loadedBytes: vm.loadedBytes,
      cachedCount: cacheInfo.cachedVoiceCount,
      cachedBytes: cacheInfo.cachedVoiceBytes,
      estimated: vm.estimated || cacheInfo.voicesEstimated,
    },
    localStorage: measureLocalStorage(opts.localStore),
    originStorage,
    jsHeap: readJsHeapStat(opts.performanceObj),
  };
}
