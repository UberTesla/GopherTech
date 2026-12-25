import './diagnosticModal.css';
import { playEventSfx } from '../audio/sfx';
import { COMPLIANCE_TUNING } from '../sim/compliance';
import { DIAGNOSTIC_TUNING } from '../sim/diagnostics';
import type { DeepActionResult, DeepCompleteResult } from '../sim/deepDiagnostics';
import type { DiagnosticActionResult, DiagnosticRepairResult } from '../sim/diagnostics';
import { getPartOrderCost } from '../sim/parts';
import {
  SEVERITY_RISK_TUNING,
  getDiagnosticActionsForSession,
  getRelevantActionIdsForSuspect,
  getRootCauseDef,
  getSymptomEntry,
} from '../sim/symptomMatrix';
import type { AmbiguousSymptomId, DiagnosticActionSeverity, DiagnosticActionStatus, DiagnosticSession, InspectorVisitType, PartType } from '../sim/types';
import { createDiagnosticV2View } from './diagnosticV2View';
import type { CabinetInspectorData } from './inspector';
import { PART_LABELS } from './partsPanel';
import { createTimerRing } from './timerRing';

export interface DiagnosticModalCallbacks {
  onStartSession: (machineId: string, techId?: string) => DiagnosticSession | null;
  onRunAction: (machineId: string, actionId: string) => DiagnosticActionResult;
  onCompleteRepair: (machineId: string) => DiagnosticRepairResult;
  onRunDeepAction?: (machineId: string, actionId: string) => DeepActionResult;
  onCompleteDeepCase?: (machineId: string) => DeepCompleteResult;
  onOrderPart: (partType: PartType, qty: number, rush: boolean) => boolean;
  onScheduleInspector: (type: InspectorVisitType) => boolean;
  onJumpToPartsCage: () => void;
  onAnnounce: (message: string) => void;
}

export interface DiagnosticModalController {
  readonly element: HTMLDialogElement;
  open: (data: CabinetInspectorData) => void;
  refresh: (data: CabinetInspectorData | null) => void;
  close: () => void;
}

const LOG_BADGE_LABELS: Readonly<Record<DiagnosticActionStatus, string>> = {
  ok: 'OK',
  red_herring: 'Red Herring',
  root_cause: 'Root Cause Found',
  blocked_part: 'Blocked: No Part',
  blocked_seal: 'Blocked: Gaming Seal',
  broken_part: 'Part Fried!',
};

const ACTION_BADGE_LABELS: Readonly<Record<DiagnosticActionStatus, string>> = {
  ok: 'Checked',
  red_herring: 'Red Herring',
  root_cause: 'Root Cause',
  blocked_part: 'Blocked',
  blocked_seal: 'Blocked',
  broken_part: 'Fried!',
};

const SEVERITY_LABELS: Readonly<Record<DiagnosticActionSeverity, string>> = {
  low: 'LOW',
  medium: 'MED',
  high: 'HIGH',
};

const COMPLETED_STATUSES: readonly DiagnosticActionStatus[] = ['ok', 'red_herring', 'root_cause', 'broken_part'];

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function createDiagnosticModal(callbacks: DiagnosticModalCallbacks): DiagnosticModalController {
  let activeMachineId: string | null = null;
  let activeSymptomId: AmbiguousSymptomId | null = null;
  let hoveredSuspectId: string | null = null;
  let pinnedSuspectId: string | null = null;
  let lastData: CabinetInspectorData | null = null;
  let lastActionSig = '';
  let lastRecoverySig = '';
  let lastLogSig = '';
  const actionButtons = new Map<string, HTMLButtonElement>();
  const suspectPills = new Map<string, HTMLButtonElement>();

  const clearLegacyFilterBtn = createEl('button', 'hud-diag-suspect-clear', 'Show All');
  clearLegacyFilterBtn.type = 'button';
  clearLegacyFilterBtn.hidden = true;
  clearLegacyFilterBtn.dataset.tooltip = 'Clear suspect filter and show all steps';
  clearLegacyFilterBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    pinnedSuspectId = null;
    applySuspectHighlight();
  });

  function applySuspectHighlight(): void {
    for (const [id, pill] of suspectPills.entries()) {
      const isPinned = pinnedSuspectId !== null && id === pinnedSuspectId;
      const isHovered = pinnedSuspectId === null && hoveredSuspectId !== null && id === hoveredSuspectId;
      if (isPinned) pill.dataset.pinned = 'true';
      else delete pill.dataset.pinned;
      if (isHovered) pill.dataset.hovered = 'true';
      else delete pill.dataset.hovered;
      pill.setAttribute('aria-pressed', String(isPinned));
    }
    clearLegacyFilterBtn.hidden = pinnedSuspectId === null;

    if (activeSymptomId === null) {
      for (const btn of actionButtons.values()) {
        delete btn.dataset.related;
        delete btn.dataset.filteredOut;
      }
      return;
    }

    if (pinnedSuspectId !== null) {
      const related = new Set(getRelevantActionIdsForSuspect(activeSymptomId, pinnedSuspectId));
      for (const [actionId, btn] of actionButtons.entries()) {
        if (related.has(actionId)) {
          btn.dataset.related = 'true';
          delete btn.dataset.filteredOut;
        } else {
          delete btn.dataset.related;
          btn.dataset.filteredOut = 'true';
        }
      }
      return;
    }

    for (const btn of actionButtons.values()) {
      delete btn.dataset.filteredOut;
    }
    if (hoveredSuspectId === null) {
      for (const btn of actionButtons.values()) {
        delete btn.dataset.related;
      }
      return;
    }
    const related = new Set(getRelevantActionIdsForSuspect(activeSymptomId, hoveredSuspectId));
    for (const [actionId, btn] of actionButtons.entries()) {
      btn.dataset.related = related.has(actionId) ? 'true' : 'dim';
    }
  }

  const dialog = document.createElement('dialog');
  dialog.className = 'hud-diag-modal';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'hud-diag-title');
  dialog.addEventListener('pointerdown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
    activeMachineId = null;
    activeSymptomId = null;
    hoveredSuspectId = null;
    pinnedSuspectId = null;
    actionButtons.clear();
    suspectPills.clear();
    lastData = null;
    lastActionSig = '';
    lastRecoverySig = '';
    lastLogSig = '';
  });

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e: PointerEvent): boolean => {
      if (e.target !== dialog) return false;
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e) && dialog.open) dialog.close();
    });
  }

  // Header
  const header = createEl('div', 'hud-diag-header');
  const titleGroup = createEl('div', 'hud-diag-title-group');
  const titleEl = createEl('h1', 'hud-diag-title', 'Diagnostic Workbench');
  titleEl.id = 'hud-diag-title';
  const techBadge = createEl('span', 'hud-diag-tech-badge', '');
  titleGroup.append(titleEl, techBadge);

  const closeBtn = createEl('button', 'hud-diag-close', '×');
  closeBtn.type = 'button';
  closeBtn.title = 'Pause & Close (session saved)';
  closeBtn.setAttribute('aria-label', 'Pause and close diagnostic workbench');
  closeBtn.addEventListener('click', () => dialog.close());
  header.append(titleGroup, closeBtn);

  // Body
  const body = createEl('div', 'hud-diag-body');

  const meta = createEl('div', 'hud-diag-meta');
  const metaTop = createEl('div', 'hud-diag-meta-top');
  const symptomLabel = createEl('span', 'hud-diag-section-label', 'Reported Symptom');
  const confirmedChip = createEl('span', 'hud-diag-confirmed-chip', '');
  confirmedChip.hidden = true;
  metaTop.append(symptomLabel, confirmedChip);
  const symptomEl = createEl('p', 'hud-diag-symptom', '');
  const suspectsWrap = createEl('div', 'hud-diag-suspects');
  suspectsWrap.hidden = true;
  meta.append(metaTop, symptomEl, suspectsWrap);

  const legacyGrid = createEl('div', 'hud-diag-v2-main');
  const actionsSection = createEl('div', 'hud-diag-section hud-diag-actions-col');
  actionsSection.append(createEl('span', 'hud-diag-section-label', 'Diagnostic Checks'));
  const actionList = createEl('div', 'hud-diag-actions');
  actionsSection.append(actionList);

  const recoveryBox = createEl('div', 'hud-diag-recovery');
  recoveryBox.hidden = true;
  const recoveryHead = createEl('div', 'hud-diag-recovery-head');
  const recoveryRing = createTimerRing({ size: 20, showText: false, tone: 'warn', ariaLabel: 'Gaming inspector timer' });
  recoveryRing.element.hidden = true;
  const recoveryText = createEl('p', 'hud-diag-recovery-text', '');
  recoveryHead.append(recoveryRing.element, recoveryText);
  const recoveryActions = createEl('div', 'hud-diag-recovery-actions');
  recoveryBox.append(recoveryHead, recoveryActions);

  const logSection = createEl('div', 'hud-diag-section hud-diag-log-col');
  logSection.append(createEl('span', 'hud-diag-section-label', 'Live Diagnostic Log'));
  const logList = createEl('ul', 'hud-diag-log');
  logSection.append(logList);
  legacyGrid.append(logSection, actionsSection);

  const v2View = createDiagnosticV2View({
    onRunDeepAction: (machineId, actionId) =>
      callbacks.onRunDeepAction?.(machineId, actionId) ?? {
        ok: false,
        status: 'ok',
        message: 'Deep diagnostics unavailable',
        diagnosticCase: null,
      },
    onAnnounce: callbacks.onAnnounce,
    onAfterAction: () => {
      if (lastData) render(lastData);
    },
  });
  v2View.element.hidden = true;

  body.append(v2View.element, meta, recoveryBox, legacyGrid);

  // Footer
  const footer = createEl('div', 'hud-diag-footer');
  const pauseBtn = createEl('button', 'hud-btn hud-diag-pause-btn', 'Pause & Close');
  pauseBtn.type = 'button';
  pauseBtn.addEventListener('click', () => dialog.close());

  const repairBtn = createEl('button', 'hud-btn hud-diag-repair-btn', '');
  repairBtn.type = 'button';
  repairBtn.addEventListener('click', () => {
    if (activeMachineId === null) return;
    const idLabel = activeMachineId.toUpperCase();
    if (lastData?.machine.diagnosticCase && callbacks.onCompleteDeepCase) {
      const deepRes = callbacks.onCompleteDeepCase(activeMachineId);
      if (!deepRes.ok) {
        playEventSfx('error');
        callbacks.onAnnounce(deepRes.reason ?? 'Cannot complete deep case right now');
        if (lastData) render(lastData);
        return;
      }
      playEventSfx(deepRes.scheduledRepeat ? 'warn' : 'repair');
      dialog.close('repaired');
      callbacks.onAnnounce(
        deepRes.scheduledRepeat
          ? `Reopened ${idLabel} unverified — repeat call risk (+${deepRes.xpGranted} XP)`
          : `Solved ${idLabel} (+${deepRes.xpGranted} Bonus XP)`,
      );
      return;
    }
    const result = callbacks.onCompleteRepair(activeMachineId);
    if (!result.ok) {
      playEventSfx('error');
      if (result.blockedReason === 'BLOCKED_NO_PART' && result.missingPart) {
        callbacks.onAnnounce(`Blocked: need ${PART_LABELS[result.missingPart]} in stock`);
      } else if (result.blockedReason === 'BLOCKED_SEAL') {
        callbacks.onAnnounce('Blocked: Gaming inspector must be on-site');
      } else {
        callbacks.onAnnounce('Cannot complete repair right now');
      }
      if (lastData) render(lastData);
      return;
    }
    playEventSfx('repair');
    dialog.close('repaired');
    callbacks.onAnnounce(
      result.rootCauseConfirmed
        ? `Repaired ${idLabel} — root cause confirmed (+${result.xpGranted} XP)`
        : `Repaired ${idLabel} blindly (+${result.xpGranted} XP)`,
    );
  });
  footer.append(pauseBtn, repairBtn);

  dialog.append(header, body, footer);

  function renderRecovery(data: CabinetInspectorData, session: DiagnosticSession): void {
    const reason = session.blockedReason;
    if (!reason || !data.fault) {
      recoveryBox.hidden = true;
      if (lastRecoverySig !== '') {
        lastRecoverySig = '';
        recoveryActions.replaceChildren();
      }
      return;
    }
    const rcPart =
      session.symptomId && session.hiddenRootCauseId
        ? getRootCauseDef(session.symptomId, session.hiddenRootCauseId)?.requiredPart
        : undefined;
    const part = reason === 'BLOCKED_NO_PART' ? (rcPart ?? data.fault.requiredPart) : null;
    const insp = data.inspector;
    const recoverySig = `${data.machine.id}|${reason}|${part ?? ''}|${insp.status}|${insp.visitType ?? ''}`;
    const shouldRebuildActions = recoverySig !== lastRecoverySig;
    if (shouldRebuildActions) {
      lastRecoverySig = recoverySig;
      recoveryActions.replaceChildren();
    }

    recoveryBox.hidden = false;
    recoveryBox.dataset.reason = reason;

    if (reason === 'BLOCKED_NO_PART') {
      recoveryRing.element.hidden = true;
      if (!part) {
        recoveryBox.hidden = true;
        return;
      }
      const stock = data.partsInventory[part].good;
      recoveryText.textContent = `Blocked: No ${PART_LABELS[part]} in stock (${stock} good). Order stock or visit Parts Cage.`;
      if (!shouldRebuildActions) return;

      const stdCost = getPartOrderCost(part, 1, false);
      const rushCost = getPartOrderCost(part, 1, true);
      const orderStdBtn = createEl('button', 'hud-btn hud-diag-rec-btn', `Order Std ($${stdCost})`);
      const orderRushBtn = createEl('button', 'hud-btn hud-diag-rec-btn hud-diag-rec-rush', `Rush Order ($${rushCost})`);
      const cageBtn = createEl('button', 'hud-btn hud-diag-rec-btn', 'Open Parts Cage');
      orderStdBtn.type = orderRushBtn.type = cageBtn.type = 'button';

      orderStdBtn.addEventListener('click', () => {
        if (callbacks.onOrderPart(part, 1, false)) {
          playEventSfx('warn');
          callbacks.onAnnounce(`Standard ${PART_LABELS[part]} order placed`);
        } else {
          playEventSfx('error');
          callbacks.onAnnounce('Insufficient cash to order part');
        }
      });
      orderRushBtn.addEventListener('click', () => {
        if (callbacks.onOrderPart(part, 1, true)) {
          playEventSfx('warn');
          callbacks.onAnnounce(`Rush ${PART_LABELS[part]} order placed`);
        } else {
          playEventSfx('error');
          callbacks.onAnnounce('Insufficient cash for rush order');
        }
      });
      cageBtn.addEventListener('click', () => {
        dialog.close('parts_cage');
        callbacks.onJumpToPartsCage();
      });
      recoveryActions.append(orderStdBtn, orderRushBtn, cageBtn);
      return;
    }

    // BLOCKED_SEAL
    if (insp.status === 'ON_SITE') {
      const total = insp.onSiteTotalSec && insp.onSiteTotalSec > 0
        ? insp.onSiteTotalSec
        : COMPLIANCE_TUNING.onSiteVisitSec;
      recoveryRing.element.hidden = false;
      recoveryRing.update(insp.onSiteRemainingSec, total, 'gold');
      recoveryText.textContent = `Gaming inspector is ON-SITE (${Math.ceil(insp.onSiteRemainingSec)}s left). Retry the sealed check now.`;
      return;
    }
    if (insp.status === 'SCHEDULED') {
      const total = insp.totalEtaSec && insp.totalEtaSec > 0
        ? insp.totalEtaSec
        : insp.visitType === 'EMERGENCY'
          ? COMPLIANCE_TUNING.emergencyEtaSec
          : COMPLIANCE_TUNING.standardEtaSec;
      recoveryRing.element.hidden = false;
      recoveryRing.update(insp.etaSec, total, 'warn');
      recoveryText.textContent = `Gaming inspector scheduled (${insp.visitType}): ETA ${Math.ceil(insp.etaSec)}s.`;
      if (shouldRebuildActions && insp.visitType === 'STANDARD') {
        const upgradeBtn = createEl(
          'button',
          'hud-btn hud-diag-rec-btn hud-diag-rec-rush',
          `Upgrade Emergency Gaming ($${COMPLIANCE_TUNING.emergencyFee - COMPLIANCE_TUNING.standardFee})`,
        );
        upgradeBtn.type = 'button';
        upgradeBtn.addEventListener('click', () => {
          if (callbacks.onScheduleInspector('EMERGENCY')) {
            playEventSfx('warn');
            callbacks.onAnnounce('Upgraded Gaming inspector to Emergency');
          } else {
            playEventSfx('error');
            callbacks.onAnnounce('Cannot upgrade Gaming inspector');
          }
        });
        recoveryActions.append(upgradeBtn);
      }
      return;
    }

    recoveryRing.element.hidden = true;
    recoveryText.textContent = 'Blocked: Sealed CPU cage requires Gaming inspector on-site.';
    if (!shouldRebuildActions) return;
    const stdBtn = createEl('button', 'hud-btn hud-diag-rec-btn', `Call Gaming (Std · ${COMPLIANCE_TUNING.standardEtaSec}s)`);
    const emgBtn = createEl(
      'button',
      'hud-btn hud-diag-rec-btn hud-diag-rec-rush',
      `Emergency Gaming ($${COMPLIANCE_TUNING.emergencyFee})`,
    );
    stdBtn.type = emgBtn.type = 'button';
    stdBtn.addEventListener('click', () => {
      if (callbacks.onScheduleInspector('STANDARD')) {
        playEventSfx('warn');
        callbacks.onAnnounce('Standard Gaming inspector scheduled');
      } else {
        playEventSfx('error');
        callbacks.onAnnounce('Cannot schedule Gaming inspector');
      }
    });
    emgBtn.addEventListener('click', () => {
      if (callbacks.onScheduleInspector('EMERGENCY')) {
        playEventSfx('warn');
        callbacks.onAnnounce('Emergency Gaming inspector called');
      } else {
        playEventSfx('error');
        callbacks.onAnnounce('Insufficient cash for Emergency Gaming');
      }
    });
    recoveryActions.append(stdBtn, emgBtn);
  }

  function render(data: CabinetInspectorData): void {
    const { machine, fault, assignedTechName, assignedTechMasteryPct } = data;
    const deepCase = machine.diagnosticCase;
    if (deepCase) {
      v2View.element.hidden = false;
      meta.hidden = true;
      legacyGrid.hidden = true;
      recoveryBox.hidden = true;
      titleEl.textContent = `Workbench v2 · ${machine.id.toUpperCase()}`;
      techBadge.textContent = assignedTechName
        ? `${assignedTechName} · ${assignedTechMasteryPct}% Mastery`
        : `Operator · ${assignedTechMasteryPct}% Mastery`;
      v2View.render(data, deepCase);
      const ready = Boolean(deepCase.repairedCorrectly) && (!deepCase.intermittent || deepCase.soaked);
      repairBtn.dataset.confirmed = String(ready);
      repairBtn.textContent = ready
        ? 'Complete & Reopen (+100 Bonus XP)'
        : 'Reopen (Unverified — Repeat Risk)';
      return;
    }
    v2View.element.hidden = true;
    meta.hidden = false;
    legacyGrid.hidden = false;

    const session = machine.diagnosticSession;
    if (!fault || !session) return;

    titleEl.textContent = `Workbench · ${machine.id.toUpperCase()}`;
    techBadge.textContent = assignedTechName
      ? `${assignedTechName} · ${assignedTechMasteryPct}% Mastery`
      : `Operator · ${assignedTechMasteryPct}% Mastery`;

    symptomEl.textContent = session.symptom;
    activeSymptomId = session.symptomId ?? null;
    if (session.symptomId && session.candidateRootCauseIds) {
      const entry = getSymptomEntry(session.symptomId);
      const remainingSet = new Set(session.candidateRootCauseIds);
      if (pinnedSuspectId !== null && !remainingSet.has(pinnedSuspectId)) {
        pinnedSuspectId = null;
      }
      suspectsWrap.hidden = false;
      suspectsWrap.replaceChildren();
      suspectPills.clear();
      suspectsWrap.append(createEl('span', 'hud-diag-suspects-lbl', 'Suspects:'));
      for (const rc of entry.rootCauses) {
        const pill = createEl('button', 'hud-diag-suspect-pill', rc.label);
        pill.type = 'button';
        pill.setAttribute('aria-pressed', String(pinnedSuspectId === rc.id));
        pill.dataset.tooltip = 'Click to filter & pin steps for this suspect';
        pill.dataset.eliminated = String(!remainingSet.has(rc.id));
        if (session.rootCauseConfirmed && remainingSet.has(rc.id)) {
          pill.dataset.confirmed = 'true';
        }
        pill.addEventListener('click', (e) => {
          e.stopPropagation();
          pinnedSuspectId = pinnedSuspectId === rc.id ? null : rc.id;
          applySuspectHighlight();
        });
        pill.addEventListener('pointerenter', (e) => {
          if (e.pointerType === 'touch') return;
          hoveredSuspectId = rc.id;
          if (pinnedSuspectId === null) applySuspectHighlight();
        });
        pill.addEventListener('pointerleave', () => {
          hoveredSuspectId = null;
          if (pinnedSuspectId === null) applySuspectHighlight();
        });
        pill.addEventListener('focus', () => {
          hoveredSuspectId = rc.id;
          if (pinnedSuspectId === null) applySuspectHighlight();
        });
        pill.addEventListener('blur', () => {
          hoveredSuspectId = null;
          if (pinnedSuspectId === null) applySuspectHighlight();
        });
        suspectPills.set(rc.id, pill);
        suspectsWrap.append(pill);
      }
      suspectsWrap.append(clearLegacyFilterBtn);
    } else {
      suspectsWrap.hidden = true;
      suspectsWrap.replaceChildren();
      suspectPills.clear();
      hoveredSuspectId = null;
      pinnedSuspectId = null;
    }
    if (session.rootCauseConfirmed) {
      const confirmedRc =
        session.symptomId && session.hiddenRootCauseId
          ? getSymptomEntry(session.symptomId).rootCauses.find((r) => r.id === session.hiddenRootCauseId)
          : undefined;
      confirmedChip.hidden = false;
      confirmedChip.textContent = `Confirmed: ${confirmedRc ? confirmedRc.label : fault.id}`;
    } else {
      confirmedChip.hidden = true;
      confirmedChip.textContent = '';
    }

    // Actions list (only rebuild when statuses change so clicks are never dropped on 100ms refresh)
    const actionSig = `${machine.id}|${fault.id}|${session.symptomId ?? ''}|${session.actionsTaken.map((e) => `${e.actionId}:${e.status}`).join(',')}`;
    if (actionSig !== lastActionSig) {
      lastActionSig = actionSig;
      const latestStatusByAction = new Map<string, DiagnosticActionStatus>();
      for (const entry of session.actionsTaken) {
        latestStatusByAction.set(entry.actionId, entry.status);
      }

      actionList.replaceChildren();
      actionButtons.clear();
      const actions = getDiagnosticActionsForSession(fault.id, session.symptomId);
      for (const action of actions) {
        const priorStatus = latestStatusByAction.get(action.id);
        const isDone = priorStatus !== undefined && COMPLETED_STATUSES.includes(priorStatus);

        const btn = createEl('button', 'hud-diag-action-btn');
        btn.type = 'button';
        btn.disabled = isDone;
        if (priorStatus) btn.dataset.status = priorStatus;

        const labelSpan = createEl('span', 'hud-diag-action-label', action.label);
        btn.append(labelSpan);

        if (action.severity) {
          const band = SEVERITY_RISK_TUNING[action.severity];
          const sevPill = createEl('span', 'hud-diag-sev-pill', SEVERITY_LABELS[action.severity]);
          sevPill.dataset.severity = action.severity;
          sevPill.dataset.tooltip = `Breakage risk: ${Math.round(band.min * 100)}%–${Math.round(band.max * 100)}%`;
          btn.append(sevPill);
        }

        if (priorStatus) {
          const badge = createEl('span', 'hud-diag-action-badge', ACTION_BADGE_LABELS[priorStatus]);
          badge.dataset.status = priorStatus;
          btn.append(badge);
        }

        btn.addEventListener('click', () => {
          if (activeMachineId === null) return;
          const result = callbacks.onRunAction(activeMachineId, action.id);
          if (result.status === 'blocked_part' || result.status === 'blocked_seal' || result.status === 'broken_part') {
            playEventSfx('error');
          } else if (result.status === 'red_herring') {
            playEventSfx('warn');
          } else if (result.status === 'root_cause') {
            playEventSfx('cash');
          } else if (result.status === 'ok') {
            playEventSfx('repair');
          }
          if (lastData) render(lastData);
        });

        actionButtons.set(action.id, btn);
        actionList.append(btn);
      }
      applySuspectHighlight();
    }

    renderRecovery(data, session);

    // Live Diagnostic Log (only rebuild when log changes)
    const lastEntry = session.actionsTaken.at(-1);
    const logSig = `${machine.id}|${session.actionsTaken.length}|${lastEntry?.actionId ?? ''}:${lastEntry?.status ?? ''}`;
    if (logSig !== lastLogSig) {
      lastLogSig = logSig;
      logList.replaceChildren();
      if (session.actionsTaken.length === 0) {
        logList.append(createEl('li', 'hud-diag-log-empty', 'No checks performed yet. Pick an action above to investigate.'));
      } else {
        const reversed = [...session.actionsTaken].reverse();
        for (let i = 0; i < reversed.length; i += 1) {
          const entry = reversed[i];
          const li = createEl('li', 'hud-diag-log-item');
          li.dataset.status = entry.status;
          if (i === 0) li.dataset.latest = 'true';
          const head = createEl('div', 'hud-diag-log-head');
          const tag = createEl('span', 'hud-diag-log-tag', LOG_BADGE_LABELS[entry.status]);
          tag.dataset.status = entry.status;
          head.append(createEl('span', 'hud-diag-log-label', entry.label), tag);
          li.append(head, createEl('p', 'hud-diag-log-text', entry.resultText));
          logList.append(li);
        }
        logList.scrollTop = 0;
      }
    }

    // Footer repair button
    repairBtn.dataset.confirmed = String(session.rootCauseConfirmed);
    repairBtn.textContent = session.rootCauseConfirmed
      ? `Confirm Repair (+${DIAGNOSTIC_TUNING.confirmedBonusXp} Bonus XP)`
      : `Blind Repair (+${DIAGNOSTIC_TUNING.blindRepairXp} XP)`;
  }

  function open(data: CabinetInspectorData): void {
    const { machine, fault, assignedTechId } = data;
    if (!fault) return;
    if (machine.diagnosticCase) {
      activeMachineId = machine.id;
      lastData = data;
      render(lastData);
      if (!dialog.open) dialog.showModal();
      return;
    }
    const session = callbacks.onStartSession(machine.id, assignedTechId ?? undefined);
    if (!session) return;

    activeMachineId = machine.id;
    lastData = { ...data, machine: { ...machine, diagnosticSession: session } };
    render(lastData);
    if (!dialog.open) dialog.showModal();
  }

  function refresh(data: CabinetInspectorData | null): void {
    if (!dialog.open || activeMachineId === null) return;
    if (
      !data ||
      data.machine.id !== activeMachineId ||
      (!data.machine.diagnosticCase && (!data.fault || !data.machine.diagnosticSession))
    ) {
      dialog.close();
      return;
    }
    lastData = data;
    render(data);
  }

  function close(): void {
    if (dialog.open) dialog.close();
  }

  return { element: dialog, open, refresh, close };
}
