import { describe, expect, it } from 'vitest';
import { triggerFault } from './machine';
import { TECH_TUNING, createTech, getWalkSpeed, isRunningToJackpot } from './tech';
import { completeManualDiagnosis, createDefaultWorld, fireTech, getStaffSnapshot, sendTechToRest, tickWorld } from './world';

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
    expect(attendant.runningToJackpot).toBe(false);
    expect(attendant.currentTicketId).toBeNull();
  });

  it('sprints staff toward hand-pay jackpots and walks normally otherwise', () => {
    const attendant = createTech('t-jp', 'Mia', 0, 0, 'attendant');
    attendant.state = 'WALKING_TO_CABINET';
    attendant.floorJob = null;
    expect(isRunningToJackpot(attendant)).toBe(false);
    const normalSpeed = getWalkSpeed(attendant);

    attendant.floorJob = { machineId: 'cab-1', kind: 'hand_pay' };
    expect(isRunningToJackpot(attendant)).toBe(true);
    expect(getWalkSpeed(attendant)).toBeCloseTo(normalSpeed * TECH_TUNING.jackpotRunSpeedMultiplier, 5);

    attendant.state = 'REPAIRING';
    expect(isRunningToJackpot(attendant)).toBe(false);
    expect(getWalkSpeed(attendant)).toBeCloseTo(normalSpeed, 5);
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

  it('completeManualDiagnosis releases an en-route lead_tech and hands repair back to trained green_tech', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    green.knownFaults.BUTTON_STUCK = 0;
    state.techs = [green, lead];
    const rng = () => 0.99;

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    const cab = triggerFault(state.machines[cabIdx], 'BUTTON_STUCK');
    state.machines[cabIdx] = { ...cab, state: 'DIAGNOSING', assignedTechId: green.id };
    state.tickets.push({
      id: 'ticket-esc-1',
      machineId: 'cab-1',
      faultId: 'BUTTON_STUCK',
      severity: 2,
      status: 'ASSIGNED',
      assignedTechId: lead.id,
      escalatedByTechId: green.id,
      needsEscalation: true,
      escalated: true,
      createdAtSec: 0,
      assignedRole: 'green_tech',
    });
    green.state = 'DIAGNOSING';
    green.assignedTicketId = 'ticket-esc-1';
    lead.state = 'WALKING_TO_CABINET';
    lead.assignedTicketId = 'ticket-esc-1';
    lead.path = [{ x: 1, y: 1 }];

    expect(completeManualDiagnosis(state, 'cab-1')).toBe(true);
    expect(lead.state).toBe('IDLE');
    expect(lead.assignedTicketId).toBeNull();
    expect(green.knownFaults.BUTTON_STUCK).toBe(100);
    expect(green.state).toBe('WALKING_TO_PARTS');
    expect(state.tickets[0].assignedTechId).toBe(green.id);
    expect(state.machines[cabIdx].state).toBe('AWAITING_PART');
    expect(rng()).toBe(0.99);
  });
});
