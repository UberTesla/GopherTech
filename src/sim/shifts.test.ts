import { describe, expect, it } from 'vitest';
import { claimNextHandPayJob } from './floorActions';
import { triggerFault } from './machine';
import { claimNextTicket } from './tech';
import {
  SHIFT_MODIFIERS,
  createDefaultWorld,
  debugAdvanceShift,
  debugFlagMultipleCoinTests,
  getEffectiveShiftState,
  getPolicyBandwidthSnapshot,
  getPolicyCapacity,
  hireTech,
  runAutoBatchGamingCheck,
  setFloorPolicy,
  setStaffShift,
  sweepCoinTests,
  transitionToShift,
  triggerJackpotLockup,
} from './world';

describe('Task 33: 3-shift system, handoffs, recaps & extended policies', () => {
  it('cycles day -> swing -> graveyard -> day (day + 1), records recaps, and applies shift modifiers', () => {
    const state = createDefaultWorld();
    expect(getEffectiveShiftState(state)).toMatchObject({ current: 'day', day: 1 });
    expect(SHIFT_MODIFIERS.swing.spawnRateMult).toBeGreaterThan(SHIFT_MODIFIERS.day.spawnRateMult);
    expect(SHIFT_MODIFIERS.graveyard.spawnRateMult).toBeLessThan(SHIFT_MODIFIERS.day.spawnRateMult);

    const r1 = transitionToShift(state);
    expect(r1.day).toBe(1);
    expect(r1.shift).toBe('day');
    expect(getEffectiveShiftState(state)).toMatchObject({ current: 'swing', day: 1 });

    transitionToShift(state);
    expect(getEffectiveShiftState(state)).toMatchObject({ current: 'graveyard', day: 1 });

    debugAdvanceShift(state);
    expect(getEffectiveShiftState(state)).toMatchObject({ current: 'day', day: 2 });
    expect(state.shiftRecaps).toHaveLength(3);
  });

  it('updates policy bandwidth when shift-assigned senior staff clock off and restores on return', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    setStaffShift(state, lead.id, 'day');
    expect(getPolicyCapacity(state)).toBe(2);

    setFloorPolicy(state, 'gamingPriority', true);
    setFloorPolicy(state, 'strictCoinTest', true);
    expect(getPolicyBandwidthSnapshot(state).overBandwidth).toBe(false);

    // Transitioning to swing clocks out the day-only Lead -> capacity drops 2 -> 0
    transitionToShift(state, 'swing');
    expect(lead.clockedOut).toBe(true);
    expect(getPolicyCapacity(state)).toBe(0);
    const overSnap = getPolicyBandwidthSnapshot(state);
    expect(overSnap.overBandwidth).toBe(true);
    expect(overSnap.pausedPolicies).toEqual(['gamingPriority', 'strictCoinTest']);

    // Returning to day clocks Lead back in and restores bandwidth
    transitionToShift(state, 'day');
    expect(lead.clockedOut).toBe(false);
    expect(getPolicyCapacity(state)).toBe(2);
    expect(getPolicyBandwidthSnapshot(state).overBandwidth).toBe(false);
  });

  it('triggers autoInternalAudit once on entering graveyard when enabled and senior staff is on-duty', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    setFloorPolicy(state, 'autoInternalAudit', true);

    transitionToShift(state, 'swing');
    expect(lead.floorJob).toBeFalsy();

    transitionToShift(state, 'graveyard');
    expect(lead.floorJob?.kind).toBe('internal_audit');
    expect(lead.state).toBe('REPAIRING');
  });

  it('sweeps all NEEDS_COIN_TEST cabinets when batchCoinTest is active', () => {
    const state = createDefaultWorld();
    expect(debugFlagMultipleCoinTests(state, 3)).toBe(3);

    // Policy off -> sweep does nothing
    expect(sweepCoinTests(state)).toBe(0);

    // Policy on -> queues all 3 at once
    setFloorPolicy(state, 'batchCoinTest', true);
    expect(sweepCoinTests(state)).toBe(3);
    expect(state.machines.filter((m) => m.coinTestQueued)).toHaveLength(3);
    // Re-running does not double-queue
    expect(sweepCoinTests(state)).toBe(0);
  });

  it('prioritizes high_limit faults and jackpots under highLimitPriority and stages sealed jobs under autoBatchGaming', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    hireTech(state, 'Casey', 'bench_tech'); // extra bandwidth
    setFloorPolicy(state, 'highLimitPriority', true);
    setFloorPolicy(state, 'autoBatchGaming', true);

    // Place a closer penny fault and a farther high_limit fault of equal severity
    const pennyIdx = state.machines.findIndex((m) => m.id === 'cab-1'); // penny
    const hlIdx = state.machines.findIndex((m) => m.id === 'cab-8'); // high_limit
    state.machines[pennyIdx] = triggerFault(state.machines[pennyIdx], 'DOOR_OPEN_TILT');
    state.machines[hlIdx] = triggerFault(state.machines[hlIdx], 'DOOR_OPEN_TILT');
    lead.pos = { x: state.machines[pennyIdx].pos.x, y: state.machines[pennyIdx].pos.y + 1 };

    state.tickets.push(
      {
        id: 't-penny',
        machineId: 'cab-1',
        faultId: 'DOOR_OPEN_TILT',
        severity: 2,
        status: 'OPEN',
        assignedTechId: null,
        createdAtSec: 0,
      },
      {
        id: 't-hl',
        machineId: 'cab-8',
        faultId: 'DOOR_OPEN_TILT',
        severity: 2,
        status: 'OPEN',
        assignedTechId: null,
        createdAtSec: 1,
      },
    );

    const claimed = claimNextTicket(lead, state.tickets, state.machines, state.grid, false, undefined, true);
    expect(claimed?.machineId).toBe('cab-8');

    // Hand-pay priority prefers high_limit over closer penny lockup
    const att = state.techs.find((t) => t.role === 'attendant')!;
    state.cash = 10_000;
    const p2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    const hl2Idx = state.machines.findIndex((m) => m.id === 'cab-7');
    att.pos = { x: state.machines[p2Idx].pos.x, y: state.machines[p2Idx].pos.y + 1 };
    expect(triggerJackpotLockup(state, state.machines[p2Idx].id, 1200)).toBe(true);
    expect(triggerJackpotLockup(state, state.machines[hl2Idx].id, 2600)).toBe(true);
    expect(claimNextHandPayJob(att, state)).toBe(true);
    expect(att.floorJob?.machineId).toBe('cab-7');

    // autoBatchGaming stages AWAITING_INSPECTOR cabinets as OOS — AWAITING_BOARD
    const sealIdx = state.machines.findIndex((m) => m.id === 'cab-3');
    state.machines[sealIdx] = { ...state.machines[sealIdx], state: 'AWAITING_INSPECTOR', activeFaultId: 'RAM_CLEAR_TILT' };
    expect(runAutoBatchGamingCheck(state)).toBe(1);
    expect(state.machines[sealIdx].state).toBe('OUT_OF_SERVICE');
    expect(state.machines[sealIdx].oosReason).toBe('AWAITING_BOARD');
  });
});
