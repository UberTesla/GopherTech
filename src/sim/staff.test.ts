import { describe, expect, it } from 'vitest';
import { triggerFault } from './machine';
import { createDefaultWorld, fireTech, getStaffSnapshot, sendTechToRest, tickWorld } from './world';

describe('staff roster actions', () => {
  it('getStaffSnapshot returns lightweight read-only rows for all staff', () => {
    const state = createDefaultWorld();
    const staff = getStaffSnapshot(state);

    expect(staff.length).toBe(3);
    const attendant = staff.find((s) => s.role === 'attendant')!;
    expect(attendant.name).toBe('Mia');
    expect(attendant.wage).toBeGreaterThan(0);
    expect(attendant.stamina).toBe(100);
    expect(attendant.knownFaults.TITO_PAPER_OUT).toBe(100);
    expect(attendant.tipBoostTimer).toBe(0);
    expect(attendant.currentTicketId).toBeNull();
  });

  it('sendTechToRest releases active tickets/machines, refunds carried parts, and routes to RESTING', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    state.techs = [green];
    const rng = () => 0.99;

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'DOOR_OPEN_TILT');

    for (let step = 0; step < 120; step += 1) {
      tickWorld(state, 0.1, rng);
      if (state.machines.find((m) => m.id === 'cab-1')?.state === 'DIAGNOSING') break;
    }
    expect(state.machines.find((m) => m.id === 'cab-1')?.state).toBe('DIAGNOSING');

    // Simulate carrying a part that should be refunded on rest
    const buttonsBefore = state.partsInventory.BUTTON_PACK.good;
    green.carriedPart = 'BUTTON_PACK';

    expect(sendTechToRest(state, green.id)).toBe(true);
    expect(sendTechToRest(state, green.id)).toBe(false); // already resting
    expect(green.state).toBe('RESTING');
    expect(green.assignedTicketId).toBeNull();
    expect(green.carriedPart).toBeNull();
    expect(state.partsInventory.BUTTON_PACK.good).toBe(buttonsBefore + 1);
    expect(state.machines.find((m) => m.id === 'cab-1')?.state).toBe('FAULTED');
    expect(state.tickets.find((t) => t.machineId === 'cab-1')?.status).toBe('OPEN');
  });

  it('fireTech releases active work cleanly and refuses to dismiss the last staff member', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    state.techs = [green, lead];
    const rng = () => 0.99;

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'DOOR_OPEN_TILT');
    for (let step = 0; step < 120; step += 1) {
      tickWorld(state, 0.1, rng);
      if (state.machines.find((m) => m.id === 'cab-1')?.state === 'DIAGNOSING') break;
    }

    const assignedTechId = state.machines.find((m) => m.id === 'cab-1')?.assignedTechId;
    expect(assignedTechId).not.toBeNull();

    expect(fireTech(state, assignedTechId!)).toBe(true);
    expect(state.techs.length).toBe(1);
    expect(state.machines.find((m) => m.id === 'cab-1')?.state).toBe('FAULTED');
    expect(state.tickets.find((t) => t.machineId === 'cab-1')?.status).toBe('OPEN');

    // Cannot dismiss the final remaining staff member
    expect(fireTech(state, state.techs[0].id)).toBe(false);
    expect(state.techs.length).toBe(1);
  });
});
