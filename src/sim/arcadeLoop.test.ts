import { describe, expect, it } from 'vitest';
import {
  ARCADE_TUNING,
  attemptQuickCycle,
  computeClutchSaveBonus,
  computeShiftGrade,
  createFridayNightState,
  evaluateArcadeRun,
  getArcadeCoinInMultiplier,
  getQuickCycleAvailability,
  isCabinetHot,
  recordArcadeMachineTick,
  recordArcadeTiltCleared,
  resetCabinetStreak,
  shouldSuppressDeepDiagnostics,
  startMidShiftRush,
} from './arcadeLoop';
import { spawnDeepDiagnosticCase } from './deepDiagnostics';
import { setMachineOos } from './overrides';
import { triggerFault } from './machine';
import { createDefaultWorld } from './worldSetup';

function makeArcadeWorld() {
  const state = createDefaultWorld();
  state.variant = 'arcade';
  return state;
}

describe('arcadeLoop', () => {
  it('gates off all arcade mutations when variant is base', () => {
    const state = createDefaultWorld();
    state.variant = 'base';
    const cab = state.machines[0];
    cab.streak = 6;

    expect(getArcadeCoinInMultiplier(state, cab)).toBe(1);
    expect(startMidShiftRush(state)).toBe(false);
    expect(state.rushActive).toBeFalsy();

    recordArcadeMachineTick(state, cab, { spinsCompleted: 3 });
    expect(cab.streak).toBe(6);

    const res = recordArcadeTiltCleared(state, cab, state.techs[0]);
    expect(res.clutchSave).toBe(false);
    expect(res.bonusCash).toBe(0);

    state.machines[0] = triggerFault(cab, 'BILL_VAL_JAM');
    expect(getQuickCycleAvailability(state, state.machines[0]).allowed).toBe(false);
  });

  it('tracks hot streaks, resets on timeout/OOS, and awards Clutch Save within 15s', () => {
    const state = makeArcadeWorld();
    const cab = state.machines[0];
    cab.state = 'IN_USE';
    recordArcadeMachineTick(state, cab, { spinsCompleted: 5 });
    expect(isCabinetHot(cab)).toBe(true);
    expect(getArcadeCoinInMultiplier(state, cab)).toBeCloseTo(1 + ARCADE_TUNING.hotCoinInBonus);

    // Tilt preserves streak temporarily for 15s Clutch Save window
    state.elapsedSec = 100;
    state.machines[0] = triggerFault({ ...cab }, 'BILL_VAL_JAM');
    recordArcadeMachineTick(state, state.machines[0], { faultTriggered: true });
    expect(state.machines[0].tiltedAtSec).toBe(100);
    expect(isCabinetHot(state.machines[0])).toBe(true);

    // Clear within 15s -> Clutch Save bonus + rep + streak preserved + staffLog entry
    state.elapsedSec = 112;
    const cashBefore = state.cash;
    const repBefore = state.reputation;
    const tech = state.techs[2];
    const save = recordArcadeTiltCleared(state, state.machines[0], tech);
    expect(save.clutchSave).toBe(true);
    expect(save.bonusCash).toBe(computeClutchSaveBonus(state.machines[0].denom ?? 0.01));
    expect(state.cash).toBe(cashBefore + save.bonusCash);
    expect(state.reputation).toBeGreaterThanOrEqual(repBefore);
    expect(isCabinetHot(state.machines[0])).toBe(true);
    expect((state.staffLogs?.[tech.id] ?? []).some((e) => e.summary.includes('Clutch Save'))).toBe(true);

    // Timeout past 15s resets streak
    state.elapsedSec = 200;
    state.machines[0] = { ...state.machines[0], state: 'IDLE', activeFaultId: null };
    state.machines[0] = triggerFault(state.machines[0], 'BILL_VAL_JAM');
    recordArcadeMachineTick(state, state.machines[0], { faultTriggered: true });
    state.elapsedSec = 216;
    recordArcadeMachineTick(state, state.machines[0], {});
    expect(state.machines[0].streak).toBe(0);

    // OOS resets streak
    state.machines[1].streak = 8;
    setMachineOos(state, state.machines[1].id, 'manual');
    expect(state.machines[1].streak).toBe(0);
    resetCabinetStreak(state, state.machines[1]);
    expect(state.machines[1].tiltedAtSec).toBeUndefined();
  });

  it('enforces Quick Cycle compliance guards, cooldown, success repeat call, and backfire', () => {
    const state = makeArcadeWorld();
    const tech = state.techs[2];

    // GAMING_REQUIRED blocked
    state.machines[0] = triggerFault(state.machines[0], 'RAM_CLEAR_TILT');
    expect(getQuickCycleAvailability(state, state.machines[0]).allowed).toBe(false);

    // NEEDS_COIN_TEST blocked
    state.machines[1] = triggerFault(state.machines[1], 'BILL_VAL_JAM');
    state.machines[1].needsCoinTest = true;
    expect(getQuickCycleAvailability(state, state.machines[1]).allowed).toBe(false);

    // pendingAudit blocked
    state.machines[2] = triggerFault(state.machines[2], 'BILL_VAL_JAM');
    state.machines[2].pendingAudit = {
      mode: 'audit_only',
      requestedAt: 0,
      progressSec: 0,
      durationSec: 5,
    };
    expect(getQuickCycleAvailability(state, state.machines[2]).allowed).toBe(false);

    // disputedJackpot blocked
    state.machines[3] = triggerFault(state.machines[3], 'BILL_VAL_JAM');
    state.machines[3].diagnosticCase = {
      symptomId: 'BV_FAULT',
      hiddenRootCauseId: 'bv_dirty_optics',
      stage: 'triage',
      remainingSuspectIds: ['bv_dirty_optics'],
      clues: [],
      stepsTaken: [],
      intermittent: false,
      disputedJackpot: true,
      soaked: false,
      isRepeatCall: false,
      repeatCount: 0,
      startedAtSec: 0,
    };
    expect(getQuickCycleAvailability(state, state.machines[3]).allowed).toBe(false);

    // Success + quiet repeat call scheduled + cooldown enforced
    state.machines[4] = triggerFault(state.machines[4], 'BILL_VAL_JAM');
    state.machines[4].streak = 6;
    state.machines[4].tiltedAtSec = state.elapsedSec;
    state.machines[4].assignedTechId = tech.id;
    const succ = attemptQuickCycle(state, state.machines[4].id, () => 0.05);
    expect(succ.ok).toBe(true);
    expect(succ.outcome).toBe('success');
    expect(succ.repeatScheduled).toBe(true);
    expect(succ.clutchSave).toBe(true);
    expect(state.machines[4].state).toBe('REBOOTING');
    expect(state.machines[4].pendingRepeatCall).toBeDefined();
    expect(attemptQuickCycle(state, state.machines[4].id, () => 0.1).ok).toBe(false);

    // Backfire: MEAL !, lastAudited invalidated, streak reset, staffLog mirrored
    state.machines[5] = triggerFault(state.machines[5], 'BILL_VAL_JAM');
    state.machines[5].streak = 7;
    state.machines[5].assignedTechId = tech.id;
    state.machines[5].lastAudited = {
      t: 1,
      day: 1,
      shift: 'day',
      byTechId: tech.id,
      status: 'verified',
    };
    const back = attemptQuickCycle(state, state.machines[5].id, () => 0.99);
    expect(back.ok).toBe(true);
    expect(back.outcome).toBe('backfire');
    expect(state.machines[5].streak).toBe(0);
    expect(state.machines[5].lastAudited).toBeUndefined();
    expect(state.machines[5].mealLog.some((e) => e.missedSignOff === true)).toBe(true);
    expect((state.staffLogs?.[tech.id] ?? []).some((e) => e.summary.includes('backfired'))).toBe(true);
  });

  it('computes S-D shift grades and bonus cash', () => {
    expect(
      computeShiftGrade(
        { cleanFixes: 6, clutchSaves: 2, repeatCalls: 0, fines: 0, jackpots: 2, quickCycles: 0, startCash: 1000 },
        3000,
      ).grade,
    ).toBe('S');
    expect(
      computeShiftGrade(
        { cleanFixes: 6, clutchSaves: 2, repeatCalls: 0, fines: 0, jackpots: 2, quickCycles: 0, startCash: 1000 },
        3000,
      ).bonusCash,
    ).toBe(1000);
    expect(
      computeShiftGrade(
        { cleanFixes: 0, clutchSaves: 0, repeatCalls: 3, fines: 2, jackpots: 0, quickCycles: 1, startCash: 4000 },
        2000,
      ).grade,
    ).toBe('D');
    expect(
      computeShiftGrade(
        { cleanFixes: 0, clutchSaves: 0, repeatCalls: 3, fines: 2, jackpots: 0, quickCycles: 1, startCash: 4000 },
        2000,
      ).bonusCash,
    ).toBe(0);
  });

  it('configures Friday Night run, suppresses Shift 1 deep cases, and evaluates win/fail', () => {
    const fn = createFridayNightState();
    expect(fn.variant).toBe('arcade');
    expect(fn.machines.length).toBe(6);
    expect(fn.cash).toBe(4000);
    expect(fn.techs.length).toBe(2);
    expect(shouldSuppressDeepDiagnostics(fn)).toBe(true);
    expect(spawnDeepDiagnosticCase(fn, 'BV_FAULT')).toBeNull();

    // Shift 2 allows deep cases
    fn.arcadeRun!.shiftsCompleted = 1;
    expect(shouldSuppressDeepDiagnostics(fn)).toBe(false);

    // Bankruptcy fail
    const bankrupt = createFridayNightState();
    bankrupt.cash = -1000;
    expect(evaluateArcadeRun(bankrupt)?.status).toBe('failed');
    expect(bankrupt.arcadeRun?.failReason).toBe('bankrupt');

    // Shutdown fail
    const shutdown = createFridayNightState();
    shutdown.gamingMood = 0;
    expect(evaluateArcadeRun(shutdown)?.status).toBe('failed');
    expect(shutdown.arcadeRun?.failReason).toBe('shutdown');

    // Early win once Shift 3 begins and targetCash is met
    const winner = createFridayNightState();
    winner.arcadeRun!.shiftsCompleted = 2;
    winner.cash = 10500;
    expect(evaluateArcadeRun(winner)?.status).toBe('won');
  });
});
