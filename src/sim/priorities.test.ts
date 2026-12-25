import { describe, expect, it } from 'vitest';
import { triggerFault } from './machine';
import { claimNextTicket, tickTech } from './tech';
import {
  PART_TYPES,
  createDefaultWorld,
  getActiveTaskOrder,
  getDefaultTaskPriorities,
  getEffectiveTaskPriorities,
  getPartOrderCost,
  hireTech,
  isFaultMastered,
  moveTechTaskPriority,
  normalizeTaskPriorities,
  placeTile,
  runBenchAutoRestock,
  setAutoRestockEnabled,
  setPartParLevel,
  setTechTaskPriority,
  suspendStaff,
  tickWorld,
  toggleTechTaskPriority,
} from './world';

describe('per-staff ordered task priorities & expanded bench tech', () => {
  it('enforces unique consecutive ranks with no ties across normalization, move, set, and toggle', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;

    // Duplicate input ranks are normalized to unique consecutive 1..K
    const deduped = normalizeTaskPriorities('green_tech', {
      MALFUNCTIONS: 1,
      INSTALLS: 1,
      CUSTOMER_SERVICE: 2,
      BENCH_REPAIR: 1,
      ORDERS: 1,
    });
    expect(deduped).toEqual({
      MALFUNCTIONS: 1,
      INSTALLS: 2,
      CUSTOMER_SERVICE: 3,
      convert_player: 0,
      BENCH_REPAIR: 0,
      ORDERS: 0,
    });

    // Default order: MALFUNCTIONS (#1), INSTALLS (#2), CUSTOMER_SERVICE (#3)
    expect(getActiveTaskOrder(green)).toEqual(['MALFUNCTIONS', 'INSTALLS', 'CUSTOMER_SERVICE']);

    // Moving INSTALLS up swaps it to #1 and pushes MALFUNCTIONS to #2
    expect(moveTechTaskPriority(state, green.id, 'INSTALLS', 'up')).toBe(true);
    expect(getActiveTaskOrder(green)).toEqual(['INSTALLS', 'MALFUNCTIONS', 'CUSTOMER_SERVICE']);
    expect(moveTechTaskPriority(state, green.id, 'INSTALLS', 'up')).toBe(false); // already #1

    // Turning MALFUNCTIONS off compresses remaining active items to #1/#2
    expect(toggleTechTaskPriority(state, green.id, 'MALFUNCTIONS')).toBe(0);
    expect(getEffectiveTaskPriorities(green)).toMatchObject({
      INSTALLS: 1,
      CUSTOMER_SERVICE: 2,
      MALFUNCTIONS: 0,
    });

    // Turning MALFUNCTIONS back on appends it at the bottom (#3)
    expect(toggleTechTaskPriority(state, green.id, 'MALFUNCTIONS')).toBe(3);
    expect(getActiveTaskOrder(green)).toEqual(['INSTALLS', 'CUSTOMER_SERVICE', 'MALFUNCTIONS']);

    // Explicit insert shifts displaced items cleanly with zero ties
    expect(setTechTaskPriority(state, green.id, 'MALFUNCTIONS', 1)).toBe(true);
    expect(getActiveTaskOrder(green)).toEqual(['MALFUNCTIONS', 'INSTALLS', 'CUSTOMER_SERVICE']);
    const ranks = getActiveTaskOrder(green).map((c) => getEffectiveTaskPriorities(green)[c]);
    expect(ranks).toEqual([1, 2, 3]);
  });

  it('skips malfunction tickets when MALFUNCTIONS is Off while still claiming CUSTOMER_SERVICE or INSTALLS', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.knownFaults.DOOR_OPEN_TILT = 100;
    state.techs = [green];

    expect(toggleTechTaskPriority(state, green.id, 'MALFUNCTIONS')).toBe(0);

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'DOOR_OPEN_TILT');
    state.tickets.push({
      id: 't-malf',
      machineId: 'cab-1',
      faultId: 'DOOR_OPEN_TILT',
      severity: 2,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 0,
      assignedRole: 'green_tech',
      escalated: false,
    });

    expect(claimNextTicket(green, state.tickets, state.machines, state.grid, false)).toBeNull();

    const cab2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    state.machines[cab2Idx] = triggerFault(state.machines[cab2Idx], 'TITO_PAPER_OUT');
    state.tickets.push({
      id: 't-svc',
      machineId: 'cab-2',
      faultId: 'TITO_PAPER_OUT',
      severity: 3,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 1,
      assignedRole: 'attendant',
      escalated: false,
    });

    const claimed = claimNextTicket(green, state.tickets, state.machines, state.grid, false);
    expect(claimed?.id).toBe('t-svc');

    green.state = 'IDLE';
    green.assignedTicketId = null;
    green.path = [];
    expect(placeTile(state, 0, 0, 'cabinet')).toBe(true);
    tickTech(green, 0.1, state, () => 0.99);
    expect(green.floorJob?.kind).toBe('install');
    expect(green.state).toBe('WALKING_TO_CABINET');
  });

  it('prefers higher-ranked categories and enforces tier gates on Tech 0', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.techTier = '0';
    state.techs = [green];

    // Even with MALFUNCTIONS at #1, Tech 0 cannot claim Gaming-sealed lead_tech fault
    expect(setTechTaskPriority(state, green.id, 'MALFUNCTIONS', 1)).toBe(true);
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'RAM_CLEAR_TILT');
    state.tickets.push({
      id: 't-ram',
      machineId: 'cab-1',
      faultId: 'RAM_CLEAR_TILT',
      severity: 1,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 0,
      assignedRole: 'lead_tech',
      escalated: false,
    });
    expect(claimNextTicket(green, state.tickets, state.machines, state.grid, true)).toBeNull();

    // Moving INSTALLS to #1 makes it beat MALFUNCTIONS (#2)
    expect(moveTechTaskPriority(state, green.id, 'INSTALLS', 'up')).toBe(true);
    const cab2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    state.machines[cab2Idx] = triggerFault(state.machines[cab2Idx], 'DOOR_OPEN_TILT');
    state.tickets.push({
      id: 't-door',
      machineId: 'cab-2',
      faultId: 'DOOR_OPEN_TILT',
      severity: 2,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 1,
      assignedRole: 'green_tech',
      escalated: false,
    });
    expect(placeTile(state, 0, 0, 'cabinet')).toBe(true);
    tickTech(green, 0.1, state, () => 0.99);
    expect(green.floorJob?.kind).toBe('install');

    expect(getDefaultTaskPriorities('bench_tech')).toMatchObject({
      BENCH_REPAIR: 1,
      ORDERS: 2,
      MALFUNCTIONS: 3,
    });
  });

  it('auto-restocks below par via Bench Tech with a single Standard order and avoids double-ordering', () => {
    const state = createDefaultWorld();
    const bench = hireTech(state, 'Pat', 'bench_tech')!;
    expect(bench.role).toBe('bench_tech');

    for (const part of PART_TYPES) setPartParLevel(state, part, 0);
    setPartParLevel(state, 'BUTTON_PACK', 5);
    state.partsInventory.BUTTON_PACK = { good: 2, broken: 0 };
    state.cash = 10_000;

    expect(runBenchAutoRestock(state)).toEqual([]);
    expect(state.partOrders).toHaveLength(0);

    setAutoRestockEnabled(state, true);
    const expectedCost = getPartOrderCost('BUTTON_PACK', 3, false);
    const placed = runBenchAutoRestock(state);
    expect(placed).toHaveLength(1);
    expect(placed[0].partType).toBe('BUTTON_PACK');
    expect(placed[0].qty).toBe(3);
    expect(placed[0].rush).toBe(false);
    expect(state.cash).toBe(10_000 - expectedCost);
    expect(state.events.some((ev) => ev.text === 'AUTO-ORDER')).toBe(true);

    expect(runBenchAutoRestock(state)).toEqual([]);
    expect(state.partOrders).toHaveLength(1);
    expect(state.partOrders[0].qty).toBe(3);

    state.partOrders = [];
    toggleTechTaskPriority(state, bench.id, 'ORDERS');
    expect(runBenchAutoRestock(state)).toEqual([]);
    toggleTechTaskPriority(state, bench.id, 'ORDERS');
    suspendStaff(state, bench.id);
    expect(runBenchAutoRestock(state)).toEqual([]);
  });

  it('lets a Bench Tech step onto the floor as Lead-level backup when no bench work is queued', () => {
    const state = createDefaultWorld();
    const bench = hireTech(state, 'Morgan', 'bench_tech')!;
    state.techs = [bench];
    expect(isFaultMastered(bench, 'RAM_CLEAR_TILT')).toBe(true);

    for (const part of PART_TYPES) state.partsInventory[part].broken = 0;

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'PSU_FAULT');

    tickWorld(state, 0.1, () => 0.99);
    const ticket = state.tickets.find((t) => t.machineId === 'cab-1');
    expect(ticket?.assignedTechId).toBe(bench.id);
    expect(bench.state).toBe('WALKING_TO_CABINET');
    expect(bench.refurbPart).toBeNull();
  });

  it('keeps Bench Tech on Core Bin refurb unless urgent malfunctions pile up', () => {
    const state = createDefaultWorld();
    const bench = hireTech(state, 'Sam', 'bench_tech')!;
    state.techs = [bench];
    state.cash = 5000;
    state.partsInventory.POWER_SUPPLY = { good: 0, broken: 1 };

    const cab1Idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cab1Idx] = triggerFault(state.machines[cab1Idx], 'PSU_FAULT');
    tickWorld(state, 0.1, () => 0.99);
    expect(bench.refurbPart).toBe('POWER_SUPPLY');
    expect(bench.state).toBe('WALKING_TO_PARTS');

    bench.state = 'IDLE';
    bench.refurbPart = null;
    bench.path = [];
    const cab2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    state.machines[cab2Idx] = triggerFault(state.machines[cab2Idx], 'BILL_VAL_FAIL');
    tickWorld(state, 0.1, () => 0.99);
    expect(bench.state).toBe('WALKING_TO_CABINET');
    expect(bench.refurbPart).toBeNull();
  });
});
