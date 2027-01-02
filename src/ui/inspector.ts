import './inspector.css';
import {
  DENOM_VALUES,
  HIGH_LIMIT_DENOM_THRESHOLD,
  formatDenom,
  getCabinetBadgeText,
  getEffectiveDenom,
  getEffectiveMaxBet,
  getMachineBaseWager,
  getMachineJackpotProfile,
} from '../sim/cabinetConfig';
import {
  PAR_HOLD_TUNING,
  getCabinetDisplayName,
  getCabinetHoldMetrics,
} from '../sim/cabinets';
import { COMPLIANCE_TUNING } from '../sim/compliance';
import { getSymptomTextForMachine } from '../sim/symptomMatrix';
import { getRebootTime } from '../sim/faults';
import { HR_COMPLIANCE_TUNING } from '../sim/hrCompliance';
import { MACHINE_TUNING } from '../sim/machine';
import { isHardOosBlocker } from '../sim/machineOos';
import type { CoinTestOrigin, CoinTestReason, DenomValue, FaultDef, FaultId, InspectorState, InspectorVisitType, Machine, MachineAuditMode, MachineState, OosReason, PartStock, PartType, ThemeLicense, Ticket } from '../sim/types';
import { createInspectorLicenseSection } from './inspectorLicenseSection';
import { createInspectorOos } from './inspectorOos';
import type { DispatchableStaffItem } from './inspectorOos';
import { createMealLogView } from './mealLogView';
import { PART_LABELS } from './partsPanel';
import { createTimerRing } from './timerRing';

export interface CabinetInspectorData {
  readonly machine: Machine;
  readonly fault: FaultDef | null;
  readonly ticket: Ticket | null;
  readonly inspector: InspectorState;
  readonly assignedTechId: string | null;
  readonly assignedTechName: string | null;
  readonly assignedTechMasteryPct: number;
  readonly partsInventory: Readonly<Record<PartType, PartStock>>;
  readonly eligibleDonorIds: readonly string[];
  readonly dispatchableStaff: readonly DispatchableStaffItem[];
  readonly strictCoinTestActive?: boolean;
  readonly gamingMood?: number;
  readonly waitingForGaming?: number;
  readonly canDismissGaming?: boolean;
  readonly dismissGamingReason?: string;
  readonly hasEligibleAuditorOnShift?: boolean;
  readonly debugRevealHiddenCause?: boolean;
  readonly preferGracefulOos?: boolean;
  readonly licenseInventory?: readonly ThemeLicense[];
  readonly cash?: number;
}

export interface InspectorCallbacks {
  onPrioritize: (machineId: string) => void;
  onTogglePower: (machineId: string) => void;
  onMove: (machineId: string) => void;
  onStore: (machineId: string) => void;
  onScheduleInspector: (type: InspectorVisitType) => void;
  onDismissInspector?: () => void;
  onStartManualDiagnosis: (data: CabinetInspectorData) => void;
  onSwapFromDonor: (targetMachineId: string, donorMachineId: string) => void;
  onRestoreDonor: (machineId: string) => void;
  onTagOos: (machineId: string, reason: OosReason) => void;
  onClearOos: (machineId: string) => void;
  onRequestMachineOos?: (machineId: string, mode: 'immediate' | 'graceful') => void;
  onCancelPendingOos?: (machineId: string) => void;
  onDispatchTech: (techId: string, machineId: string) => void;
  onRunCoinTest?: (machineId: string) => void;
  onForceReopen?: (machineId: string) => void;
  onRequestMachineAudit?: (
    machineId: string,
    mode: MachineAuditMode,
    forceClearSeat?: boolean,
    deferUntilGuestLeaves?: boolean,
  ) => void;
  onCancelMachineAudit?: (machineId: string) => void;
  onRotate?: (machineId: string) => void;
  onSetParHold?: (machineId: string, pct: number) => void;
  onSetDenom?: (machineId: string, denom: DenomValue) => void;
  onConvertTheme?: (machineId: string, targetThemeId: string) => void;
  onKickGuest?: (machineId: string) => void;
  onClose: () => void;
}

export interface CabinetInspectorController {
  readonly element: HTMLElement;
  update: (data: CabinetInspectorData | null) => void;
}

export const FAULT_META: Readonly<Record<FaultId, { label: string; symptom: string }>> = {
  TITO_PAPER_OUT: {
    label: 'TITO Paper Out',
    symptom: 'Ticket printer out of thermal stock.',
  },
  TITO_JAM: {
    label: 'TITO Jam',
    symptom: 'Voucher jammed in printer chute.',
  },
  BILL_VAL_JAM: {
    label: 'Bill Val Jam',
    symptom: 'Currency stuck in validator transport.',
  },
  BILL_VAL_FAIL: {
    label: 'Bill Val Fail',
    symptom: 'Acceptor sensor failed diagnostics.',
  },
  CASHBOX_FULL: {
    label: 'Cashbox Full',
    symptom: 'Bill stacker reached 100% capacity — drop required.',
  },
  DOOR_OPEN_TILT: {
    label: 'Door Open Tilt',
    symptom: 'Main cabinet door latch triggered tilt.',
  },
  BUTTON_STUCK: {
    label: 'Button Stuck',
    symptom: 'Play deck switch stuck engaged.',
  },
  TOUCH_DRIFT: {
    label: 'Touch Drift',
    symptom: 'Screen calibration offset detected.',
  },
  TOUCH_DEAD: {
    label: 'Touch Dead',
    symptom: 'Touch panel unresponsive to input.',
  },
  PSU_FAULT: {
    label: 'PSU Fault',
    symptom: 'Power rail dropped out of spec.',
  },
  RAM_CLEAR_TILT: {
    label: 'RAM Clear Tilt',
    symptom: 'Critical NVRAM fault; reset required.',
  },
};

const COIN_TEST_REASON_LABELS: Readonly<Record<CoinTestReason, string>> = {
  RAM_CLEAR: 'RAM Clear',
  CPU_SWAP: 'CPU Swap',
  SECURE_SETTING: 'Secure Setting',
  INSTALL: 'New Install',
  MOVE: 'Cabinet Move',
  CONVERSION: 'Conversion',
  AUDIT: 'Post-Audit',
  FINE: 'Post-Fine',
  MANUAL: 'Manual',
};

const COIN_TEST_ORIGIN_LABELS: Readonly<Record<CoinTestOrigin, string>> = {
  audit: 'Post-Audit',
  fine: 'Post-Fine',
  config: 'Config',
  repair: 'Repair',
  manual: 'Manual',
};

const FAULT_VISIBLE_STATES: readonly MachineState[] = [
  'FAULTED',
  'DIAGNOSING',
  'AWAITING_PART',
  'AWAITING_INSPECTOR',
  'REPAIRING',
  'OUT_OF_SERVICE',
];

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

function wearTone(pct: number): string {
  if (pct >= 80) return 'high';
  if (pct >= 55) return 'warn';
  return 'ok';
}

export function createCabinetInspector(
  callbacks: InspectorCallbacks,
): CabinetInspectorController {
  let currentMachineId: string | null = null;
  let lastData: CabinetInspectorData | null = null;
  let armedSeatAuditMode: MachineAuditMode | null = null;
  let canPrioritize = false;
  let canTogglePower = false;
  let canRelocate = false;
  let canMove = false;
  let canRotate = false;
  let canClearSeat = false;
  let canScheduleStandard = false;
  let canScheduleEmergency = false;
  let canRestoreDonor = false;
  let canSwapDonor = false;
  let lastDonorSig = '';

  const panel = createEl('aside', 'hud-inspector');
  panel.setAttribute('aria-label', 'Cabinet inspector');
  panel.hidden = true;
  panel.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
  });

  // Header
  const header = createEl('div', 'hud-inspector-header');
  const titleWrap = createEl('div', 'hud-inspector-title-wrap');
  const idEl = createEl('span', 'hud-inspector-id', '');
  const metaEl = createEl('span', 'hud-inspector-meta', '');
  const stateBadge = createEl('span', 'hud-inspector-state', '');
  titleWrap.append(idEl, metaEl, stateBadge);

  const closeBtn = createEl('button', 'hud-inspector-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close cabinet inspector');
  closeBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    callbacks.onClose();
  });
  header.append(titleWrap, closeBtn);

  // Compact Overview / MEAL Log tabs
  const tabBar = createEl('div', 'hud-inspector-tabs');
  const overviewTabBtn = createEl('button', 'hud-btn hud-inspector-tab', 'Overview');
  const mealTabBtn = createEl('button', 'hud-btn hud-inspector-tab', 'MEAL (0)');
  overviewTabBtn.type = mealTabBtn.type = 'button';
  overviewTabBtn.dataset.tooltip = 'Cabinet status, hold metrics, faults, and controls';
  mealTabBtn.dataset.tooltip = 'Machine Entry & Access Log (color-coded by role)';
  tabBar.append(overviewTabBtn, mealTabBtn);

  const overviewPane = createEl('div', 'hud-inspector-pane');
  const mealLogView = createMealLogView();
  mealLogView.element.hidden = true;

  const selectTab = (tab: 'overview' | 'meal'): void => {
    overviewTabBtn.setAttribute('aria-pressed', String(tab === 'overview'));
    mealTabBtn.setAttribute('aria-pressed', String(tab === 'meal'));
    overviewPane.hidden = tab !== 'overview';
    mealLogView.element.hidden = tab !== 'meal';
  };
  overviewTabBtn.addEventListener('click', () => selectTab('overview'));
  mealTabBtn.addEventListener('click', () => selectTab('meal'));
  selectTab('overview');

  // Metrics strip (Uptime %, Net Profit, Faults, Repeat Issue badge)
  const metricsStrip = createEl('div', 'hud-inspector-metrics');
  const mkMetric = (label: string): { box: HTMLDivElement; val: HTMLSpanElement } => {
    const box = createEl('div', 'hud-metric-cell');
    const val = createEl('span', 'hud-metric-val', '—');
    box.append(createEl('span', 'hud-metric-lbl', label), val);
    return { box, val };
  };
  const uptimeMetric = mkMetric('Uptime');
  uptimeMetric.box.dataset.tooltip = 'Share of shift time this cabinet was operational';
  const profitMetric = mkMetric('Net Profit');
  profitMetric.box.dataset.tooltip = 'Total revenue minus repair costs';
  const faultsMetric = mkMetric('Faults');
  faultsMetric.box.dataset.tooltip = 'Total recorded faults on this cabinet';
  metricsStrip.append(uptimeMetric.box, profitMetric.box, faultsMetric.box);

  const repeatBadge = createEl('div', 'hud-repeat-badge', 'REPEAT ISSUE FLAGGED');
  repeatBadge.hidden = true;

  // Fault detail block
  const faultBox = createEl('div', 'hud-inspector-fault');
  faultBox.hidden = true;
  const faultTop = createEl('div', 'hud-inspector-fault-top');
  const faultNameEl = createEl('span', 'hud-inspector-fault-name', '');
  const faultTicketEl = createEl('span', 'hud-inspector-ticket-tag', '');
  faultTop.append(faultNameEl, faultTicketEl);
  const faultCodeEl = createEl('span', 'hud-inspector-fault-code', '');
  const faultSymptomEl = createEl('p', 'hud-inspector-fault-symptom', '');
  faultBox.append(faultTop, faultCodeEl, faultSymptomEl);

  // Progress meters
  const meters = createEl('div', 'hud-inspector-meters');

  const wearRow = createEl('div', 'hud-meter-row');
  const wearHeader = createEl('div', 'hud-meter-header');
  const wearLabel = createEl('label', 'hud-meter-label', 'Wear');
  wearLabel.htmlFor = 'hud-wear-progress';
  const wearVal = createEl('span', 'hud-meter-value', '0%');
  wearHeader.append(wearLabel, wearVal);
  const wearBar = document.createElement('progress');
  wearBar.id = 'hud-wear-progress';
  wearBar.className = 'hud-progress';
  wearBar.max = 100;
  wearBar.value = 0;
  wearRow.append(wearHeader, wearBar);

  const frustRow = createEl('div', 'hud-meter-row');
  frustRow.hidden = true;
  const frustHeader = createEl('div', 'hud-meter-header');
  const frustLabel = createEl('label', 'hud-meter-label', 'Patron Frustration');
  frustLabel.htmlFor = 'hud-frust-progress';
  const frustVal = createEl('span', 'hud-meter-value', '0%');
  frustHeader.append(frustLabel, frustVal);
  const frustBar = document.createElement('progress');
  frustBar.id = 'hud-frust-progress';
  frustBar.className = 'hud-progress hud-progress-frust';
  frustBar.max = 100;
  frustBar.value = 0;
  frustRow.append(frustHeader, frustBar);

  meters.append(wearRow, frustRow);

  // Reboot countdown panel (shown only when REBOOTING)
  const rebootBox = createEl('div', 'hud-inspector-reboot');
  rebootBox.hidden = true;
  const rebootRing = createTimerRing({ size: 30, showText: true, tone: 'accent', ariaLabel: 'Cabinet reboot countdown' });
  const rebootNote = createEl('span', 'hud-reboot-note', 'Rebooting cabinet...');
  rebootBox.append(rebootRing.element, rebootNote);

  // Jackpot lockup panel (shown only when JACKPOT_LOCKUP)
  const jackpotBox = createEl('div', 'hud-inspector-jackpot');
  jackpotBox.hidden = true;
  const jackpotNote = createEl('p', 'hud-jackpot-note', '');
  jackpotBox.append(jackpotNote);

  // Par / Hold & Actual vs. Theo panel (with Denom selector)
  let currentParPct = 8;
  let currentDenom: DenomValue = 0.25;
  let canEditDenom = false;
  const holdBox = createEl('div', 'hud-inspector-hold');

  const denomRow = createEl('div', 'hud-denom-row');
  const denomHead = createEl('div', 'hud-hold-top');
  denomHead.append(createEl('span', 'hud-hold-lbl', 'Denom'));
  const maxBetMetaEl = createEl('span', 'hud-denom-meta', 'Max 5 cr · $1.25/spin');
  denomHead.append(maxBetMetaEl);
  const denomStrip = createEl('div', 'hud-denom-strip');
  const denomButtons = new Map<DenomValue, HTMLButtonElement>();
  for (const val of DENOM_VALUES) {
    const btn = createEl('button', 'hud-btn hud-denom-btn', formatDenom(val));
    btn.type = 'button';
    btn.setAttribute('aria-pressed', 'false');
    btn.dataset.tooltip = val >= HIGH_LIMIT_DENOM_THRESHOLD
      ? `Set denom to ${formatDenom(val)} (triggers NEEDS COIN TEST; crossing $5 flags Gaming seal check)`
      : `Set denom to ${formatDenom(val)} (triggers NEEDS COIN TEST)`;
    btn.addEventListener('click', () => {
      if (!canEditDenom || currentMachineId === null || val === currentDenom) return;
      callbacks.onSetDenom?.(currentMachineId, val);
    });
    denomButtons.set(val, btn);
    denomStrip.append(btn);
  }
  denomRow.append(denomHead, denomStrip);

  const holdTop = createEl('div', 'hud-hold-top');
  holdTop.append(createEl('span', 'hud-hold-lbl', 'Par / Hold %'));
  const parControls = createEl('div', 'hud-par-controls');
  const parDownBtn = createEl('button', 'hud-btn hud-par-btn', '−');
  const parValEl = createEl('span', 'hud-par-val', '8.0%');
  const parUpBtn = createEl('button', 'hud-btn hud-par-btn', '+');
  parDownBtn.type = parUpBtn.type = 'button';
  parDownBtn.setAttribute('aria-label', 'Decrease Par Hold percent');
  parUpBtn.setAttribute('aria-label', 'Increase Par Hold percent');
  parDownBtn.dataset.tooltip = 'Decrease Par/Hold % (triggers NEEDS COIN TEST)';
  parUpBtn.dataset.tooltip = 'Increase Par/Hold % (triggers NEEDS COIN TEST)';
  parDownBtn.addEventListener('click', () => {
    if (!currentMachineId || parDownBtn.getAttribute('aria-disabled') === 'true') return;
    callbacks.onSetParHold?.(currentMachineId, currentParPct - PAR_HOLD_TUNING.stepPct);
  });
  parUpBtn.addEventListener('click', () => {
    if (!currentMachineId || parUpBtn.getAttribute('aria-disabled') === 'true') return;
    callbacks.onSetParHold?.(currentMachineId, currentParPct + PAR_HOLD_TUNING.stepPct);
  });
  parControls.append(parDownBtn, parValEl, parUpBtn);
  holdTop.append(parControls);

  const holdMetrics = createEl('div', 'hud-inspector-metrics');
  const mkHoldCell = (lbl: string): HTMLSpanElement => {
    const cell = createEl('div', 'hud-metric-cell');
    const val = createEl('span', 'hud-metric-val', '$0');
    cell.append(createEl('span', 'hud-metric-lbl', lbl), val);
    holdMetrics.append(cell);
    return val;
  };
  const theoWinVal = mkHoldCell('Theo Win');
  theoWinVal.parentElement!.dataset.tooltip = 'Expected house win (Coin-In × Par/Hold %)';
  const actualWinVal = mkHoldCell('Actual Win');
  actualWinVal.parentElement!.dataset.tooltip = 'Actual house win (Coin-In − Payouts)';
  const varPctVal = mkHoldCell('Variance');
  varPctVal.parentElement!.dataset.tooltip = 'Actual hold % minus Par/Hold %';
  holdBox.append(denomRow, holdTop, holdMetrics);

  // Compliance / Single-Machine Audit panel
  const auditBox = createEl('div', 'hud-inspector-audit');
  const auditHead = createEl('div', 'hud-audit-row-head');
  const auditStatusBadge = createEl('span', 'hud-audit-row-badge', 'Unverified');
  auditHead.append(createEl('span', 'hud-audit-row-lbl', 'Audit'), auditStatusBadge);
  const auditActions = createEl('div', 'hud-audit-row-actions');
  const auditRemediateBtn = createEl('button', 'hud-btn hud-inspector-btn hud-audit-row-btn', 'Audit & Remediate');
  const auditSpotBtn = createEl('button', 'hud-btn hud-inspector-btn hud-audit-row-spot', 'Spot Audit');
  const auditCancelBtn = createEl('button', 'hud-btn hud-inspector-btn hud-audit-row-cancel', 'Cancel Audit');
  auditRemediateBtn.type = auditSpotBtn.type = auditCancelBtn.type = 'button';
  auditCancelBtn.hidden = true;
  const triggerAuditClick = (mode: MachineAuditMode): void => {
    const btn = mode === 'remediate' ? auditRemediateBtn : auditSpotBtn;
    if (btn.getAttribute('aria-disabled') === 'true' || !currentMachineId || !lastData) return;
    const occupied = lastData.machine.patronId !== null || lastData.machine.state === 'IN_USE';
    if (occupied && lastData.preferGracefulOos !== false && !isHardOosBlocker(lastData.machine)) {
      armedSeatAuditMode = null;
      callbacks.onRequestMachineAudit?.(currentMachineId, mode, false, true);
      return;
    }
    if (occupied && armedSeatAuditMode !== mode) {
      armedSeatAuditMode = mode;
      btn.textContent = mode === 'remediate' ? 'Clear Seat & Audit' : 'Clear Seat & Spot';
      return;
    }
    armedSeatAuditMode = null;
    callbacks.onRequestMachineAudit?.(currentMachineId, mode, occupied);
  };
  auditRemediateBtn.addEventListener('click', () => triggerAuditClick('remediate'));
  auditSpotBtn.addEventListener('click', () => triggerAuditClick('audit_only'));
  auditCancelBtn.addEventListener('click', () => {
    armedSeatAuditMode = null;
    if (currentMachineId) callbacks.onCancelMachineAudit?.(currentMachineId);
  });
  auditActions.append(auditRemediateBtn, auditSpotBtn, auditCancelBtn);
  auditBox.append(auditHead, auditActions);

  // Coin-test compliance gate panel
  const coinTestBox = createEl('div', 'hud-inspector-cointest');
  coinTestBox.hidden = true;
  const coinTestBadges = createEl('div', 'hud-cointest-badges');
  const coinTestOriginBadge = createEl('span', 'hud-cointest-badge', '');
  const coinTestFailBadge = createEl('span', 'hud-cointest-badge hud-cointest-badge-fail', '');
  coinTestFailBadge.hidden = true;
  const coinTestSeniorBadge = createEl('span', 'hud-cointest-badge hud-cointest-badge-senior', 'Tech II / Lead Required');
  coinTestSeniorBadge.hidden = true;
  coinTestBadges.append(coinTestOriginBadge, coinTestFailBadge, coinTestSeniorBadge);
  const coinTestNote = createEl('p', 'hud-cointest-note', '');
  const coinTestFailReason = createEl('p', 'hud-cointest-fail-reason', '');
  coinTestFailReason.hidden = true;
  const coinTestActions = createEl('div', 'hud-cointest-actions');
  const coinTestBtn = createEl('button', 'hud-btn hud-inspector-btn hud-cointest-btn', `Queue Coin Test (${HR_COMPLIANCE_TUNING.coinTestDurationSec}s)`);
  const forceOpenBtn = createEl('button', 'hud-btn hud-inspector-btn hud-cointest-force', `Force Open (-$${HR_COMPLIANCE_TUNING.coinTestSkipFineCash})`);
  coinTestBtn.type = forceOpenBtn.type = 'button';
  coinTestBtn.dataset.tooltip = 'Queue a tech to run a compliance coin test and sign MEAL in red ink';
  forceOpenBtn.dataset.tooltip = 'Reopen immediately without coin test (triggers Gaming fine & rep penalty)';
  coinTestBtn.addEventListener('click', () => {
    if (coinTestBtn.getAttribute('aria-disabled') === 'true') return;
    if (currentMachineId) callbacks.onRunCoinTest?.(currentMachineId);
  });
  forceOpenBtn.addEventListener('click', () => {
    if (forceOpenBtn.getAttribute('aria-disabled') === 'true') return;
    if (currentMachineId) callbacks.onForceReopen?.(currentMachineId);
  });
  coinTestActions.append(coinTestBtn, forceOpenBtn);
  coinTestBox.append(coinTestBadges, coinTestNote, coinTestFailReason, coinTestActions);

  // Gaming inspector compliance panel (shown only when AWAITING_INSPECTOR)
  const complianceBox = createEl('div', 'hud-inspector-compliance');
  complianceBox.hidden = true;
    const complianceHead = createEl('div', 'hud-compliance-head');
  const complianceRing = createTimerRing({ size: 20, showText: false, tone: 'warn', ariaLabel: 'Gaming inspector timer' });
  complianceRing.element.hidden = true;
  const complianceNote = createEl('p', 'hud-compliance-note', '');
  const complianceMoodBadge = createEl('span', 'hud-gaming-mood-inline', '');
  complianceMoodBadge.hidden = true;
  complianceHead.append(complianceRing.element, complianceNote, complianceMoodBadge);
  const complianceActions = createEl('div', 'hud-compliance-actions');

  const standardBoardBtn = createEl('button', 'hud-btn hud-inspector-btn hud-compliance-btn', 'Schedule Standard');
  standardBoardBtn.type = 'button';
  standardBoardBtn.addEventListener('click', () => {
    if (!canScheduleStandard) return;
    callbacks.onScheduleInspector('STANDARD');
  });

  const emergencyBoardBtn = createEl('button', 'hud-btn hud-inspector-btn hud-compliance-btn hud-compliance-emergency', 'Emergency Call-In');
  emergencyBoardBtn.type = 'button';
  emergencyBoardBtn.addEventListener('click', () => {
    if (!canScheduleEmergency) return;
    callbacks.onScheduleInspector('EMERGENCY');
  });

  const dismissBoardBtn = createEl('button', 'hud-btn hud-inspector-btn hud-compliance-btn', 'Dismiss Gaming');
  dismissBoardBtn.type = 'button';
  dismissBoardBtn.hidden = true;
  dismissBoardBtn.addEventListener('click', () => {
    if (dismissBoardBtn.getAttribute('aria-disabled') === 'true') return;
    callbacks.onDismissInspector?.();
  });

  complianceActions.append(standardBoardBtn, emergencyBoardBtn, dismissBoardBtn);
  complianceBox.append(complianceHead, complianceActions);

  // Interactive Diagnostic Workbench CTA
  const diagnoseBtn = createEl('button', 'hud-btn hud-inspector-btn hud-diagnose-btn', 'Diagnostic Workbench');
  diagnoseBtn.type = 'button';
  diagnoseBtn.hidden = true;
  diagnoseBtn.dataset.tooltip = 'Open Interactive Diagnostic Workbench';
  diagnoseBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (lastData !== null && lastData.fault !== null) {
      callbacks.onStartManualDiagnosis(lastData);
    }
  });

  // Swaptronics donor picker (shown when cabinet needs a part)
  const swapBox = createEl('div', 'hud-inspector-swap');
  swapBox.hidden = true;
  const swapLabel = createEl('label', 'hud-swap-label', 'Swap from donor:');
  swapLabel.htmlFor = 'hud-donor-select';
  const swapRow = createEl('div', 'hud-swap-row');
  const donorSelect = document.createElement('select');
  donorSelect.id = 'hud-donor-select';
  donorSelect.className = 'hud-donor-select';
  const swapBtn = createEl('button', 'hud-btn hud-inspector-btn hud-swap-btn', 'Swap from Donor');
  swapBtn.type = 'button';
  swapBtn.addEventListener('click', () => {
    if (!canSwapDonor || currentMachineId === null || !donorSelect.value) return;
    callbacks.onSwapFromDonor(currentMachineId, donorSelect.value);
  });
  swapRow.append(donorSelect, swapBtn);
  swapBox.append(swapLabel, swapRow);

  // Parts Donor backfill panel (shown when inspecting a PARTS_DONOR cabinet)
  const donorBox = createEl('div', 'hud-inspector-donor');
  donorBox.hidden = true;
  const donorNote = createEl('p', 'hud-donor-note', '');
  const restoreBtn = createEl('button', 'hud-btn hud-inspector-btn hud-restore-btn', 'Restore from Stock');
  restoreBtn.type = 'button';
  restoreBtn.addEventListener('click', () => {
    if (!canRestoreDonor || currentMachineId === null) return;
    callbacks.onRestoreDonor(currentMachineId);
  });
  donorBox.append(donorNote, restoreBtn);

  // Action buttons
  const actions = createEl('div', 'hud-inspector-actions');
  const priorityBtn = createEl('button', 'hud-btn hud-inspector-btn', 'Priority Dispatch');
  priorityBtn.type = 'button';
  priorityBtn.setAttribute('aria-disabled', 'true');
  priorityBtn.addEventListener('click', () => {
    if (!canPrioritize || currentMachineId === null) return;
    callbacks.onPrioritize(currentMachineId);
  });

  const powerBtn = createEl('button', 'hud-btn hud-inspector-btn', 'Power Off');
  powerBtn.type = 'button';
  powerBtn.setAttribute('aria-disabled', 'true');
  powerBtn.addEventListener('click', () => {
    if (!canTogglePower || currentMachineId === null) return;
    callbacks.onTogglePower(currentMachineId);
  });

  const moveBtn = createEl('button', 'hud-btn hud-inspector-btn', 'Move');
  moveBtn.type = 'button';
  moveBtn.setAttribute('aria-disabled', 'true');
  moveBtn.addEventListener('click', () => {
    if (!canMove || currentMachineId === null) return;
    callbacks.onMove(currentMachineId);
  });

  const rotateBtn = createEl('button', 'hud-btn hud-inspector-btn', 'Rotate (S)');
  rotateBtn.type = 'button';
  rotateBtn.dataset.tooltip = 'Cabinets can only be rotated while moving or installing';
  rotateBtn.addEventListener('click', () => {
    if (!canRotate || currentMachineId === null) return;
    callbacks.onRotate?.(currentMachineId);
  });

  const clearSeatBtn = createEl('button', 'hud-btn hud-inspector-btn', 'Clear Seat');
  clearSeatBtn.type = 'button';
  clearSeatBtn.setAttribute('aria-disabled', 'true');
  clearSeatBtn.addEventListener('click', () => {
    if (!canClearSeat || currentMachineId === null) return;
    callbacks.onKickGuest?.(currentMachineId);
  });

  const storeBtn = createEl('button', 'hud-btn hud-inspector-btn', 'To Storage');
  storeBtn.type = 'button';
  storeBtn.setAttribute('aria-disabled', 'true');
  storeBtn.addEventListener('click', () => {
    if (!canRelocate || currentMachineId === null) return;
    callbacks.onStore(currentMachineId);
  });

  const licenseSection = createInspectorLicenseSection(callbacks.onConvertTheme);

  const inspectorOos = createInspectorOos({
    onTagOos: callbacks.onTagOos,
    onClearOos: callbacks.onClearOos,
    onDispatchTech: callbacks.onDispatchTech,
    onRequestOos: callbacks.onRequestMachineOos,
    onCancelPendingOos: callbacks.onCancelPendingOos,
  });

  actions.append(priorityBtn, powerBtn, moveBtn, rotateBtn, clearSeatBtn, storeBtn, inspectorOos.oosActionsWrap);
  overviewPane.append(
    metricsStrip,
    holdBox,
    licenseSection.element,
    repeatBadge,
    inspectorOos.oosElement,
    inspectorOos.pendingOosElement,
    jackpotBox,
    faultBox,
    diagnoseBtn,
    inspectorOos.dispatchElement,
    swapBox,
    donorBox,
    rebootBox,
    auditBox,
    coinTestBox,
    complianceBox,
    meters,
    actions,
  );
  panel.append(header, tabBar, overviewPane, mealLogView.element);

  function update(data: CabinetInspectorData | null): void {
    if (data === null) {
      currentMachineId = null;
      lastData = null;
      armedSeatAuditMode = null;
      canPrioritize = false;
      canTogglePower = false;
      canRelocate = false;
      canMove = false;
      canScheduleStandard = false;
      canScheduleEmergency = false;
      canRestoreDonor = false;
      canSwapDonor = false;
      diagnoseBtn.hidden = true;
      swapBox.hidden = true;
      donorBox.hidden = true;
      rebootBox.hidden = true;
      jackpotBox.hidden = true;
      coinTestBox.hidden = true;
      licenseSection.update(null, [], 0);
      inspectorOos.update(null, []);
      panel.hidden = true;
      return;
    }

    const { machine, fault, ticket, inspector, partsInventory, eligibleDonorIds, dispatchableStaff } = data;
    licenseSection.update(machine, data.licenseInventory ?? [], data.cash ?? 0);
    inspectorOos.update(machine, dispatchableStaff, data.preferGracefulOos ?? true);
    lastData = data;
    currentMachineId = machine.id;
    panel.hidden = false;

    idEl.textContent = getCabinetDisplayName(machine);
    const facing = machine.facing ?? 'S';
    metaEl.textContent = `${machine.id.toUpperCase()} · ${getCabinetBadgeText(machine)} · ${facing}`;
    currentDenom = getEffectiveDenom(machine);
    const maxBet = getEffectiveMaxBet(machine);
    const baseWager = getMachineBaseWager(machine);
    const wagerFmt = baseWager < 1 ? `${Math.round(baseWager * 100)}¢` : `$${baseWager.toFixed(baseWager % 1 === 0 ? 0 : 2)}`;
    maxBetMetaEl.textContent = `Max ${maxBet} cr · ${wagerFmt}/spin`;
    canEditDenom = !machine.pendingInstall && !machine.pendingRemoval;
    for (const val of DENOM_VALUES) {
      const btn = denomButtons.get(val)!;
      btn.setAttribute('aria-pressed', String(val === currentDenom));
      btn.setAttribute('aria-disabled', String(!canEditDenom));
    }
    rotateBtn.textContent = `Rotate (${facing})`;
    canRotate = Boolean(machine.pendingInstall);
    rotateBtn.setAttribute('aria-disabled', String(!canRotate));
    rotateBtn.dataset.tooltip = canRotate
      ? 'Rotate cabinet front facing (Hotkey: R)'
      : 'Cabinets can only be rotated while moving or installing';

    const hold = getCabinetHoldMetrics(machine);
    currentParPct = hold.parHoldPct;
    parValEl.textContent = `${hold.parHoldPct.toFixed(1)}%`;
    parDownBtn.setAttribute('aria-disabled', String(hold.parHoldPct <= PAR_HOLD_TUNING.minParHoldPct));
    parUpBtn.setAttribute('aria-disabled', String(hold.parHoldPct >= PAR_HOLD_TUNING.maxParHoldPct));
    const fmtUsd = (v: number): string => (v < 0 ? `-$${Math.abs(Math.round(v)).toLocaleString()}` : `$${Math.round(v).toLocaleString()}`);
    theoWinVal.textContent = fmtUsd(hold.theoWin);
    actualWinVal.textContent = fmtUsd(hold.actualWin);
    actualWinVal.dataset.tone = hold.actualWin < 0 ? 'neg' : 'pos';
    varPctVal.textContent = `${hold.variancePct >= 0 ? '+' : ''}${hold.variancePct.toFixed(1)}%`;
    varPctVal.dataset.tone = hold.variancePct < -1 ? 'neg' : hold.variancePct > 1 ? 'pos' : '';

    const isJackpot = machine.state === 'JACKPOT_LOCKUP';
    jackpotBox.hidden = !isJackpot;
    if (isJackpot) {
      const amt = Math.round(machine.pendingPayoutAmount ?? getMachineJackpotProfile(machine).threshold);
      jackpotBox.dataset.lowcash = String(Boolean(machine.needsPayout));
      jackpotNote.textContent = machine.needsPayout
        ? `NEEDS PAYOUT ($${amt.toLocaleString()}) — insufficient casino cash to complete hand-pay.`
        : `JACKPOT LOCKUP ($${amt.toLocaleString()}) — awaiting Attendant/Tech hand-pay reset.`;
    }
    stateBadge.textContent = machine.pendingRemoval
      ? 'REMOVAL QUEUED'
      : machine.pendingInstall
        ? 'INSTALL QUEUED'
        : machine.diagnosticCase?.isRepeatCall
          ? `REPEAT CALL ×${Math.max(1, machine.diagnosticCase.repeatCount)}`
          : machine.diagnosticCase?.stumpedByTechId
            ? 'STUMPED'
            : machine.state === 'AWAITING_INSPECTOR'
              ? 'AWAITING GAMING'
              : machine.state.replaceAll('_', ' ');
    stateBadge.dataset.state = machine.pendingRemoval
      ? 'REPAIRING'
      : machine.pendingInstall
        ? 'REBOOTING'
        : machine.state;

    const showFault = fault !== null && FAULT_VISIBLE_STATES.includes(machine.state);
    const mLog = machine.mealLog ?? [];
    mealTabBtn.textContent = `MEAL (${mLog.length})`;
    mealLogView.update(mLog);

    const mx = machine.metrics;
    const totalSec = (mx?.uptimeSec ?? 0) + (mx?.downtimeSec ?? 0);
    uptimeMetric.val.textContent = totalSec > 0 ? `${Math.round(((mx?.uptimeSec ?? 0) / totalSec) * 100)}%` : '100%';
    const netProfit = Math.round((mx?.totalRevenue ?? machine.totalRevenue) - (mx?.totalRepairCost ?? 0));
    profitMetric.val.textContent = netProfit < 0 ? `-$${Math.abs(netProfit)}` : `$${netProfit}`;
    profitMetric.val.dataset.tone = netProfit < 0 ? 'neg' : 'pos';
    faultsMetric.val.textContent = String(mx?.faultCount ?? 0);
    repeatBadge.hidden = !mx?.rootCauseFlagged;
    if (mx?.rootCauseFlagged) {
      repeatBadge.textContent = mx.flaggedFaultId
        ? `REPEAT ISSUE: ${mx.flaggedFaultId}`
        : 'REPEAT ISSUE FLAGGED';
    }
    const isIdentified =
      Boolean(machine.faultIdentified) ||
      Boolean(machine.diagnosticSession?.rootCauseConfirmed) ||
      machine.state === 'AWAITING_PART' ||
      machine.state === 'AWAITING_INSPECTOR' ||
      machine.state === 'REPAIRING' ||
      (machine.state === 'OUT_OF_SERVICE' &&
        (machine.oosReason === 'NO_PARTS' || machine.oosReason === 'AWAITING_BOARD'));

    faultBox.hidden = !showFault;
    if (showFault && fault !== null) {
      if (isIdentified) {
        const meta = FAULT_META[fault.id];
        faultNameEl.textContent = meta.label;
        faultCodeEl.textContent = `${fault.id} · SEV ${fault.severity}`;
        faultSymptomEl.textContent = meta.symptom;
      } else {
        faultNameEl.textContent = 'Unidentified Tilt';
        faultCodeEl.textContent = `SYMPTOM · SEV ${fault.severity}`;
        faultSymptomEl.textContent = getSymptomTextForMachine(machine);
      }
      if (ticket?.needsEscalation) {
        faultTicketEl.textContent = 'STUMPED';
        faultTicketEl.dataset.tone = 'escalation';
      } else if (ticket?.status === 'ASSIGNED') {
        faultTicketEl.textContent = 'CLAIMED';
        faultTicketEl.dataset.tone = 'ok';
      } else if (ticket?.priorityBoost) {
        faultTicketEl.textContent = 'PRIORITY';
        faultTicketEl.dataset.tone = 'priority';
      } else if (ticket !== null) {
        faultTicketEl.textContent = 'OPEN';
        faultTicketEl.dataset.tone = 'warn';
      } else {
        faultTicketEl.textContent = '';
        faultTicketEl.dataset.tone = '';
      }
    }

    const canOpenWorkbench =
      (showFault && fault !== null && machine.state !== 'REPAIRING') ||
      Boolean(machine.diagnosticCase);
    diagnoseBtn.hidden = !canOpenWorkbench;
    if (canOpenWorkbench) {
      diagnoseBtn.textContent = machine.diagnosticCase
        ? machine.diagnosticCase.isRepeatCall
          ? 'Workbench v2 (Repeat Call)'
          : machine.diagnosticCase.stumpedByTechId
            ? 'Workbench v2 (Stumped)'
            : 'Diagnostic Workbench v2'
        : machine.diagnosticSession
          ? 'Resume Workbench'
          : ticket?.needsEscalation
            ? 'Diagnostic Workbench (Stumped)'
            : 'Diagnostic Workbench';
    }

    // Swaptronics donor picker
    const reqPart = fault?.requiredPart ?? null;
    const showSwap =
      isIdentified &&
      reqPart !== null &&
      (machine.state === 'AWAITING_PART' ||
        ((machine.state === 'FAULTED' ||
          machine.state === 'DIAGNOSING' ||
          (machine.state === 'OUT_OF_SERVICE' && machine.oosReason === 'NO_PARTS')) &&
          partsInventory[reqPart].good === 0)) &&
      !(fault?.requiresGamingBoard && !machine.inspectorCleared);
    swapBox.hidden = !showSwap;
    if (showSwap && reqPart !== null) {
      swapLabel.textContent = `Swap ${PART_LABELS[reqPart]} from donor:`;
      const sig = eligibleDonorIds.join(',');
      if (sig !== lastDonorSig && document.activeElement !== donorSelect) {
        lastDonorSig = sig;
        const prev = donorSelect.value;
        donorSelect.replaceChildren();
        for (const id of eligibleDonorIds) {
          const opt = document.createElement('option');
          opt.value = id;
          opt.textContent = id.toUpperCase();
          donorSelect.append(opt);
        }
        if (eligibleDonorIds.includes(prev)) donorSelect.value = prev;
      }
      canSwapDonor = eligibleDonorIds.length > 0 && ticket !== null;
      donorSelect.disabled = !canSwapDonor;
      swapBtn.setAttribute('aria-disabled', String(!canSwapDonor));
      if (canSwapDonor) delete swapBtn.dataset.tooltip;
      else swapBtn.dataset.tooltip = 'No idle/active donor cabinets available';
    } else {
      canSwapDonor = false;
    }

    // Parts Donor backfill box
    const isDonor = machine.state === 'PARTS_DONOR';
    donorBox.hidden = !isDonor;
    if (isDonor && machine.missingPart !== undefined) {
      const goodStock = partsInventory[machine.missingPart].good;
      donorNote.textContent = `Missing: ${PART_LABELS[machine.missingPart]} (${goodStock} in stock)`;
      canRestoreDonor = goodStock > 0;
      restoreBtn.setAttribute('aria-disabled', String(!canRestoreDonor));
      if (canRestoreDonor) delete restoreBtn.dataset.tooltip;
      else restoreBtn.dataset.tooltip = 'Order or refurbish replacement part first';
    } else {
      canRestoreDonor = false;
    }

    const wearPct = Math.max(0, Math.min(100, Math.round(machine.wear)));
    wearVal.textContent = `${wearPct}%`;
    wearBar.value = wearPct;
    wearBar.dataset.tone = wearTone(wearPct);

    const showFrust = machine.patronId !== null || machine.state === 'FAULTED';
    frustRow.hidden = !showFrust;
    if (showFrust) {
      const frustPct = Math.max(
        0,
        Math.min(100, Math.round((machine.frustrationSec / MACHINE_TUNING.maxFrustrationSec) * 100)),
      );
      frustVal.textContent = `${frustPct}%`;
      frustBar.value = frustPct;
      frustBar.dataset.tone = frustPct >= 70 ? 'high' : frustPct >= 35 ? 'warn' : 'ok';
    }

    const isRebooting = machine.state === 'REBOOTING' && fault !== null;
    rebootBox.hidden = !isRebooting;
    if (isRebooting && fault !== null) {
      rebootRing.update(machine.rebootRemainingSec, getRebootTime(fault), 'accent');
    }

    // Compliance / Single-Machine Audit box
    if (currentMachineId !== machine.id) armedSeatAuditMode = null;
    const isPendingAudit = Boolean(machine.pendingAudit);
    const isHeldGaming =
      machine.state === 'AWAITING_INSPECTOR' ||
      (machine.state === 'OUT_OF_SERVICE' &&
        (machine.oosReason === 'AWAITING_BOARD' || machine.oosReason === 'gaming'));
    const hasOpenMeal = (machine.mealLog ?? []).some((e) => e.missedSignOff === true);
    const isFineHold =
      machine.state === 'OUT_OF_SERVICE' &&
      (machine.oosReason === 'fine' || machine.oosReason === 'GAMING_SHUTDOWN');

    if (isPendingAudit) {
      auditStatusBadge.textContent = machine.pendingAudit?.assignedTechId
        ? 'Audit In Progress'
        : 'Audit Queued';
      auditStatusBadge.dataset.tone = 'accent';
    } else if (isHeldGaming) {
      auditStatusBadge.textContent = 'Held for Gaming';
      auditStatusBadge.dataset.tone = 'danger';
    } else if (machine.needsCoinTest && machine.lastAudited) {
      auditStatusBadge.textContent = 'Awaiting Coin Test';
      auditStatusBadge.dataset.tone = 'warn';
    } else if (machine.lastAudited?.status === 'verified' && !hasOpenMeal && !isFineHold) {
      auditStatusBadge.textContent = `Verified (Day ${machine.lastAudited.day})`;
      auditStatusBadge.dataset.tone = 'ok';
    } else if (machine.lastAudited?.status === 'flagged' || hasOpenMeal || isFineHold || machine.unflaggedSealIssue) {
      auditStatusBadge.textContent = 'Flagged';
      auditStatusBadge.dataset.tone = 'warn';
    } else {
      auditStatusBadge.textContent = 'Unverified';
      auditStatusBadge.dataset.tone = '';
    }

    auditRemediateBtn.hidden = isPendingAudit;
    auditSpotBtn.hidden = isPendingAudit;
    auditCancelBtn.hidden = !isPendingAudit;

    if (!isPendingAudit) {
      const hasAuditor = data.hasEligibleAuditorOnShift ?? true;
      const isMidRepair =
        machine.state === 'DIAGNOSING' ||
        machine.state === 'REPAIRING' ||
        machine.state === 'REBOOTING';
      const isDisputed = Boolean(machine.diagnosticCase?.disputedJackpot);
      const isOccupied = machine.patronId !== null || machine.state === 'IN_USE';
      const baseDisabled = !hasAuditor || isMidRepair || Boolean(machine.pendingInstall || machine.pendingRemoval);
      const remDisabled = baseDisabled || isDisputed;

      auditRemediateBtn.setAttribute('aria-disabled', String(remDisabled));
      auditSpotBtn.setAttribute('aria-disabled', String(baseDisabled));

      const baseReason = !hasAuditor
        ? 'Requires an active Lead Tech or Tech II on the current shift'
        : isMidRepair
          ? 'Cabinet is currently being serviced by another tech'
          : machine.pendingInstall || machine.pendingRemoval
            ? 'Cabinet is being installed or removed'
            : null;
      const preferGracefulAudit = data.preferGracefulOos !== false && !isHardOosBlocker(machine);
      auditRemediateBtn.dataset.tooltip = isDisputed
        ? 'Blocked: disputed jackpot active — preserve evidence for Gaming'
        : (baseReason ?? (isOccupied
            ? preferGracefulAudit
              ? 'Guest seated — queues OOS after guest leaves, then runs Audit & Remediate'
              : 'Guest seated — click twice to clear seat & run remediation'
            : 'Audit cabinet, reconcile MEAL ! flags, and escalate through Coin Test if affected'));
      auditSpotBtn.dataset.tooltip =
        baseReason ?? (isOccupied
          ? preferGracefulAudit
            ? 'Guest seated — queues OOS after guest leaves, then runs Spot Audit'
            : 'Guest seated — click twice to clear seat & spot-audit'
          : 'Fast read-only compliance check (does not modify flags)');

      if (armedSeatAuditMode !== 'remediate') auditRemediateBtn.textContent = 'Audit & Remediate';
      if (armedSeatAuditMode !== 'audit_only') auditSpotBtn.textContent = 'Spot Audit';
    }

    const showCoinTest = Boolean(machine.needsCoinTest);
    coinTestBox.hidden = !showCoinTest;
    if (showCoinTest) {
      const strictBlocked = Boolean(data.strictCoinTestActive);
      forceOpenBtn.setAttribute('aria-disabled', String(strictBlocked));
      if (strictBlocked) forceOpenBtn.dataset.tooltip = 'Blocked by Strict Coin Test policy';
      else forceOpenBtn.dataset.tooltip = 'Reopen immediately without coin test (triggers Gaming fine & rep penalty)';
      const reasonLabel = machine.coinTestReason ? COIN_TEST_REASON_LABELS[machine.coinTestReason] : 'Compliance';
      const derivedOrigin: CoinTestOrigin =
        machine.coinTestOrigin ??
        (machine.coinTestReason === 'AUDIT'
          ? 'audit'
          : machine.coinTestReason === 'FINE'
            ? 'fine'
            : machine.coinTestReason === 'SECURE_SETTING' || machine.coinTestReason === 'CONVERSION'
              ? 'config'
              : machine.coinTestReason === 'RAM_CLEAR' || machine.coinTestReason === 'CPU_SWAP'
                ? 'repair'
                : 'manual');
      coinTestOriginBadge.textContent = COIN_TEST_ORIGIN_LABELS[derivedOrigin];
      coinTestOriginBadge.dataset.origin = derivedOrigin;

      const failCount = machine.coinTestFailures ?? 0;
      coinTestFailBadge.hidden = failCount <= 0;
      if (failCount > 0) {
        coinTestFailBadge.textContent = `Failed: ${failCount}`;
        coinTestFailBadge.dataset.tooltip = machine.lastCoinTest?.reason ?? 'Human-error coin test failure';
      }
      const needsSenior = Boolean(machine.requiresSeniorCoinTest);
      coinTestSeniorBadge.hidden = !needsSenior;
      coinTestSeniorBadge.dataset.tooltip = 'After repeated failures, a Tech II or Lead Tech must clear the retry';

      const lastReason = machine.lastCoinTest?.passed === false ? machine.lastCoinTest.reason : undefined;
      coinTestFailReason.hidden = !(failCount > 0 && lastReason);
      if (failCount > 0 && lastReason) {
        coinTestFailReason.textContent = `Last failure: ${lastReason}`;
      }

      const sealSuffix = machine.denomGamingSealRequired ? ' · Gaming seal check pending' : '';
      if (machine.coinTestQueued) {
        const active = machine.assignedTechId !== null;
        coinTestNote.textContent = active
          ? `COIN TEST IN PROGRESS (${reasonLabel}) — tech is verifying cabinet.${sealSuffix}`
          : `COIN TEST QUEUED (${reasonLabel}) — waiting for available tech.${sealSuffix}`;
        coinTestBtn.textContent = active ? 'Coin Test In Progress' : 'Coin Test Queued';
        coinTestBtn.setAttribute('aria-disabled', 'true');
        coinTestBtn.dataset.tooltip = active
          ? 'A tech is currently performing the coin test'
          : 'Queued for the next available tech';
      } else {
        coinTestNote.textContent = `NEEDS COIN TEST (${reasonLabel}) — held from guests until a tech verifies it.${sealSuffix}`;
        coinTestBtn.textContent = `Queue Coin Test (${HR_COMPLIANCE_TUNING.coinTestDurationSec}s)`;
        coinTestBtn.setAttribute('aria-disabled', 'false');
        coinTestBtn.dataset.tooltip = 'Queue a tech to run a compliance coin test and sign MEAL in red ink';
      }
    }

    const isAwaitingBoard =
      machine.state === 'AWAITING_INSPECTOR' ||
      (machine.state === 'OUT_OF_SERVICE' &&
        (machine.oosReason === 'AWAITING_BOARD' || machine.oosReason === 'gaming'));
    complianceBox.hidden = !isAwaitingBoard;
    if (isAwaitingBoard) {
      const gm = data.gamingMood;
      if (gm !== undefined) {
        const rounded = Math.round(gm);
        complianceMoodBadge.hidden = false;
        complianceMoodBadge.dataset.tier = rounded >= 70 ? 'cooperative' : rounded >= 40 ? 'cautious' : 'annoyed';
        complianceMoodBadge.textContent = `G-Rep:${rounded} · Batch ${data.waitingForGaming ?? 0}`;
      } else {
        complianceMoodBadge.hidden = true;
      }
      if (inspector.status === 'IDLE') {
        complianceRing.element.hidden = true;
        dismissBoardBtn.hidden = true;
        complianceNote.textContent = 'CPU security seal intact. Inspector required to open cage.';
        canScheduleStandard = true;
        canScheduleEmergency = true;
        standardBoardBtn.textContent = `Schedule Standard ($${COMPLIANCE_TUNING.standardFee} · ${COMPLIANCE_TUNING.standardEtaSec}s)`;
        emergencyBoardBtn.textContent = `Emergency Call-In ($${COMPLIANCE_TUNING.emergencyFee} · ${COMPLIANCE_TUNING.emergencyEtaSec}s)`;
      } else if (inspector.status === 'SCHEDULED') {
        const eta = Math.ceil(inspector.etaSec);
        const total = inspector.totalEtaSec && inspector.totalEtaSec > 0
          ? inspector.totalEtaSec
          : inspector.visitType === 'EMERGENCY'
            ? COMPLIANCE_TUNING.emergencyEtaSec
            : COMPLIANCE_TUNING.standardEtaSec;
        complianceRing.element.hidden = false;
        dismissBoardBtn.hidden = true;
        complianceRing.update(inspector.etaSec, total, 'warn');
        complianceNote.textContent = `Gaming inspector scheduled (${inspector.visitType}): ETA ${eta}s.`;
        canScheduleStandard = false;
        canScheduleEmergency = inspector.visitType === 'STANDARD';
        standardBoardBtn.textContent = inspector.visitType === 'STANDARD' ? 'Standard Scheduled' : 'Emergency Scheduled';
        emergencyBoardBtn.textContent =
          inspector.visitType === 'STANDARD'
            ? `Upgrade Emergency ($${COMPLIANCE_TUNING.emergencyFee - COMPLIANCE_TUNING.standardFee})`
            : 'Emergency En Route';
      } else {
        const left = Math.ceil(inspector.onSiteRemainingSec);
        const total = inspector.onSiteTotalSec && inspector.onSiteTotalSec > 0
          ? inspector.onSiteTotalSec
          : COMPLIANCE_TUNING.onSiteVisitSec;
        complianceRing.element.hidden = false;
        complianceRing.update(inspector.onSiteRemainingSec, total, 'gold');
        complianceNote.textContent = `Inspector ON-SITE (${left}s left). Lead Tech will break seal.`;
        canScheduleStandard = true;
        canScheduleEmergency = true;
        standardBoardBtn.textContent = `Extend Free (+${COMPLIANCE_TUNING.extendVisitSec}s)`;
        emergencyBoardBtn.textContent = `Extend +${COMPLIANCE_TUNING.extendVisitSec}s ($${COMPLIANCE_TUNING.extendFeeEmergency})`;
        dismissBoardBtn.hidden = false;
        dismissBoardBtn.setAttribute('aria-disabled', String(!data.canDismissGaming));
        dismissBoardBtn.dataset.tooltip = data.canDismissGaming
          ? 'Release Gaming early for a Gaming Rep boost'
          : (data.dismissGamingReason ?? 'Cannot dismiss Gaming right now');
      }
      standardBoardBtn.setAttribute('aria-disabled', String(!canScheduleStandard));
      emergencyBoardBtn.setAttribute('aria-disabled', String(!canScheduleEmergency));
      if (canScheduleStandard) standardBoardBtn.dataset.tooltip = 'Schedule a standard Gaming inspector visit for sealed faults';
      else standardBoardBtn.dataset.tooltip = 'Gaming inspector is already scheduled';
      if (canScheduleEmergency) emergencyBoardBtn.dataset.tooltip = 'Call in an expedited Gaming inspector (higher fee)';
      else emergencyBoardBtn.dataset.tooltip = 'Emergency Gaming inspector is already en route';
    } else {
      canScheduleStandard = false;
      canScheduleEmergency = false;
    }

    const hasOpenUnclaimed =
      ticket !== null && ticket.status === 'OPEN' && ticket.assignedTechId === null;
    canPrioritize = hasOpenUnclaimed && !ticket.priorityBoost;
    priorityBtn.textContent = ticket?.priorityBoost ? 'Priority Queued' : 'Priority Dispatch';
    priorityBtn.setAttribute('aria-disabled', String(!canPrioritize));
    if (canPrioritize) delete priorityBtn.dataset.tooltip;
    else {
      priorityBtn.dataset.tooltip = ticket?.priorityBoost
        ? 'Priority dispatch is already queued'
        : 'Only available for unclaimed open tickets';
    }

    const isOff = machine.state === 'POWERED_OFF';
    canMove = !machine.pendingRemoval && !machine.pendingInstall;
    canRelocate =
      canMove &&
      (isOff || machine.state === 'IDLE' || machine.state === 'IN_USE') &&
      machine.assignedTechId === null &&
      ticket?.status !== 'ASSIGNED';
    canTogglePower = canRelocate;
    powerBtn.textContent = isOff ? 'Power On' : 'Power Off';
    powerBtn.setAttribute('aria-disabled', String(!canTogglePower));
    if (canTogglePower) delete powerBtn.dataset.tooltip;
    else powerBtn.dataset.tooltip = 'Cannot toggle power while faulted, assigned, or queued';
    moveBtn.setAttribute('aria-disabled', String(!canMove));
    if (canMove) delete moveBtn.dataset.tooltip;
    else moveBtn.dataset.tooltip = 'Finish queued install/removal before moving';
    storeBtn.textContent = machine.pendingRemoval ? 'Removal Queued' : 'To Storage';
    storeBtn.setAttribute('aria-disabled', String(!canRelocate));
    if (canRelocate) delete storeBtn.dataset.tooltip;
    else storeBtn.dataset.tooltip = 'Clear faults and tech assignments before storing';

    canClearSeat = machine.patronId !== null;
    clearSeatBtn.setAttribute('aria-disabled', String(!canClearSeat));
    if (canClearSeat) clearSeatBtn.dataset.tooltip = 'Ask seated guest to vacate this cabinet';
    else clearSeatBtn.dataset.tooltip = 'No guest currently seated';
  }

  return { element: panel, update };
}
