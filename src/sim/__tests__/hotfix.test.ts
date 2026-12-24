import { describe, expect, it } from 'vitest';
import {
  PARTS_TUNING,
  assignTechToMachine,
  cancelPartOrder,
  completeMachineInstall,
  createDefaultWorld,
  getPartOrderCost,
  moveMachine,
  orderPart,
  tickWorld,
} from '../world';

function advanceSimSec(state: ReturnType<typeof createDefaultWorld>, totalSec: number): void {
  const step = 0.25;
  const steps = Math.round(totalSec / step);
  for (let i = 0; i < steps; i += 1) {
    tickWorld(state, step, () => 0.99);
  }
}

describe('Hotfix: parallel part orders, cancellation, and moving faulted machines', () => {
  it('ticks Standard and Rush part orders simultaneously so Rush arrives first', () => {
    const state = createDefaultWorld();
    const initialGood = state.partsInventory.BILL_VALIDATOR.good;
    const stdOrder = orderPart(state, 'BILL_VALIDATOR', 1, false);
    const rushOrder = orderPart(state, 'BILL_VALIDATOR', 1, true);

    expect(stdOrder).not.toBeNull();
    expect(rushOrder).not.toBeNull();
    expect(stdOrder?.cost).toBe(getPartOrderCost('BILL_VALIDATOR', 1, false));
    expect(rushOrder?.cost).toBe(getPartOrderCost('BILL_VALIDATOR', 1, true));

    advanceSimSec(state, PARTS_TUNING.rushEtaSec + 0.5);

    expect(state.partsInventory.BILL_VALIDATOR.good).toBe(initialGood + 1);
    expect(state.partOrders).toHaveLength(1);
    expect(state.partOrders[0].id).toBe(stdOrder!.id);
    expect(state.partOrders[0].etaSec).toBeLessThan(PARTS_TUNING.standardEtaSec - PARTS_TUNING.rushEtaSec + 0.5);
    expect(state.events.some((e) => e.text === 'PARTS ARRIVED')).toBe(true);
  });

  it('cancels an in-flight order, refunds exact cost, and returns false if already arrived', () => {
    const state = createDefaultWorld();
    const startCash = state.cash;
    const rushCost = getPartOrderCost('POWER_SUPPLY', 2, true);
    const order = orderPart(state, 'POWER_SUPPLY', 2, true)!;
    expect(state.cash).toBe(startCash - rushCost);

    const cancelled = cancelPartOrder(state, order.id);
    expect(cancelled).toBe(true);
    expect(state.partOrders).toHaveLength(0);
    expect(state.cash).toBe(startCash);
    expect(state.events.some((e) => e.text === 'ORDER CANCELLED' && e.kind === 'warn')).toBe(true);

    // Cancelling again (or after arrival) returns false without double-refunding
    expect(cancelPartOrder(state, order.id)).toBe(false);
    expect(state.cash).toBe(startCash);

    // Backwards-compatible legacy order without stored cost falls back to price helper
    const stdCost = getPartOrderCost('BUTTON_PACK', 1, false);
    state.cash -= stdCost;
    state.partOrders.push({
      id: 'legacy-order-1',
      partType: 'BUTTON_PACK',
      qty: 1,
      etaSec: 40,
      rush: false,
    });
    expect(cancelPartOrder(state, 'legacy-order-1')).toBe(true);
    expect(state.cash).toBe(startCash);
  });

  it('moves a FAULTED machine with an assigned tech and preserves the fault on install', () => {
    const state = createDefaultWorld();
    const machine = state.machines[0];
    const oldX = machine.pos.x;
    const oldY = machine.pos.y;
    const targetX = 10;
    const targetY = 8;

    machine.state = 'FAULTED';
    machine.activeFaultId = 'BILL_VAL_JAM';

    const tech = state.techs.find((t) => t.role === 'lead_tech')!;
    expect(assignTechToMachine(state, tech.id, machine.id)).toBe(true);
    expect(tech.assignedTicketId).not.toBeNull();

    const moved = moveMachine(state, machine.id, targetX, targetY);
    expect(moved).toBe(true);

    const updated = state.machines.find((m) => m.id === machine.id)!;
    expect(updated.pos).toEqual({ x: targetX, y: targetY });
    expect(updated.pendingInstall).toBe(true);
    expect(updated.activeFaultId).toBe('BILL_VAL_JAM');
    expect(updated.assignedTechId).toBeNull();

    expect(state.grid.tiles[oldY][oldX].type).toBe('floor');
    expect(state.grid.tiles[oldY][oldX].entityId).toBeNull();
    expect(state.grid.tiles[targetY][targetX].type).toBe('cabinet');
    expect(state.grid.tiles[targetY][targetX].entityId).toBe(machine.id);

    expect(tech.state).toBe('IDLE');
    expect(tech.assignedTicketId).toBeNull();
    expect(tech.override).toBeUndefined();

    const ticket = state.tickets.find((t) => t.machineId === machine.id && t.status !== 'RESOLVED')!;
    expect(ticket.status).toBe('OPEN');
    expect(ticket.assignedTechId).toBeNull();

    expect(completeMachineInstall(state, machine.id)).toBe(true);
    const installed = state.machines.find((m) => m.id === machine.id)!;
    expect(installed.pendingInstall).toBe(false);
    expect(installed.state).toBe('FAULTED');
    expect(installed.activeFaultId).toBe('BILL_VAL_JAM');
  });
});
