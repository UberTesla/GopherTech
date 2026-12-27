import type { ActiveFloorEvent, AmbiguousSymptomId, CabinetFacing, CoinTestDebugOutcome, DeepFaultId, DenomValue, FaultId, FloorEventId, GamingFineTier, InspectorStatus, MetricsSnapshot, PatronTier, PrioritySlotCapMode, ShiftName, ShiftRecapEntry, SimSpeed, SimState, StaffRole } from './types';
import {
  spawnDeepDiagnosticCase,
  triggerPendingRepeatCallNow,
} from './deepDiagnostics';
import {
  PAR_HOLD_TUNING,
  clampEconomyBalance,
  findCabinetInteractionTile,
  getCabinetModel,
  getEffectiveParHoldPct,
  rotateCabinet,
  setMachineDenom,
  triggerJackpotLockup,
} from './cabinets';
import { COMPLIANCE_TUNING, tickInspector } from './compliance';
import { appendDisciplineEntry } from './disciplineLog';
import { FAULT_CATALOG, FAULTS_BY_ID } from './faults';
import { emitFloorEvent } from './floorActions';
import { clearActiveFloorEvent, triggerGlobalEvent } from './floorEvents';
import { clearMetricsHistory, seedSampleMetricsHistory } from './metrics';
import {
  applyJackpotHappinessAura,
  clampHappiness,
  generateGuestName,
  kickGuestFromMachine,
  offerPlayersClub,
} from './guests';
import { runDiagnosticAction, spawnAmbiguousTilt, startDiagnosticSession } from './diagnostics';
import { getSymptomEntry } from './symptomMatrix';
import { fireStaff, reinstateStaff, suspendStaff } from './hrCompliance';
import type { FireStaffResult } from './hrCompliance';
import { completeMachineAudit, isEligibleMachineAuditor } from './machineAudit';
import type { MachineAuditCompletionResult } from './machineAudit';
import { forceGuestLeaveForDebug, isMachineOccupied, requestMachineOos } from './machineOos';
import type { RequestMachineOosResult } from './machineOos';
import { assignPatron, startDiagnosis, triggerFault } from './machine';
import { appendMealEntry, getStaffInitials } from './meal';
import { autoClearOosForPart, releaseTechAssignments, setMachineOos } from './overrides';
import { PART_TYPES, isConsumablePart, tickPartOrders } from './parts';
import { spawnPatronToIdleMachine } from './patron';
import { applyGamingFine, runPayForSkillsCheck, setFloorPolicy, triggerSurpriseGamingAudit } from './policies';
import { POLICY_TUNING, clampGamingMood } from './policyConfig';
import { getStaffRoleLabel, pickUniqueStaffName } from './progression';
import { findPath, isWalkableTile } from './pathfinding';
import { getRoom, getRoomDoorOutsideTile, getRoomDoorTile } from './roomConfig';
import { moveRoom, placeRoom } from './roomLayout';
import { unlockAllRooms } from './rooms';
import { getEffectiveShiftState } from './shiftConfig';
import { appendStaffLog } from './staffLog';
import { transitionToShift } from './shifts';
import { TECH_TUNING, createTech } from './techHelpers';
import { clampReputation, findWalkableSpawnTile, getCounters, pushEvent } from './worldSetup';

export const DEBUG_CONFIG = {
  cashStep: 5000,
  timeWarpShortSec: 15,
  timeWarpLongSec: 60,
  timeWarpStepSec: 0.25,
  refillPartQty: 5,
  brokenCoreQty: 2,
  tiredStamina: 15,
  fullReputation: 100,
} as const;

export type DebugPartsMode = 'refill' | 'empty' | 'add_cores';
export type DebugGamingMode = 'arrive_now' | 'depart_now';
export type DebugStaffAction = 'restore_stamina' | 'drain_stamina' | 'max_mastery' | 'reset_mastery';
export type DebugVarianceMode = 'spins' | 'cold';

export interface DebugSnapshot {
  readonly elapsedSec: number;
  readonly speed: SimSpeed;
  readonly economyBalance: number;
  readonly patronCount: number;
  readonly openTicketCount: number;
  readonly activeOrderCount: number;
  readonly activeDiagSessionCount: number;
  readonly inspectorStatus: InspectorStatus;
  readonly coinTestOutcome: CoinTestDebugOutcome;
  readonly machineIds: readonly string[];
  readonly stateCounts: {
    readonly inUse: number;
    readonly idle: number;
    readonly faulted: number;
    readonly working: number;
    readonly oos: number;
  };
}

export function debugTriggerFault(
  state: SimState,
  faultId: FaultId,
  machineId?: string,
): string | null {
  let idx = machineId !== undefined
    ? state.machines.findIndex((m) => m.id === machineId)
    : state.machines.findIndex((m) => !m.pendingRemoval && !m.pendingInstall && (m.state === 'IN_USE' || m.state === 'IDLE'));
  if (idx === -1 && machineId === undefined) {
    idx = state.machines.findIndex((m) => !m.pendingRemoval && !m.pendingInstall);
  }
  if (idx === -1) return null;

  const target = state.machines[idx];
  const targetId = target.id;

  // Release any tech currently assigned to this cabinet or its unresolved tickets
  const ticketIds = new Set(
    state.tickets.filter((t) => t.machineId === targetId && t.status !== 'RESOLVED').map((t) => t.id),
  );
  for (const tech of state.techs) {
    const workingHere =
      (tech.assignedTicketId !== null && ticketIds.has(tech.assignedTicketId)) ||
      tech.floorJob?.machineId === targetId ||
      (tech.override?.kind === 'ASSIGN_MACHINE' && tech.override.targetMachineId === targetId);
    if (workingHere) {
      releaseTechAssignments(state, tech);
      tech.state = 'IDLE';
    }
  }
  for (const ticket of state.tickets) {
    if (ticket.machineId === targetId && ticket.status !== 'RESOLVED') {
      ticket.status = 'RESOLVED';
      ticket.assignedTechId = null;
      ticket.needsEscalation = false;
    }
  }

  const base = target.state === 'IDLE' || target.state === 'IN_USE'
    ? {
        ...target,
        assignedTechId: null,
        oosReason: undefined,
        oosDetail: undefined,
        missingPart: undefined,
        diagnosticSession: undefined,
        inspectorCleared: false,
      }
    : {
        ...target,
        state: 'IDLE' as const,
        activeFaultId: null,
        patronId: null,
        assignedTechId: null,
        oosReason: undefined,
        oosDetail: undefined,
        missingPart: undefined,
        diagnosticSession: undefined,
        inspectorCleared: false,
        frustrationSec: 0,
        faultRollElapsedSec: 0,
        rebootRemainingSec: 0,
      };

  const faulted = triggerFault(base, faultId);
  state.machines[idx] = faulted;

  const counters = getCounters(state);
  counters.ticket += 1;
  const def = FAULTS_BY_ID[faultId];
  state.tickets.push({
    id: `ticket-${counters.ticket}`,
    machineId: targetId,
    faultId,
    severity: def.severity,
    status: 'OPEN',
    assignedTechId: null,
    createdAtSec: state.elapsedSec,
    assignedRole: def.initialRole,
    escalated: false,
  });
  pushEvent(state, faulted.pos.x, faulted.pos.y, 'FAULT INJECTED', 'error');
  return targetId;
}

export function debugTriggerStumped(
  state: SimState,
  faultId: FaultId = 'BUTTON_STUCK',
  machineId?: string,
): string | null {
  const targetId = debugTriggerFault(state, faultId, machineId);
  if (targetId === null) return null;

  const idx = state.machines.findIndex((m) => m.id === targetId);
  const ticket = state.tickets.find((t) => t.machineId === targetId && t.status !== 'RESOLVED');
  if (idx === -1 || !ticket) return targetId;

  const tech =
    state.techs.find((t) => t.role === 'green_tech') ??
    state.techs.find((t) => t.role !== 'bench_tech');
  if (!tech) return targetId;

  releaseTechAssignments(state, tech);
  tech.knownFaults[faultId] = 0;

  const machine = state.machines[idx];
  const adj = findCabinetInteractionTile(state.grid, tech.pos, machine);
  if (adj) tech.pos = { x: adj.x, y: adj.y };

  state.machines[idx] = startDiagnosis(machine, tech.id);
  ticket.status = 'ASSIGNED';
  ticket.assignedTechId = tech.id;
  ticket.needsEscalation = true;
  ticket.escalated = true;
  ticket.escalatedByTechId = tech.id;

  tech.state = 'DIAGNOSING';
  tech.assignedTicketId = ticket.id;
  tech.path = [];
  tech.actionRemainingSec = 0;
  tech.actionTotalSec = 0;
  emitFloorEvent(state, machine.pos.x, machine.pos.y, 'STUMPED!', 'warn');
  return targetId;
}

export function debugAdjustCash(state: SimState, delta: number): number {
  state.cash += delta;
  return state.cash;
}

export function debugSetReputation(state: SimState, value: number): number {
  state.reputation = clampReputation(value);
  return state.reputation;
}

export function debugSetPartsStock(state: SimState, mode: DebugPartsMode): void {
  if (mode === 'refill') {
    for (const part of PART_TYPES) {
      state.partsInventory[part].good += DEBUG_CONFIG.refillPartQty;
      autoClearOosForPart(state, part);
    }
    return;
  }
  if (mode === 'empty') {
    for (const part of PART_TYPES) {
      state.partsInventory[part].good = 0;
    }
    return;
  }
  for (const part of PART_TYPES) {
    if (!isConsumablePart(part)) {
      state.partsInventory[part].broken += DEBUG_CONFIG.brokenCoreQty;
    }
  }
}

export function debugDeliverPartOrders(state: SimState): number {
  const count = state.partOrders.length;
  if (count === 0) return 0;
  const maxEta = Math.max(...state.partOrders.map((o) => o.etaSec));
  tickPartOrders(state, maxEta + 1);
  return count;
}

export function debugSetGamingInspector(state: SimState, mode: DebugGamingMode): void {
  if (mode === 'arrive_now') {
    state.inspector.status = 'SCHEDULED';
    state.inspector.etaSec = 0;
    state.inspector.totalEtaSec = COMPLIANCE_TUNING.emergencyEtaSec;
    state.inspector.visitType = 'EMERGENCY';
    tickInspector(state, 0.1);
    return;
  }
  state.inspector.status = 'IDLE';
  state.inspector.etaSec = 0;
  state.inspector.totalEtaSec = 0;
  state.inspector.onSiteRemainingSec = 0;
  state.inspector.onSiteTotalSec = 0;
  state.inspector.visitType = null;
  state.inspector.x = undefined;
  state.inspector.y = undefined;
}

export function debugStaffAction(state: SimState, action: DebugStaffAction): void {
  for (const tech of state.techs) {
    if (action === 'restore_stamina') {
      tech.stamina = TECH_TUNING.maxStat;
    } else if (action === 'drain_stamina') {
      tech.stamina = DEBUG_CONFIG.tiredStamina;
    } else if (action === 'max_mastery') {
      for (const f of FAULT_CATALOG) {
        tech.knownFaults[f.id] = TECH_TUNING.maxMastery;
      }
    } else if (tech.role !== 'lead_tech') {
      tech.knownFaults = {};
    }
  }
}

export function getDebugSnapshot(state: SimState): DebugSnapshot {
  let inUse = 0;
  let idle = 0;
  let faulted = 0;
  let working = 0;
  let oos = 0;
  let activeDiagSessionCount = 0;

  for (const m of state.machines) {
    if (m.diagnosticSession) activeDiagSessionCount += 1;
    if (m.state === 'IN_USE') inUse += 1;
    else if (m.state === 'IDLE') idle += 1;
    else if (m.state === 'FAULTED' || m.state === 'AWAITING_PART' || m.state === 'AWAITING_INSPECTOR' || m.state === 'JACKPOT_LOCKUP') faulted += 1;
    else if (m.state === 'DIAGNOSING' || m.state === 'REPAIRING' || m.state === 'REBOOTING') working += 1;
    else if (m.state === 'OUT_OF_SERVICE' || m.state === 'PARTS_DONOR') oos += 1;
  }

  return {
    elapsedSec: state.elapsedSec,
    speed: state.speed,
    economyBalance: clampEconomyBalance(state.economyBalance ?? PAR_HOLD_TUNING.defaultEconomyBalance),
    patronCount: state.patrons.length,
    openTicketCount: state.tickets.filter((t) => t.status !== 'RESOLVED').length,
    activeOrderCount: state.partOrders.length,
    activeDiagSessionCount,
    inspectorStatus: state.inspector.status,
    coinTestOutcome: state.debugCoinTestOutcome ?? 'normal',
    machineIds: state.machines.map((m) => m.id).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    stateCounts: { inUse, idle, faulted, working, oos },
  };
}

export function debugTriggerJackpot(state: SimState, machineId?: string): string | null {
  const target = machineId !== undefined
    ? state.machines.find((m) => m.id === machineId)
    : state.machines.find((m) => !m.pendingInstall && !m.pendingRemoval);
  if (!target) return null;
  return triggerJackpotLockup(state, target.id) ? target.id : null;
}

export function debugSimulateVariance(
  state: SimState,
  mode: DebugVarianceMode,
  machineId?: string,
): string | null {
  const idx = machineId !== undefined
    ? state.machines.findIndex((m) => m.id === machineId)
    : state.machines.findIndex((m) => !m.pendingInstall && !m.pendingRemoval);
  if (idx === -1) return null;

  const m = state.machines[idx];
  const model = getCabinetModel(m.modelId);
  const parHoldPct = getEffectiveParHoldPct(m);
  const tenSpinsCoinIn = model.coinInPerSec * PAR_HOLD_TUNING.spinIntervalSec * 10;
  const prevCoinIn = m.totalCoinIn ?? 0;
  const prevPayouts = m.totalPayouts ?? 0;

  let nextCoinIn = prevCoinIn;
  let nextPayouts = prevPayouts;
  if (mode === 'spins') {
    nextCoinIn += tenSpinsCoinIn;
    nextPayouts += tenSpinsCoinIn * (1 - parHoldPct / 100);
  } else {
    // Force -15% hold variance relative to Par on this cabinet
    const addedCoinIn = Math.max(tenSpinsCoinIn, 500);
    nextCoinIn += addedCoinIn;
    const targetHoldPct = parHoldPct - 15;
    nextPayouts = nextCoinIn * (1 - targetHoldPct / 100);
  }

  const nextActualWin = nextCoinIn - nextPayouts;
  state.machines[idx] = {
    ...m,
    totalCoinIn: nextCoinIn,
    totalPayouts: nextPayouts,
    totalRevenue: nextActualWin,
    metrics: {
      ...m.metrics,
      totalRevenue: nextActualWin,
    },
  };
  return m.id;
}

export function debugToggleCoinTest(
  state: SimState,
  machineId?: string,
): { id: string; needsCoinTest: boolean } | null {
  const idx = machineId !== undefined
    ? state.machines.findIndex((m) => m.id === machineId)
    : state.machines.findIndex((m) => !m.pendingInstall && !m.pendingRemoval);
  if (idx === -1) return null;

  const m = state.machines[idx];
  const nextFlag = !m.needsCoinTest;
  state.machines[idx] = {
    ...m,
    needsCoinTest: nextFlag,
    coinTestQueued: false,
    coinTestReason: nextFlag ? 'SECURE_SETTING' : undefined,
    coinTestOrigin: nextFlag ? 'config' : undefined,
    ...(nextFlag ? {} : { coinTestFailures: 0, requiresSeniorCoinTest: false }),
  };
  return { id: m.id, needsCoinTest: nextFlag };
}

export function debugRotateCabinet(
  state: SimState,
  machineId?: string,
): { id: string; facing: CabinetFacing } | null {
  const target = machineId !== undefined
    ? state.machines.find((m) => m.id === machineId)
    : state.machines[0];
  if (!target) return null;
  const facing = rotateCabinet(state, target.id, true);
  return facing !== null ? { id: target.id, facing } : null;
}

export function debugSpawnPatronByTier(state: SimState, tier: PatronTier): string | null {
  const counters = getCounters(state);
  const nextId = `patron-${counters.patron + 1}`;
  const patron = spawnPatronToIdleMachine(state, nextId, () => 0.5, tier);
  if (!patron) return null;
  counters.patron += 1;
  return patron.id;
}

export function debugSetPatronHappiness(
  state: SimState,
  value: number,
  patronId?: string,
): { id: string; happiness: number } | null {
  const patron = patronId !== undefined
    ? state.patrons.find((p) => p.id === patronId)
    : state.patrons.find((p) => p.state !== 'LEAVING') ?? state.patrons[0];
  if (!patron) return null;
  patron.happiness = clampHappiness(value);
  return { id: patron.id, happiness: patron.happiness };
}

export function debugPlayersClubAction(
  state: SimState,
  mode: 'force' | 'roll',
  patronId?: string,
): { id: string; joined: boolean; playerName?: string } | null {
  const patron = patronId !== undefined
    ? state.patrons.find((p) => p.id === patronId)
    : state.patrons.find((p) => !p.isTracked && p.state !== 'LEAVING') ?? state.patrons[0];
  if (!patron) return null;
  if (mode === 'force') {
    const name = patron.playerName ?? generateGuestName(state.patrons);
    patron.isTracked = true;
    patron.playerName = name;
    emitFloorEvent(state, patron.x, patron.y, 'CLUB JOINED!', 'repair');
    return { id: patron.id, joined: true, playerName: name };
  }
  const res = offerPlayersClub(state, patron.id);
  return { id: patron.id, joined: res.joined, ...(res.playerName ? { playerName: res.playerName } : {}) };
}

export function debugTriggerHardTilt(state: SimState, machineId?: string): string | null {
  const occupied = machineId !== undefined
    ? state.machines.find((m) => m.id === machineId)
    : state.machines.find((m) => m.patronId !== null && !m.pendingInstall && !m.pendingRemoval);
  const targetId = debugTriggerFault(state, 'RAM_CLEAR_TILT', occupied?.id);
  if (!targetId) return null;
  kickGuestFromMachine(state, targetId, 'hard_tilt');
  return targetId;
}

export function debugTriggerJackpotAura(state: SimState, machineId?: string): number {
  const target = machineId !== undefined
    ? state.machines.find((m) => m.id === machineId)
    : state.machines.find((m) => m.state === 'IN_USE') ?? state.machines[0];
  if (!target) return 0;
  return applyJackpotHappinessAura(state, target.pos);
}

export function debugSetEconomyBalance(state: SimState, value: number): number {
  const clamped = clampEconomyBalance(value);
  state.economyBalance = clamped;
  return clamped;
}

export function debugSetGamingMood(state: SimState, mood: number): number {
  const clamped = clampGamingMood(mood);
  state.gamingMood = clamped;
  return clamped;
}

export function debugTriggerSurpriseAudit(state: SimState): boolean {
  return triggerSurpriseGamingAudit(state);
}

export function debugMasterCoreFaults(
  state: SimState,
  techId?: string,
): { id: string; name: string; promotedTo: string } | null {
  const tech =
    (techId ? state.techs.find((t) => t.id === techId) : undefined) ??
    state.techs.find((t) => t.role === 'green_tech' && !t.suspended);
  if (!tech) return null;

  let added = 0;
  for (const f of FAULT_CATALOG) {
    if ((tech.knownFaults[f.id] ?? 0) < TECH_TUNING.maxMastery) {
      tech.knownFaults[f.id] = TECH_TUNING.maxMastery;
      added += 1;
      if (added >= 3) break;
    }
  }
  runPayForSkillsCheck(state);
  return { id: tech.id, name: tech.name, promotedTo: getStaffRoleLabel(tech) };
}

export function debugToggleLeadSuspend(
  state: SimState,
): { id: string; name: string; suspended: boolean } | null {
  const lead = state.techs.find((t) => t.role === 'lead_tech');
  if (!lead) return null;
  if (lead.suspended) {
    reinstateStaff(state, lead.id);
  } else {
    suspendStaff(state, lead.id, 'Debug bandwidth test');
  }
  return { id: lead.id, name: lead.name, suspended: Boolean(lead.suspended) };
}

export function debugSpawnHappyAnonymousGuest(state: SimState): string | null {
  const counters = getCounters(state);
  const nextId = `patron-${counters.patron + 1}`;
  const patron = spawnPatronToIdleMachine(state, nextId, () => 0.5, 'gold');
  if (!patron) return null;
  counters.patron += 1;
  patron.isTracked = false;
  patron.playerName = undefined;
  patron.happiness = 85;
  patron.clubPitchCooldownUntilSec = 0;
  patron.lastPositiveEventSec = state.elapsedSec;
  if (patron.targetMachineId) {
    const idx = state.machines.findIndex((m) => m.id === patron.targetMachineId && m.state === 'IDLE');
    if (idx !== -1) {
      const m = state.machines[idx];
      const front = findCabinetInteractionTile(state.grid, { x: m.pos.x, y: m.pos.y }, m);
      if (front) {
        patron.x = front.x;
        patron.y = front.y;
      }
      patron.path = [];
      patron.state = 'PLAYING';
      state.machines[idx] = assignPatron(m, patron.id);
    }
  }
  return patron.id;
}

export function debugAdvanceShift(state: SimState): ShiftRecapEntry {
  return transitionToShift(state);
}

export function debugJumpToShift(state: SimState, shift: ShiftName): ShiftRecapEntry {
  return transitionToShift(state, shift);
}

export function debugFlagMultipleCoinTests(state: SimState, count = 3): number {
  let flagged = 0;
  for (let i = 0; i < state.machines.length && flagged < count; i += 1) {
    const m = state.machines[i];
    if (m.pendingInstall || m.pendingRemoval || m.needsCoinTest) continue;
    state.machines[i] = {
      ...m,
      needsCoinTest: true,
      coinTestQueued: false,
      coinTestReason: 'SECURE_SETTING',
      coinTestOrigin: 'config',
    };
    flagged += 1;
  }
  return flagged;
}

export function debugSetPrioritySlotCap(state: SimState, mode: PrioritySlotCapMode): number {
  setFloorPolicy(state, 'prioritySlotCap', mode);
  return POLICY_TUNING.prioritySlots[mode];
}

export function debugLogSampleDiscipline(
  state: SimState,
  kind: 'verbal' | 'written' | 'internal_audit',
  techId?: string,
): { staffName: string; action: string } | null {
  const tech =
    (techId ? state.techs.find((t) => t.id === techId) : undefined) ??
    state.techs.find((t) => !t.suspended) ??
    state.techs[0];
  if (!tech) return null;

  if (kind === 'internal_audit') {
    const entry = appendDisciplineEntry(state, {
      tech,
      action: 'coaching',
      reason: 'Sample internal audit coaching note',
      issuedBy: 'internal_audit',
      levelAfter: tech.disciplineLevel ?? 0,
    });
    return { staffName: entry.staffName, action: entry.action };
  }

  const level = kind === 'written' ? 2 : 1;
  tech.disciplineLevel = Math.max(tech.disciplineLevel ?? 0, level) as 0 | 1 | 2 | 3;
  if (!Array.isArray(tech.disciplineHistory)) tech.disciplineHistory = [];
  tech.disciplineHistory.push({
    level,
    reason: kind === 'written' ? 'Sample written warning (debug)' : 'Sample verbal coaching (debug)',
    timestampSec: state.elapsedSec,
  });
  const entry = appendDisciplineEntry(state, {
    tech,
    action: kind,
    reason: kind === 'written' ? 'Sample written warning (debug)' : 'Sample verbal coaching (debug)',
    issuedBy: 'manual',
    levelAfter: tech.disciplineLevel,
  });
  return { staffName: entry.staffName, action: entry.action };
}

export function debugIssueGamingFine(
  state: SimState,
  tier: GamingFineTier,
  machineId?: string,
  techId?: string,
): { tier: GamingFineTier; cashFine: number; repHit: number } {
  return applyGamingFine(state, tier, `Debug ${tier} Gaming fine`, machineId, techId);
}

export function debugTriggerFloorEvent(state: SimState, id: FloorEventId): ActiveFloorEvent {
  return triggerGlobalEvent(state, id);
}

export function debugClearFloorEvent(state: SimState): boolean {
  return clearActiveFloorEvent(state);
}

export function debugSeedMetricsHistory(state: SimState, count = 40): MetricsSnapshot[] {
  return seedSampleMetricsHistory(state, count);
}

export function debugClearMetricsHistory(state: SimState): void {
  clearMetricsHistory(state);
}

export function debugFireWithoutFinal(
  state: SimState,
  techId?: string,
): { staffName: string; result: FireStaffResult } | null {
  if (state.techs.length <= 1) return null;
  const target =
    (techId ? state.techs.find((t) => t.id === techId) : undefined) ??
    state.techs.find((t) => (t.disciplineLevel ?? 0) < 3) ??
    state.techs[0];
  if (!target) return null;
  const staffName = target.name;
  const result = fireStaff(state, target.id, () => 0);
  return { staffName, result };
}

export function debugUnlockAllRooms(state: SimState): number {
  return unlockAllRooms(state, true);
}

export function debugSpawnSupportStaff(
  state: SimState,
  role: Extract<StaffRole, 'cage_cashier' | 'cocktail_server' | 'club_host'>,
): { id: string; name: string; role: StaffRole } | null {
  const spawn = findWalkableSpawnTile(state);
  if (!spawn) return null;
  const counters = getCounters(state);
  counters.tech += 1;
  const picked = pickUniqueStaffName(state.techs);
  const shift = getEffectiveShiftState(state).current;
  const tech = createTech(`tech-${counters.tech}`, picked.fullName, spawn.x, spawn.y, role, {
    firstName: picked.firstName,
    lastName: picked.lastName,
  });
  tech.assignedShift = shift;
  state.techs.push(tech);
  pushEvent(state, spawn.x, spawn.y, `+${getStaffRoleLabel(tech).toUpperCase()}`, 'repair');
  return { id: tech.id, name: tech.name, role };
}

export function debugDropStaffStamina(
  state: SimState,
  techId?: string,
  targetStamina = 10,
): { staffName: string; stamina: number } | null {
  const tech =
    (techId ? state.techs.find((t) => t.id === techId) : undefined) ??
    state.techs.find((t) => !t.suspended) ??
    state.techs[0];
  if (!tech) return null;
  tech.stamina = Math.max(0, Math.min(TECH_TUNING.maxStat, targetStamina));
  releaseTechAssignments(state, tech);
  tech.state = 'IDLE';
  pushEvent(state, tech.pos.x, tech.pos.y, 'FATIGUED', 'warn');
  return { staffName: tech.name, stamina: tech.stamina };
}

export function debugSpawnAmbiguousTilt(
  state: SimState,
  symptomId: AmbiguousSymptomId,
  forceFirstRootCause = false,
  machineId?: string,
): { machineId: string; symptomId: AmbiguousSymptomId; rootCauseId: string } | null {
  const entry = getSymptomEntry(symptomId);
  const forcedId = forceFirstRootCause ? entry.rootCauses[0].id : undefined;
  const targetId = spawnAmbiguousTilt(state, symptomId, {
    machineId,
    rootCauseId: forcedId,
  });
  if (!targetId) return null;
  const m = state.machines.find((cab) => cab.id === targetId);
  return {
    machineId: targetId,
    symptomId,
    rootCauseId: m?.hiddenRootCauseId ?? entry.rootCauses[0].id,
  };
}

export function debugForceBlindSwapBreakage(
  state: SimState,
  machineId?: string,
  techId?: string,
): { machineId: string; techName: string; status: string } | null {
  const targetId =
    spawnAmbiguousTilt(state, 'BV_REJECT', { machineId, rootCauseId: 'dirty_optical_lenses' }) ??
    machineId;
  if (!targetId) return null;
  const tech =
    (techId ? state.techs.find((t) => t.id === techId) : undefined) ??
    state.techs.find((t) => t.role === 'green_tech') ??
    state.techs[0];
  if (!tech) return null;
  state.partsInventory.BILL_VALIDATOR.good = Math.max(1, state.partsInventory.BILL_VALIDATOR.good);
  startDiagnosticSession(state, targetId, tech.id);
  const res = runDiagnosticAction(state, targetId, 'bv_swap_head', () => 0);
  return {
    machineId: targetId,
    techName: tech.name,
    status: res.status ?? 'error',
  };
}

export function debugSpawnUnpairedTech0(state: SimState): { id: string; name: string } | null {
  const spawn = findWalkableSpawnTile(state);
  if (!spawn) return null;
  const counters = getCounters(state);
  counters.tech += 1;
  const picked = pickUniqueStaffName(state.techs);
  const shift = getEffectiveShiftState(state).current;
  const tech = createTech(`tech-${counters.tech}`, picked.fullName, spawn.x, spawn.y, 'green_tech', {
    techTier: '0',
    firstName: picked.firstName,
    lastName: picked.lastName,
  });
  tech.assignedShift = shift;
  tech.pairedWithTechId = undefined;
  state.techs.push(tech);
  pushEvent(state, spawn.x, spawn.y, '+TECH 0', 'repair');
  return { id: tech.id, name: tech.name };
}

export function debugToggleFreeRoomEdits(state: SimState): boolean {
  const next = !state.debugFreeRoomEdits;
  state.debugFreeRoomEdits = next;
  return next;
}

export function debugVerifyRoomPathing(state: SimState): {
  ok: boolean;
  roomId: string;
  techPathLen: number;
  guestPathLen: number;
  message: string;
} {
  let room = getRoom(state, 'players_club_desk');
  if (!room) {
    // Try central island spot first; fall back to any open 2×2 spot
    const placed = placeRoom(state, 'players_club_desk', 9, 6, 2, 2, { free: true });
    if (!placed.ok) {
      placeRoom(state, 'players_club_desk', 1, 8, 2, 2, { free: true });
    }
    room = getRoom(state, 'players_club_desk');
  } else {
    moveRoom(state, 'players_club_desk', 9, 6, { width: 2, height: 2, free: true });
    room = getRoom(state, 'players_club_desk');
  }
  if (!room) {
    return {
      ok: false,
      roomId: 'players_club_desk',
      techPathLen: 0,
      guestPathLen: 0,
      message: 'Could not place test island room',
    };
  }
  const door = getRoomDoorTile(room, state.grid.width, state.grid.height);
  const out = getRoomDoorOutsideTile(room, state.grid.width, state.grid.height);
  const leftTile = { x: Math.max(0, room.x - 1), y: Math.min(state.grid.height - 1, room.y + 1) };
  const rightTile = { x: Math.min(state.grid.width - 1, room.x + room.width), y: Math.max(0, room.y) };
  const techStart = isWalkableTile(state.grid, leftTile) ? leftTile : out;
  const guestStart = isWalkableTile(state.grid, rightTile) ? rightTile : out;

  const techPath = findPath(state.grid, techStart, door);
  const guestPath = findPath(state.grid, guestStart, out);
  const ok = techPath.length > 0 || (techStart.x === door.x && techStart.y === door.y);
  const tech = state.techs.find((t) => !t.suspended);
  if (tech && ok) {
    tech.pos = { x: techStart.x, y: techStart.y };
    tech.path = [...techPath];
    tech.state = techPath.length > 0 ? 'WALKING_TO_CABINET' : 'IDLE';
  }
  return {
    ok,
    roomId: room.id,
    techPathLen: techPath.length,
    guestPathLen: guestPath.length,
    message: ok
      ? `Path OK around ${room.id} (tech ${techPath.length} steps -> door, guest ${guestPath.length} steps)`
      : `Pathing blocked to ${room.id} door (${door.x},${door.y})`,
  };
}

export function debugSetMachineDenom(
  state: SimState,
  denom: DenomValue,
  machineId?: string,
): { id: string; denom: DenomValue } | null {
  const target =
    (machineId ? state.machines.find((m) => m.id === machineId) : undefined) ??
    state.machines[0];
  if (!target) return null;
  if (!setMachineDenom(state, target.id, denom)) return null;
  return { id: target.id, denom };
}

export function debugSpawnTieredCrowd(
  state: SimState,
  rng: () => number = Math.random,
): { spawned: number; targets: string[] } {
  const tiers: readonly PatronTier[] = ['bronze', 'silver', 'gold', 'platinum'];
  const counters = getCounters(state);
  const targets: string[] = [];
  for (const tier of tiers) {
    counters.patron += 1;
    const spawned = spawnPatronToIdleMachine(state, `p-dbg-${counters.patron}`, rng, tier);
    if (spawned && spawned.targetMachineId) {
      targets.push(`${tier[0].toUpperCase()}:${spawned.targetMachineId.toUpperCase()}`);
    }
  }
  return { spawned: targets.length, targets };
}

export function debugSpawnDeepCase(
  state: SimState,
  symptomId: DeepFaultId,
  options?: {
    machineId?: string;
    rootCauseId?: string;
    forceIntermittent?: boolean;
    forceDisputedJackpot?: boolean;
    forceStumped?: boolean;
  },
): string | null {
  return spawnDeepDiagnosticCase(state, symptomId, options);
}

export function debugTriggerRepeatCallNow(
  state: SimState,
  machineId?: string,
): number {
  return triggerPendingRepeatCallNow(state, machineId);
}

export function debugToggleRevealHiddenCause(state: SimState): boolean {
  const next = !state.debugRevealHiddenCause;
  state.debugRevealHiddenCause = next;
  return next;
}

export function debugMarkOosFine(
  state: SimState,
  machineId?: string,
): string | null {
  const target =
    machineId !== undefined
      ? state.machines.find((m) => m.id === machineId && !m.pendingInstall && !m.pendingRemoval)
      : state.machines.find((m) => !m.pendingInstall && !m.pendingRemoval);
  if (!target) return null;
  const ok = setMachineOos(state, target.id, 'fine', undefined, 'Debug Gaming fine hold');
  return ok ? target.id : null;
}

export function debugSetCoinTestOutcome(
  state: SimState,
  mode: CoinTestDebugOutcome,
): CoinTestDebugOutcome {
  state.debugCoinTestOutcome = mode;
  return mode;
}

export function debugFlagMachineMeal(
  state: SimState,
  machineId?: string,
  techId?: string,
): string | null {
  const m =
    machineId !== undefined
      ? state.machines.find((x) => x.id === machineId && !x.pendingInstall && !x.pendingRemoval)
      : state.machines.find((x) => !x.pendingInstall && !x.pendingRemoval);
  if (!m) return null;
  const tech =
    (techId !== undefined ? state.techs.find((t) => t.id === techId) : undefined) ??
    state.techs.find((t) => t.role === 'green_tech') ??
    state.techs[0];
  if (!tech) return null;
  appendMealEntry(m, {
    timestampSec: state.elapsedSec,
    initials: getStaffInitials(tech),
    role: tech.role,
    authorRole: 'green_tech',
    reason: 'SLOPPY_ENTRY',
    missedSignOff: true,
    note: 'Debug: unsigned MEAL ! discrepancy',
  });
  return m.id;
}

export function debugInjectUnflaggedSealIssue(
  state: SimState,
  machineId?: string,
): string | null {
  const m =
    machineId !== undefined
      ? state.machines.find((x) => x.id === machineId && !x.pendingInstall && !x.pendingRemoval)
      : state.machines.find((x) => !x.pendingInstall && !x.pendingRemoval);
  if (!m) return null;
  m.unflaggedSealIssue = true;
  m.lastAudited = undefined;
  return m.id;
}

export function debugCompleteMachineAuditNow(
  state: SimState,
  machineId?: string,
): MachineAuditCompletionResult | null {
  const m =
    (machineId !== undefined ? state.machines.find((x) => x.id === machineId && x.pendingAudit) : undefined) ??
    state.machines.find((x) => Boolean(x.pendingAudit));
  if (!m || !m.pendingAudit) return null;
  const tech =
    (m.pendingAudit.assignedTechId
      ? state.techs.find((t) => t.id === m.pendingAudit?.assignedTechId)
      : undefined) ??
    state.techs.find((t) => isEligibleMachineAuditor(state, t)) ??
    state.techs[0];
  if (!tech) return null;
  const res = completeMachineAudit(state, m.id, tech);
  if (tech.floorJob?.kind === 'machine_audit' && tech.floorJob.machineId === m.id) {
    tech.floorJob = null;
    tech.state = 'IDLE';
    tech.path = [];
    tech.actionRemainingSec = 0;
    if (tech.override?.kind === 'ASSIGN_MACHINE') tech.override = undefined;
  }
  return res;
}

export function debugSeedStaffLog(
  state: SimState,
  staffId?: string,
): { staffId: string; staffName: string; added: number } | null {
  const tech =
    (staffId !== undefined ? state.techs.find((t) => t.id === staffId) : undefined) ??
    state.techs[0];
  if (!tech) return null;
  const cabId = state.machines[0]?.id ?? 'cab-1';
  const samples: readonly {
    kind: 'action' | 'discipline';
    summary: string;
    detail?: string;
    machineId?: string;
    tags: readonly import('./types').StaffLogTag[];
  }[] = [
    { kind: 'action', summary: `Clocked in for Day shift`, tags: ['action', 'shift', 'shift_system'] },
    { kind: 'action', summary: `Repaired TITO_JAM on ${cabId.toUpperCase()}`, machineId: cabId, tags: ['action', 'repair', 'clean'] },
    { kind: 'action', summary: `Paired to shadow mentor`, tags: ['action', 'shadow', 'policy'] },
    { kind: 'action', summary: `Diagnosed PSU_FAULT on ${cabId.toUpperCase()}`, machineId: cabId, tags: ['action', 'diagnostic', 'clean'] },
    { kind: 'action', summary: `Blind-swap breakage on ${cabId.toUpperCase()}`, detail: 'Fried power supply', machineId: cabId, tags: ['action', 'diagnostic', 'blind_swap', 'breakage', 'error'] },
    { kind: 'action', summary: `Coin test passed on ${cabId.toUpperCase()}`, machineId: cabId, tags: ['action', 'coin_test', 'meal', 'clean'] },
    { kind: 'action', summary: `Coin test failed (#1) on ${cabId.toUpperCase()}`, detail: 'Meter delta miscount', machineId: cabId, tags: ['action', 'coin_test', 'meal', 'error'] },
    { kind: 'action', summary: `Coin test failed (#2) on ${cabId.toUpperCase()}`, detail: 'Incomplete red-ink verification — Tech II / Lead required', machineId: cabId, tags: ['action', 'coin_test', 'meal', 'error', 'needs_review'] },
    { kind: 'action', summary: `Spot-audited ${cabId.toUpperCase()}`, machineId: cabId, tags: ['action', 'audit', 'internal_audit', 'clean'] },
    { kind: 'action', summary: `Remediated ${cabId.toUpperCase()} — escalated to coin test`, machineId: cabId, tags: ['action', 'audit', 'remediate', 'internal_audit'] },
    { kind: 'action', summary: `Hand-pay cleared $1,250 on ${cabId.toUpperCase()}`, machineId: cabId, tags: ['action', 'handpay', 'clean'] },
    { kind: 'action', summary: `Reopened ${cabId.toUpperCase()} without soak`, machineId: cabId, tags: ['action', 'diagnostic', 'soak_skipped', 'repeat_call'] },
    { kind: 'discipline', summary: `COACHING: Spot remediation reconciled MEAL ! on ${cabId.toUpperCase()}`, machineId: cabId, tags: ['discipline', 'coaching', 'internal_audit'] },
    { kind: 'discipline', summary: `VERBAL: Missed MEAL sign-off on ${cabId.toUpperCase()}`, machineId: cabId, tags: ['discipline', 'verbal', 'policy', 'follow_up'] },
    { kind: 'discipline', summary: `WRITTEN: Repeated coin test error on ${cabId.toUpperCase()}`, machineId: cabId, tags: ['discipline', 'written', 'policy'] },
  ];
  for (const s of samples) {
    appendStaffLog(state, {
      tech,
      kind: s.kind,
      summary: s.summary,
      detail: s.detail,
      machineId: s.machineId,
      tags: s.tags,
    });
  }
  return { staffId: tech.id, staffName: tech.name, added: samples.length };
}

export function debugTestStaffLogCap(
  state: SimState,
  staffId?: string,
): { staffId: string; staffName: string; count: number } | null {
  const tech =
    (staffId !== undefined ? state.techs.find((t) => t.id === staffId) : undefined) ??
    state.techs[0];
  if (!tech) return null;
  for (let i = 1; i <= 120; i += 1) {
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: `Cap test entry #${i}`,
      tags: ['action', 'repair', i % 5 === 0 ? 'error' : 'clean'],
    });
  }
  return {
    staffId: tech.id,
    staffName: tech.name,
    count: state.staffLogs?.[tech.id]?.length ?? 0,
  };
}

export function debugClearStaffLog(
  state: SimState,
  staffId?: string,
): { staffId: string; staffName: string } | null {
  const tech =
    (staffId !== undefined ? state.techs.find((t) => t.id === staffId) : undefined) ??
    state.techs[0];
  if (!tech) return null;
  if (state.staffLogs) {
    delete state.staffLogs[tech.id];
  }
  return { staffId: tech.id, staffName: tech.name };
}

export function debugSpawnArtShowcase(state: SimState): { placed: number; message: string } {
  const types: readonly ('reel' | 'video' | 'poker')[] = ['reel', 'video', 'poker'];
  const facings: readonly CabinetFacing[] = ['N', 'S', 'E', 'W'];
  let placed = 0;

  for (let i = 0; i < state.machines.length && i < 12; i += 1) {
    const m = state.machines[i];
    const t = types[Math.floor(i / 4) % 3];
    const f = facings[i % 4];
    m.cabinetType = t;
    m.facing = f;
    m.denom = i === 0 || i === 6 ? 25 : i % 3 === 0 ? 5 : 0.25;
    m.modelId = m.denom >= 5 ? 'high_limit' : 'video';
    if (i === 0) {
      m.state = 'IN_USE';
      m.activeFaultId = null;
    } else if (i === 1) {
      m.state = 'FAULTED';
      m.activeFaultId = 'BILL_VAL_JAM';
    } else if (i === 2) {
      m.state = 'JACKPOT_LOCKUP';
      m.pendingPayoutAmount = 2500;
      m.needsPayout = false;
    } else if (i === 3) {
      m.state = 'OUT_OF_SERVICE';
      m.oosReason = 'MANUAL';
      m.oosDetail = 'Showcase';
    } else if (i === 4) {
      m.state = 'REPAIRING';
      m.activeFaultId = 'TOUCH_DRIFT';
    }
    placed += 1;
  }

  return {
    placed,
    message: `Showcase applied across ${placed} cabinets (Reel/Video/Poker × N/S/E/W + overlays + $25 high-denom)`,
  };
}

export function debugQueueGracefulOos(
  state: SimState,
  machineId?: string,
): { machineId: string; result: RequestMachineOosResult } | null {
  const target =
    (machineId !== undefined ? state.machines.find((m) => m.id === machineId) : undefined) ??
    state.machines.find((m) => isMachineOccupied(state, m) && !m.pendingOos) ??
    state.machines.find((m) => m.state !== 'OUT_OF_SERVICE' && !m.pendingInstall && !m.pendingRemoval);
  if (!target) return null;
  const result = requestMachineOos(state, target.id, {
    mode: 'graceful',
    reason: 'manual',
    requestedBy: 'player',
  });
  return { machineId: target.id, result };
}

export function debugForceGuestLeave(
  state: SimState,
  machineId?: string,
): { machineId: string; patronId: string; promotedToOos: boolean } | null {
  return forceGuestLeaveForDebug(state, machineId);
}
