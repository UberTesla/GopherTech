import type { DisciplineIssuer, DisciplineLevel, SimState, SlotTech } from './types';
import { appendFineLog, appendFloorLog, appendTechLog } from './activityLog';
import { findCabinetInteractionTile } from './cabinets';
import { appendDisciplineEntry, disciplineLevelToAction } from './disciplineLog';
import { emitFloorEvent } from './floorActions';
import { recordManualIntervention } from './terrariumLoop';
import { appendMealEntry, getStaffInitials } from './meal';
import { releaseTechAssignments } from './overrides';
import { findPath } from './pathfinding';
import {
  GAMING_MOOD_TUNING,
  clampGamingMood,
  getGamingFineMultiplier,
  getGamingMood,
  isPolicyEffective,
} from './policyConfig';
import { getStaffFullName, getTechTier } from './progression';
import { isSupportRole } from './roomConfig';
import { isTechOnDuty, recordShiftMetric } from './shiftConfig';
import { appendStaffLog } from './staffLog';
import { roundPos } from './techHelpers';
import { clampReputation } from './worldSetup';

export const HR_COMPLIANCE_TUNING = {
  pairXpBonusMultiplier: 1.5,
  pairBreakageMultiplier: 0.4,
  rookieShadowCallsAdded: 2,
  maxDisciplineLevel: 3 as DisciplineLevel,
  freezePromoteDisciplineLevel: 2 as DisciplineLevel,
  coinTestDurationSec: 12,
  coinTestStaminaCost: 6,
  coinTestSkipFineCash: 750,
  coinTestSkipRepPenalty: 10,
} as const;

export const DISCIPLINE_LABELS: Readonly<Record<DisciplineLevel, string>> = {
  0: 'Clean',
  1: 'Verbal Coaching',
  2: 'Written Warning',
  3: 'PIP / Final Notice',
};

export function isMentorEligible(tech: SlotTech): boolean {
  return !tech.suspended && (tech.role === 'lead_tech' || (tech.role === 'green_tech' && getTechTier(tech) === 'II'));
}

export function isTraineeEligible(tech: SlotTech): boolean {
  if (tech.suspended || tech.role !== 'green_tech') return false;
  const tier = getTechTier(tech);
  return tier === '0' || tier === 'I';
}

export function unpairTech(state: SimState, techId: string): void {
  const tech = state.techs.find((t) => t.id === techId);
  const partnerId = tech?.pairedWithTechId;
  if (tech) tech.pairedWithTechId = undefined;
  let partnerName: string | undefined;
  if (partnerId) {
    const partner = state.techs.find((t) => t.id === partnerId);
    if (partner && partner.pairedWithTechId === techId) {
      partner.pairedWithTechId = undefined;
      partnerName = partner.name;
    }
  }
  if (tech && partnerName) {
    appendTechLog(state, tech, 'UNPAIRED', `Shadow pairing ended with ${partnerName}`, 'info');
  }
  for (const other of state.techs) {
    if (other.pairedWithTechId === techId) {
      other.pairedWithTechId = undefined;
    }
  }
}

export function pairTechs(
  state: SimState,
  traineeId: string,
  mentorId: string,
  viaPolicy = false,
): boolean {
  if (traineeId === mentorId) return false;
  const trainee = state.techs.find((t) => t.id === traineeId);
  const mentor = state.techs.find((t) => t.id === mentorId);
  if (!trainee || !mentor) return false;
  if (!isTraineeEligible(trainee) || !isMentorEligible(mentor)) return false;

  unpairTech(state, traineeId);
  unpairTech(state, mentorId);
  trainee.pairedWithTechId = mentorId;
  mentor.pairedWithTechId = traineeId;
  const sourceTag = viaPolicy ? 'policy' : 'manual';
  appendTechLog(state, trainee, 'PAIRED', `Shadowing mentor ${mentor.name}`, 'ok');
  appendTechLog(state, mentor, 'PAIRED', `Mentoring trainee ${trainee.name}`, 'ok');
  appendStaffLog(state, {
    tech: trainee,
    kind: 'action',
    summary: `Paired to shadow ${getStaffFullName(mentor)}`,
    tags: ['action', 'shadow', sourceTag],
  });
  appendStaffLog(state, {
    tech: mentor,
    kind: 'action',
    summary: `Assigned to mentor ${getStaffFullName(trainee)}`,
    tags: ['action', 'shadow', sourceTag],
  });
  emitFloorEvent(state, trainee.pos.x, trainee.pos.y, 'PAIRED!', 'repair');
  return true;
}

export function getPairedMentor(state: SimState, tech: SlotTech): SlotTech | null {
  if (!tech.pairedWithTechId) return null;
  const partner = state.techs.find((t) => t.id === tech.pairedWithTechId);
  if (!partner || !isMentorEligible(partner)) return null;
  return partner;
}

export function getMealInitialsForTech(state: SimState, tech: SlotTech): string {
  const base = getStaffInitials(tech);
  if (!tech.pairedWithTechId) return base;
  const partner = state.techs.find((t) => t.id === tech.pairedWithTechId);
  if (!partner || partner.suspended) return base;
  return `${base}+${getStaffInitials(partner)}`;
}

export function recordRookieShadowNeed(
  tech: SlotTech,
  count: number = HR_COMPLIANCE_TUNING.rookieShadowCallsAdded,
): number {
  const next = Math.max(0, (tech.shadowRequiredRemaining ?? 0) + count);
  tech.shadowRequiredRemaining = next;
  return next;
}

export const TERMINATION_DISPUTE_TUNING = {
  baseRiskByLevel: {
    0: 0.75,
    1: 0.45,
    2: 0.2,
    3: 0,
  } as Readonly<Record<DisciplineLevel, number>>,
  recentLogWindowSec: 600,
  recentLogReductionPerEntry: 0.08,
  maxRecentLogReduction: 0.24,
  minRiskBelowFinal: 0.05,
  baseSettlementCash: 1200,
  wageSettlementMultiplier: 20,
  reputationHit: 6,
} as const;

export interface TerminationDisputeRisk {
  readonly risk: number;
  readonly riskPct: number;
  readonly settlementCash: number;
}

export interface FireStaffResult {
  readonly fired: boolean;
  readonly disputed: boolean;
  readonly settlementCash: number;
  readonly repHit: number;
}

export function getTerminationDisputeRisk(
  state: Pick<SimState, 'elapsedSec' | 'disciplineLog'>,
  tech: Pick<SlotTech, 'id' | 'disciplineLevel' | 'wagePerHour'>,
): TerminationDisputeRisk {
  const level: DisciplineLevel = tech.disciplineLevel ?? 0;
  if (level >= 3) {
    return { risk: 0, riskPct: 0, settlementCash: 0 };
  }
  const baseRisk = TERMINATION_DISPUTE_TUNING.baseRiskByLevel[level];
  const recentLogs = (state.disciplineLog ?? []).filter(
    (e) =>
      e.staffId === tech.id &&
      state.elapsedSec - e.t <= TERMINATION_DISPUTE_TUNING.recentLogWindowSec &&
      e.action !== 'reinstate' &&
      e.action !== 'dispute',
  ).length;
  const reduction = Math.min(
    TERMINATION_DISPUTE_TUNING.maxRecentLogReduction,
    recentLogs * TERMINATION_DISPUTE_TUNING.recentLogReductionPerEntry,
  );
  const risk = Math.max(TERMINATION_DISPUTE_TUNING.minRiskBelowFinal, baseRisk - reduction);
  const settlementCash = Math.round(
    TERMINATION_DISPUTE_TUNING.baseSettlementCash +
      tech.wagePerHour * TERMINATION_DISPUTE_TUNING.wageSettlementMultiplier,
  );
  return {
    risk,
    riskPct: Math.round(risk * 100),
    settlementCash,
  };
}

export function fireStaff(
  state: SimState,
  techId: string,
  rng: () => number = Math.random,
): FireStaffResult {
  if (state.techs.length <= 1) {
    return { fired: false, disputed: false, settlementCash: 0, repHit: 0 };
  }
  const idx = state.techs.findIndex((t) => t.id === techId);
  if (idx === -1) {
    return { fired: false, disputed: false, settlementCash: 0, repHit: 0 };
  }

  const tech = state.techs[idx];
  const disputeInfo = getTerminationDisputeRisk(state, tech);
  const fullName = getStaffFullName(tech);
  const levelAfter: DisciplineLevel = tech.disciplineLevel ?? 0;

  unpairTech(state, techId);
  state.techs.splice(idx, 1);
  releaseTechAssignments(state, tech);
  appendTechLog(state, tech, 'DISMISSED', 'Removed from floor roster', 'warn');
  appendStaffLog(state, {
    tech,
    kind: 'discipline',
    summary: `Terminated from floor roster (L${levelAfter} on file)`,
    tags: ['discipline', 'terminated', 'manual'],
  });

  if (disputeInfo.risk > 0 && rng() < disputeInfo.risk) {
    const settlementCash = disputeInfo.settlementCash;
    const repHit = TERMINATION_DISPUTE_TUNING.reputationHit;
    state.cash -= settlementCash;
    state.reputation = clampReputation(state.reputation - repHit);
    appendDisciplineEntry(state, {
      tech,
      action: 'dispute',
      reason: `Wrongful termination dispute (L${levelAfter} on file) — settlement -$${settlementCash}, Rep -${repHit}`,
      issuedBy: 'hr_dispute',
      levelAfter,
    });
    appendFloorLog(state, {
      category: 'staff',
      tone: 'error',
      action: 'HR DISPUTE',
      detail: `${fullName} filed wrongful termination dispute (-$${settlementCash}, Rep -${repHit})`,
      subjectId: tech.id,
    });
    emitFloorEvent(state, tech.pos.x, tech.pos.y, `DISPUTE -$${settlementCash}`, 'error');
    return { fired: true, disputed: true, settlementCash, repHit };
  }

  emitFloorEvent(state, tech.pos.x, tech.pos.y, 'DISMISSED', 'warn');
  return { fired: true, disputed: false, settlementCash: 0, repHit: 0 };
}

export function issueDiscipline(
  state: SimState,
  techId: string,
  reason: string,
  issuedBy: DisciplineIssuer = 'policy',
): DisciplineLevel | null {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech) return null;

  // Rookie Protection: Tech 0 gets mandatory shadowing instead of write-ups
  if (tech.role === 'green_tech' && getTechTier(tech) === '0') {
    const req = recordRookieShadowNeed(tech);
    appendDisciplineEntry(state, {
      tech,
      action: 'coaching',
      reason: `${reason} (shadow req: ${req})`,
      issuedBy,
      levelAfter: 0,
    });
    appendTechLog(state, tech, 'SHADOW', `${reason} (shadow req: ${req})`, 'warn');
    emitFloorEvent(state, tech.pos.x, tech.pos.y, 'NEEDS SHADOW', 'warn');
    return 0;
  }

  const current = tech.disciplineLevel ?? 0;
  const next = Math.min(HR_COMPLIANCE_TUNING.maxDisciplineLevel, current + 1) as DisciplineLevel;
  tech.disciplineLevel = next;
  if (!Array.isArray(tech.disciplineHistory)) tech.disciplineHistory = [];
  tech.disciplineHistory.push({
    level: (next === 0 ? 1 : next) as 1 | 2 | 3,
    reason,
    timestampSec: state.elapsedSec,
  });
  appendDisciplineEntry(state, {
    tech,
    action: disciplineLevelToAction(next),
    reason,
    issuedBy,
    levelAfter: next,
  });
  appendTechLog(state, tech, 'DISCIPLINE', `L${next} ${DISCIPLINE_LABELS[next]}: ${reason}`, 'error');
  emitFloorEvent(state, tech.pos.x, tech.pos.y, 'DISCIPLINE!', 'warn');
  return next;
}

export function clearDisciplineStep(
  state: SimState,
  techId: string,
  issuedBy: DisciplineIssuer = 'manual',
): DisciplineLevel | null {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech) return null;
  const current = tech.disciplineLevel ?? 0;
  if (current <= 0) return 0;
  const next = (current - 1) as DisciplineLevel;
  tech.disciplineLevel = next;
  const reason = `Cleared discipline to L${next} (${DISCIPLINE_LABELS[next]})`;
  appendDisciplineEntry(state, {
    tech,
    action: 'coaching',
    reason,
    issuedBy,
    levelAfter: next,
    tags: ['cleared'],
  });
  appendTechLog(state, tech, 'COACHED', reason, 'ok');
  emitFloorEvent(state, tech.pos.x, tech.pos.y, 'COACHED', 'repair');
  return next;
}

export function suspendStaff(
  state: SimState,
  techId: string,
  reason = 'Suspended',
  issuedBy: DisciplineIssuer = 'manual',
): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech || tech.suspended) return false;

  releaseTechAssignments(state, tech);
  unpairTech(state, techId);
  tech.override = undefined;
  tech.state = 'IDLE';
  tech.suspended = true;
  tech.suspendedReason = reason;
  appendDisciplineEntry(state, {
    tech,
    action: 'suspend',
    reason,
    issuedBy,
    levelAfter: tech.disciplineLevel ?? 0,
  });
  appendTechLog(state, tech, 'SUSPENDED', reason, 'warn');
  emitFloorEvent(state, tech.pos.x, tech.pos.y, 'SUSPENDED', 'warn');
  return true;
}

export function reinstateStaff(
  state: SimState,
  techId: string,
  issuedBy: DisciplineIssuer = 'manual',
): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech || !tech.suspended) return false;

  tech.suspended = false;
  tech.suspendedReason = undefined;
  tech.state = 'IDLE';
  appendDisciplineEntry(state, {
    tech,
    action: 'reinstate',
    reason: 'Returned to active roster',
    issuedBy,
    levelAfter: tech.disciplineLevel ?? 0,
  });
  appendTechLog(state, tech, 'REINSTATED', 'Returned to active roster', 'ok');
  emitFloorEvent(state, tech.pos.x, tech.pos.y, 'REINSTATED', 'repair');
  return true;
}

export function runCoinTest(
  state: SimState,
  machineId: string,
  techId?: string,
  opts?: { fromSweep?: boolean },
): boolean {
  const idx = state.machines.findIndex(
    (m) => m.id === machineId && m.needsCoinTest === true && !m.pendingInstall && !m.pendingRemoval,
  );
  if (idx === -1) return false;
  if (!opts?.fromSweep) {
    recordManualIntervention(state, 'Manual coin test dispatch');
  }
  const machine = state.machines[idx];
  if (machine.coinTestQueued && techId === undefined) return false;

  const canClearOosTag =
    machine.state === 'OUT_OF_SERVICE' &&
    (machine.oosReason === 'coin_test' ||
      machine.oosReason === 'audit' ||
      machine.oosReason === 'fine' ||
      machine.oosReason === 'GAMING_SHUTDOWN') &&
    machine.activeFaultId === null &&
    machine.missingPart === undefined &&
    !machine.denomGamingSealRequired &&
    !machine.diagnosticCase?.disputedJackpot;

  const updated = {
    ...machine,
    coinTestQueued: true,
    ...(canClearOosTag
      ? {
          state: 'IDLE' as const,
          oosReason: undefined,
          oosDetail: undefined,
        }
      : {}),
    coinTestOrigin:
      machine.coinTestOrigin ??
      (machine.coinTestReason === 'AUDIT'
        ? ('audit' as const)
        : machine.coinTestReason === 'FINE'
          ? ('fine' as const)
          : machine.coinTestReason === 'SECURE_SETTING' || machine.coinTestReason === 'CONVERSION'
            ? ('config' as const)
            : machine.coinTestReason === 'RAM_CLEAR' || machine.coinTestReason === 'CPU_SWAP'
              ? ('repair' as const)
              : ('manual' as const)),
  };
  state.machines[idx] = updated;

  if (techId !== undefined && (updated.state === 'IDLE' || updated.state === 'OUT_OF_SERVICE')) {
    const tech = state.techs.find(
      (t) =>
        t.id === techId &&
        isTechOnDuty(state, t) &&
        t.role !== 'attendant' &&
        !isSupportRole(t.role) &&
        (!updated.requiresSeniorCoinTest ||
          t.role === 'lead_tech' ||
          (t.role === 'green_tech' && getTechTier(t) === 'II')),
    );
    if (tech) {
      const techTile = roundPos(tech.pos);
      const adj = findCabinetInteractionTile(state.grid, techTile, updated);
      if (adj !== null) {
        const path = findPath(state.grid, techTile, adj);
        if (path.length > 0 || (techTile.x === adj.x && techTile.y === adj.y)) {
          releaseTechAssignments(state, tech);
          if (updated.assignedTechId !== null && updated.assignedTechId !== tech.id) {
            const other = state.techs.find((t) => t.id === updated.assignedTechId);
            if (other && other.floorJob?.machineId === machineId && other.floorJob.kind === 'coin_test') {
              releaseTechAssignments(state, other);
              other.state = 'IDLE';
            }
          }
          updated.assignedTechId = tech.id;
          tech.floorJob = { machineId, kind: 'coin_test' };
          tech.path = path;
          tech.actionRemainingSec = 0;
          tech.state = 'WALKING_TO_CABINET';
          tech.override = { kind: 'ASSIGN_MACHINE', targetMachineId: machineId };
        }
      }
    }
  }

  emitFloorEvent(state, updated.pos.x, updated.pos.y, 'COIN TEST QUEUED', 'warn');
  return true;
}

export function forceReopenWithoutCoinTest(
  state: SimState,
  machineId: string,
  techId?: string,
): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId && m.needsCoinTest === true);
  if (idx === -1) return false;
  const machine = state.machines[idx];

  if (isPolicyEffective(state, 'strictCoinTest')) {
    emitFloorEvent(state, machine.pos.x, machine.pos.y, 'STRICT COIN TEST', 'warn');
    return false;
  }

  for (const tech of state.techs) {
    if (tech.floorJob?.machineId === machineId && tech.floorJob.kind === 'coin_test') {
      releaseTechAssignments(state, tech);
      tech.state = 'IDLE';
    }
  }

  const fineMult = getGamingFineMultiplier(state);
  const cashFine = Math.round(HR_COMPLIANCE_TUNING.coinTestSkipFineCash * fineMult);
  state.cash -= cashFine;
  state.reputation = clampReputation(state.reputation - HR_COMPLIANCE_TUNING.coinTestSkipRepPenalty);
  recordShiftMetric(state, 'gamingFines', cashFine);
  state.gamingMood = clampGamingMood(getGamingMood(state) - GAMING_MOOD_TUNING.violationMoodDrop.moderate);

  const nextMachine = {
    ...machine,
    needsCoinTest: false,
    coinTestQueued: false,
    coinTestReason: undefined,
    oosReason: undefined,
    oosDetail: undefined,
    assignedTechId: null,
    state: 'IDLE' as const,
    mealLog: [...(machine.mealLog ?? [])],
  };
  appendMealEntry(nextMachine, {
    timestampSec: state.elapsedSec,
    initials: 'GB',
    role: 'inspector',
    authorRole: 'inspector',
    reason: 'GAMING_VIOLATION',
    note: `Reopened without Coin Test (-$${cashFine})`,
  });
  state.machines[idx] = nextMachine;

  if (techId !== undefined) {
    issueDiscipline(state, techId, 'Skipped mandatory Coin Test', 'gaming');
  }
  appendFineLog(state, {
    tier: 'MODERATE',
    cashFine,
    repHit: HR_COMPLIANCE_TUNING.coinTestSkipRepPenalty,
    reason: 'Reopened without Coin Test',
    multiplier: fineMult,
    machineId: nextMachine.id,
    ...(techId !== undefined ? { techId } : {}),
  });
  emitFloorEvent(state, nextMachine.pos.x, nextMachine.pos.y, 'GAMING VIOLATION!', 'error');
  return true;
}
