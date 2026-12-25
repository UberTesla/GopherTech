import './entityCard.css';
import type { EntityInspectionSnapshot } from '../render/GameScene';
import { COMPLIANCE_TUNING } from '../sim/compliance';
import {
  PRIORITY_LABELS,
  TASK_CATEGORIES,
  TASK_CATEGORY_LABELS,
  TASK_CATEGORY_SHORT,
  clampPriorityLevel,
  getRelevantTaskCategories,
} from '../sim/priorities';
import type { GridPos, InspectorVisitType, TaskCategory } from '../sim/types';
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
  onCycleTaskPriority?: (techId: string, category: TaskCategory) => void;
  onOpenStaffRoster: () => void;
  onFocusMachine: (machineId: string) => void;
  onScheduleInspector: (type: InspectorVisitType) => void;
  onOpenPartsPanel: () => void;
  onMoveCage: (pos: GridPos) => void;
  onStoreCage: (pos: GridPos) => void;
  onClose: () => void;
}

export interface EntityCardController {
  readonly element: HTMLElement;
  update: (entity: EntityInspectionSnapshot | null) => void;
}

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
  let currentPatronMachineId: string | null = null;
  let currentInspMachineId: string | null = null;
  let currentCagePos: GridPos | null = null;

  const card = createEl('aside', 'hud-entity-card');
  card.setAttribute('aria-label', 'Entity details');
  card.hidden = true;
  card.addEventListener('pointerdown', (e) => e.stopPropagation());

  // Header
  const header = createEl('div', 'hud-entity-header');
  const titleWrap = createEl('div', 'hud-entity-title-wrap');
  const titleEl = createEl('span', 'hud-entity-title', '');
  const badgeEl = createEl('span', 'hud-entity-badge', '');
  titleWrap.append(titleEl, badgeEl);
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
  const techAutoBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-purple', 'Cancel Override');
  const techRosterBtn = createEl('button', 'hud-btn hud-entity-btn', 'Staff Roster');
  const techCabBtn = createEl('button', 'hud-btn hud-entity-btn', 'View Cabinet');
  techPromoteBtn.type = techPromoteBenchBtn.type = techRestBtn.type = techSuspendBtn.type = techPairBtn.type = techClearDiscBtn.type = techAutoBtn.type = techRosterBtn.type = techCabBtn.type = 'button';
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
  techRosterBtn.addEventListener('click', () => callbacks.onOpenStaffRoster());
  techCabBtn.addEventListener('click', () => {
    if (currentTechMachineId) callbacks.onFocusMachine(currentTechMachineId);
  });
  const techPrioRow = createEl('div', 'hud-entity-prio-row');
  techPrioRow.setAttribute('aria-label', 'Task priorities');
  const techPrioChips = new Map<TaskCategory, HTMLButtonElement>();
  for (const cat of TASK_CATEGORIES) {
    const chip = createEl('button', 'hud-btn hud-prio-chip', `${TASK_CATEGORY_SHORT[cat]}: Off`);
    chip.type = 'button';
    chip.dataset.level = '0';
    chip.addEventListener('click', () => {
      if (currentTechId) callbacks.onCycleTaskPriority?.(currentTechId, cat);
    });
    techPrioChips.set(cat, chip);
    techPrioRow.append(chip);
  }

  techActions.append(techPromoteBtn, techPromoteBenchBtn, techRestBtn, techSuspendBtn, techPairBtn, techClearDiscBtn, techAutoBtn, techCabBtn, techRosterBtn);
  techPane.append(techTaskEl, techOverrideEl, techHrEl, techStaminaWrap, techPrioRow, techActions);

  // --- Guest / Patron Pane ---
  const patronPane = createEl('div', 'hud-entity-pane');
  const patronMoodWrap = createEl('div', 'hud-entity-meter');
  const patronMoodHead = createEl('div', 'hud-entity-meter-head');
  const patronMoodVal = createEl('span', undefined, 'Happy');
  patronMoodHead.append(createEl('span', undefined, 'Mood'), patronMoodVal);
  const patronMoodBar = document.createElement('progress');
  patronMoodBar.className = 'hud-progress';
  patronMoodBar.max = 100;
  patronMoodWrap.append(patronMoodHead, patronMoodBar);
  const patronSeatEl = createEl('p', 'hud-entity-line', '');
  const patronCabBtn = createEl('button', 'hud-btn hud-entity-btn', 'Inspect Cabinet');
  patronCabBtn.type = 'button';
  patronCabBtn.hidden = true;
  patronCabBtn.addEventListener('click', () => {
    if (currentPatronMachineId) callbacks.onFocusMachine(currentPatronMachineId);
  });
  patronPane.append(patronMoodWrap, patronSeatEl, patronCabBtn);

  // --- Gaming Inspector Pane ---
  const inspectorPane = createEl('div', 'hud-entity-pane');
  const inspTimerRow = createEl('div', 'hud-entity-timer-row');
  const inspRing = createTimerRing({ size: 32, showText: true, tone: 'gold', ariaLabel: 'Gaming inspector timer' });
  const inspInfo = createEl('p', 'hud-entity-line', '');
  inspTimerRow.append(inspRing.element, inspInfo);
  const inspCabBtn = createEl('button', 'hud-btn hud-entity-btn', 'View Sealed Cabinet');
  inspCabBtn.type = 'button';
  inspCabBtn.hidden = true;
  inspCabBtn.addEventListener('click', () => {
    if (currentInspMachineId) callbacks.onFocusMachine(currentInspMachineId);
  });
  const inspActions = createEl('div', 'hud-entity-actions');
  const inspExtendFreeBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-gold', `Extend +${COMPLIANCE_TUNING.extendVisitSec}s`);
  const inspExtendEmgBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-gold', `Extend $${COMPLIANCE_TUNING.extendFeeEmergency}`);
  inspExtendFreeBtn.type = inspExtendEmgBtn.type = 'button';
  inspExtendFreeBtn.addEventListener('click', () => callbacks.onScheduleInspector('STANDARD'));
  inspExtendEmgBtn.addEventListener('click', () => callbacks.onScheduleInspector('EMERGENCY'));
  inspActions.append(inspExtendFreeBtn, inspExtendEmgBtn);
  inspectorPane.append(inspTimerRow, inspCabBtn, inspActions);

  // --- Parts Cage Pane ---
  const cagePane = createEl('div', 'hud-entity-pane');
  const cageMetrics = createEl('div', 'hud-entity-metrics');
  const mkMetric = (label: string): HTMLSpanElement => {
    const cell = createEl('div', 'hud-entity-metric-cell');
    const val = createEl('span', 'hud-entity-metric-val', '0');
    cell.append(createEl('span', 'hud-entity-metric-lbl', label), val);
    cageMetrics.append(cell);
    return val;
  };
  const cageGoodVal = mkMetric('Good');
  const cageBrokenVal = mkMetric('Cores');
  const cageOutVal = mkMetric('Out');
  const cageOrdersVal = mkMetric('Orders');
  const cageWarnEl = createEl('p', 'hud-entity-warn', 'Last cage on floor — stashing pauses bench repairs.');
  cageWarnEl.hidden = true;
  const cageActions = createEl('div', 'hud-entity-actions');
  const moveCageBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-accent', 'Move Cage');
  const storeCageBtn = createEl('button', 'hud-btn hud-entity-btn hud-entity-warn-btn', 'Stash in Backroom');
  const openPartsBtn = createEl('button', 'hud-btn hud-entity-btn', 'Open Parts Panel');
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

  card.append(header, techPane, patronPane, inspectorPane, cagePane);

  function update(entity: EntityInspectionSnapshot | null): void {
    if (entity === null) {
      currentTechId = null;
      currentCagePos = null;
      card.hidden = true;
      return;
    }
    card.hidden = false;
    techPane.hidden = entity.kind !== 'tech';
    patronPane.hidden = entity.kind !== 'patron';
    inspectorPane.hidden = entity.kind !== 'inspector';
    cagePane.hidden = entity.kind !== 'cage';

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

      const taskBase = entity.tipBoostTimer > 0 ? 'TIP BOOST!' : entity.state.replaceAll('_', ' ');
      const machinePart = entity.currentMachineId ? ` · ${entity.currentMachineId.toUpperCase()}` : '';
      const partCarry = entity.carriedPart ? ` · Carrying ${entity.carriedPart.replaceAll('_', ' ')}` : '';
      techTaskEl.textContent = `${taskBase}${machinePart}${partCarry}`;

      const pct = Math.max(0, Math.min(100, Math.round(entity.stamina)));
      techStaminaBar.value = pct;
      techStaminaBar.dataset.tone = pct < 25 ? 'high' : pct < 55 ? 'warn' : 'ok';
      techStaminaVal.textContent = `${pct}%`;

      const relevantCats = new Set(getRelevantTaskCategories(entity.role));
      for (const cat of TASK_CATEGORIES) {
        const chip = techPrioChips.get(cat)!;
        chip.hidden = !relevantCats.has(cat);
        if (chip.hidden) continue;
        const lvl = clampPriorityLevel(entity.taskPriorities[cat] ?? 0);
        chip.textContent = `${TASK_CATEGORY_SHORT[cat]}: ${PRIORITY_LABELS[lvl]}`;
        chip.dataset.level = String(lvl);
        chip.dataset.tooltip = `${TASK_CATEGORY_LABELS[cat]}: ${lvl === 0 ? 'Off' : `Rank ${PRIORITY_LABELS[lvl]}${lvl === 1 ? ' (highest)' : ''}`} (click to cycle)`;
      }

      techOverrideEl.hidden = !entity.override;
      if (entity.override) {
        techOverrideEl.textContent = `Override: ${entity.override.kind.replaceAll('_', ' ')}`;
      }
      techAutoBtn.hidden = !entity.override;
      techCabBtn.hidden = entity.currentMachineId === null;
      techRestBtn.textContent = currentTechResting ? 'Recall' : 'Rest';
      return;
    }

    if (entity.kind === 'patron') {
      currentPatronMachineId = entity.seatedMachineId;
      titleEl.textContent = entity.id.replace('patron-', 'Guest #');
      badgeEl.textContent = entity.state === 'WALKING_TO_CABINET' ? 'WAITING' : entity.state;
      badgeEl.dataset.tone = entity.state === 'PLAYING' ? 'ok' : entity.state === 'LEAVING' ? 'high' : 'warn';

      const moodPct = Math.max(0, Math.min(100, Math.round(entity.patience)));
      const moodLabel = moodPct >= 60 ? 'Happy' : moodPct >= 30 ? 'Impatient' : 'Upset';
      patronMoodBar.value = moodPct;
      patronMoodBar.dataset.tone = moodPct >= 60 ? 'ok' : moodPct >= 30 ? 'warn' : 'high';
      patronMoodVal.textContent = `${moodLabel} (${moodPct}%)`;
      patronSeatEl.textContent = entity.seatedMachineId
        ? `Target cabinet: ${entity.seatedMachineId.toUpperCase()}`
        : 'Walking the floor';
      patronCabBtn.hidden = entity.seatedMachineId === null;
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
