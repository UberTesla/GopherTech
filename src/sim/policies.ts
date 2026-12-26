import type {
  FloorPolicies,
  GamingFineTier,
  PolicyKey,
  SimState,
  SlotTech,
} from './types';
import { appendFineLog, appendFloorLog, appendTechLog } from './activityLog';
import { appendAuditReport } from './auditLog';
import { findCabinetInteractionTile } from './cabinets';
import { hasRemainingServiceBlocker, isFineOosReason } from './coinTest';
import { appendDisciplineEntry } from './disciplineLog';
import { FAULTS_BY_ID } from './faults';
import { emitPaLine } from './flavor';
import { emitFloorEvent } from './floorActions';
import { recordTerrariumAudit, recordTerrariumFine } from './terrariumLoop';
import { getEffectiveGraceTimerMultiplier } from './floorEventConfig';
import {
  PATRON_TIER_CONFIG,
  getPatronHappiness,
  getPatronTier,
  kickGuestFromMachine,
  offerPlayersClub,
} from './guests';
import {
  getPairedMentor,
  isMentorEligible,
  isTraineeEligible,
  issueDiscipline,
  pairTechs,
  runCoinTest,
} from './hrCompliance';
import { appendMealEntry, getStaffInitials } from './meal';
import { assignTechToMachine, releaseTechAssignments, setMachineOos } from './overrides';
import { findPath, manhattanDistance } from './pathfinding';
import { findEntranceTile } from './patron';
import { isTechOnDuty, recordShiftMetric } from './shiftConfig';
import { appendStaffLog } from './staffLog';
import {
  AUDIT_TUNING,
  GAMING_MOOD_TUNING,
  POLICY_TUNING,
  clampGamingMood,
  getConfiguredPolicies,
  getGamingFineMultiplier,
  getGamingMood,
  getPolicyBandwidthSnapshot,
  isPolicyEffective,
} from './policyConfig';
import type { PolicyBandwidthSnapshot } from './policyConfig';
import { getTaskPriority } from './priorities';
import { getPromotionEligibility, getStaffFullName, getTechTier, promoteStaff } from './progression';
import { clampReputation } from './worldSetup';

export function setFloorPolicy<K extends PolicyKey>(
  state: SimState,
  key: K,
  value: FloorPolicies[K],
): PolicyBandwidthSnapshot {
  const next: FloorPolicies = { ...getConfiguredPolicies(state), [key]: value };
  state.policies = next;
  if (key === 'autoRestockMode') {
    state.autoRestockEnabled = value !== 'off';
  }
  const snap = getPolicyBandwidthSnapshot(state);
  appendFloorLog(state, {
    category: 'system',
    tone: snap.overBandwidth ? 'warn' : 'info',
    action: 'POLICY',
    detail: `${key} → ${String(value)} (Bandwidth ${snap.activeCost}/${snap.capacity}${snap.overBandwidth ? ', over cap!' : ''})`,
  });
  return snap;
}

export function adjustGamingMood(state: SimState, delta: number, reason?: string): number {
  const next = clampGamingMood(getGamingMood(state) + delta);
  state.gamingMood = next;
  if (reason) {
    appendFloorLog(state, {
      category: 'gaming',
      tone: delta < 0 ? 'warn' : 'ok',
      action: 'GAMING REP',
      detail: `${reason} (${delta >= 0 ? '+' : ''}${Math.round(delta)} → ${Math.round(next)})`,
    });
  }
  return next;
}

export function applyGamingFine(
  state: SimState,
  tier: GamingFineTier,
  reason: string,
  machineId?: string,
  techId?: string,
  options?: { logOnlyTechId?: string },
): { tier: GamingFineTier; cashFine: number; repHit: number } {
  const onSite = state.inspector.status === 'ON_SITE';
  const effectiveTier: GamingFineTier =
    onSite && (state.inspector.violationsThisVisit ?? 0) >= 1 && tier !== 'major'
      ? 'major'
      : tier;
  const mult = getGamingFineMultiplier(state);
  const spec = GAMING_MOOD_TUNING.fines[effectiveTier];
  const cashFine = Math.round(spec.cash * mult);
  const repHit = spec.rep;

  state.cash -= cashFine;
  state.reputation = clampReputation(state.reputation - repHit);
  recordShiftMetric(state, 'gamingFines', cashFine);
  recordTerrariumFine(state);
  emitPaLine(state, 'shady', { priority: 'high' });
  if (onSite) {
    state.inspector.violationsThisVisit = (state.inspector.violationsThisVisit ?? 0) + 1;
  }
  adjustGamingMood(
    state,
    -GAMING_MOOD_TUNING.violationMoodDrop[effectiveTier],
    `${effectiveTier.toUpperCase()} violation: ${reason}`,
  );

  const entrance = findEntranceTile(state.grid);
  let fx = entrance.x;
  let fy = entrance.y;
  if (machineId) {
    const idx = state.machines.findIndex((m) => m.id === machineId);
    if (idx !== -1) {
      const m = state.machines[idx];
      fx = m.pos.x;
      fy = m.pos.y;
      appendMealEntry(m, {
        timestampSec: state.elapsedSec,
        initials: 'GB',
        role: 'inspector',
        authorRole: 'inspector',
        reason: 'GAMING_FINE',
        note: `${effectiveTier.toUpperCase()} fine -$${cashFine}: ${reason}`,
      });
      if (effectiveTier === 'major') {
        setMachineOos(state, machineId, 'fine', undefined, `Major Gaming fine: ${reason}`);
      }
    }
  }
  if (techId) {
    issueDiscipline(state, techId, reason, 'gaming');
  }

  appendFineLog(state, {
    tier: effectiveTier.toUpperCase(),
    cashFine,
    repHit,
    reason,
    multiplier: mult,
    ...(machineId ? { machineId } : {}),
    ...((techId ?? options?.logOnlyTechId) ? { techId: techId ?? options?.logOnlyTechId } : {}),
  });
  emitFloorEvent(state, fx, fy, `FINE -$${cashFine}`, 'error');
  return { tier: effectiveTier, cashFine, repHit };
}

export function runGamingAuditChecks(state: SimState): number {
  let violations = 0;
  let finesTotal = 0;
  const findings: string[] = [];
  const repBefore = getGamingMood(state);
  const isSurprise = Boolean(state.inspector.isSurpriseAudit);

  for (const m of state.machines) {
    let machineViolations = 0;
    const mealLog = m.mealLog ?? [];
    const verifiedClean =
      m.lastAudited?.status === 'verified' &&
      !m.needsCoinTest &&
      !mealLog.some((e) => e.missedSignOff && !e.auditResolved);
    if (!verifiedClean) {
      for (const entry of mealLog) {
        if (entry.missedSignOff && !entry.auditResolved) {
          entry.auditResolved = true;
          const primaryInitials = entry.initials.split('+')[0];
          const offender = state.techs.find((t) => getStaffInitials(t) === primaryInitials);
          const fine = applyGamingFine(
            state,
            'minor',
            'Missing MEAL sign-off found during Gaming audit',
            m.id,
            undefined,
            offender ? { logOnlyTechId: offender.id } : undefined,
          );
          finesTotal += fine.cashFine;
          findings.push(`${m.id.toUpperCase()}: Missing MEAL sign-off (-$${fine.cashFine})`);
          violations += 1;
          machineViolations += 1;
        }
      }
      if (m.needsCoinTest && m.state === 'IN_USE') {
        const fine = applyGamingFine(state, 'moderate', 'Cabinet in play with uncleared NEEDS_COIN_TEST', m.id);
        finesTotal += fine.cashFine;
        findings.push(`${m.id.toUpperCase()}: In play with uncleared Coin Test (-$${fine.cashFine})`);
        violations += 1;
        machineViolations += 1;
      }
    }
    if (isSurprise && machineViolations === 0 && !m.pendingInstall && !m.pendingRemoval) {
      appendMealEntry(m, {
        timestampSec: state.elapsedSec,
        initials: 'GB',
        role: 'inspector',
        authorRole: 'inspector',
        reason: 'GAMING_AUDIT',
        note: 'Surprise audit: CLEAN',
      });
    }
  }

  if (isSurprise || violations > 0) {
    appendAuditReport(state, {
      kind: isSurprise ? 'gaming_surprise' : 'gaming_visit',
      auditorName: 'Gaming Inspector',
      auditorInitials: 'GB',
      passed: violations === 0,
      mealFlagsFixed: 0,
      coinTestsQueued: 0,
      sealsStaged: 0,
      violationsFound: violations,
      finesTotal,
      gamingRepDelta: Math.round(getGamingMood(state) - repBefore),
      summary:
        violations === 0
          ? 'All cabinets passed Gaming inspection cleanly.'
          : `${violations} violation(s) found · $${finesTotal.toLocaleString()} in fines.`,
      findings:
        findings.length > 0 ? findings : ['All cabinets passed Gaming inspection cleanly.'],
    });
  }
  return violations;
}

export function triggerSurpriseGamingAudit(state: SimState): boolean {
  if (state.inspector.status === 'ON_SITE') return false;
  const entrance = findEntranceTile(state.grid);
  const mood = getGamingMood(state);
  const baseGrace =
    mood < GAMING_MOOD_TUNING.neutralThreshold
      ? GAMING_MOOD_TUNING.graceTimerAnnoyedSec
      : GAMING_MOOD_TUNING.graceTimerBaseSec;
  const grace = Math.max(5, Math.round(baseGrace * getEffectiveGraceTimerMultiplier(state)));

  state.inspector.status = 'ON_SITE';
  state.inspector.visitType = 'STANDARD';
  state.inspector.etaSec = 0;
  state.inspector.totalEtaSec = 0;
  state.inspector.onSiteRemainingSec = GAMING_MOOD_TUNING.surpriseAuditDurationSec;
  state.inspector.onSiteTotalSec = GAMING_MOOD_TUNING.surpriseAuditDurationSec;
  state.inspector.x = entrance.x;
  state.inspector.y = entrance.y;
  state.inspector.isSurpriseAudit = true;
  state.inspector.graceRemainingSec = grace;
  state.inspector.graceViolationIssued = false;
  state.inspector.sealedClearedThisVisit = 0;
  state.inspector.violationsThisVisit = 0;
  state.inspector.auditChecked = true;
  state.lastGamingVisitSec = state.elapsedSec;

  appendFloorLog(state, {
    category: 'gaming',
    tone: 'error',
    action: 'SURPRISE AUDIT',
    detail: `Unannounced Gaming inspector arrived (${GAMING_MOOD_TUNING.surpriseAuditDurationSec}s)`,
  });
  emitFloorEvent(state, entrance.x, entrance.y, 'SURPRISE AUDIT!', 'error');
  runGamingAuditChecks(state);
  return true;
}

export function recordGamingSealCleared(state: SimState): void {
  if (state.inspector.status !== 'ON_SITE') return;
  state.inspector.sealedClearedThisVisit = (state.inspector.sealedClearedThisVisit ?? 0) + 1;
}

export function runPayForSkillsCheck(state: SimState): number {
  if (!isPolicyEffective(state, 'payForSkills')) return 0;
  let promoted = 0;
  for (const tech of state.techs) {
    if (!isTechOnDuty(state, tech) || tech.role !== 'green_tech') continue;
    let tier = getTechTier(tech);
    while ((tier === '0' || tier === 'I') && getPromotionEligibility(tech).eligible) {
      if (!promoteStaff(state, tech.id, undefined, true)) break;
      promoted += 1;
      tier = getTechTier(tech);
    }
  }
  return promoted;
}

export function runGamingPriorityCheck(state: SimState): boolean {
  if (state.inspector.status !== 'ON_SITE') return false;
  if (!isPolicyEffective(state, 'gamingPriority')) return false;

  const isSenior = (t: SlotTech): boolean =>
    isTechOnDuty(state, t) && (t.role === 'lead_tech' || (t.role === 'green_tech' && getTechTier(t) === 'II'));

  const sealedCab = state.machines.find((m) => {
    const needsSeal =
      m.state === 'AWAITING_INSPECTOR' ||
      (m.state === 'OUT_OF_SERVICE' && (m.oosReason === 'AWAITING_BOARD' || m.oosReason === 'gaming')) ||
      ((m.state === 'FAULTED' || m.state === 'DIAGNOSING') &&
        m.activeFaultId !== null &&
        Boolean(FAULTS_BY_ID[m.activeFaultId].requiresGamingBoard));
    if (!needsSeal) return false;
    const assigned = m.assignedTechId
      ? state.techs.find((t) => t.id === m.assignedTechId)
      : undefined;
    return !assigned || !isSenior(assigned);
  });
  if (!sealedCab) return false;

  const candidates = state.techs
    .filter((t) => {
      if (!isSenior(t)) return false;
      if (t.floorJob?.kind === 'internal_audit') return false;
      if (t.state === 'RESTING' && t.stamina < 25) return false;
      if (t.override?.kind === 'ASSIGN_MACHINE' && t.override.targetMachineId === sealedCab.id) {
        return false;
      }
      if (t.assignedTicketId) {
        const ticket = state.tickets.find((tk) => tk.id === t.assignedTicketId);
        if (ticket && FAULTS_BY_ID[ticket.faultId].requiresGamingBoard) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const rankA = a.role === 'lead_tech' ? 2 : 1;
      const rankB = b.role === 'lead_tech' ? 2 : 1;
      if (rankA !== rankB) return rankB - rankA;
      return (a.state === 'IDLE' ? 0 : 1) - (b.state === 'IDLE' ? 0 : 1);
    });

  const best = candidates[0];
  if (!best) return false;
  if (!assignTechToMachine(state, best.id, sealedCab.id)) return false;
  appendStaffLog(state, {
    tech: best,
    kind: 'action',
    summary: `Escorting Gaming on ${sealedCab.id.toUpperCase()}`,
    machineId: sealedCab.id,
    tags: ['action', 'gaming', 'gaming_board', 'policy'],
  });
  appendTechLog(state, best, 'GAMING ESCORT', `Pulled to escort Gaming on ${sealedCab.id.toUpperCase()}`, 'warn', sealedCab.id);
  return true;
}

export function runInternalAudit(state: SimState, techId?: string): boolean {
  if (state.techs.some((t) => t.floorJob?.kind === 'internal_audit')) return false;
  const isAuditor = (t: SlotTech): boolean =>
    isTechOnDuty(state, t) && (t.role === 'lead_tech' || (t.role === 'green_tech' && getTechTier(t) === 'II'));

  let auditor: SlotTech | undefined;
  if (techId) {
    const exact = state.techs.find((t) => t.id === techId);
    if (!exact || !isAuditor(exact)) return false;
    auditor = exact;
  } else {
    auditor = state.techs
      .filter((t) => {
        if (!isAuditor(t)) return false;
        if (t.assignedTicketId) {
          const tk = state.tickets.find((x) => x.id === t.assignedTicketId);
          if (tk && FAULTS_BY_ID[tk.faultId].requiresGamingBoard) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rankA = a.role === 'lead_tech' ? 2 : 1;
        const rankB = b.role === 'lead_tech' ? 2 : 1;
        if (rankA !== rankB) return rankB - rankA;
        return (a.state === 'IDLE' ? 0 : 1) - (b.state === 'IDLE' ? 0 : 1);
      })[0];
  }
  if (!auditor) return false;

  releaseTechAssignments(state, auditor);
  auditor.floorJob = { machineId: '', kind: 'internal_audit' };
  auditor.state = 'REPAIRING';
  auditor.path = [];
  auditor.actionRemainingSec = AUDIT_TUNING.durationSec;
  auditor.actionTotalSec = AUDIT_TUNING.durationSec;
  appendTechLog(state, auditor, 'INTERNAL AUDIT', `Started floor compliance audit (${AUDIT_TUNING.durationSec}s)`, 'info');
  emitFloorEvent(state, auditor.pos.x, auditor.pos.y, 'INTERNAL AUDIT', 'warn');
  return true;
}

export function completeInternalAudit(
  state: SimState,
  tech: SlotTech,
): {
  mealFixed: number;
  coinTestsQueued: number;
  sealsStaged: number;
  escalatedToCoinTest: number;
  fineOosEscalated: number;
} {
  let mealFixed = 0;
  let coinTestsQueued = 0;
  let sealsStaged = 0;
  recordTerrariumAudit(state);
  let escalatedToCoinTest = 0;
  let fineOosEscalated = 0;
  const findings: string[] = [];
  const initials = getStaffInitials(tech);

  for (let i = 0; i < state.machines.length; i += 1) {
    let m = state.machines[i];
    if (m.pendingInstall || m.pendingRemoval) continue;

    let cabFixed = 0;
    for (const entry of m.mealLog ?? []) {
      if (entry.missedSignOff) {
        entry.missedSignOff = false;
        entry.auditResolved = true;
        mealFixed += 1;
        cabFixed += 1;
        const primaryInitials = entry.initials.split('+')[0];
        const signer =
          state.techs.find((t) => getStaffInitials(t) === primaryInitials) ?? tech;
        appendDisciplineEntry(state, {
          tech: signer,
          action: 'coaching',
          reason: `Internal audit cleared MEAL sign-off flag on ${m.id.toUpperCase()}`,
          issuedBy: 'internal_audit',
          levelAfter: signer.disciplineLevel ?? 0,
        });
      }
    }
    if (cabFixed > 0) {
      appendMealEntry(m, {
        timestampSec: state.elapsedSec,
        initials,
        role: tech.role,
        authorRole: 'green_tech',
        reason: 'INTERNAL_AUDIT',
        note: `Self-audit cleared ${cabFixed} MEAL flag(s); escalated to Coin Test`,
      });
    }

    const wasFineOos = m.state === 'OUT_OF_SERVICE' && isFineOosReason(m.oosReason);
    const affectedByAudit = cabFixed > 0;

    if (wasFineOos || affectedByAudit) {
      if (m.patronId !== null || m.state === 'IN_USE') {
        kickGuestFromMachine(state, m.id, 'hard_tilt');
        m = state.machines[i];
      }
      const blocked = hasRemainingServiceBlocker(m);
      const canClearToCoinTest =
        !blocked && (m.state === 'IDLE' || m.state === 'OUT_OF_SERVICE');
      const nextOrigin = wasFineOos ? ('fine' as const) : ('audit' as const);
      const nextReason = wasFineOos ? ('FINE' as const) : ('AUDIT' as const);

      const resolvedFineBlockedState =
        m.missingPart !== undefined
          ? ('PARTS_DONOR' as const)
          : m.activeFaultId !== null && FAULTS_BY_ID[m.activeFaultId].requiresGamingBoard
            ? ('AWAITING_INSPECTOR' as const)
            : m.activeFaultId !== null
              ? ('FAULTED' as const)
              : m.state;

      state.machines[i] = {
        ...m,
        needsCoinTest: true,
        coinTestQueued: false,
        coinTestOrigin: nextOrigin,
        coinTestReason: nextReason,
        ...(canClearToCoinTest
          ? {
              state: 'IDLE' as const,
              oosReason: undefined,
              oosDetail: undefined,
            }
          : wasFineOos
            ? {
                state: resolvedFineBlockedState,
                ...(m.oosReason === 'AWAITING_BOARD'
                  ? {}
                  : { oosReason: undefined, oosDetail: undefined }),
              }
            : {}),
      };
      m = state.machines[i];
      escalatedToCoinTest += 1;
      if (wasFineOos) fineOosEscalated += 1;

      if (wasFineOos && cabFixed > 0) {
        findings.push(`Cleared ${cabFixed} MEAL flag(s) & escalated fine-OOS ${m.id.toUpperCase()} to Coin Test`);
      } else if (wasFineOos) {
        findings.push(`Escalated fine-OOS ${m.id.toUpperCase()} to Coin Test`);
      } else {
        findings.push(`Cleared ${cabFixed} MEAL flag(s) & escalated ${m.id.toUpperCase()} to Coin Test`);
      }
    } else if (
      m.needsCoinTest &&
      !m.coinTestQueued &&
      (m.state === 'IDLE' || m.state === 'OUT_OF_SERVICE')
    ) {
      m.coinTestQueued = true;
      coinTestsQueued += 1;
      findings.push(`Queued Coin Test on ${m.id.toUpperCase()}`);
    }

    if (m.state === 'AWAITING_INSPECTOR' && state.inspector.status !== 'ON_SITE') {
      if (setMachineOos(state, m.id, 'AWAITING_BOARD', tech, 'Staged by internal audit for Gaming seal visit')) {
        sealsStaged += 1;
        findings.push(`Staged ${m.id.toUpperCase()} OOS — AWAITING GAMING`);
      }
    }
  }

  tech.stamina = Math.max(0, tech.stamina - AUDIT_TUNING.staminaCost);
  adjustGamingMood(state, AUDIT_TUNING.cleanAuditMoodBonus, 'Clean internal audit buffer');
  const summary =
    mealFixed === 0 && coinTestsQueued === 0 && sealsStaged === 0 && escalatedToCoinTest === 0
      ? 'Clean internal pass — no compliance issues found.'
      : `Fixed ${mealFixed} MEAL, escalated ${escalatedToCoinTest} to Coin Test${fineOosEscalated > 0 ? ` (${fineOosEscalated} fine-OOS)` : ''}, queued ${coinTestsQueued}, staged ${sealsStaged} seal job(s)`;
  appendAuditReport(state, {
    kind: 'internal',
    auditorName: getStaffFullName(tech),
    auditorInitials: initials,
    passed: mealFixed === 0 && coinTestsQueued === 0 && escalatedToCoinTest === 0,
    mealFlagsFixed: mealFixed,
    coinTestsQueued,
    sealsStaged,
    escalatedToCoinTest,
    fineOosEscalated,
    violationsFound: mealFixed + coinTestsQueued + fineOosEscalated,
    finesTotal: 0,
    gamingRepDelta: AUDIT_TUNING.cleanAuditMoodBonus,
    summary,
    findings:
      findings.length > 0 ? findings : ['All cabinets passed internal compliance checks cleanly.'],
  });
  appendTechLog(state, tech, 'AUDIT DONE', summary, 'ok');
  appendStaffLog(state, {
    tech,
    kind: 'action',
    summary: `Internal audit: ${summary}`,
    tags: [
      'action',
      'audit',
      'internal_audit',
      ...(mealFixed === 0 && escalatedToCoinTest === 0 ? ['clean' as const] : []),
    ],
  });
  emitFloorEvent(
    state,
    tech.pos.x,
    tech.pos.y,
    escalatedToCoinTest > 0 ? `AUDIT: ${escalatedToCoinTest} COIN TEST` : 'AUDIT CLEAN!',
    escalatedToCoinTest > 0 ? 'warn' : 'repair',
  );
  return { mealFixed, coinTestsQueued, sealsStaged, escalatedToCoinTest, fineOosEscalated };
}

export function claimNextConvertPlayerJob(tech: SlotTech, state: SimState): boolean {
  if (tech.role !== 'attendant' || !isTechOnDuty(state, tech)) return false;
  if (!isPolicyEffective(state, 'autoPitchPlayersClub')) return false;
  if (getTaskPriority(tech, 'convert_player') <= 0) return false;

  const claimedPatrons = new Set(
    state.techs
      .filter((t) => t.id !== tech.id && t.floorJob?.kind === 'convert_player' && t.floorJob.patronId)
      .map((t) => t.floorJob!.patronId!),
  );

  const candidates = state.patrons
    .filter((p) => {
      if (p.state !== 'PLAYING' || p.isTracked || p.targetMachineId === null) return false;
      if (claimedPatrons.has(p.id)) return false;
      if (getPatronHappiness(p) < POLICY_TUNING.autoPitchMinHappiness) return false;
      if ((p.clubPitchCooldownUntilSec ?? 0) > state.elapsedSec) return false;
      return state.machines.some((m) => m.id === p.targetMachineId);
    })
    .sort((a, b) => {
      const aRecent = state.elapsedSec - (a.lastPositiveEventSec ?? -999) <= POLICY_TUNING.recentPositiveEventWindowSec ? 1 : 0;
      const bRecent = state.elapsedSec - (b.lastPositiveEventSec ?? -999) <= POLICY_TUNING.recentPositiveEventWindowSec ? 1 : 0;
      if (aRecent !== bRecent) return bRecent - aRecent;
      const tierDiff = PATRON_TIER_CONFIG[getPatronTier(b)].rank - PATRON_TIER_CONFIG[getPatronTier(a)].rank;
      if (tierDiff !== 0) return tierDiff;
      return manhattanDistance(tech.pos, { x: a.x, y: a.y }) - manhattanDistance(tech.pos, { x: b.x, y: b.y });
    });

  const techTile = { x: Math.round(tech.pos.x), y: Math.round(tech.pos.y) };
  for (const patron of candidates) {
    const machine = state.machines.find((m) => m.id === patron.targetMachineId);
    if (!machine) continue;
    const adj = findCabinetInteractionTile(state.grid, techTile, machine);
    if (!adj) continue;
    const path = findPath(state.grid, techTile, adj);
    if (path.length === 0 && (techTile.x !== adj.x || techTile.y !== adj.y)) continue;

    tech.floorJob = { machineId: machine.id, kind: 'convert_player', patronId: patron.id };
    tech.path = path;
    tech.actionRemainingSec = 0;
    tech.state = 'WALKING_TO_CABINET';
    return true;
  }
  return false;
}

export function completeConvertPlayerJob(
  tech: SlotTech,
  state: SimState,
  rng: () => number = Math.random,
): boolean {
  const patronId = tech.floorJob?.patronId;
  if (!patronId) return false;
  const patron = state.patrons.find((p) => p.id === patronId);
  if (!patron || patron.isTracked || patron.state === 'LEAVING') return false;

  patron.clubPitchCooldownUntilSec = state.elapsedSec + POLICY_TUNING.autoPitchCooldownSec;
  const res = offerPlayersClub(state, patron.id, rng);
  appendStaffLog(state, {
    tech,
    kind: 'action',
    summary: res.joined
      ? `Enrolled ${res.playerName ?? patron.id} in Players Club`
      : `Players Club pitch declined (${patron.id})`,
    machineId: patron.targetMachineId ?? undefined,
    tags: ['action', 'players_club', 'policy', ...(res.joined ? ['clean' as const] : [])],
  });
  appendTechLog(
    state,
    tech,
    'CLUB PITCH',
    res.joined
      ? `Enrolled ${res.playerName ?? patron.id} in Players Club`
      : `Guest declined Players Club (${patron.id})`,
    res.joined ? 'ok' : 'info',
    patron.targetMachineId ?? undefined,
  );
  return true;
}

export function countPendingCoinTests(state: Pick<SimState, 'machines'>): number {
  let count = 0;
  for (const m of state.machines) {
    if (
      m.needsCoinTest &&
      !m.coinTestQueued &&
      !m.pendingInstall &&
      !m.pendingRemoval &&
      !hasRemainingServiceBlocker(m) &&
      (m.state === 'IDLE' || m.state === 'OUT_OF_SERVICE')
    ) {
      count += 1;
    }
  }
  return count;
}

export function sweepCoinTests(state: SimState): number {
  if (!isPolicyEffective(state, 'batchCoinTest')) return 0;
  let queued = 0;
  for (const m of state.machines) {
    if (
      m.needsCoinTest &&
      !m.coinTestQueued &&
      !m.pendingInstall &&
      !m.pendingRemoval &&
      !hasRemainingServiceBlocker(m) &&
      (m.state === 'IDLE' || m.state === 'OUT_OF_SERVICE')
    ) {
      if (runCoinTest(state, m.id, undefined, { fromSweep: true })) queued += 1;
    }
  }
  if (queued > 0) {
    appendFloorLog(state, {
      category: 'cabinet',
      tone: 'ok',
      action: 'SWEEP',
      detail: `Queued coin test sweep on ${queued} cabinet(s)`,
    });
  }
  return queued;
}

export function runAutoBatchGamingCheck(state: SimState): number {
  if (state.inspector.status === 'ON_SITE') return 0;
  if (!isPolicyEffective(state, 'autoBatchGaming')) return 0;
  let staged = 0;
  for (const m of state.machines) {
    if (m.state === 'AWAITING_INSPECTOR') {
      if (setMachineOos(state, m.id, 'AWAITING_BOARD', undefined, 'Auto-batched awaiting Gaming seal visit')) {
        staged += 1;
      }
    }
  }
  return staged;
}

export function isTraineeNeedingMentor(tech: SlotTech): boolean {
  if (!isTraineeEligible(tech)) return false;
  return getTechTier(tech) === '0' || (tech.shadowRequiredRemaining ?? 0) > 0;
}

export function tryAutoPairTrainee(state: SimState, trainee: SlotTech): SlotTech | null {
  if (!isPolicyEffective(state, 'autoPairTrainees')) return null;
  if (!isTechOnDuty(state, trainee) || !isTraineeNeedingMentor(trainee)) return null;

  const existing = getPairedMentor(state, trainee);
  if (existing && isTechOnDuty(state, existing)) return existing;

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
  if (!pairTechs(state, trainee.id, bestMentor.id, true)) return null;
  return bestMentor;
}

export function runAutoPairTraineesCheck(state: SimState): number {
  if (!isPolicyEffective(state, 'autoPairTrainees')) return 0;
  let pairedCount = 0;
  for (const tech of state.techs) {
    if (!isTechOnDuty(state, tech) || !isTraineeNeedingMentor(tech)) continue;
    if (getPairedMentor(state, tech)) continue;
    if (tryAutoPairTrainee(state, tech)) {
      pairedCount += 1;
    }
  }
  return pairedCount;
}
