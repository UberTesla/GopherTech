import { describe, expect, it } from 'vitest';
import { SAVE_KEY, SAVE_VERSION, loadWorld, saveWorld } from './storage';
import type { SaveStorage } from './storage';
import {
  AVAILABLE_VARIANTS,
  DEFAULT_VARIANT,
  getVariantSaveKey,
  isArcadeEnabled,
  isTerrariumEnabled,
  resolveVariantFromUrl,
} from './variant';
import { createDefaultWorld } from './worldSetup';

function createMemoryStorage(): SaveStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('variant router & save isolation', () => {
  const all = ['base', 'arcade', 'terrarium', 'hybrid'] as const;

  it('prefers ?mode= case-insensitively and respects available list', () => {
    expect(resolveVariantFromUrl('?mode=arcade', '/terrarium/', all, 'base')).toBe('arcade');
    expect(resolveVariantFromUrl('?MODE=TERRARIUM', '/', all, 'base')).toBe('terrarium');
    expect(resolveVariantFromUrl('?foo=1&mode=Hybrid', '/base/', all, 'base')).toBe('hybrid');
    expect(resolveVariantFromUrl('?mode=arcade', '/', ['base'], 'base')).toBe('base');
    expect(resolveVariantFromUrl('?mode=unknown', '/arcade/', all, 'base')).toBe('base');
  });

  it('resolves path segments with/without trailing slashes, repo prefixes, and index.html', () => {
    expect(resolveVariantFromUrl('', '/arcade', all, 'base')).toBe('arcade');
    expect(resolveVariantFromUrl('', '/arcade/', all, 'base')).toBe('arcade');
    expect(resolveVariantFromUrl('', '/slot-tech-sim/terrarium/', all, 'base')).toBe('terrarium');
    expect(resolveVariantFromUrl('', '/hybrid/index.html', all, 'base')).toBe('hybrid');
    expect(resolveVariantFromUrl('', '/gophertech/base/index.html/', all, 'base')).toBe('base');
    expect(resolveVariantFromUrl('', '/gophertech/unknown/', all, 'base')).toBe('base');
    expect(resolveVariantFromUrl('', '/arcade/', ['base'], 'base')).toBe('base');
  });

  it('enables terrarium by default alongside base for A/B testing', () => {
    expect(DEFAULT_VARIANT).toBe('terrarium');
    expect(AVAILABLE_VARIANTS).toEqual(['base', 'terrarium']);
    expect(resolveVariantFromUrl('', '/terrarium/')).toBe('terrarium');
    expect(resolveVariantFromUrl('?mode=base', '/terrarium/')).toBe('base');
  });

  it('keeps base save key unchanged and isolates all non-base variants', () => {
    expect(getVariantSaveKey(SAVE_KEY, 'base')).toBe(SAVE_KEY);
    expect(getVariantSaveKey(SAVE_KEY, 'arcade')).toBe(`${SAVE_KEY}__arcade`);
    expect(getVariantSaveKey(SAVE_KEY, 'terrarium')).toBe(`${SAVE_KEY}__terrarium`);
    expect(getVariantSaveKey(SAVE_KEY, 'hybrid')).toBe(`${SAVE_KEY}__hybrid`);
  });

  it('computes feature flags accurately', () => {
    expect(isArcadeEnabled('base')).toBe(false);
    expect(isArcadeEnabled('arcade')).toBe(true);
    expect(isArcadeEnabled('terrarium')).toBe(false);
    expect(isArcadeEnabled('hybrid')).toBe(true);

    expect(isTerrariumEnabled('base')).toBe(false);
    expect(isTerrariumEnabled('arcade')).toBe(false);
    expect(isTerrariumEnabled('terrarium')).toBe(true);
    expect(isTerrariumEnabled('hybrid')).toBe(true);
  });

  it('hydrates legacy saves without variant or paState and isolates variant saves', () => {
    const store = createMemoryStorage();
    const legacyState = createDefaultWorld();
    delete legacyState.variant;
    delete legacyState.paState;
    store.setItem(
      SAVE_KEY,
      JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: legacyState }),
    );

    const loadedBase = loadWorld(store, 'base');
    expect(loadedBase).not.toBeNull();
    expect(loadedBase?.variant).toBe('base');
    expect(loadedBase?.paState).toBeUndefined();

    const arcadeState = createDefaultWorld();
    arcadeState.cash = 99999;
    arcadeState.variant = 'arcade';
    expect(saveWorld(arcadeState, store, 'arcade')).toBe(true);

    expect(loadWorld(store, 'arcade')?.cash).toBe(99999);
    expect(loadWorld(store, 'base')?.cash).toBe(legacyState.cash);
  });
});
