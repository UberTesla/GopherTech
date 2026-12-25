import './staffPanel.css';
import { FAULT_CATALOG, getRelevantFaultsForRole } from '../sim/faults';
import { getRelevantTaskCategories } from '../sim/priorities';
import { STAFF_LOG_TAG_META } from '../sim/staffLog';
import { STAFF_SHIFT_OPTIONS } from '../sim/shiftConfig';
import {
  STAFF_DEPARTMENTS,
  STAFF_DEPARTMENT_LABELS,
  STAFF_POSITIONS,
  STAFF_STATUS_FILTERS,
  STAFF_STATUS_LABELS,
  countActiveStaffFilters,
  createEmptyStaffFilter,
  matchesStaffFilter,
  sortStaffByPosition,
} from '../sim/staffFilter';
import type { StaffDepartment, StaffStatusFilter } from '../sim/staffFilter';
import { TECH_TUNING } from '../sim/tech';
import type { FaultId, StaffRole, StaffRoleBadge, StaffShiftAssignment, TaskCategory, TechState } from '../sim/types';
import type { StaffSnapshot } from '../sim/world';
import { FAULT_META } from './inspector';
import { createPriorityList } from './priorityList';
import type { PriorityListController } from './priorityList';
import { createTimerRing } from './timerRing';
import type { TimerRingController } from './timerRing';

export interface StaffPanelCallbacks {
  onFireTech: (techId: string) => void;
  onSendToRest: (techId: string) => void;
  onSelectTech: (techId: string) => void;
  onCancelOverride?: (techId: string) => void;
  onRecallTech?: (techId: string) => void;
  onPromoteStaff?: (techId: string, targetRole?: 'lead' | 'bench') => void;
  onSuspendStaff?: (techId: string) => void;
  onReinstateStaff?: (techId: string) => void;
  onPairTechs?: (traineeId: string, mentorId: string) => void;
  onUnpairTech?: (techId: string) => void;
  onClearDiscipline?: (techId: string) => void;
  onMoveTaskPriority?: (techId: string, category: TaskCategory, direction: 'up' | 'down') => void;
  onToggleTaskPriority?: (techId: string, category: TaskCategory) => void;
  onSetStaffShift?: (techId: string, shift: StaffShiftAssignment) => void;
  onOpenStaffLog?: (techId: string) => void;
}

export interface StaffPanelController {
  readonly element: HTMLElement;
  update: (staff: readonly StaffSnapshot[], maxPrioritySlots?: number) => { count: number; tiredCount: number };
  destroy: () => void;
}

const ROLE_LABELS: Readonly<Record<StaffRole, string>> = {
  attendant: 'Attendant',
  green_tech: 'Green Tech',
  lead_tech: 'Lead Tech',
  bench_tech: 'Bench Tech',
  cage_cashier: 'Cage Cashier',
  cocktail_server: 'Cocktail Server',
  club_host: 'Club Host',
};

const STATE_LABELS: Readonly<Record<TechState, string>> = {
  IDLE: 'IDLE',
  WALKING_TO_CABINET: 'WALKING',
  DIAGNOSING: 'DIAGNOSING',
  WALKING_TO_PARTS: 'FETCHING PART',
  REPAIRING: 'REPAIRING',
  RESTING: 'RESTING',
};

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
};

const FIRE_CONFIRM_WINDOW_MS = 3500;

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

interface StaffRowRefs {
  row: HTMLLIElement;
  focusBtn: HTMLButtonElement;
  nameEl: HTMLSpanElement;
  roleEl: HTMLSpanElement;
  loyalEl: HTMLSpanElement;
  warnBadgeEl: HTMLSpanElement;
  stateEl: HTMLSpanElement;
  tipRing: TimerRingController;
  overrideRow: HTMLDivElement;
  overrideBadge: HTMLSpanElement;
  autoBtn: HTMLButtonElement;
  staminaBar: HTMLProgressElement;
  staminaVal: HTMLSpanElement;
  wageEl: HTMLSpanElement;
  details: HTMLDetailsElement;
  summaryEl: HTMLElement;
  masteryGrid: HTMLDivElement;
  pills: Map<FaultId, HTMLSpanElement>;
  prioList: PriorityListController;
  promoRow: HTMLDivElement;
  promoteBtn: HTMLButtonElement;
  promoteBenchBtn: HTMLButtonElement;
  hrRow: HTMLDivElement;
  hrBadge: HTMLSpanElement;
  pairBtn: HTMLButtonElement;
  clearDiscBtn: HTMLButtonElement;
  suspendBtn: HTMLButtonElement;
  restBtn: HTMLButtonElement;
  fireBtn: HTMLButtonElement;
  logBtn: HTMLButtonElement;
  logHighlightsEl: HTMLDivElement;
  shiftSelect: HTMLSelectElement;
  fireArmed: boolean;
  fireTimer: number | undefined;
  currentState: TechState;
  isSuspended: boolean;
  isPaired: boolean;
  canPair: boolean;
  firstMentorId: string | null;
  canFire: boolean;
  disputeRiskPct: number;
  settlementCash: number;
  canPromotePrimary: boolean;
  canPromoteBench: boolean;
  isBranchChoice: boolean;
}

export function createStaffPanel(
  callbacks: StaffPanelCallbacks,
  options: { embedded?: boolean } = {},
): StaffPanelController {
  const embedded = Boolean(options.embedded);
  let expanded = embedded;
  let filterTrayOpen = false;
  let lastStaff: readonly StaffSnapshot[] = [];
  let lastMaxSlots = 3;
  const filter = createEmptyStaffFilter();
  const rows = new Map<string, StaffRowRefs>();

  const area = createEl('div', 'hud-staff-area');
  const toggle = createEl('button', 'hud-btn hud-staff-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'hud-staff-panel');
  const toggleText = createEl('span', undefined, 'Staff');
  const badge = createEl('span', 'hud-staff-badge', '(0)');
  toggle.append(toggleText, badge);

  const panel = createEl('section', embedded ? 'hud-staff-embedded' : 'hud-staff-panel');
  panel.id = 'hud-staff-panel';
  panel.setAttribute('aria-label', 'Staff roster');
  panel.hidden = !embedded;
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());

  toggle.addEventListener('click', () => {
    expanded = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    panel.hidden = !expanded;
  });

  const filterBar = createEl('div', 'hud-staff-filter-bar');
  const filterToggleBtn = createEl('button', 'hud-btn hud-staff-filter-toggle', 'Filters');
  filterToggleBtn.type = 'button';
  filterToggleBtn.setAttribute('aria-expanded', 'false');
  const filterCountEl = createEl('span', 'hud-staff-filter-count', '0 / 0');
  const filterClearBtn = createEl('button', 'hud-btn hud-staff-filter-clear', 'Clear');
  filterClearBtn.type = 'button';
  filterClearBtn.hidden = true;
  filterBar.append(filterToggleBtn, filterCountEl, filterClearBtn);

  const filterTray = createEl('div', 'hud-staff-filter-tray');
  filterTray.hidden = true;

  const chipBtns: { el: HTMLButtonElement; isSelected: () => boolean }[] = [];
  const syncFilterUi = (): void => {
    const activeCount = countActiveStaffFilters(filter);
    filterToggleBtn.textContent = activeCount > 0 ? `Filters (${activeCount})` : 'Filters';
    filterToggleBtn.dataset.active = String(activeCount > 0);
    filterClearBtn.hidden = activeCount === 0;
    for (const chip of chipBtns) {
      chip.el.setAttribute('aria-pressed', String(chip.isSelected()));
    }
  };

  function makeFilterGroup<T extends string>(
    label: string,
    values: readonly T[],
    getLabel: (value: T) => string,
    targetSet: Set<T>,
  ): HTMLDivElement {
    const group = createEl('div', 'hud-staff-filter-group');
    group.append(createEl('span', 'hud-staff-filter-lbl', label));
    const chips = createEl('div', 'hud-staff-filter-chips');
    for (const value of values) {
      const btn = createEl('button', 'hud-btn hud-staff-chip', getLabel(value));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (targetSet.has(value)) targetSet.delete(value);
        else targetSet.add(value);
        syncFilterUi();
        if (lastStaff.length > 0) update(lastStaff, lastMaxSlots);
      });
      chips.append(btn);
      chipBtns.push({ el: btn, isSelected: () => targetSet.has(value) });
    }
    group.append(chips);
    return group;
  }

  const shiftChipLabels: Readonly<Record<StaffShiftAssignment, string>> = {
    flex: 'Flex',
    day: 'Day',
    swing: 'Swing',
    graveyard: 'Grave',
  };
  filterTray.append(
    makeFilterGroup<StaffDepartment>('Dept', STAFF_DEPARTMENTS, (d) => STAFF_DEPARTMENT_LABELS[d], filter.departments),
    makeFilterGroup<StaffRoleBadge>('Position', STAFF_POSITIONS, (p) => p, filter.positions),
    makeFilterGroup<StaffShiftAssignment>('Shift', STAFF_SHIFT_OPTIONS, (s) => shiftChipLabels[s], filter.shifts),
    makeFilterGroup<StaffStatusFilter>('Status', STAFF_STATUS_FILTERS, (s) => STAFF_STATUS_LABELS[s], filter.statuses),
  );

  filterToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    filterTrayOpen = !filterTrayOpen;
    filterToggleBtn.setAttribute('aria-expanded', String(filterTrayOpen));
    filterTray.hidden = !filterTrayOpen;
  });
  filterClearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    filter.departments.clear();
    filter.positions.clear();
    filter.shifts.clear();
    filter.statuses.clear();
    syncFilterUi();
    update(lastStaff, lastMaxSlots);
  });

  const list = createEl('ul', 'hud-staff-list');
  list.setAttribute('role', 'list');

  const emptyEl = createEl('p', 'hud-staff-empty', 'No staff match the active filters.');
  emptyEl.hidden = true;

  const footer = createEl('div', 'hud-staff-footer');
  const payrollLabel = createEl('span', undefined, 'Payroll / cycle');
  const payrollVal = createEl('span', undefined, '$0');
  footer.append(payrollLabel, payrollVal);

  panel.append(filterBar, filterTray, list, emptyEl, footer);
  area.append(toggle, panel);

  function getFireIdleLabel(ref: StaffRowRefs): string {
    return ref.canFire && ref.disputeRiskPct > 0 ? `Fire ⚠${ref.disputeRiskPct}%` : 'Fire';
  }

  function disarmFire(ref: StaffRowRefs): void {
    ref.fireArmed = false;
    ref.fireBtn.textContent = getFireIdleLabel(ref);
    ref.fireBtn.dataset.confirm = 'false';
    if (ref.fireTimer !== undefined) {
      window.clearTimeout(ref.fireTimer);
      ref.fireTimer = undefined;
    }
  }

  function createRow(member: StaffSnapshot): StaffRowRefs {
    const row = createEl('li', 'hud-staff-row');
    const head = createEl('div', 'hud-staff-head');
    const focusBtn = createEl('button', 'hud-staff-focus');
    focusBtn.type = 'button';
    focusBtn.title = `Open ${member.fullName}'s details`;
    focusBtn.dataset.tooltip = `Open ${member.fullName}'s details`;
    const nameEl = createEl('span', 'hud-staff-name', member.fullName);
    const roleEl = createEl('span', 'hud-staff-role', member.roleBadge);
    roleEl.dataset.role = member.role;
    roleEl.dataset.badge = member.roleBadge;
    const loyalEl = createEl('span', 'hud-staff-loyal', 'LOYAL');
    loyalEl.hidden = !member.promotedFromWithin;
    const warnBadgeEl = createEl('span', 'hud-staff-warn-badge', '');
    warnBadgeEl.hidden = true;
    focusBtn.append(nameEl, roleEl, loyalEl, warnBadgeEl);
    focusBtn.addEventListener('click', () => callbacks.onSelectTech(member.id));

    const wageEl = createEl('span', 'hud-staff-wage', `$${member.wage}/cyc`);
    head.append(focusBtn, wageEl);

    const statusLine = createEl('div', 'hud-staff-status-line');
    const stateWrap = createEl('div', 'hud-staff-state-wrap');
    const tipRing = createTimerRing({ size: 16, showText: false, tone: 'gold', ariaLabel: 'Tip boost timer' });
    tipRing.element.hidden = true;
    const stateEl = createEl('span', 'hud-staff-state', STATE_LABELS[member.state]);
    stateWrap.append(tipRing.element, stateEl);
    const staminaWrap = createEl('div', 'hud-staff-stamina-wrap');
    const staminaBar = document.createElement('progress');
    staminaBar.className = 'hud-staff-stamina';
    staminaBar.max = 100;
    staminaBar.value = Math.round(member.stamina);
    staminaBar.setAttribute('aria-label', `${member.name} stamina`);
    const staminaVal = createEl('span', 'hud-staff-stamina-val', `${Math.round(member.stamina)}%`);
    staminaWrap.append(staminaBar, staminaVal);
    statusLine.append(stateWrap, staminaWrap);

    const details = createEl('details', 'hud-staff-mastery');
    const summaryEl = createEl('summary', undefined, 'Mastery · Tasks');
    const prioList = createPriorityList({
      onMove: (cat, dir) => callbacks.onMoveTaskPriority?.(member.id, cat, dir),
      onToggle: (cat) => callbacks.onToggleTaskPriority?.(member.id, cat),
    });
    const masteryGrid = createEl('div', 'hud-staff-mastery-grid');
    const pills = new Map<FaultId, HTMLSpanElement>();
    for (const f of FAULT_CATALOG) {
      const pill = createEl('span', 'hud-mastery-pill', SHORT_FAULT_NAMES[f.id]);
      pills.set(f.id, pill);
      masteryGrid.append(pill);
    }
    details.append(summaryEl, prioList.element, masteryGrid);

    const overrideRow = createEl('div', 'hud-staff-override-row');
    overrideRow.hidden = true;
    const overrideBadge = createEl('span', 'hud-staff-override-badge', 'OVERRIDE');
    const autoBtn = createEl('button', 'hud-btn hud-staff-auto-btn', 'Auto');
    autoBtn.type = 'button';
    autoBtn.addEventListener('click', () => callbacks.onCancelOverride?.(member.id));
    overrideRow.append(overrideBadge, autoBtn);

    const hrRow = createEl('div', 'hud-staff-hr-row');
    hrRow.hidden = true;
    const hrBadge = createEl('span', 'hud-staff-hr-badge', '');
    const clearDiscBtn = createEl('button', 'hud-btn hud-staff-auto-btn', 'Clear Step');
    clearDiscBtn.type = 'button';
    clearDiscBtn.hidden = true;
    hrRow.append(hrBadge, clearDiscBtn);

    const promoRow = createEl('div', 'hud-staff-promo-row');
    const promoteBtn = createEl('button', 'hud-btn hud-staff-btn hud-staff-promo-btn', 'Promote');
    const promoteBenchBtn = createEl('button', 'hud-btn hud-staff-btn hud-staff-promo-btn', '→ Bench');
    promoteBtn.type = promoteBenchBtn.type = 'button';
    promoteBenchBtn.hidden = true;
    promoRow.append(promoteBtn, promoteBenchBtn);

    const actions = createEl('div', 'hud-staff-actions hud-staff-actions-3');
    const restBtn = createEl('button', 'hud-btn hud-staff-btn', 'Rest');
    const suspendBtn = createEl('button', 'hud-btn hud-staff-btn hud-staff-suspend', 'Suspend');
    const fireBtn = createEl('button', 'hud-btn hud-staff-btn hud-staff-fire', 'Fire');
    const pairBtn = createEl('button', 'hud-btn hud-staff-btn hud-staff-pair', 'Pair');
    const logBtn = createEl('button', 'hud-btn hud-staff-btn hud-staff-log-btn', 'Log (0)');
    restBtn.type = suspendBtn.type = fireBtn.type = pairBtn.type = logBtn.type = 'button';
    logBtn.dataset.tooltip = 'Open tagged action & discipline log for this employee';
    logBtn.addEventListener('click', () => callbacks.onOpenStaffLog?.(member.id));
    pairBtn.hidden = true;
    const logHighlightsEl = createEl('div', 'hud-staff-log-highlights');
    logHighlightsEl.hidden = true;

    const shiftWrap = createEl('div', 'hud-staff-shift-row');
    shiftWrap.append(createEl('span', 'hud-staff-shift-lbl', 'Shift'));
    const shiftSelect = document.createElement('select');
    shiftSelect.className = 'hud-staff-shift-select';
    shiftSelect.setAttribute('aria-label', `${member.fullName} assigned shift`);
    const shiftLabels: Record<StaffShiftAssignment, string> = {
      flex: 'Flex',
      day: 'Day',
      swing: 'Swing',
      graveyard: 'Grave',
    };
    for (const optVal of STAFF_SHIFT_OPTIONS) {
      const opt = document.createElement('option');
      opt.value = optVal;
      opt.textContent = shiftLabels[optVal];
      shiftSelect.append(opt);
    }
    shiftSelect.value = member.assignedShift;
    shiftSelect.addEventListener('change', () => {
      callbacks.onSetStaffShift?.(member.id, shiftSelect.value as StaffShiftAssignment);
    });
    shiftWrap.append(shiftSelect);

    const ref: StaffRowRefs = {
      row, focusBtn, nameEl, roleEl, loyalEl, warnBadgeEl, stateEl, tipRing, overrideRow, overrideBadge, autoBtn, staminaBar, staminaVal, wageEl, details, summaryEl, masteryGrid, pills, prioList, promoRow, promoteBtn, promoteBenchBtn, hrRow, hrBadge, pairBtn, clearDiscBtn, suspendBtn, restBtn, fireBtn, logBtn, logHighlightsEl, shiftSelect,
      fireArmed: false, fireTimer: undefined, currentState: member.state,
      isSuspended: false, isPaired: false, canPair: false, firstMentorId: null, canFire: true,
      disputeRiskPct: 0, settlementCash: 0,
      canPromotePrimary: false, canPromoteBench: false, isBranchChoice: false,
    };

    clearDiscBtn.addEventListener('click', () => callbacks.onClearDiscipline?.(member.id));
    pairBtn.addEventListener('click', () => {
      if (ref.isPaired) callbacks.onUnpairTech?.(member.id);
      else if (ref.canPair && ref.firstMentorId) callbacks.onPairTechs?.(member.id, ref.firstMentorId);
    });
    suspendBtn.addEventListener('click', () => {
      if (ref.isSuspended) callbacks.onReinstateStaff?.(member.id);
      else callbacks.onSuspendStaff?.(member.id);
    });

    promoteBtn.addEventListener('click', () => {
      if (!ref.canPromotePrimary) return;
      callbacks.onPromoteStaff?.(member.id, ref.isBranchChoice ? 'lead' : undefined);
    });
    promoteBenchBtn.addEventListener('click', () => {
      if (!ref.canPromoteBench) return;
      callbacks.onPromoteStaff?.(member.id, 'bench');
    });

    restBtn.addEventListener('click', () => {
      if (ref.currentState === 'RESTING') {
        callbacks.onRecallTech?.(member.id);
        return;
      }
      callbacks.onSendToRest(member.id);
    });
    fireBtn.addEventListener('click', () => {
      if (!ref.canFire) return;
      if (!ref.fireArmed) {
        ref.fireArmed = true;
        fireBtn.textContent = 'Confirm?';
        fireBtn.dataset.confirm = 'true';
        ref.fireTimer = window.setTimeout(() => disarmFire(ref), FIRE_CONFIRM_WINDOW_MS);
        return;
      }
      disarmFire(ref);
      callbacks.onFireTech(member.id);
    });

    actions.append(restBtn, suspendBtn, fireBtn, pairBtn, logBtn);
    row.append(head, statusLine, shiftWrap, overrideRow, hrRow, logHighlightsEl, promoRow, details, actions);
    return ref;
  }

  function update(staff: readonly StaffSnapshot[], maxPrioritySlots = 3): { count: number; tiredCount: number } {
    lastStaff = staff;
    lastMaxSlots = maxPrioritySlots;
    badge.textContent = `(${staff.length})`;
    const activeIds = new Set<string>();
    let totalPayroll = 0;
    let visiblePayroll = 0;
    let visibleCount = 0;
    let tiredCount = 0;
    const canFireAny = staff.length > 1;
    const activeFilterCount = countActiveStaffFilters(filter);
    const sortedStaff = sortStaffByPosition(staff);

    for (let i = 0; i < sortedStaff.length; i += 1) {
      const member = sortedStaff[i];
      activeIds.add(member.id);
      totalPayroll += member.wage;
      const pct = Math.max(0, Math.min(100, Math.round(member.stamina)));
      if (pct < 25) tiredCount += 1;

      let ref = rows.get(member.id);
      if (!ref) {
        ref = createRow(member);
        rows.set(member.id, ref);
        list.append(ref.row);
      }
      if (list.children[i] !== ref.row) {
        list.insertBefore(ref.row, list.children[i] ?? null);
      }
      const isVisible = matchesStaffFilter(member, filter);
      ref.row.hidden = !isVisible;
      if (isVisible) {
        visibleCount += 1;
        visiblePayroll += member.wage;
      }

      ref.currentState = member.state;
      ref.canFire = canFireAny;
      ref.isSuspended = member.suspended;
      ref.isPaired = Boolean(member.pairedWithTechId);
      const mentors = staff.filter(
        (m) => m.id !== member.id && !m.suspended && (m.roleBadge === 'LEAD' || m.roleBadge === 'T2'),
      );
      ref.firstMentorId = mentors[0]?.id ?? null;
      const isTrainee = !member.suspended && (member.roleBadge === 'T0' || member.roleBadge === 'T1');
      ref.canPair = isTrainee && mentors.length > 0;
      ref.pairBtn.hidden = !(ref.isPaired || isTrainee);
      ref.pairBtn.textContent = ref.isPaired ? 'Unpair' : 'Pair';
      ref.pairBtn.setAttribute('aria-disabled', String(!ref.isPaired && !ref.canPair));
      if (!ref.isPaired && !ref.canPair) {
        ref.pairBtn.dataset.tooltip = 'Requires an active Tech II or Lead Tech mentor';
      } else {
        delete ref.pairBtn.dataset.tooltip;
      }

      ref.suspendBtn.textContent = member.suspended ? 'Reinstate' : 'Suspend';
      ref.suspendBtn.dataset.suspended = String(member.suspended);

      const hrTags: string[] = [];
      if (member.suspended) hrTags.push('SUSPENDED');
      if (member.pairedWithName) hrTags.push(`Paired: ${member.pairedWithName}`);
      if (member.shadowRequiredRemaining > 0) hrTags.push(`Shadow: ${member.shadowRequiredRemaining}`);
      if (member.disciplineLevel > 0) hrTags.push(`L${member.disciplineLevel} ${member.disciplineLabel}`);
      ref.hrRow.hidden = hrTags.length === 0;
      ref.hrBadge.textContent = hrTags.join(' · ');
      ref.hrBadge.dataset.alert = String(member.suspended || member.disciplineLevel >= 2);
      ref.clearDiscBtn.hidden = member.disciplineLevel <= 0;

      ref.focusBtn.title = `Open ${member.fullName}'s details`;
      ref.focusBtn.dataset.tooltip = `Open ${member.fullName}'s details`;
      ref.nameEl.textContent = member.fullName;
      ref.roleEl.textContent = member.roleBadge;
      ref.roleEl.dataset.role = member.role;
      ref.roleEl.dataset.badge = member.roleBadge;
      ref.roleEl.dataset.tooltip = `${ROLE_LABELS[member.role]} (${member.initials})`;
      ref.loyalEl.hidden = !member.promotedFromWithin;
      ref.warnBadgeEl.hidden = member.disciplineLevel <= 0;
      if (member.disciplineLevel > 0) {
        ref.warnBadgeEl.textContent = `⚠ L${member.disciplineLevel}`;
        ref.warnBadgeEl.dataset.severe = String(member.disciplineLevel >= 2);
        ref.warnBadgeEl.dataset.tooltip = `${member.disciplineLabel} (${member.disciplineCount} record${member.disciplineCount === 1 ? '' : 's'})`;
      }
      ref.logBtn.textContent = `Log (${member.logTotal})`;
      ref.logBtn.dataset.attention = String(member.logHasAttention);
      ref.logHighlightsEl.hidden = member.logHighlights.length === 0;
      if (member.logHighlights.length > 0) {
        ref.logHighlightsEl.replaceChildren(
          ...member.logHighlights.map((h) => {
            const meta = STAFF_LOG_TAG_META[h.tag];
            const pill = createEl('span', 'hud-slog-pill', `${meta.label} ${h.count}`);
            pill.dataset.tone = meta.tone;
            return pill;
          }),
        );
      }
      ref.wageEl.textContent = `$${member.wage}/cyc`;

      const promo = member.promotion;
      ref.promoRow.hidden = promo.nextLabel === null;
      ref.isBranchChoice = promo.requiresBranchChoice;
      if (promo.nextLabel !== null) {
        if (promo.requiresBranchChoice) {
          ref.canPromotePrimary = promo.leadEligible;
          ref.canPromoteBench = promo.benchEligible;
          ref.promoteBtn.textContent = '→ Lead';
          ref.promoteBtn.setAttribute('aria-disabled', String(!promo.leadEligible));
          if (promo.leadReason) ref.promoteBtn.dataset.tooltip = promo.leadReason;
          else delete ref.promoteBtn.dataset.tooltip;

          ref.promoteBenchBtn.hidden = false;
          ref.promoteBenchBtn.setAttribute('aria-disabled', String(!promo.benchEligible));
          if (promo.benchReason) ref.promoteBenchBtn.dataset.tooltip = promo.benchReason;
          else delete ref.promoteBenchBtn.dataset.tooltip;
        } else {
          ref.canPromotePrimary = promo.eligible;
          ref.canPromoteBench = false;
          ref.promoteBtn.textContent = `Promote → ${promo.nextLabel}`;
          ref.promoteBtn.setAttribute('aria-disabled', String(!promo.eligible));
          if (promo.reason) ref.promoteBtn.dataset.tooltip = promo.reason;
          else delete ref.promoteBtn.dataset.tooltip;
          ref.promoteBenchBtn.hidden = true;
        }
      }

      const boosted = member.tipBoostTimer > 0;
      ref.tipRing.element.hidden = !boosted;
      if (boosted) {
        ref.tipRing.update(member.tipBoostTimer, TECH_TUNING.tipBoostDurationSec, 'gold');
      }
      ref.row.dataset.clockedOut = String(member.clockedOut);
      if (document.activeElement !== ref.shiftSelect) {
        ref.shiftSelect.value = member.assignedShift;
      }
      ref.stateEl.textContent = member.clockedOut
        ? 'OFF-SHIFT'
        : boosted
          ? 'TIP BOOST!'
          : STATE_LABELS[member.state];
      ref.stateEl.dataset.boost = String(boosted && !member.clockedOut);

      ref.staminaBar.value = pct;
      ref.staminaBar.dataset.tone = pct < 25 ? 'low' : pct < 55 ? 'warn' : 'ok';
      ref.staminaVal.textContent = `${pct}%`;

      const relevantFaults = getRelevantFaultsForRole(member.role);
      const relevantTasks = getRelevantTaskCategories(member.role);
      const relevantSet = new Set(relevantFaults.map((f) => f.id));
      ref.details.hidden = relevantFaults.length === 0 && relevantTasks.length === 0;
      ref.masteryGrid.hidden = relevantFaults.length === 0;

      let masteredCount = 0;
      for (const f of FAULT_CATALOG) {
        const pill = ref.pills.get(f.id)!;
        const isRelevant = relevantSet.has(f.id);
        pill.hidden = !isRelevant;
        if (!isRelevant) continue;
        const val =
          member.role === 'lead_tech' || member.role === 'bench_tech'
            ? 100
            : Math.round(member.knownFaults[f.id] ?? 0);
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

      ref.prioList.update(member.role, member.taskPriorities, maxPrioritySlots);

      ref.summaryEl.textContent = member.role === 'lead_tech'
        ? 'Mastery (All) · Tasks'
        : member.role === 'bench_tech'
          ? 'Bench Mastery (All) · Tasks'
          : member.role === 'attendant'
            ? `Service Mastery (${masteredCount}/${relevantFaults.length}) · Tasks`
            : `Mastery (${masteredCount}/${relevantFaults.length}) · Tasks`;

      ref.overrideRow.hidden = !member.override;
      if (member.override) {
        ref.overrideBadge.textContent =
          member.override.kind === 'ASSIGN_MACHINE'
            ? `OVERRIDE · ${(member.override.targetMachineId ?? '').toUpperCase()}`
            : member.override.kind === 'FORCE_REST'
              ? 'OVERRIDE · REST'
              : 'OVERRIDE · FLOOR';
      }

      const isResting = member.state === 'RESTING';
      ref.restBtn.textContent = isResting ? 'Recall' : 'Rest';
      ref.restBtn.setAttribute('aria-disabled', 'false');
      ref.fireBtn.setAttribute('aria-disabled', String(!canFireAny));
      ref.disputeRiskPct = member.terminationDisputeRiskPct;
      ref.settlementCash = member.terminationSettlementCash;
      if (!canFireAny) {
        ref.fireBtn.dataset.risk = 'false';
        ref.fireBtn.dataset.tooltip = 'Cannot dismiss the last staff member on the floor';
        if (ref.fireArmed) disarmFire(ref);
        else ref.fireBtn.textContent = 'Fire';
      } else if (member.terminationDisputeRiskPct > 0) {
        ref.fireBtn.dataset.risk = 'true';
        ref.fireBtn.dataset.tooltip = `Wrongful termination dispute risk: ~${member.terminationDisputeRiskPct}% (est. $${member.terminationSettlementCash.toLocaleString()} settlement). Issue L3 PIP / Final Notice to terminate cleanly.`;
        if (!ref.fireArmed) ref.fireBtn.textContent = getFireIdleLabel(ref);
      } else {
        ref.fireBtn.dataset.risk = 'false';
        ref.fireBtn.dataset.tooltip = 'Final / PIP on file — clean termination (0% dispute risk)';
        if (!ref.fireArmed) ref.fireBtn.textContent = 'Fire';
      }
    }

    for (const [id, ref] of rows.entries()) {
      if (!activeIds.has(id)) {
        disarmFire(ref);
        ref.row.remove();
        rows.delete(id);
      }
    }

    toggle.dataset.alert = String(tiredCount > 0);
    filterCountEl.textContent =
      activeFilterCount > 0 ? `${visibleCount} / ${staff.length} shown` : `${staff.length} total`;
    emptyEl.hidden = !(staff.length > 0 && visibleCount === 0);
    payrollVal.textContent =
      activeFilterCount > 0 ? `$${visiblePayroll} / $${totalPayroll}` : `$${totalPayroll}`;
    return { count: staff.length, tiredCount };
  }

  function destroy(): void {
    for (const ref of rows.values()) disarmFire(ref);
    rows.clear();
  }

  return { element: embedded ? panel : area, update, destroy };
}
