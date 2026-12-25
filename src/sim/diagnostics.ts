import type {
  DiagnosticActionLogEntry,
  DiagnosticActionStatus,
  DiagnosticBlockedReason,
  DiagnosticSession,
  MachineState,
  PartType,
  SimState,
  SlotTech,
} from './types';
import { getDiagnosticScript } from './diagnosticCatalog';
import { FAULTS_BY_ID } from './faults';
import { emitFloorEvent } from './floorActions';
import { HR_COMPLIANCE_TUNING, getMealInitialsForTech, getPairedMentor } from './hrCompliance';
import { startReboot } from './machine';
import { MEAL_TUNING, appendMealEntry } from './meal';
import { isConsumablePart } from './parts';
import { recordGamingSealCleared } from './policies';
import { PART_COSTS, TECH_TUNING, grantFaultMastery } from './techHelpers';
import { WORLD_TUNING, clampReputation } from './worldSetup';

export const DIAGNOSTIC_TUNING = {
  actionStaminaCost: 3,
  redHerringStaminaCost: 5,
  actionTimeSec: 2,
  redHerringTimeSec: 4,
  confirmedBonusXp: 100,
  blindRepairXp: 35,
} as const;

const DIAGNOSTIC_ELIGIBLE_STATES: readonly MachineState[] = [
  'FAULTED',
  'DIAGNOSING',
  'AWAITING_PART',
  'AWAITING_INSPECTOR',
  'OUT_OF_SERVICE',
];

const COMPLETED_STATUSES: readonly DiagnosticActionStatus[] = ['ok', 'red_herring', 'root_cause'];

export interface DiagnosticActionResult {
  ok: boolean;
  status?: DiagnosticActionStatus;
  entry?: DiagnosticActionLogEntry;
  session: DiagnosticSession | null;
  blockedReason?: DiagnosticBlockedReason;
  missingPart?: PartType;
}

export interface DiagnosticRepairResult {
  ok: boolean;
  rootCauseConfirmed: boolean;
  xpGranted: number;
  blockedReason?: DiagnosticBlockedReason;
  missingPart?: PartType;
}

function hasGoodPart(state: SimState, part: PartType, tech?: SlotTech): boolean {
  return state.partsInventory[part].good > 0 || tech?.carriedPart === part;
}

function hasGamingClearance(state: SimState, machineCleared?: boolean): boolean {
  return Boolean(machineCleared) || state.inspector.status === 'ON_SITE';
}

function resolveDiagnosticTech(state: SimState, machineId: string, preferredTechId?: string): SlotTech | undefined {
  if (preferredTechId !== undefined) {
    const exact = state.techs.find((t) => t.id === preferredTechId);
    if (exact) return exact;
  }
  const ticket = state.tickets.find((t) => t.machineId === machineId && t.status !== 'RESOLVED');
  const ticketTechId = ticket?.escalatedByTechId ?? ticket?.assignedTechId;
  if (ticketTechId) {
    const found = state.techs.find((t) => t.id === ticketTechId);
    if (found) return found;
  }
  const machine = state.machines.find((m) => m.id === machineId);
  if (machine?.assignedTechId) {
    const found = state.techs.find((t) => t.id === machine.assignedTechId);
    if (found) return found;
  }
  return state.techs.find((t) => t.role !== 'bench_tech') ?? state.techs[0];
}

function refreshSessionBlockers(state: SimState, machineIndex: number): void {
  const machine = state.machines[machineIndex];
  const session = machine.diagnosticSession;
  if (!session || machine.activeFaultId === null) return;

  const fault = FAULTS_BY_ID[machine.activeFaultId];
  const tech = state.techs.find((t) => t.id === session.techId);

  if (session.blockedReason === 'BLOCKED_SEAL') {
    if (hasGamingClearance(state, machine.inspectorCleared)) {
      session.blockedReason = undefined;
    }
  } else if (session.blockedReason === 'BLOCKED_NO_PART') {
    if (fault.requiredPart === null || hasGoodPart(state, fault.requiredPart, tech)) {
      session.blockedReason = undefined;
    }
  }
}

export function startDiagnosticSession(
  state: SimState,
  machineId: string,
  techId?: string,
): DiagnosticSession | null {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return null;
  const machine = state.machines[idx];
  if (machine.activeFaultId === null || !DIAGNOSTIC_ELIGIBLE_STATES.includes(machine.state)) {
    return null;
  }

  if (machine.diagnosticSession) {
    refreshSessionBlockers(state, idx);
    return machine.diagnosticSession;
  }

  const tech = resolveDiagnosticTech(state, machineId, techId);
  const script = getDiagnosticScript(machine.activeFaultId);
  const session: DiagnosticSession = {
    machineId: machine.id,
    techId: tech?.id ?? 'operator',
    symptom: script.symptom,
    actionsTaken: [],
    rootCauseConfirmed: false,
    startedAtSec: state.elapsedSec,
  };
  state.machines[idx] = { ...machine, diagnosticSession: session };
  return session;
}

export function runDiagnosticAction(
  state: SimState,
  machineId: string,
  actionId: string,
): DiagnosticActionResult {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return { ok: false, session: null };
  const machine = state.machines[idx];
  const session = machine.diagnosticSession;
  if (!session || machine.activeFaultId === null) {
    return { ok: false, session: null };
  }

  const script = getDiagnosticScript(machine.activeFaultId);
  const action = script.actions.find((a) => a.id === actionId);
  if (!action) return { ok: false, session };

  const alreadyCompleted = session.actionsTaken.some(
    (entry) => entry.actionId === actionId && COMPLETED_STATUSES.includes(entry.status),
  );
  if (alreadyCompleted) {
    return { ok: false, session };
  }

  const tech = state.techs.find((t) => t.id === session.techId);

  if (action.requiresGamingSeal && !hasGamingClearance(state, machine.inspectorCleared)) {
    const entry: DiagnosticActionLogEntry = {
      actionId: action.id,
      label: action.label,
      resultText: 'Blocked — Gaming inspector must be on-site to break the CPU seal.',
      status: 'blocked_seal',
    };
    session.actionsTaken.push(entry);
    session.blockedReason = 'BLOCKED_SEAL';
    return {
      ok: false,
      status: 'blocked_seal',
      entry,
      session,
      blockedReason: 'BLOCKED_SEAL',
    };
  }

  if (action.requiresPart && !hasGoodPart(state, action.requiresPart, tech)) {
    const label = action.requiresPart.replaceAll('_', ' ');
    const entry: DiagnosticActionLogEntry = {
      actionId: action.id,
      label: action.label,
      resultText: `Blocked — Out of good ${label} stock in Parts Cage.`,
      status: 'blocked_part',
    };
    session.actionsTaken.push(entry);
    session.blockedReason = 'BLOCKED_NO_PART';
    return {
      ok: false,
      status: 'blocked_part',
      entry,
      session,
      blockedReason: 'BLOCKED_NO_PART',
      missingPart: action.requiresPart,
    };
  }

  session.blockedReason = undefined;
  state.elapsedSec += action.isRedHerring
    ? DIAGNOSTIC_TUNING.redHerringTimeSec
    : DIAGNOSTIC_TUNING.actionTimeSec;
  if (tech) {
    const staminaCost = action.isRedHerring
      ? DIAGNOSTIC_TUNING.redHerringStaminaCost
      : DIAGNOSTIC_TUNING.actionStaminaCost;
    tech.stamina = Math.max(TECH_TUNING.minStat, tech.stamina - staminaCost);
  }

  const status: DiagnosticActionStatus = action.revealsRootCause
    ? 'root_cause'
    : action.isRedHerring
      ? 'red_herring'
      : 'ok';

  if (action.revealsRootCause) {
    session.rootCauseConfirmed = true;
    state.machines[idx] = { ...machine, faultIdentified: true };
  }

  const entry: DiagnosticActionLogEntry = {
    actionId: action.id,
    label: action.label,
    resultText: action.resultText,
    status,
  };
  session.actionsTaken.push(entry);

  return { ok: true, status, entry, session };
}

export function completeDiagnosticRepair(
  state: SimState,
  machineId: string,
): DiagnosticRepairResult {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return { ok: false, rootCauseConfirmed: false, xpGranted: 0 };
  const machine = state.machines[idx];
  const session = machine.diagnosticSession;
  if (!session || machine.activeFaultId === null) {
    return { ok: false, rootCauseConfirmed: false, xpGranted: 0 };
  }

  const fault = FAULTS_BY_ID[machine.activeFaultId];
  const script = getDiagnosticScript(fault.id);
  const tech = state.techs.find((t) => t.id === session.techId);

  if (fault.requiresGamingBoard && !hasGamingClearance(state, machine.inspectorCleared)) {
    session.blockedReason = 'BLOCKED_SEAL';
    return {
      ok: false,
      rootCauseConfirmed: session.rootCauseConfirmed,
      xpGranted: 0,
      blockedReason: 'BLOCKED_SEAL',
    };
  }

  if (fault.requiredPart !== null && !hasGoodPart(state, fault.requiredPart, tech)) {
    session.blockedReason = 'BLOCKED_NO_PART';
    return {
      ok: false,
      rootCauseConfirmed: session.rootCauseConfirmed,
      xpGranted: 0,
      blockedReason: 'BLOCKED_NO_PART',
      missingPart: fault.requiredPart,
    };
  }

  let repairCostAdd = 0;
  if (fault.requiredPart !== null) {
    const part = fault.requiredPart;
    if (tech?.carriedPart === part) {
      tech.carriedPart = null;
    } else {
      state.partsInventory[part].good -= 1;
    }
    if (!isConsumablePart(part)) {
      state.partsInventory[part].broken += 1;
    }
    repairCostAdd = PART_COSTS[part];
  }

  const updatedMachine = {
    ...machine,
    metrics: {
      ...machine.metrics,
      totalRepairCost: machine.metrics.totalRepairCost + repairCostAdd,
    },
    mealLog: [...(machine.mealLog ?? [])],
  };

  if (fault.requiresGamingBoard) {
    appendMealEntry(updatedMachine, {
      timestampSec: state.elapsedSec,
      initials: 'GB',
      role: 'inspector',
      reason: 'SEAL_BREAK',
      faultId: fault.id,
    });
    appendMealEntry(updatedMachine, {
      timestampSec: state.elapsedSec,
      initials: 'GB',
      role: 'inspector',
      reason: 'RE_SEAL',
      faultId: fault.id,
    });
    recordGamingSealCleared(state);
  }

  const baseXp = session.rootCauseConfirmed
    ? DIAGNOSTIC_TUNING.confirmedBonusXp
    : DIAGNOSTIC_TUNING.blindRepairXp;
  const pairedMentor = tech ? getPairedMentor(state, tech) : null;
  const xpGranted = pairedMentor
    ? Math.round(baseXp * HR_COMPLIANCE_TUNING.pairXpBonusMultiplier)
    : baseXp;
  if (tech) {
    grantFaultMastery(tech, fault.id, xpGranted);
    tech.serviceCallsCompleted = (tech.serviceCallsCompleted ?? 0) + 1;
    if (pairedMentor && (tech.shadowRequiredRemaining ?? 0) > 0) {
      tech.shadowRequiredRemaining = Math.max(0, (tech.shadowRequiredRemaining ?? 0) - 1);
    }
  }

  appendMealEntry(updatedMachine, {
    timestampSec: state.elapsedSec,
    initials: tech ? getMealInitialsForTech(state, tech) : 'OP',
    role: tech?.role ?? 'player',
    reason: 'DIAG_REPAIR',
    faultId: fault.id,
    note: session.rootCauseConfirmed
      ? `Root cause confirmed: ${script.rootCauseSummary}`
      : 'Blind repair (root cause unconfirmed)',
  });

  if (updatedMachine.metrics.rootCauseFlagged) {
    updatedMachine.metrics = {
      ...updatedMachine.metrics,
      rootCauseFlagged: false,
      flaggedFaultId: undefined,
      rootCauseShieldSec: MEAL_TUNING.rootCauseShieldDurationSec,
    };
  }

  const rebooting = startReboot({
    ...updatedMachine,
    state: 'REPAIRING',
    oosReason: undefined,
    oosDetail: undefined,
    inspectorCleared: fault.requiresGamingBoard ? true : updatedMachine.inspectorCleared,
  });
  if (fault.id === 'RAM_CLEAR_TILT') {
    rebooting.needsCoinTest = true;
    rebooting.coinTestReason = 'RAM_CLEAR';
  }
  rebooting.diagnosticSession = undefined;
  state.machines[idx] = rebooting;

  const resolvedTicketIds = new Set<string>();
  for (const ticket of state.tickets) {
    if (ticket.machineId === machineId && ticket.status !== 'RESOLVED') {
      resolvedTicketIds.add(ticket.id);
      ticket.status = 'RESOLVED';
      ticket.needsEscalation = false;
      ticket.assignedTechId = null;
    }
  }

  for (const t of state.techs) {
    const workingTicket = t.assignedTicketId !== null && resolvedTicketIds.has(t.assignedTicketId);
    const overriddenHere =
      t.override?.kind === 'ASSIGN_MACHINE' && t.override.targetMachineId === machineId;
    if (workingTicket || overriddenHere) {
      t.state = 'IDLE';
      t.assignedTicketId = null;
      t.floorJob = null;
      t.path = [];
      t.actionRemainingSec = 0;
      if (t.override?.kind === 'ASSIGN_MACHINE') t.override = undefined;
    }
  }

  state.cash += WORLD_TUNING.repairBonusCash;
  state.reputation = clampReputation(state.reputation + WORLD_TUNING.repairReputationBonus);
  emitFloorEvent(state, rebooting.pos.x, rebooting.pos.y, 'FIXED', 'repair');

  return {
    ok: true,
    rootCauseConfirmed: session.rootCauseConfirmed,
    xpGranted,
  };
}
