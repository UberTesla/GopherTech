import type { InspectorState, InspectorVisitType, SimState } from './types';
import { appendFloorLog } from './activityLog';
import { FAULTS_BY_ID } from './faults';
import { emitFloorEvent } from './floorActions';
import { autoClearOosForInspector } from './overrides';
import { findNearestWalkableAdjacent } from './pathfinding';
import { findEntranceTile } from './patron';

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
        (m.state === 'OUT_OF_SERVICE' && m.oosReason === 'AWAITING_BOARD'),
    ) ??
    state.machines.find(
      (m) =>
        m.state === 'DIAGNOSING' &&
        m.activeFaultId !== null &&
        Boolean(FAULTS_BY_ID[m.activeFaultId].requiresGamingBoard),
    );
  if (!sealed) return entrance;
  return findNearestWalkableAdjacent(state.grid, entrance, sealed.pos) ?? entrance;
}

function attributeBoardFee(state: SimState, fee: number): void {
  if (fee <= 0) return;
  const waiting = state.machines.filter(
    (m) =>
      m.state === 'AWAITING_INSPECTOR' ||
      (m.state === 'OUT_OF_SERVICE' && m.oosReason === 'AWAITING_BOARD'),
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
    inspector.status = 'SCHEDULED';
    inspector.visitType = type;
    inspector.etaSec =
      type === 'EMERGENCY' ? COMPLIANCE_TUNING.emergencyEtaSec : COMPLIANCE_TUNING.standardEtaSec;
    inspector.totalEtaSec = inspector.etaSec;
    inspector.onSiteRemainingSec = 0;
    inspector.onSiteTotalSec = 0;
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
      type === 'EMERGENCY' ? 'EMERGENCY BOARD' : 'BOARD SCHEDULED',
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
      emitFloorEvent(state, entrance.x, entrance.y, 'BOARD UPGRADED', 'warn');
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

export function tickInspector(state: SimState, dtSec: number): void {
  const inspector = state.inspector;
  if (dtSec <= 0 || inspector.status === 'IDLE') return;

  if (inspector.status === 'SCHEDULED') {
    inspector.etaSec = Math.max(0, inspector.etaSec - dtSec);
    if (inspector.etaSec <= COMPLIANCE_TUNING.timerEpsilonSec) {
      const anchor = getInspectorAnchor(state);
      inspector.status = 'ON_SITE';
      inspector.etaSec = 0;
      inspector.totalEtaSec = 0;
      inspector.onSiteRemainingSec = COMPLIANCE_TUNING.onSiteVisitSec;
      inspector.onSiteTotalSec = COMPLIANCE_TUNING.onSiteVisitSec;
      inspector.x = anchor.x;
      inspector.y = anchor.y;
      emitFloorEvent(state, anchor.x, anchor.y, 'BOARD ON-SITE', 'warn');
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

  inspector.onSiteRemainingSec = Math.max(0, inspector.onSiteRemainingSec - dtSec);
  if (inspector.onSiteRemainingSec <= COMPLIANCE_TUNING.timerEpsilonSec) {
    if (isSealedActiveMachine(state)) {
      inspector.onSiteRemainingSec = 0;
      return;
    }
    const departX = inspector.x;
    const departY = inspector.y;
    inspector.status = 'IDLE';
    inspector.etaSec = 0;
    inspector.totalEtaSec = 0;
    inspector.onSiteRemainingSec = 0;
    inspector.onSiteTotalSec = 0;
    inspector.visitType = null;
    inspector.x = undefined;
    inspector.y = undefined;
    appendFloorLog(state, {
      category: 'gaming',
      tone: 'info',
      action: 'GAMING',
      detail: 'Inspector departed floor',
    });
    emitFloorEvent(state, departX, departY, 'BOARD DEPARTED', 'warn');
  }
}
