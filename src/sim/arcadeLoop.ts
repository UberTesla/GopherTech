import { appendFloorLog } from './activityLog';
import { getEffectiveCabinetType, getEffectiveDenom, pickThemeNameByType } from './cabinetConfig';
import { DEEP_FAULT_CATALOG, DEEP_FAULT_IDS } from './faultCatalog';
import { FAULTS_BY_ID } from './faults';
import { emitPaLine } from './flavor';
import { emitFloorEvent } from './floorActions';
import { getMealInitialsForTech } from './hrCompliance';
import { appendMealEntry } from './meal';
import { assignTechToMachine } from './overrides';
import { createFloorGrid, manhattanDistance } from './pathfinding';
import { createDefaultPartsInventory, PART_TYPES } from './parts';
import { getGamingMood } from './policyConfig';
import { getTechTier } from './progression';
import { isSupportRole } from './roomConfig';
import { findEntranceTile } from './patron';
import { getEffectiveShiftState, isTechOnDuty } from './shiftConfig';
import { appendStaffLog } from './staffLog';
import { createTech } from './tech';
import { createMachine } from './machine';
import type {
  ArcadeRunState,
  ArcadeShiftStats,
  CabinetType,
  DeepFaultId,
  DenomValue,
  GridPos,
  Machine,
  ShiftGrade,
  ShiftRecapEntry,
  SimState,
  SlotTech,
} from './types';
import { isArcadeEnabled } from './variant';
import { clampReputation, createDefaultWorld } from './worldSetup';

export const ARCADE_TUNING = {
  hotStreakThreshold: 5,
  hotCoinInBonus: 0.15,
  clutchSaveWindowSec: 15,
  quickCycleDurationSec: 1.5,
  quickCycleCooldownSec: 20,
  quickCycleBaseSuccessChance: 0.55,
  quickCycleSeniorSuccessChance: 0.65,
  quickCycleSeniorNearbyTiles: 3,
  quickCycleRepeatCallChance: 0.2,
  quickCycleRepeatMinSec: 60,
  quickCycleRepeatMaxSec: 120,
  rushDurationSec: 45,
  rushTriggerProgress: 0.45,
  rushTrafficMult: 1.4,
  rushCoinInBonus: 0.15,
  fridayNightStartCash: 4000,
  fridayNightTargetCash: 10000,
  fridayNightMaxShifts: 3 as const,
  bankruptCashThreshold: -1000,
} as const;

export interface QuickCycleAvailability {
  readonly allowed: boolean;
  readonly reason?: string;
  readonly cooldownRemainingSec?: number;
}

export interface QuickCycleResult {
  readonly ok: boolean;
  readonly outcome?: 'success' | 'backfire';
  readonly reason?: string;
  readonly clutchSave?: boolean;
  readonly bonusCash?: number;
  readonly repeatScheduled?: boolean;
}

export interface ShiftGradeResult {
  readonly grade: ShiftGrade;
  readonly bonusCash: number;
  readonly verdict: string;
}

export function isArcadeState(state: Pick<SimState, 'variant'>): boolean {
  return isArcadeEnabled(state.variant ?? 'base');
}

export function ensureArcadeShiftStats(state: SimState): ArcadeShiftStats {
  if (!state.shiftStats) {
    state.shiftStats = {
      cleanFixes: 0,
      clutchSaves: 0,
      repeatCalls: 0,
      fines: 0,
      jackpots: 0,
      quickCycles: 0,
      startCash: state.cash,
    };
  }
  return state.shiftStats;
}

export function isCabinetHot(machine: Pick<Machine, 'streak'>): boolean {
  return (machine.streak ?? 0) >= ARCADE_TUNING.hotStreakThreshold;
}

export function computeClutchSaveBonus(denom: DenomValue): number {
  if (denom >= 25) return 200;
  if (denom >= 5) return 160;
  if (denom >= 1) return 125;
  if (denom >= 0.25) return 100;
  return 75;
}

export function getArcadeCoinInMultiplier(state: SimState, machine: Machine): number {
  if (!isArcadeState(state)) return 1;
  let mult = 1;
  if (isCabinetHot(machine)) mult += ARCADE_TUNING.hotCoinInBonus;
  if (state.rushActive) mult += ARCADE_TUNING.rushCoinInBonus;
  return mult;
}

export function getArcadeTrafficMultiplier(state: SimState): number {
  return isArcadeState(state) && state.rushActive ? ARCADE_TUNING.rushTrafficMult : 1;
}

export function shouldSuppressDeepDiagnostics(state: SimState): boolean {
  return (
    isArcadeState(state) &&
    state.arcadeRun?.mode === 'friday_night' &&
    state.arcadeRun.shiftsCompleted === 0
  );
}

export function resetCabinetStreak(state: SimState, machine: Machine): void {
  if (!isArcadeState(state)) return;
  machine.streak = 0;
  machine.tiltedAtSec = undefined;
}

export function recordArcadeMachineTick(
  state: SimState,
  machine: Machine,
  opts: { spinsCompleted?: number; faultTriggered?: boolean; jackpotHit?: boolean },
): void {
  if (!isArcadeState(state)) return;
  const stats = ensureArcadeShiftStats(state);
  if (opts.jackpotHit) {
    stats.jackpots += 1;
  }
  if (opts.faultTriggered) {
    if (isCabinetHot(machine)) {
      if (machine.tiltedAtSec === undefined) {
        machine.tiltedAtSec = state.elapsedSec;
      }
    } else {
      machine.streak = 0;
      machine.tiltedAtSec = undefined;
    }
    return;
  }
  if (machine.state === 'IN_USE' && (opts.spinsCompleted ?? 0) > 0) {
    machine.streak = (machine.streak ?? 0) + (opts.spinsCompleted ?? 0);
    return;
  }
  if (
    machine.tiltedAtSec !== undefined &&
    (machine.state === 'FAULTED' ||
      machine.state === 'DIAGNOSING' ||
      machine.state === 'AWAITING_PART' ||
      machine.state === 'AWAITING_INSPECTOR' ||
      machine.state === 'REPAIRING') &&
    state.elapsedSec - machine.tiltedAtSec > ARCADE_TUNING.clutchSaveWindowSec
  ) {
    machine.streak = 0;
    machine.tiltedAtSec = undefined;
  }
}

export function recordArcadeTiltCleared(
  state: SimState,
  machine: Machine,
  tech?: SlotTech | null,
): { clutchSave: boolean; bonusCash: number } {
  if (!isArcadeState(state)) return { clutchSave: false, bonusCash: 0 };
  const stats = ensureArcadeShiftStats(state);
  stats.cleanFixes += 1;

  const isClutch =
    isCabinetHot(machine) &&
    machine.tiltedAtSec !== undefined &&
    state.elapsedSec - machine.tiltedAtSec <= ARCADE_TUNING.clutchSaveWindowSec;

  if (isClutch) {
    const bonus = computeClutchSaveBonus(getEffectiveDenom(machine));
    state.cash += bonus;
    state.reputation = clampReputation(state.reputation + 1);
    machine.tiltedAtSec = undefined;
    stats.clutchSaves += 1;
    emitFloorEvent(state, machine.pos.x, machine.pos.y, `CLUTCH SAVE! +$${bonus}`, 'repair');
    appendFloorLog(state, {
      category: 'cabinet',
      tone: 'ok',
      action: 'CLUTCH SAVE',
      detail: `Saved Hot Streak on ${machine.id.toUpperCase()} (+$${bonus}, Rep +1)`,
      machineId: machine.id,
    });
    if (tech) {
      appendStaffLog(state, {
        tech,
        kind: 'action',
        summary: `Clutch Save on ${machine.id.toUpperCase()} (+$${bonus})`,
        machineId: machine.id,
        tags: ['action', 'repair', 'clean'],
      });
    }
    return { clutchSave: true, bonusCash: bonus };
  }

  machine.tiltedAtSec = undefined;
  return { clutchSave: false, bonusCash: 0 };
}

export function recordArcadeFine(state: SimState): void {
  if (!isArcadeState(state)) return;
  ensureArcadeShiftStats(state).fines += 1;
}

export function recordArcadeRepeatCall(state: SimState): void {
  if (!isArcadeState(state)) return;
  ensureArcadeShiftStats(state).repeatCalls += 1;
}

export function getQuickCycleAvailability(
  state: SimState,
  machine: Machine,
): QuickCycleAvailability {
  if (!isArcadeState(state)) {
    return { allowed: false, reason: 'Arcade mode inactive' };
  }
  if (
    machine.activeFaultId === null ||
    (machine.state !== 'FAULTED' &&
      machine.state !== 'DIAGNOSING' &&
      machine.state !== 'AWAITING_PART' &&
      machine.state !== 'AWAITING_INSPECTOR')
  ) {
    return { allowed: false, reason: 'No active tilt' };
  }
  const faultDef = FAULTS_BY_ID[machine.activeFaultId];
  if (
    machine.state === 'AWAITING_INSPECTOR' ||
    faultDef?.requiresGamingBoard ||
    machine.oosReason === 'gaming'
  ) {
    return { allowed: false, reason: 'Blocked: Gaming seal required' };
  }
  if (machine.diagnosticCase?.disputedJackpot) {
    return { allowed: false, reason: 'Blocked: Disputed jackpot evidence' };
  }
  if (machine.needsCoinTest) {
    return { allowed: false, reason: 'Blocked: Coin test required' };
  }
  if (machine.pendingAudit) {
    return { allowed: false, reason: 'Blocked: Audit in progress' };
  }
  const remaining = (machine.quickCycleCooldownUntil ?? 0) - state.elapsedSec;
  if (remaining > 0) {
    return {
      allowed: false,
      reason: `Cooldown ${Math.ceil(remaining)}s`,
      cooldownRemainingSec: remaining,
    };
  }
  return { allowed: true };
}

function pickCompatibleDeepCluster(machine: Machine, rng: () => number): DeepFaultId {
  const cabType = getEffectiveCabinetType(machine);
  const compatible = DEEP_FAULT_IDS.filter((id) =>
    DEEP_FAULT_CATALOG[id].cabinetTypes.includes(cabType),
  );
  const pool = compatible.length > 0 ? compatible : DEEP_FAULT_IDS;
  return pool[Math.max(0, Math.min(pool.length - 1, Math.floor(rng() * pool.length)))];
}

export function attemptQuickCycle(
  state: SimState,
  machineId: string,
  rng: () => number = Math.random,
): QuickCycleResult {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return { ok: false, reason: 'Cabinet not found' };
  const machine = state.machines[idx];
  const availability = getQuickCycleAvailability(state, machine);
  if (!availability.allowed) {
    return { ok: false, reason: availability.reason };
  }

  machine.quickCycleCooldownUntil = state.elapsedSec + ARCADE_TUNING.quickCycleCooldownSec;
  ensureArcadeShiftStats(state).quickCycles += 1;

  const assignedTech = machine.assignedTechId
    ? state.techs.find((t) => t.id === machine.assignedTechId)
    : undefined;
  const seniorPresent = state.techs.some((t) => {
    if (t.suspended || !isTechOnDuty(state, t)) return false;
    const isSenior =
      t.role === 'lead_tech' || (t.role === 'green_tech' && getTechTier(t) === 'II');
    if (!isSenior) return false;
    return (
      t.id === machine.assignedTechId ||
      manhattanDistance(t.pos, machine.pos) <= ARCADE_TUNING.quickCycleSeniorNearbyTiles
    );
  });

  const chance = seniorPresent
    ? ARCADE_TUNING.quickCycleSeniorSuccessChance
    : ARCADE_TUNING.quickCycleBaseSuccessChance;

  if (rng() < chance) {
    const saveRes = recordArcadeTiltCleared(state, machine, assignedTech);
    const ticketIds = new Set(
      state.tickets
        .filter((t) => t.machineId === machineId && t.status !== 'RESOLVED')
        .map((t) => t.id),
    );
    for (const t of state.tickets) {
      if (ticketIds.has(t.id)) {
        t.status = 'RESOLVED';
        t.assignedTechId = null;
        t.needsEscalation = false;
      }
    }
    for (const tech of state.techs) {
      if (tech.assignedTicketId !== null && ticketIds.has(tech.assignedTicketId)) {
        tech.assignedTicketId = null;
        tech.state = 'IDLE';
        tech.path = [];
        tech.actionRemainingSec = 0;
        if (tech.override?.kind === 'ASSIGN_MACHINE') tech.override = undefined;
      }
    }

    const repeatScheduled = rng() < ARCADE_TUNING.quickCycleRepeatCallChance;
    let pendingRepeatCall = machine.pendingRepeatCall;
    if (repeatScheduled) {
      const symptomId = pickCompatibleDeepCluster(machine, rng);
      const rc = DEEP_FAULT_CATALOG[symptomId].rootCauses[0];
      const delay =
        ARCADE_TUNING.quickCycleRepeatMinSec +
        rng() * (ARCADE_TUNING.quickCycleRepeatMaxSec - ARCADE_TUNING.quickCycleRepeatMinSec);
      pendingRepeatCall = {
        dueAtSec: state.elapsedSec + delay,
        symptomId,
        hiddenRootCauseId: rc.id,
        intermittent: true,
        repeatCount: (machine.diagnosticCase?.repeatCount ?? 0) + 1,
        ...(assignedTech ? { lastTechId: assignedTech.id } : {}),
      };
    }

    state.machines[idx] = {
      ...machine,
      state: 'REBOOTING',
      rebootRemainingSec: ARCADE_TUNING.quickCycleDurationSec,
      assignedTechId: null,
      diagnosticSession: undefined,
      diagnosticCase: undefined,
      pendingRepeatCall,
    };
    emitFloorEvent(state, machine.pos.x, machine.pos.y, 'QUICK CYCLE OK', 'warn');
    emitPaLine(state, 'shady', { priority: 'low', rng });
    return {
      ok: true,
      outcome: 'success',
      clutchSave: saveRes.clutchSave,
      bonusCash: saveRes.bonusCash,
      repeatScheduled,
    };
  }

  // Backfire
  for (const t of state.tickets) {
    if (t.machineId === machineId && t.status !== 'RESOLVED') {
      t.priorityBoost = true;
      t.escalated = true;
      t.needsEscalation = true;
    }
  }
  if (machine.diagnosticCase) {
    machine.diagnosticCase.isRepeatCall = true;
    machine.diagnosticCase.repeatCount += 1;
  }
  const initials = assignedTech ? getMealInitialsForTech(state, assignedTech) : 'OP';
  appendMealEntry(machine, {
    timestampSec: state.elapsedSec,
    initials,
    role: assignedTech?.role ?? 'player',
    authorRole: assignedTech?.role ?? 'player',
    reason: 'Quick Cycle backfire',
    ...(machine.activeFaultId ? { faultId: machine.activeFaultId } : {}),
    note: 'QUICK CYCLE BACKFIRE — fault escalated',
    missedSignOff: true,
  });
  machine.lastAudited = undefined;
  machine.streak = 0;
  machine.tiltedAtSec = undefined;

  if (assignedTech) {
    appendStaffLog(state, {
      tech: assignedTech,
      kind: 'action',
      summary: `Quick Cycle backfired on ${machine.id.toUpperCase()}`,
      detail: 'Escalated tilt, invalidated audit & flagged MEAL !',
      machineId: machine.id,
      tags: ['action', 'repair', 'error', 'meal'],
    });
  }
  emitFloorEvent(state, machine.pos.x, machine.pos.y, 'QUICK CYCLE BACKFIRE!', 'error');
  emitPaLine(state, 'chaos', { priority: 'high', rng });
  return { ok: true, outcome: 'backfire' };
}

export function startMidShiftRush(state: SimState, rng: () => number = Math.random): boolean {
  if (!isArcadeState(state)) return false;
  state.rushActive = true;
  state.rushEndsAtSec = state.elapsedSec + ARCADE_TUNING.rushDurationSec;
  state.rushTriggeredThisShift = true;
  const entrance = findEntranceTile(state.grid);
  emitFloorEvent(state, entrance.x, entrance.y, 'MID-SHIFT RUSH!', 'warn');
  emitPaLine(state, 'rush', { priority: 'high', rng });
  return true;
}

export function computeShiftGrade(
  shiftStats: ArcadeShiftStats,
  endCash: number,
): ShiftGradeResult {
  const netCash = endCash - shiftStats.startCash;
  const score =
    Math.min(45, Math.max(-20, Math.round(netCash / 60))) +
    shiftStats.clutchSaves * 15 +
    shiftStats.cleanFixes * 4 +
    shiftStats.jackpots * 3 -
    shiftStats.fines * 22 -
    shiftStats.repeatCalls * 12;

  if (score >= 60 && shiftStats.fines === 0) {
    return {
      grade: 'S',
      bonusCash: 1000,
      verdict: 'Flawless floor. Accounting is suspicious.',
    };
  }
  if (score >= 38) {
    return {
      grade: 'A',
      bonusCash: 500,
      verdict: 'Sharp shift. The cage barely sweated.',
    };
  }
  if (score >= 18) {
    return {
      grade: 'B',
      bonusCash: 200,
      verdict: 'Solid coverage. Only minor carpet trauma.',
    };
  }
  if (score >= 0) {
    return {
      grade: 'C',
      bonusCash: 0,
      verdict: 'Survived on caffeine and electrical tape.',
    };
  }
  return {
    grade: 'D',
    bonusCash: 0,
    verdict: 'Compliance would like to schedule a chat.',
  };
}

export function applyArcadeShiftRollover(
  state: SimState,
  recap: ShiftRecapEntry,
): ShiftRecapEntry {
  if (!isArcadeState(state)) return recap;
  const stats = ensureArcadeShiftStats(state);
  const result = computeShiftGrade(stats, state.cash);
  state.cash += result.bonusCash;
  state.rushActive = false;
  state.rushEndsAtSec = undefined;
  state.rushTriggeredThisShift = false;
  state.shiftStats = {
    cleanFixes: 0,
    clutchSaves: 0,
    repeatCalls: 0,
    fines: 0,
    jackpots: 0,
    quickCycles: 0,
    startCash: state.cash,
  };

  if (state.arcadeRun && state.arcadeRun.mode === 'friday_night' && state.arcadeRun.status === 'active') {
    state.arcadeRun.shiftsCompleted += 1;
    if (state.arcadeRun.shiftsCompleted >= state.arcadeRun.maxShifts) {
      if (state.cash >= state.arcadeRun.targetCash) {
        state.arcadeRun.status = 'won';
        state.arcadeRun.failReason = undefined;
      } else {
        state.arcadeRun.status = 'failed';
        state.arcadeRun.failReason = 'missed_target';
      }
    }
  }

  return {
    ...recap,
    grade: result.grade,
    bonusCash: result.bonusCash,
    verdict: result.verdict,
  };
}

export function evaluateArcadeRun(state: SimState): ArcadeRunState | null {
  if (!isArcadeState(state) || !state.arcadeRun) return null;
  const run = state.arcadeRun;
  if (run.mode !== 'friday_night' || run.status !== 'active') return run;

  if (state.cash <= ARCADE_TUNING.bankruptCashThreshold) {
    run.status = 'failed';
    run.failReason = 'bankrupt';
  } else if (getGamingMood(state) <= 0) {
    run.status = 'failed';
    run.failReason = 'shutdown';
  } else if (run.shiftsCompleted >= 2 && state.cash >= run.targetCash) {
    run.status = 'won';
    run.failReason = undefined;
  }
  return run;
}

export function tickArcadeLoop(
  state: SimState,
  _dtSec: number,
  rng: () => number = Math.random,
): void {
  if (!isArcadeState(state)) return;
  ensureArcadeShiftStats(state);
  if (state.rushActive && state.elapsedSec >= (state.rushEndsAtSec ?? 0)) {
    state.rushActive = false;
    state.rushEndsAtSec = undefined;
  }
  const shift = getEffectiveShiftState(state);
  if (
    !state.rushTriggeredThisShift &&
    shift.shiftElapsedSec >= shift.shiftDurationSec * ARCADE_TUNING.rushTriggerProgress
  ) {
    startMidShiftRush(state, rng);
  }
  evaluateArcadeRun(state);
}

export function dispatchNearestFreeTech(
  state: SimState,
  machineId: string,
): { ok: boolean; techId?: string; techName?: string; reason?: string } {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) return { ok: false, reason: 'Cabinet not found' };

  const candidates = state.techs.filter(
    (t) =>
      !t.suspended &&
      isTechOnDuty(state, t) &&
      t.role !== 'bench_tech' &&
      !isSupportRole(t.role) &&
      t.state !== 'RESTING',
  );
  if (candidates.length === 0) {
    return { ok: false, reason: 'No floor tech available' };
  }
  candidates.sort((a, b) => {
    const aIdle = a.state === 'IDLE' && a.assignedTicketId === null ? 0 : 1;
    const bIdle = b.state === 'IDLE' && b.assignedTicketId === null ? 0 : 1;
    if (aIdle !== bIdle) return aIdle - bIdle;
    return manhattanDistance(a.pos, machine.pos) - manhattanDistance(b.pos, machine.pos);
  });

  const best = candidates[0];
  const ok = assignTechToMachine(state, best.id, machineId);
  if (!ok) return { ok: false, reason: `Could not dispatch ${best.name}` };
  return { ok: true, techId: best.id, techName: best.name };
}

export function createFridayNightState(): SimState {
  const base = createDefaultWorld();
  const grid = createFloorGrid(base.grid.width, base.grid.height);

  // 3x2 break room zone in upper-left
  for (let y = 1; y <= 2; y += 1) {
    for (let x = 1; x <= 3; x += 1) {
      grid.tiles[y][x] = { x, y, type: 'break_room', walkable: true, entityId: null };
    }
  }
  // 2 stocked parts cage tiles in upper-right
  const cageCoords: readonly GridPos[] = [{ x: 13, y: 1 }, { x: 14, y: 1 }];
  for (const pos of cageCoords) {
    grid.tiles[pos.y][pos.x] = { x: pos.x, y: pos.y, type: 'parts_cage', walkable: false, entityId: null };
  }

  // 6 cabinets: 4 video, 1 reel, 1 poker across $0.25-$5
  const specs: readonly {
    x: number;
    y: number;
    facing: 'N' | 'S';
    cabinetType: CabinetType;
    denom: DenomValue;
    modelId: 'video' | 'high_limit';
  }[] = [
    { x: 4, y: 5, facing: 'N', cabinetType: 'video', denom: 0.25, modelId: 'video' },
    { x: 5, y: 5, facing: 'N', cabinetType: 'video', denom: 0.25, modelId: 'video' },
    { x: 6, y: 5, facing: 'N', cabinetType: 'video', denom: 1, modelId: 'video' },
    { x: 4, y: 8, facing: 'S', cabinetType: 'video', denom: 1, modelId: 'video' },
    { x: 5, y: 8, facing: 'S', cabinetType: 'reel', denom: 5, modelId: 'high_limit' },
    { x: 6, y: 8, facing: 'S', cabinetType: 'poker', denom: 5, modelId: 'high_limit' },
  ];

  const machines = specs.map((spec, idx) => {
    const m = createMachine(`cab-${idx + 1}`, spec.x, spec.y, {
      facing: spec.facing,
      cabinetType: spec.cabinetType,
      denom: spec.denom,
      modelId: spec.modelId,
      themeName: pickThemeNameByType(spec.cabinetType, idx),
    });
    grid.tiles[spec.y][spec.x] = {
      x: spec.x,
      y: spec.y,
      type: 'cabinet',
      walkable: false,
      entityId: m.id,
    };
    return m;
  });

  const partsInventory = createDefaultPartsInventory();
  for (const part of PART_TYPES) {
    partsInventory[part] = { good: 4, broken: 0 };
  }
  grid.tiles[11][7] = { x: 7, y: 11, type: 'entrance', walkable: true, entityId: null };

  const tech1 = createTech('tech-1', 'Alex Rivera', 8, 6, 'green_tech', {
    firstName: 'Alex',
    lastName: 'Rivera',
    techTier: 'I',
  });
  const attendant = createTech('tech-2', 'Samira Patel', 9, 7, 'attendant', {
    firstName: 'Samira',
    lastName: 'Patel',
  });

  return {
    ...base,
    variant: 'arcade',
    grid,
    machines,
    storedMachines: [],
    techs: [tech1, attendant],
    patrons: [],
    tickets: [],
    events: [],
    partsInventory,
    partOrders: [],
    cash: ARCADE_TUNING.fridayNightStartCash,
    rushActive: false,
    rushEndsAtSec: undefined,
    rushTriggeredThisShift: false,
    shiftStats: {
      cleanFixes: 0,
      clutchSaves: 0,
      repeatCalls: 0,
      fines: 0,
      jackpots: 0,
      quickCycles: 0,
      startCash: ARCADE_TUNING.fridayNightStartCash,
    },
    arcadeRun: {
      mode: 'friday_night',
      shiftsCompleted: 0,
      maxShifts: ARCADE_TUNING.fridayNightMaxShifts,
      targetCash: ARCADE_TUNING.fridayNightTargetCash,
      status: 'active',
    },
  };
}

export function continueArcadeRunInSandbox(state: SimState): void {
  state.arcadeRun = {
    mode: 'sandbox',
    shiftsCompleted: state.arcadeRun?.shiftsCompleted ?? 0,
    maxShifts: ARCADE_TUNING.fridayNightMaxShifts,
    targetCash: state.arcadeRun?.targetCash ?? ARCADE_TUNING.fridayNightTargetCash,
    status: 'active',
  };
}
