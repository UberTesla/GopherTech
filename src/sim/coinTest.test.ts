import { describe, expect, it } from 'vitest';
import { claimNextCoinTestJob } from './floorActions';
import { assignPatron, triggerFault } from './machine';
import { spawnPatronToIdleMachine } from './patron';
import {
  COIN_TEST_TUNING,
  appendMealEntry,
  applyGamingFine,
  completeInternalAudit,
  computeCoinTestFailureChance,
  computeOpsKpis,
  countPendingCoinTests,
  createDefaultWorld,
  ensureMachineMealAndMetrics,
  getStaffInitials,
  hireTech,
  resolveCoinTest,
  runCoinTest,
  setFloorPolicy,
  sweepCoinTests,
} from './world';

describe('Task 41: Post-Audit Coin Test Escalation & Human-Error Failures', () => {
  it('escalates affected MEAL! and fine-OOS machines while leaving clean machines untouched and keeping blockers', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const green = state.techs.find((t) => t.role === 'green_tech')!;

    // cab-1: affected by MEAL ! with a seated patron (should eject + escalate to audit coin test)
    const patron = spawnPatronToIdleMachine(state, 'p-audit', () => 0.5, 'silver')!;
    state.machines[0] = assignPatron(state.machines[0], patron.id);
    patron.targetMachineId = state.machines[0].id;
    patron.state = 'PLAYING';
    appendMealEntry(state.machines[0], {
      timestampSec: state.elapsedSec,
      initials: getStaffInitials(green),
      role: green.role,
      reason: 'DIAG',
      missedSignOff: true,
    });

    // cab-2: major fine -> oosReason = 'fine' (should escalate to fine-origin coin test)
    applyGamingFine(state, 'major', 'Repeated seal miss', state.machines[1].id);
    expect(state.machines[1].oosReason).toBe('fine');

    // cab-3: Gaming seal blocker + MEAL ! (must stay AWAITING_INSPECTOR AND get needsCoinTest)
    state.machines[2] = {
      ...triggerFault(state.machines[2], 'RAM_CLEAR_TILT'),
      state: 'AWAITING_INSPECTOR',
    };
    appendMealEntry(state.machines[2], {
      timestampSec: state.elapsedSec,
      initials: getStaffInitials(green),
      role: green.role,
      reason: 'DIAG',
      missedSignOff: true,
    });

    // cab-4: clean idle machine (must remain untouched)
    const cleanCabId = state.machines[3].id;
    state.machines[3] = {
      ...state.machines[3],
      state: 'IDLE',
      activeFaultId: null,
      needsCoinTest: false,
      oosReason: undefined,
    };

    const res = completeInternalAudit(state, lead);
    expect(res.escalatedToCoinTest).toBe(3);
    expect(res.fineOosEscalated).toBe(1);
    expect(res.mealFixed).toBe(2);

    const cab1 = state.machines[0];
    expect(cab1.needsCoinTest).toBe(true);
    expect(cab1.coinTestOrigin).toBe('audit');
    expect(cab1.state).toBe('IDLE');
    expect(cab1.oosReason).toBeUndefined();
    expect(cab1.patronId).toBeNull();
    expect(patron.targetMachineId).not.toBe(cab1.id);

    const cab2 = state.machines[1];
    expect(cab2.needsCoinTest).toBe(true);
    expect(cab2.coinTestOrigin).toBe('fine');
    expect(cab2.state).toBe('IDLE');
    expect(cab2.oosReason).toBeUndefined();

    // Still locked out of patron play while awaiting coin test, and eligible for batch sweep
    expect(countPendingCoinTests(state)).toBe(2);
    setFloorPolicy(state, 'batchCoinTest', true);
    expect(sweepCoinTests(state)).toBe(2);
    expect(state.machines[0].coinTestQueued).toBe(true);
    expect(state.machines[1].coinTestQueued).toBe(true);
    expect(spawnPatronToIdleMachine(state, 'p-blocked', () => 0.5, 'bronze')?.targetMachineId).not.toBe(cab1.id);

    const cab3 = state.machines[2];
    expect(cab3.needsCoinTest).toBe(true);
    expect(cab3.state).toBe('OUT_OF_SERVICE');
    expect(cab3.oosReason).toBe('AWAITING_BOARD');

    const cab4 = state.machines.find((m) => m.id === cleanCabId)!;
    expect(cab4.needsCoinTest).toBe(false);
    expect(cab4.state).toBe('IDLE');
  });

  it('returns clean audit/fine cabinets to service on pass, but keeps blocked cabinets out of play', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;

    // cab-1: coin_test OOS with no remaining blockers -> returns to IDLE
    state.machines[0] = {
      ...state.machines[0],
      state: 'OUT_OF_SERVICE',
      oosReason: 'coin_test',
      needsCoinTest: true,
      coinTestOrigin: 'fine',
      coinTestFailures: 1,
      requiresSeniorCoinTest: true,
      activeFaultId: null,
    };
    const passRes = resolveCoinTest(state, state.machines[0].id, lead.id, () => 0.99);
    expect(passRes.ok).toBe(true);
    expect(passRes.passed).toBe(true);
    expect(passRes.returnedToService).toBe(true);
    expect(state.machines[0].state).toBe('IDLE');
    expect(state.machines[0].oosReason).toBeUndefined();
    expect(state.machines[0].needsCoinTest).toBe(false);
    expect(state.machines[0].coinTestFailures).toBe(0);
    expect(state.machines[0].requiresSeniorCoinTest).toBe(false);
    expect(state.machines[0].coinTestOrigin).toBeUndefined();
    expect(state.machines[0].lastCoinTest?.passed).toBe(true);

    // cab-2: still has AWAITING_INSPECTOR blocker -> coin test clears, cabinet stays blocked
    state.machines[1] = {
      ...triggerFault(state.machines[1], 'RAM_CLEAR_TILT'),
      state: 'AWAITING_INSPECTOR',
      needsCoinTest: true,
      coinTestOrigin: 'audit',
    };
    const blockedRes = resolveCoinTest(state, state.machines[1].id, lead.id, () => 0.99);
    expect(blockedRes.ok).toBe(true);
    expect(blockedRes.passed).toBe(true);
    expect(blockedRes.returnedToService).toBe(false);
    expect(state.machines[1].needsCoinTest).toBe(false);
    expect(state.machines[1].state).toBe('AWAITING_INSPECTOR');

    // cab-3: active unresolved fault -> stays faulted
    state.machines[2] = {
      ...triggerFault(state.machines[2], 'TITO_JAM'),
      needsCoinTest: true,
      coinTestOrigin: 'audit',
    };
    const faultBlocked = resolveCoinTest(state, state.machines[2].id, lead.id, () => 0.99);
    expect(faultBlocked.passed).toBe(true);
    expect(faultBlocked.returnedToService).toBe(false);
    expect(state.machines[2].state).toBe('FAULTED');
    expect(state.machines[2].activeFaultId).toBe('TITO_JAM');

    // cab-4: disputedJackpot blocker -> stays held
    state.machines[3] = {
      ...state.machines[3],
      state: 'OUT_OF_SERVICE',
      oosReason: 'coin_test',
      needsCoinTest: true,
      activeFaultId: null,
      diagnosticCase: {
        symptomId: 'REEL_TILT_DEEP',
        hiddenRootCauseId: 'rc-reel-dispute',
        stage: 'triage',
        remainingSuspectIds: ['rc-reel-dispute'],
        clues: [],
        stepsTaken: [],
        intermittent: false,
        disputedJackpot: true,
        soaked: false,
        isRepeatCall: false,
        repeatCount: 0,
        startedAtSec: 0,
      },
    };
    const disputedBlocked = resolveCoinTest(state, state.machines[3].id, lead.id, () => 0.99);
    expect(disputedBlocked.passed).toBe(true);
    expect(disputedBlocked.returnedToService).toBe(false);
    expect(state.machines[3].state).toBe('OUT_OF_SERVICE');
  });

  it('computes failure chance decreasing by tier, reduced when shadowed, increased when fatigued, and clamped', () => {
    const t0 = computeCoinTestFailureChance({ role: 'green_tech', techTier: '0' });
    const t1 = computeCoinTestFailureChance({ role: 'green_tech', techTier: 'I' });
    const t2 = computeCoinTestFailureChance({ role: 'green_tech', techTier: 'II' });
    const lead = computeCoinTestFailureChance({ role: 'lead_tech' });

    expect(t0).toBeGreaterThan(t1);
    expect(t1).toBeGreaterThan(t2);
    expect(t2).toBeGreaterThan(lead);

    const t0Shadowed = computeCoinTestFailureChance(
      { role: 'green_tech', techTier: '0' },
      { isShadowed: true },
    );
    expect(t0Shadowed).toBeLessThan(t0);

    const t1Fatigued = computeCoinTestFailureChance(
      { role: 'green_tech', techTier: 'I' },
      { isFatigued: true },
    );
    expect(t1Fatigued).toBeGreaterThan(t1);

    const t0Exp = computeCoinTestFailureChance({
      role: 'green_tech',
      techTier: '0',
      coinTestsCompleted: 25,
    });
    expect(t0Exp).toBeCloseTo(t0 * COIN_TEST_TUNING.minExpMultiplier, 5);

    // Lower clamp check
    const leadShadowedExp = computeCoinTestFailureChance(
      { role: 'lead_tech', coinTestsCompleted: 100 },
      { isShadowed: true },
    );
    expect(leadShadowedExp).toBeGreaterThanOrEqual(COIN_TEST_TUNING.minFailureChance);
    expect(leadShadowedExp).toBeLessThanOrEqual(COIN_TEST_TUNING.maxFailureChance);
  });

  it('handles human-error failures without breaking parts, separates Tech 0 vs Tech I+, and enforces senior retry', () => {
    const state = createDefaultWorld();
    const brokenBefore = Object.values(state.partsInventory).reduce((s, p) => s + p.broken, 0);
    const t0 = state.techs.find((t) => t.role === 'green_tech')!;
    t0.techTier = '0';
    t0.disciplineLevel = 0;
    const t0SkillBefore = t0.skill;

    const cab = state.machines[0];
    state.machines[0] = {
      ...cab,
      state: 'OUT_OF_SERVICE',
      oosReason: 'coin_test',
      needsCoinTest: true,
      coinTestOrigin: 'audit',
      activeFaultId: null,
    };

    // Tech 0 fail #1 -> no discipline write-up, gains tuition XP & shadow requirement, stays IDLE + needsCoinTest
    const fail1 = resolveCoinTest(state, cab.id, t0.id, () => 0.01);
    expect(fail1.passed).toBe(false);
    expect(fail1.returnedToService).toBe(false);
    expect(fail1.requiresSeniorRetry).toBe(false);
    expect(state.machines[0].needsCoinTest).toBe(true);
    expect(state.machines[0].state).toBe('IDLE');
    expect(state.machines[0].oosReason).toBe('coin_test');
    expect(state.machines[0].coinTestFailures).toBe(1);
    expect(state.machines[0].mealLog.at(-1)?.missedSignOff).toBe(true);
    expect(t0.disciplineLevel).toBe(0);
    expect(t0.skill).toBeGreaterThan(t0SkillBefore);
    expect(t0.shadowRequiredRemaining).toBeGreaterThan(0);

    // Zero hardware parts broken
    const brokenAfter = Object.values(state.partsInventory).reduce((s, p) => s + p.broken, 0);
    expect(brokenAfter).toBe(brokenBefore);

    // Tech I fail #2 -> discipline escalated + requiresSeniorCoinTest = true
    const t1 = hireTech(state, 'Devon', 'green_tech')!;
    t1.techTier = 'I';
    t1.disciplineLevel = 0;
    setFloorPolicy(state, 'zeroToleranceMeal', false);
    const fail2 = resolveCoinTest(state, cab.id, t1.id, () => 0.01);
    expect(fail2.passed).toBe(false);
    expect(fail2.requiresSeniorRetry).toBe(true);
    expect(state.machines[0].requiresSeniorCoinTest).toBe(true);
    expect(t1.disciplineLevel).toBeGreaterThanOrEqual(1);

    // Re-queue: Tech 0 and Tech I cannot claim; Lead Tech can
    expect(runCoinTest(state, cab.id)).toBe(true);
    state.machines.forEach((m, i) => {
      if (i !== 0) m.needsCoinTest = false;
    });
    expect(claimNextCoinTestJob(t0, state)).toBe(false);
    expect(claimNextCoinTestJob(t1, state)).toBe(false);
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    expect(claimNextCoinTestJob(lead, state)).toBe(true);
    expect(lead.floorJob?.kind).toBe('coin_test');
  });

  it('hydrates legacy saves safely and returns null Coin Test Pass Rate (no NaN) with zero attempts', () => {
    const state = createDefaultWorld();
    const emptyKpis = computeOpsKpis(state);
    expect(emptyKpis.coinTestPassRatePct).toBeNull();
    expect(emptyKpis.coinTestPassed).toBe(0);
    expect(emptyKpis.coinTestFailed).toBe(0);

    const legacy = {
      ...state.machines[0],
      state: 'OUT_OF_SERVICE' as const,
      oosReason: 'GAMING_SHUTDOWN' as const,
      needsCoinTest: true,
      coinTestReason: 'AUDIT' as const,
      coinTestOrigin: undefined,
      coinTestFailures: undefined,
      requiresSeniorCoinTest: undefined,
      lastCoinTest: undefined,
    };
    const hydrated = ensureMachineMealAndMetrics(legacy);
    expect(hydrated.oosReason).toBe('fine');
    expect(hydrated.coinTestOrigin).toBe('audit');

    // Migrates stale v0.41.0/v0.41.1 OUT_OF_SERVICE + coin_test into IDLE + needsCoinTest
    const staleCt = ensureMachineMealAndMetrics({
      ...state.machines[1],
      state: 'OUT_OF_SERVICE' as const,
      oosReason: 'coin_test' as const,
      oosDetail: 'Post-audit discrepancy — Coin Test required',
      needsCoinTest: true,
      activeFaultId: null,
      missingPart: undefined,
    });
    expect(staleCt.state).toBe('IDLE');
    expect(staleCt.oosReason).toBeUndefined();
    expect(staleCt.needsCoinTest).toBe(true);
  });
});
