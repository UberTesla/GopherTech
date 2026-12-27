import { describe, expect, it } from 'vitest';
import { triggerFault } from './machine';
import { assignTechToMachine, releaseTechAssignments } from './overrides';
import { SAVE_KEY, loadWorld, saveWorld } from './storage';
import type { SaveStorage } from './storage';
import {
  canAttendantHandleFault,
  createDefaultWorld,
  resetDispatchResponsibilities,
  setAttendantFirstDispatch,
  setAttendantResponsibility,
  tickWorld,
} from './world';

function makeMemoryStorage(): SaveStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

describe('Attendant/Tech responsibility split & attendant-first triage', () => {
  it('assesses and resolves attendant-scope faults silently with zero radio events', () => {
    const state = createDefaultWorld();
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    state.techs = [attendant, lead];
    state.radioEvents = [];

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'TITO_PAPER_OUT');

    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (state.machines[cabIdx].activeFaultId === null) break;
    }

    expect(state.machines[cabIdx].activeFaultId).toBeNull();
    expect(state.radioEvents.length).toBe(0);
    const ticket = state.tickets.find((t) => t.machineId === 'cab-1')!;
    expect(ticket.status).toBe('RESOLVED');
    expect(ticket.triageStatus).toBe('HANDLED_BY_ATTENDANT');
  });

  it('assesses tech-scope faults first, radios call_tech, and tech responds with tech_roger', () => {
    const state = createDefaultWorld();
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    attendant.pos = { x: 2, y: 1 };
    state.techs = [attendant, lead];
    state.radioEvents = [];

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'TOUCH_DRIFT');

    // First tick creates PENDING_ATTENDANT ticket with zero immediate radio call
    tickWorld(state, 0.1, () => 0.99);
    const ticket = state.tickets.find((t) => t.machineId === 'cab-1')!;
    expect(ticket.triageStatus).toBe('PENDING_ATTENDANT');
    expect(state.radioEvents.length).toBe(0);

    // Advance until attendant assesses, calls tech, and lead claims (emitting tech_roger)
    for (let step = 0; step < 200; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if ((state.radioEvents?.length ?? 0) >= 2) break;
    }

    const events = state.radioEvents ?? [];
    expect(events.length).toBe(2);
    expect(events[0].kind).toBe('call_tech');
    expect(events[0].speakerStaffId).toBe(attendant.id);
    expect(events[0].faultId).toBe('TOUCH_DRIFT');

    expect(events[1].kind).toBe('tech_roger');
    expect(events[1].speakerStaffId).toBe(lead.id);
    expect(events[1].callerStaffId).toBe(attendant.id);
    expect(events[1].callId).toBe(events[0].id);
    expect(ticket.triageStatus).toBe('CALLED_TECH');
    expect(ticket.radioCallId).toBe(events[0].id);
    expect(ticket.rogerSent).toBe(true);
  });

  it('emits at most one tech_roger response per call across takeovers and re-claims', () => {
    const state = createDefaultWorld();
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    attendant.pos = { x: 2, y: 1 };
    state.techs = [attendant, green];
    state.radioEvents = [];

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'BUTTON_STUCK');

    // Attendant assesses & calls tech; green tech claims & emits the single tech_roger
    for (let step = 0; step < 200; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if ((state.radioEvents?.length ?? 0) >= 2) break;
    }
    const callEvents = (state.radioEvents ?? []).filter((e) => e.kind === 'call_tech');
    const rogerEvents = (state.radioEvents ?? []).filter((e) => e.kind === 'tech_roger');
    expect(callEvents.length).toBe(1);
    expect(rogerEvents.length).toBe(1);
    expect(rogerEvents[0].callId).toBe(callEvents[0].id);

    // Release green tech and have lead tech re-claim + manually dispatch — still only 1 roger
    releaseTechAssignments(state, green);
    green.state = 'IDLE';
    state.techs = [attendant, green, lead];
    const ticket = state.tickets.find((t) => t.machineId === 'cab-1')!;
    expect(assignTechToMachine(state, lead.id, 'cab-1')).toBe(true);
    releaseTechAssignments(state, lead);
    lead.state = 'IDLE';
    for (let step = 0; step < 60; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (ticket.status === 'ASSIGNED') break;
    }

    expect((state.radioEvents ?? []).filter((e) => e.kind === 'call_tech').length).toBe(1);
    expect((state.radioEvents ?? []).filter((e) => e.kind === 'tech_roger').length).toBe(1);

    // Manual tech assignment to an un-called PENDING_ATTENDANT ticket emits 0 tech_roger events
    const s2 = createDefaultWorld();
    s2.radioEvents = [];
    const lead2 = s2.techs.find((t) => t.role === 'lead_tech')!;
    const c2Idx = s2.machines.findIndex((m) => m.id === 'cab-1');
    s2.machines[c2Idx] = triggerFault(s2.machines[c2Idx], 'TOUCH_DRIFT');
    s2.tickets.push({
      id: 'ticket-manual-no-call',
      machineId: 'cab-1',
      faultId: 'TOUCH_DRIFT',
      severity: 3,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 0,
      assignedRole: 'attendant',
      triageStatus: 'PENDING_ATTENDANT',
      escalated: false,
    });
    expect(assignTechToMachine(s2, lead2.id, 'cab-1')).toBe(true);
    expect((s2.radioEvents ?? []).filter((e) => e.kind === 'tech_roger').length).toBe(0);
  });

  it('allows toggling eligible faults between Attendant and Tech while locking hardware/seal faults', () => {
    const state = createDefaultWorld();
    expect(canAttendantHandleFault(state, 'DOOR_OPEN_TILT')).toBe(false);
    expect(setAttendantResponsibility(state, 'DOOR_OPEN_TILT', true)).toBe(true);
    expect(canAttendantHandleFault(state, 'DOOR_OPEN_TILT')).toBe(true);

    expect(canAttendantHandleFault(state, 'BILL_VAL_JAM')).toBe(true);
    expect(setAttendantResponsibility(state, 'BILL_VAL_JAM', false)).toBe(true);
    expect(canAttendantHandleFault(state, 'BILL_VAL_JAM')).toBe(false);

    // Locked hardware / compliance faults cannot be delegated to attendants
    expect(setAttendantResponsibility(state, 'PSU_FAULT', true)).toBe(false);
    expect(canAttendantHandleFault(state, 'PSU_FAULT')).toBe(false);
    expect(setAttendantResponsibility(state, 'RAM_CLEAR_TILT', true)).toBe(false);
    expect(canAttendantHandleFault(state, 'RAM_CLEAR_TILT')).toBe(false);

    // Delegated DOOR_OPEN_TILT is resolved silently by the attendant
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    state.techs = [attendant, lead];
    state.radioEvents = [];
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'DOOR_OPEN_TILT');

    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (state.machines[cabIdx].activeFaultId === null) break;
    }
    expect(state.machines[cabIdx].activeFaultId).toBeNull();
    expect(state.radioEvents.length).toBe(0);

    // Resetting restores defaults
    resetDispatchResponsibilities(state);
    expect(canAttendantHandleFault(state, 'DOOR_OPEN_TILT')).toBe(false);
    expect(canAttendantHandleFault(state, 'BILL_VAL_JAM')).toBe(true);
  });

  it('routes directly to techs when attendant-first triage is off or no attendant is on duty', () => {
    const state = createDefaultWorld();
    setAttendantFirstDispatch(state, false);
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'PSU_FAULT');

    tickWorld(state, 0.1, () => 0.99);
    const ticket = state.tickets.find((t) => t.machineId === 'cab-1')!;
    expect(ticket.triageStatus).toBeUndefined();
    expect(ticket.assignedRole).toBe('lead_tech');

    // Solo-tech fallback when an attendant-first ticket exists with no attendant on duty
    const solo = createDefaultWorld();
    const attendant = solo.techs.find((t) => t.role === 'attendant')!;
    const lead = solo.techs.find((t) => t.role === 'lead_tech')!;
    const c2Idx = solo.machines.findIndex((m) => m.id === 'cab-1');
    solo.machines[c2Idx] = triggerFault(solo.machines[c2Idx], 'TOUCH_DRIFT');
    solo.tickets.push({
      id: 'ticket-solo-fallback',
      machineId: 'cab-1',
      faultId: 'TOUCH_DRIFT',
      severity: 3,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: solo.elapsedSec,
      assignedRole: 'attendant',
      triageStatus: 'PENDING_ATTENDANT',
      escalated: false,
    });
    expect(attendant.role).toBe('attendant');
    solo.techs = [lead];
    for (let step = 0; step < 300; step += 1) {
      tickWorld(solo, 0.1, () => 0.99);
      if (solo.machines[c2Idx].activeFaultId === null) break;
    }
    expect(solo.machines[c2Idx].activeFaultId).toBeNull();
  });

  it('persists dispatch config and strips transient radioEvents across save/load', () => {
    const state = createDefaultWorld();
    setAttendantFirstDispatch(state, false);
    setAttendantResponsibility(state, 'DOOR_OPEN_TILT', true);
    state.radioEvents = [
      {
        id: 'radio-test',
        kind: 'call_tech',
        machineId: 'cab-1',
        faultId: 'PSU_FAULT',
        speakerStaffId: 'tech-1',
        speakerName: 'Mia',
        speakerRole: 'attendant',
      },
    ];

    const store = makeMemoryStorage();
    expect(saveWorld(state, store)).toBe(true);
    const loaded = loadWorld(store)!;
    expect(loaded).not.toBeNull();
    expect(loaded.attendantFirstDispatch).toBe(false);
    expect(canAttendantHandleFault(loaded, 'DOOR_OPEN_TILT')).toBe(true);
    expect(loaded.radioEvents).toEqual([]);
    expect(store.getItem(SAVE_KEY)).toBeTruthy();
  });
});
