import type {
  DeepFaultId,
  DiagnosticBlockedReason,
  DiagnosticCase,
  DiagnosticStage,
  PartType,
  SimState,
  SlotTech,
} from './types';
import { getEffectiveCabinetType } from './cabinetConfig';
import {
  DEEP_FAULT_CATALOG,
  getDeepFaultCluster,
  getDeepRootCause,
  pickDeepRootCause,
} from './faultCatalog';
import type { DeepDiagnosticActionDef } from './faultCatalog';
import { FAULTS_BY_ID } from './faults';
import { recordArcadeRepeatCall, shouldSuppressDeepDiagnostics } from './arcadeLoop';
import { appendFloorLog } from './activityLog';
import { emitPaLine } from './flavor';
import { emitFloorEvent } from './floorActions';
import { appendStaffLog } from './staffLog';
import { clampHappiness, getPatronHappiness } from './guests';
import {
  HR_COMPLIANCE_TUNING,
  getMealInitialsForTech,
  getPairedMentor,
  issueDiscipline,
  recordRookieShadowNeed,
} from './hrCompliance';
import { startReboot, triggerFault } from './machine';
import { appendMealEntry } from './meal';
import { recordOpsMetric } from './metrics';
import { releaseTechAssignments } from './overrides';
import { isConsumablePart } from './parts';
import { adjustGamingMood, applyGamingFine, recordGamingSealCleared } from './policies';
import { getTechTier } from './progression';
import { PART_COSTS, TECH_TUNING, grantFaultMastery } from './techHelpers';
import { WORLD_TUNING, clampReputation, getCounters } from './worldSetup';

export const DEEP_DIAG_TUNING = {
  repeatCallMinSec: 60,
  repeatCallMaxSec: 180,
  disputedHoldMoodBonus: 6,
  confirmedXp: 100,
  unconfirmedXp: 35,
  repeatHappinessDrop: 8,
} as const;

export type DeepActionStatus =
  | 'ok'
  | 'clue'
  | 'confirmed'
  | 'false_negative'
  | 'repaired'
  | 'soaked'
  | 'held_gaming'
  | 'blocked_part'
  | 'blocked_seal'
  | 'broken_part'
  | 'disputed_violation'
  | 'secondary_damage';

export interface DeepActionResult {
  readonly ok: boolean;
  readonly status: DeepActionStatus;
  readonly message: string;
  readonly diagnosticCase: DiagnosticCase | null;
  readonly blockedReason?: DiagnosticBlockedReason;
  readonly missingPart?: PartType;
}

export interface DeepCompleteResult {
  readonly ok: boolean;
  readonly confirmed: boolean;
  readonly scheduledRepeat: boolean;
  readonly xpGranted: number;
  readonly reason?: string;
  readonly blockedReason?: DiagnosticBlockedReason;
}

function hasGoodPart(state: SimState, part: PartType, tech?: SlotTech): boolean {
  return state.partsInventory[part].good > 0 || tech?.carriedPart === part;
}

function hasGamingClearance(state: SimState, machineCleared?: boolean): boolean {
  return Boolean(machineCleared) || state.inspector.status === 'ON_SITE';
}

export interface SpawnDeepCaseOptions {
  machineId?: string;
  rootCauseId?: string;
  forceIntermittent?: boolean;
  forceDisputedJackpot?: boolean;
  forceStumped?: boolean;
  isRepeatCall?: boolean;
  repeatCount?: number;
  techId?: string;
  rng?: () => number;
}

export function spawnDeepDiagnosticCase(
  state: SimState,
  symptomId: DeepFaultId,
  options: SpawnDeepCaseOptions = {},
): string | null {
  if (shouldSuppressDeepDiagnostics(state)) return null;
  const rng = options.rng ?? Math.random;
  const cluster = getDeepFaultCluster(symptomId);

  let idx = options.machineId
    ? state.machines.findIndex((m) => m.id === options.machineId)
    : state.machines.findIndex(
        (m) =>
          !m.pendingRemoval &&
          !m.pendingInstall &&
          cluster.cabinetTypes.includes(getEffectiveCabinetType(m)) &&
          (m.state === 'IN_USE' || m.state === 'IDLE'),
      );
  if (idx === -1 && !options.machineId) {
    idx = state.machines.findIndex(
      (m) =>
        !m.pendingRemoval &&
        !m.pendingInstall &&
        cluster.cabinetTypes.includes(getEffectiveCabinetType(m)),
    );
  }
  if (idx === -1 && !options.machineId) {
    idx = state.machines.findIndex((m) => !m.pendingRemoval && !m.pendingInstall);
  }
  if (idx === -1) return null;

  const target = state.machines[idx];
  const rootCause = pickDeepRootCause(symptomId, rng, options.rootCauseId);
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

  const base =
    target.state === 'IDLE' || target.state === 'IN_USE'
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

  const stumpedTech = options.forceStumped
    ? (state.techs.find((t) => t.role === 'green_tech') ?? state.techs[0])
    : undefined;
  const diagCase: DiagnosticCase = {
    symptomId,
    hiddenRootCauseId: rootCause.id,
    stage: 'triage',
    remainingSuspectIds: cluster.rootCauses.map((r) => r.id),
    clues: [],
    stepsTaken: [],
    intermittent: Boolean(options.forceIntermittent ?? rootCause.intermittent),
    disputedJackpot: Boolean(options.forceDisputedJackpot ?? rootCause.disputedJackpot),
    soaked: false,
    isRepeatCall: Boolean(options.isRepeatCall),
    repeatCount: options.repeatCount ?? 0,
    ...(stumpedTech ? { stumpedByTechId: stumpedTech.id } : {}),
    ...(options.techId ? { techId: options.techId } : stumpedTech ? { techId: stumpedTech.id } : {}),
    startedAtSec: state.elapsedSec,
  };

  const faulted = {
    ...triggerFault(base, rootCause.mappedFaultId),
    diagnosticCase: diagCase,
    pendingRepeatCall: undefined,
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
    ...(options.forceStumped
      ? { needsEscalation: true, escalatedByTechId: stumpedTech?.id }
      : {}),
  });

  emitFloorEvent(
    state,
    faulted.pos.x,
    faulted.pos.y,
    diagCase.isRepeatCall ? 'REPEAT CALL!' : cluster.displayTitle.toUpperCase(),
    'error',
  );
  return target.id;
}

export function ensureDeepDiagnosticCase(
  state: SimState,
  machineId: string,
  techId?: string,
): DiagnosticCase | null {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine?.diagnosticCase) return null;
  const dc = machine.diagnosticCase;
  if (techId && !dc.techId) dc.techId = techId;
  if (dc.blockedReason === 'BLOCKED_SEAL' && hasGamingClearance(state, machine.inspectorCleared)) {
    dc.blockedReason = undefined;
  }
  if (dc.blockedReason === 'BLOCKED_NO_PART' && (!dc.missingPart || hasGoodPart(state, dc.missingPart))) {
    dc.blockedReason = undefined;
    dc.missingPart = undefined;
  }
  return dc;
}

function advanceStageForCase(dc: DiagnosticCase, nextStage: DiagnosticStage): void {
  const order: readonly DiagnosticStage[] = ['triage', 'isolate', 'repair', 'verify'];
  if (order.indexOf(nextStage) > order.indexOf(dc.stage)) {
    dc.stage = nextStage;
  }
}

export function runDeepDiagnosticAction(
  state: SimState,
  machineId: string,
  actionId: string,
  rng: () => number = Math.random,
): DeepActionResult {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return { ok: false, status: 'ok', message: 'Cabinet not found', diagnosticCase: null };
  const machine = state.machines[idx];
  const dc = machine.diagnosticCase;
  if (!dc || machine.activeFaultId === null) {
    return { ok: false, status: 'ok', message: 'No active deep diagnostic case', diagnosticCase: null };
  }
  const cluster = getDeepFaultCluster(dc.symptomId);
  const action: DeepDiagnosticActionDef | undefined = cluster.actions.find((a) => a.id === actionId);
  if (!action) return { ok: false, status: 'ok', message: 'Action not found', diagnosticCase: dc };

  if (dc.stepsTaken.includes(actionId)) {
    return { ok: false, status: 'ok', message: 'Action already performed', diagnosticCase: dc };
  }

  const clueTags = dc.clues.map((c) => c.tag);
  if (action.requiresClues?.some((req) => !clueTags.includes(req))) {
    return { ok: false, status: 'ok', message: 'Complete prerequisite triage/isolate step first', diagnosticCase: dc };
  }

  const tech = dc.techId ? state.techs.find((t) => t.id === dc.techId) : state.techs.find((t) => t.role !== 'bench_tech');

  // Disputed jackpot reset trap
  if (action.isResetKey && dc.disputedJackpot && !dc.gamingClearedDispute) {
    dc.stepsTaken.push(action.id);
    dc.disputedJackpot = false;
    dc.clues.push({
      tag: 'disputed_evidence_spoiled',
      text: 'Turned reset key before Gaming arrival! Evidence spoiled — Major Gaming fine issued.',
      stage: action.stage,
      timestampSec: state.elapsedSec,
    });
    applyGamingFine(state, 'major', `Reset disputed jackpot tilt on ${machine.id.toUpperCase()} before Gaming arrival`);
    state.reputation = clampReputation(state.reputation - 5);
    if (tech) {
      appendStaffLog(state, {
        tech,
        kind: 'action',
        summary: `Spoiled disputed jackpot evidence on ${machine.id.toUpperCase()}`,
        machineId: machine.id,
        tags: ['action', 'gaming', 'evidence_spoilage', 'error'],
      });
    }
    appendMealEntry(machine, {
      timestampSec: state.elapsedSec,
      initials: tech ? getMealInitialsForTech(state, tech) : 'OP',
      role: tech?.role ?? 'player',
      reason: 'GAMING_FINE',
      faultId: machine.activeFaultId,
      missedSignOff: true,
      note: 'Spoiled disputed jackpot evidence',
    });
    return {
      ok: false,
      status: 'disputed_violation',
      message: 'Major Gaming fine! Spoiled disputed jackpot evidence.',
      diagnosticCase: dc,
    };
  }

  if (action.requiresGamingSeal && !hasGamingClearance(state, machine.inspectorCleared)) {
    dc.blockedReason = 'BLOCKED_SEAL';
    dc.clues.push({
      tag: `${action.id}_blocked_seal`,
      text: 'Blocked — Gaming inspector must be on-site to break the seal.',
      stage: action.stage,
      timestampSec: state.elapsedSec,
    });
    return {
      ok: false,
      status: 'blocked_seal',
      message: 'Blocked: Gaming inspector required on-site.',
      diagnosticCase: dc,
      blockedReason: 'BLOCKED_SEAL',
    };
  }

  if (action.requiredPart && !hasGoodPart(state, action.requiredPart, tech)) {
    dc.blockedReason = 'BLOCKED_NO_PART';
    dc.missingPart = action.requiredPart;
    dc.clues.push({
      tag: `${action.id}_blocked_part`,
      text: `Blocked — missing good ${action.requiredPart.replaceAll('_', ' ')} in Parts Cage.`,
      stage: action.stage,
      timestampSec: state.elapsedSec,
    });
    return {
      ok: false,
      status: 'blocked_part',
      message: `Blocked: Out of ${action.requiredPart.replaceAll('_', ' ')} stock.`,
      diagnosticCase: dc,
      blockedReason: 'BLOCKED_NO_PART',
      missingPart: action.requiredPart,
    };
  }

  dc.blockedReason = undefined;
  dc.missingPart = undefined;
  dc.stepsTaken.push(action.id);
  state.elapsedSec += action.durationSec;
  if (tech) {
    tech.stamina = Math.max(TECH_TUNING.minStat, tech.stamina - Math.ceil(action.durationSec * 0.8));
  }

  const res = action.resolve({
    hiddenRootCauseId: dc.hiddenRootCauseId,
    intermittent: dc.intermittent,
    disputedJackpot: dc.disputedJackpot,
    gamingClearedDispute: Boolean(dc.gamingClearedDispute),
    remainingSuspectIds: dc.remainingSuspectIds,
    clues: clueTags,
  });

  if (res.holdsForGaming) {
    if (dc.disputedJackpot && !dc.gamingClearedDispute) {
      if (state.inspector.status === 'ON_SITE') {
        dc.gamingClearedDispute = true;
        adjustGamingMood(state, DEEP_DIAG_TUNING.disputedHoldMoodBonus, 'Held disputed jackpot for Gaming');
        appendMealEntry(machine, {
          timestampSec: state.elapsedSec,
          initials: 'GB',
          role: 'inspector',
          authorRole: 'inspector',
          reason: 'DISPUTED_CLEARED',
          note: 'Verified disputed jackpot stop — cleared safely',
        });
      } else {
        dc.blockedReason = 'BLOCKED_SEAL';
      }
    }
    dc.clues.push({
      tag: res.clueTag,
      text: res.clueText,
      stage: action.stage,
      timestampSec: state.elapsedSec,
    });
    return {
      ok: true,
      status: 'held_gaming',
      message: res.clueText,
      diagnosticCase: dc,
      ...(dc.blockedReason ? { blockedReason: dc.blockedReason } : {}),
    };
  }

  // Update suspect elimination (never falsely drop hidden cause on non-repair checks)
  if (res.confirmsCause) {
    dc.remainingSuspectIds = [res.confirmsCause];
    machine.faultIdentified = true;
  } else if (res.eliminatesCauses.length > 0 && action.stage !== 'repair') {
    const nextRem = dc.remainingSuspectIds.filter((id) => !res.eliminatesCauses.includes(id));
    dc.remainingSuspectIds = nextRem.length > 0 ? nextRem : [dc.hiddenRootCauseId];
    if (dc.remainingSuspectIds.length === 1) {
      machine.faultIdentified = true;
    }
  }

  dc.clues.push({
    tag: res.clueTag,
    text: res.clueText,
    stage: action.stage,
    timestampSec: state.elapsedSec,
    ...(res.falseNegativeOnIntermittent ? { isFalseNegative: true } : {}),
  });

  if (action.stage === 'triage') advanceStageForCase(dc, 'isolate');
  if (action.stage === 'isolate') advanceStageForCase(dc, 'repair');

  // Check secondary damage risk on delicate un-inspected repairs (e.g. Epic 950 flex cable)
  if (action.secondaryDamageRisk && !clueTags.includes('prt_interconnect_bad') && rng() < action.secondaryDamageRisk.chance) {
    state.cash = Math.max(0, state.cash - action.secondaryDamageRisk.cost);
    machine.metrics.totalRepairCost += action.secondaryDamageRisk.cost;
    machine.metrics.downtimeSec += action.secondaryDamageRisk.downtimeSec;
    dc.clues.push({
      tag: 'secondary_damage',
      text: `${action.secondaryDamageRisk.note} (-$${action.secondaryDamageRisk.cost})`,
      stage: action.stage,
      timestampSec: state.elapsedSec,
    });
    emitFloorEvent(state, machine.pos.x, machine.pos.y, 'FLEX DAMAGED!', 'error');
  }

  if (action.stage === 'repair') {
    const rc = getDeepRootCause(dc.symptomId, dc.hiddenRootCauseId);
    const fixedIt = Boolean(res.repairsCauseIds?.includes(dc.hiddenRootCauseId));
    if (fixedIt) {
      if (action.requiredPart && hasGoodPart(state, action.requiredPart, tech)) {
        if (tech?.carriedPart === action.requiredPart) tech.carriedPart = null;
        else state.partsInventory[action.requiredPart].good -= 1;
        if (!isConsumablePart(action.requiredPart)) {
          state.partsInventory[action.requiredPart].broken += 1;
        }
        machine.metrics.totalRepairCost += PART_COSTS[action.requiredPart];
      }
      dc.repairedCorrectly = true;
      dc.remainingSuspectIds = [dc.hiddenRootCauseId];
      machine.faultIdentified = true;
      if (rc?.triggersCoinTest) {
        machine.needsCoinTest = true;
        machine.coinTestReason = 'RAM_CLEAR';
        machine.coinTestOrigin = 'repair';
      }
      advanceStageForCase(dc, 'verify');
      return { ok: true, status: 'repaired', message: res.clueText, diagnosticCase: dc };
    }

    // Wrong repair ("parts cannon") — breakage check!
    const nextRem = dc.remainingSuspectIds.filter((id) => !res.eliminatesCauses.includes(id));
    dc.remainingSuspectIds = nextRem.length > 0 ? nextRem : dc.remainingSuspectIds;
    const uncertaintyMult = dc.remainingSuspectIds.length > 1 ? 1.25 : 0.65;
    const tierMult = tech && getTechTier(tech) === 'II' ? 0.55 : tech?.role === 'lead_tech' ? 0.45 : 1.0;
    const pairedMult = tech && getPairedMentor(state, tech) ? 0.5 : 1.0;
    const risk = Math.min(0.85, action.breakageBaseChance * uncertaintyMult * tierMult * pairedMult);

    if (action.requiredPart && rng() < risk) {
      if (state.partsInventory[action.requiredPart].good > 0) {
        state.partsInventory[action.requiredPart].good -= 1;
        if (!isConsumablePart(action.requiredPart)) {
          state.partsInventory[action.requiredPart].broken += 1;
        }
      }
      recordOpsMetric(state, 'misdiagnosisBreakages', 1);
      if (tech) {
        appendStaffLog(state, {
          tech,
          kind: 'action',
          summary: `Blind parts-cannon breakage on ${machine.id.toUpperCase()}`,
          detail: `Fried ${action.requiredPart.replaceAll('_', ' ')}`,
          machineId: machine.id,
          tags: ['action', 'diagnostic', 'blind_swap', 'breakage', 'error'],
        });
      }
      appendMealEntry(machine, {
        timestampSec: state.elapsedSec,
        initials: tech ? getMealInitialsForTech(state, tech) : 'OP',
        role: tech?.role ?? 'player',
        reason: 'PART_BREAK',
        faultId: machine.activeFaultId,
        missedSignOff: true,
        note: `Early parts-cannon swap fried ${action.requiredPart.replaceAll('_', ' ')}`,
      });
      if (tech) {
        tech.partBreakCount = (tech.partBreakCount ?? 0) + 1;
        if (tech.role === 'green_tech' && getTechTier(tech) === '0') {
          grantFaultMastery(tech, machine.activeFaultId, 15);
          recordRookieShadowNeed(tech);
        } else {
          issueDiscipline(state, tech.id, `Blind parts-cannon breakage on ${machine.id.toUpperCase()}`, 'policy');
        }
      }
      emitFloorEvent(state, machine.pos.x, machine.pos.y, 'PART FRIED!', 'error');
      emitPaLine(state, 'chaos', { priority: 'high' });
      return { ok: false, status: 'broken_part', message: 'Wrong part fried and routed to Core Bin!', diagnosticCase: dc };
    }
    return { ok: true, status: 'clue', message: res.clueText, diagnosticCase: dc };
  }

  if (action.isSoak || res.marksSoaked) {
    dc.soaked = true;
    if (dc.intermittent && !dc.repairedCorrectly) {
      dc.clues.push({
        tag: 'soak_caught_intermittent',
        text: 'Burn-in soak caught the intermittent failure before reopening!',
        stage: 'verify',
        timestampSec: state.elapsedSec,
      });
    }
    return { ok: true, status: 'soaked', message: res.clueText, diagnosticCase: dc };
  }

  if (res.falseNegativeOnIntermittent) {
    return { ok: true, status: 'false_negative', message: res.clueText, diagnosticCase: dc };
  }
  return {
    ok: true,
    status: res.confirmsCause ? 'confirmed' : 'clue',
    message: res.clueText,
    diagnosticCase: dc,
  };
}

export function completeDeepDiagnosticCase(
  state: SimState,
  machineId: string,
  rng: () => number = Math.random,
): DeepCompleteResult {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return { ok: false, confirmed: false, scheduledRepeat: false, xpGranted: 0, reason: 'Cabinet not found' };
  const machine = state.machines[idx];
  const dc = machine.diagnosticCase;
  if (!dc || machine.activeFaultId === null) {
    return { ok: false, confirmed: false, scheduledRepeat: false, xpGranted: 0, reason: 'No deep case active' };
  }

  if (dc.disputedJackpot && !dc.gamingClearedDispute) {
    return {
      ok: false,
      confirmed: false,
      scheduledRepeat: false,
      xpGranted: 0,
      reason: 'Hold disputed jackpot for Gaming before reopening',
      blockedReason: 'BLOCKED_SEAL',
    };
  }

  const rc = getDeepRootCause(dc.symptomId, dc.hiddenRootCauseId);
  const tech = dc.techId ? state.techs.find((t) => t.id === dc.techId) : state.techs.find((t) => t.role !== 'bench_tech');
  const needsRepeat = !dc.repairedCorrectly || (dc.intermittent && !dc.soaked);
  const xpGranted = !needsRepeat ? DEEP_DIAG_TUNING.confirmedXp : DEEP_DIAG_TUNING.unconfirmedXp;
  const pairedMentor = tech ? getPairedMentor(state, tech) : null;
  const finalXp = pairedMentor ? Math.round(xpGranted * HR_COMPLIANCE_TUNING.pairXpBonusMultiplier) : xpGranted;

  if (tech) {
    grantFaultMastery(tech, machine.activeFaultId, finalXp);
    tech.serviceCallsCompleted = (tech.serviceCallsCompleted ?? 0) + 1;
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: !needsRepeat
        ? `Confirmed deep repair on ${machine.id.toUpperCase()}`
        : `Reopened ${machine.id.toUpperCase()} without full fix/soak`,
      detail: rc?.label ?? dc.hiddenRootCauseId,
      machineId: machine.id,
      tags: !needsRepeat
        ? ['action', 'diagnostic', 'clean']
        : ['action', 'diagnostic', ...(dc.intermittent && !dc.soaked ? ['soak_skipped' as const] : []), 'repeat_call'],
    });
  }

  appendMealEntry(machine, {
    timestampSec: state.elapsedSec,
    initials: tech ? getMealInitialsForTech(state, tech) : 'OP',
    role: tech?.role ?? 'player',
    reason: needsRepeat ? 'REOPEN_UNVERIFIED' : 'DEEP_REPAIR',
    faultId: machine.activeFaultId,
    note: !needsRepeat
      ? `Deep case solved: ${rc?.label ?? dc.hiddenRootCauseId}`
      : 'Reopened without full fix/soak — repeat risk',
  });

  if (rc?.requiresGamingSeal && hasGamingClearance(state, machine.inspectorCleared)) {
    recordGamingSealCleared(state);
  }

  const rebooting = startReboot({
    ...machine,
    state: 'REPAIRING',
    oosReason: undefined,
    oosDetail: undefined,
    inspectorCleared: rc?.requiresGamingSeal ? true : machine.inspectorCleared,
  });
  if (rc?.triggersCoinTest) {
    rebooting.needsCoinTest = true;
    rebooting.coinTestReason = 'RAM_CLEAR';
    rebooting.coinTestOrigin = 'repair';
  }
  rebooting.diagnosticCase = undefined;
  rebooting.lastAudited = undefined;
  rebooting.pendingRepeatCall = needsRepeat
    ? {
        dueAtSec:
          state.elapsedSec +
          DEEP_DIAG_TUNING.repeatCallMinSec +
          Math.max(0, Math.min(1, rng())) * (DEEP_DIAG_TUNING.repeatCallMaxSec - DEEP_DIAG_TUNING.repeatCallMinSec),
        symptomId: dc.symptomId,
        hiddenRootCauseId: dc.hiddenRootCauseId,
        intermittent: dc.intermittent,
        repeatCount: dc.repeatCount + 1,
        lastTechId: tech?.id,
      }
    : undefined;
  state.machines[idx] = rebooting;

  for (const ticket of state.tickets) {
    if (ticket.machineId === machineId && ticket.status !== 'RESOLVED') {
      ticket.status = 'RESOLVED';
      ticket.needsEscalation = false;
      ticket.assignedTechId = null;
    }
  }
  for (const t of state.techs) {
    if (t.assignedTicketId && state.tickets.some((tk) => tk.id === t.assignedTicketId && tk.status === 'RESOLVED')) {
      t.state = 'IDLE';
      t.assignedTicketId = null;
      t.floorJob = null;
      t.path = [];
      t.actionRemainingSec = 0;
    }
  }

  if (!needsRepeat) {
    state.cash += WORLD_TUNING.repairBonusCash;
    state.reputation = clampReputation(state.reputation + WORLD_TUNING.repairReputationBonus);
  }
  emitFloorEvent(state, rebooting.pos.x, rebooting.pos.y, needsRepeat ? 'UNVERIFIED' : 'SOLVED!', needsRepeat ? 'warn' : 'repair');
  return { ok: true, confirmed: !needsRepeat, scheduledRepeat: needsRepeat, xpGranted: finalXp };
}

export function tickRepeatCalls(state: SimState, rng: () => number = Math.random): number {
  let triggered = 0;
  for (const machine of state.machines) {
    const pending = machine.pendingRepeatCall;
    if (!pending || state.elapsedSec < pending.dueAtSec) continue;
    if (machine.state !== 'IDLE' && machine.state !== 'IN_USE') continue;

    if (machine.patronId) {
      const patron = state.patrons.find((p) => p.id === machine.patronId);
      if (patron) {
        patron.happiness = clampHappiness(getPatronHappiness(patron) - DEEP_DIAG_TUNING.repeatHappinessDrop);
      }
    }

    const lastTech = pending.lastTechId ? state.techs.find((t) => t.id === pending.lastTechId) : undefined;
    if (
      lastTech &&
      !(lastTech.role === 'green_tech' && getTechTier(lastTech) === '0') &&
      machine.activeFaultId === null
    ) {
      const rc = getDeepRootCause(pending.symptomId, pending.hiddenRootCauseId);
      if (rc && (lastTech.knownFaults[rc.mappedFaultId] ?? 0) >= 100) {
        issueDiscipline(state, lastTech.id, `Repeat call on ${machine.id.toUpperCase()} (${rc.label})`, 'policy');
      }
    }

    appendFloorLog(state, {
      category: 'cabinet',
      tone: 'error',
      action: 'REPEAT CALL',
      detail: `${machine.id.toUpperCase()} re-tilted (${DEEP_FAULT_CATALOG[pending.symptomId].displayTitle} ×${pending.repeatCount})`,
      machineId: machine.id,
    });
    emitPaLine(state, 'chaos', { priority: 'high', rng });
    recordArcadeRepeatCall(state);

    spawnDeepDiagnosticCase(state, pending.symptomId, {
      machineId: machine.id,
      rootCauseId: pending.hiddenRootCauseId,
      forceIntermittent: pending.intermittent,
      isRepeatCall: true,
      repeatCount: pending.repeatCount,
      rng,
    });
    triggered += 1;
  }
  return triggered;
}

export function triggerPendingRepeatCallNow(
  state: SimState,
  machineId?: string,
  rng: () => number = Math.random,
): number {
  const target =
    (machineId ? state.machines.find((m) => m.id === machineId && m.pendingRepeatCall) : undefined) ??
    state.machines.find((m) => m.pendingRepeatCall);
  if (!target?.pendingRepeatCall) return 0;
  target.pendingRepeatCall.dueAtSec = state.elapsedSec;
  if (target.state === 'REBOOTING') {
    target.state = 'IDLE';
    target.rebootRemainingSec = 0;
    target.activeFaultId = null;
  }
  return tickRepeatCalls(state, rng);
}

export function advanceTechDeepCaseStep(
  state: SimState,
  tech: SlotTech,
  machineId: string,
  rng: () => number = Math.random,
): boolean {
  const machine = state.machines.find((m) => m.id === machineId);
  const dc = machine?.diagnosticCase;
  if (!dc || !machine) return false;
  dc.techId = tech.id;
  if (dc.disputedJackpot && !dc.gamingClearedDispute) {
    dc.stumpedByTechId = tech.id;
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: `Stumped on ${dc.symptomId} (${machine.id.toUpperCase()})`,
      machineId: machine.id,
      tags: ['action', 'diagnostic', 'stumped'],
    });
    return false;
  }
  const cluster = getDeepFaultCluster(dc.symptomId);
  const tier = getTechTier(tech);
  const paired = Boolean(getPairedMentor(state, tech));
  if (tech.role === 'green_tech' && tier === '0' && !paired && dc.stepsTaken.length >= 1) {
    dc.stumpedByTechId = tech.id;
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: `Stumped on ${dc.symptomId} (${machine.id.toUpperCase()})`,
      machineId: machine.id,
      tags: ['action', 'diagnostic', 'stumped'],
    });
    return false;
  }
  const clueTags = dc.clues.map((c) => c.tag);
  const nextAction = cluster.actions.find(
    (a) =>
      !dc.stepsTaken.includes(a.id) &&
      !a.isResetKey &&
      (!a.requiresClues || a.requiresClues.every((r) => clueTags.includes(r))) &&
      a.stage === dc.stage &&
      (!a.isSoak || tech.role === 'lead_tech' || tier === 'II' || paired),
  );
  if (!nextAction) return false;
  runDeepDiagnosticAction(state, machineId, nextAction.id, rng);
  return true;
}
