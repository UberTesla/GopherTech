import type {
  AmbiguousSymptomId,
  DiagnosticActionLogEntry,
  DiagnosticActionStatus,
  DiagnosticBlockedReason,
  DiagnosticSession,
  MachineState,
  PartType,
  SimState,
  SlotTech,
} from './types';
import { FAULTS_BY_ID } from './faults';
import { emitPaLine } from './flavor';
import { emitFloorEvent } from './floorActions';
import { recordManualIntervention } from './terrariumLoop';
import {
  HR_COMPLIANCE_TUNING,
  getMealInitialsForTech,
  getPairedMentor,
  issueDiscipline,
  recordRookieShadowNeed,
} from './hrCompliance';
import { appendStaffLog } from './staffLog';
import { startReboot, triggerFault } from './machine';
import { MEAL_TUNING, appendMealEntry } from './meal';
import { recordOpsMetric } from './metrics';
import { releaseTechAssignments } from './overrides';
import { PARTS_TUNING, isConsumablePart } from './parts';
import { recordGamingSealCleared } from './policies';
import { getTechTier } from './progression';
import {
  SYMPTOM_MATRIX,
  computeActionBreakageChance,
  getRootCauseDef,
  getSymptomEntry,
  getSymptomMappingForFault,
  pickHiddenRootCause,
} from './symptomMatrix';
import { PART_COSTS, TECH_TUNING, grantFaultMastery } from './techHelpers';
import { WORLD_TUNING, clampReputation, getCounters } from './worldSetup';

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

const COMPLETED_STATUSES: readonly DiagnosticActionStatus[] = [
  'ok',
  'red_herring',
  'root_cause',
  'broken_part',
];

export function spawnAmbiguousTilt(
  state: SimState,
  symptomId: AmbiguousSymptomId,
  options?: { machineId?: string; rootCauseId?: string; rng?: () => number },
): string | null {
  const rng = options?.rng ?? Math.random;
  let idx = options?.machineId
    ? state.machines.findIndex((m) => m.id === options.machineId)
    : state.machines.findIndex((m) => !m.pendingRemoval && !m.pendingInstall && (m.state === 'IN_USE' || m.state === 'IDLE'));
  if (idx === -1 && !options?.machineId) {
    idx = state.machines.findIndex((m) => !m.pendingRemoval && !m.pendingInstall);
  }
  if (idx === -1) return null;

  const target = state.machines[idx];
  const rootCause = pickHiddenRootCause(symptomId, rng, options?.rootCauseId);

  const ticketIds = new Set(
    state.tickets.filter((t) => t.machineId === target.id && t.status !== 'RESOLVED').map((t) => t.id),
  );
  for (const tech of state.techs) {
    if (
      (tech.assignedTicketId !== null && ticketIds.has(tech.assignedTicketId)) ||
      tech.floorJob?.machineId === target.id ||
      (tech.override?.kind === 'ASSIGN_MACHINE' && tech.override.targetMachineId === target.id)
    ) {
      releaseTechAssignments(state, tech);
      tech.state = 'IDLE';
    }
  }
  for (const ticket of state.tickets) {
    if (ticket.machineId === target.id && ticket.status !== 'RESOLVED') {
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

  const faulted = {
    ...triggerFault(base, rootCause.mappedFaultId),
    symptomId,
    hiddenRootCauseId: rootCause.id,
  };
  state.machines[idx] = faulted;

  const counters = getCounters(state);
  counters.ticket += 1;
  const def = FAULTS_BY_ID[rootCause.mappedFaultId];
  state.tickets.push({
    id: `ticket-${counters.ticket}`,
    machineId: target.id,
    faultId: rootCause.mappedFaultId,
    severity: def.severity,
    status: 'OPEN',
    assignedTechId: null,
    createdAtSec: state.elapsedSec,
    assignedRole: def.initialRole,
    escalated: false,
  });
  emitFloorEvent(state, faulted.pos.x, faulted.pos.y, SYMPTOM_MATRIX[symptomId].title.toUpperCase(), 'error');
  return target.id;
}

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
  const rcDef =
    session.symptomId && session.hiddenRootCauseId
      ? getRootCauseDef(session.symptomId, session.hiddenRootCauseId)
      : undefined;
  const requiresSeal = Boolean(rcDef?.requiresGamingSeal ?? fault.requiresGamingBoard);
  const requiredPart = rcDef ? rcDef.requiredPart : fault.requiredPart;
  const tech = state.techs.find((t) => t.id === session.techId);

  if (session.blockedReason === 'BLOCKED_SEAL') {
    if (!requiresSeal || hasGamingClearance(state, machine.inspectorCleared)) {
      session.blockedReason = undefined;
    }
  } else if (session.blockedReason === 'BLOCKED_NO_PART') {
    if (requiredPart === null || hasGoodPart(state, requiredPart, tech)) {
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
  const fallback = getSymptomMappingForFault(machine.activeFaultId);
  const symptomId = machine.symptomId ?? fallback.symptomId;
  const symptomEntry = getSymptomEntry(symptomId);
  const hiddenRootCauseId =
    machine.hiddenRootCauseId && getRootCauseDef(symptomId, machine.hiddenRootCauseId)
      ? machine.hiddenRootCauseId
      : fallback.rootCause.id;
  const session: DiagnosticSession = {
    machineId: machine.id,
    techId: tech?.id ?? 'operator',
    symptom: symptomEntry.symptomText,
    actionsTaken: [],
    rootCauseConfirmed: false,
    startedAtSec: state.elapsedSec,
    symptomId,
    hiddenRootCauseId,
    candidateRootCauseIds: symptomEntry.rootCauses.map((r) => r.id),
    breakagesTriggered: 0,
  };
  state.machines[idx] = {
    ...machine,
    symptomId,
    hiddenRootCauseId,
    diagnosticSession: session,
  };
  return session;
}

export function runDiagnosticAction(
  state: SimState,
  machineId: string,
  actionId: string,
  rng: () => number = Math.random,
): DiagnosticActionResult {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return { ok: false, session: null };
  recordManualIntervention(state, 'Manual workbench step');
  const machine = state.machines[idx];
  const session = machine.diagnosticSession;
  if (!session || machine.activeFaultId === null) {
    return { ok: false, session: null };
  }

  const fallback = getSymptomMappingForFault(machine.activeFaultId);
  const symptomId = session.symptomId ?? machine.symptomId ?? fallback.symptomId;
  const symptomEntry = getSymptomEntry(symptomId);
  const hiddenId = session.hiddenRootCauseId ?? machine.hiddenRootCauseId ?? fallback.rootCause.id;
  session.symptomId = symptomId;
  session.hiddenRootCauseId = hiddenId;
  const action = symptomEntry.actions.find((a) => a.id === actionId);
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
      ...(action.severity ? { severity: action.severity } : {}),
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
      ...(action.severity ? { severity: action.severity } : {}),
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

  const candidates = session.candidateRootCauseIds ?? symptomEntry.rootCauses.map((r) => r.id);
  const severity = action.severity ?? 'low';
  const nextMachine = { ...machine, symptomId, hiddenRootCauseId: hiddenId, mealLog: [...(machine.mealLog ?? [])] };
  if (action.triggersCoinTest) {
    nextMachine.needsCoinTest = true;
    nextMachine.coinTestReason = 'RAM_CLEAR';
    nextMachine.coinTestOrigin = 'repair';
  }

  if (severity === 'low') {
    const eliminated = action.eliminatesRootCauses ?? [];
    if (eliminated.includes(hiddenId)) {
      session.candidateRootCauseIds = [hiddenId];
      session.rootCauseConfirmed = true;
      nextMachine.faultIdentified = true;
      state.machines[idx] = nextMachine;
      const rc = getRootCauseDef(symptomId, hiddenId);
      const entry: DiagnosticActionLogEntry = {
        actionId: action.id,
        label: action.label,
        resultText: `${action.resultText} Pinpointed: ${rc?.label ?? hiddenId}.`,
        status: 'root_cause',
        severity,
      };
      session.actionsTaken.push(entry);
      return { ok: true, status: 'root_cause', entry, session };
    }
    const remaining = candidates.filter((id) => !eliminated.includes(id));
    session.candidateRootCauseIds = remaining.length > 0 ? remaining : [hiddenId];
    const narrowedToOne = session.candidateRootCauseIds.length === 1;
    if (narrowedToOne) {
      session.rootCauseConfirmed = true;
      nextMachine.faultIdentified = true;
    }
    state.machines[idx] = nextMachine;
    const rc = narrowedToOne ? getRootCauseDef(symptomId, session.candidateRootCauseIds[0]) : undefined;
    const status: DiagnosticActionStatus = narrowedToOne ? 'root_cause' : 'ok';
    const entry: DiagnosticActionLogEntry = {
      actionId: action.id,
      label: action.label,
      resultText: narrowedToOne
        ? `${action.resultText} Eliminated other suspects — confirmed: ${rc?.label ?? hiddenId}.`
        : `${action.resultText} Ruled out ${eliminated.length} suspect(s); ${session.candidateRootCauseIds.length} remain.`,
      status,
      severity,
    };
    session.actionsTaken.push(entry);
    return { ok: true, status, entry, session };
  }

  // Medium or High severity targeted action
  const targets = action.targetsRootCauses ?? [];
  if (targets.includes(hiddenId)) {
    session.candidateRootCauseIds = [hiddenId];
    session.rootCauseConfirmed = true;
    nextMachine.faultIdentified = true;
    state.machines[idx] = nextMachine;
    const rc = getRootCauseDef(symptomId, hiddenId);
    const entry: DiagnosticActionLogEntry = {
      actionId: action.id,
      label: action.label,
      resultText: `${action.resultText} Confirmed & isolated: ${rc?.label ?? hiddenId}.`,
      status: 'root_cause',
      severity,
    };
    session.actionsTaken.push(entry);
    return { ok: true, status: 'root_cause', entry, session };
  }

  // Wrong target on Medium / High severity -> check breakage risk
  const pairedMentor = tech ? getPairedMentor(state, tech) : null;
  const chance = computeActionBreakageChance(
    severity,
    tech,
    machine.activeFaultId,
    Boolean(pairedMentor),
    candidates.length,
  );
  const remaining = candidates.filter((id) => !targets.includes(id));
  session.candidateRootCauseIds = remaining.length > 0 ? remaining : candidates;

  if (rng() < chance) {
    const fault = FAULTS_BY_ID[machine.activeFaultId];
    const brokenPart = action.riskPart ?? action.requiresPart ?? fault.requiredPart;
    if (brokenPart && state.partsInventory[brokenPart].good > 0) {
      state.partsInventory[brokenPart].good -= 1;
      if (!isConsumablePart(brokenPart)) {
        state.partsInventory[brokenPart].broken += 1;
      }
    }
    recordOpsMetric(state, 'misdiagnosisBreakages', 1);
    session.breakagesTriggered = (session.breakagesTriggered ?? 0) + 1;
    if (tech) {
      appendStaffLog(state, {
        tech,
        kind: 'action',
        summary: `Blind-swap breakage on ${machine.id.toUpperCase()}`,
        detail: brokenPart ? `Fried ${brokenPart.replaceAll('_', ' ')}` : undefined,
        machineId: machine.id,
        tags: ['action', 'diagnostic', 'blind_swap', 'breakage', 'error'],
      });
    }
    state.elapsedSec += 6;
    nextMachine.metrics = {
      ...nextMachine.metrics,
      downtimeSec: nextMachine.metrics.downtimeSec + 12,
      rootCauseFlagged: true,
      flaggedFaultId: machine.activeFaultId,
    };
    appendMealEntry(nextMachine, {
      timestampSec: state.elapsedSec,
      initials: tech ? getMealInitialsForTech(state, tech) : 'OP',
      role: tech?.role ?? 'player',
      reason: 'PART_BREAK',
      faultId: machine.activeFaultId,
      missedSignOff: true,
      note: `Blind ${severity}-risk swap fried ${brokenPart ? brokenPart.replaceAll('_', ' ') : 'part'}`,
    });
    if (tech) {
      tech.partBreakCount = (tech.partBreakCount ?? 0) + 1;
      if (tech.role === 'green_tech' && getTechTier(tech) === '0') {
        grantFaultMastery(tech, machine.activeFaultId, PARTS_TUNING.tuitionXpBoost);
        recordRookieShadowNeed(tech);
      } else {
        issueDiscipline(
          state,
          tech.id,
          `Reckless blind-swap part breakage on ${machine.id.toUpperCase()}`,
          'policy',
        );
      }
    }
    state.machines[idx] = nextMachine;
    emitFloorEvent(state, nextMachine.pos.x, nextMachine.pos.y, 'PART FRIED!', 'error');
    emitPaLine(state, 'chaos', { priority: 'high' });
    const entry: DiagnosticActionLogEntry = {
      actionId: action.id,
      label: action.label,
      resultText: `Wrong target! ${brokenPart ? brokenPart.replaceAll('_', ' ') : 'Assembly'} damaged and routed to Core Bin. MEAL ! flagged.`,
      status: 'broken_part',
      severity,
    };
    session.actionsTaken.push(entry);
    return { ok: false, status: 'broken_part', entry, session };
  }

  state.machines[idx] = nextMachine;
  const entry: DiagnosticActionLogEntry = {
    actionId: action.id,
    label: action.label,
    resultText: `${action.resultText} Did not resolve symptom; eliminated ${targets.length} suspect(s).`,
    status: 'red_herring',
    severity,
  };
  session.actionsTaken.push(entry);
  return { ok: true, status: 'red_herring', entry, session };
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
  const rcDef =
    session.symptomId && session.hiddenRootCauseId
      ? getRootCauseDef(session.symptomId, session.hiddenRootCauseId)
      : undefined;
  const requiresSeal = Boolean(rcDef?.requiresGamingSeal ?? fault.requiresGamingBoard);
  const requiredPart = rcDef ? rcDef.requiredPart : fault.requiredPart;
  const tech = state.techs.find((t) => t.id === session.techId);

  if (requiresSeal && !hasGamingClearance(state, machine.inspectorCleared)) {
    session.blockedReason = 'BLOCKED_SEAL';
    return {
      ok: false,
      rootCauseConfirmed: session.rootCauseConfirmed,
      xpGranted: 0,
      blockedReason: 'BLOCKED_SEAL',
    };
  }

  if (requiredPart !== null && !hasGoodPart(state, requiredPart, tech)) {
    session.blockedReason = 'BLOCKED_NO_PART';
    return {
      ok: false,
      rootCauseConfirmed: session.rootCauseConfirmed,
      xpGranted: 0,
      blockedReason: 'BLOCKED_NO_PART',
      missingPart: requiredPart,
    };
  }

  let repairCostAdd = 0;
  if (requiredPart !== null) {
    const part = requiredPart;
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

  if (requiresSeal) {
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
      ? `Root cause confirmed: ${rcDef?.label ?? fault.id}`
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
    inspectorCleared: requiresSeal ? true : updatedMachine.inspectorCleared,
  });
  if (fault.id === 'RAM_CLEAR_TILT' || rcDef?.triggersCoinTest) {
    rebooting.needsCoinTest = true;
    rebooting.coinTestReason = 'RAM_CLEAR';
    rebooting.coinTestOrigin = 'repair';
  }
  rebooting.diagnosticSession = undefined;
  rebooting.symptomId = undefined;
  rebooting.hiddenRootCauseId = undefined;
  rebooting.lastAudited = undefined;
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
