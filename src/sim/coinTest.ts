import type { CoinTestOrigin, CoinTestReason, LastCoinTestRecord, Machine, OosReason, SimState, SlotTech } from './types';
import { appendFloorLog, appendTechLog } from './activityLog';
import { appendDisciplineEntry } from './disciplineLog';
import { emitPaLine } from './flavor';
import { emitFloorEvent } from './floorActions';
import {
  getMealInitialsForTech,
  getPairedMentor,
  isMentorEligible,
  issueDiscipline,
  pairTechs,
  recordRookieShadowNeed,
} from './hrCompliance';
import { appendMealEntry } from './meal';
import { manhattanDistance } from './pathfinding';
import { isPolicyEffective } from './policyConfig';
import { getTechTier } from './progression';
import { getEffectiveShiftState, isTechOnDuty } from './shiftConfig';
import { appendStaffLog } from './staffLog';
import { clampStat } from './techHelpers';
import { commitPendingCabinetMove } from './world/assetLocations';

export const COIN_TEST_TUNING = {
  minFailureChance: 0.005,
  maxFailureChance: 0.45,
  baseFailChanceByTier: {
    '0': 0.2,
    I: 0.1,
    II: 0.035,
    lead_tech: 0.015,
    bench_tech: 0.015,
    attendant: 0.25,
  } as const,
  shadowedMultiplier: 0.3,
  fatiguedPenalty: 0.05,
  fatiguedStaminaThreshold: 40,
  minExpMultiplier: 0.75,
  expScaleFullAtCount: 25,
  seniorRequiredAfterFailures: 2,
  rookieFailSkillXp: 2,
  failureReasons: [
    'Meter delta miscount',
    'Test credits omitted from MEAL',
    'Wrong test denom / aborted cycle',
    'Incomplete red-ink verification',
  ] as const,
} as const;

export interface CoinTestResolutionResult {
  readonly ok: boolean;
  readonly passed: boolean;
  readonly returnedToService: boolean;
  readonly requiresSeniorRetry: boolean;
  readonly failChance: number;
  readonly reason?: string;
}

export function isFineOosReason(reason?: OosReason): boolean {
  return reason === 'fine' || reason === 'GAMING_SHUTDOWN';
}

export function isCoinTestClearableOosReason(reason?: OosReason): boolean {
  return (
    reason === 'coin_test' ||
    reason === 'audit' ||
    reason === 'fine' ||
    reason === 'GAMING_SHUTDOWN'
  );
}

export function isSeniorCoinTestTech(
  tech: Pick<SlotTech, 'role' | 'techTier' | 'suspended'>,
): boolean {
  return (
    !tech.suspended &&
    (tech.role === 'lead_tech' || (tech.role === 'green_tech' && getTechTier(tech) === 'II'))
  );
}

export function hasRemainingServiceBlocker(machine: Machine): boolean {
  return (
    machine.state === 'AWAITING_INSPECTOR' ||
    machine.oosReason === 'AWAITING_BOARD' ||
    machine.oosReason === 'gaming' ||
    Boolean(machine.denomGamingSealRequired) ||
    Boolean(machine.diagnosticCase?.disputedJackpot) ||
    machine.activeFaultId !== null ||
    machine.missingPart !== undefined
  );
}

export function mapCoinTestReasonToOrigin(reason?: CoinTestReason): CoinTestOrigin {
  if (reason === 'AUDIT') return 'audit';
  if (reason === 'FINE') return 'fine';
  if (reason === 'SECURE_SETTING' || reason === 'CONVERSION') return 'config';
  if (reason === 'RAM_CLEAR' || reason === 'CPU_SWAP') return 'repair';
  return 'manual';
}

export function computeCoinTestFailureChance(
  tech: Pick<SlotTech, 'role' | 'techTier' | 'coinTestsCompleted'>,
  opts?: { isShadowed?: boolean; isFatigued?: boolean },
): number {
  let base: number;
  if (tech.role === 'lead_tech') {
    base = COIN_TEST_TUNING.baseFailChanceByTier.lead_tech;
  } else if (tech.role === 'bench_tech') {
    base = COIN_TEST_TUNING.baseFailChanceByTier.bench_tech;
  } else if (tech.role === 'green_tech') {
    const tier = getTechTier(tech) ?? '0';
    base = COIN_TEST_TUNING.baseFailChanceByTier[tier];
  } else {
    base = COIN_TEST_TUNING.baseFailChanceByTier.attendant;
  }

  const completed = Math.max(0, tech.coinTestsCompleted ?? 0);
  const expProgress = Math.min(1, completed / COIN_TEST_TUNING.expScaleFullAtCount);
  const expMult = 1 - (1 - COIN_TEST_TUNING.minExpMultiplier) * expProgress;

  let chance = base * expMult;
  if (opts?.isShadowed) {
    chance *= COIN_TEST_TUNING.shadowedMultiplier;
  }
  if (opts?.isFatigued) {
    chance += COIN_TEST_TUNING.fatiguedPenalty;
  }

  return Math.max(
    COIN_TEST_TUNING.minFailureChance,
    Math.min(COIN_TEST_TUNING.maxFailureChance, chance),
  );
}

function tryPairRookieForCoinTestRetry(state: SimState, trainee: SlotTech): SlotTech | null {
  let bestMentor: SlotTech | null = null;
  let bestDist = Infinity;
  for (const candidate of state.techs) {
    if (candidate.id === trainee.id) continue;
    if (!isMentorEligible(candidate) || !isTechOnDuty(state, candidate)) continue;
    if (candidate.pairedWithTechId !== undefined) continue;
    if (candidate.state !== 'IDLE') continue;
    const dist = manhattanDistance(trainee.pos, candidate.pos);
    if (dist < bestDist) {
      bestDist = dist;
      bestMentor = candidate;
    }
  }
  if (!bestMentor) return null;
  return pairTechs(state, trainee.id, bestMentor.id) ? bestMentor : null;
}

export function resolveCoinTest(
  state: SimState,
  machineId: string,
  techId: string,
  rng: () => number = Math.random,
): CoinTestResolutionResult {
  const idx = state.machines.findIndex((m) => m.id === machineId && m.needsCoinTest === true);
  const tech = state.techs.find((t) => t.id === techId);
  if (idx === -1 || !tech) {
    return {
      ok: false,
      passed: false,
      returnedToService: false,
      requiresSeniorRetry: false,
      failChance: 0,
    };
  }

  if (!state.coinTestStats) {
    state.coinTestStats = { passed: 0, failed: 0 };
  }

  const machine = state.machines[idx];
  const isShadowed = getPairedMentor(state, tech) !== null;
  const isFatigued = tech.stamina < COIN_TEST_TUNING.fatiguedStaminaThreshold;
  const failChance = computeCoinTestFailureChance(tech, { isShadowed, isFatigued });

  const passed =
    state.debugCoinTestOutcome === 'force_pass'
      ? true
      : state.debugCoinTestOutcome === 'force_fail'
        ? false
        : rng() >= failChance;

  const shift = getEffectiveShiftState(state);
  const initials = getMealInitialsForTech(state, tech);

  if (passed) {
    state.coinTestStats.passed += 1;
    tech.coinTestsCompleted = (tech.coinTestsCompleted ?? 0) + 1;
    tech.serviceCallsCompleted = (tech.serviceCallsCompleted ?? 0) + 1;
    if (isShadowed && (tech.shadowRequiredRemaining ?? 0) > 0) {
      tech.shadowRequiredRemaining = Math.max(0, (tech.shadowRequiredRemaining ?? 0) - 1);
    }

    const blocked = hasRemainingServiceBlocker(machine);
    const hasOpenMeal = (machine.mealLog ?? []).some((e) => e.missedSignOff === true);
    const canClearToIdle =
      !blocked &&
      (machine.state === 'IDLE' ||
        machine.state === 'REBOOTING' ||
        (machine.state === 'OUT_OF_SERVICE' && isCoinTestClearableOosReason(machine.oosReason)));

    const lastCoinTest: LastCoinTestRecord = {
      passed: true,
      t: Math.round(state.elapsedSec),
      day: shift.day,
      shift: shift.current,
      byTechId: tech.id,
      initials,
    };

    let nextMachine: Machine = {
      ...machine,
      needsCoinTest: false,
      coinTestQueued: false,
      coinTestReason: undefined,
      coinTestOrigin: undefined,
      coinTestFailures: 0,
      requiresSeniorCoinTest: false,
      lastCoinTest,
      ...(canClearToIdle && !hasOpenMeal && machine.lastAudited
        ? { lastAudited: { ...machine.lastAudited, status: 'verified' as const } }
        : {}),
      parChangeNote: undefined,
      assignedTechId: null,
      state: canClearToIdle ? 'IDLE' : machine.state,
      oosReason: canClearToIdle ? undefined : machine.oosReason,
      oosDetail: canClearToIdle ? undefined : machine.oosDetail,
      mealLog: [...(machine.mealLog ?? [])],
    };
    if (nextMachine.movePending && nextMachine.pendingFloorLocation) {
      nextMachine = commitPendingCabinetMove(state, nextMachine);
    }

    const mealNote = machine.parChangeNote
      ? `${machine.parChangeNote} / COIN TEST OK`
      : `COIN TEST OK (${machine.coinTestReason ?? 'COMPLIANCE'})`;
    appendMealEntry(nextMachine, {
      timestampSec: state.elapsedSec,
      initials,
      role: tech.role === 'attendant' ? 'green_tech' : tech.role,
      authorRole: 'green_tech',
      reason: 'COIN_TEST_OK',
      note: mealNote,
    });

    state.machines[idx] = nextMachine;
    const originNote = machine.coinTestOrigin ? ` (${machine.coinTestOrigin})` : '';
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: `Coin test passed on ${nextMachine.id.toUpperCase()}${originNote}${canClearToIdle ? ' — returned to service' : ''}`,
      machineId: nextMachine.id,
      tags: ['action', 'coin_test', 'meal', 'clean'],
    });
    appendTechLog(state, tech, 'COIN TEST OK', `${nextMachine.id.toUpperCase()} — ${mealNote}`, 'ok', nextMachine.id);
    emitFloorEvent(state, nextMachine.pos.x, nextMachine.pos.y, 'COIN TEST OK', 'repair');
    return {
      ok: true,
      passed: true,
      returnedToService: canClearToIdle,
      requiresSeniorRetry: false,
      failChance,
    };
  }

  // Human-error failure — never breaks or consumes hardware parts
  state.coinTestStats.failed += 1;
  const reasons = COIN_TEST_TUNING.failureReasons;
  const reason = reasons[Math.floor(Math.max(0, Math.min(0.9999, rng())) * reasons.length)];
  const nextFailures = (machine.coinTestFailures ?? 0) + 1;
  const requiresSenior = nextFailures >= COIN_TEST_TUNING.seniorRequiredAfterFailures;
  const origin = machine.coinTestOrigin ?? mapCoinTestReasonToOrigin(machine.coinTestReason);

  const lastCoinTest: LastCoinTestRecord = {
    passed: false,
    t: Math.round(state.elapsedSec),
    day: shift.day,
    shift: shift.current,
    byTechId: tech.id,
    initials,
    reason,
  };

  const blocked = hasRemainingServiceBlocker(machine);
  const canHoldInCoinTestIdle =
    !blocked &&
    (machine.state === 'IDLE' ||
      (machine.state === 'OUT_OF_SERVICE' &&
        (!machine.oosReason || isCoinTestClearableOosReason(machine.oosReason))));

  const nextMachine: Machine = {
    ...machine,
    needsCoinTest: true,
    coinTestQueued: false,
    coinTestOrigin: origin,
    coinTestFailures: nextFailures,
    requiresSeniorCoinTest: requiresSenior,
    lastCoinTest,
    lastAudited: undefined,
    assignedTechId: null,
    state: canHoldInCoinTestIdle ? 'IDLE' : machine.state,
    oosReason: canHoldInCoinTestIdle ? 'coin_test' : machine.oosReason,
    oosDetail: canHoldInCoinTestIdle ? `Coin test failed (${nextFailures}): ${reason}` : machine.oosDetail,
    mealLog: [...(machine.mealLog ?? [])],
  };

  appendMealEntry(nextMachine, {
    timestampSec: state.elapsedSec,
    initials,
    role: tech.role === 'attendant' ? 'green_tech' : tech.role,
    authorRole: 'green_tech',
    reason: 'COIN_TEST_FAIL',
    missedSignOff: true,
    note: `COIN TEST FAILED (#${nextFailures}): ${reason}`,
  });

  state.machines[idx] = nextMachine;
  appendStaffLog(state, {
    tech,
    kind: 'action',
    summary: `Coin test failed (#${nextFailures}) on ${nextMachine.id.toUpperCase()}`,
    detail: `${reason}${requiresSenior ? ' — Tech II / Lead required for retry' : ''}`,
    machineId: nextMachine.id,
    tags: ['action', 'coin_test', 'meal', 'error'],
  });
  appendTechLog(
    state,
    tech,
    'COIN TEST FAIL',
    `${nextMachine.id.toUpperCase()} — ${reason} (#${nextFailures})`,
    'error',
    nextMachine.id,
  );
  appendFloorLog(state, {
    category: 'cabinet',
    tone: 'error',
    action: 'COIN TEST FAIL',
    detail: `${nextMachine.id.toUpperCase()} failed coin test (${initials}): ${reason}${requiresSenior ? ' — Tech II/Lead required' : ''}`,
    machineId: nextMachine.id,
  });
  emitFloorEvent(
    state,
    nextMachine.pos.x,
    nextMachine.pos.y,
    requiresSenior ? 'COIN TEST FAIL — SENIOR REQ!' : 'COIN TEST FAIL!',
    'error',
  );
  emitPaLine(state, 'shady', { priority: 'high' });

  // Tiered consequences: rookie tuition tax vs. Tech I+ progressive discipline
  if (tech.role === 'green_tech' && getTechTier(tech) === '0') {
    tech.skill = clampStat(tech.skill + COIN_TEST_TUNING.rookieFailSkillXp);
    if (!isShadowed) {
      recordRookieShadowNeed(tech, 1);
      if (isPolicyEffective(state, 'autoPairTrainees')) {
        tryPairRookieForCoinTestRetry(state, tech);
      }
    }
  } else if (nextFailures >= 2 || isPolicyEffective(state, 'zeroToleranceMeal')) {
    issueDiscipline(
      state,
      tech.id,
      `Coin test failure on ${nextMachine.id.toUpperCase()}: ${reason}`,
      'policy',
    );
  } else {
    appendDisciplineEntry(state, {
      tech,
      action: 'coaching',
      reason: `Coin test error on ${nextMachine.id.toUpperCase()}: ${reason}`,
      issuedBy: 'policy',
      levelAfter: tech.disciplineLevel ?? 0,
    });
  }

  return {
    ok: true,
    passed: false,
    returnedToService: false,
    requiresSeniorRetry: requiresSenior,
    failChance,
    reason,
  };
}

export function completeCoinTest(
  state: SimState,
  machineId: string,
  tech: SlotTech,
  rng: () => number = Math.random,
): boolean {
  return resolveCoinTest(state, machineId, tech.id, rng).passed;
}
