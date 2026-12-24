import { describe, expect, it } from 'vitest';
import {
  DEBUG_CONFIG,
  createDefaultWorld,
  debugAdjustCash,
  debugDeliverPartOrders,
  debugSetGamingInspector,
  debugSetPartsStock,
  debugSetReputation,
  debugStaffAction,
  debugTimeWarp,
  debugTriggerFault,
  debugTriggerStumped,
  getDebugSnapshot,
  orderPart,
  setMachineOos,
  setSpeed,
} from './world';

describe('debug tools', () => {
  it('debugTriggerFault injects a chosen fault on a targeted or auto-picked cabinet', () => {
    const state = createDefaultWorld();
    const target = debugTriggerFault(state, 'RAM_CLEAR_TILT', 'cab-2');
    expect(target).toBe('cab-2');
    const cab2 = state.machines.find((m) => m.id === 'cab-2')!;
    expect(cab2.state).toBe('FAULTED');
    expect(cab2.activeFaultId).toBe('RAM_CLEAR_TILT');
    expect(state.tickets.some((t) => t.machineId === 'cab-2' && t.faultId === 'RAM_CLEAR_TILT' && t.status === 'OPEN')).toBe(true);

    const autoTarget = debugTriggerFault(state, 'PSU_FAULT');
    expect(autoTarget).not.toBeNull();
    expect(autoTarget).not.toBe('cab-2');
    expect(state.machines.find((m) => m.id === autoTarget)?.activeFaultId).toBe('PSU_FAULT');
  });

  it('debugTriggerStumped puts a green_tech into DIAGNOSING with needsEscalation and zero mastery', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.knownFaults.BUTTON_STUCK = 100;

    const id = debugTriggerStumped(state, 'BUTTON_STUCK', 'cab-3');
    expect(id).toBe('cab-3');

    const cab = state.machines.find((m) => m.id === 'cab-3')!;
    const ticket = state.tickets.find((t) => t.machineId === 'cab-3' && t.status !== 'RESOLVED')!;
    expect(cab.state).toBe('DIAGNOSING');
    expect(cab.assignedTechId).toBe(green.id);
    expect(green.knownFaults.BUTTON_STUCK).toBe(0);
    expect(green.state).toBe('DIAGNOSING');
    expect(ticket.needsEscalation).toBe(true);
    expect(ticket.escalatedByTechId).toBe(green.id);
  });

  it('debugSetPartsStock and debugDeliverPartOrders handle empty, refill+OOS clear, cores, and instant delivery', () => {
    const state = createDefaultWorld();
    debugSetPartsStock(state, 'empty');
    expect(state.partsInventory.BUTTON_PACK.good).toBe(0);
    expect(state.partsInventory.PRINTER_PAPER.good).toBe(0);

    debugTriggerFault(state, 'BUTTON_STUCK', 'cab-1');
    setMachineOos(state, 'cab-1', 'NO_PARTS');
    expect(state.machines.find((m) => m.id === 'cab-1')?.state).toBe('OUT_OF_SERVICE');

    debugSetPartsStock(state, 'refill');
    expect(state.partsInventory.BUTTON_PACK.good).toBe(DEBUG_CONFIG.refillPartQty);
    expect(state.machines.find((m) => m.id === 'cab-1')?.state).toBe('FAULTED');

    debugSetPartsStock(state, 'add_cores');
    expect(state.partsInventory.POWER_SUPPLY.broken).toBe(DEBUG_CONFIG.brokenCoreQty);
    expect(state.partsInventory.PRINTER_PAPER.broken).toBe(0);

    orderPart(state, 'POWER_SUPPLY', 1, false);
    orderPart(state, 'BUTTON_PACK', 2, true);
    const psuBefore = state.partsInventory.POWER_SUPPLY.good;
    const btnBefore = state.partsInventory.BUTTON_PACK.good;
    expect(debugDeliverPartOrders(state)).toBe(2);
    expect(state.partOrders).toHaveLength(0);
    expect(state.partsInventory.POWER_SUPPLY.good).toBe(psuBefore + 1);
    expect(state.partsInventory.BUTTON_PACK.good).toBe(btnBefore + 2);
  });

  it('debugSetGamingInspector brings Gaming on-site and clears back to IDLE', () => {
    const state = createDefaultWorld();
    debugSetGamingInspector(state, 'arrive_now');
    expect(state.inspector.status).toBe('ON_SITE');
    expect(state.inspector.onSiteTotalSec).toBeGreaterThan(0);
    expect(state.inspector.onSiteRemainingSec).toBeGreaterThan(0);

    debugSetGamingInspector(state, 'depart_now');
    expect(state.inspector.status).toBe('IDLE');
    expect(state.inspector.onSiteRemainingSec).toBe(0);
    expect(state.inspector.x).toBeUndefined();
  });

  it('debugStaffAction, economy helpers, debugTimeWarp, and getDebugSnapshot work cleanly', () => {
    const state = createDefaultWorld();
    const cash0 = state.cash;
    debugAdjustCash(state, DEBUG_CONFIG.cashStep);
    expect(state.cash).toBe(cash0 + DEBUG_CONFIG.cashStep);
    expect(debugSetReputation(state, 150)).toBe(100);

    debugStaffAction(state, 'drain_stamina');
    expect(state.techs.every((t) => t.stamina === DEBUG_CONFIG.tiredStamina)).toBe(true);
    debugStaffAction(state, 'restore_stamina');
    expect(state.techs.every((t) => t.stamina === 100)).toBe(true);

    debugStaffAction(state, 'max_mastery');
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    expect(green.knownFaults.RAM_CLEAR_TILT).toBe(100);
    debugStaffAction(state, 'reset_mastery');
    expect(green.knownFaults.RAM_CLEAR_TILT).toBeUndefined();

    setSpeed(state, 0);
    debugTimeWarp(state, 15, () => 0.99);
    expect(state.elapsedSec).toBeCloseTo(15, 5);
    expect(state.speed).toBe(0);

    const snap = getDebugSnapshot(state);
    expect(snap.elapsedSec).toBeCloseTo(15, 5);
    expect(snap.speed).toBe(0);
    expect(snap.machineIds.length).toBe(state.machines.length);
  });
});
