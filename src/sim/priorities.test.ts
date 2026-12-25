import { describe, expect, it } from 'vitest';
import { triggerFault } from './machine';
import { claimNextTicket, tickTech } from './tech';
import {
  PART_TYPES,
  createDefaultWorld,
  cycleTechTaskPriority,
  getDefaultTaskPriorities,
  getPartOrderCost,
  hireTech,
  isFaultMastered,
  placeTile,
  runBenchAutoRestock,
  setAutoRestockEnabled,
  setPartParLevel,
  setTechTaskPriority,
  suspendStaff,
  tickWorld,
} from './world';

describe('per-staff task priorities & expanded bench tech', () => {
  it('skips malfunction tickets when MALFUNCTIONS is 0 while still claiming CUSTOMER_SERVICE or INSTALLS', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.knownFaults.DOOR_OPEN_TILT = 100;
    state.techs = [green];

    expect(setTechTaskPriority(state, green.id, 'MALFUNCTIONS', 0)).toBe(true);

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

    // Should refuse the malfunction ticket
    expect(claimNextTicket(green, state.tickets, state.machines, state.grid, false)).toBeNull();

    // Should still claim an open CUSTOMER_SERVICE ticket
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

    // Reset green tech and test INSTALLS claiming with MALFUNCTIONS still Off
    green.state = 'IDLE';
    green.assignedTicketId = null;
    green.path = [];
    expect(placeTile(state, 0, 0, 'cabinet')).toBe(true);
    tickTech(green, 0.1, state, () => 0.99);
    expect(green.floorJob?.kind).toBe('install');
    expect(green.state).toBe('WALKING_TO_CABINET');
  });

  it('prefers higher-priority task categories and enforces tier gates on Tech 0', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.techTier = '0';
    state.techs = [green];

    // Even with MALFUNCTIONS = #1 (highest), Tech 0 cannot claim Gaming-sealed lead_tech fault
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

    // INSTALLS (Rank #1) beats MALFUNCTIONS (Rank #3)
    setTechTaskPriority(state, green.id, 'MALFUNCTIONS', 3);
    setTechTaskPriority(state, green.id, 'INSTALLS', 1);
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

    // Cycle wraps cleanly 1 -> 2 -> 3 -> 4 -> 0 -> 1
    expect(cycleTechTaskPriority(state, green.id, 'INSTALLS')).toBe(2);
    expect(cycleTechTaskPriority(state, green.id, 'INSTALLS')).toBe(3);
    expect(cycleTechTaskPriority(state, green.id, 'INSTALLS')).toBe(4);
    expect(cycleTechTaskPriority(state, green.id, 'INSTALLS')).toBe(0);
    expect(cycleTechTaskPriority(state, green.id, 'INSTALLS')).toBe(1);
    expect(getDefaultTaskPriorities('bench_tech').BENCH_REPAIR).toBe(1);
    expect(getDefaultTaskPriorities('bench_tech').ORDERS).toBe(2);
    expect(getDefaultTaskPriorities('bench_tech').MALFUNCTIONS).toBe(3);
  });

  it('auto-restocks below par via Bench Tech with a single Standard order and avoids double-ordering', () => {
    const state = createDefaultWorld();
    const bench = hireTech(state, 'Pat', 'bench_tech')!;
    expect(bench.role).toBe('bench_tech');

    // Zero all par levels except BUTTON_PACK for deterministic assertions
    for (const part of PART_TYPES) setPartParLevel(state, part, 0);
    setPartParLevel(state, 'BUTTON_PACK', 5);
    state.partsInventory.BUTTON_PACK = { good: 2, broken: 0 };
    state.cash = 10_000;

    // Disabled by default -> no order placed
    expect(runBenchAutoRestock(state)).toEqual([]);
    expect(state.partOrders).toHaveLength(0);

    // Enable -> places a single Standard order for gap of 3
    setAutoRestockEnabled(state, true);
    const expectedCost = getPartOrderCost('BUTTON_PACK', 3, false);
    const placed = runBenchAutoRestock(state);
    expect(placed).toHaveLength(1);
    expect(placed[0].partType).toBe('BUTTON_PACK');
    expect(placed[0].qty).toBe(3);
    expect(placed[0].rush).toBe(false);
    expect(state.cash).toBe(10_000 - expectedCost);
    expect(state.events.some((ev) => ev.text === 'AUTO-ORDER')).toBe(true);

    // Calling again while order is in flight must not double-order
    expect(runBenchAutoRestock(state)).toEqual([]);
    expect(state.partOrders).toHaveLength(1);
    expect(state.partOrders[0].qty).toBe(3);

    // If Bench Tech is suspended or ORDERS = 0, no new auto-orders fire
    state.partOrders = [];
    setTechTaskPriority(state, bench.id, 'ORDERS', 0);
    expect(runBenchAutoRestock(state)).toEqual([]);
    setTechTaskPriority(state, bench.id, 'ORDERS', 1);
    suspendStaff(state, bench.id);
    expect(runBenchAutoRestock(state)).toEqual([]);
  });

  it('lets a Bench Tech step onto the floor as Lead-level backup when no bench work is queued', () => {
    const state = createDefaultWorld();
    const bench = hireTech(state, 'Morgan', 'bench_tech')!;
    state.techs = [bench];
    expect(isFaultMastered(bench, 'RAM_CLEAR_TILT')).toBe(true);

    // Ensure no broken cores exist in the Core Bin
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
    // 1 fault + broken core -> bench repair (Rank #1) wins over malfunction backup (Rank #3)
    expect(bench.refurbPart).toBe('POWER_SUPPLY');
    expect(bench.state).toBe('WALKING_TO_PARTS');

    // Reset bench to IDLE and add a second urgent fault -> backup preempts bench work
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
