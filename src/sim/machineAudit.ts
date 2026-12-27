import type {
  Machine,
  MachineAuditMode,
  MachineAuditStatus,
  SimState,
  SlotTech,
} from './types';
import { appendFloorLog, appendTechLog } from './activityLog';
import { findCabinetInteractionTile } from './cabinets';
import { hasRemainingServiceBlocker, isFineOosReason } from './coinTest';
import { appendDisciplineEntry, formatDottedInitials } from './disciplineLog';
import { FAULTS_BY_ID } from './faults';
import { emitFloorEvent } from './floorActions';
import { kickGuestFromMachine } from './guests';
import { isHardOosBlocker, requestMachineOos } from './machineOos';
import { appendMealEntry, getStaffInitials } from './meal';
import { releaseTechAssignments } from './overrides';
import { findPath, manhattanDistance } from './pathfinding';
import { clampGamingMood, getGamingMood } from './policyConfig';
import { getTechTier } from './progression';
import { getEffectiveShiftState, isTechOnDuty } from './shiftConfig';
import { appendStaffLog } from './staffLog';
import { roundPos } from './techHelpers';

export const MACHINE_AUDIT_TUNING = {
  auditOnlyDurationSec: 5,
  remediateBaseDurationSec: 7,
  remediatePerIssueSec: 1.5,
  staminaCostAuditOnly: 4,
  staminaCostRemediate: 7,
  selfReportSealMoodBonus: 2,
} as const;

export interface MachineAuditRequestResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly queued?: boolean;
  readonly assignedTechId?: string;
  readonly requiresSeatConfirm?: boolean;
  readonly pendingOos?: boolean;
}

export interface MachineAuditCompletionResult {
  readonly ok: boolean;
  readonly mode: MachineAuditMode;
  readonly status: MachineAuditStatus;
  readonly mealReconciled: number;
  readonly escalatedToCoinTest: boolean;
  readonly heldForGaming: boolean;
  readonly selfReportBonus: number;
  readonly findings: readonly string[];
  readonly reason?: string;
}

export function invalidateMachineAudit(machine: Machine): void {
  machine.lastAudited = undefined;
}

export function isEligibleMachineAuditor(state: SimState, tech: SlotTech): boolean {
  return (
    !tech.suspended &&
    isTechOnDuty(state, tech) &&
    (tech.role === 'lead_tech' || (tech.role === 'green_tech' && getTechTier(tech) === 'II'))
  );
}

export function hasEligibleAuditorOnShift(state: SimState): boolean {
  return state.techs.some((t) => isEligibleMachineAuditor(state, t));
}

export function hasGamingSealDiscrepancy(machine: Machine): boolean {
  return (
    Boolean(machine.unflaggedSealIssue) ||
    machine.state === 'AWAITING_INSPECTOR' ||
    machine.oosReason === 'AWAITING_BOARD' ||
    machine.oosReason === 'gaming' ||
    Boolean(machine.denomGamingSealRequired) ||
    (machine.activeFaultId !== null && Boolean(FAULTS_BY_ID[machine.activeFaultId].requiresGamingBoard))
  );
}

export function getMachineAuditBlockReason(
  machine: Machine,
  mode: MachineAuditMode,
): string | null {
  if (machine.pendingInstall || machine.pendingRemoval) {
    return 'Cabinet is being installed or removed';
  }
  if (mode === 'remediate' && machine.diagnosticCase?.disputedJackpot) {
    return 'Disputed jackpot active — preserve evidence for Gaming';
  }
  if (
    machine.state === 'DIAGNOSING' ||
    machine.state === 'REPAIRING' ||
    machine.state === 'REBOOTING'
  ) {
    return 'Cabinet is currently being serviced by another tech';
  }
  return null;
}

function countOpenMealFlags(machine: Machine): number {
  return (machine.mealLog ?? []).filter((e) => e.missedSignOff === true).length;
}

function findNearestIdleAuditor(
  state: SimState,
  machine: Machine,
): { tech: SlotTech; path: { x: number; y: number }[] } | null {
  let best: { tech: SlotTech; path: { x: number; y: number }[]; dist: number } | null = null;
  for (const tech of state.techs) {
    if (!isEligibleMachineAuditor(state, tech)) continue;
    if (tech.state !== 'IDLE' || tech.floorJob || tech.assignedTicketId) continue;
    const tile = roundPos(tech.pos);
    const adj = findCabinetInteractionTile(state.grid, tile, machine);
    if (!adj) continue;
    const path = findPath(state.grid, tile, adj);
    if (path.length === 0 && (tile.x !== adj.x || tile.y !== adj.y)) continue;
    const dist = path.length;
    if (!best || dist < best.dist) {
      best = { tech, path, dist };
    }
  }
  return best ? { tech: best.tech, path: best.path } : null;
}

export function requestMachineAudit(
  state: SimState,
  machineId: string,
  mode: MachineAuditMode,
  opts?: { forceClearSeat?: boolean; deferUntilGuestLeaves?: boolean },
): MachineAuditRequestResult {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return { ok: false, reason: 'Cabinet not found' };

  const machine = state.machines[idx];
  const blockReason = getMachineAuditBlockReason(machine, mode);
  if (blockReason) return { ok: false, reason: blockReason };

  if (!hasEligibleAuditorOnShift(state)) {
    return { ok: false, reason: 'No active Lead Tech or Tech II on the current shift' };
  }

  if (machine.patronId !== null || machine.state === 'IN_USE') {
    if (!opts?.forceClearSeat) {
      if (opts?.deferUntilGuestLeaves && !isHardOosBlocker(machine)) {
        const res = requestMachineOos(state, machineId, {
          mode: 'graceful',
          reason: 'audit',
          requestedBy: 'player',
          followUp: mode,
        });
        if (res.outcome === 'queued') {
          return { ok: true, queued: true, pendingOos: true };
        }
      } else {
        return {
          ok: false,
          requiresSeatConfirm: true,
          reason: 'Guest is seated — confirm Clear Seat to audit',
        };
      }
    } else {
      kickGuestFromMachine(state, machineId, 'manual');
    }
  }

  const m = state.machines[idx];
  if (m.pendingAudit?.assignedTechId) {
    const prev = state.techs.find((t) => t.id === m.pendingAudit?.assignedTechId);
    if (prev && prev.floorJob?.kind === 'machine_audit' && prev.floorJob.machineId === machineId) {
      releaseTechAssignments(state, prev);
      prev.state = 'IDLE';
    }
  }

  const issueCount =
    countOpenMealFlags(m) +
    (m.state === 'OUT_OF_SERVICE' && isFineOosReason(m.oosReason) ? 1 : 0) +
    (m.unflaggedSealIssue ? 1 : 0);
  const durationSec =
    mode === 'audit_only'
      ? MACHINE_AUDIT_TUNING.auditOnlyDurationSec
      : MACHINE_AUDIT_TUNING.remediateBaseDurationSec +
        issueCount * MACHINE_AUDIT_TUNING.remediatePerIssueSec;

  const best = findNearestIdleAuditor(state, m);
  m.pendingAudit = {
    mode,
    ...(best ? { assignedTechId: best.tech.id } : {}),
    requestedAt: state.elapsedSec,
    progressSec: 0,
    durationSec,
  };

  if (best) {
    best.tech.floorJob = { machineId, kind: 'machine_audit' };
    best.tech.path = best.path;
    best.tech.actionRemainingSec = 0;
    best.tech.state = 'WALKING_TO_CABINET';
    best.tech.override = { kind: 'ASSIGN_MACHINE', targetMachineId: machineId };
  }

  const cabLabel = m.id.toUpperCase();
  const modeLabel = mode === 'audit_only' ? 'Spot audit' : 'Audit & remediate';
  appendFloorLog(state, {
    category: 'gaming',
    tone: 'info',
    action: 'AUDIT REQ',
    detail: `${modeLabel} requested on ${cabLabel}${best ? ` (${best.tech.name})` : ' (queued)'}`,
    machineId,
  });
  emitFloorEvent(
    state,
    m.pos.x,
    m.pos.y,
    mode === 'audit_only' ? 'SPOT AUDIT' : 'AUDIT QUEUED',
    'warn',
  );
  return {
    ok: true,
    queued: !best,
    ...(best ? { assignedTechId: best.tech.id } : {}),
  };
}

export function cancelMachineAudit(state: SimState, machineId: string): boolean {
  const m = state.machines.find((x) => x.id === machineId);
  if (!m || !m.pendingAudit) return false;

  for (const tech of state.techs) {
    if (tech.floorJob?.kind === 'machine_audit' && tech.floorJob.machineId === machineId) {
      releaseTechAssignments(state, tech);
      tech.state = 'IDLE';
    }
  }
  m.pendingAudit = undefined;
  emitFloorEvent(state, m.pos.x, m.pos.y, 'AUDIT CANCELLED', 'warn');
  return true;
}

export function claimNextMachineAuditJob(tech: SlotTech, state: SimState): boolean {
  if (!isEligibleMachineAuditor(state, tech)) return false;
  const tile = roundPos(tech.pos);
  const candidates = state.machines
    .filter((m) => Boolean(m.pendingAudit && !m.pendingAudit.assignedTechId))
    .sort((a, b) => {
      const reqDiff = (a.pendingAudit?.requestedAt ?? 0) - (b.pendingAudit?.requestedAt ?? 0);
      if (reqDiff !== 0) return reqDiff;
      return manhattanDistance(tile, a.pos) - manhattanDistance(tile, b.pos);
    });

  for (const m of candidates) {
    const adj = findCabinetInteractionTile(state.grid, tile, m);
    if (!adj) continue;
    const path = findPath(state.grid, tile, adj);
    if (path.length === 0 && (tile.x !== adj.x || tile.y !== adj.y)) continue;

    m.pendingAudit!.assignedTechId = tech.id;
    tech.floorJob = { machineId: m.id, kind: 'machine_audit' };
    tech.path = path;
    tech.actionRemainingSec = 0;
    tech.state = 'WALKING_TO_CABINET';
    return true;
  }
  return false;
}

export function completeMachineAudit(
  state: SimState,
  machineId: string,
  tech: SlotTech,
): MachineAuditCompletionResult {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) {
    return {
      ok: false,
      mode: 'remediate',
      status: 'flagged',
      mealReconciled: 0,
      escalatedToCoinTest: false,
      heldForGaming: false,
      selfReportBonus: 0,
      findings: [],
      reason: 'Cabinet not found',
    };
  }

  let machine = state.machines[idx];
  const mode: MachineAuditMode = machine.pendingAudit?.mode ?? 'remediate';

  if (mode === 'remediate' && machine.diagnosticCase?.disputedJackpot) {
    machine.pendingAudit = undefined;
    return {
      ok: false,
      mode,
      status: 'flagged',
      mealReconciled: 0,
      escalatedToCoinTest: false,
      heldForGaming: true,
      selfReportBonus: 0,
      findings: ['Disputed jackpot active'],
      reason: 'Disputed jackpot active — preserve evidence for Gaming',
    };
  }

  const staminaCost =
    mode === 'audit_only'
      ? MACHINE_AUDIT_TUNING.staminaCostAuditOnly
      : MACHINE_AUDIT_TUNING.staminaCostRemediate;
  tech.stamina = Math.max(0, tech.stamina - staminaCost);
  machine.pendingAudit = undefined;

  const openMealEntries = (machine.mealLog ?? []).filter((e) => e.missedSignOff === true);
  const wasFineOos = machine.state === 'OUT_OF_SERVICE' && isFineOosReason(machine.oosReason);
  const hasUnflaggedSeal = Boolean(machine.unflaggedSealIssue);
  const hasExistingGamingSeal =
    machine.state === 'AWAITING_INSPECTOR' ||
    machine.oosReason === 'AWAITING_BOARD' ||
    machine.oosReason === 'gaming' ||
    Boolean(machine.denomGamingSealRequired) ||
    (machine.activeFaultId !== null && Boolean(FAULTS_BY_ID[machine.activeFaultId].requiresGamingBoard));
  const hadCoinTest = Boolean(machine.needsCoinTest);
  const hasHardwareFault = machine.activeFaultId !== null || machine.missingPart !== undefined;
  const hasAnyIssue =
    openMealEntries.length > 0 ||
    wasFineOos ||
    hasUnflaggedSeal ||
    hasExistingGamingSeal ||
    hadCoinTest ||
    hasHardwareFault;

  const shift = getEffectiveShiftState(state);
  const initials = getStaffInitials(tech);
  const dotted = formatDottedInitials(tech);
  const cabLabel = machine.id.toUpperCase();

  if (mode === 'audit_only') {
    const findings: string[] = [];
    if (openMealEntries.length > 0) findings.push(`${openMealEntries.length} open MEAL !`);
    if (wasFineOos) findings.push('fine-OOS hold');
    if (hadCoinTest) findings.push('pending Coin Test');
    if (hasUnflaggedSeal) findings.push('unflagged seal discrepancy');
    else if (hasExistingGamingSeal) findings.push('Gaming seal required');
    if (hasHardwareFault) findings.push('unresolved fault');

    const status: MachineAuditStatus = hasAnyIssue ? 'flagged' : 'verified';
    machine.lastAudited = {
      t: Math.round(state.elapsedSec),
      day: shift.day,
      shift: shift.current,
      byTechId: tech.id,
      status,
    };
    const msg = `${cabLabel} spot-audited by ${dotted} — ${hasAnyIssue ? findings.join(', ') : 'clean'}`;
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: msg,
      machineId,
      tags: ['action', 'audit', 'internal_audit', ...(status === 'verified' ? ['clean' as const] : [])],
    });
    appendTechLog(state, tech, 'SPOT AUDIT', msg, hasAnyIssue ? 'warn' : 'ok', machineId);
    appendFloorLog(state, {
      category: 'gaming',
      tone: hasAnyIssue ? 'warn' : 'ok',
      action: 'SPOT AUDIT',
      detail: msg,
      machineId,
    });
    emitFloorEvent(
      state,
      machine.pos.x,
      machine.pos.y,
      hasAnyIssue ? 'AUDIT FLAGGED!' : 'VERIFIED',
      hasAnyIssue ? 'warn' : 'repair',
    );
    return {
      ok: true,
      mode,
      status,
      mealReconciled: 0,
      escalatedToCoinTest: false,
      heldForGaming: false,
      selfReportBonus: 0,
      findings: hasAnyIssue ? findings : ['Clean'],
    };
  }

  // Remediate mode
  if (!hasAnyIssue) {
    machine.lastAudited = {
      t: Math.round(state.elapsedSec),
      day: shift.day,
      shift: shift.current,
      byTechId: tech.id,
      status: 'verified',
    };
    const msg = `${cabLabel} audited by ${dotted} — clean`;
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: msg,
      machineId,
      tags: ['action', 'audit', 'remediate', 'internal_audit', 'clean'],
    });
    appendTechLog(state, tech, 'AUDIT CLEAN', msg, 'ok', machineId);
    appendFloorLog(state, {
      category: 'gaming',
      tone: 'ok',
      action: 'AUDIT',
      detail: msg,
      machineId,
    });
    emitFloorEvent(state, machine.pos.x, machine.pos.y, 'VERIFIED', 'repair');
    return {
      ok: true,
      mode,
      status: 'verified',
      mealReconciled: 0,
      escalatedToCoinTest: false,
      heldForGaming: false,
      selfReportBonus: 0,
      findings: ['Clean'],
    };
  }

  const findings: string[] = [];
  let mealReconciled = 0;
  for (const entry of openMealEntries) {
    entry.missedSignOff = false;
    entry.auditResolved = true;
    mealReconciled += 1;
    const primaryInitials = entry.initials.split('+')[0];
    const signer = state.techs.find((t) => getStaffInitials(t) === primaryInitials);
    if (signer) {
      appendDisciplineEntry(state, {
        tech: signer,
        action: 'coaching',
        reason: `Spot remediation reconciled MEAL ! on ${cabLabel}`,
        issuedBy: 'internal_audit',
        levelAfter: signer.disciplineLevel ?? 0,
      });
    }
  }
  if (mealReconciled > 0) {
    appendMealEntry(machine, {
      timestampSec: state.elapsedSec,
      initials,
      role: tech.role,
      authorRole: 'green_tech',
      reason: 'AUDIT_ADDENDUM',
      note: `Audit addendum: reconciled ${mealReconciled} MEAL ! entry(s)`,
    });
    findings.push(`reconciled ${mealReconciled} MEAL !`);
  }

  let selfReportBonus = 0;
  if (hasUnflaggedSeal) {
    machine.unflaggedSealIssue = false;
    machine.denomGamingSealRequired = true;
    selfReportBonus = MACHINE_AUDIT_TUNING.selfReportSealMoodBonus;
    state.gamingMood = clampGamingMood(getGamingMood(state) + selfReportBonus);
    appendFloorLog(state, {
      category: 'gaming',
      tone: 'ok',
      action: 'GAMING REP',
      detail: `Self-reported unflagged seal discrepancy on ${cabLabel} (+${selfReportBonus} → ${Math.round(state.gamingMood)})`,
      machineId,
    });
    appendMealEntry(machine, {
      timestampSec: state.elapsedSec,
      initials,
      role: tech.role,
      authorRole: 'green_tech',
      reason: 'SEAL_REPORTED',
      note: 'Unflagged seal discrepancy reported — held for Gaming',
    });
    findings.push(`reported seal issue (+${selfReportBonus} Gaming Rep)`);
  }

  const heldForGaming = hasUnflaggedSeal || hasExistingGamingSeal;
  const shouldEscalateCoinTest =
    !heldForGaming && (mealReconciled > 0 || wasFineOos || hadCoinTest);

  if (heldForGaming) {
    if (machine.patronId !== null || machine.state === 'IN_USE') {
      kickGuestFromMachine(state, machine.id, 'hard_tilt');
      machine = state.machines[idx];
    }
    const needsCtToo = mealReconciled > 0 || wasFineOos || hadCoinTest;
    state.machines[idx] = {
      ...machine,
      state: 'OUT_OF_SERVICE',
      oosReason: 'gaming',
      oosDetail: hasUnflaggedSeal
        ? 'Unflagged seal issue reported — awaiting Gaming'
        : (machine.oosDetail ?? 'Awaiting Gaming seal verification'),
      patronId: null,
      assignedTechId: null,
      lastAudited: {
        t: Math.round(state.elapsedSec),
        day: shift.day,
        shift: shift.current,
        byTechId: tech.id,
        status: 'flagged',
      },
      ...(needsCtToo
        ? {
            needsCoinTest: true,
            coinTestQueued: false,
            coinTestOrigin: wasFineOos ? ('fine' as const) : (machine.coinTestOrigin ?? 'audit'),
            coinTestReason: wasFineOos ? ('FINE' as const) : (machine.coinTestReason ?? 'AUDIT'),
          }
        : {}),
    };
    machine = state.machines[idx];
    findings.push('held OOS — AWAITING GAMING');
  } else if (shouldEscalateCoinTest) {
    if (machine.patronId !== null || machine.state === 'IN_USE') {
      kickGuestFromMachine(state, machine.id, 'hard_tilt');
      machine = state.machines[idx];
    }
    const blocked = hasRemainingServiceBlocker(machine);
    const nextOrigin = wasFineOos ? ('fine' as const) : (machine.coinTestOrigin ?? 'audit');
    const nextReason = wasFineOos ? ('FINE' as const) : (machine.coinTestReason ?? 'AUDIT');

    state.machines[idx] = {
      ...machine,
      needsCoinTest: true,
      coinTestQueued: false,
      coinTestOrigin: nextOrigin,
      coinTestReason: nextReason,
      lastAudited: {
        t: Math.round(state.elapsedSec),
        day: shift.day,
        shift: shift.current,
        byTechId: tech.id,
        status: 'flagged',
      },
      ...(!blocked
        ? {
            state: 'IDLE' as const,
            oosReason: 'coin_test' as const,
            oosDetail: wasFineOos
              ? 'Post-fine remediation — Coin Test required'
              : 'Post-audit remediation — Coin Test required',
          }
        : wasFineOos
          ? {
              state: machine.missingPart !== undefined ? ('PARTS_DONOR' as const) : ('FAULTED' as const),
              oosReason: undefined,
              oosDetail: undefined,
            }
          : {}),
    };
    machine = state.machines[idx];
    findings.push('escalated to coin test');
  } else {
    machine.lastAudited = {
      t: Math.round(state.elapsedSec),
      day: shift.day,
      shift: shift.current,
      byTechId: tech.id,
      status: 'flagged',
    };
    if (hasHardwareFault) findings.push('unresolved fault remains');
  }

  const msg = `${cabLabel} audited by ${dotted} — ${findings.join(', ')}`;
  appendStaffLog(state, {
    tech,
    kind: 'action',
    summary: msg,
    machineId,
    tags: [
      'action',
      'audit',
      'remediate',
      'internal_audit',
      ...(heldForGaming ? ['gaming' as const] : []),
    ],
  });
  appendTechLog(state, tech, 'AUDIT DONE', msg, heldForGaming ? 'warn' : 'info', machineId);
  appendFloorLog(state, {
    category: 'gaming',
    tone: heldForGaming ? 'warn' : 'info',
    action: 'AUDIT',
    detail: msg,
    machineId,
  });
  emitFloorEvent(
    state,
    machine.pos.x,
    machine.pos.y,
    heldForGaming ? 'HELD FOR GAMING!' : shouldEscalateCoinTest ? 'NEEDS COIN TEST' : 'AUDIT FLAGGED!',
    'warn',
  );

  return {
    ok: true,
    mode,
    status: 'flagged',
    mealReconciled,
    escalatedToCoinTest: shouldEscalateCoinTest,
    heldForGaming,
    selfReportBonus,
    findings,
  };
}
