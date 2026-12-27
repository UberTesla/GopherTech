import { describe, expect, it } from 'vitest';
import type { RadioClipCacheStats } from './radioClipCache';
import {
  collectAudioStorageTelemetry,
  formatBytes,
  measureLocalStorage,
  readJsHeapStat,
} from './storageStats';

function makeMockLocalStorage(entries: Readonly<Record<string, string>>): Pick<Storage, 'length' | 'key' | 'getItem'> {
  const keys = Object.keys(entries);
  return {
    get length(): number {
      return keys.length;
    },
    key: (index: number) => keys[index] ?? null,
    getItem: (key: string) => (Object.hasOwn(entries, key) ? entries[key] : null),
  };
}

interface MockCacheEntry {
  readonly url: string;
  readonly type?: ResponseType;
  readonly status?: number;
  readonly contentLength?: string;
  readonly blobSize?: number;
}

function makeMockCacheStorage(cachesMap: Readonly<Record<string, readonly MockCacheEntry[]>>): CacheStorage {
  const names = Object.keys(cachesMap);
  return {
    keys: async () => names,
    open: async (name: string) => {
      const entries = cachesMap[name] ?? [];
      return {
        keys: async () => entries.map((e) => ({ url: e.url })),
        match: async (req: { url: string }) => {
          const hit = entries.find((e) => e.url === req.url);
          if (!hit) return undefined;
          return {
            type: hit.type ?? 'basic',
            status: hit.status ?? 200,
            headers: {
              get: (h: string) =>
                h.toLowerCase() === 'content-length' ? hit.contentLength ?? null : null,
            },
            blob: async () => ({ size: hit.blobSize ?? 0 }),
          };
        },
      };
    },
  } as unknown as CacheStorage;
}

const SAMPLE_CLIP_STATS: RadioClipCacheStats = {
  l1Hits: 6,
  l2Hits: 2,
  misses: 2,
  ramClipCount: 4,
  ramBytes: 96 * 1024,
  ramMaxBytes: 48 * 1024 * 1024,
  idbClipCount: 10,
  idbBytes: 240 * 1024,
  idbMaxBytes: 128 * 1024 * 1024,
  idbAvailable: true,
};

describe('storageStats formatting & telemetry aggregation', () => {
  it('formats byte counts cleanly across B, KB, MB, GB, and invalid inputs', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe('2.50 GB');
  });

  it('measures exact UTF-16 localStorage bytes and degrades safely when unavailable', () => {
    const store = makeMockLocalStorage({ abc: '12345', k: 'v' });
    // ('abc' + '12345') = 8 chars; ('k' + 'v') = 2 chars; total = 10 chars * 2 bytes = 20 bytes.
    expect(measureLocalStorage(store)).toEqual({
      keyCount: 2,
      bytes: 20,
      available: true,
    });
    expect(measureLocalStorage(null)).toEqual({
      keyCount: 0,
      bytes: 0,
      available: false,
    });
    expect(
      measureLocalStorage({
        length: 1,
        key: () => {
          throw new Error('denied');
        },
        getItem: () => null,
      }),
    ).toEqual({
      keyCount: 0,
      bytes: 0,
      available: false,
    });
  });

  it('reads Chromium performance.memory safely and handles unsupported environments', () => {
    expect(
      readJsHeapStat({
        memory: {
          usedJSHeapSize: 12 * 1024 * 1024,
          totalJSHeapSize: 24 * 1024 * 1024,
          jsHeapSizeLimit: 2048 * 1024 * 1024,
        },
      }),
    ).toEqual({
      used: 12 * 1024 * 1024,
      total: 24 * 1024 * 1024,
      limit: 2048 * 1024 * 1024,
      available: true,
    });
    expect(readJsHeapStat({})).toEqual({ used: 0, total: 0, limit: 0, available: false });
    expect(readJsHeapStat(null)).toEqual({ used: 0, total: 0, limit: 0, available: false });
  });

  it('aggregates measured and opaque Cache API entries (including opaque .onnx beside tokenizer.json) plus fallbacks', async () => {
    const cacheStorage = makeMockCacheStorage({
      'transformers-cache': [
        {
          url: 'https://cdn.example/onnx-community/Kokoro-82M-v1.0-ONNX/tokenizer.json',
          contentLength: '1000',
        },
        {
          url: 'https://cdn.example/onnx-community/Kokoro-82M-v1.0-ONNX/onnx/model_quantized.onnx',
          type: 'opaque',
          status: 0,
        },
        {
          url: 'https://cdn.example/onnx-community/Kokoro-82M-v1.0-ONNX/voices/af_heart.bin',
          blobSize: 500000,
        },
        {
          url: 'https://cdn.example/onnx-community/Kokoro-82M-v1.0-ONNX/voices/am_michael.bin',
          type: 'opaque',
          status: 0,
        },
      ],
    });

    const tel = await collectAudioStorageTelemetry({
      clipCacheStats: SAMPLE_CLIP_STATS,
      voiceMemory: { loadedCount: 2, loadedBytes: 1020 * 1024, estimated: true },
      modelStatus: 'ready',
      modelDevice: 'wasm',
      cacheStorage,
      localStore: makeMockLocalStorage({ save: 'abcd' }),
      storageManager: {
        estimate: async () => ({ usage: 90 * 1024 * 1024, quota: 1024 * 1024 * 1024 }),
      },
      performanceObj: {
        memory: {
          usedJSHeapSize: 1000,
          totalJSHeapSize: 2000,
          jsHeapSizeLimit: 4000,
        },
      },
    });

    expect(tel.cacheHitRate).toBeCloseTo(0.8, 5);
    expect(tel.ramCache.bytes).toBe(96 * 1024);
    expect(tel.idbCache.clipCount).toBe(10);
    expect(tel.kokoroModel.available).toBe(true);
    expect(tel.kokoroModel.estimated).toBe(true);
    expect(tel.kokoroModel.entryCount).toBe(2);
    expect(tel.kokoroModel.bytes).toBeGreaterThan(86 * 1024 * 1024);
    expect(tel.kokoroVoices.loadedCount).toBe(2);
    expect(tel.kokoroVoices.cachedCount).toBe(2);
    expect(tel.kokoroVoices.cachedBytes).toBeGreaterThan(500000);
    expect(tel.kokoroVoices.estimated).toBe(true);
    expect(tel.localStorage).toEqual({ keyCount: 1, bytes: 16, available: true });
    expect(tel.originStorage).toEqual({
      usage: 90 * 1024 * 1024,
      quota: 1024 * 1024 * 1024,
      available: true,
    });
    expect(tel.jsHeap.available).toBe(true);

    // Graceful degradation when all browser APIs are absent
    const fallback = await collectAudioStorageTelemetry({
      clipCacheStats: { ...SAMPLE_CLIP_STATS, l1Hits: 0, l2Hits: 0, misses: 0, idbAvailable: false },
      modelStatus: 'off',
      cacheStorage: null,
      localStore: null,
      storageManager: null,
      performanceObj: null,
    });
    expect(fallback.cacheHitRate).toBe(0);
    expect(fallback.idbCache.available).toBe(false);
    expect(fallback.kokoroModel.available).toBe(false);
    expect(fallback.kokoroModel.estimated).toBe(true);
    expect(fallback.localStorage.available).toBe(false);
    expect(fallback.originStorage.available).toBe(false);
    expect(fallback.jsHeap.available).toBe(false);
  });
});
