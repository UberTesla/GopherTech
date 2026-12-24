import { describe, expect, it } from 'vitest';
import { DIAGNOSTIC_CATALOG } from './diagnosticCatalog';
import { DIAGNOSTIC_TUNING, completeDiagnosticRepair, runDiagnosticAction, startDiagnosticSession } from './diagnostics';
import { FAULT_CATALOG, FAULTS_BY_ID } from './faults';
import { tickMachine, triggerFault } from './machine';
import { SAVE_KEY, SAVE_VERSION, loadWorld, saveWorld } from './storage';
import type { SaveStorage } from './storage';
import { tickTech } from './tech';
import { createDefaultWorld } from './world';

function createMemoryStorage(): SaveStorage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}

describe('interactive diagnostic workbench', () => {
  it('defines masked symptoms and branching actions for all 10 faults matching catalog requirements', () => {
    for (const fault of FAULT_CATALOG) {
      const script = DIAGNOSTIC_CATALOG[fault.id];
      expect(script).toBeDefined();
      expect(script.symptom.length).toBeGreaterThan(10);
      expect(script.symptom).not.toContain(fault.id);
      expect(script.actions.length).toBeGreaterThanOrEqual(4);
      expect(script.actions.length).toBeLessThanOrEqual(5);

      const redHerrings = script.actions.filter((a) => a.isRedHerring);
      const rootCauses = script.actions.filter((a) => a.revealsRootCause);
      expect(redHerrings.length).toBeGreaterThanOrEqual(1);
      expect(rootCauses.length).toBe(1);

      const root = rootCauses[0];
      expect(root.requiresPart ?? null).toBe(fault.requiredPart);
      expect(Boolean(root.requiresGamingSeal)).toBe(Boolean(fault.requiresGamingBoard));
    }
  });

  it('starts with a masked symptom, persists across save/load, and loads legacy saves without diagnosticSession', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[idx] = triggerFault(state.machines[idx], 'PSU_FAULT');

    const session = startDiagnosticSession(state, 'cab-1', green.id);
    expect(session).not.toBeNull();
    expect(session!.symptom).not.toContain('PSU_FAULT');
    expect(session!.rootCauseConfirmed).toBe(false);
    expect(session!.actionsTaken).toEqual([]);

    const store = createMemoryStorage();
    expect(saveWorld(state, store)).toBe(true);
    const loaded = loadWorld(store);
    expect(loaded).not.toBeNull();
    expect(loaded!.machines[idx].diagnosticSession?.symptom).toBe(session!.symptom);
    expect(loaded!.machines[idx].diagnosticSession?.techId).toBe(green.id);

    // Simulate a legacy save without diagnosticSession
    const legacy = createDefaultWorld();
    delete legacy.machines[0].diagnosticSession;
    const legacyStore = createMemoryStorage();
    legacyStore.setItem(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: legacy }));
    const loadedLegacy = loadWorld(legacyStore);
    expect(loadedLegacy).not.toBeNull();
    expect(loadedLegacy!.machines[0].diagnosticSession).toBeUndefined();
  });

  it('logs red herrings, drains stamina, advances time, and prevents duplicate completed actions', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[idx] = triggerFault(state.machines[idx], 'BUTTON_STUCK');

    startDiagnosticSession(state, 'cab-1', green.id);
    const redHerring = DIAGNOSTIC_CATALOG.BUTTON_STUCK.actions.find((a) => a.isRedHerring)!;
    const staminaBefore = green.stamina;
    const elapsedBefore = state.elapsedSec;

    const first = runDiagnosticAction(state, 'cab-1', redHerring.id);
    expect(first.ok).toBe(true);
    expect(first.status).toBe('red_herring');
    expect(first.session!.rootCauseConfirmed).toBe(false);
    expect(first.session!.actionsTaken.at(-1)?.status).toBe('red_herring');
    expect(green.stamina).toBe(staminaBefore - DIAGNOSTIC_TUNING.redHerringStaminaCost);
    expect(state.elapsedSec).toBe(elapsedBefore + DIAGNOSTIC_TUNING.redHerringTimeSec);

    const dup = runDiagnosticAction(state, 'cab-1', redHerring.id);
    expect(dup.ok).toBe(false);
    expect(dup.session!.actionsTaken.length).toBe(1);
  });

  it('marks BLOCKED_NO_PART when good stock is empty and unblocks after replenishment', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[idx] = triggerFault(state.machines[idx], 'BILL_VAL_FAIL');
    state.partsInventory.BILL_VALIDATOR.good = 0;

    startDiagnosticSession(state, 'cab-1', green.id);
    const rootAction = DIAGNOSTIC_CATALOG.BILL_VAL_FAIL.actions.find((a) => a.revealsRootCause)!;

    const blocked = runDiagnosticAction(state, 'cab-1', rootAction.id);
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe('blocked_part');
    expect(blocked.blockedReason).toBe('BLOCKED_NO_PART');
    expect(blocked.missingPart).toBe('BILL_VALIDATOR');
    expect(blocked.session!.blockedReason).toBe('BLOCKED_NO_PART');
    expect(blocked.session!.rootCauseConfirmed).toBe(false);

    // Pause/reopen before restock keeps log intact
    const resumedBlocked = startDiagnosticSession(state, 'cab-1');
    expect(resumedBlocked!.actionsTaken.length).toBe(1);
    expect(resumedBlocked!.blockedReason).toBe('BLOCKED_NO_PART');

    // Replenish stock and resume — blocker clears and retry succeeds
    state.partsInventory.BILL_VALIDATOR.good = 1;
    const resumedReady = startDiagnosticSession(state, 'cab-1');
    expect(resumedReady!.blockedReason).toBeUndefined();

    const retry = runDiagnosticAction(state, 'cab-1', rootAction.id);
    expect(retry.ok).toBe(true);
    expect(retry.status).toBe('root_cause');
    expect(retry.session!.rootCauseConfirmed).toBe(true);
  });

  it('marks BLOCKED_SEAL for sealed Gaming faults and unblocks once inspector is ON_SITE', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[idx] = triggerFault(state.machines[idx], 'RAM_CLEAR_TILT');
    state.inspector.status = 'IDLE';

    startDiagnosticSession(state, 'cab-1', lead.id);
    const rootAction = DIAGNOSTIC_CATALOG.RAM_CLEAR_TILT.actions.find((a) => a.revealsRootCause)!;

    const blocked = runDiagnosticAction(state, 'cab-1', rootAction.id);
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe('blocked_seal');
    expect(blocked.blockedReason).toBe('BLOCKED_SEAL');
    expect(blocked.session!.blockedReason).toBe('BLOCKED_SEAL');

    // Attempting repair while sealed is also blocked
    const repairBlocked = completeDiagnosticRepair(state, 'cab-1');
    expect(repairBlocked.ok).toBe(false);
    expect(repairBlocked.blockedReason).toBe('BLOCKED_SEAL');

    // Inspector arrives on-site
    state.inspector.status = 'ON_SITE';
    const resumed = startDiagnosticSession(state, 'cab-1');
    expect(resumed!.blockedReason).toBeUndefined();

    const retry = runDiagnosticAction(state, 'cab-1', rootAction.id);
    expect(retry.ok).toBe(true);
    expect(retry.status).toBe('root_cause');
    expect(retry.session!.rootCauseConfirmed).toBe(true);
  });

  it('consumes parts to Core Bin, grants bonus XP vs blind repair, logs MEAL entry, and clears session', () => {
    // Confirmed root cause path
    const confirmedState = createDefaultWorld();
    const greenA = confirmedState.techs.find((t) => t.role === 'green_tech')!;
    greenA.knownFaults.BUTTON_STUCK = 0;
    const idxA = confirmedState.machines.findIndex((m) => m.id === 'cab-1');
    confirmedState.machines[idxA] = triggerFault(confirmedState.machines[idxA], 'BUTTON_STUCK');
    confirmedState.tickets.push({
      id: 'ticket-diag-1',
      machineId: 'cab-1',
      faultId: 'BUTTON_STUCK',
      severity: FAULTS_BY_ID.BUTTON_STUCK.severity,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 0,
    });
    const goodBefore = confirmedState.partsInventory.BUTTON_PACK.good;
    const brokenBefore = confirmedState.partsInventory.BUTTON_PACK.broken;

    startDiagnosticSession(confirmedState, 'cab-1', greenA.id);
    const rootAction = DIAGNOSTIC_CATALOG.BUTTON_STUCK.actions.find((a) => a.revealsRootCause)!;
    runDiagnosticAction(confirmedState, 'cab-1', rootAction.id);

    const confirmedRepair = completeDiagnosticRepair(confirmedState, 'cab-1');
    expect(confirmedRepair.ok).toBe(true);
    expect(confirmedRepair.rootCauseConfirmed).toBe(true);
    expect(confirmedRepair.xpGranted).toBe(DIAGNOSTIC_TUNING.confirmedBonusXp);
    expect(greenA.knownFaults.BUTTON_STUCK).toBe(DIAGNOSTIC_TUNING.confirmedBonusXp);
    expect(confirmedState.partsInventory.BUTTON_PACK.good).toBe(goodBefore - 1);
    expect(confirmedState.partsInventory.BUTTON_PACK.broken).toBe(brokenBefore + 1);
    expect(confirmedState.machines[idxA].state).toBe('REBOOTING');
    expect(confirmedState.machines[idxA].diagnosticSession).toBeUndefined();
    expect(confirmedState.tickets[0].status).toBe('RESOLVED');

    const mealEntry = confirmedState.machines[idxA].mealLog.at(-1)!;
    expect(mealEntry.reason).toBe('DIAG_REPAIR');
    expect(mealEntry.faultId).toBe('BUTTON_STUCK');
    expect(mealEntry.initials).toBe('AL');
    expect(mealEntry.note).toContain('Root cause confirmed');

    // Blind repair path grants reduced XP
    const blindState = createDefaultWorld();
    const greenB = blindState.techs.find((t) => t.role === 'green_tech')!;
    greenB.knownFaults.BUTTON_STUCK = 0;
    const idxB = blindState.machines.findIndex((m) => m.id === 'cab-1');
    blindState.machines[idxB] = triggerFault(blindState.machines[idxB], 'BUTTON_STUCK');

    startDiagnosticSession(blindState, 'cab-1', greenB.id);
    const blindRepair = completeDiagnosticRepair(blindState, 'cab-1');
    expect(blindRepair.ok).toBe(true);
    expect(blindRepair.rootCauseConfirmed).toBe(false);
    expect(blindRepair.xpGranted).toBe(DIAGNOSTIC_TUNING.blindRepairXp);
    expect(blindRepair.xpGranted).toBeLessThan(confirmedRepair.xpGranted);
    expect(greenB.knownFaults.BUTTON_STUCK).toBe(DIAGNOSTIC_TUNING.blindRepairXp);
    expect(blindState.machines[idxB].diagnosticSession).toBeUndefined();
  });

  it('keeps faultIdentified false until a knowledgeable tech arrives or root cause is confirmed, then clears on reboot', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    green.knownFaults.BUTTON_STUCK = 0;

    const idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[idx] = triggerFault(state.machines[idx], 'BUTTON_STUCK');
    expect(state.machines[idx].faultIdentified).toBe(false);

    const ticket = {
      id: 'ticket-ident-1',
      machineId: 'cab-1',
      faultId: 'BUTTON_STUCK' as const,
      severity: FAULTS_BY_ID.BUTTON_STUCK.severity,
      status: 'ASSIGNED' as const,
      assignedTechId: green.id,
      createdAtSec: 0,
    };
    state.tickets.push(ticket);

    // Unmastered green_tech arriving keeps faultIdentified false
    green.state = 'WALKING_TO_CABINET';
    green.assignedTicketId = ticket.id;
    green.path = [];
    tickTech(green, 0.1, state, () => 0.99);
    expect(state.machines[idx].state).toBe('DIAGNOSING');
    expect(state.machines[idx].faultIdentified).toBe(false);

    // Lead tech arriving knows the tilt and identifies it immediately
    ticket.assignedTechId = lead.id;
    lead.state = 'WALKING_TO_CABINET';
    lead.assignedTicketId = ticket.id;
    lead.path = [];
    tickTech(lead, 0.1, state, () => 0.99);
    expect(state.machines[idx].faultIdentified).toBe(true);

    // Confirming root cause via workbench also sets faultIdentified = true
    state.machines[idx] = { ...state.machines[idx], state: 'FAULTED', faultIdentified: false };
    startDiagnosticSession(state, 'cab-1', green.id);
    const rootAction = DIAGNOSTIC_CATALOG.BUTTON_STUCK.actions.find((a) => a.revealsRootCause)!;
    runDiagnosticAction(state, 'cab-1', rootAction.id);
    expect(state.machines[idx].faultIdentified).toBe(true);

    // Reboot completion clears faultIdentified
    completeDiagnosticRepair(state, 'cab-1');
    expect(state.machines[idx].state).toBe('REBOOTING');
    const rebooted = tickMachine(state.machines[idx], 20, () => 0.99).machine;
    expect(rebooted.state).toBe('IDLE');
    expect(rebooted.faultIdentified).toBeUndefined();
  });
});
