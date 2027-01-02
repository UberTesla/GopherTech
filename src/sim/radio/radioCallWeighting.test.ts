import { describe, expect, it } from 'vitest';
import type { Ticket } from '../types';
import { findCabinetInteractionTile } from '../cabinets';
import { triggerFault } from '../machine';
import { claimNextTicket } from '../tech/techDispatch';
import { tickTech } from '../tech/techStateMachine';
import { createDefaultWorld } from '../world';
import {
  RADIO_CALL_WEIGHTING_CONFIG,
  completeRadioDispatchCall,
  computeTwoPartRadioChance,
  expireStaleRadioDispatchGates,
  hasHighPriorityFloorEvent,
  isTicketGatedByRadioCall,
  selectRadioCallFormat,
} from './radioCallWeighting';
import { runRadioExchangeScript } from '../../audio/radioExchange';

describe('Task 62: attendant assessment gating & dynamic 2-part/4-part radio calls', () => {
  it('attendant resolves minor issues locally without placing a tech radio call', () => {
    const state = createDefaultWorld();
    state.radioDispatchGatingEnabled = true;
    state.attendantFirstDispatch = true;
    state.radioEvents = [];

    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const machine = state.machines[0];
    const adj = findCabinetInteractionTile(state.grid, attendant.pos, machine)!;
    attendant.pos = { ...adj };
    attendant.state = 'WALKING_TO_CABINET';
    attendant.path = [];

    const idx = state.machines.findIndex((m) => m.id === machine.id);
    state.machines[idx] = triggerFault(machine, 'TITO_JAM');

    state.tickets = [
      {
        id: 't-minor',
        machineId: machine.id,
        faultId: 'TITO_JAM',
        severity: 3,
        status: 'ASSIGNED',
        assignedTechId: attendant.id,
        createdAtSec: 0,
        assignedRole: 'attendant',
        triageStatus: 'PENDING_ATTENDANT',
      },
    ];
    attendant.assignedTicketId = 't-minor';

    // Arrive -> begin assessment -> finish assessment (handled locally)
    tickTech(attendant, 0.1, state, () => 0.5);
    expect(attendant.state).toBe('DIAGNOSING');
    expect(state.tickets[0].triageStatus).toBe('ATTENDANT_ASSESSING');

    tickTech(attendant, attendant.actionRemainingSec + 0.1, state, () => 0.5);
    expect(state.tickets[0].triageStatus).toBe('HANDLED_BY_ATTENDANT');
    expect(state.radioEvents.filter((e) => e.kind === 'call_tech')).toHaveLength(0);
    expect(state.tickets[0].radioCallPending).toBeUndefined();
  });

  it('gates tech dispatch while radio call is active and releases immediately on completion or timeout', () => {
    const state = createDefaultWorld();
    state.radioDispatchGatingEnabled = true;
    state.attendantFirstDispatch = true;
    state.radioEvents = [];

    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const tech = state.techs.find((t) => t.role === 'lead_tech')!;
    const machine = state.machines[0];
    const adj = findCabinetInteractionTile(state.grid, attendant.pos, machine)!;
    attendant.pos = { ...adj };
    attendant.state = 'DIAGNOSING';
    attendant.path = [];
    attendant.actionRemainingSec = 0.05;
    attendant.actionTotalSec = 0.05;

    const idx = state.machines.findIndex((m) => m.id === machine.id);
    state.machines[idx] = triggerFault(machine, 'RAM_CLEAR_TILT');

    const ticket: Ticket = {
      id: 't-major',
      machineId: machine.id,
      faultId: 'RAM_CLEAR_TILT',
      severity: 1,
      status: 'ASSIGNED',
      assignedTechId: attendant.id,
      createdAtSec: 0,
      assignedRole: 'attendant',
      triageStatus: 'ATTENDANT_ASSESSING',
    };
    state.tickets = [ticket];
    attendant.assignedTicketId = ticket.id;

    // Attendant finishes assessment -> calls tech -> ticket is gated
    tickTech(attendant, 0.1, state, () => 0.5);
    expect(ticket.triageStatus).toBe('CALLED_TECH');
    expect(ticket.radioCallId).toBeTruthy();
    expect(ticket.radioCallPending).toBe(true);
    expect(isTicketGatedByRadioCall(ticket, state.elapsedSec)).toBe(true);

    // Tech must NOT claim or move while the radio call exchange is still active
    tech.state = 'IDLE';
    tech.assignedTicketId = null;
    const claimedWhileGated = claimNextTicket(
      tech,
      state.tickets,
      state.machines,
      state.grid,
      false,
      undefined,
      false,
      undefined,
      { state },
    );
    expect(claimedWhileGated).toBeNull();
    expect(tech.state).toBe('IDLE');

    // Completing the radio call immediately unlocks dispatch
    const cleared = completeRadioDispatchCall(state, ticket.radioCallId!);
    expect(cleared).toBe(1);
    expect(ticket.radioCallPending).toBe(false);

    const claimedAfterCall = claimNextTicket(
      tech,
      state.tickets,
      state.machines,
      state.grid,
      false,
      undefined,
      false,
      undefined,
      { state },
    );
    expect(claimedAfterCall?.id).toBe(ticket.id);
    expect(tech.state).toBe('WALKING_TO_CABINET');

    // Verify safety timeout clears stale gates automatically
    const staleTicket = {
      ...ticket,
      id: 't-stale',
      radioCallId: 'call-stale',
      radioCallPending: true,
      radioCallGateExpiresAtSec: state.elapsedSec + RADIO_CALL_WEIGHTING_CONFIG.defaultGateTimeoutSec,
    };
    state.tickets = [staleTicket];
    expect(expireStaleRadioDispatchGates(state)).toBe(0);
    state.elapsedSec += RADIO_CALL_WEIGHTING_CONFIG.defaultGateTimeoutSec;
    expect(expireStaleRadioDispatchGates(state)).toBe(1);
    expect(staleTicket.radioCallPending).toBe(false);
  });

  it('weights 4-part under calm load and shifts toward 2-part with queue depth or POWER_FLICKER', () => {
    const calmChance = computeTwoPartRadioChance({ queuedRadioCalls: 0, activeEvents: [] });
    const busyChance = computeTwoPartRadioChance({ queuedRadioCalls: 3, activeEvents: [] });
    const flickerChance = computeTwoPartRadioChance({
      queuedRadioCalls: 0,
      activeEvents: [{ id: 'POWER_FLICKER' }],
    });
    const combinedChance = computeTwoPartRadioChance({
      queuedRadioCalls: 4,
      activeEvents: [{ id: 'POWER_FLICKER' }],
    });

    expect(calmChance).toBe(RADIO_CALL_WEIGHTING_CONFIG.baseTwoPartChance);
    expect(busyChance).toBeGreaterThan(calmChance);
    expect(flickerChance).toBeGreaterThan(busyChance - 0.1);
    expect(combinedChance).toBe(RADIO_CALL_WEIGHTING_CONFIG.maxTwoPartChance);
    expect(hasHighPriorityFloorEvent([{ id: 'VIP_SURGE' }])).toBe(false);
    expect(hasHighPriorityFloorEvent([{ id: 'POWER_FLICKER' }])).toBe(true);

    // Same RNG roll of 0.5 -> 4-part when calm, 2-part under POWER_FLICKER or busy queue
    expect(selectRadioCallFormat({ queuedRadioCalls: 0, activeEvents: [] }, () => 0.5)).toBe('4-part');
    expect(selectRadioCallFormat({ queuedRadioCalls: 2, activeEvents: [] }, () => 0.5)).toBe('2-part');
    expect(
      selectRadioCallFormat({ queuedRadioCalls: 0, activeEvents: [{ id: 'POWER_FLICKER' }] }, () => 0.5),
    ).toBe('2-part');
  });

  it('runs [3, 4] for concise 2-part exchanges and [1, 2, 3, 4] for standard 4-part exchanges', async () => {
    const twoPart = await runRadioExchangeScript({
      startAtTurn: 3,
      isCancelled: () => false,
      hasTech: () => true,
      sleep: async () => undefined,
      getTurn1To2PauseMs: () => 0,
      getTurn2To3PauseMs: () => 0,
      getTurn3To4PauseMs: () => 0,
      playTurn: async () => undefined,
    });
    expect(twoPart.playedTurns).toEqual([3, 4]);
    expect(twoPart.confirmed).toBe(true);

    const fourPart = await runRadioExchangeScript({
      startAtTurn: 1,
      isCancelled: () => false,
      hasTech: () => true,
      sleep: async () => undefined,
      getTurn1To2PauseMs: () => 0,
      getTurn2To3PauseMs: () => 0,
      getTurn3To4PauseMs: () => 0,
      playTurn: async () => undefined,
    });
    expect(fourPart.playedTurns).toEqual([1, 2, 3, 4]);
    expect(fourPart.confirmed).toBe(true);
  });
});
