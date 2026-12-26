import { describe, expect, it } from 'vitest';
import { kickGuestFromMachine, moveStaffToTile } from './guests';
import { triggerFault } from './machine';
import { setFloorPolicy } from './policies';
import { transitionToShift } from './shifts';
import {
  TERRARIUM_TUNING,
  acknowledgeCheckInDigest,
  computeCheckInDigest,
  detectFloorBottlenecks,
  ensureTerrariumState,
  onTerrariumShiftRollover,
  recordManualIntervention,
  recordTerrariumAutoRepair,
  recordTerrariumFine,
  simulateNextShift,
  startStressTest,
  tickTerrariumLoop,
} from './terrariumLoop';
import { createDefaultWorld } from './worldSetup';

function makeTerrariumWorld() {
  const state = createDefaultWorld();
  state.variant = 'terrarium';
  return state;
}

describe('terrariumLoop', () => {
  it('gates off all terrarium mutations when variant is base', () => {
    const state = createDefaultWorld();
    state.variant = 'base';
    recordManualIntervention(state, 'test');
    onTerrariumShiftRollover(state);
    expect(state.terrarium).toBeUndefined();
    expect(startStressTest(state)).toBe(false);
    const res = simulateNextShift(state, () => {});
    expect(res.stoppedReason).toBe('inactive');
  });

  it('tracks hands-off shift streaks, preserves on policies, and resets on babysitting', () => {
    const state = makeTerrariumWorld();
    ensureTerrariumState(state);

    // High-level policy tuning does NOT reset hands-off streak
    setFloorPolicy(state, 'strictCoinTest', true);
    transitionToShift(state, 'swing', () => 0.5);
    expect(state.terrarium?.handsOffShifts).toBe(1);
    expect(state.terrarium?.bestHandsOffShifts).toBe(1);

    transitionToShift(state, 'graveyard', () => 0.5);
    expect(state.terrarium?.handsOffShifts).toBe(2);
    expect(state.terrarium?.bestHandsOffShifts).toBe(2);

    // Direct babysitting: moveStaffToTile resets streak, preserves bestHandsOffShifts
    moveStaffToTile(state, state.techs[0].id, 5, 6);
    expect(state.terrarium?.handsOffShifts).toBe(0);
    expect(state.terrarium?.bestHandsOffShifts).toBe(2);
    expect(state.terrarium?.lastResetReason).toContain('staff move');

    // Manual Clear Seat also counts as intervention
    state.machines[0].patronId = 'p-1';
    state.patrons.push({
      id: 'p-1',
      x: 4,
      y: 4,
      state: 'PLAYING',
      targetMachineId: state.machines[0].id,
      patience: 60,
      sessionRemainingSec: 40,
      path: [],
      happiness: 80,
    });
    kickGuestFromMachine(state, state.machines[0].id, 'manual');
    expect(state.terrarium?.digestWindow.manualInterventions).toBe(2);
  });

  it('detects and ranks floor bottlenecks accurately', () => {
    const state = makeTerrariumWorld();
    // Empty POWER_SUPPLY SKU blocking a faulted machine
    state.partsInventory.POWER_SUPPLY.good = 0;
    state.machines[0] = triggerFault(state.machines[0], 'PSU_FAULT');
    state.machines[0].state = 'AWAITING_PART';

    // Senior coin test blocked (suspend Lead)
    for (const t of state.techs) {
      if (t.role === 'lead_tech') t.suspended = true;
    }
    state.machines[1].needsCoinTest = true;
    state.machines[1].requiresSeniorCoinTest = true;

    // Coin test backlog (>= 2)
    state.machines[2].needsCoinTest = true;

    // Stumped tech case
    state.machines[3] = triggerFault(state.machines[3], 'BILL_VAL_JAM');
    state.machines[3].diagnosticCase = {
      symptomId: 'BV_FAULT',
      hiddenRootCauseId: 'bv_dirty_optics',
      stage: 'triage',
      remainingSuspectIds: ['bv_dirty_optics'],
      clues: [],
      stepsTaken: [],
      intermittent: false,
      disputedJackpot: false,
      soaked: false,
      isRepeatCall: false,
      repeatCount: 0,
      stumpedByTechId: state.techs[0].id,
      startedAtSec: 0,
    };

    // Fine-OOS unremediated
    state.machines[4].state = 'OUT_OF_SERVICE';
    state.machines[4].oosReason = 'fine';

    const codes = detectFloorBottlenecks(state).map((b) => b.code);
    expect(codes).toContain('empty_part_sku');
    expect(codes).toContain('senior_coin_test_blocked');
    expect(codes).toContain('coin_test_backlog');
    expect(codes).toContain('stumped_tech');
    expect(codes).toContain('fine_oos_unremediated');
    // High severity precedes medium
    const bns = detectFloorBottlenecks(state);
    expect(bns[0].severity).toBe('high');
    expect(bns[bns.length - 1].severity).toBe('medium');
  });

  it('simulates next shift, honors maxSteps, stops on critical, and populates digest', () => {
    const state = makeTerrariumWorld();
    const res = simulateNextShift(
      state,
      (s, dt) => {
        s.elapsedSec += dt;
        s.cash += 10;
        if (s.elapsedSec >= 2) {
          recordTerrariumAutoRepair(s);
          transitionToShift(s, undefined, () => 0.5);
        }
      },
      { dtSec: 0.5, maxSteps: 100 },
    );
    expect(res.stoppedReason).toBe('shift_complete');
    expect(res.digest.shiftsElapsed).toBe(1);
    expect(res.digest.autoRepairs).toBe(1);
    expect(res.digest.netCashDelta).toBeGreaterThan(0);

    acknowledgeCheckInDigest(state);
    const resetDigest = computeCheckInDigest(state);
    expect(resetDigest.autoRepairs).toBe(0);
    expect(resetDigest.shiftsElapsed).toBe(0);
    expect(state.terrarium?.digestReady).toBe(false);

    // Honors maxSteps cap
    const capped = simulateNextShift(state, () => {}, { maxSteps: 5 });
    expect(capped.stoppedReason).toBe('max_steps');
    expect(capped.steps).toBe(5);

    // Early stop on new critical bottleneck
    const crit = simulateNextShift(
      state,
      (s) => {
        s.machines[0].state = 'OUT_OF_SERVICE';
        s.machines[0].oosReason = 'fine';
      },
      { maxSteps: 10, pauseOnCritical: true },
    );
    expect(crit.stoppedReason).toBe('critical_bottleneck');
  });

  it('awards fortifiedCount only on clean hands-off zero-fine stress test', () => {
    const clean = makeTerrariumWorld();
    expect(startStressTest(clean, () => 0.5)).toBe(true);
    expect(clean.terrarium?.stressTest?.active).toBe(true);
    clean.elapsedSec += TERRARIUM_TUNING.stressTestDurationSec + 1;
    tickTerrariumLoop(clean, 1, () => 0.5);
    expect(clean.terrarium?.stressTest?.active).toBe(false);
    expect(clean.terrarium?.fortifiedCount).toBe(1);

    const dirty = makeTerrariumWorld();
    startStressTest(dirty, () => 0.5);
    recordTerrariumFine(dirty);
    dirty.elapsedSec += TERRARIUM_TUNING.stressTestDurationSec + 1;
    tickTerrariumLoop(dirty, 1, () => 0.5);
    expect(dirty.terrarium?.fortifiedCount).toBe(0);
  });
});
