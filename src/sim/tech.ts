import type { Grid, Machine, SimState, SlotTech, StaffRole, Ticket } from './types';
import { appendFloorLog, appendTechLog } from './activityLog';
import { isHighLimitMachine } from './cabinetConfig';
import { PAR_HOLD_TUNING, completeHandPay, findCabinetInteractionTile } from './cabinets';
import {
  DISPATCH_TUNING,
  canAttendantHandleFault,
  emitSimRadioEvent,
  getTechRoleForFault,
  hasOnDutyAttendantForTriage,
} from './dispatchConfig';
import { FAULTS_BY_ID, getEffectiveDiagTime, getEffectiveRepairTime, isFaultMastered } from './faults';
import { kickGuestFromMachine } from './guests';
import { setAwaitingInspector, setAwaitingPart, startDiagnosis, startReboot, startRepair } from './machine';
import { claimNextCoinTestJob, claimNextFloorJob, claimNextHandPayJob, completeMachineInstall, completeMachineRemoval, emitFloorEvent } from './floorActions';
import { getPowerFlickerCoinTestChance } from './floorEventConfig';
import { recordOpsMetric } from './metrics';
import {
  MEAL_TUNING,
  appendMealEntry,
  checkAndFlagRepeatIssue,
  getRepairMealReason,
  shouldFlagMissedSignOff,
} from './meal';
import { completeCoinTest } from './coinTest';
import { claimNextMachineAuditJob, completeMachineAudit } from './machineAudit';
import {
  HR_COMPLIANCE_TUNING,
  getMealInitialsForTech,
  getPairedMentor,
  issueDiscipline,
  recordRookieShadowNeed,
} from './hrCompliance';
import { PARTS_TUNING, isConsumablePart, restoreDonorMachine, tickBenchTech, tryStartBenchRefurb } from './parts';
import {
  claimNextConvertPlayerJob,
  completeConvertPlayerJob,
  completeInternalAudit,
  isTraineeNeedingMentor,
  recordGamingSealCleared,
  tryAutoPairTrainee,
} from './policies';
import { POLICY_TUNING, getMaxPrioritySlots, isPolicyEffective } from './policyConfig';
import { isTaskCategoryActiveWithinCap, getTaskPriority, getActiveTaskOrder, getTicketTaskCategory, AUTO_RESTOCK_TUNING } from './priorities';
import { getBreakRoomRecoveryMultiplier, getHandPayDurationMultiplier, isSupportRole } from './roomConfig';
import { tickSupportStaff } from './rooms';
import { PROMOTION_TUNING, getTechTier } from './progression';
import {
  SHIFT_TUNING,
  getEffectiveShiftState,
  isTechScheduledForShift,
} from './shiftConfig';
import { appendStaffLog } from './staffLog';
import { advanceTechDeepCaseStep } from './deepDiagnostics';
import { setMachineOos } from './overrides';
import { findPath, manhattanDistance } from './pathfinding';
import {
  PART_COSTS,
  TECH_TUNING,
  advanceAlongPath,
  clampStat,
  drainStamina,
  findNearestTilePath,
  grantFaultMastery,
  grantTipBoost,
  isAdjacentToPartsCage,
  isOnBreakRoom,
  roundPos,
} from './techHelpers';
export { PART_COSTS, ROLE_DEFAULTS, TECH_TUNING, createTech, grantTipBoost } from './techHelpers';
export type { TechStatsInput } from './techHelpers';
export {
  DIAGNOSTIC_TUNING,
  completeDiagnosticRepair,
  runDiagnosticAction,
  spawnAmbiguousTilt,
  startDiagnosticSession,
} from './diagnostics';
export type { DiagnosticActionResult, DiagnosticRepairResult } from './diagnostics';
export {
  PROMOTION_TUNING,
  getPromotionEligibility,
  getStaffFullName,
  getStaffRoleBadge,
  getStaffRoleLabel,
  promoteStaff,
} from './progression';
export type { PromotionEligibility } from './progression';
export {
  COIN_TEST_TUNING,
  completeCoinTest,
  computeCoinTestFailureChance,
  hasRemainingServiceBlocker,
  isFineOosReason,
  isSeniorCoinTestTech,
  mapCoinTestReasonToOrigin,
  resolveCoinTest,
} from './coinTest';
export type { CoinTestResolutionResult } from './coinTest';
export {
  MACHINE_AUDIT_TUNING,
  cancelMachineAudit,
  claimNextMachineAuditJob,
  completeMachineAudit,
  getMachineAuditBlockReason,
  hasEligibleAuditorOnShift,
  hasGamingSealDiscrepancy,
  invalidateMachineAudit,
  isEligibleMachineAuditor,
  requestMachineAudit,
} from './machineAudit';
export type { MachineAuditCompletionResult, MachineAuditRequestResult } from './machineAudit';
export {
  DISCIPLINE_LABELS,
  HR_COMPLIANCE_TUNING,
  clearDisciplineStep,
  forceReopenWithoutCoinTest,
  issueDiscipline,
  pairTechs,
  reinstateStaff,
  runCoinTest,
  suspendStaff,
  unpairTech,
} from './hrCompliance';
export {
  AUTO_RESTOCK_TUNING,
  DEFAULT_PART_PAR_LEVELS,
  DEFAULT_TASK_PRIORITIES,
  MAX_PRIORITY_RANK,
  PRIORITY_LABELS,
  TASK_CATEGORIES,
  TASK_CATEGORY_LABELS,
  TASK_CATEGORY_SHORT,
  clampPriorityLevel,
  getActiveTaskOrder,
  getDefaultTaskPriorities,
  getEffectivePartParLevels,
  getEffectiveTaskPriorities,
  getOrderedTaskCategories,
  getPartParLevel,
  getRelevantTaskCategories,
  getTaskPriority,
  getTicketTaskCategory,
  isTaskCategoryActiveWithinCap,
  moveTechTaskPriority,
  normalizeTaskPriorities,
  setAutoRestockEnabled,
  setPartParLevel,
  setTechTaskPriority,
  toggleTechTaskPriority,
} from './priorities';

function setTechActionTimer(tech: SlotTech, sec: number): void {
  tech.actionRemainingSec = sec;
  tech.actionTotalSec = sec;
}

function resetTechToIdle(tech: SlotTech): void {
  tech.state = 'IDLE'; tech.assignedTicketId = null; tech.floorJob = null; tech.path = []; setTechActionTimer(tech, 0);
  if (tech.override?.kind === 'ASSIGN_MACHINE' || tech.override?.kind === 'MOVE_TO_TILE') {
    tech.override = undefined;
  }
}

function findTicketAndMachine(
  tech: SlotTech,
  state: SimState,
): { ticket: Ticket; machine: Machine; machineIndex: number } | null {
  if (tech.assignedTicketId === null) return null;
  const ticket = state.tickets.find((t) => t.id === tech.assignedTicketId);
  if (!ticket) return null;
  const machineIndex = state.machines.findIndex((m) => m.id === ticket.machineId);
  if (machineIndex === -1) return null;
  const machine = state.machines[machineIndex];
  if (
    ticket.status === 'RESOLVED' ||
    machine.activeFaultId === null ||
    ticket.faultId !== machine.activeFaultId
  ) {
    ticket.status = 'RESOLVED';
    ticket.assignedTechId = null;
    ticket.needsEscalation = false;
    return null;
  }
  return { ticket, machine, machineIndex };
}

function countUrgentMalfunctions(state: SimState): number {
  let count = 0;
  for (const t of state.tickets) {
    if (t.status === 'RESOLVED') continue;
    if (t.needsEscalation) {
      count += 1;
      continue;
    }
    if (t.status === 'OPEN' && t.severity === 1 && getTicketTaskCategory(t) === 'MALFUNCTIONS') {
      count += 1;
    }
  }
  return count;
}

export function claimNextTicket(
  tech: SlotTech,
  tickets: Ticket[],
  machines: Machine[],
  grid: Grid,
  inspectorOnSite = false,
  categoryFilter?: 'MALFUNCTIONS' | 'CUSTOMER_SERVICE',
  highLimitPriority = false,
  options?: { deferUnpairedTrainee?: boolean; allowDiagFirst?: boolean },
  dispatchCtx?: { state: SimState },
): Ticket | null {
  if (tech.suspended || tech.clockedOut || isSupportRole(tech.role)) return null;
  const isLeadCapable = tech.role === 'lead_tech' || tech.role === 'bench_tech';
  const machineById = new Map(machines.map((m) => [m.id, m]));
  const attendantOnDutyForTriage = dispatchCtx ? hasOnDutyAttendantForTriage(dispatchCtx.state) : false;
  const getTargetRole = (t: Ticket): StaffRole =>
    t.assignedRole ?? (t.triageStatus === 'CALLED_TECH' ? getTechRoleForFault(t.faultId) : FAULTS_BY_ID[t.faultId].initialRole);
  const isRoleEligible = (t: Ticket): boolean => {
    const cat = getTicketTaskCategory(t);
    if (categoryFilter !== undefined && cat !== categoryFilter) return false;
    if (getTaskPriority(tech, cat) <= 0) return false;
    if (t.triageStatus === 'PENDING_ATTENDANT') {
      if (tech.role === 'attendant') return true;
      // Fallback: if no attendant is on duty, techs pick up unassessed tickets so nothing stalls.
      if (attendantOnDutyForTriage) return false;
      if (options?.deferUnpairedTrainee) {
        const fDef = FAULTS_BY_ID[t.faultId];
        if (fDef.requiresGamingBoard) return false;
        if (t.severity <= 2 && !options.allowDiagFirst) return false;
      }
      if (isLeadCapable) return true;
      const fallbackTechRole = getTechRoleForFault(t.faultId);
      const tier = getTechTier(tech) ?? '0';
      if (tier === 'II') return true;
      if (tier === 'I') return !FAULTS_BY_ID[t.faultId].requiresGamingBoard;
      return fallbackTechRole === 'green_tech' || !FAULTS_BY_ID[t.faultId].requiresGamingBoard;
    }
    if (t.triageStatus === 'CALLED_TECH' && tech.role === 'attendant') return false;
    if (options?.deferUnpairedTrainee) {
      const fDef = FAULTS_BY_ID[t.faultId];
      if (fDef.requiresGamingBoard) return false;
      if (t.severity <= 2 && !options.allowDiagFirst) return false;
    }
    if (isLeadCapable) return true;
    const target = getTargetRole(t);
    if (tech.role === 'attendant') return !t.escalated && target === 'attendant';
    const tier = getTechTier(tech) ?? '0';
    if (tier === 'II') return true;
    if (tier === 'I') {
      return !FAULTS_BY_ID[t.faultId].requiresGamingBoard;
    }
    return target === 'green_tech' || (!t.escalated && target === 'attendant');
  };
  const candidates = tickets
    .filter((t) => {
      if (!isRoleEligible(t)) return false;
      const m = machineById.get(t.machineId);
      if (!m || m.activeFaultId === null || m.activeFaultId !== t.faultId) return false;
      const isLeadTakeover =
        isLeadCapable &&
        t.status === 'ASSIGNED' &&
        Boolean(t.needsEscalation) &&
        t.assignedTechId === t.escalatedByTechId &&
        m.state === 'DIAGNOSING';
      if (isLeadTakeover) return true;
      if (t.status !== 'OPEN' || t.assignedTechId !== null) return false;
      return (
        m.state === 'FAULTED' ||
        m.state === 'AWAITING_PART' ||
        (inspectorOnSite && m.state === 'AWAITING_INSPECTOR')
      );
    })
    .sort((a, b) => {
      const prioDiff =
        getTaskPriority(tech, getTicketTaskCategory(a)) -
        getTaskPriority(tech, getTicketTaskCategory(b));
      if (prioDiff !== 0) return prioDiff;
      const boostDiff = (b.priorityBoost ? 1 : 0) - (a.priorityBoost ? 1 : 0);
      if (boostDiff !== 0) return boostDiff;
      if (isLeadCapable) {
        const needsEscDiff = (b.needsEscalation ? 1 : 0) - (a.needsEscalation ? 1 : 0);
        if (needsEscDiff !== 0) return needsEscDiff;
        const escDiff = (b.escalated ? 1 : 0) - (a.escalated ? 1 : 0);
        if (escDiff !== 0) return escDiff;
        const leadDiff = (getTargetRole(b) === 'lead_tech' ? 1 : 0) - (getTargetRole(a) === 'lead_tech' ? 1 : 0);
        if (leadDiff !== 0) return leadDiff;
      }
      if (a.severity !== b.severity) return a.severity - b.severity;
      if (highLimitPriority) {
        const mA = machineById.get(a.machineId);
        const mB = machineById.get(b.machineId);
        const hlDiff =
          (mB && isHighLimitMachine(mB) ? 1 : 0) -
          (mA && isHighLimitMachine(mA) ? 1 : 0);
        if (hlDiff !== 0) return hlDiff;
      }
      const distDiff =
        manhattanDistance(tech.pos, machineById.get(a.machineId)!.pos) -
        manhattanDistance(tech.pos, machineById.get(b.machineId)!.pos);
      return distDiff !== 0 ? distDiff : a.createdAtSec - b.createdAtSec;
    });

  const techTile = roundPos(tech.pos);
  for (const ticket of candidates) {
    const machine = machineById.get(ticket.machineId)!;
    const adj = findCabinetInteractionTile(grid, techTile, machine);
    if (adj === null) continue;

    const path = findPath(grid, techTile, adj);
    if (path.length === 0 && (techTile.x !== adj.x || techTile.y !== adj.y)) continue;

    ticket.status = 'ASSIGNED';
    ticket.assignedTechId = tech.id;
    tech.assignedTicketId = ticket.id;
    tech.path = path;
    setTechActionTimer(tech, 0);
    tech.state = 'WALKING_TO_CABINET';
    if (
      dispatchCtx?.state &&
      tech.role !== 'attendant' &&
      ticket.triageStatus === 'CALLED_TECH' &&
      Boolean(ticket.calledByStaffId) &&
      Boolean(ticket.radioCallId) &&
      !ticket.rogerSent
    ) {
      ticket.rogerSent = true;
      emitSimRadioEvent(dispatchCtx.state, {
        kind: 'tech_roger',
        callId: ticket.radioCallId,
        machineId: machine.id,
        themeName: machine.themeName,
        spokenName: machine.spokenName,
        faultId: ticket.faultId,
        speakerStaffId: tech.id,
        speakerName: tech.name,
        speakerRole: tech.role,
        callerStaffId: ticket.calledByStaffId,
      });
      emitFloorEvent(dispatchCtx.state, tech.pos.x, tech.pos.y, 'ROGER', 'repair');
      appendStaffLog(dispatchCtx.state, {
        tech,
        kind: 'action',
        summary: `Acknowledged dispatch to ${machine.id.toUpperCase()}`,
        machineId: machine.id,
        tags: ['action', 'dispatch'],
      });
    }
    return ticket;
  }
  return null;
}

export function tickTech(
  tech: SlotTech,
  dtSec: number,
  state: SimState,
  rng: () => number = Math.random,
): SlotTech {
  if (dtSec <= 0 || tech.suspended) return tech;
  if (isSupportRole(tech.role)) {
    tickSupportStaff(tech, dtSec, state, rng);
    return tech;
  }
  if (tech.clockedOut) {
    tech.stamina = Math.min(
      TECH_TUNING.maxStat,
      tech.stamina + SHIFT_TUNING.offShiftStaminaRecoverPerSec * dtSec,
    );
    return tech;
  }
  if (
    tech.role === 'bench_tech' &&
    tech.refurbPart !== null &&
    (tech.state === 'WALKING_TO_PARTS' || tech.state === 'REPAIRING')
  ) {
    return tickBenchTech(tech, dtSec, state);
  }
  if ((tech.tipBoostTimer ?? 0) > 0) {
    tech.tipBoostTimer = Math.max(0, (tech.tipBoostTimer ?? 0) - dtSec);
  }

  switch (tech.state) {
    case 'IDLE': {
      if (!isTechScheduledForShift(tech, getEffectiveShiftState(state).current)) {
        tech.clockedOut = true;
        tech.override = undefined;
        tech.path = [];
        return tech;
      }
      if (
        tech.override?.kind === 'MOVE_TO_TILE' ||
        tech.override?.kind === 'ASSIGN_MACHINE' ||
        tech.override?.kind === 'FORCE_REST'
      ) {
        tech.override = undefined;
      } else if (
        tech.override?.kind === 'RETURN_TO_FLOOR' &&
        tech.stamina >= TECH_TUNING.lowStaminaThreshold
      ) {
        tech.override = undefined;
      }
      if (tech.stamina < TECH_TUNING.lowStaminaThreshold && tech.override?.kind !== 'RETURN_TO_FLOOR') {
        const path = findNearestTilePath(state.grid, tech.pos, 'break_room', false);
        if (path !== null) {
          tech.path = path;
          tech.state = 'RESTING';
        }
        return tech;
      }
      if (claimNextMachineAuditJob(tech, state)) {
        if (tech.override?.kind === 'RETURN_TO_FLOOR') tech.override = undefined;
        return tech;
      }
      const inspectorOnSite = state.inspector.status === 'ON_SITE';
      const hlPrio = isPolicyEffective(state, 'highLimitPriority');
      const autoPairActive = isPolicyEffective(state, 'autoPairTrainees');
      const diagFirstActive = isPolicyEffective(state, 'diagnosticFirst');
      const traineeNeedsPair = autoPairActive && isTraineeNeedingMentor(tech);
      const pairedMentor = traineeNeedsPair ? tryAutoPairTrainee(state, tech) : getPairedMentor(state, tech);
      const ticketOpts = traineeNeedsPair && !pairedMentor
        ? { deferUnpairedTrainee: true, allowDiagFirst: diagFirstActive }
        : undefined;
      let claimed = false;
      if (
        tech.role === 'bench_tech' &&
        isTaskCategoryActiveWithinCap(state, tech, 'MALFUNCTIONS') &&
        countUrgentMalfunctions(state) >= AUTO_RESTOCK_TUNING.urgentBackupThreshold
      ) {
        claimed = claimNextTicket(tech, state.tickets, state.machines, state.grid, inspectorOnSite, undefined, hlPrio, undefined, { state }) !== null;
      }
      if (!claimed) {
        for (const category of getActiveTaskOrder(tech, getMaxPrioritySlots(state))) {
          if (category === 'BENCH_REPAIR') {
            if (tech.role === 'bench_tech' && tryStartBenchRefurb(tech, state)) {
              claimed = true;
              break;
            }
          } else if (category === 'MALFUNCTIONS' || category === 'CUSTOMER_SERVICE') {
            if (category === 'CUSTOMER_SERVICE' && claimNextHandPayJob(tech, state)) {
              claimed = true;
              break;
            }
            if (claimNextTicket(tech, state.tickets, state.machines, state.grid, inspectorOnSite, category, hlPrio, ticketOpts, { state }) !== null) {
              claimed = true;
              break;
            }
            const allowCoinTest = !traineeNeedsPair || Boolean(pairedMentor);
            if (
              category === 'MALFUNCTIONS' &&
              (claimNextHandPayJob(tech, state) || (allowCoinTest && claimNextCoinTestJob(tech, state)))
            ) {
              claimed = true;
              break;
            }
          } else if (category === 'INSTALLS') {
            if (claimNextFloorJob(tech, state)) {
              claimed = true;
              break;
            }
          } else if (category === 'convert_player') {
            if (tech.role === 'attendant' && claimNextConvertPlayerJob(tech, state)) {
              claimed = true;
              break;
            }
          }
        }
      }
      if (claimed && tech.override?.kind === 'RETURN_TO_FLOOR') {
        tech.override = undefined;
      }
      return tech;
    }

    case 'WALKING_TO_CABINET': {
      if (tech.path.length > 0) {
        drainStamina(tech, TECH_TUNING.walkStaminaDrainPerSec, dtSec);
        advanceAlongPath(tech, dtSec);
      }
      if (tech.path.length > 0) return tech;

      if (tech.override?.kind === 'MOVE_TO_TILE') {
        tech.override = undefined;
        tech.state = 'IDLE';
        return tech;
      }

      if (tech.floorJob) {
        const job = tech.floorJob;
        if (job.kind === 'convert_player') {
          completeConvertPlayerJob(tech, state, rng);
          resetTechToIdle(tech);
          return tech;
        }
        const machine = state.machines.find((m) =>
          m.id === job.machineId &&
          (job.kind === 'install'
            ? m.pendingInstall
            : job.kind === 'remove'
              ? m.pendingRemoval
              : job.kind === 'hand_pay'
                ? m.state === 'JACKPOT_LOCKUP' && !m.needsPayout
                : job.kind === 'coin_test'
                  ? Boolean(m.needsCoinTest && m.coinTestQueued && (m.state === 'IDLE' || m.state === 'OUT_OF_SERVICE'))
                  : job.kind === 'machine_audit'
                    ? Boolean(m.pendingAudit)
                    : m.state === 'PARTS_DONOR'),
        );
        if (!machine) { resetTechToIdle(tech); return tech; }
        const baseSec =
          job.kind === 'hand_pay'
            ? PAR_HOLD_TUNING.handPayDurationSec * getHandPayDurationMultiplier(state)
            : job.kind === 'coin_test'
              ? HR_COMPLIANCE_TUNING.coinTestDurationSec
              : job.kind === 'machine_audit'
                ? (machine.pendingAudit?.durationSec ?? 5)
                : job.kind === 'remove'
                  ? TECH_TUNING.baseRemovalSec
                  : TECH_TUNING.baseInstallSec;
        tech.state = 'REPAIRING';
        setTechActionTimer(tech, baseSec * (1 - clampStat(tech.speed) / 200));
        return tech;
      }

      const ctx = findTicketAndMachine(tech, state);
      if (!ctx) {
        resetTechToIdle(tech);
        return tech;
      }
      const { ticket, machine, machineIndex } = ctx;
      const fault = FAULTS_BY_ID[ticket.faultId];

      if (machine.state === 'FAULTED') {
        if (
          tech.role === 'attendant' &&
          (ticket.triageStatus === 'PENDING_ATTENDANT' || !canAttendantHandleFault(state, fault.id))
        ) {
          // Attendant inspects the cabinet silently before deciding whether to fix or radio a tech.
          ticket.triageStatus = 'ATTENDANT_ASSESSING';
          tech.state = 'DIAGNOSING';
          const assessSec = Math.max(
            DISPATCH_TUNING.attendantAssessMinSec,
            DISPATCH_TUNING.attendantAssessBaseSec * (1 - clampStat(tech.speed) / 200),
          );
          setTechActionTimer(tech, assessSec);
          return tech;
        }
        const knowsTilt = isFaultMastered(tech, fault.id);
        const nextM = {
          ...startDiagnosis(machine, tech.id),
          ...(knowsTilt ? { faultIdentified: true } : {}),
        };
        state.machines[machineIndex] = nextM;
        const missedSignOff =
          shouldFlagMissedSignOff(tech, rng) &&
          (!getPairedMentor(state, tech) || rng() >= 0.5);
        appendMealEntry(nextM, {
          timestampSec: state.elapsedSec, initials: getMealInitialsForTech(state, tech),
          role: tech.role, reason: 'DIAG', faultId: fault.id,
          ...(missedSignOff ? { missedSignOff: true, note: 'Rushed entry' } : {}),
        });
        if (missedSignOff) {
          appendStaffLog(state, {
            tech,
            kind: 'action',
            summary: `Missed MEAL sign-off on ${nextM.id.toUpperCase()}`,
            machineId: nextM.id,
            tags: ['action', 'meal', 'error'],
          });
          if (isPolicyEffective(state, 'zeroToleranceMeal')) {
            issueDiscipline(state, tech.id, 'Missed MEAL log sign-off');
          }
        }
        if (checkAndFlagRepeatIssue(nextM, tech, fault.id, state.elapsedSec, rng)) {
          emitFloorEvent(state, nextM.pos.x, nextM.pos.y, 'ROOT CAUSE!', 'repair');
        }
        tech.state = 'DIAGNOSING';
        const isJunior = tech.role === 'green_tech' && (getTechTier(tech) === '0' || getTechTier(tech) === 'I');
        const diagMult =
          isJunior && fault.requiredPart !== null && isPolicyEffective(state, 'diagnosticFirst')
            ? POLICY_TUNING.diagnosticFirstDiagMult
            : 1;
        setTechActionTimer(tech, getEffectiveDiagTime(fault, tech.skill) * diagMult);
      } else if (machine.state === 'DIAGNOSING' && ticket.assignedTechId === tech.id) {
        const knowsTilt = isFaultMastered(tech, fault.id);
        const nextM = {
          ...machine,
          assignedTechId: tech.id,
          ...(knowsTilt ? { faultIdentified: true } : {}),
        };
        state.machines[machineIndex] = nextM;
        ticket.needsEscalation = false;
        ticket.escalated = true;
        appendMealEntry(nextM, {
          timestampSec: state.elapsedSec, initials: getMealInitialsForTech(state, tech),
          role: tech.role, reason: 'DIAG', faultId: fault.id, note: 'Lead takeover',
        });
        if (checkAndFlagRepeatIssue(nextM, tech, fault.id, state.elapsedSec, rng)) {
          emitFloorEvent(state, nextM.pos.x, nextM.pos.y, 'ROOT CAUSE!', 'repair');
        }
        tech.state = 'DIAGNOSING';
        const isJunior = tech.role === 'green_tech' && (getTechTier(tech) === '0' || getTechTier(tech) === 'I');
        const diagMult =
          isJunior && fault.requiredPart !== null && isPolicyEffective(state, 'diagnosticFirst')
            ? POLICY_TUNING.diagnosticFirstDiagMult
            : 1;
        setTechActionTimer(tech, getEffectiveDiagTime(fault, tech.skill) * diagMult);
      } else if (machine.state === 'AWAITING_PART') {
        if (fault.requiredPart === null || tech.carriedPart === fault.requiredPart) {
          const nextM = startRepair(machine, tech.id);
          state.machines[machineIndex] = nextM;
          const missedSignOff =
          shouldFlagMissedSignOff(tech, rng) &&
          (!getPairedMentor(state, tech) || rng() >= 0.5);
          appendMealEntry(nextM, {
            timestampSec: state.elapsedSec, initials: getMealInitialsForTech(state, tech),
            role: tech.role, reason: getRepairMealReason(fault.id, fault.requiredPart !== null),
            faultId: fault.id, ...(missedSignOff ? { missedSignOff: true } : {}),
          });
          if (missedSignOff && isPolicyEffective(state, 'zeroToleranceMeal')) {
            issueDiscipline(state, tech.id, 'Missed MEAL log sign-off');
          }
          tech.state = 'REPAIRING';
          setTechActionTimer(tech, getEffectiveRepairTime(fault, tech.speed));
        } else {
          tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
          tech.state = 'WALKING_TO_PARTS';
        }
      } else if (machine.state === 'AWAITING_INSPECTOR') {
        if (state.inspector.status === 'ON_SITE') {
          const nextM = startRepair({ ...machine, inspectorCleared: true }, tech.id);
          state.machines[machineIndex] = nextM;
          appendMealEntry(nextM, { timestampSec: state.elapsedSec, initials: 'GB', role: 'inspector', reason: 'SEAL_BREAK', faultId: fault.id });
          appendMealEntry(nextM, {
            timestampSec: state.elapsedSec, initials: getMealInitialsForTech(state, tech),
            role: tech.role, reason: getRepairMealReason(fault.id, fault.requiredPart !== null), faultId: fault.id,
          });
          emitFloorEvent(state, machine.pos.x, machine.pos.y, 'SEAL BROKEN', 'warn');
          tech.state = 'REPAIRING';
          setTechActionTimer(tech, getEffectiveRepairTime(fault, tech.speed));
        } else {
          setMachineOos(state, machine.id, 'AWAITING_BOARD', tech, 'Awaiting Gaming inspector for security seal');
          resetTechToIdle(tech);
        }
      } else {
        resetTechToIdle(tech);
      }
      return tech;
    }

    case 'DIAGNOSING': {
      const ctx = findTicketAndMachine(tech, state);
      if (ctx && tech.role === 'attendant' && ctx.ticket.triageStatus === 'ATTENDANT_ASSESSING') {
        if (ctx.machine.state !== 'FAULTED' || ctx.ticket.assignedTechId !== tech.id) {
          resetTechToIdle(tech);
          return tech;
        }
        drainStamina(tech, TECH_TUNING.workStaminaDrainPerSec, dtSec);
        tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
        if (tech.actionRemainingSec > TECH_TUNING.timerEpsilonSec) return tech;
        setTechActionTimer(tech, 0);

        const { ticket, machine, machineIndex } = ctx;
        const fault = FAULTS_BY_ID[ticket.faultId];
        if (canAttendantHandleFault(state, fault.id)) {
          ticket.triageStatus = 'HANDLED_BY_ATTENDANT';
          ticket.assignedRole = 'attendant';
          const knowsTilt = isFaultMastered(tech, fault.id);
          const nextM = {
            ...startDiagnosis(machine, tech.id),
            ...(knowsTilt ? { faultIdentified: true } : {}),
          };
          state.machines[machineIndex] = nextM;
          appendMealEntry(nextM, {
            timestampSec: state.elapsedSec,
            initials: getMealInitialsForTech(state, tech),
            role: tech.role,
            reason: 'DIAG',
            faultId: fault.id,
          });
          if (fault.requiredPart !== null && tech.carriedPart !== fault.requiredPart) {
            if (state.partsInventory[fault.requiredPart].good <= 0) {
              kickGuestFromMachine(state, machine.id, 'hard_tilt');
              setMachineOos(state, machine.id, 'NO_PARTS', tech, `Missing ${fault.requiredPart.replaceAll('_', ' ')}`);
              resetTechToIdle(tech);
            } else {
              state.machines[machineIndex] = setAwaitingPart(nextM);
              kickGuestFromMachine(state, machine.id, 'hard_tilt');
              tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
              tech.state = 'WALKING_TO_PARTS';
            }
          } else {
            const ready = fault.requiredPart !== null ? setAwaitingPart(nextM) : nextM;
            state.machines[machineIndex] = startRepair(ready, tech.id);
            tech.state = 'REPAIRING';
            setTechActionTimer(tech, getEffectiveRepairTime(fault, tech.speed));
          }
        } else {
          // Beyond attendant scope — radio a slot tech now that we assessed the cabinet.
          ticket.triageStatus = 'CALLED_TECH';
          ticket.escalated = true;
          ticket.assignedRole = getTechRoleForFault(fault.id);
          ticket.status = 'OPEN';
          ticket.assignedTechId = null;
          if (!ticket.radioCallId) {
            ticket.calledByStaffId = tech.id;
            ticket.rogerSent = false;
            const callEv = emitSimRadioEvent(state, {
              kind: 'call_tech',
              machineId: machine.id,
              themeName: machine.themeName,
              spokenName: machine.spokenName,
              faultId: fault.id,
              speakerStaffId: tech.id,
              speakerName: tech.name,
              speakerRole: tech.role,
            });
            ticket.radioCallId = callEv.id;
            emitFloorEvent(state, machine.pos.x, machine.pos.y, 'CALLING TECH', 'warn');
            appendTechLog(
              state,
              tech,
              'CALLING TECH',
              `Called slot tech to ${machine.id.toUpperCase()} (${fault.id})`,
              'warn',
              machine.id,
            );
            appendStaffLog(state, {
              tech,
              kind: 'action',
              summary: `Called slot tech to ${machine.id.toUpperCase()}`,
              machineId: machine.id,
              tags: ['action', 'dispatch'],
            });
          }
          resetTechToIdle(tech);
        }
        return tech;
      }
      if (!ctx || ctx.machine.state !== 'DIAGNOSING' || ctx.ticket.assignedTechId !== tech.id) {
        resetTechToIdle(tech);
        return tech;
      }
      if (ctx.ticket.needsEscalation && tech.role === 'green_tech') {
        return tech;
      }
      drainStamina(tech, TECH_TUNING.workStaminaDrainPerSec, dtSec);
      tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
      if (tech.actionRemainingSec > TECH_TUNING.timerEpsilonSec) return tech;
      setTechActionTimer(tech, 0);

      const { ticket, machine, machineIndex } = ctx;
      const fault = FAULTS_BY_ID[ticket.faultId];
      const techTier = getTechTier(tech);
      const shouldEscalate =
        tech.role === 'green_tech' &&
        (techTier === '0'
          ? !isFaultMastered(tech, ticket.faultId)
          : techTier === 'I'
            ? Boolean(fault.requiresGamingBoard) || (fault.severity === 1 && !isFaultMastered(tech, ticket.faultId))
            : false);
      if (shouldEscalate) {
        ticket.needsEscalation = true;
        ticket.escalated = true;
        ticket.escalatedByTechId = tech.id;
        if (techTier === '0') recordRookieShadowNeed(tech, 1);
        appendTechLog(state, tech, 'STUMPED', `Escalated ${ticket.faultId} on ${machine.id.toUpperCase()}`, 'warn', machine.id);
        emitFloorEvent(state, machine.pos.x, machine.pos.y, 'STUMPED!', 'warn');
        return tech;
      }
      if (machine.diagnosticCase) {
        advanceTechDeepCaseStep(state, tech, machine.id, rng);
        if (machine.diagnosticCase.stumpedByTechId) {
          ticket.needsEscalation = true;
          ticket.escalated = true;
          ticket.escalatedByTechId = tech.id;
          if (techTier === '0') recordRookieShadowNeed(tech, 1);
          appendTechLog(state, tech, 'STUMPED', `Stumped on deep case (${machine.diagnosticCase.symptomId}) on ${machine.id.toUpperCase()}`, 'warn', machine.id);
          emitFloorEvent(state, machine.pos.x, machine.pos.y, 'STUMPED!', 'warn');
          return tech;
        }
      }
      const identified = { ...machine, faultIdentified: true };
      if (fault.requiresGamingBoard && !identified.inspectorCleared) {
        if (state.inspector.status === 'ON_SITE') {
          if (fault.requiredPart !== null && tech.carriedPart !== fault.requiredPart) {
            state.machines[machineIndex] = setAwaitingPart(identified);
            tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
            tech.state = 'WALKING_TO_PARTS';
          } else {
            const ready = fault.requiredPart !== null ? setAwaitingPart(identified) : identified;
            const nextM = startRepair({ ...ready, inspectorCleared: true }, tech.id);
            state.machines[machineIndex] = nextM;
            appendMealEntry(nextM, { timestampSec: state.elapsedSec, initials: 'GB', role: 'inspector', reason: 'SEAL_BREAK', faultId: fault.id });
            emitFloorEvent(state, machine.pos.x, machine.pos.y, 'SEAL BROKEN', 'warn');
            tech.state = 'REPAIRING';
            setTechActionTimer(tech, getEffectiveRepairTime(fault, tech.speed));
          }
        } else {
          state.machines[machineIndex] = setAwaitingInspector(identified);
          kickGuestFromMachine(state, machine.id, 'hard_tilt');
          ticket.status = 'OPEN';
          ticket.assignedTechId = null;
          emitFloorEvent(state, machine.pos.x, machine.pos.y, 'NEED BOARD', 'warn');
          resetTechToIdle(tech);
        }
      } else if (fault.requiredPart !== null && tech.carriedPart !== fault.requiredPart) {
        if (state.partsInventory[fault.requiredPart].good <= 0) {
          state.machines[machineIndex] = identified;
          kickGuestFromMachine(state, machine.id, 'hard_tilt');
          setMachineOos(state, machine.id, 'NO_PARTS', tech, `Missing ${fault.requiredPart.replaceAll('_', ' ')}`);
          resetTechToIdle(tech);
        } else {
          state.machines[machineIndex] = setAwaitingPart(identified);
          kickGuestFromMachine(state, machine.id, 'hard_tilt');
          tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
          tech.state = 'WALKING_TO_PARTS';
        }
      } else {
        const ready = fault.requiredPart !== null ? setAwaitingPart(identified) : identified;
        state.machines[machineIndex] = startRepair(ready, tech.id);
        tech.state = 'REPAIRING';
        setTechActionTimer(tech, getEffectiveRepairTime(fault, tech.speed));
      }
      return tech;
    }

    case 'WALKING_TO_PARTS': {
      if (tech.path.length > 0) {
        drainStamina(tech, TECH_TUNING.walkStaminaDrainPerSec, dtSec);
        advanceAlongPath(tech, dtSec);
      }
      if (tech.path.length > 0) return tech;

      const ctx = findTicketAndMachine(tech, state);
      if (!ctx) {
        resetTechToIdle(tech);
        return tech;
      }
      if (!isAdjacentToPartsCage(state.grid, tech.pos)) {
        tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
        return tech;
      }

      const fault = FAULTS_BY_ID[ctx.ticket.faultId];
      if (fault.requiredPart !== null && tech.carriedPart !== fault.requiredPart) {
        const part = fault.requiredPart;
        if (state.partsInventory[part].good <= 0) {
          setMachineOos(state, ctx.machine.id, 'NO_PARTS', tech, `Missing ${part.replaceAll('_', ' ')}`);
          resetTechToIdle(tech);
          return tech;
        }
        state.partsInventory[part].good -= 1;
        tech.carriedPart = part;
      }

      const adj = findCabinetInteractionTile(state.grid, tech.pos, ctx.machine);
      if (adj !== null) {
        tech.path = findPath(state.grid, tech.pos, adj);
        tech.state = 'WALKING_TO_CABINET';
      }
      return tech;
    }

    case 'REPAIRING': {
      if (tech.floorJob) {
        const job = tech.floorJob;
        if (job.kind === 'internal_audit') {
          tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
          if (tech.actionRemainingSec > TECH_TUNING.timerEpsilonSec) return tech;
          completeInternalAudit(state, tech);
          resetTechToIdle(tech);
          return tech;
        }
        const target = state.machines.find((m) =>
          m.id === job.machineId &&
          (job.kind === 'install'
            ? m.pendingInstall
            : job.kind === 'remove'
              ? m.pendingRemoval
              : job.kind === 'hand_pay'
                ? m.state === 'JACKPOT_LOCKUP' && !m.needsPayout
                : job.kind === 'coin_test'
                  ? Boolean(m.needsCoinTest && m.coinTestQueued && (m.state === 'IDLE' || m.state === 'OUT_OF_SERVICE'))
                  : job.kind === 'machine_audit'
                    ? Boolean(m.pendingAudit)
                    : m.state === 'PARTS_DONOR'),
        );
        if (!target) { resetTechToIdle(tech); return tech; }
        drainStamina(tech, TECH_TUNING.workStaminaDrainPerSec, dtSec);
        tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
        if (job.kind === 'machine_audit' && target.pendingAudit) {
          target.pendingAudit.progressSec = Math.min(
            target.pendingAudit.durationSec,
            target.pendingAudit.progressSec + dtSec,
          );
        }
        if (tech.actionRemainingSec > TECH_TUNING.timerEpsilonSec) return tech;
        if (job.kind === 'install') {
          completeMachineInstall(state, job.machineId);
          appendTechLog(state, tech, 'INSTALLED', `Installed ${job.machineId.toUpperCase()} (Coin Test req)`, 'ok', job.machineId);
        } else if (job.kind === 'remove') {
          completeMachineRemoval(state, job.machineId);
          appendTechLog(state, tech, 'REMOVED', `Removed ${job.machineId.toUpperCase()} to storage`, 'info', job.machineId);
        } else if (job.kind === 'hand_pay') completeHandPay(state, job.machineId, tech);
        else if (job.kind === 'coin_test') completeCoinTest(state, job.machineId, tech, rng);
        else if (job.kind === 'machine_audit') completeMachineAudit(state, job.machineId, tech);
        else {
          restoreDonorMachine(state, job.machineId);
          appendTechLog(state, tech, 'RESTORED', `Restored donor ${job.machineId.toUpperCase()}`, 'ok', job.machineId);
        }
        resetTechToIdle(tech);
        return tech;
      }

      const ctx = findTicketAndMachine(tech, state);
      if (!ctx || ctx.machine.state !== 'REPAIRING') {
        resetTechToIdle(tech);
        return tech;
      }
      drainStamina(tech, TECH_TUNING.workStaminaDrainPerSec, dtSec);
      tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
      if (tech.actionRemainingSec > TECH_TUNING.timerEpsilonSec) return tech;
      setTechActionTimer(tech, 0);

      const fault = FAULTS_BY_ID[ctx.ticket.faultId];
      if (fault.requiredPart !== null) {
        const part = fault.requiredPart;
        const partCost = PART_COSTS[part];
        const mastery = tech.knownFaults[fault.id] ?? 0;
        const mentor = getPairedMentor(state, tech);
        const tierMult = tech.role === 'green_tech'
          ? PROMOTION_TUNING.tierBreakMultipliers[getTechTier(tech) ?? '0']
          : 1;
        const pairMult = mentor ? HR_COMPLIANCE_TUNING.pairBreakageMultiplier : 1;
        const isJunior = tech.role === 'green_tech' && (getTechTier(tech) === '0' || getTechTier(tech) === 'I');
        const diagFirstMult =
          isJunior && isPolicyEffective(state, 'diagnosticFirst')
            ? POLICY_TUNING.diagnosticFirstBreakMult
            : 1;
        const breakChance =
          tech.role !== 'lead_tech' && tech.role !== 'bench_tech' && mastery < TECH_TUNING.maxMastery
            ? ((TECH_TUNING.maxMastery - mastery) / TECH_TUNING.maxMastery) *
              PARTS_TUNING.tuitionMaxBreakChance *
              tierMult *
              pairMult *
              diagFirstMult
            : 0;
        if (breakChance > 0 && rng() < breakChance) {
          tech.carriedPart = null;
          tech.partBreakCount = (tech.partBreakCount ?? 0) + 1;
          recordOpsMetric(state, 'misdiagnosisBreakages', 1);
          if (!isConsumablePart(part)) state.partsInventory[part].broken += 1;
          grantFaultMastery(tech, fault.id, PARTS_TUNING.tuitionXpBoost);
          if (tech.role === 'green_tech' && getTechTier(tech) === '0') {
            recordRookieShadowNeed(tech);
          } else {
            issueDiscipline(state, tech.id, 'Part breakage during repair');
          }
          ctx.machine.metrics = { ...ctx.machine.metrics, totalRepairCost: ctx.machine.metrics.totalRepairCost + partCost };
          appendMealEntry(ctx.machine, {
            timestampSec: state.elapsedSec, initials: getMealInitialsForTech(state, tech),
            role: tech.role, reason: 'PART_BREAK', faultId: fault.id, note: 'Tuition tax breakage',
          });
          appendTechLog(
            state,
            tech,
            'PART BREAK',
            `Broke ${part.replaceAll('_', ' ')} on ${ctx.machine.id.toUpperCase()} (-$${partCost})`,
            'error',
            ctx.machine.id,
          );
          appendStaffLog(state, {
            tech,
            kind: 'action',
            summary: `Broke ${part.replaceAll('_', ' ')} on ${ctx.machine.id.toUpperCase()}`,
            detail: `Tuition tax breakage (-$${partCost})`,
            machineId: ctx.machine.id,
            tags: ['action', 'repair', 'breakage', 'error'],
          });
          emitFloorEvent(state, ctx.machine.pos.x, ctx.machine.pos.y, 'TUITION TAX!', 'error');
          state.machines[ctx.machineIndex] = { ...ctx.machine, state: 'AWAITING_PART' };
          tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
          tech.state = 'WALKING_TO_PARTS';
          setTechActionTimer(tech, 0);
          return tech;
        }
        if (tech.carriedPart === part) tech.carriedPart = null;
        if (!isConsumablePart(part)) state.partsInventory[part].broken += 1;
        ctx.machine.metrics = { ...ctx.machine.metrics, totalRepairCost: ctx.machine.metrics.totalRepairCost + partCost };
      }
      if (fault.requiresGamingBoard) {
        appendMealEntry(ctx.machine, { timestampSec: state.elapsedSec, initials: 'GB', role: 'inspector', reason: 'RE_SEAL', faultId: fault.id });
        emitFloorEvent(state, ctx.machine.pos.x, ctx.machine.pos.y, 'RE-SEALED', 'repair');
        recordGamingSealCleared(state);
      }
      if (ctx.machine.metrics.rootCauseFlagged) {
        grantFaultMastery(tech, fault.id, MEAL_TUNING.rootCauseBonusXp);
        ctx.machine.metrics = {
          ...ctx.machine.metrics,
          rootCauseFlagged: false,
          flaggedFaultId: undefined,
          rootCauseShieldSec: MEAL_TUNING.rootCauseShieldDurationSec,
        };
        appendMealEntry(ctx.machine, {
          timestampSec: state.elapsedSec, initials: getMealInitialsForTech(state, tech),
          role: tech.role, reason: 'ROOT_CAUSE', faultId: fault.id, note: 'ROOT CAUSE RESOLVED',
        });
      }
      const pairedMentor = getPairedMentor(state, tech);
      if (pairedMentor) {
        grantFaultMastery(tech, fault.id, Math.round(TECH_TUNING.leadTeachXp * HR_COMPLIANCE_TUNING.pairXpBonusMultiplier));
        if ((tech.shadowRequiredRemaining ?? 0) > 0) {
          const burn = isPolicyEffective(state, 'autoPairTrainees') ? 2 : 1;
          tech.shadowRequiredRemaining = Math.max(0, (tech.shadowRequiredRemaining ?? 0) - burn);
        }
      }
      const rebootMachine = startReboot(ctx.machine);
      rebootMachine.lastAudited = undefined;
      if (fault.id === 'RAM_CLEAR_TILT') {
        rebootMachine.needsCoinTest = true;
        rebootMachine.coinTestReason = 'RAM_CLEAR';
        rebootMachine.coinTestOrigin = 'repair';
      } else if (!rebootMachine.needsCoinTest) {
        const flickerCoinChance = getPowerFlickerCoinTestChance(state);
        if (flickerCoinChance > 0 && rng() < flickerCoinChance) {
          rebootMachine.needsCoinTest = true;
          rebootMachine.coinTestReason = 'SECURE_SETTING';
          rebootMachine.coinTestOrigin = 'repair';
        }
      }
      state.machines[ctx.machineIndex] = rebootMachine;
      ctx.ticket.status = 'RESOLVED';
      tech.serviceCallsCompleted = (tech.serviceCallsCompleted ?? 0) + 1;
      recordOpsMetric(state, 'totalRepairs', 1);
      appendTechLog(
        state,
        tech,
        'REPAIRED',
        `Fixed ${fault.id} on ${ctx.machine.id.toUpperCase()}`,
        'ok',
        ctx.machine.id,
      );
      appendStaffLog(state, {
        tech,
        kind: 'action',
        summary: `Repaired ${fault.id} on ${ctx.machine.id.toUpperCase()}`,
        machineId: ctx.machine.id,
        tags: [
          'action',
          'repair',
          ctx.machine.metrics.rootCauseFlagged ? 'repeat_call' : 'clean',
        ],
      });
      if (ctx.ticket.escalatedByTechId && ctx.ticket.escalatedByTechId !== tech.id) {
        const trainee = state.techs.find((t) => t.id === ctx.ticket.escalatedByTechId);
        if (trainee) {
          grantFaultMastery(trainee, fault.id, TECH_TUNING.leadTeachXp);
          appendTechLog(state, trainee, 'TRAINED', `Learned ${fault.id} from ${tech.name}`, 'ok', ctx.machine.id);
          emitFloorEvent(state, ctx.machine.pos.x, ctx.machine.pos.y, 'TRAINED!', 'repair');
        }
      }
      if (tech.role === 'attendant' && state.elapsedSec - ctx.ticket.createdAtSec <= TECH_TUNING.tipQuickResolveSec) {
        grantTipBoost(tech, state);
      }
      resetTechToIdle(tech);
      return tech;
    }

    case 'RESTING': {
      if (tech.path.length > 0) {
        advanceAlongPath(tech, dtSec);
        return tech;
      }
      if (isOnBreakRoom(state.grid, tech.pos)) {
        const regen = TECH_TUNING.staminaRecoverPerSec * getBreakRoomRecoveryMultiplier(state);
        tech.stamina = Math.min(TECH_TUNING.maxStat, tech.stamina + regen * dtSec);
        if (tech.stamina >= TECH_TUNING.restExitStamina) {
          if (tech.override?.kind === 'FORCE_REST') tech.override = undefined;
          tech.state = 'IDLE';
        }
      } else {
        tech.path = findNearestTilePath(state.grid, tech.pos, 'break_room', false) ?? [];
      }
      return tech;
    }

    default: {
      const _exhaustive: never = tech.state;
      throw new Error(`Unhandled tech state: ${String(_exhaustive)}`);
    }
  }
}

export function completeManualDiagnosis(state: SimState, machineId: string): boolean {
  const machineIndex = state.machines.findIndex((m) => m.id === machineId && m.state === 'DIAGNOSING');
  if (machineIndex === -1) return false;
  const ticket = state.tickets.find(
    (t) => t.machineId === machineId && t.status !== 'RESOLVED' && t.needsEscalation === true,
  );
  if (!ticket) return false;

  const machine = state.machines[machineIndex];
  const fault = FAULTS_BY_ID[ticket.faultId];
  const traineeId = ticket.escalatedByTechId ?? ticket.assignedTechId;
  const trainee = traineeId !== null ? state.techs.find((t) => t.id === traineeId) : undefined;
  if (trainee) {
    grantFaultMastery(trainee, fault.id, TECH_TUNING.manualDiagXp);
    emitFloorEvent(state, machine.pos.x, machine.pos.y, 'TRAINED!', 'repair');
  }
  appendMealEntry(machine, {
    timestampSec: state.elapsedSec, initials: 'OP', role: 'player',
    reason: 'PLAYER_DIAG', faultId: fault.id, note: 'Manual floor check',
  });
  appendFloorLog(state, {
    category: 'cabinet',
    tone: 'ok',
    action: 'DIAG',
    detail: `Manual diagnosis completed on ${machine.id.toUpperCase()} (${fault.id})`,
    machineId: machine.id,
  });

  ticket.needsEscalation = false;
  let activeTech = ticket.assignedTechId !== null
    ? state.techs.find((t) => t.id === ticket.assignedTechId) ?? null
    : null;
  if (trainee && activeTech && activeTech.id !== trainee.id && activeTech.state === 'WALKING_TO_CABINET') {
    resetTechToIdle(activeTech);
    ticket.assignedTechId = trainee.id;
    activeTech = trainee;
  }

  const identifiedMachine = { ...machine, faultIdentified: true };
  if (fault.requiresGamingBoard && !identifiedMachine.inspectorCleared && state.inspector.status !== 'ON_SITE') {
    state.machines[machineIndex] = setAwaitingInspector(identifiedMachine);
    kickGuestFromMachine(state, machine.id, 'hard_tilt');
    ticket.status = 'OPEN';
    ticket.assignedTechId = null;
    emitFloorEvent(state, machine.pos.x, machine.pos.y, 'NEED BOARD', 'warn');
    if (activeTech) resetTechToIdle(activeTech);
    return true;
  }

  if (fault.requiredPart !== null && activeTech?.carriedPart !== fault.requiredPart) {
    state.machines[machineIndex] = setAwaitingPart(identifiedMachine);
    kickGuestFromMachine(state, machine.id, 'hard_tilt');
    if (activeTech) {
      activeTech.path = findNearestTilePath(state.grid, activeTech.pos, 'parts_cage', true) ?? [];
      activeTech.state = 'WALKING_TO_PARTS';
      setTechActionTimer(activeTech, 0);
    }
    return true;
  }

  const base = fault.requiredPart !== null ? setAwaitingPart(identifiedMachine) : identifiedMachine;
  const ready = fault.requiresGamingBoard ? { ...base, inspectorCleared: true } : base;
  state.machines[machineIndex] = startRepair(ready, activeTech?.id ?? 'manual');
  if (activeTech) {
    activeTech.state = 'REPAIRING';
    activeTech.path = [];
    setTechActionTimer(activeTech, getEffectiveRepairTime(fault, activeTech.speed));
  }
  return true;
}
