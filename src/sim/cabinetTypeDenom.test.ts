import { describe, expect, it } from 'vitest';
import { assignPatron, createMachine, tickMachine } from './machine';
import { getMealInkClass } from './meal';
import { spawnPatronToIdleMachine } from './patron';
import { SAVE_KEY, SAVE_VERSION, loadWorld } from './storage';
import type { SaveStorage } from './storage';
import {
  CABINET_TYPE_DEFS,
  completeCoinTest,
  createDefaultWorld,
  debugSetMachineDenom,
  debugSpawnTieredCrowd,
  ensureMachineTask30Fields,
  getCabinetBadgeText,
  getEffectiveDenom,
  getMachineCoinInPerSec,
  getMachineJackpotProfile,
  isDenomPreferredForTier,
  placeTile,
  runCoinTest,
  setMachineDenom,
} from './world';

function createMemoryStorage(initial?: Record<string, string>): SaveStorage {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}

describe('Task 38: separate cabinetType & denom', () => {
  it('migrates legacy modelId saves cleanly to cabinetType + denom without losing stats', () => {
    const base = createDefaultWorld();
    const legacyCab = {
      ...createMachine('cab-1', 4, 5, { modelId: 'high_limit' }),
      cabinetType: undefined,
      denom: undefined,
      maxBet: undefined,
      parHoldPct: 6.5,
      totalCoinIn: 1234,
      totalPayouts: 1100,
      totalRevenue: 134,
      metrics: {
        uptimeSec: 100,
        downtimeSec: 10,
        totalRevenue: 134,
        totalRepairCost: 20,
        faultCount: 2,
      },
      mealLog: [{ timestampSec: 5, initials: 'MV', role: 'lead_tech' as const, reason: 'REPAIR', note: 'Old entry' }],
    };

    const hydrated = ensureMachineTask30Fields(legacyCab);
    expect(hydrated.cabinetType).toBe('reel');
    expect(hydrated.denom).toBe(5);
    expect(hydrated.maxBet).toBe(CABINET_TYPE_DEFS.reel.defaultMaxBet);
    expect(hydrated.parHoldPct).toBe(6.5);
    expect(hydrated.totalCoinIn).toBe(1234);
    expect(hydrated.totalPayouts).toBe(1100);
    expect(hydrated.metrics?.faultCount).toBe(2);
    expect(hydrated.mealLog).toHaveLength(1);
    expect(getCabinetBadgeText(hydrated)).toBe('Reel • $5.00');

    // Also verify full loadWorld hydration path
    const legacyWorld = {
      ...base,
      machines: [
        legacyCab,
        { ...createMachine('cab-2', 5, 5, { modelId: 'penny' }), cabinetType: undefined, denom: undefined, maxBet: undefined },
      ],
    };
    const store = createMemoryStorage({
      [SAVE_KEY]: JSON.stringify({ version: SAVE_VERSION, savedAt: Date.now(), state: legacyWorld }),
    });
    const loaded = loadWorld(store)!;
    expect(loaded.machines[0].cabinetType).toBe('reel');
    expect(loaded.machines[0].denom).toBe(5);
    expect(loaded.machines[0].totalCoinIn).toBe(1234);
    expect(loaded.machines[1].cabinetType).toBe('video');
    expect(loaded.machines[1].denom).toBe(0.01);
  });

  it('flags NEEDS_COIN_TEST on denom change, sets Gaming seal when crossing $5, and scales coin-in/jackpot off denom × maxBet', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-3');
    expect(getEffectiveDenom(state.machines[cabIdx])).toBe(0.25);

    // Same-zone change ($0.25 -> $1) requires coin test, no Gaming seal crossing
    expect(setMachineDenom(state, 'cab-3', 1)).toBe(true);
    expect(state.machines[cabIdx].denom).toBe(1);
    expect(state.machines[cabIdx].needsCoinTest).toBe(true);
    expect(state.machines[cabIdx].coinTestReason).toBe('CONVERSION');
    expect(state.machines[cabIdx].denomGamingSealRequired).toBeFalsy();

    expect(runCoinTest(state, 'cab-3', lead.id)).toBe(true);
    expect(completeCoinTest(state, 'cab-3', lead, () => 0.99)).toBe(true);
    const meal = state.machines[cabIdx].mealLog.at(-1)!;
    expect(getMealInkClass(meal)).toBe('meal-ink-tech');
    expect(meal.note).toContain('DENOM 25¢ -> $1');

    // Crossing $5 threshold ($1 -> $5) also flags Gaming seal check
    expect(setMachineDenom(state, 'cab-3', 5)).toBe(true);
    expect(state.machines[cabIdx].denomGamingSealRequired).toBe(true);

    // Coin-in rate and jackpot threshold scale monotonically with denom × maxBet
    const penny = createMachine('m-1', 0, 0, { cabinetType: 'video', denom: 0.01, maxBet: 5 });
    const dollar = createMachine('m-2', 0, 0, { cabinetType: 'video', denom: 1, maxBet: 5 });
    const highLimit = createMachine('m-3', 0, 0, { cabinetType: 'video', denom: 25, maxBet: 5 });

    expect(getMachineCoinInPerSec(dollar)).toBeGreaterThan(getMachineCoinInPerSec(penny));
    expect(getMachineCoinInPerSec(highLimit)).toBeGreaterThan(getMachineCoinInPerSec(dollar));
    expect(getMachineJackpotProfile(highLimit).threshold).toBeGreaterThan(getMachineJackpotProfile(dollar).threshold);

    const spinLow = tickMachine(assignPatron(penny, 'p1'), 2.5, () => 0.99);
    const spinHigh = tickMachine(assignPatron(highLimit, 'p2'), 2.5, () => 0.99);
    expect(spinHigh.coinInEarned!).toBeGreaterThan(spinLow.coinInEarned! * 5);

    // Place cabinet with explicit split options
    state.cash = 10000;
    expect(placeTile(state, 9, 5, 'cabinet', { cabinetType: 'poker', denom: 1, facing: 'S' })).toBe(true);
    const placed = state.machines.find((m) => m.pos.x === 9 && m.pos.y === 5)!;
    expect(placed.cabinetType).toBe('poker');
    expect(placed.denom).toBe(1);
  });

  it('routes bronze–platinum guests by tier denom range regardless of cabinetType', () => {
    const state = createDefaultWorld();
    // Make every cabinet 'poker' so routing can ONLY match by denom
    state.machines = state.machines.map((m, i) => ({
      ...m,
      state: 'IDLE',
      cabinetType: 'poker',
      denom: i === 0 ? 0.05 : i === 1 ? 0.25 : i === 2 ? 1 : i === 3 ? 25 : 0.01,
      modelId: i === 3 ? 'high_limit' : 'video',
    }));

    expect(isDenomPreferredForTier('bronze', 0.05)).toBe(true);
    expect(isDenomPreferredForTier('bronze', 25)).toBe(false);
    expect(isDenomPreferredForTier('silver', 1)).toBe(true);
    expect(isDenomPreferredForTier('gold', 5)).toBe(true);
    expect(isDenomPreferredForTier('platinum', 25)).toBe(true);
    expect(isDenomPreferredForTier('platinum', 0.25)).toBe(false);

    const plat = spawnPatronToIdleMachine(state, 'p-plat', () => 0, 'platinum')!;
    const platCab = state.machines.find((m) => m.id === plat.targetMachineId)!;
    expect(getEffectiveDenom(platCab)).toBe(25);
    expect(platCab.cabinetType).toBe('poker');

    const gold = spawnPatronToIdleMachine(state, 'p-gold', () => 0, 'gold')!;
    const goldCab = state.machines.find((m) => m.id === gold.targetMachineId)!;
    expect(getEffectiveDenom(goldCab)).toBe(1);

    // Debug helpers
    const crowd = debugSpawnTieredCrowd(state, () => 0);
    expect(crowd.spawned).toBe(4);
    const dbgSwap = debugSetMachineDenom(state, 5, 'cab-2');
    expect(dbgSwap).toEqual({ id: 'cab-2', denom: 5 });
    expect(state.machines.find((m) => m.id === 'cab-2')?.needsCoinTest).toBe(true);
  });
});
