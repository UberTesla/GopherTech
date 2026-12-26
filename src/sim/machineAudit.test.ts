import { describe, expect, it } from 'vitest';
import { assignPatron, setAwaitingInspector, startDiagnosis, triggerFault } from './machine';
import { spawnPatronToIdleMachine } from './patron';
import {
  MACHINE_AUDIT_TUNING,
  appendMealEntry,
  applyGamingFine,
  cancelMachineAudit,
  completeMachineAudit,
  createDefaultWorld,
  getGamingMood,
  getStaffInitials,
  requestMachineAudit,
  resolveCoinTest,
  runGamingAuditChecks,
  setCabinetParHold,
  setMachineDenom,
  suspendStaff,
} from './world';

describe('Task 42: Single-Machine Audit & Remediation', () => {
  it('spot-audits (audit_only) without mutating MEAL !, Coin Test, fine-OOS, or unflaggedSealIssue', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const green = state.techs.find((t) => t.role === 'green_tech')!;

    // cab-1: MEAL ! + unflaggedSealIssue
    appendMealEntry(state.machines[0], {
      timestampSec: state.elapsedSec,
      initials: getStaffInitials(green),
      role: green.role,
      reason: 'DIAG',
      missedSignOff: true,
    });
    state.machines[0].unflaggedSealIssue = true;
    const req1 = requestMachineAudit(state, state.machines[0].id, 'audit_only');
    expect(req1.ok).toBe(true);
    const res1 = completeMachineAudit(state, state.machines[0].id, lead);
    expect(res1.status).toBe('flagged');
    expect(res1.mealReconciled).toBe(0);
    expect(state.machines[0].unflaggedSealIssue).toBe(true);
    expect(state.machines[0].mealLog.some((e) => e.missedSignOff)).toBe(true);
    expect(state.machines[0].lastAudited?.status).toBe('flagged');

    // cab-2: fine-OOS + needsCoinTest stays unchanged
    applyGamingFine(state, 'major', 'Seal miss', state.machines[1].id);
    state.machines[1].needsCoinTest = true;
    const req2 = requestMachineAudit(state, state.machines[1].id, 'audit_only');
    expect(req2.ok).toBe(true);
    const res2 = completeMachineAudit(state, state.machines[1].id, lead);
    expect(res2.status).toBe('flagged');
    expect(state.machines[1].oosReason).toBe('fine');
    expect(state.machines[1].needsCoinTest).toBe(true);
  });

  it('verifies a clean machine without forcing NEEDS_COIN_TEST and leaves other cabinets untouched', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const cab = state.machines[0];
    const other = state.machines[1];
    state.machines[0] = { ...cab, state: 'IDLE', activeFaultId: null, needsCoinTest: false };

    const req = requestMachineAudit(state, cab.id, 'remediate');
    expect(req.ok).toBe(true);
    const res = completeMachineAudit(state, cab.id, lead);
    expect(res.ok).toBe(true);
    expect(res.status).toBe('verified');
    expect(res.escalatedToCoinTest).toBe(false);
    expect(state.machines[0].needsCoinTest).toBeFalsy();
    expect(state.machines[0].lastAudited?.status).toBe('verified');
    expect(other.lastAudited).toBeUndefined();
    expect(state.auditLog).toBeUndefined(); // does NOT trigger full-floor runInternalAudit
  });

  it('remediates MEAL ! and fine-OOS with addendum, coaching log, coin test escalation, and promotes verified on pass', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const green = state.techs.find((t) => t.role === 'green_tech')!;

    // cab-1: MEAL ! attributed to green tech
    appendMealEntry(state.machines[0], {
      timestampSec: state.elapsedSec,
      initials: getStaffInitials(green),
      role: green.role,
      reason: 'DIAG',
      missedSignOff: true,
    });
    const origCount = state.machines[0].mealLog.length;

    const rem1 = completeMachineAudit(state, state.machines[0].id, lead);
    expect(rem1.mealReconciled).toBe(1);
    expect(rem1.escalatedToCoinTest).toBe(true);
    expect(state.machines[0].mealLog.length).toBe(origCount + 1); // addendum preserved history
    expect(state.machines[0].mealLog.at(-1)?.reason).toBe('AUDIT_ADDENDUM');
    expect(state.machines[0].mealLog.some((e) => e.missedSignOff)).toBe(false);
    expect(state.disciplineLog?.some((e) => e.staffId === green.id && e.issuedBy === 'internal_audit' && e.action === 'coaching')).toBe(true);
    expect(state.machines[0].needsCoinTest).toBe(true);
    expect(state.machines[0].coinTestOrigin).toBe('audit');
    expect(state.machines[0].oosReason).toBe('coin_test');
    expect(state.machines[0].lastAudited?.status).toBe('flagged');

    // Passing coin test promotes lastAudited.status to 'verified' & clears OOS
    const pass1 = resolveCoinTest(state, state.machines[0].id, lead.id, () => 0.99);
    expect(pass1.passed).toBe(true);
    expect(pass1.returnedToService).toBe(true);
    expect(state.machines[0].oosReason).toBeUndefined();
    expect(state.machines[0].lastAudited?.status).toBe('verified');

    // cab-2: fine-OOS escalates with origin 'fine'
    applyGamingFine(state, 'major', 'Tampered seal', state.machines[1].id);
    const rem2 = completeMachineAudit(state, state.machines[1].id, lead);
    expect(rem2.escalatedToCoinTest).toBe(true);
    expect(state.machines[1].needsCoinTest).toBe(true);
    expect(state.machines[1].coinTestOrigin).toBe('fine');
    expect(state.machines[1].oosReason).toBe('coin_test');

    // Failing coin test keeps out of play and invalidates lastAudited
    const fail2 = resolveCoinTest(state, state.machines[1].id, lead.id, () => 0.01);
    expect(fail2.passed).toBe(false);
    expect(fail2.returnedToService).toBe(false);
    expect(state.machines[1].lastAudited).toBeUndefined();
    expect(state.machines[1].needsCoinTest).toBe(true);
  });

  it('holds unflaggedSealIssue for Gaming with goodwill bump, blocks disputedJackpot, and skips fines on verified cabs', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const moodBefore = getGamingMood(state);

    // Unflagged seal issue -> OOS — AWAITING GAMING + self-report bonus once
    state.machines[0].unflaggedSealIssue = true;
    const sealRes = completeMachineAudit(state, state.machines[0].id, lead);
    expect(sealRes.heldForGaming).toBe(true);
    expect(sealRes.selfReportBonus).toBe(MACHINE_AUDIT_TUNING.selfReportSealMoodBonus);
    expect(state.machines[0].state).toBe('OUT_OF_SERVICE');
    expect(state.machines[0].oosReason).toBe('gaming');
    expect(state.machines[0].unflaggedSealIssue).toBe(false);
    expect(getGamingMood(state)).toBe(moodBefore + MACHINE_AUDIT_TUNING.selfReportSealMoodBonus);

    // Disputed jackpot blocks remediation
    state.machines[1].diagnosticCase = {
      symptomId: 'REEL_TILT_DEEP',
      hiddenRootCauseId: 'rc-dispute',
      stage: 'triage',
      remainingSuspectIds: ['rc-dispute'],
      clues: [],
      stepsTaken: [],
      intermittent: false,
      disputedJackpot: true,
      soaked: false,
      isRepeatCall: false,
      repeatCount: 0,
      startedAtSec: 0,
    };
    const disputedReq = requestMachineAudit(state, state.machines[1].id, 'remediate');
    expect(disputedReq.ok).toBe(false);
    expect(disputedReq.reason).toContain('Disputed jackpot');

    // Verified cabinet skips Gaming audit fine checks
    state.machines[2] = {
      ...state.machines[2],
      state: 'IDLE',
      activeFaultId: null,
      needsCoinTest: false,
      lastAudited: { t: 10, day: 1, shift: 'day', byTechId: lead.id, status: 'verified' },
    };
    expect(runGamingAuditChecks(state)).toBe(0);
  });

  it('invalidates lastAudited on par/denom change, MEAL !, fine-OOS, and Gaming seal state', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const markVerified = (idx: number) => {
      state.machines[idx] = {
        ...state.machines[idx],
        state: 'IDLE',
        activeFaultId: null,
        lastAudited: { t: 1, day: 1, shift: 'day', byTechId: lead.id, status: 'verified' },
      };
    };

    markVerified(0);
    setCabinetParHold(state, state.machines[0].id, 9.5);
    expect(state.machines[0].lastAudited).toBeUndefined();

    markVerified(1);
    setMachineDenom(state, state.machines[1].id, 1);
    expect(state.machines[1].lastAudited).toBeUndefined();

    markVerified(2);
    appendMealEntry(state.machines[2], {
      timestampSec: 5,
      initials: 'JD',
      role: 'green_tech',
      reason: 'DIAG',
      missedSignOff: true,
    });
    expect(state.machines[2].lastAudited).toBeUndefined();

    markVerified(3);
    applyGamingFine(state, 'major', 'Violation', state.machines[3].id);
    expect(state.machines[3].lastAudited).toBeUndefined();

    const sealed = setAwaitingInspector(
      startDiagnosis(
        {
          ...triggerFault(state.machines[4], 'RAM_CLEAR_TILT'),
          lastAudited: { t: 1, day: 1, shift: 'day', byTechId: lead.id, status: 'verified' },
        },
        lead.id,
      ),
    );
    expect(sealed.lastAudited).toBeUndefined();
  });

  it('rejects gracefully with no eligible auditor, guards occupied seat, and supports cancel', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;

    // Occupied seat requires confirmation
    const patron = spawnPatronToIdleMachine(state, 'p-occ', () => 0.5, 'gold')!;
    state.machines[0] = assignPatron(state.machines[0], patron.id);
    patron.targetMachineId = state.machines[0].id;
    patron.state = 'PLAYING';
    const occReq = requestMachineAudit(state, state.machines[0].id, 'audit_only');
    expect(occReq.ok).toBe(false);
    expect(occReq.requiresSeatConfirm).toBe(true);

    const confirmed = requestMachineAudit(state, state.machines[0].id, 'audit_only', { forceClearSeat: true });
    expect(confirmed.ok).toBe(true);
    expect(state.machines[0].pendingAudit).toBeDefined();
    expect(cancelMachineAudit(state, state.machines[0].id)).toBe(true);
    expect(state.machines[0].pendingAudit).toBeUndefined();

    // No eligible Lead/Tech II -> rejected cleanly
    suspendStaff(state, lead.id, 'Testing');
    const noAuditor = requestMachineAudit(state, state.machines[1].id, 'remediate');
    expect(noAuditor.ok).toBe(false);
    expect(noAuditor.reason).toContain('Lead Tech or Tech II');
  });
});
