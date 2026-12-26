import { describe, expect, it } from 'vitest';
import { SAVE_KEY, SAVE_VERSION, loadWorld } from './storage';
import { createDefaultWorld, tickWorld, triggerGlobalEvent, triggerJackpotLockup } from './world';
import type { SaveStorage } from './storage';

function makeMemoryStorage(initial?: Record<string, string>): SaveStorage {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

describe('ticket & activeFaultId synchronization', () => {
  it('heals mismatched cab-17 BILL_VAL_JAM vs stale RAM_CLEAR_TILT ticket in tickWorld without throwing', () => {
    const state = createDefaultWorld();
    const base = state.machines[0];
    state.machines.push({
      ...base,
      id: 'cab-17',
      pos: { x: 8, y: 5 },
      state: 'DIAGNOSING',
      activeFaultId: 'BILL_VAL_JAM',
      assignedTechId: 'tech-3',
      inspectorCleared: false,
    });
    const tech = state.techs.find((t) => t.id === 'tech-3')!;
    tech.state = 'DIAGNOSING';
    tech.assignedTicketId = 'ticket-stale';
    tech.actionRemainingSec = 0.05;
    tech.actionTotalSec = 1;
    state.tickets.push({
      id: 'ticket-stale',
      machineId: 'cab-17',
      faultId: 'RAM_CLEAR_TILT',
      severity: 1,
      status: 'ASSIGNED',
      assignedTechId: tech.id,
      createdAtSec: 0,
      assignedRole: 'lead_tech',
      escalated: false,
    });

    expect(() => tickWorld(state, 0.2, () => 0.99)).not.toThrow();

    const stale = state.tickets.find((t) => t.id === 'ticket-stale')!;
    expect(stale.status).toBe('RESOLVED');
    expect(stale.assignedTechId).toBeNull();
    expect(tech.assignedTicketId).toBeNull();
    expect(tech.state).toBe('IDLE');
  });

  it('self-heals stale mismatched tickets and invalid AWAITING_INSPECTOR on loadWorld', () => {
    const state = createDefaultWorld();
    const base = state.machines[0];
    state.machines.push({
      ...base,
      id: 'cab-17',
      pos: { x: 8, y: 5 },
      state: 'AWAITING_INSPECTOR',
      activeFaultId: 'BILL_VAL_JAM',
      assignedTechId: 'tech-3',
      inspectorCleared: false,
    });
    const tech = state.techs.find((t) => t.id === 'tech-3')!;
    tech.state = 'DIAGNOSING';
    tech.assignedTicketId = 'ticket-stale';
    tech.override = { kind: 'ASSIGN_MACHINE', targetMachineId: 'cab-17' };
    state.tickets.push({
      id: 'ticket-stale',
      machineId: 'cab-17',
      faultId: 'RAM_CLEAR_TILT',
      severity: 1,
      status: 'ASSIGNED',
      assignedTechId: tech.id,
      createdAtSec: 0,
    });

    const store = makeMemoryStorage({
      [SAVE_KEY]: JSON.stringify({
        version: SAVE_VERSION,
        savedAt: Date.now(),
        state,
      }),
    });

    const loaded = loadWorld(store)!;
    expect(loaded).not.toBeNull();
    const cab17 = loaded.machines.find((m) => m.id === 'cab-17')!;
    expect(cab17.state).toBe('FAULTED');
    expect(cab17.assignedTechId).toBeNull();

    const stale = loaded.tickets.find((t) => t.id === 'ticket-stale')!;
    expect(stale.status).toBe('RESOLVED');
    expect(stale.assignedTechId).toBeNull();

    const loadedTech = loaded.techs.find((t) => t.id === 'tech-3')!;
    expect(loadedTech.assignedTicketId).toBeNull();
    expect(loadedTech.state).toBe('IDLE');
    expect(loadedTech.override).toBeUndefined();
  });

  it('resolves unresolved tickets when triggerJackpotLockup clears activeFaultId', () => {
    const state = createDefaultWorld();
    const cab = state.machines[0];
    state.machines[0] = { ...cab, state: 'FAULTED', activeFaultId: 'RAM_CLEAR_TILT' };
    state.tickets.push({
      id: 'ticket-old',
      machineId: cab.id,
      faultId: 'RAM_CLEAR_TILT',
      severity: 1,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 0,
    });

    expect(triggerJackpotLockup(state, cab.id, 1500)).toBe(true);
    expect(state.machines[0].activeFaultId).toBeNull();
    expect(state.tickets[0].status).toBe('RESOLVED');
    expect(state.tickets[0].assignedTechId).toBeNull();
  });

  it('resolves stale mismatched tickets when POWER_FLICKER tilts a machine', () => {
    const state = createDefaultWorld();
    const cab = state.machines[0];
    state.machines[0] = { ...cab, state: 'IDLE', activeFaultId: null };
    for (let i = 1; i < state.machines.length; i += 1) {
      state.machines[i] = { ...state.machines[i], state: 'POWERED_OFF' };
    }
    state.tickets.push({
      id: 'ticket-mismatch',
      machineId: cab.id,
      faultId: 'BUTTON_STUCK',
      severity: 2,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 0,
    });

    triggerGlobalEvent(state, 'POWER_FLICKER', () => 0);

    const stale = state.tickets.find((t) => t.id === 'ticket-mismatch');
    if (stale && state.machines[0].activeFaultId !== 'BUTTON_STUCK') {
      expect(stale.status).toBe('RESOLVED');
    }
    const matching = state.tickets.filter(
      (t) =>
        t.machineId === state.machines[0].id &&
        t.status !== 'RESOLVED' &&
        t.faultId === state.machines[0].activeFaultId,
    );
    if (state.machines[0].activeFaultId !== null) {
      expect(matching.length).toBeGreaterThanOrEqual(1);
    }
  });
});
