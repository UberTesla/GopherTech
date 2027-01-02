import { describe, expect, it } from 'vitest';
import { FAULTS_BY_ID, pickWeightedFault } from '../faults';
import { assignPatron, createMachine, tickMachine } from '../machine';
import {
  CASHBOX_TUNING,
  canClearCashboxFull,
  isMultiDeptDropActive,
  resetCashboxOnClear,
  runScheduledDrop,
} from './cashboxDrop';
import { createDefaultWorld } from '../world';

describe('CASHBOX_FULL tilt, scheduled drops, and multi-dept fallback', () => {
  it('increments cashboxFill during active play and triggers CASHBOX_FULL at 100%', () => {
    let machine = createMachine('cab-cb', 2, 2);
    machine = assignPatron(machine, 'patron-cb');
    expect(machine.cashboxFill).toBe(0);

    // Avoid jackpot/random fault rolls so only cashbox fill drives the tilt.
    const safeRng = () => 0.99;
    const mid = tickMachine(machine, 100, safeRng);
    expect(mid.machine.cashboxFill).toBeGreaterThan(0);
    expect(mid.machine.cashboxFill).toBeLessThan(CASHBOX_TUNING.maxFillPct);
    expect(mid.faultTriggered).toBeNull();

    // Advance enough play time to exceed 100% fill (~$20,000 coin-in at 0.005%/dollar).
    let cur = mid.machine;
    let triggeredFaultId: string | null = null;
    for (let i = 0; i < 4000; i += 1) {
      const res = tickMachine(cur, 10, safeRng);
      cur = res.machine;
      if (res.faultTriggered) {
        triggeredFaultId = res.faultTriggered.id;
        break;
      }
    }
    expect(triggeredFaultId).toBe('CASHBOX_FULL');
    expect(cur.state).toBe('FAULTED');
    expect(cur.activeFaultId).toBe('CASHBOX_FULL');
    expect(cur.cashboxFill).toBe(CASHBOX_TUNING.maxFillPct);
  });

  it('never picks CASHBOX_FULL randomly via pickWeightedFault', () => {
    expect(FAULTS_BY_ID.CASHBOX_FULL.weight).toBe(0);
    for (const r of [0, 0.25, 0.5, 0.75, 0.9999, 1.0]) {
      expect(pickWeightedFault(() => r).id).not.toBe('CASHBOX_FULL');
    }
  });

  it('resets cashboxFill proactively on scheduled drop, logs assetId & floorLocation, and prevents tilt', () => {
    const state = createDefaultWorld();
    const target = state.machines[0];
    target.cashboxFill = 98;
    const expectedAssetId = target.assetId!;
    const expectedLocation = target.floorLocation!;

    const result = runScheduledDrop(state, { machineIds: [target.id] });
    expect(result.droppedCount).toBe(1);
    expect(target.cashboxFill).toBe(0);
    expect(state.cashboxDropLog?.length).toBe(1);
    expect(state.cashboxDropLog?.[0]).toMatchObject({
      assetId: expectedAssetId,
      machineId: target.id,
      floorLocation: expectedLocation,
      previousFillPct: 98,
      trigger: 'scheduled_drop',
    });

    // Subsequent active play no longer immediately triggers CASHBOX_FULL.
    const inUse = assignPatron({ ...target, state: 'IDLE', patronId: null }, 'patron-drop');
    const afterPlay = tickMachine(inUse, 30, () => 0.99);
    expect(afterPlay.faultTriggered).toBeNull();
    expect(afterPlay.machine.cashboxFill).toBeLessThan(CASHBOX_TUNING.maxFillPct);
  });

  it('exposes multi-department coordination metadata and allows single tech fallback until roles exist', () => {
    const def = FAULTS_BY_ID.CASHBOX_FULL;
    expect(def.coordinationRoles).toEqual(['security', 'surveillance', 'cage', 'tech']);

    const state = createDefaultWorld();
    expect(isMultiDeptDropActive(state)).toBe(false);
    expect(canClearCashboxFull(state, { role: 'green_tech' })).toBe(true);
    expect(canClearCashboxFull(state, { role: 'lead_tech' })).toBe(true);
    expect(canClearCashboxFull(state, { role: 'attendant' })).toBe(false);

    // Enabling multi-dept coordination restricts solo clearing to lead_tech hook.
    state.multiDeptDropCoordinationEnabled = true;
    expect(isMultiDeptDropActive(state)).toBe(true);
    expect(canClearCashboxFull(state, { role: 'green_tech' })).toBe(false);
    expect(canClearCashboxFull(state, { role: 'lead_tech' })).toBe(true);

    // resetCashboxOnClear resets fill to 0 and records a tilt_clear entry.
    const m = state.machines[0];
    m.cashboxFill = 100;
    const cleared = resetCashboxOnClear(state, m);
    expect(cleared.cashboxFill).toBe(0);
    expect(state.cashboxDropLog?.[state.cashboxDropLog.length - 1]).toMatchObject({
      assetId: m.assetId,
      machineId: m.id,
      floorLocation: m.floorLocation,
      previousFillPct: 100,
      trigger: 'tilt_clear',
    });
  });
});
