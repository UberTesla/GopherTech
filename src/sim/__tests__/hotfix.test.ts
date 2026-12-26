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
    expect(stdOrder?.totalEtaSec).toBe(PARTS_TUNING.standardEtaSec);
    expect(rushOrder?.totalEtaSec).toBe(PARTS_TUNING.rushEtaSec);
    expect(stdOrder?.cost).toBe(getPartOrderCost('BILL_VALIDATOR', 1, false));
    expect(rushOrder?.cost).toBe(getPartOrderCost('BILL_VALIDATOR', 1, true));

    // Also add a second standard order for a different part and confirm lockstep decrement
    const psuOrder = orderPart(state, 'POWER_SUPPLY', 1, false)!;
    const ids = new Set([stdOrder!.id, rushOrder!.id, psuOrder.id]);
    expect(ids.size).toBe(3);

    const stdBefore = stdOrder!.etaSec;
    const rushBefore = rushOrder!.etaSec;
    const psuBefore = psuOrder.etaSec;
    advanceSimSec(state, 5);

    expect(stdOrder!.etaSec).toBeCloseTo(stdBefore - 5, 5);
    expect(rushOrder!.etaSec).toBeCloseTo(rushBefore - 5, 5);
    expect(psuOrder.etaSec).toBeCloseTo(psuBefore - 5, 5);

    advanceSimSec(state, PARTS_TUNING.rushEtaSec - 4.5);

    expect(state.partsInventory.BILL_VALIDATOR.good).toBe(initialGood + 1);
    expect(state.partOrders).toHaveLength(2);
    expect(state.partOrders.map((o) => o.id)).toEqual([stdOrder!.id, psuOrder.id]);
    expect(state.partOrders[0].etaSec).toBeLessThan(PARTS_TUNING.standardEtaSec - PARTS_TUNING.rushEtaSec + 0.5);
    expect(state.events.some((e) => e.text === 'PARTS ARRIVED')).toBe(true);
  });

  it('assigns strictly unique order IDs for distinct items/tiers and appends same (partType, rush) quantities', () => {
    const state = createDefaultWorld();
    state.cash = 10000;
    state.partOrders.push({
      id: 'order-1-0',
      partType: 'PRINTER_PAPER',
      qty: 1,
      etaSec: 50,
      totalEtaSec: PARTS_TUNING.standardEtaSec,
      rush: false,
    });
    const o1 = orderPart(state, 'BUTTON_PACK', 1, false)!;
    const o2 = orderPart(state, 'BUTTON_PACK', 1, false)!;
    const o3 = orderPart(state, 'POWER_SUPPLY', 1, true)!;
    expect(o2.id).toBe(o1.id);
    expect(o2.qty).toBe(2);
    const allIds = state.partOrders.map((o) => o.id);
    expect(new Set(allIds).size).toBe(3);
    expect(o1.id).not.toBe('order-1-0');
    expect(o3.id).not.toBe(o1.id);
  });

  it('appends x1, x10, x100 bulk orders onto one line per (partType, rush) and refunds full combined cost', () => {
    const state = createDefaultWorld();
    state.machines.forEach((m) => {
      m.state = 'POWERED_OFF';
    });
    state.cash = 10000;
    const startCash = state.cash;

    const first = orderPart(state, 'PRINTER_PAPER', 1, false)!;
    advanceSimSec(state, 5);
    const etaAfter5s = first.etaSec;

    const second = orderPart(state, 'PRINTER_PAPER', 10, false)!;
    const third = orderPart(state, 'PRINTER_PAPER', 100, false)!;

    expect(state.partOrders).toHaveLength(1);
    expect(second.id).toBe(first.id);
    expect(third.id).toBe(first.id);
    expect(third.qty).toBe(111);
    expect(third.etaSec).toBeCloseTo(etaAfter5s, 5);

    const expectedTotalCost = getPartOrderCost('PRINTER_PAPER', 111, false);
    expect(third.cost).toBe(expectedTotalCost);
    expect(state.cash).toBe(startCash - expectedTotalCost);

    // Separate Rush order for the same part remains on its own faster line
    const rush = orderPart(state, 'PRINTER_PAPER', 10, true)!;
    expect(state.partOrders).toHaveLength(2);
    expect(rush.id).not.toBe(first.id);

    // Cancel appended Standard order refunds exact combined cost
    expect(cancelPartOrder(state, first.id)).toBe(true);
    expect(state.cash).toBe(startCash - getPartOrderCost('PRINTER_PAPER', 10, true));
    expect(state.partOrders).toHaveLength(1);
    expect(state.partOrders[0].id).toBe(rush.id);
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
