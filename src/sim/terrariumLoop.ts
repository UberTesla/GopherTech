import { appendFloorLog } from './activityLog';
import { scheduleInspector } from './compliance';
import { FAULTS_BY_ID } from './faults';
import { emitPaLine } from './flavor';
import { emitFloorEvent } from './floorActions';
import { triggerGlobalEvent } from './floorEvents';
import { findEntranceTile } from './patron';
import { getGamingMood } from './policyConfig';
import { getTechTier } from './progression';
import { getRoom } from './roomConfig';
import { getEffectiveShiftState, isTechOnDuty } from './shiftConfig';
import { appendStaffLog } from './staffLog';
import type {
  BottleneckSeverity,
  CheckInDigest,
  FloorBottleneck,
  PartType,
  SimState,
  TerrariumDigestWindow,
  TerrariumState,
} from './types';
import { isTerrariumEnabled } from './variant';

export const TERRARIUM_TUNING = {
  stressTestDurationSec: 90,
  defaultSimulateStepSec: 0.5,
  defaultMaxSimulateSteps: 5000,
  bankruptCashThreshold: -1000,
  fatigueStaminaThreshold: 35,
} as const;

export interface SimulateNextShiftResult {
  readonly steps: number;
  readonly stoppedReason:
    | 'inactive'
    | 'shift_complete'
    | 'bankrupt'
    | 'shutdown'
    | 'critical_bottleneck'
    | 'max_steps';
  readonly digest: CheckInDigest;
}

const SEVERITY_RANK: Readonly<Record<BottleneckSeverity, number>> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function isTerrariumState(state: Pick<SimState, 'variant'>): boolean {
  return isTerrariumEnabled(state.variant ?? 'base');
}

function createDigestWindow(state: SimState): TerrariumDigestWindow {
  const shift = getEffectiveShiftState(state);
  return {
    startedAtSec: state.elapsedSec,
    startDay: shift.day,
    startShift: shift.current,
    startCash: state.cash,
    shiftsElapsed: 0,
    autoRepairs: 0,
    coinTestsPassed: 0,
    coinTestsFailed: 0,
    auditsCompleted: 0,
    handpays: 0,
    fines: 0,
    eventsAbsorbed: 0,
    manualInterventions: 0,
  };
}

export function ensureTerrariumState(state: SimState): TerrariumState {
  if (!state.terrarium) {
    state.terrarium = {
      handsOffSinceSec: state.elapsedSec,
      handsOffShifts: 0,
      bestHandsOffShifts: 0,
      eventsSurvived: 0,
      fortifiedCount: 0,
      shiftHadIntervention: false,
      digestWindow: createDigestWindow(state),
      digestReady: false,
    };
  }
  return state.terrarium;
}

export function recordManualIntervention(state: SimState, reason: string): void {
  if (!isTerrariumState(state)) return;
  const t = ensureTerrariumState(state);
  t.handsOffShifts = 0;
  t.handsOffSinceSec = state.elapsedSec;
  t.lastResetReason = reason;
  t.shiftHadIntervention = true;
  t.digestWindow.manualInterventions += 1;
  if (t.stressTest?.active) {
    t.stressTest.hadIntervention = true;
  }
}

export function onTerrariumShiftRollover(state: SimState): void {
  if (!isTerrariumState(state)) return;
  const t = ensureTerrariumState(state);
  if (!t.shiftHadIntervention) {
    t.handsOffShifts += 1;
    t.bestHandsOffShifts = Math.max(t.bestHandsOffShifts, t.handsOffShifts);
  }
  t.shiftHadIntervention = false;
  t.digestWindow.shiftsElapsed += 1;
  t.digestReady = true;
}

export function recordTerrariumEventSurvived(state: SimState, hadViolation = false): void {
  if (!isTerrariumState(state)) return;
  const t = ensureTerrariumState(state);
  t.digestWindow.eventsAbsorbed += 1;
  if (!hadViolation && !t.shiftHadIntervention) {
    t.eventsSurvived += 1;
  }
  if (t.stressTest?.active && !hadViolation) {
    t.stressTest.eventsCleared = Math.min(
      t.stressTest.eventsTotal,
      t.stressTest.eventsCleared + 1,
    );
  }
}

export function recordTerrariumAutoRepair(state: SimState): void {
  if (!isTerrariumState(state)) return;
  ensureTerrariumState(state).digestWindow.autoRepairs += 1;
}

export function recordTerrariumCoinTest(state: SimState, passed: boolean): void {
  if (!isTerrariumState(state)) return;
  const w = ensureTerrariumState(state).digestWindow;
  if (passed) w.coinTestsPassed += 1;
  else w.coinTestsFailed += 1;
}

export function recordTerrariumAudit(state: SimState): void {
  if (!isTerrariumState(state)) return;
  ensureTerrariumState(state).digestWindow.auditsCompleted += 1;
}

export function recordTerrariumHandpay(state: SimState): void {
  if (!isTerrariumState(state)) return;
  ensureTerrariumState(state).digestWindow.handpays += 1;
}

export function recordTerrariumFine(state: SimState): void {
  if (!isTerrariumState(state)) return;
  const t = ensureTerrariumState(state);
  t.digestWindow.fines += 1;
  if (t.stressTest?.active) {
    t.stressTest.hadFine = true;
  }
}

export function detectFloorBottlenecks(state: SimState): FloorBottleneck[] {
  const list: FloorBottleneck[] = [];

  // 1. Empty part SKU blocking a repair
  const seenEmptySku = new Set<PartType>();
  for (const m of state.machines) {
    const part: PartType | null =
      m.diagnosticCase?.missingPart ??
      (m.activeFaultId !== null ? FAULTS_BY_ID[m.activeFaultId]?.requiredPart ?? null : null);
    if (!part) continue;
    const isBlocked =
      m.state === 'AWAITING_PART' ||
      Boolean(m.diagnosticCase?.missingPart) ||
      (m.activeFaultId !== null &&
        (m.state === 'FAULTED' || m.state === 'DIAGNOSING') &&
        state.partsInventory[part].good <= 0);
    if (isBlocked && state.partsInventory[part].good <= 0 && !seenEmptySku.has(part)) {
      seenEmptySku.add(part);
      list.push({
        id: `empty_part_sku:${part}`,
        code: 'empty_part_sku',
        severity: 'high',
        title: `Out of ${part.replaceAll('_', ' ')}`,
        detail: `${m.id.toUpperCase()} is waiting on ${part.replaceAll('_', ' ')} (0 good stock).`,
        targetMachineId: m.id,
      });
    }
  }

  // 2. Senior coin test blocked (no Tech II / Lead on duty)
  const hasSeniorOnShift = state.techs.some(
    (t) =>
      !t.suspended &&
      isTechOnDuty(state, t) &&
      (t.role === 'lead_tech' || (t.role === 'green_tech' && getTechTier(t) === 'II')),
  );
  if (!hasSeniorOnShift) {
    const seniorBlocked = state.machines.find(
      (m) => m.needsCoinTest && m.requiresSeniorCoinTest,
    );
    if (seniorBlocked) {
      list.push({
        id: `senior_coin_test_blocked:${seniorBlocked.id}`,
        code: 'senior_coin_test_blocked',
        severity: 'high',
        title: 'Senior coin test blocked',
        detail: `${seniorBlocked.id.toUpperCase()} requires a Tech II or Lead Tech on shift.`,
        targetMachineId: seniorBlocked.id,
      });
    }
  }

  // 3. Stumped tech / escalated diagnostic case
  const escalatedTicketIds = new Set(
    state.tickets
      .filter((t) => t.status !== 'RESOLVED' && t.needsEscalation === true)
      .map((t) => t.machineId),
  );
  for (const m of state.machines) {
    if (m.diagnosticCase?.stumpedByTechId || escalatedTicketIds.has(m.id)) {
      list.push({
        id: `stumped_tech:${m.id}`,
        code: 'stumped_tech',
        severity: 'high',
        title: `Stumped call on ${m.id.toUpperCase()}`,
        detail: 'Escalated tilt awaiting a senior tech or manual intervention.',
        targetMachineId: m.id,
      });
    }
  }

  // 4. Fine-OOS unremediated cabinet
  for (const m of state.machines) {
    if (m.oosReason === 'fine' || m.oosReason === 'GAMING_SHUTDOWN') {
      list.push({
        id: `fine_oos_unremediated:${m.id}`,
        code: 'fine_oos_unremediated',
        severity: 'high',
        title: `Fine hold on ${m.id.toUpperCase()}`,
        detail: 'Cabinet is out of service from a Gaming fine and needs audit/remediation.',
        targetMachineId: m.id,
      });
    }
  }

  // 5. Coin test backlog (>= 2)
  const coinTests = state.machines.filter((m) => Boolean(m.needsCoinTest));
  if (coinTests.length >= 2) {
    list.push({
      id: 'coin_test_backlog',
      code: 'coin_test_backlog',
      severity: 'medium',
      title: `Coin test backlog (${coinTests.length})`,
      detail: 'Multiple cabinets are held out of service awaiting coin test sign-off.',
      targetMachineId: coinTests[0].id,
    });
  }

  // 6. Gaming hold backlog (>= 2)
  const gamingHolds = state.machines.filter(
    (m) =>
      m.state === 'AWAITING_INSPECTOR' ||
      m.oosReason === 'gaming' ||
      (m.activeFaultId !== null && Boolean(FAULTS_BY_ID[m.activeFaultId]?.requiresGamingBoard)),
  );
  if (gamingHolds.length >= 2) {
    list.push({
      id: 'gaming_hold_backlog',
      code: 'gaming_hold_backlog',
      severity: 'medium',
      title: `Gaming hold backlog (${gamingHolds.length})`,
      detail: 'Batch-schedule Gaming to clear sealed cabinets in one visit.',
      targetMachineId: gamingHolds[0].id,
    });
  }

  // 7. Repeat call hotspot (repeatCount >= 2)
  for (const m of state.machines) {
    const repeats = Math.max(
      m.diagnosticCase?.repeatCount ?? 0,
      m.pendingRepeatCall?.repeatCount ?? 0,
    );
    if (repeats >= 2) {
      list.push({
        id: `repeat_call_hotspot:${m.id}`,
        code: 'repeat_call_hotspot',
        severity: 'medium',
        title: `Repeat hotspot: ${m.id.toUpperCase()}`,
        detail: `${repeats} repeat calls recorded on this cabinet.`,
        targetMachineId: m.id,
      });
    }
  }

  // 8. Fatigue queue
  const tiredCount = state.techs.filter(
    (t) =>
      !t.suspended &&
      isTechOnDuty(state, t) &&
      t.stamina < TERRARIUM_TUNING.fatigueStaminaThreshold,
  ).length;
  const openTickets = state.tickets.filter((t) => t.status !== 'RESOLVED').length;
  const hasBreakRoom = getRoom(state, 'break_room') !== undefined;
  if (tiredCount > 0 && (!hasBreakRoom || openTickets >= 3)) {
    list.push({
      id: 'fatigue_queue',
      code: 'fatigue_queue',
      severity: tiredCount >= 2 ? 'medium' : 'low',
      title: `Staff fatigue (${tiredCount} low)`,
      detail: hasBreakRoom
        ? `Fatigued staff competing with ${openTickets} open ticket(s).`
        : 'No dedicated Break Room built for fast stamina recovery.',
      ...(hasBreakRoom ? { targetRoomId: 'break_room' as const } : {}),
    });
  }

  list.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  return list;
}

export function computeCheckInDigest(state: SimState): CheckInDigest {
  const t = ensureTerrariumState(state);
  const w = t.digestWindow;
  return {
    elapsedSec: Math.max(0, state.elapsedSec - w.startedAtSec),
    shiftsElapsed: w.shiftsElapsed,
    startDay: w.startDay,
    startShift: w.startShift,
    netCashDelta: Math.round(state.cash - w.startCash),
    autoRepairs: w.autoRepairs,
    coinTestsPassed: w.coinTestsPassed,
    coinTestsFailed: w.coinTestsFailed,
    auditsCompleted: w.auditsCompleted,
    handpays: w.handpays,
    fines: w.fines,
    eventsAbsorbed: w.eventsAbsorbed,
    manualInterventions: w.manualInterventions,
    topBottlenecks: detectFloorBottlenecks(state).slice(0, 2),
  };
}

export function acknowledgeCheckInDigest(state: SimState): void {
  const t = ensureTerrariumState(state);
  t.digestWindow = createDigestWindow(state);
  t.digestReady = false;
}

export function simulateNextShift(
  state: SimState,
  stepFn: (s: SimState, dtSec: number) => void,
  opts?: { maxSteps?: number; pauseOnCritical?: boolean; dtSec?: number },
): SimulateNextShiftResult {
  if (!isTerrariumState(state)) {
    return { steps: 0, stoppedReason: 'inactive', digest: computeCheckInDigest(state) };
  }
  const t = ensureTerrariumState(state);
  const startShift = getEffectiveShiftState(state);
  const initialHighIds = new Set(
    detectFloorBottlenecks(state)
      .filter((b) => b.severity === 'high')
      .map((b) => b.id),
  );
  const maxSteps = opts?.maxSteps ?? TERRARIUM_TUNING.defaultMaxSimulateSteps;
  const dtSec = opts?.dtSec ?? TERRARIUM_TUNING.defaultSimulateStepSec;
  const prevSpeed = state.speed;
  if (prevSpeed === 0) state.speed = 1;

  let steps = 0;
  let stoppedReason: SimulateNextShiftResult['stoppedReason'] = 'max_steps';

  try {
    while (steps < maxSteps) {
      stepFn(state, dtSec);
      steps += 1;

      if (state.cash <= TERRARIUM_TUNING.bankruptCashThreshold) {
        stoppedReason = 'bankrupt';
        break;
      }
      if (getGamingMood(state) <= 0) {
        stoppedReason = 'shutdown';
        break;
      }
      if (opts?.pauseOnCritical) {
        const hasNewHigh = detectFloorBottlenecks(state).some(
          (b) => b.severity === 'high' && !initialHighIds.has(b.id),
        );
        if (hasNewHigh) {
          stoppedReason = 'critical_bottleneck';
          break;
        }
      }
      const curShift = getEffectiveShiftState(state);
      if (curShift.day !== startShift.day || curShift.current !== startShift.current) {
        stoppedReason = 'shift_complete';
        break;
      }
    }
  } finally {
    state.speed = prevSpeed;
  }

  t.digestReady = true;
  return {
    steps,
    stoppedReason,
    digest: computeCheckInDigest(state),
  };
}

export function startStressTest(state: SimState, rng: () => number = Math.random): boolean {
  if (!isTerrariumState(state)) return false;
  const t = ensureTerrariumState(state);
  triggerGlobalEvent(state, 'VIP_SURGE', rng);
  triggerGlobalEvent(state, 'POWER_FLICKER', rng);
  if (state.inspector.status === 'IDLE') {
    scheduleInspector(state, 'STANDARD');
  }
  t.stressTest = {
    active: true,
    startedAtSec: state.elapsedSec,
    endsAtSec: state.elapsedSec + TERRARIUM_TUNING.stressTestDurationSec,
    hadIntervention: false,
    hadFine: false,
    eventsTotal: 3,
    eventsCleared: 0,
  };
  appendFloorLog(state, {
    category: 'system',
    tone: 'warn',
    action: 'STRESS TEST',
    detail: 'Siege My Castle started: VIP Surge + Power Flicker + Gaming check.',
  });
  return true;
}

export function tickTerrariumLoop(
  state: SimState,
  _dtSec: number,
  rng: () => number = Math.random,
): void {
  if (!isTerrariumState(state)) return;
  const t = ensureTerrariumState(state);
  if (!t.stressTest?.active || state.elapsedSec < t.stressTest.endsAtSec) return;

  t.stressTest.active = false;
  const entrance = findEntranceTile(state.grid);
  if (!t.stressTest.hadIntervention && !t.stressTest.hadFine) {
    t.fortifiedCount += 1;
    emitPaLine(state, 'fortress', { priority: 'high', rng });
    emitFloorEvent(state, entrance.x, entrance.y, 'CASTLE FORTIFIED!', 'repair');
    const leadOrTech =
      state.techs.find((tech) => !tech.suspended && isTechOnDuty(state, tech) && tech.role === 'lead_tech') ??
      state.techs.find((tech) => !tech.suspended && isTechOnDuty(state, tech));
    if (leadOrTech) {
      appendStaffLog(state, {
        tech: leadOrTech,
        kind: 'action',
        summary: `Survived Stress Test hands-off (Fortified ×${t.fortifiedCount})`,
        tags: ['action', 'shift', 'clean'],
      });
    }
  } else {
    emitFloorEvent(state, entrance.x, entrance.y, 'STRESS TEST COMPLETE', 'warn');
  }
}
