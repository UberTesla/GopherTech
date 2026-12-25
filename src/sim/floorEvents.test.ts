import { describe, expect, it } from 'vitest';
import { PART_COSTS } from './techHelpers';
import {
  FLOOR_EVENT_DEFS,
  METRICS_TUNING,
  PARTS_TUNING,
  clearActiveFloorEvent,
  clearMetricsHistory,
  computeOpsKpis,
  createDefaultWorld,
  getActiveFloorEventModifiers,
  getEffectiveDrinkCompBonus,
  getEffectiveGraceTimerMultiplier,
  getEffectivePartPriceMultiplier,
  getEffectiveStandardOrderEtaMultiplier,
  getEffectiveSurpriseAuditMultiplier,
  getPartOrderCost,
  getPowerFlickerCoinTestChance,
  maybeSampleMetrics,
  orderPart,
  sampleMetricsSnapshot,
  seedSampleMetricsHistory,
  tickGlobalEvent,
  transitionToShift,
  triggerGlobalEvent,
} from './world';

describe('Task 34: Global floor events', () => {
  it('applies each event modifier and reverts cleanly when remainingSec hits 0', () => {
    const state = createDefaultWorld();

    // Neutral by default
    expect(getEffectivePartPriceMultiplier(state)).toBe(1);
    expect(getEffectiveStandardOrderEtaMultiplier(state)).toBe(1);
    expect(getEffectiveGraceTimerMultiplier(state)).toBe(1);
    expect(getEffectiveSurpriseAuditMultiplier(state)).toBe(1);
    expect(getEffectiveDrinkCompBonus(state)).toBe(0);
    expect(getPowerFlickerCoinTestChance(state)).toBe(0);

    // POWER_FLICKER tilts 2–4 cabinets and elevates coin test chance
    const flicker = triggerGlobalEvent(state, 'POWER_FLICKER', () => 0.25);
    expect(flicker.id).toBe('POWER_FLICKER');
    expect(getPowerFlickerCoinTestChance(state)).toBeGreaterThan(0);
    expect(state.machines.filter((m) => m.state === 'FAULTED').length).toBeGreaterThanOrEqual(2);
    expect(tickGlobalEvent(state, flicker.durationSec)).toBe(true);
    expect(state.activeEvent).toBeUndefined();
    expect(getPowerFlickerCoinTestChance(state)).toBe(0);

    // HEAT_WAVE boosts traffic, impatience, and drink comp happiness
    const heat = triggerGlobalEvent(state, 'HEAT_WAVE', () => 0.5);
    expect(getActiveFloorEventModifiers(state).spawnRateMult).toBeGreaterThan(1);
    expect(getActiveFloorEventModifiers(state).impatienceMult).toBeGreaterThan(1);
    expect(getEffectiveDrinkCompBonus(state)).toBeGreaterThan(0);
    tickGlobalEvent(state, heat.durationSec);
    expect(getActiveFloorEventModifiers(state).spawnRateMult).toBe(1);
    expect(getEffectiveDrinkCompBonus(state)).toBe(0);

    // VIP_SURGE boosts coin-in, jackpot odds, and spawns VIPs
    const beforePatrons = state.patrons.length;
    const vip = triggerGlobalEvent(state, 'VIP_SURGE', () => 0.2);
    expect(state.patrons.length).toBeGreaterThan(beforePatrons);
    expect(getActiveFloorEventModifiers(state).coinInMult).toBeGreaterThan(1);
    expect(getActiveFloorEventModifiers(state).jackpotChanceMult).toBeGreaterThan(1);
    clearActiveFloorEvent(state);
    expect(getActiveFloorEventModifiers(state).coinInMult).toBe(1);
    expect(vip.id).toBe('VIP_SURGE');

    // AUDIT_WAVE elevates surprise audit odds & tightens grace timer
    const audit = triggerGlobalEvent(state, 'AUDIT_WAVE', () => 0.5);
    expect(getEffectiveSurpriseAuditMultiplier(state)).toBeGreaterThan(1);
    expect(getEffectiveGraceTimerMultiplier(state)).toBeLessThan(1);
    tickGlobalEvent(state, audit.durationSec);
    expect(getEffectiveSurpriseAuditMultiplier(state)).toBe(1);
    expect(getEffectiveGraceTimerMultiplier(state)).toBe(1);
  });

  it('PARTS_SURGE raises vendor prices and Standard ETA without mutating base definitions', () => {
    const state = createDefaultWorld();
    state.cash = 10_000;
    const baseButtonCost = PART_COSTS.BUTTON_PACK;
    const baseStdEta = PARTS_TUNING.standardEtaSec;

    const surge = triggerGlobalEvent(state, 'PARTS_SURGE', () => 0.5);
    expect(getEffectivePartPriceMultiplier(state)).toBe(FLOOR_EVENT_DEFS.PARTS_SURGE.partPriceMult);
    expect(getEffectiveStandardOrderEtaMultiplier(state)).toBe(
      FLOOR_EVENT_DEFS.PARTS_SURGE.standardOrderEtaMult,
    );

    const expectedSurgedCost = getPartOrderCost(
      'BUTTON_PACK',
      1,
      false,
      FLOOR_EVENT_DEFS.PARTS_SURGE.partPriceMult,
    );
    const order = orderPart(state, 'BUTTON_PACK', 1, false);
    expect(order).not.toBeNull();
    expect(order!.cost).toBe(expectedSurgedCost);
    expect(order!.etaSec).toBeGreaterThan(baseStdEta);
    expect(state.cash).toBe(10_000 - expectedSurgedCost);

    // Base configs remain immutable
    expect(PART_COSTS.BUTTON_PACK).toBe(baseButtonCost);
    expect(PARTS_TUNING.standardEtaSec).toBe(baseStdEta);

    // Cleans up cleanly after duration expires
    tickGlobalEvent(state, surge.durationSec);
    expect(getEffectivePartPriceMultiplier(state)).toBe(1);
    expect(getEffectiveStandardOrderEtaMultiplier(state)).toBe(1);
  });
});

describe('Task 34: Operations metrics history & KPI math', () => {
  it('computes safe KPI ratios with zero denominators (no NaN)', () => {
    const state = createDefaultWorld();
    const kpis = computeOpsKpis(state);
    for (const val of Object.values(kpis)) {
      expect(Number.isFinite(val)).toBe(true);
      expect(Number.isNaN(val)).toBe(false);
    }
    expect(kpis.avgMttrSec).toBe(0);
    expect(kpis.clubConversionPct).toBe(0);
    expect(kpis.compLeakagePct).toBe(0);
    expect(kpis.breakageRatePct).toBe(0);
  });

  it('samples at interval & shift transition, respects ring-buffer cap, and seeds/clears cleanly', () => {
    const state = createDefaultWorld();
    expect(maybeSampleMetrics(state)).not.toBeNull();
    expect(state.metricsHistory).toHaveLength(1);

    // Before 20s interval -> skipped
    state.elapsedSec += METRICS_TUNING.sampleIntervalSec - 5;
    expect(maybeSampleMetrics(state)).toBeNull();
    expect(state.metricsHistory).toHaveLength(1);

    // At 20s interval -> sampled
    state.elapsedSec += 5;
    expect(maybeSampleMetrics(state)).not.toBeNull();
    expect(state.metricsHistory).toHaveLength(2);

    // Shift transition always records a snapshot
    transitionToShift(state, 'swing');
    expect(state.metricsHistory).toHaveLength(3);

    // Ring buffer caps at maxHistoryEntries
    for (let i = 0; i < METRICS_TUNING.maxHistoryEntries + 15; i += 1) {
      state.elapsedSec += 1;
      sampleMetricsSnapshot(state);
    }
    expect(state.metricsHistory).toHaveLength(METRICS_TUNING.maxHistoryEntries);

    // Seed & clear helpers
    const seeded = seedSampleMetricsHistory(state, 40);
    expect(seeded).toHaveLength(40);
    expect(state.metricsHistory).toHaveLength(40);
    const seededKpis = computeOpsKpis(state);
    expect(seededKpis.avgMttrSec).toBeGreaterThan(0);

    clearMetricsHistory(state);
    expect(state.metricsHistory).toEqual([]);
  });
});
