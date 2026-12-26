import { describe, expect, it } from 'vitest';
import { triggerFault } from './machine';
import { getMealInkClass } from './meal';
import { spawnPatronToIdleMachine } from './patron';
import {
  HR_COMPLIANCE_TUNING,
  clearDisciplineStep,
  completeDiagnosticRepair,
  createDefaultWorld,
  deployStoredMachine,
  forceReopenWithoutCoinTest,
  getMealInitialsForTech,
  getPromotionEligibility,
  issueDiscipline,
  moveMachine,
  pairTechs,
  placeTile,
  reinstateStaff,
  runCoinTest,
  startDiagnosticSession,
  storeMachine,
  suspendStaff,
  swapPartFromDonor,
  tickWorld,
  unpairTech,
} from './world';

describe('tech pairing, progressive discipline, suspend staff, and coin-test compliance gate', () => {
  it('pairTechs and unpairTech boost XP, log dual initials in red ink, and prevent orphaned links', () => {
    const state = createDefaultWorld();
    const trainee = state.techs.find((t) => t.role === 'green_tech')!;
    const mentor = state.techs.find((t) => t.role === 'lead_tech')!;
    trainee.knownFaults.BUTTON_STUCK = 0;

    expect(pairTechs(state, trainee.id, mentor.id)).toBe(true);
    expect(trainee.pairedWithTechId).toBe(mentor.id);
    expect(mentor.pairedWithTechId).toBe(trainee.id);
    expect(getMealInitialsForTech(state, trainee)).toBe('AL+MV');

    const idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[idx] = triggerFault(state.machines[idx], 'BUTTON_STUCK');
    startDiagnosticSession(state, 'cab-1', trainee.id);
    const res = completeDiagnosticRepair(state, 'cab-1');
    expect(res.ok).toBe(true);
    expect(res.xpGranted).toBeGreaterThan(35);

    const lastMeal = state.machines[idx].mealLog.at(-1)!;
    expect(lastMeal.initials).toBe('AL+MV');
    expect(getMealInkClass(lastMeal)).toBe('meal-ink-tech');

    unpairTech(state, trainee.id);
    expect(trainee.pairedWithTechId).toBeUndefined();
    expect(mentor.pairedWithTechId).toBeUndefined();
    expect(getMealInitialsForTech(state, trainee)).toBe('AL');
  });

  it('protects Tech 0 with shadowRequiredRemaining while Tech I+ gets progressive discipline and frozen promotion at level 2', () => {
    const state = createDefaultWorld();
    const t0 = state.techs.find((t) => t.role === 'green_tech')!;
    t0.techTier = '0';

    expect(issueDiscipline(state, t0.id, 'Rookie breakage')).toBe(0);
    expect(t0.disciplineLevel ?? 0).toBe(0);
    expect(t0.shadowRequiredRemaining).toBe(HR_COMPLIANCE_TUNING.rookieShadowCallsAdded);

    // Promote to Tech I (eligible with 2+ mastered faults)
    t0.knownFaults.DOOR_OPEN_TILT = 100;
    t0.knownFaults.TITO_JAM = 100;
    t0.techTier = 'I';
    t0.knownFaults.TOUCH_DRIFT = 100;
    t0.knownFaults.BUTTON_STUCK = 100;
    t0.knownFaults.PSU_FAULT = 100;
    expect(getPromotionEligibility(t0).eligible).toBe(true);

    expect(issueDiscipline(state, t0.id, 'Skipped coin test')).toBe(1);
    expect(getPromotionEligibility(t0).eligible).toBe(true);

    expect(issueDiscipline(state, t0.id, 'Unsigned MEAL')).toBe(2);
    expect(getPromotionEligibility(t0).eligible).toBe(false);
    expect(getPromotionEligibility(t0).reason).toContain('frozen');

    expect(issueDiscipline(state, t0.id, 'Seal violation')).toBe(3);
    expect(t0.disciplineHistory).toHaveLength(3);

    expect(clearDisciplineStep(state, t0.id)).toBe(2);
    expect(clearDisciplineStep(state, t0.id)).toBe(1);
    expect(getPromotionEligibility(t0).eligible).toBe(true);
  });

  it('suspendStaff releases active work/pairing, skips payroll, and reinstateStaff restores eligibility', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    pairTechs(state, green.id, lead.id);

    const idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[idx] = triggerFault(state.machines[idx], 'DOOR_OPEN_TILT');
    tickWorld(state, 0.1, () => 0.99);
    const ticket = state.tickets.find((t) => t.machineId === 'cab-1')!;
    ticket.status = 'ASSIGNED';
    ticket.assignedTechId = green.id;
    green.assignedTicketId = ticket.id;
    green.override = { kind: 'ASSIGN_MACHINE', targetMachineId: 'cab-1' };

    expect(suspendStaff(state, green.id, 'Investigating tilt')).toBe(true);
    expect(green.suspended).toBe(true);
    expect(green.pairedWithTechId).toBeUndefined();
    expect(lead.pairedWithTechId).toBeUndefined();
    expect(green.assignedTicketId).toBeNull();
    expect(green.override).toBeUndefined();
    expect(ticket.status).toBe('OPEN');

    // Suspended tech skipped on payroll tick (60s elapsed)
    const cashBefore = state.cash;
    const expectedActiveWages = state.techs
      .filter((t) => !t.suspended)
      .reduce((sum, t) => sum + t.wagePerHour, 0);
    state.machines.forEach((m) => { m.state = 'POWERED_OFF'; });
    state.elapsedSec = 59.9;
    tickWorld(state, 0.2, () => 0.99);
    expect(state.cash).toBeCloseTo(cashBefore - expectedActiveWages, 2);

    expect(reinstateStaff(state, green.id)).toBe(true);
    expect(green.suspended).toBe(false);
    expect(green.state).toBe('IDLE');
  });

  it('flags NEEDS_COIN_TEST after RAM_CLEAR_TILT and CPU swap, clears via runCoinTest, and fines on premature reopen', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    state.inspector.status = 'ON_SITE';

    // RAM_CLEAR_TILT sets needsCoinTest
    const cab1Idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cab1Idx] = triggerFault(state.machines[cab1Idx], 'RAM_CLEAR_TILT');
    startDiagnosticSession(state, 'cab-1', lead.id);
    expect(completeDiagnosticRepair(state, 'cab-1').ok).toBe(true);
    expect(state.machines[cab1Idx].needsCoinTest).toBe(true);
    expect(state.machines[cab1Idx].coinTestReason).toBe('RAM_CLEAR');

    // Simulate reboot completed to IDLE while held out of patron play
    state.machines[cab1Idx].state = 'IDLE';
    state.machines.forEach((m) => { if (m.id !== 'cab-1') m.state = 'POWERED_OFF'; });
    expect(spawnPatronToIdleMachine(state, 'patron-blocked', () => 0)).toBeNull();

    // Does NOT auto-complete during tickWorld before being queued
    state.techs = [lead];
    for (let step = 0; step < 60; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
    }
    expect(state.machines[cab1Idx].needsCoinTest).toBe(true);
    expect(state.machines[cab1Idx].coinTestQueued).toBeFalsy();

    // runCoinTest queues a tech job instead of completing instantaneously
    expect(runCoinTest(state, 'cab-1', lead.id)).toBe(true);
    expect(state.machines[cab1Idx].needsCoinTest).toBe(true);
    expect(state.machines[cab1Idx].coinTestQueued).toBe(true);
    expect(lead.floorJob?.kind).toBe('coin_test');

    // Once the tech walks over and completes the timed verification, it clears with red-ink MEAL log
    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (!state.machines[cab1Idx].needsCoinTest) break;
    }
    expect(state.machines[cab1Idx].needsCoinTest).toBe(false);
    expect(state.machines[cab1Idx].coinTestQueued).toBe(false);
    const meal = state.machines[cab1Idx].mealLog.at(-1)!;
    expect(meal.reason).toBe('COIN_TEST_OK');
    expect(getMealInkClass(meal)).toBe('meal-ink-tech');

    // Swaptronics hardware swap flags CPU_SWAP and premature reopen levies Gaming fine + discipline
    const cab2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    state.machines[cab2Idx].state = 'IDLE';
    state.machines[cab2Idx] = triggerFault(state.machines[cab2Idx], 'BUTTON_STUCK');
    state.tickets.push({
      id: 'ticket-swap-ct',
      machineId: 'cab-2',
      faultId: 'BUTTON_STUCK',
      severity: 2,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 0,
    });
    state.machines[2].state = 'IDLE';
    expect(swapPartFromDonor(state, 'cab-2', 'cab-3')).toBe(true);
    expect(state.machines[cab2Idx].needsCoinTest).toBe(true);
    expect(state.machines[cab2Idx].coinTestReason).toBe('CPU_SWAP');

    const cashBefore = state.cash;
    const repBefore = state.reputation;
    expect(forceReopenWithoutCoinTest(state, 'cab-2', lead.id)).toBe(true);
    expect(state.machines[cab2Idx].needsCoinTest).toBe(false);
    expect(state.cash).toBe(cashBefore - HR_COMPLIANCE_TUNING.coinTestSkipFineCash);
    expect(state.reputation).toBe(repBefore - HR_COMPLIANCE_TUNING.coinTestSkipRepPenalty);
    expect(lead.disciplineLevel).toBe(1);
    const violation = state.machines[cab2Idx].mealLog.at(-1)!;
    expect(violation.reason).toBe('GAMING_VIOLATION');
    expect(getMealInkClass(violation)).toBe('meal-ink-gaming');
  });

  it('requires a queued tech coin test after install, move, and redeploy', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    state.techs = [lead];
    state.cash = 10_000;

    // New cabinet install -> sets needsCoinTest with reason INSTALL
    expect(placeTile(state, 0, 0, 'cabinet')).toBe(true);
    const newCab = state.machines.find((m) => m.pos.x === 0 && m.pos.y === 0)!;
    expect(newCab.coinTestReason).toBe('INSTALL');
    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (!state.machines.find((m) => m.id === newCab.id)?.pendingInstall) break;
    }
    const afterInstall = state.machines.find((m) => m.id === newCab.id)!;
    expect(afterInstall.pendingInstall).toBe(false);
    expect(afterInstall.needsCoinTest).toBe(true);
    expect(afterInstall.coinTestReason).toBe('INSTALL');
    expect(afterInstall.coinTestQueued).toBe(false);

    // Move cabinet -> sets needsCoinTest with reason MOVE once re-installed
    expect(moveMachine(state, 'cab-1', 5, 0, 'S')).toBe(true);
    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (!state.machines.find((m) => m.id === 'cab-1')?.pendingInstall) break;
    }
    const afterMove = state.machines.find((m) => m.id === 'cab-1')!;
    expect(afterMove.needsCoinTest).toBe(true);
    expect(afterMove.coinTestReason).toBe('MOVE');

    // Queue coin test for cab-1 and confirm tech completes it
    expect(runCoinTest(state, 'cab-1')).toBe(true);
    expect(runCoinTest(state, 'cab-1')).toBe(false); // already queued
    for (let step = 0; step < 400; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (!state.machines.find((m) => m.id === 'cab-1')?.needsCoinTest) break;
    }
    expect(state.machines.find((m) => m.id === 'cab-1')!.needsCoinTest).toBe(false);

    // Store and redeploy -> requires INSTALL coin test again
    expect(storeMachine(state, 'cab-1')).toBe(true);
    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (state.storedMachines.some((m) => m.id === 'cab-1')) break;
    }
    expect(deployStoredMachine(state, 'cab-1', 7, 0, 'S')).toBe(true);
    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (!state.machines.find((m) => m.id === 'cab-1')?.pendingInstall) break;
    }
    const afterRedeploy = state.machines.find((m) => m.id === 'cab-1')!;
    expect(afterRedeploy.needsCoinTest).toBe(true);
    expect(afterRedeploy.coinTestReason).toBe('INSTALL');
  });
});
