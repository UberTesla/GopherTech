import { describe, expect, it } from 'vitest';
import {
  AMBIGUOUS_SYMPTOM_IDS,
  SEVERITY_RISK_TUNING,
  SYMPTOM_MATRIX,
  computeActionBreakageChance,
  createDefaultWorld,
  getPairedMentor,
  getRelevantActionIdsForSuspect,
  getSymptomMappingForFault,
  isPolicyEffective,
  runAutoPairTraineesCheck,
  runDiagnosticAction,
  setFloorPolicy,
  spawnAmbiguousTilt,
  startDiagnosticSession,
  tryAutoPairTrainee,
} from './world';
import { claimNextTicket, tickTech } from './tech';

describe('Task 36: Multi-Root-Cause Diagnostic Workbench & autoPairTrainees', () => {
  it('defines 3-4 hidden root causes for all 6 ambiguous symptoms and narrows via low-severity checks', () => {
    for (const sId of AMBIGUOUS_SYMPTOM_IDS) {
      const entry = SYMPTOM_MATRIX[sId];
      expect(entry.rootCauses.length).toBeGreaterThanOrEqual(3);
      expect(entry.rootCauses.length).toBeLessThanOrEqual(4);
      expect(entry.actions.some((a) => a.severity === 'low')).toBe(true);
      expect(entry.actions.some((a) => a.severity === 'medium')).toBe(true);
      expect(entry.actions.some((a) => a.severity === 'high')).toBe(true);
    }

    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const cabId = spawnAmbiguousTilt(state, 'BV_REJECT', {
      machineId: 'cab-1',
      rootCauseId: 'faulty_bv_head',
    })!;
    expect(cabId).toBe('cab-1');

    const session = startDiagnosticSession(state, cabId, green.id)!;
    expect(session.symptomId).toBe('BV_REJECT');
    expect(session.candidateRootCauseIds).toHaveLength(4);
    expect(session.rootCauseConfirmed).toBe(false);

    // Three low-severity diagnostics rule out the other 3 causes and confirm faulty_bv_head
    const r1 = runDiagnosticAction(state, cabId, 'bv_clean_optics', () => 0.99);
    expect(r1.status).toBe('ok');
    expect(session.candidateRootCauseIds).toHaveLength(3);

    const r2 = runDiagnosticAction(state, cabId, 'bv_check_stacker', () => 0.99);
    expect(r2.status).toBe('ok');
    expect(session.candidateRootCauseIds).toHaveLength(2);

    const r3 = runDiagnosticAction(state, cabId, 'bv_measure_dc', () => 0.99);
    expect(r3.status).toBe('root_cause');
    expect(session.candidateRootCauseIds).toEqual(['faulty_bv_head']);
    expect(session.rootCauseConfirmed).toBe(true);
  });

  it('scales breakage risk by severity and separates Tech 0 shadowing from Tech I+ discipline', () => {
    const state = createDefaultWorld();
    const t0 = state.techs.find((t) => t.role === 'green_tech')!;
    t0.techTier = '0';
    t0.knownFaults.BILL_VAL_FAIL = 100;

    const highUnpaired = computeActionBreakageChance('high', t0, 'BILL_VAL_FAIL', false, 4);
    const medUnpaired = computeActionBreakageChance('medium', t0, 'BILL_VAL_FAIL', false, 4);
    const lowUnpaired = computeActionBreakageChance('low', t0, 'BILL_VAL_FAIL', false, 4);
    expect(lowUnpaired).toBeLessThanOrEqual(SEVERITY_RISK_TUNING.low.max);
    expect(medUnpaired).toBeGreaterThanOrEqual(SEVERITY_RISK_TUNING.medium.min);
    expect(highUnpaired).toBeGreaterThanOrEqual(SEVERITY_RISK_TUNING.high.min);

    // Tech 0 blind high-severity swap -> broken Core Bin, MEAL !, shadowRequiredRemaining (NO discipline write-up)
    state.partsInventory.BILL_VALIDATOR.good = 3;
    state.partsInventory.BILL_VALIDATOR.broken = 0;
    const cab1 = spawnAmbiguousTilt(state, 'BV_REJECT', {
      machineId: 'cab-1',
      rootCauseId: 'dirty_optical_lenses',
    })!;
    startDiagnosticSession(state, cab1, t0.id);
    const resT0 = runDiagnosticAction(state, cab1, 'bv_swap_head', () => 0);
    expect(resT0.status).toBe('broken_part');
    expect(state.partsInventory.BILL_VALIDATOR.good).toBe(2);
    expect(state.partsInventory.BILL_VALIDATOR.broken).toBe(1);
    expect(state.machines[0].metrics.rootCauseFlagged).toBe(true);
    expect(state.machines[0].mealLog.at(-1)?.missedSignOff).toBe(true);
    expect(t0.disciplineLevel ?? 0).toBe(0);
    expect(t0.shadowRequiredRemaining ?? 0).toBeGreaterThan(0);

    // Tech I+ blind high-severity swap -> discipline escalation & disciplineLog entry
    t0.techTier = 'I';
    t0.shadowRequiredRemaining = 0;
    const discBefore = state.disciplineLog?.length ?? 0;
    const cab2 = spawnAmbiguousTilt(state, 'BV_REJECT', {
      machineId: 'cab-2',
      rootCauseId: 'dirty_optical_lenses',
    })!;
    startDiagnosticSession(state, cab2, t0.id);
    const resT1 = runDiagnosticAction(state, cab2, 'bv_swap_head', () => 0);
    expect(resT1.status).toBe('broken_part');
    expect(t0.disciplineLevel).toBeGreaterThanOrEqual(1);
    expect((state.disciplineLog?.length ?? 0)).toBeGreaterThan(discBefore);
  });

  it('autoPairTrainees pairs Tech 0 with an idle Lead/Tech II and defers risky calls when none is free', () => {
    const state = createDefaultWorld();
    setFloorPolicy(state, 'autoPairTrainees', true);
    expect(isPolicyEffective(state, 'autoPairTrainees')).toBe(true);

    const trainee = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    trainee.techTier = '0';
    trainee.pairedWithTechId = undefined;
    lead.pairedWithTechId = undefined;
    lead.state = 'IDLE';

    const paired = tryAutoPairTrainee(state, trainee);
    expect(paired?.id).toBe(lead.id);
    expect(getPairedMentor(state, trainee)?.id).toBe(lead.id);

    // When all senior mentors are busy, trainee defers severity<=2 ticket when diagnosticFirst is off
    trainee.pairedWithTechId = undefined;
    lead.pairedWithTechId = undefined;
    lead.state = 'REPAIRING';
    setFloorPolicy(state, 'diagnosticFirst', false);

    const cab = state.machines[0];
    state.machines[0] = { ...cab, state: 'FAULTED', activeFaultId: 'PSU_FAULT' };
    state.tickets.push({
      id: 'ticket-heavy',
      machineId: cab.id,
      faultId: 'PSU_FAULT',
      severity: 1,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 0,
    });

    expect(runAutoPairTraineesCheck(state)).toBe(0);
    expect(
      claimNextTicket(state.techs.find((t) => t.id === trainee.id)!, state.tickets, state.machines, state.grid, false, 'MALFUNCTIONS', false, {
        deferUnpairedTrainee: true,
        allowDiagFirst: false,
      }),
    ).toBeNull();

    // tickTech also safely leaves the trainee IDLE without crashing
    trainee.state = 'IDLE';
    tickTech(trainee, 0.2, state, () => 0.9);
    expect(trainee.assignedTicketId).toBeNull();
  });

  it('links every suspect in every symptom to at least one diagnostic action for hover highlighting', () => {
    for (const sId of AMBIGUOUS_SYMPTOM_IDS) {
      const entry = SYMPTOM_MATRIX[sId];
      for (const rc of entry.rootCauses) {
        const ids = getRelevantActionIdsForSuspect(sId, rc.id);
        expect(ids.length).toBeGreaterThanOrEqual(1);
      }
    }
    expect(getSymptomMappingForFault('RAM_CLEAR_TILT').rootCause.requiresGamingSeal).toBe(true);
    expect(getSymptomMappingForFault('BILL_VAL_FAIL').rootCause.requiredPart).toBe('BILL_VALIDATOR');
  });
});
