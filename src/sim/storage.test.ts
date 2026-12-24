import { describe, expect, it } from 'vitest';
import { SAVE_KEY, SAVE_VERSION, clearSave, loadWorld, saveWorld } from './storage';
import type { SaveStorage } from './storage';
import { createDefaultWorld, hireTech, orderPart, tickWorld } from './world';

function createMemoryStorage(throwOnSet = false): SaveStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      if (throwOnSet) throw new Error('QuotaExceededError');
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('localStorage save/load persistence', () => {
  it('saves a versioned envelope with transient events stripped and restores state accurately', () => {
    const store = createMemoryStorage();
    const state = createDefaultWorld();
    state.cash = 8420;
    state.reputation = 91;
    state.events.push({ id: 'ev-1', x: 4, y: 5, text: '+$15', kind: 'cash' });
    hireTech(state, 'Casey', 'bench_tech');
    orderPart(state, 'POWER_SUPPLY', 1, true);
    tickWorld(state, 0.2, () => 0.99);

    const eventsBeforeSave = state.events.length;
    expect(eventsBeforeSave).toBeGreaterThan(0);

    expect(saveWorld(state, store)).toBe(true);
    // Does not mutate live state.events
    expect(state.events.length).toBe(eventsBeforeSave);

    const raw = store.data.get(SAVE_KEY);
    expect(raw).toBeDefined();
    const parsed = JSON.parse(raw!);
    expect(parsed.version).toBe(SAVE_VERSION);
    expect(typeof parsed.savedAt).toBe('number');
    expect(parsed.state.events).toEqual([]);

    const loaded = loadWorld(store);
    expect(loaded).not.toBeNull();
    expect(loaded!.cash).toBeCloseTo(state.cash, 5);
    expect(loaded!.reputation).toBe(91);
    expect(loaded!.techs.length).toBe(state.techs.length);
    expect(loaded!.partOrders.length).toBe(1);
    expect(loaded!.events).toEqual([]);
  });

  it('returns null on missing, corrupted, version-mismatched, or invalid saves', () => {
    const store = createMemoryStorage();
    expect(loadWorld(store)).toBeNull();

    store.data.set(SAVE_KEY, '{not valid json');
    expect(loadWorld(store)).toBeNull();

    const state = createDefaultWorld();
    store.data.set(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION + 1, savedAt: 1, state }));
    expect(loadWorld(store)).toBeNull();

    const brokenState = { ...createDefaultWorld(), partsInventory: {} };
    store.data.set(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: brokenState }));
    expect(loadWorld(store)).toBeNull();
  });

  it('handles storage quota errors gracefully and clears saves', () => {
    const failingStore = createMemoryStorage(true);
    expect(saveWorld(createDefaultWorld(), failingStore)).toBe(false);

    const store = createMemoryStorage();
    expect(saveWorld(createDefaultWorld(), store)).toBe(true);
    expect(store.data.has(SAVE_KEY)).toBe(true);
    clearSave(store);
    expect(store.data.has(SAVE_KEY)).toBe(false);
    expect(loadWorld(store)).toBeNull();
  });
});
