import {
  PRIORITY_LABELS,
  TASK_CATEGORIES,
  TASK_CATEGORY_LABELS,
  clampPriorityLevel,
  getEffectiveTaskPriorities,
  getOrderedTaskCategories,
} from '../sim/priorities';
import type { StaffRole, TaskCategory } from '../sim/types';

export interface PriorityListCallbacks {
  onMove: (category: TaskCategory, direction: 'up' | 'down') => void;
  onToggle: (category: TaskCategory) => void;
}

export interface PriorityListController {
  readonly element: HTMLElement;
  update: (
    role: StaffRole,
    taskPriorities: Readonly<Record<TaskCategory, number>>,
    maxSlots?: number,
  ) => void;
}

interface PriorityRowRefs {
  row: HTMLLIElement;
  rankEl: HTMLSpanElement;
  nameEl: HTMLSpanElement;
  upBtn: HTMLButtonElement;
  downBtn: HTMLButtonElement;
  toggleBtn: HTMLButtonElement;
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

export function createPriorityList(callbacks: PriorityListCallbacks): PriorityListController {
  const wrap = createEl('div', 'hud-prio-wrap');
  const head = createEl('div', 'hud-prio-head');
  const titleEl = createEl('span', 'hud-prio-title', 'Task Order');
  const slotsEl = createEl('span', 'hud-prio-slots', 'Slots: 0 / 3');
  head.append(titleEl, slotsEl);

  const list = createEl('ol', 'hud-prio-list');
  list.setAttribute('aria-label', 'Task priority order');
  wrap.append(head, list);

  const rows = new Map<TaskCategory, PriorityRowRefs>();
  for (const cat of TASK_CATEGORIES) {
    const row = createEl('li', 'hud-prio-row');
    row.dataset.level = '0';

    const rankEl = createEl('span', 'hud-prio-rank', '—');
    const nameEl = createEl('span', 'hud-prio-name', TASK_CATEGORY_LABELS[cat]);

    const controls = createEl('div', 'hud-prio-controls');
    const upBtn = createEl('button', 'hud-btn hud-prio-move', '▲');
    const downBtn = createEl('button', 'hud-btn hud-prio-move', '▼');
    const toggleBtn = createEl('button', 'hud-btn hud-prio-toggle', 'On');
    upBtn.type = downBtn.type = toggleBtn.type = 'button';
    upBtn.setAttribute('aria-label', `Move ${TASK_CATEGORY_LABELS[cat]} higher`);
    downBtn.setAttribute('aria-label', `Move ${TASK_CATEGORY_LABELS[cat]} lower`);
    upBtn.dataset.tooltip = 'Higher priority';
    downBtn.dataset.tooltip = 'Lower priority';

    upBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (upBtn.getAttribute('aria-disabled') === 'true') return;
      callbacks.onMove(cat, 'up');
    });
    downBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (downBtn.getAttribute('aria-disabled') === 'true') return;
      callbacks.onMove(cat, 'down');
    });
    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (toggleBtn.getAttribute('aria-disabled') === 'true') return;
      callbacks.onToggle(cat);
    });

    controls.append(upBtn, downBtn, toggleBtn);
    row.append(rankEl, nameEl, controls);
    rows.set(cat, { row, rankEl, nameEl, upBtn, downBtn, toggleBtn });
    list.append(row);
  }

  function update(
    role: StaffRole,
    taskPriorities: Readonly<Record<TaskCategory, number>>,
    maxSlots = 3,
  ): void {
    const normalized = getEffectiveTaskPriorities({ role, taskPriorities: { ...taskPriorities } });
    const ordered = getOrderedTaskCategories({ role, taskPriorities: normalized });
    wrap.hidden = ordered.length === 0;
    if (ordered.length === 0) return;
    const orderedSet = new Set(ordered);
    const activeCount = ordered.filter((cat) => normalized[cat] > 0).length;
    const cap = Math.max(1, Math.floor(maxSlots));
    const shownActive = Math.min(activeCount, cap);
    const atCap = activeCount >= cap;

    slotsEl.textContent =
      activeCount > cap
        ? `Slots: ${shownActive} / ${cap} (${activeCount - cap} paused)`
        : `Slots: ${activeCount} / ${cap}`;
    slotsEl.dataset.full = String(atCap);
    slotsEl.dataset.over = String(activeCount > cap);
    slotsEl.dataset.tooltip = atCap
      ? 'Expand Priority Slot Cap in Policies to enable more simultaneous tasks'
      : 'Active task slots allowed per staff member';

    for (let i = 0; i < ordered.length; i += 1) {
      const cat = ordered[i];
      const ref = rows.get(cat)!;
      const lvl = clampPriorityLevel(normalized[cat]);
      const isOn = lvl > 0;
      const isTrimmed = isOn && lvl > cap;

      ref.row.hidden = false;
      ref.row.dataset.level = String(lvl);
      ref.row.dataset.trimmed = String(isTrimmed);
      ref.rankEl.textContent = isOn ? PRIORITY_LABELS[lvl] : '—';
      if (isTrimmed) {
        ref.rankEl.dataset.tooltip = 'Paused above slot cap — expand Priority Slot Cap in Policies';
      } else {
        delete ref.rankEl.dataset.tooltip;
      }
      ref.nameEl.textContent = TASK_CATEGORY_LABELS[cat];

      const showMoves = isOn && activeCount > 1;
      ref.upBtn.hidden = !showMoves;
      ref.downBtn.hidden = !showMoves;
      if (showMoves) {
        ref.upBtn.setAttribute('aria-disabled', String(i === 0));
        ref.downBtn.setAttribute('aria-disabled', String(i === activeCount - 1));
      }

      const lockEnable = !isOn && atCap;
      ref.toggleBtn.textContent = isTrimmed ? 'Cap' : isOn ? 'On' : 'Off';
      ref.toggleBtn.setAttribute('aria-pressed', String(isOn && !isTrimmed));
      ref.toggleBtn.setAttribute('aria-disabled', String(lockEnable));
      ref.toggleBtn.dataset.tooltip = lockEnable
        ? `Slot cap (${cap}) reached — expand Priority Slot Cap in Policies`
        : isOn
          ? `Turn ${TASK_CATEGORY_LABELS[cat]} off`
          : `Enable ${TASK_CATEGORY_LABELS[cat]} at bottom of order`;

      if (list.children[i] !== ref.row) {
        list.insertBefore(ref.row, list.children[i] ?? null);
      }
    }

    for (const cat of TASK_CATEGORIES) {
      if (!orderedSet.has(cat)) {
        rows.get(cat)!.row.hidden = true;
      }
    }
  }

  return { element: wrap, update };
}
