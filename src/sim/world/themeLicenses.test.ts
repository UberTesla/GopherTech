import { describe, expect, it } from 'vitest';
import { getEffectiveCabinetType } from '../cabinetConfig';
import { loadWorld, saveWorld } from '../storage';
import type { SaveStorage } from '../storage';
import { createDefaultWorld, placeTile } from '../world';
import {
  THEME_LICENSE_CONFIG,
  convertMachineTheme,
  createThemeLicense,
  getCompatibleThemesForCabinet,
  getLicenseInventorySummary,
  getThemeConversionQuote,
  isThemeCompatibleWithCabinet,
} from './themeLicenses';

function createMemoryStorage(): SaveStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('Task 64: theme licensing & persistent license inventory', () => {
  it('assigns valid compatible theme licenses to starter and newly purchased cabinets', () => {
    const state = createDefaultWorld();
    state.cash = 20_000;

    // Every starter cabinet has a valid compatible active license
    for (const m of state.machines) {
      const cabType = getEffectiveCabinetType(m);
      expect(m.themeId).toBeTruthy();
      expect(m.licenseId).toMatch(/^LIC-\d{4}$/);
      expect(isThemeCompatibleWithCabinet(m.themeId!, cabType)).toBe(true);
    }

    // New cabinet purchases assign random compatible licenses across all cabinet types
    const buyCases = [
      { x: 0, y: 0, cabinetType: 'reel' as const, denom: 0.25 as const, rng: () => 0.1 },
      { x: 1, y: 0, cabinetType: 'video' as const, denom: 0.25 as const, rng: () => 0.72 },
      { x: 2, y: 0, cabinetType: 'poker' as const, denom: 1 as const, rng: () => 0.5 },
    ];
    for (const c of buyCases) {
      expect(placeTile(state, c.x, c.y, 'cabinet', c)).toBe(true);
      const placed = state.machines.find((m) => m.pos.x === c.x && m.pos.y === c.y)!;
      expect(placed.themeId).toBeTruthy();
      expect(placed.licenseId).toMatch(/^LIC-\d{4}$/);
      expect(isThemeCompatibleWithCabinet(placed.themeId!, c.cabinetType)).toBe(true);
      const compat = getCompatibleThemesForCabinet(c.cabinetType);
      expect(compat.some((t) => t.id === placed.themeId && t.name === placed.themeName)).toBe(true);
    }

    // All active license IDs are strictly unique
    const ids = state.machines.map((m) => m.licenseId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('converts for free using an owned unused license and returns the old license to storage', () => {
    const state = createDefaultWorld();
    const videoCab = state.machines.find((m) => getEffectiveCabinetType(m) === 'video')!;
    const oldThemeId = videoCab.themeId!;
    const oldLicenseId = videoCab.licenseId!;
    const owned = createThemeLicense(state, 'bison_charge');
    state.licenseInventory = [owned];
    const startCash = state.cash;

    const quote = getThemeConversionQuote(state, videoCab.id, 'bison_charge');
    expect(quote.ok).toBe(true);
    expect(quote.usesOwnedLicense).toBe(true);
    expect(quote.cost).toBe(0);

    const res = convertMachineTheme(state, videoCab.id, 'bison_charge');
    expect(res.ok).toBe(true);
    expect(res.usedOwnedLicense).toBe(true);
    expect(res.costPaid).toBe(0);
    expect(state.cash).toBe(startCash);
    expect(videoCab.themeId).toBe('bison_charge');
    expect(videoCab.themeName).toBe('Bison Charge');
    expect(videoCab.licenseId).toBe(owned.licenseId);

    // Previous license returned to storage; owned license consumed
    expect(state.licenseInventory.length).toBe(1);
    expect(state.licenseInventory[0].licenseId).toBe(oldLicenseId);
    expect(state.licenseInventory[0].themeId).toBe(oldThemeId);
  });

  it('purchases an unowned compatible license, charges the fee, and returns the previous license to storage', () => {
    const state = createDefaultWorld();
    state.cash = 5_000;
    const videoCab = state.machines.find((m) => getEffectiveCabinetType(m) === 'video')!;
    const oldThemeId = videoCab.themeId!;
    const oldLicenseId = videoCab.licenseId!;
    const totalBefore = state.machines.length + (state.licenseInventory?.length ?? 0);

    const quote = getThemeConversionQuote(state, videoCab.id, 'orbital_horizon_hyperdrive');
    expect(quote.ok).toBe(true);
    expect(quote.usesOwnedLicense).toBe(false);
    expect(quote.cost).toBe(THEME_LICENSE_CONFIG.movieTieInPrice);

    const res = convertMachineTheme(state, videoCab.id, 'orbital_horizon_hyperdrive');
    expect(res.ok).toBe(true);
    expect(res.usedOwnedLicense).toBe(false);
    expect(res.costPaid).toBe(THEME_LICENSE_CONFIG.movieTieInPrice);
    expect(state.cash).toBe(5_000 - THEME_LICENSE_CONFIG.movieTieInPrice);
    expect(videoCab.themeId).toBe('orbital_horizon_hyperdrive');
    expect(videoCab.licenseId).toBe(res.activatedLicenseId);

    // Previous license is preserved in storage (never destroyed)
    expect(state.licenseInventory!.some((l) => l.licenseId === oldLicenseId && l.themeId === oldThemeId)).toBe(true);
    expect(state.machines.length + state.licenseInventory!.length).toBe(totalBefore + 1);
    const summary = getLicenseInventorySummary(state);
    expect(summary.some((g) => g.themeId === oldThemeId && g.count === 1)).toBe(true);
  });

  it('rejects incompatible cabinet/theme conversions and insufficient cash without mutating state', () => {
    const state = createDefaultWorld();
    state.cash = 50;
    const reelCab = state.machines.find((m) => getEffectiveCabinetType(m) === 'reel')!;
    const videoCab = state.machines.find((m) => getEffectiveCabinetType(m) === 'video')!;
    const pokerCab = state.machines.find((m) => getEffectiveCabinetType(m) === 'poker')!;
    const origReel = { themeId: reelCab.themeId, licenseId: reelCab.licenseId };

    // Video-only theme onto reel cabinet
    const badReel = convertMachineTheme(state, reelCab.id, 'bison_charge');
    expect(badReel.ok).toBe(false);
    expect(reelCab.themeId).toBe(origReel.themeId);
    expect(reelCab.licenseId).toBe(origReel.licenseId);

    // Reel-only theme onto video & poker cabinets
    expect(convertMachineTheme(state, videoCab.id, 'triple_blazing_7s').ok).toBe(false);
    expect(convertMachineTheme(state, pokerCab.id, 'triple_blazing_7s').ok).toBe(false);

    // Insufficient cash for unowned compatible theme
    const poor = convertMachineTheme(state, videoCab.id, 'bison_charge');
    expect(poor.ok).toBe(false);
    expect(state.cash).toBe(50);
    expect(state.licenseInventory).toEqual([]);
  });

  it('persists licenseInventory and active cabinet licenses across save/load round-trips', () => {
    const store = createMemoryStorage();
    const state = createDefaultWorld();
    state.cash = 5_000;
    const videoCab = state.machines.find((m) => getEffectiveCabinetType(m) === 'video')!;
    const prevLicenseId = videoCab.licenseId!;
    const res = convertMachineTheme(state, videoCab.id, 'bison_charge');
    expect(res.ok).toBe(true);

    expect(saveWorld(state, store)).toBe(true);
    const loaded = loadWorld(store);
    expect(loaded).not.toBeNull();
    const loadedCab = loaded!.machines.find((m) => m.id === videoCab.id)!;
    expect(loadedCab.themeId).toBe('bison_charge');
    expect(loadedCab.licenseId).toBe(res.activatedLicenseId);
    expect(loaded!.licenseInventory?.some((l) => l.licenseId === prevLicenseId)).toBe(true);
  });
});
