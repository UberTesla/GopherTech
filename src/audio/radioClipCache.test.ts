import { describe, expect, it } from 'vitest';
import {
  createRadioClipCache,
  decodeInt16ToFloat32,
  encodeFloat32ToInt16,
  makeRadioClipCacheKey,
} from './radioClipCache';

describe('radioClipCache Int16 PCM encoding & L1 LRU cache', () => {
  it('encodes Float32 PCM to half-size Int16, clamps outliers, and round-trips within tolerance', () => {
    const src = new Float32Array([-2.0, -1.0, -0.5, -0.1234, 0, 0.25, 0.7891, 1.0, 2.5, Number.NaN]);
    const encoded = encodeFloat32ToInt16(src);
    expect(encoded).toBeInstanceOf(Int16Array);
    expect(encoded.byteLength).toBe(src.byteLength / 2);

    const decoded = decodeInt16ToFloat32(encoded);
    expect(decoded.length).toBe(src.length);

    const tol = 1 / 32767 + 1e-6;
    expect(decoded[0]).toBeCloseTo(-1, 5);
    expect(decoded[8]).toBeCloseTo(1, 5);
    expect(decoded[9]).toBe(0);
    for (let i = 1; i <= 7; i += 1) {
      expect(Math.abs(decoded[i] - src[i])).toBeLessThanOrEqual(tol);
    }
  });

  it('builds normalized cache keys including voiceId, speed, optional model/trim, and collapsed text', () => {
    expect(makeRadioClipCacheKey('af_heart', 1.0234, '  Copy,   Dragon Link.  ')).toBe(
      'af_heart|1.02|Copy, Dragon Link.',
    );
    expect(
      makeRadioClipCacheKey('am_michael', 1.0, 'Go ahead.', {
        modelId: 'kokoro-v1',
        trailingThresholdDb: -26.4,
      }),
    ).toBe('am_michael|1.00|m:kokoro-v1|trim:-26|Go ahead.');
  });

  it('tracks hits/misses, performs LRU eviction, clears cleanly, and degrades to L1-only without IndexedDB', async () => {
    // 20 bytes holds two 5-sample Int16 clips (10 bytes each).
    const cache = createRadioClipCache({ ramMaxBytes: 20, disableIdb: true });
    expect(cache.getStats().idbAvailable).toBe(false);

    const clipA = { samples: new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5]), sampleRate: 24000 };
    const clipB = { samples: new Float32Array([-0.1, -0.2, -0.3, -0.4, -0.5]), sampleRate: 24000 };
    const clipC = { samples: new Float32Array([0.5, 0.4, 0.3, 0.2, 0.1]), sampleRate: 24000 };

    expect(await cache.get('a')).toBeNull();
    expect(cache.getStats().misses).toBe(1);

    await cache.set('a', clipA);
    await cache.set('b', clipB);
    expect(cache.hasInRam('a')).toBe(true);
    expect(cache.hasCached('a')).toBe(true);
    expect(cache.getStats().ramClipCount).toBe(2);
    expect(cache.getStats().ramBytes).toBe(20);

    // Touch 'a' so 'b' becomes the least-recently-used entry.
    const hitA = await cache.get('a');
    expect(hitA).not.toBeNull();
    expect(hitA?.sampleRate).toBe(24000);
    expect(cache.getStats().l1Hits).toBe(1);

    // Insert 'c': should evict 'b' while keeping 'a' and 'c'.
    await cache.set('c', clipC);
    expect(cache.hasInRam('a')).toBe(true);
    expect(cache.hasInRam('b')).toBe(false);
    expect(cache.hasInRam('c')).toBe(true);
    expect(cache.getStats().ramClipCount).toBe(2);
    expect(cache.getStats().ramBytes).toBe(20);

    // Default headless construction without disableIdb also degrades safely when indexedDB is absent.
    if (typeof indexedDB === 'undefined') {
      const autoCache = createRadioClipCache({ ramMaxBytes: 1024 });
      expect(autoCache.getStats().idbAvailable).toBe(false);
      await autoCache.set('x', clipA);
      expect(await autoCache.get('x')).not.toBeNull();
    }

    await cache.clear();
    expect(cache.getStats()).toMatchObject({
      l1Hits: 0,
      l2Hits: 0,
      misses: 0,
      ramClipCount: 0,
      ramBytes: 0,
      idbClipCount: 0,
      idbBytes: 0,
    });
    expect(cache.hasCached('a')).toBe(false);
  });
});
