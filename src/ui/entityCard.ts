import './entityCard.css';
import type { EntityInspectionSnapshot } from '../render/GameScene';
import { COMPLIANCE_TUNING } from '../sim/compliance';
import { FAULT_CATALOG, getRelevantFaultsForRole } from '../sim/faults';
import { COMP_CONFIG, COMP_KINDS } from '../sim/guests';
import type { CasinoRoomId, CompKind, FaultId, GridPos, InspectorVisitType, TaskCategory } from '../sim/types';
import { createActivityLogView } from './activityLogView';
import { FAULT_META } from './inspector';
import { createPriorityList } from './priorityList';
import { createTimerRing } from './timerRing';

export interface EntityCardCallbacks {
  onSendToRest: (techId: string) => void;
  onRecallTech: (techId: string) => void;
  onCancelOverride: (techId: string) => void;
  onPromoteStaff: (techId: string, targetRole?: 'lead' | 'bench') => void;
  onSuspendStaff: (techId: string) => void;
  onReinstateStaff: (techId: string) => void;
  onPairTechs: (traineeId: string, mentorId: string) => void;
  onUnpairTech: (techId: string) => void;
  onClearDiscipline: (techId: string) => void;
  onMoveTaskPriority?: (techId: string, category: TaskCategory, direction: 'up' | 'down') => void;
  onToggleTaskPriority?: (techId: string, category: TaskCategory) => void;
  onLocateTech?: (techId: string) => void;
  onOfferPlayersClub?: (patronId: string) => void;
  onIssueComp?: (patronId: string, kind: CompKind) => void;
  onKickGuest?: (machineId: string) => void;
  onOpenStaffRoster: () => void;
  onFocusMachine: (machineId: string) => void;
  onScheduleInspector: (type: InspectorVisitType) => void;
  onDismissInspector?: () => void;
  onOpenPartsPanel: () => void;
  onMoveCage: (pos: GridPos) => void;
  onStoreCage: (pos: GridPos) => void;
  onMoveRoom?: (roomId: CasinoRoomId) => void;
  onResizeRoom?: (roomId: CasinoRoomId, newW: number, newH: number) => void;
  onRotateRoomDoor?: (roomId: CasinoRoomId) => void;
  onStartSetRoomDoor?: (roomId: CasinoRoomId) => void;
  onReturnRoomToBlueprint?: (roomId: CasinoRoomId) => void;
  onClose: () => void;
}

export interface EntityCardController {
  readonly element: HTMLElement;
  update: (entity: EntityInspectionSnapshot | null) => void;
}

const SHORT_FAULT_NAMES: Readonly<Record<FaultId, string>> = {
  TITO_PAPER_OUT: 'Paper',
  TITO_JAM: 'TITO Jam',
  BILL_VAL_JAM: 'BV Jam',
  BILL_VAL_FAIL: 'BV Fail',
  DOOR_OPEN_TILT: 'Door Tilt',
  BUTTON_STUCK: 'Button',
  TOUCH_DRIFT: 'Touch Drift',
  TOUCH_DEAD: 'Touch Dead',
  PSU_FAULT: 'PSU',
  RAM_CLEAR_TILT: 'RAM Clear',
  CASHBOX_FULL: 'Cashbox Full',
};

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

export function createEntityCard(callbacks: EntityCardCallbacks): EntityCardController {
  let currentTechId: string | null = null;
  let currentTechResting = false;
  let currentTechMachineId: string | null = null;
  let currentPromoPrimary = false;
  let currentPromoBench = false;
  let currentPromoBranch = false;
  let currentTechSuspended = false;
  let currentTechPaired = false;
  let currentTechMentorId: string | null = null;
  let currentPatronId: string | null = null;
  let currentPatronMachineId: string | null = null;
  let currentInspMachineId: string | null = null;
  let currentCagePos: GridPos | null = null;
  let currentRoomId: CasinoRoomId | null = null;
  let currentRoomW = 2;
  let currentRoomH = 2;

  const card = createEl('aside', 'hud-entity-card');
  card.setAttribute('aria-label', 'Entity details');
  card.hidden = true;
  card.addEventListener('pointerdown', (e) => e.stopPropagation());
  card.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

  // Header
  const header = createEl('div', 'hud-entity-header');
  const titleWrap = createEl('div', 'hud-entity-title-wrap');
  const titleEl = createEl('span', 'hud-entity-title', '');
  const badgeEl = createEl('span', 'hud-entity-badge', '');
  const warnBadgeEl = createEl('span', 'hud-staff-warn-badge', '');
  warnBadgeEl.hidden = true;
  titleWrap.append(titleEl, badgeEl, warnBadgeEl);
  const closeBtn = createEl('button', 'hud-entity-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close entity card');
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onClose();
  });
  header.append(titleWrap, closeBtn);

  // --- Tech Pane ---
  const techPane = createEl('div', 'hud-entity-pane');
  const techTaskEl = createEl('p', 'hud-entity-line', '');
  const techOverrideEl = createEl('div', 'hud-entity-override', '');
  techOverrideEl.hidden = true;
  const techHrEl = createEl('div', 'hud-entity-line', '');
  techHrEl.hidden = true;
  const techStaminaWrap = createEl('div', 'hud-entity-meter');
  const techStaminaHead = createEl('div', 'hud-entity-meter-head');
  const techStaminaVal = createEl('span', undefined, '100%');
  techStaminaHead.append(createEl('span', undefined, 'Stamina'), techStaminaVal);
  const techStaminaBar = document.createElement('progress');
  techStaminaBar.className = 'hud-progress';
  techStaminaBar.max = 100;
  techStaminaWrap.append(techStaminaHead, techStaminaBar);

  const techActions = createEl('div', 'hud-entity-actions');
  const techPromoteBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-ok-btn', 'Promote');
  const techPromoteBenchBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-ok-btn', '→ Bench');
  const techRestBtn = createEl('button', 'hud-btn hud-entity-btn', 'Rest');
  const techSuspendBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-warn-btn', 'Suspend');
  const techPairBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-accent', 'Pair');
  const techClearDiscBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-ok-btn', 'Clear Step');
  techClearDiscBtn.dataset.tooltip = 'Clear 1 progressive discipline step after coaching';
  const techAutoBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-purple', 'Cancel Override');
  techAutoBtn.dataset.tooltip = 'Cancel manual override and return to autonomous queue';
  const techLocateBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-accent', 'Locate');
  techLocateBtn.dataset.tooltip = 'Pan camera to this staff member on the floor';
  const techRosterBtn = createEl('button', 'hud-btn hud-entity-btn', 'Staff Roster');
  techRosterBtn.dataset.tooltip = 'Open Staff Roster drawer';
  const techCabBtn = createEl('button', 'hud-btn hud-entity-btn', 'View Cabinet');
  techCabBtn.dataset.tooltip = 'Focus camera on assigned cabinet';
  techPromoteBtn.type = techPromoteBenchBtn.type = techRestBtn.type = techSuspendBtn.type = techPairBtn.type = techClearDiscBtn.type = techAutoBtn.type = techLocateBtn.type = techRosterBtn.type = techCabBtn.type = 'button';
  techPromoteBtn.hidden = true;
  techPromoteBenchBtn.hidden = true;
  techPairBtn.hidden = true;
  techClearDiscBtn.hidden = true;
  techAutoBtn.hidden = true;
  techCabBtn.hidden = true;
  techSuspendBtn.addEventListener('click', () => {
    if (!currentTechId) return;
    if (currentTechSuspended) callbacks.onReinstateStaff(currentTechId);
    else callbacks.onSuspendStaff(currentTechId);
  });
  techPairBtn.addEventListener('click', () => {
    if (!currentTechId) return;
    if (currentTechPaired) callbacks.onUnpairTech(currentTechId);
    else if (currentTechMentorId) callbacks.onPairTechs(currentTechId, currentTechMentorId);
  });
  techClearDiscBtn.addEventListener('click', () => {
    if (currentTechId) callbacks.onClearDiscipline(currentTechId);
  });
  techPromoteBtn.addEventListener('click', () => {
    if (!currentTechId || !currentPromoPrimary) return;
    callbacks.onPromoteStaff(currentTechId, currentPromoBranch ? 'lead' : undefined);
  });
  techPromoteBenchBtn.addEventListener('click', () => {
    if (!currentTechId || !currentPromoBench) return;
    callbacks.onPromoteStaff(currentTechId, 'bench');
  });
  techRestBtn.addEventListener('click', () => {
    if (!currentTechId) return;
    if (currentTechResting) callbacks.onRecallTech(currentTechId);
    else callbacks.onSendToRest(currentTechId);
  });
  techAutoBtn.addEventListener('click', () => {
    if (currentTechId) callbacks.onCancelOverride(currentTechId);
  });
  techLocateBtn.addEventListener('click', () => {
    if (currentTechId) callbacks.onLocateTech?.(currentTechId);
  });
  techRosterBtn.addEventListener('click', () => callbacks.onOpenStaffRoster());
  techCabBtn.addEventListener('click', () => {
    if (currentTechMachineId) callbacks.onFocusMachine(currentTechMachineId);
  });
  const techPrioList = createPriorityList({
    onMove: (cat, dir) => { if (currentTechId) callbacks.onMoveTaskPriority?.(currentTechId, cat, dir); },
    onToggle: (cat) => { if (currentTechId) callbacks.onToggleTaskPriority?.(currentTechId, cat); },
  });

  const techMasteryDetails = createEl('details', 'hud-staff-mastery');
  techMasteryDetails.open = true;
  const techMasterySummary = createEl('summary', undefined, 'Mastery (0/10)');
  const techMasteryGrid = createEl('div', 'hud-staff-mastery-grid');
  const techMasteryPills = new Map<FaultId, HTMLSpanElement>();
  for (const f of FAULT_CATALOG) {
    const pill = createEl('span', 'hud-mastery-pill', SHORT_FAULT_NAMES[f.id]);
    techMasteryPills.set(f.id, pill);
    techMasteryGrid.append(pill);
  }
  techMasteryDetails.append(techMasterySummary, techMasteryGrid);

  const techLogDetails = createEl('details', 'hud-entity-log-details');
  const techLogSummary = createEl('summary', 'hud-entity-log-summary', 'Log (0)');
  const techLogView = createActivityLogView({
    emptyText: 'No staff activity recorded yet.',
    onFocusMachine: (id) => callbacks.onFocusMachine(id),
  });
  techLogDetails.append(techLogSummary, techLogView.element);

  techActions.append(techPromoteBtn, techPromoteBenchBtn, techRestBtn, techSuspendBtn, techPairBtn, techClearDiscBtn, techAutoBtn, techCabBtn, techLocateBtn, techRosterBtn);
  techPane.append(techTaskEl, techOverrideEl, techHrEl, techStaminaWrap, techMasteryDetails, techPrioList.element, techActions, techLogDetails);

  // --- Guest / Patron Pane ---
  const patronPane = createEl('div', 'hud-entity-pane');
  const patronMoodWrap = createEl('div', 'hud-entity-meter');
  const patronMoodHead = createEl('div', 'hud-entity-meter-head');
  const patronMoodVal = createEl('span', undefined, 'Happy');
  patronMoodHead.append(createEl('span', undefined, 'Happiness'), patronMoodVal);
  const patronMoodBar = document.createElement('progress');
  patronMoodBar.className = 'hud-progress';
  patronMoodBar.max = 100;
  patronMoodWrap.append(patronMoodHead, patronMoodBar);
  const patronTrackedEl = createEl('p', 'hud-entity-line hud-entity-tracked', '');
  patronTrackedEl.hidden = true;
  const patronSeatEl = createEl('p', 'hud-entity-line', '');
  const patronClubBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-ok-btn', 'Offer Players Club');
  patronClubBtn.type = 'button';
  patronClubBtn.dataset.tooltip = 'Success scales with guest happiness';
  patronClubBtn.addEventListener('click', () => {
    if (currentPatronId) callbacks.onOfferPlayersClub?.(currentPatronId);
  });

  const patronCompRow = createEl('div', 'hud-entity-comp-row');
  const compButtons = new Map<CompKind, HTMLButtonElement>();
  for (const kind of COMP_KINDS) {
    const def = COMP_CONFIG[kind];
    const btn = createEl('button', 'hud-btn hud-entity-btn hud-comp-btn', `${def.label} $${def.cost}`);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      if (!currentPatronId || btn.getAttribute('aria-disabled') === 'true') return;
      callbacks.onIssueComp?.(currentPatronId, kind);
    });
    compButtons.set(kind, btn);
    patronCompRow.append(btn);
  }

  const patronActions = createEl('div', 'hud-entity-actions');
  const patronCabBtn = createEl('button', 'hud-btn hud-entity-btn', 'Inspect Cabinet');
  patronCabBtn.type = 'button';
  patronCabBtn.hidden = true;
  patronCabBtn.addEventListener('click', () => {
    if (currentPatronMachineId) callbacks.onFocusMachine(currentPatronMachineId);
  });
  const patronKickBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-warn-btn', 'Clear Seat');
  patronKickBtn.type = 'button';
  patronKickBtn.hidden = true;
  patronKickBtn.dataset.tooltip = 'Politely ask guest to move to another cabinet';
  patronKickBtn.addEventListener('click', () => {
    if (currentPatronMachineId) callbacks.onKickGuest?.(currentPatronMachineId);
  });
  const patronLogDetails = createEl('details', 'hud-entity-log-details');
  const patronLogSummary = createEl('summary', 'hud-entity-log-summary', 'Log (0)');
  const patronLogView = createActivityLogView({
    emptyText: 'No guest activity recorded yet.',
    onFocusMachine: (id) => callbacks.onFocusMachine(id),
  });
  patronLogDetails.append(patronLogSummary, patronLogView.element);

  patronActions.append(patronCabBtn, patronKickBtn);
  patronPane.append(patronMoodWrap, patronTrackedEl, patronSeatEl, patronClubBtn, patronCompRow, patronActions, patronLogDetails);

  // --- Gaming Inspector Pane ---
  const inspectorPane = createEl('div', 'hud-entity-pane');
  const inspTimerRow = createEl('div', 'hud-entity-timer-row');
  const inspRing = createTimerRing({ size: 32, showText: true, tone: 'gold', ariaLabel: 'Gaming inspector timer' });
  const inspInfo = createEl('p', 'hud-entity-line', '');
  inspTimerRow.append(inspRing.element, inspInfo);
  const inspCabBtn = createEl('button', 'hud-btn hud-entity-btn', 'View Sealed Cabinet');
  inspCabBtn.type = 'button';
  inspCabBtn.hidden = true;
  inspCabBtn.dataset.tooltip = 'Focus camera on the cabinet currently under Gaming review';
  inspCabBtn.addEventListener('click', () => {
    if (currentInspMachineId) callbacks.onFocusMachine(currentInspMachineId);
  });
  const inspActions = createEl('div', 'hud-entity-actions');
  const inspExtendFreeBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-gold', `Extend +${COMPLIANCE_TUNING.extendVisitSec}s`);
  inspExtendFreeBtn.dataset.tooltip = `Extend on-site visit by +${COMPLIANCE_TUNING.extendVisitSec}s (Standard)`;
  const inspExtendEmgBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-gold', `Extend $${COMPLIANCE_TUNING.extendFeeEmergency}`);
  inspExtendEmgBtn.dataset.tooltip = `Emergency visit extension ($${COMPLIANCE_TUNING.extendFeeEmergency})`;
  const inspDismissBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-ok-btn', 'Dismiss Early (+Rep)');
  inspExtendFreeBtn.type = inspExtendEmgBtn.type = inspDismissBtn.type = 'button';
  inspExtendFreeBtn.addEventListener('click', () => callbacks.onScheduleInspector('STANDARD'));
  inspExtendEmgBtn.addEventListener('click', () => callbacks.onScheduleInspector('EMERGENCY'));
  inspDismissBtn.addEventListener('click', () => {
    if (inspDismissBtn.getAttribute('aria-disabled') === 'true') return;
    callbacks.onDismissInspector?.();
  });
  inspActions.append(inspExtendFreeBtn, inspExtendEmgBtn, inspDismissBtn);
  inspectorPane.append(inspTimerRow, inspCabBtn, inspActions);

  // --- Parts Cage Pane ---
  const cagePane = createEl('div', 'hud-entity-pane');
  const cageMetrics = createEl('div', 'hud-entity-metrics');
  const mkMetric = (label: string, tooltip: string): HTMLSpanElement => {
    const cell = createEl('div', 'hud-entity-metric-cell');
    cell.dataset.tooltip = tooltip;
    const val = createEl('span', 'hud-entity-metric-val', '0');
    cell.append(createEl('span', 'hud-entity-metric-lbl', label), val);
    cageMetrics.append(cell);
    return val;
  };
  const cageGoodVal = mkMetric('Good', 'Usable replacement parts in stock');
  const cageBrokenVal = mkMetric('Cores', 'Broken parts awaiting Bench Tech refurbishment');
  const cageOutVal = mkMetric('Out', 'Part types currently out of stock');
  const cageOrdersVal = mkMetric('Orders', 'In-flight part shipments');
  const cageWarnEl = createEl('p', 'hud-entity-warn', 'Last cage on floor — stashing pauses bench repairs.');
  cageWarnEl.hidden = true;
  const cageActions = createEl('div', 'hud-entity-actions');
  const moveCageBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-accent', 'Move Cage');
  moveCageBtn.dataset.tooltip = 'Move this Parts Cage to another open tile without cancelling orders';
  const storeCageBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-warn-btn', 'Stash in Backroom');
  storeCageBtn.dataset.tooltip = 'Stash cage in backroom (inventory & orders are preserved)';
  const openPartsBtn = createEl('button', 'hud-btn hud-entity-btn', 'Open Parts Panel');
  openPartsBtn.dataset.tooltip = 'Open Parts Cage inventory, orders, and auto-restock settings';
  moveCageBtn.type = storeCageBtn.type = openPartsBtn.type = 'button';
  moveCageBtn.addEventListener('click', () => {
    if (currentCagePos) callbacks.onMoveCage(currentCagePos);
  });
  storeCageBtn.addEventListener('click', () => {
    if (currentCagePos) callbacks.onStoreCage(currentCagePos);
  });
  openPartsBtn.addEventListener('click', () => callbacks.onOpenPartsPanel());
  cageActions.append(moveCageBtn, storeCageBtn, openPartsBtn);
  cagePane.append(cageMetrics, cageWarnEl, cageActions);

  // --- Casino Room Pane ---
  const roomPane = createEl('div', 'hud-entity-pane');
  const roomSummaryEl = createEl('p', 'hud-entity-line', '');
  const roomMetaEl = createEl('p', 'hud-entity-line', '');
  const roomActions = createEl('div', 'hud-entity-actions');
  const moveRoomBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-accent', 'Move Room');
  moveRoomBtn.dataset.tooltip = 'Relocate this room anywhere on the floor (R to rotate)';
  const rotateDoorBtn = createEl('button', 'hud-btn hud-entity-btn', 'Rotate Door');
  rotateDoorBtn.dataset.tooltip = 'Cycle the doorway to the next reachable side';
  const setDoorBtn = createEl('button', 'hud-btn hud-entity-btn', 'Set Door');
  setDoorBtn.dataset.tooltip = 'Click any highlighted perimeter tile to place the doorway';
  const growWBtn = createEl('button', 'hud-btn hud-entity-btn', 'W +1');
  const shrinkWBtn = createEl('button', 'hud-btn hud-entity-btn', 'W -1');
  const growHBtn = createEl('button', 'hud-btn hud-entity-btn', 'H +1');
  const shrinkHBtn = createEl('button', 'hud-btn hud-entity-btn', 'H -1');
  const blueprintBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-warn-btn', 'Return to Blueprint');
  moveRoomBtn.type = rotateDoorBtn.type = setDoorBtn.type = growWBtn.type = shrinkWBtn.type = growHBtn.type = shrinkHBtn.type = blueprintBtn.type = 'button';
  moveRoomBtn.addEventListener('click', () => { if (currentRoomId) callbacks.onMoveRoom?.(currentRoomId); });
  rotateDoorBtn.addEventListener('click', () => { if (currentRoomId) callbacks.onRotateRoomDoor?.(currentRoomId); });
  setDoorBtn.addEventListener('click', () => { if (currentRoomId) callbacks.onStartSetRoomDoor?.(currentRoomId); });
  growWBtn.addEventListener('click', () => { if (currentRoomId) callbacks.onResizeRoom?.(currentRoomId, currentRoomW + 1, currentRoomH); });
  shrinkWBtn.addEventListener('click', () => {
    if (currentRoomId && shrinkWBtn.getAttribute('aria-disabled') !== 'true') {
      callbacks.onResizeRoom?.(currentRoomId, currentRoomW - 1, currentRoomH);
    }
  });
  growHBtn.addEventListener('click', () => { if (currentRoomId) callbacks.onResizeRoom?.(currentRoomId, currentRoomW, currentRoomH + 1); });
  shrinkHBtn.addEventListener('click', () => {
    if (currentRoomId && shrinkHBtn.getAttribute('aria-disabled') !== 'true') {
      callbacks.onResizeRoom?.(currentRoomId, currentRoomW, currentRoomH - 1);
    }
  });
  blueprintBtn.addEventListener('click', () => { if (currentRoomId) callbacks.onReturnRoomToBlueprint?.(currentRoomId); });
  roomActions.append(moveRoomBtn, rotateDoorBtn, setDoorBtn, growWBtn, shrinkWBtn, growHBtn, shrinkHBtn, blueprintBtn);
  roomPane.append(roomSummaryEl, roomMetaEl, roomActions);

  card.append(header, techPane, patronPane, inspectorPane, cagePane, roomPane);

  function update(entity: EntityInspectionSnapshot | null): void {
    if (entity === null) {
      currentTechId = null;
      currentCagePos = null;
      currentRoomId = null;
      card.hidden = true;
      return;
    }
    card.hidden = false;
    warnBadgeEl.hidden = true;
    techPane.hidden = entity.kind !== 'tech';
    patronPane.hidden = entity.kind !== 'patron';
    inspectorPane.hidden = entity.kind !== 'inspector';
    cagePane.hidden = entity.kind !== 'cage';
    roomPane.hidden = entity.kind !== 'room';

    if (entity.kind === 'tech') {
      currentTechId = entity.id;
      currentTechResting = entity.state === 'RESTING';
      currentTechMachineId = entity.currentMachineId;
      currentTechSuspended = entity.suspended;
      currentTechPaired = Boolean(entity.pairedWithTechId);
      currentTechMentorId = entity.eligibleMentors[0]?.id ?? null;
      const isTrainee = !entity.suspended && (entity.roleBadge === 'T0' || entity.roleBadge === 'T1');
      techSuspendBtn.textContent = entity.suspended ? 'Reinstate' : 'Suspend';
      techPairBtn.hidden = !(currentTechPaired || isTrainee);
      techPairBtn.textContent = currentTechPaired ? 'Unpair' : 'Pair';
      techPairBtn.setAttribute('aria-disabled', String(!currentTechPaired && !currentTechMentorId));
      techClearDiscBtn.hidden = entity.disciplineLevel <= 0;

      const hrParts: string[] = [];
      if (entity.suspended) hrParts.push(`SUSPENDED${entity.suspendedReason ? ` (${entity.suspendedReason})` : ''}`);
      if (entity.pairedWithName) hrParts.push(`Paired: ${entity.pairedWithName}`);
      if (entity.shadowRequiredRemaining > 0) hrParts.push(`Shadow req: ${entity.shadowRequiredRemaining}`);
      if (entity.disciplineLevel > 0) hrParts.push(`L${entity.disciplineLevel} ${entity.disciplineLabel}`);
      techHrEl.hidden = hrParts.length === 0;
      techHrEl.textContent = hrParts.join(' · ');

      titleEl.textContent = `${entity.fullName} (${entity.initials})`;
      badgeEl.textContent = entity.roleBadge;
      badgeEl.dataset.tone = entity.role;
      badgeEl.dataset.tooltip = entity.roleLabel;
      warnBadgeEl.hidden = entity.disciplineLevel <= 0;
      if (entity.disciplineLevel > 0) {
        warnBadgeEl.textContent = `⚠ L${entity.disciplineLevel}`;
        warnBadgeEl.dataset.severe = String(entity.disciplineLevel >= 2);
        warnBadgeEl.dataset.tooltip = `${entity.disciplineLabel} (${entity.disciplineCount} record${entity.disciplineCount === 1 ? '' : 's'})`;
      }

      const promo = entity.promotion;
      currentPromoBranch = promo.requiresBranchChoice;
      techPromoteBtn.hidden = promo.nextLabel === null;
      if (promo.nextLabel !== null) {
        if (promo.requiresBranchChoice) {
          currentPromoPrimary = promo.leadEligible;
          currentPromoBench = promo.benchEligible;
          techPromoteBtn.textContent = '→ Lead';
          techPromoteBtn.setAttribute('aria-disabled', String(!promo.leadEligible));
          if (promo.leadReason) techPromoteBtn.dataset.tooltip = promo.leadReason;
          else delete techPromoteBtn.dataset.tooltip;

          techPromoteBenchBtn.hidden = false;
          techPromoteBenchBtn.setAttribute('aria-disabled', String(!promo.benchEligible));
          if (promo.benchReason) techPromoteBenchBtn.dataset.tooltip = promo.benchReason;
          else delete techPromoteBenchBtn.dataset.tooltip;
        } else {
          currentPromoPrimary = promo.eligible;
          currentPromoBench = false;
          techPromoteBtn.textContent = `Promote → ${promo.nextLabel}`;
          techPromoteBtn.setAttribute('aria-disabled', String(!promo.eligible));
          if (promo.reason) techPromoteBtn.dataset.tooltip = promo.reason;
          else delete techPromoteBtn.dataset.tooltip;
          techPromoteBenchBtn.hidden = true;
        }
      } else {
        currentPromoPrimary = false;
        currentPromoBench = false;
        techPromoteBenchBtn.hidden = true;
      }

      const taskBase = entity.clockedOut
        ? `OFF-SHIFT (${entity.assignedShift.toUpperCase()})`
        : entity.floorJobKind === 'internal_audit'
          ? 'Running Internal Audit'
          : entity.floorJobKind === 'convert_player' || entity.floorJobKind === 'host_pitch'
            ? 'Pitching Players Club'
            : entity.floorJobKind === 'serve_drink'
              ? 'Serving Drink'
              : entity.runningToJackpot
                ? 'Running to Jackpot'
                : entity.state === 'IDLE' && entity.role === 'cage_cashier'
                  ? 'Staffing Main Cage'
                  : entity.state === 'IDLE' && entity.role === 'club_host'
                    ? 'Staffing Club Desk'
                    : entity.state === 'IDLE' && entity.role === 'cocktail_server'
                      ? 'Tending Service Bar'
                      : entity.state.replaceAll('_', ' ');
      const machinePart = entity.currentMachineId ? ` · ${entity.currentMachineId.toUpperCase()}` : '';
      const partCarry = entity.carriedPart ? ` · Carrying ${entity.carriedPart.replaceAll('_', ' ')}` : '';
      techTaskEl.textContent = `${taskBase}${machinePart}${partCarry}`;

      const pct = Math.max(0, Math.min(100, Math.round(entity.stamina)));
      techStaminaBar.value = pct;
      techStaminaBar.dataset.tone = pct < 25 ? 'high' : pct < 55 ? 'warn' : 'ok';
      techStaminaVal.textContent = `${pct}%`;

      techPrioList.update(entity.role, entity.taskPriorities, entity.maxPrioritySlots);

      const relevantFaults = getRelevantFaultsForRole(entity.role);
      const relevantSet = new Set(relevantFaults.map((f) => f.id));
      techMasteryDetails.hidden = relevantFaults.length === 0;

      let masteredCount = 0;
      for (const f of FAULT_CATALOG) {
        const pill = techMasteryPills.get(f.id)!;
        const isRelevant = relevantSet.has(f.id);
        pill.hidden = !isRelevant;
        if (!isRelevant) continue;
        const val = entity.role === 'lead_tech' || entity.role === 'bench_tech'
          ? 100
          : Math.round(entity.knownFaults[f.id] ?? 0);
        if (val >= 100) {
          masteredCount += 1;
          pill.dataset.level = 'mastered';
          pill.textContent = `✓ ${SHORT_FAULT_NAMES[f.id]}`;
        } else if (val > 0) {
          pill.dataset.level = 'training';
          pill.textContent = `${SHORT_FAULT_NAMES[f.id]} ${val}%`;
        } else {
          pill.dataset.level = 'unlearned';
          pill.textContent = `${SHORT_FAULT_NAMES[f.id]} 0%`;
        }
        pill.dataset.tooltip = `${FAULT_META[f.id].label}: ${val}% mastery${val >= 100 ? ' (autonomous)' : ' (needs 100% for autonomous repair)'}`;
      }
      techMasterySummary.textContent =
        entity.role === 'lead_tech'
          ? 'Mastery (All)'
          : entity.role === 'bench_tech'
            ? 'Bench Mastery (All)'
            : entity.role === 'attendant'
              ? `Service Mastery (${masteredCount}/${relevantFaults.length})`
              : `Mastery (${masteredCount}/${relevantFaults.length})`;

      techOverrideEl.hidden = !entity.override;
      if (entity.override) {
        techOverrideEl.textContent = `Override: ${entity.override.kind.replaceAll('_', ' ')}`;
      }
      techAutoBtn.hidden = !entity.override;
      techCabBtn.hidden = entity.currentMachineId === null;
      techRestBtn.textContent = currentTechResting ? 'Recall' : 'Rest';
      techRestBtn.dataset.tooltip = currentTechResting
        ? 'Recall back to floor duty immediately'
        : 'Send to break room to recover stamina';
      techSuspendBtn.dataset.tooltip = currentTechSuspended
        ? 'Reinstate staff back to active duty'
        : 'Suspend staff (pauses payroll & job claiming)';
      techLogSummary.textContent = `Log (${entity.activityLog.length})`;
      techLogView.update(entity.activityLog);
      return;
    }

    if (entity.kind === 'patron') {
      currentPatronId = entity.id;
      currentPatronMachineId = entity.seatedMachineId;
      titleEl.textContent = entity.displayName;
      const patronStateLabel = entity.state === 'WALKING_TO_CABINET' ? 'WAITING' : entity.state;
      badgeEl.textContent = entity.isTracked
        ? `${entity.tierShort} · ${patronStateLabel}`
        : `NON-MEMBER · ${patronStateLabel}`;
      badgeEl.dataset.tone = entity.isTracked ? entity.tier : 'bronze';

      const moodPct = Math.max(0, Math.min(100, Math.round(entity.happiness)));
      const moodLabel = moodPct >= 65 ? 'Happy' : moodPct >= 35 ? 'Neutral' : 'Angry';
      patronMoodBar.value = moodPct;
      patronMoodBar.dataset.tone = moodPct >= 65 ? 'ok' : moodPct >= 35 ? 'warn' : 'high';
      patronMoodVal.textContent = `${moodLabel} (${moodPct}%)`;

      patronTrackedEl.hidden = !entity.isTracked;
      if (entity.isTracked) {
        const net = Math.round(entity.trackedNetWin);
        patronTrackedEl.textContent = `${entity.tierLabel} Member · Coin-In $${Math.round(entity.trackedCoinIn).toLocaleString()} · Net ${net < 0 ? `-$${Math.abs(net).toLocaleString()}` : `$${net.toLocaleString()}`}`;
      }
      patronClubBtn.hidden = entity.isTracked;

      for (const kind of COMP_KINDS) {
        const btn = compButtons.get(kind)!;
        const chk = entity.compEligibility[kind];
        btn.setAttribute('aria-disabled', String(!chk.ok));
        if (!chk.ok && chk.reason) btn.dataset.tooltip = chk.reason;
        else btn.dataset.tooltip = `Comp ${COMP_CONFIG[kind].label} (+${COMP_CONFIG[kind].happinessGain} mood)`;
      }

      patronSeatEl.textContent = entity.seatedMachineId
        ? `Target cabinet: ${entity.seatedMachineId.toUpperCase()}`
        : 'Walking the floor';
      patronCabBtn.hidden = entity.seatedMachineId === null;
      patronCabBtn.dataset.tooltip = 'Focus camera on the cabinet this guest is using';
      patronClubBtn.dataset.tooltip = 'Pitch Players Club membership (higher guest happiness improves odds)';
      patronKickBtn.hidden = entity.seatedMachineId === null || entity.state !== 'PLAYING';
      patronLogSummary.textContent = `Log (${entity.activityLog.length})`;
      patronLogView.update(entity.activityLog);
      return;
    }

    if (entity.kind === 'inspector') {
      currentInspMachineId = entity.currentMachineId;
      titleEl.textContent = 'Gaming Inspector';
      badgeEl.textContent = entity.status;
      badgeEl.dataset.tone = 'gold';
      inspRing.update(entity.onSiteRemainingSec, entity.onSiteTotalSec, 'gold');
      inspInfo.textContent = entity.currentMachineId
        ? `On-site (${Math.ceil(entity.onSiteRemainingSec)}s left) · ${entity.currentMachineId.toUpperCase()}`
        : `On-site (${Math.ceil(entity.onSiteRemainingSec)}s left) · Ready for sealed faults`;
      inspCabBtn.hidden = entity.currentMachineId === null;
      inspDismissBtn.setAttribute('aria-disabled', String(!entity.canDismissEarly));
      inspDismissBtn.dataset.tooltip = entity.canDismissEarly
        ? 'Release Gaming early for a Gaming Rep boost'
        : (entity.dismissBlockedReason ?? 'Cannot dismiss Gaming right now');
      return;
    }

    if (entity.kind === 'room') {
      currentRoomId = entity.id;
      currentRoomW = entity.width;
      currentRoomH = entity.height;
      titleEl.textContent = entity.label;
      badgeEl.textContent = entity.requiresStaff
        ? (entity.staffed ? `STAFFED (${entity.staffCount})` : 'UNSTAFFED')
        : 'OPEN';
      badgeEl.dataset.tone = entity.staffed || !entity.requiresStaff ? 'ok' : 'warn';
      badgeEl.dataset.tooltip = !entity.requiresStaff
        ? 'Self-service room — no staff required'
        : entity.staffed
          ? 'Staffed and active on the current shift'
          : `Hire a ${entity.staffRoleLabel ?? 'support staff member'} in Staff → + Hire to activate full room bonuses`;
      roomSummaryEl.textContent = entity.summary;
      roomMetaEl.textContent = `${entity.width}×${entity.height} at (${entity.x},${entity.y}) · Door ${entity.facing} (${entity.doorTile.x},${entity.doorTile.y}) · Min ${entity.minWidth}×${entity.minHeight}`;
      growWBtn.textContent = `W +1 ($${entity.expandWCost})`;
      growWBtn.dataset.tooltip = entity.expandWCost > 0
        ? `Expand width to ${entity.width + 1}×${entity.height} ($${entity.expandWCost})`
        : `Expand width to ${entity.width + 1}×${entity.height} (Free)`;
      growHBtn.textContent = `H +1 ($${entity.expandHCost})`;
      growHBtn.dataset.tooltip = entity.expandHCost > 0
        ? `Expand height to ${entity.width}×${entity.height + 1} ($${entity.expandHCost})`
        : `Expand height to ${entity.width}×${entity.height + 1} (Free)`;
      shrinkWBtn.setAttribute('aria-disabled', String(!entity.canShrinkW));
      shrinkWBtn.dataset.tooltip = entity.canShrinkW
        ? `Shrink width to ${entity.width - 1}×${entity.height}`
        : `Already at minimum size (${entity.minWidth}×${entity.minHeight})`;
      shrinkHBtn.setAttribute('aria-disabled', String(!entity.canShrinkH));
      shrinkHBtn.dataset.tooltip = entity.canShrinkH
        ? `Shrink height to ${entity.width}×${entity.height - 1}`
        : `Already at minimum size (${entity.minWidth}×${entity.minHeight})`;
      blueprintBtn.textContent = `Return to Blueprint (+$${entity.refundAmount.toLocaleString()})`;
      blueprintBtn.dataset.tooltip = `Remove room from floor for 50% refund (+$${entity.refundAmount.toLocaleString()}); hired staff stay on payroll`;
      return;
    }

    // Parts Cage
    currentCagePos = { x: entity.x, y: entity.y };
    titleEl.textContent = `Parts Cage (${entity.x}, ${entity.y})`;
    badgeEl.textContent = `${entity.cageCountOnFloor} on floor`;
    badgeEl.dataset.tone = 'warn';
    cageGoodVal.textContent = String(entity.totalGood);
    cageBrokenVal.textContent = String(entity.totalBroken);
    cageOutVal.textContent = String(entity.outCount);
    cageOrdersVal.textContent = String(entity.activeOrderCount);
    cageWarnEl.hidden = entity.cageCountOnFloor > 1;
  }

  return { element: card, update };
}
