import { describe, expect, it } from 'vitest';
import { DIAGNOSTIC_TUNING, completeDiagnosticRepair, runDiagnosticAction, startDiagnosticSession } from './diagnostics';
import { FAULT_CATALOG, FAULTS_BY_ID } from './faults';
import { tickMachine, triggerFault } from './machine';
import { SAVE_KEY, SAVE_VERSION, loadWorld, saveWorld } from './storage';
import type { SaveStorage } from './storage';
import { SYMPTOM_MATRIX, getSymptomMappingForFault } from './symptomMatrix';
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

describe('unified multi-root-cause diagnostic workbench', () => {
  it('maps all 10 faults to a unified SYMPTOM_MATRIX entry with masked symptom text', () => {
    for (const fault of FAULT_CATALOG) {
      const mapping = getSymptomMappingForFault(fault.id);
      const entry = SYMPTOM_MATRIX[mapping.symptomId];
      expect(entry).toBeDefined();
      expect(mapping.rootCause.mappedFaultId).toBe(fault.id);
      expect(entry.symptomText.length).toBeGreaterThan(10);
      expect(entry.actions.some((a) => a.severity === 'low')).toBe(true);
    }
  });

  it('starts with symptom matrix metadata, persists across save/load, and migrates legacy saves', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[idx] = triggerFault(state.machines[idx], 'PSU_FAULT');

    const session = startDiagnosticSession(state, 'cab-1', green.id);
    expect(session).not.toBeNull();
    expect(session!.symptomId).toBe('DISPLAY_BLANK');
    expect(session!.hiddenRootCauseId).toBe('failing_psu');
    expect(session!.candidateRootCauseIds).toHaveLength(4);
    expect(session!.rootCauseConfirmed).toBe(false);

    const store = createMemoryStorage();
    expect(saveWorld(state, store)).toBe(true);
    const loaded = loadWorld(store);
    expect(loaded).not.toBeNull();
    expect(loaded!.machines[idx].diagnosticSession?.symptomId).toBe('DISPLAY_BLANK');
    expect(loaded!.machines[idx].diagnosticSession?.hiddenRootCauseId).toBe('failing_psu');

    // Legacy fault without symptomId/hiddenRootCauseId auto-maps on startDiagnosticSession
    const legacy = createDefaultWorld();
    legacy.machines[0] = {
      ...legacy.machines[0],
      state: 'FAULTED',
      activeFaultId: 'BILL_VAL_FAIL',
      symptomId: undefined,
      hiddenRootCauseId: undefined,
      diagnosticSession: undefined,
    };
    const legacyStore = createMemoryStorage();
    legacyStore.setItem(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: legacy }));
    const loadedLegacy = loadWorld(legacyStore)!;
    const migratedSession = startDiagnosticSession(loadedLegacy, 'cab-1', loadedLegacy.techs[1].id)!;
    expect(migratedSession.symptomId).toBe('BV_REJECT');
    expect(migratedSession.hiddenRootCauseId).toBe('faulty_bv_head');
  });

  it('logs wrong-target medium/high checks as red_herring when no breakage rolls, drains stamina, and prevents duplicates', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[idx] = triggerFault(state.machines[idx], 'BUTTON_STUCK');

    startDiagnosticSession(state, 'cab-1', green.id);
    const staminaBefore = green.stamina;
    const elapsedBefore = state.elapsedSec;

    // Button stuck maps to HANDPAY_LOCKUP_STUCK / mechanical_button_jam; recalibrate targets jackpot_verify_fault
    const wrong = runDiagnosticAction(state, 'cab-1', 'hp36_recalibrate', () => 0.99);
    expect(wrong.ok).toBe(true);
    expect(wrong.status).toBe('red_herring');
    expect(wrong.session!.rootCauseConfirmed).toBe(false);
    expect(green.stamina).toBe(staminaBefore - DIAGNOSTIC_TUNING.actionStaminaCost);
    expect(state.elapsedSec).toBe(elapsedBefore + DIAGNOSTIC_TUNING.actionTimeSec);

    const dup = runDiagnosticAction(state, 'cab-1', 'hp36_recalibrate', () => 0.99);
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

    const blocked = runDiagnosticAction(state, 'cab-1', 'bv_swap_head', () => 0.99);
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe('blocked_part');
    expect(blocked.blockedReason).toBe('BLOCKED_NO_PART');
    expect(blocked.missingPart).toBe('BILL_VALIDATOR');
    expect(blocked.session!.blockedReason).toBe('BLOCKED_NO_PART');

    state.partsInventory.BILL_VALIDATOR.good = 1;
    const resumedReady = startDiagnosticSession(state, 'cab-1');
    expect(resumedReady!.blockedReason).toBeUndefined();

    const retry = runDiagnosticAction(state, 'cab-1', 'bv_swap_head', () => 0.99);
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

    const blocked = runDiagnosticAction(state, 'cab-1', 'ram36_force_clear', () => 0.99);
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe('blocked_seal');
    expect(blocked.blockedReason).toBe('BLOCKED_SEAL');

    const repairBlocked = completeDiagnosticRepair(state, 'cab-1');
    expect(repairBlocked.ok).toBe(false);
    expect(repairBlocked.blockedReason).toBe('BLOCKED_SEAL');

    state.inspector.status = 'ON_SITE';
    const resumed = startDiagnosticSession(state, 'cab-1');
    expect(resumed!.blockedReason).toBeUndefined();

    const retry = runDiagnosticAction(state, 'cab-1', 'ram36_force_clear', () => 0.99);
    expect(retry.ok).toBe(true);
    expect(retry.status).toBe('root_cause');
    expect(retry.session!.rootCauseConfirmed).toBe(true);
  });

  it('consumes parts to Core Bin, grants bonus XP vs blind repair, logs MEAL entry, and clears session', () => {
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
    runDiagnosticAction(confirmedState, 'cab-1', 'hp36_check_deck', () => 0.99);

    const confirmedRepair = completeDiagnosticRepair(confirmedState, 'cab-1');
    expect(confirmedRepair.ok).toBe(true);
    expect(confirmedRepair.rootCauseConfirmed).toBe(true);
    expect(confirmedRepair.xpGranted).toBe(DIAGNOSTIC_TUNING.confirmedBonusXp);
    expect(confirmedState.partsInventory.BUTTON_PACK.good).toBe(goodBefore - 1);
    expect(confirmedState.partsInventory.BUTTON_PACK.broken).toBe(brokenBefore + 1);
    expect(confirmedState.machines[idxA].state).toBe('REBOOTING');
    expect(confirmedState.machines[idxA].diagnosticSession).toBeUndefined();
    expect(confirmedState.machines[idxA].symptomId).toBeUndefined();
    expect(confirmedState.machines[idxA].hiddenRootCauseId).toBeUndefined();
    expect(confirmedState.tickets[0].status).toBe('RESOLVED');

    const mealEntry = confirmedState.machines[idxA].mealLog.at(-1)!;
    expect(mealEntry.reason).toBe('DIAG_REPAIR');
    expect(mealEntry.faultId).toBe('BUTTON_STUCK');
    expect(mealEntry.initials).toBe('AL');
    expect(mealEntry.note).toContain('Root cause confirmed');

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

    green.state = 'WALKING_TO_CABINET';
    green.assignedTicketId = ticket.id;
    green.path = [];
    tickTech(green, 0.1, state, () => 0.99);
    expect(state.machines[idx].state).toBe('DIAGNOSING');
    expect(state.machines[idx].faultIdentified).toBe(false);

    ticket.assignedTechId = lead.id;
    lead.state = 'WALKING_TO_CABINET';
    lead.assignedTicketId = ticket.id;
    lead.path = [];
    tickTech(lead, 0.1, state, () => 0.99);
    expect(state.machines[idx].faultIdentified).toBe(true);

    state.machines[idx] = { ...state.machines[idx], state: 'FAULTED', faultIdentified: false };
    startDiagnosticSession(state, 'cab-1', green.id);
    runDiagnosticAction(state, 'cab-1', 'hp36_check_deck', () => 0.99);
    expect(state.machines[idx].faultIdentified).toBe(true);

    completeDiagnosticRepair(state, 'cab-1');
    expect(state.machines[idx].state).toBe('REBOOTING');
    const rebooted = tickMachine(state.machines[idx], 20, () => 0.99).machine;
    expect(rebooted.state).toBe('IDLE');
    expect(rebooted.faultIdentified).toBeUndefined();
    expect(rebooted.symptomId).toBeUndefined();
    expect(rebooted.hiddenRootCauseId).toBeUndefined();
  });
});
