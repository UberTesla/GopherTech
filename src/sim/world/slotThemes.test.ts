import { describe, expect, it } from 'vitest';
import { ALL_RADIO_LOCATION_CLAUSES, resolveFaultClauseId, resolveLocationClauseId } from '../../audio/radioClauses';
import {
  MOVIE_TIE_IN_THEMES,
  SLOT_THEME_CATALOG,
  getThemeEntryByName,
  getThemesByCategory,
} from './slotThemes';

describe('expanded slot theme catalog and movie tie-ins', () => {
  it('registers 25 unique standard themes (5 per category) plus 5 movie tie-in themes', () => {
    expect(SLOT_THEME_CATALOG.length).toBe(30);
    expect(new Set(SLOT_THEME_CATALOG.map((t) => t.id)).size).toBe(30);
    expect(new Set(SLOT_THEME_CATALOG.map((t) => t.name)).size).toBe(30);

    expect(getThemesByCategory('western_stampede').map((t) => t.name)).toEqual([
      'Bison Charge',
      'Thunder Canyon',
      'Gold Rush Mustang',
      'Silver Wolf',
      'Timberline Express',
    ]);
    expect(getThemesByCategory('asian_prosperity').map((t) => t.name)).toEqual([
      'Imperial Jade',
      '88 Golden Lanterns',
      'Crimson Koi',
      'Dynasty Gong',
      'Lotus Fortune',
    ]);
    expect(getThemesByCategory('classic_stepper').map((t) => t.name)).toEqual([
      'Triple Blazing 7s',
      'Double Diamond Deluxe',
      'Red White & Sevens',
      'Cherry Bar Classic',
      'Jackpot Junction',
    ]);
    expect(getThemesByCategory('egyptian_mythology').map((t) => t.name)).toEqual([
      "Pharaoh's Vault",
      'Sun of Luxor',
      "Valkyrie's Ascent",
      "Kraken's Deep",
      'Emerald Idol',
    ]);
    expect(getThemesByCategory('high_limit_lounge').map((t) => t.name)).toEqual([
      'Black Velvet 7s',
      'Crown Reserve',
      'Pinball Gold',
      'Top Dollar Deluxe',
      'Midnight Sovereign',
    ]);
  });

  it('includes movieTieIn and subgenre metadata for all 5 targeted movie tie-in entries', () => {
    expect(MOVIE_TIE_IN_THEMES.length).toBe(5);
    expect(MOVIE_TIE_IN_THEMES.map((t) => [t.name, t.movieTieIn])).toEqual([
      ['Orbital Horizon: Hyperdrive', 'Orbital Horizon'],
      ['Iron Convoy: Nitro Reels', 'Iron Convoy 4'],
      ['Neon Arcade: High Score', 'Neon Arcade'],
      ['Trench Titan: Rampage', 'Trench Titan'],
      ['The Mint Job: Vault Breaker', 'The Mint Job'],
    ]);
    for (const entry of MOVIE_TIE_IN_THEMES) {
      expect(entry.movieTieIn).toBeTruthy();
      expect(entry.subgenre).toBeTruthy();
      expect(getThemeEntryByName(entry.name)?.movieTieIn).toBe(entry.movieTieIn);
    }
  });

  it('wires every expanded theme and CASHBOX_FULL into radio clauses', () => {
    const locIds = new Set(ALL_RADIO_LOCATION_CLAUSES.map((c) => c.id));
    for (const entry of SLOT_THEME_CATALOG) {
      const id = resolveLocationClauseId(entry.name);
      expect(id).not.toBe('loc_the_floor');
      expect(locIds.has(id)).toBe(true);
    }
    expect(resolveFaultClauseId('CASHBOX_FULL')).toBe('flt_cashbox_full');
  });
});
