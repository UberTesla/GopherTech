import { describe, expect, it } from 'vitest';
import { PART_COSTS } from './techHelpers';
import {
  FLOOR_EVENT_DEFS,
  FLOOR_EVENT_TUNING,
  METRICS_TUNING,
  PARTS_TUNING,
  clearActiveFloorEvent,
  clearMetricsHistory,
  computeOpsKpis,
  createDefaultWorld,
  getActiveFloorEventModifiers,
  getActiveFloorEvents,
  getEffectiveDrinkCompBonus,
  getEffectiveGraceTimerMultiplier,
  getEffectivePartPriceMultiplier,
  getEffectiveStandardOrderEtaMultiplier,
  getEffectiveSurpriseAuditMultiplier,
  getPartOrderCost,
  getPowerFlickerCoinTestChance,
  getStatsSnapshot,
  maybeSampleMetrics,
  orderPart,
  rollShiftFloorEvent,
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

  it('supports multiple concurrent events, stacked modifiers, staggered expiry, and refresh', () => {
    const state = createDefaultWorld();
    triggerGlobalEvent(state, 'HEAT_WAVE', () => 0.5);
    triggerGlobalEvent(state, 'VIP_SURGE', () => 0.2);
    triggerGlobalEvent(state, 'PARTS_SURGE', () => 0.5);

    expect(getActiveFloorEvents(state).map((e) => e.id)).toEqual([
      'HEAT_WAVE',
      'VIP_SURGE',
      'PARTS_SURGE',
    ]);
    const snap = getStatsSnapshot(state);
    expect(snap.activeEvents).toHaveLength(3);
    expect(snap.activeEvent?.id).toBe('HEAT_WAVE');

    const mods = getActiveFloorEventModifiers(state);
    expect(mods.spawnRateMult).toBeCloseTo(
      FLOOR_EVENT_DEFS.HEAT_WAVE.spawnRateMult * FLOOR_EVENT_DEFS.VIP_SURGE.spawnRateMult,
    );
    expect(mods.partPriceMult).toBe(FLOOR_EVENT_DEFS.PARTS_SURGE.partPriceMult);
    expect(mods.drinkCompBonus).toBe(FLOOR_EVENT_DEFS.HEAT_WAVE.drinkCompBonus);

    // Re-triggering refreshes duration without adding duplicates
    tickGlobalEvent(state, 50);
    triggerGlobalEvent(state, 'HEAT_WAVE', () => 0.5);
    expect(getActiveFloorEvents(state)).toHaveLength(3);
    expect(getActiveFloorEvents(state).find((e) => e.id === 'HEAT_WAVE')?.remainingSec).toBe(
      FLOOR_EVENT_DEFS.HEAT_WAVE.durationSec,
    );

    // Clear a single event by id
    expect(clearActiveFloorEvent(state, 'VIP_SURGE')).toBe(true);
    expect(clearActiveFloorEvent(state, 'VIP_SURGE')).toBe(false);
    expect(getActiveFloorEvents(state).map((e) => e.id)).toEqual(['HEAT_WAVE', 'PARTS_SURGE']);

    // Staggered expiry: PARTS_SURGE (130s left) expires before refreshed HEAT_WAVE (150s left)
    expect(tickGlobalEvent(state, 130)).toBe(true);
    expect(getActiveFloorEvents(state).map((e) => e.id)).toEqual(['HEAT_WAVE']);

    // Clear all remaining
    expect(clearActiveFloorEvent(state)).toBe(true);
    expect(getActiveFloorEvents(state)).toHaveLength(0);
    expect(state.activeEvent).toBeUndefined();
    expect(state.activeEvents).toBeUndefined();
  });

  it('rolls distinct concurrent shift events up to maxConcurrentEvents', () => {
    const state = createDefaultWorld();
    triggerGlobalEvent(state, 'HEAT_WAVE', () => 0.5);
    const rolled = rollShiftFloorEvent(state, () => 0.01);
    expect(rolled).not.toBeNull();
    expect(rolled!.id).not.toBe('HEAT_WAVE');
    expect(getActiveFloorEvents(state)).toHaveLength(2);

    while (getActiveFloorEvents(state).length < FLOOR_EVENT_TUNING.maxConcurrentEvents) {
      const next = rollShiftFloorEvent(state, () => 0.01);
      expect(next).not.toBeNull();
    }
    expect(rollShiftFloorEvent(state, () => 0.01)).toBeNull();
  });

  it('stays backwards-compatible with legacy single activeEvent saves', () => {
    const state = createDefaultWorld();
    state.activeEvent = {
      id: 'AUDIT_WAVE',
      name: FLOOR_EVENT_DEFS.AUDIT_WAVE.name,
      remainingSec: 40,
      durationSec: FLOOR_EVENT_DEFS.AUDIT_WAVE.durationSec,
      summary: FLOOR_EVENT_DEFS.AUDIT_WAVE.summary,
    };
    state.activeEvents = undefined;

    expect(getActiveFloorEvents(state).map((e) => e.id)).toEqual(['AUDIT_WAVE']);
    expect(getEffectiveSurpriseAuditMultiplier(state)).toBe(
      FLOOR_EVENT_DEFS.AUDIT_WAVE.surpriseAuditMult,
    );
    expect(tickGlobalEvent(state, 40)).toBe(true);
    expect(state.activeEvent).toBeUndefined();
    expect(state.activeEvents).toBeUndefined();
  });
});

describe('Task 34: Operations metrics history & KPI math', () => {
  it('computes safe KPI ratios with zero denominators (no NaN)', () => {
    const state = createDefaultWorld();
    const kpis = computeOpsKpis(state);
    for (const val of Object.values(kpis)) {
      if (val !== null) {
        expect(Number.isFinite(val)).toBe(true);
        expect(Number.isNaN(val)).toBe(false);
      }
    }
    expect(kpis.coinTestPassRatePct).toBeNull();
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
