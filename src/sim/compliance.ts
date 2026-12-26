import type { InspectorState, InspectorVisitType, SimState } from './types';
import { appendFloorLog } from './activityLog';
import { recordTerrariumEventSurvived } from './terrariumLoop';
import { findCabinetInteractionTile } from './cabinets';
import { FAULTS_BY_ID } from './faults';
import { emitFloorEvent } from './floorActions';
import { getEffectiveGraceTimerMultiplier } from './floorEventConfig';
import { appendMealEntry } from './meal';
import { recordGamingWaitSample } from './metrics';
import { autoClearOosForInspector } from './overrides';
import { findEntranceTile } from './patron';
import { adjustGamingMood, applyGamingFine, runGamingAuditChecks } from './policies';
import { GAMING_MOOD_TUNING, getGamingMood } from './policyConfig';
import { getEffectiveShiftState, getShiftModifier } from './shiftConfig';

export const COMPLIANCE_TUNING = {
  standardFee: 0,
  standardEtaSec: 75,
  emergencyFee: 350,
  emergencyEtaSec: 15,
  onSiteVisitSec: 45,
  extendVisitSec: 20,
  extendFeeStandard: 0,
  extendFeeEmergency: 150,
  timerEpsilonSec: 1e-9,
} as const;

export function createDefaultInspector(): InspectorState {
  return {
    status: 'IDLE',
    etaSec: 0,
    onSiteRemainingSec: 0,
    visitType: null,
  };
}

function isSealedActiveMachine(state: SimState): boolean {
  return state.machines.some(
    (m) =>
      m.state === 'REPAIRING' &&
      m.activeFaultId !== null &&
      Boolean(FAULTS_BY_ID[m.activeFaultId].requiresGamingBoard),
  );
}

function getInspectorAnchor(state: SimState): { x: number; y: number } {
  const entrance = findEntranceTile(state.grid);
  const sealed =
    state.machines.find(
      (m) =>
        m.state === 'REPAIRING' &&
        m.activeFaultId !== null &&
        Boolean(FAULTS_BY_ID[m.activeFaultId].requiresGamingBoard),
    ) ??
    state.machines.find(
      (m) =>
        m.state === 'AWAITING_INSPECTOR' ||
        (m.state === 'OUT_OF_SERVICE' && (m.oosReason === 'AWAITING_BOARD' || m.oosReason === 'gaming')),
    ) ??
    state.machines.find(
      (m) =>
        m.state === 'DIAGNOSING' &&
        m.activeFaultId !== null &&
        Boolean(FAULTS_BY_ID[m.activeFaultId].requiresGamingBoard),
    );
  if (!sealed) return entrance;
  return findCabinetInteractionTile(state.grid, entrance, sealed) ?? entrance;
}

function attributeBoardFee(state: SimState, fee: number): void {
  if (fee <= 0) return;
  const waiting = state.machines.filter(
    (m) =>
      m.state === 'AWAITING_INSPECTOR' ||
      (m.state === 'OUT_OF_SERVICE' && (m.oosReason === 'AWAITING_BOARD' || m.oosReason === 'gaming')),
  );
  if (waiting.length === 0) return;
  const share = fee / waiting.length;
  for (const m of waiting) {
    m.metrics = { ...m.metrics, totalRepairCost: m.metrics.totalRepairCost + share };
  }
}

export function scheduleInspector(state: SimState, type: InspectorVisitType): boolean {
  const inspector = state.inspector;
  const entrance = findEntranceTile(state.grid);

  if (inspector.status === 'IDLE') {
    const fee = type === 'EMERGENCY' ? COMPLIANCE_TUNING.emergencyFee : COMPLIANCE_TUNING.standardFee;
    if (state.cash < fee) return false;
    state.cash -= fee;
    attributeBoardFee(state, fee);
    if (
      state.lastGamingVisitSec !== undefined &&
      state.elapsedSec - state.lastGamingVisitSec < GAMING_MOOD_TUNING.rapidCallCooldownSec
    ) {
      adjustGamingMood(state, -GAMING_MOOD_TUNING.spamPenalty, 'Rapid repeat Gaming call');
      emitFloorEvent(state, entrance.x, entrance.y, 'GAMING ANNOYED', 'warn');
    }
    state.lastGamingVisitSec = state.elapsedSec;
    inspector.status = 'SCHEDULED';
    inspector.visitType = type;
    const etaMult = getShiftModifier(getEffectiveShiftState(state).current).gamingEtaMult;
    inspector.etaSec = Math.round(
      (type === 'EMERGENCY' ? COMPLIANCE_TUNING.emergencyEtaSec : COMPLIANCE_TUNING.standardEtaSec) *
      etaMult,
    );
    inspector.totalEtaSec = inspector.etaSec;
    inspector.onSiteRemainingSec = 0;
    inspector.onSiteTotalSec = 0;
    inspector.isSurpriseAudit = false;
    inspector.auditChecked = false;
    inspector.graceViolationIssued = false;
    inspector.sealedClearedThisVisit = 0;
    inspector.violationsThisVisit = 0;
    appendFloorLog(state, {
      category: 'gaming',
      tone: 'warn',
      action: 'GAMING',
      detail: `${type === 'EMERGENCY' ? 'Emergency' : 'Standard'} inspector scheduled (ETA ${inspector.etaSec}s${fee > 0 ? `, -$${fee}` : ''})`,
    });
    emitFloorEvent(
      state,
      entrance.x,
      entrance.y,
      type === 'EMERGENCY' ? 'EMERGENCY GAMING' : 'GAMING SCHEDULED',
      'warn',
    );
    return true;
  }

  if (inspector.status === 'SCHEDULED') {
    if (inspector.visitType === 'STANDARD' && type === 'EMERGENCY') {
      const upgradeDiff = COMPLIANCE_TUNING.emergencyFee - COMPLIANCE_TUNING.standardFee;
      if (state.cash < upgradeDiff) return false;
      state.cash -= upgradeDiff;
      attributeBoardFee(state, upgradeDiff);
      inspector.visitType = 'EMERGENCY';
      inspector.etaSec = Math.min(inspector.etaSec, COMPLIANCE_TUNING.emergencyEtaSec);
      inspector.totalEtaSec = COMPLIANCE_TUNING.emergencyEtaSec;
      emitFloorEvent(state, entrance.x, entrance.y, 'GAMING UPGRADED', 'warn');
      return true;
    }
    return false;
  }

  // ON_SITE: extend the active visit window so more sealed cabinets can be batched
  const extendFee =
    type === 'EMERGENCY' ? COMPLIANCE_TUNING.extendFeeEmergency : COMPLIANCE_TUNING.extendFeeStandard;
  if (state.cash < extendFee) return false;
  state.cash -= extendFee;
  attributeBoardFee(state, extendFee);
  inspector.onSiteRemainingSec += COMPLIANCE_TUNING.extendVisitSec;
  inspector.onSiteTotalSec = Math.max(
    inspector.onSiteTotalSec ?? COMPLIANCE_TUNING.onSiteVisitSec,
    inspector.onSiteRemainingSec,
  );
  emitFloorEvent(
    state,
    inspector.x ?? entrance.x,
    inspector.y ?? entrance.y,
    'VISIT EXTENDED',
    'warn',
  );
  return true;
}

function isAnyTechEscortingGaming(state: SimState): boolean {
  if (isSealedActiveMachine(state)) return true;
  return state.techs.some((t) => {
    if (t.suspended || t.assignedTicketId === null) return false;
    const ticket = state.tickets.find((tk) => tk.id === t.assignedTicketId && tk.status !== 'RESOLVED');
    if (!ticket) return false;
    return Boolean(FAULTS_BY_ID[ticket.faultId].requiresGamingBoard);
  });
}

function hasMachineAwaitingGaming(state: SimState): boolean {
  return state.machines.some(
    (m) =>
      m.state === 'AWAITING_INSPECTOR' ||
      (m.state === 'OUT_OF_SERVICE' && (m.oosReason === 'AWAITING_BOARD' || m.oosReason === 'gaming')),
  );
}

function finalizeInspectorDeparture(
  state: SimState,
  departX: number,
  departY: number,
  earlyDismiss: boolean,
): void {
  const inspector = state.inspector;
  const cleared = inspector.sealedClearedThisVisit ?? 0;
  const violations = inspector.violationsThisVisit ?? 0;
  const wasSurprise = Boolean(inspector.isSurpriseAudit);
  if (wasSurprise) {
    recordTerrariumEventSurvived(state, violations > 0);
  }

  state.lastGamingVisitSec = state.elapsedSec;
  if (cleared >= 2) {
    const bonus = (cleared - 1) * GAMING_MOOD_TUNING.batchBonusPerExtraCab;
    adjustGamingMood(state, bonus, `Batched ${cleared} sealed jobs in one visit`);
    emitFloorEvent(state, departX, departY, 'BATCH BONUS!', 'repair');
  }
  if (violations === 0 && (cleared >= 1 || wasSurprise)) {
    adjustGamingMood(state, GAMING_MOOD_TUNING.cleanVisitBonus, 'Clean Gaming visit');
  }
  if (earlyDismiss) {
    adjustGamingMood(
      state,
      GAMING_MOOD_TUNING.earlyDismissMoodBonus,
      'Dismissed Gaming inspector early',
    );
  }

  inspector.status = 'IDLE';
  inspector.etaSec = 0;
  inspector.totalEtaSec = 0;
  inspector.onSiteRemainingSec = 0;
  inspector.onSiteTotalSec = 0;
  inspector.visitType = null;
  inspector.x = undefined;
  inspector.y = undefined;
  inspector.isSurpriseAudit = undefined;
  inspector.graceRemainingSec = undefined;
  inspector.graceViolationIssued = undefined;
  inspector.sealedClearedThisVisit = undefined;
  inspector.violationsThisVisit = undefined;
  inspector.auditChecked = undefined;

  appendFloorLog(state, {
    category: 'gaming',
    tone: earlyDismiss ? 'ok' : 'info',
    action: 'GAMING',
    detail: earlyDismiss
      ? `Inspector dismissed early (+${GAMING_MOOD_TUNING.earlyDismissMoodBonus} Gaming Rep)`
      : 'Inspector departed floor',
  });
  emitFloorEvent(
    state,
    departX,
    departY,
    earlyDismiss ? 'GAMING DISMISSED' : 'GAMING DEPARTED',
    earlyDismiss ? 'repair' : 'warn',
  );
}

export function canDismissInspectorEarly(state: SimState): { ok: boolean; reason?: string } {
  const inspector = state.inspector;
  if (inspector.status !== 'ON_SITE') {
    return { ok: false, reason: 'Gaming inspector is not on-site' };
  }
  if (inspector.isSurpriseAudit) {
    return { ok: false, reason: 'Cannot dismiss a surprise Gaming audit early' };
  }
  if (isSealedActiveMachine(state)) {
    return { ok: false, reason: 'Finish active sealed repair before dismissing Gaming' };
  }
  return { ok: true };
}

export function dismissInspectorEarly(state: SimState): boolean {
  if (!canDismissInspectorEarly(state).ok) return false;
  const entrance = findEntranceTile(state.grid);
  finalizeInspectorDeparture(
    state,
    state.inspector.x ?? entrance.x,
    state.inspector.y ?? entrance.y,
    true,
  );
  return true;
}

export function tickInspector(state: SimState, dtSec: number): void {
  const inspector = state.inspector;
  if (dtSec <= 0) return;

  if (inspector.status === 'IDLE') {
    const mood = getGamingMood(state);
    if (mood < GAMING_MOOD_TUNING.calmTargetMood) {
      state.gamingMood = Math.min(
        GAMING_MOOD_TUNING.calmTargetMood,
        mood + GAMING_MOOD_TUNING.calmDriftPerSec * dtSec,
      );
    }
    return;
  }

  if (inspector.status === 'SCHEDULED') {
    inspector.etaSec = Math.max(0, inspector.etaSec - dtSec);
    if (inspector.etaSec <= COMPLIANCE_TUNING.timerEpsilonSec) {
      const anchor = getInspectorAnchor(state);
      const mood = getGamingMood(state);
      const waitedSec =
        inspector.totalEtaSec ??
        (inspector.visitType === 'EMERGENCY'
          ? COMPLIANCE_TUNING.emergencyEtaSec
          : COMPLIANCE_TUNING.standardEtaSec);
      recordGamingWaitSample(state, waitedSec);
      inspector.status = 'ON_SITE';
      inspector.etaSec = 0;
      inspector.totalEtaSec = 0;
      inspector.onSiteRemainingSec = COMPLIANCE_TUNING.onSiteVisitSec;
      inspector.onSiteTotalSec = COMPLIANCE_TUNING.onSiteVisitSec;
      inspector.x = anchor.x;
      inspector.y = anchor.y;
      inspector.isSurpriseAudit = false;
      const baseGrace =
        mood < GAMING_MOOD_TUNING.neutralThreshold
          ? GAMING_MOOD_TUNING.graceTimerAnnoyedSec
          : GAMING_MOOD_TUNING.graceTimerBaseSec;
      inspector.graceRemainingSec = Math.max(
        5,
        Math.round(baseGrace * getEffectiveGraceTimerMultiplier(state)),
      );
      inspector.graceViolationIssued = false;
      inspector.sealedClearedThisVisit = 0;
      inspector.violationsThisVisit = 0;
      inspector.auditChecked = false;
      emitFloorEvent(state, anchor.x, anchor.y, 'GAMING ON-SITE', 'warn');
      appendFloorLog(state, {
        category: 'gaming',
        tone: 'warn',
        action: 'GAMING',
        detail: `Inspector arrived ON-SITE (${COMPLIANCE_TUNING.onSiteVisitSec}s window)`,
      });
      autoClearOosForInspector(state);
    }
    return;
  }

  const anchor = getInspectorAnchor(state);
  inspector.x = anchor.x;
  inspector.y = anchor.y;

  if (!inspector.auditChecked) {
    inspector.auditChecked = true;
    runGamingAuditChecks(state);
  }

  for (const m of state.machines) {
    if (m.denomGamingSealRequired) {
      m.denomGamingSealRequired = false;
      appendMealEntry(m, {
        timestampSec: state.elapsedSec,
        initials: 'GB',
        role: 'inspector',
        authorRole: 'inspector',
        reason: 'GAMING_SEAL',
        note: 'Denom conversion seal verified',
      });
      inspector.sealedClearedThisVisit = (inspector.sealedClearedThisVisit ?? 0) + 1;
      appendFloorLog(state, {
        category: 'gaming',
        tone: 'ok',
        action: 'GAMING SEAL',
        detail: `${m.id.toUpperCase()} denom conversion seal verified`,
        machineId: m.id,
      });
    }
    if (m.diagnosticCase?.disputedJackpot && !m.diagnosticCase.gamingClearedDispute) {
      m.diagnosticCase.gamingClearedDispute = true;
      m.diagnosticCase.blockedReason = undefined;
      adjustGamingMood(state, 6, 'Held disputed jackpot reel tilt for Gaming');
      appendMealEntry(m, {
        timestampSec: state.elapsedSec,
        initials: 'GB',
        role: 'inspector',
        authorRole: 'inspector',
        reason: 'DISPUTED_CLEARED',
        note: 'Verified disputed jackpot stop — cleared safely',
      });
      inspector.sealedClearedThisVisit = (inspector.sealedClearedThisVisit ?? 0) + 1;
      appendFloorLog(state, {
        category: 'gaming',
        tone: 'ok',
        action: 'GAMING SEAL',
        detail: `${m.id.toUpperCase()} disputed jackpot verified (+6 Gaming Rep)`,
        machineId: m.id,
      });
    }
  }

  if (hasMachineAwaitingGaming(state) && !isAnyTechEscortingGaming(state) && !inspector.graceViolationIssued) {
    const nextGrace = Math.max(
      0,
      (inspector.graceRemainingSec ?? GAMING_MOOD_TUNING.graceTimerBaseSec) - dtSec,
    );
    inspector.graceRemainingSec = nextGrace;
    if (nextGrace <= COMPLIANCE_TUNING.timerEpsilonSec) {
      inspector.graceViolationIssued = true;
      adjustGamingMood(state, -GAMING_MOOD_TUNING.unescortedMoodDrop, 'Inspector unescorted past grace timer');
      applyGamingFine(state, 'minor', 'Left Gaming inspector waiting past grace timer');
    }
  }

  inspector.onSiteRemainingSec = Math.max(0, inspector.onSiteRemainingSec - dtSec);
  if (inspector.onSiteRemainingSec <= COMPLIANCE_TUNING.timerEpsilonSec) {
    if (isSealedActiveMachine(state)) {
      inspector.onSiteRemainingSec = 0;
      return;
    }
    finalizeInspectorDeparture(state, inspector.x, inspector.y, false);
  }
}
