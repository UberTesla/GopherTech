import { describe, expect, it } from 'vitest';
import {
  SAVE_BACKUP_FORMAT,
  SAVE_BACKUP_SCHEMA_VERSION,
  buildSaveFilename,
  parseSaveBackup,
  prepareStoragePayloadForVariant,
  serializeSaveBackup,
} from './saveTransfer';
import { SAVE_KEY, SAVE_VERSION, loadWorld, saveWorld } from './storage';
import type { SaveStorage } from './storage';
import { createDefaultWorld } from './world';

function createMemoryStorage(): SaveStorage & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Task 50: Save Export & Import (JSON Backup)', () => {
  it('round-trips serializeSaveBackup -> parseSaveBackup with no variantMismatch', () => {
    const store = createMemoryStorage();
    const state = createDefaultWorld();
    saveWorld(state, store, 'base');
    const savedEnvelope = JSON.parse(store.map.get(SAVE_KEY)!) as Record<string, unknown>;

    const exported = serializeSaveBackup(savedEnvelope, {
      variant: 'base',
      saveKey: SAVE_KEY,
      exportedAt: '2026-12-27T08:00:00.000Z',
    });
    const rawEnvelope = JSON.parse(exported) as Record<string, unknown>;
    expect(rawEnvelope.format).toBe(SAVE_BACKUP_FORMAT);
    expect(rawEnvelope.schemaVersion).toBe(SAVE_BACKUP_SCHEMA_VERSION);
    expect(rawEnvelope.variant).toBe('base');

    const parsed = parseSaveBackup(exported, 'base');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.wasLegacyRaw).toBe(false);
    expect(parsed.variantMismatch).toBeUndefined();
    expect(parsed.state).toEqual(savedEnvelope);
  });

  it('rejects malformed JSON, primitives, null, arrays, empty objects, and unknown formats', () => {
    expect(parseSaveBackup('{not json', 'base').ok).toBe(false);
    expect(parseSaveBackup('"hello"', 'base').ok).toBe(false);
    expect(parseSaveBackup('42', 'base').ok).toBe(false);
    expect(parseSaveBackup('true', 'base').ok).toBe(false);
    expect(parseSaveBackup('null', 'base').ok).toBe(false);
    expect(parseSaveBackup('[1,2,3]', 'base').ok).toBe(false);
    expect(parseSaveBackup('{}', 'base').ok).toBe(false);
    expect(parseSaveBackup(JSON.stringify({ cash: 1000 }), 'base').ok).toBe(false);
    expect(
      parseSaveBackup(
        JSON.stringify({ format: 'other-game', state: { cash: 100, machines: [], techs: [] } }),
        'base',
      ).ok,
    ).toBe(false);
  });

  it('accepts a valid raw legacy save object with wasLegacyRaw: true', () => {
    const legacy = { cash: 5000, machines: [], techs: [], elapsedSec: 12 };
    const parsed = parseSaveBackup(JSON.stringify(legacy), 'base');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.wasLegacyRaw).toBe(true);
    expect(parsed.variantMismatch).toBeUndefined();
    expect(parsed.state).toEqual(legacy);
  });

  it('reports variantMismatch when importing a backup from a different variant', () => {
    const exported = serializeSaveBackup(
      { cash: 9000, machines: [], techs: [] },
      { variant: 'arcade', saveKey: `${SAVE_KEY}__arcade` },
    );
    const parsed = parseSaveBackup(exported, 'base');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.wasLegacyRaw).toBe(false);
    expect(parsed.variantMismatch).toEqual({ from: 'arcade', to: 'base' });
  });

  it('buildSaveFilename returns a clean UTC date-stamped JSON filename', () => {
    const date = new Date('2026-12-27T15:30:00Z');
    expect(buildSaveFilename('base', date)).toBe('slot-tech-sim-base-2026-12-27.json');
    expect(buildSaveFilename(' Arcade/Test ', date)).toBe('slot-tech-sim-arcade-test-2026-12-27.json');
  });

  it('prepareStoragePayloadForVariant hydrates cleanly via loadWorld', () => {
    const store = createMemoryStorage();
    const state = createDefaultWorld();
    saveWorld(state, store, 'base');
    const savedEnvelope = JSON.parse(store.map.get(SAVE_KEY)!) as Record<string, unknown>;

    const exported = serializeSaveBackup(savedEnvelope, { variant: 'base', saveKey: SAVE_KEY });
    const parsed = parseSaveBackup(exported, 'arcade');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const payload = prepareStoragePayloadForVariant(parsed.state, 'arcade', SAVE_VERSION, 123456);
    const targetStore = createMemoryStorage();
    targetStore.setItem(`${SAVE_KEY}__arcade`, JSON.stringify(payload));
    const loaded = loadWorld(targetStore, 'arcade');
    expect(loaded).not.toBeNull();
    expect(loaded?.variant).toBe('arcade');
    expect(loaded?.machines.length).toBe(state.machines.length);
  });
});
