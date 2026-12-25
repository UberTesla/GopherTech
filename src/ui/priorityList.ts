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
  readonly element: HTMLOListElement;
  update: (role: StaffRole, taskPriorities: Readonly<Record<TaskCategory, number>>) => void;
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
  const list = createEl('ol', 'hud-prio-list');
  list.setAttribute('aria-label', 'Task priority order');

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
      callbacks.onToggle(cat);
    });

    controls.append(upBtn, downBtn, toggleBtn);
    row.append(rankEl, nameEl, controls);
    rows.set(cat, { row, rankEl, nameEl, upBtn, downBtn, toggleBtn });
    list.append(row);
  }

  function update(role: StaffRole, taskPriorities: Readonly<Record<TaskCategory, number>>): void {
    const normalized = getEffectiveTaskPriorities({ role, taskPriorities: { ...taskPriorities } });
    const ordered = getOrderedTaskCategories({ role, taskPriorities: normalized });
    const orderedSet = new Set(ordered);
    const activeCount = ordered.filter((cat) => normalized[cat] > 0).length;

    for (let i = 0; i < ordered.length; i += 1) {
      const cat = ordered[i];
      const ref = rows.get(cat)!;
      const lvl = clampPriorityLevel(normalized[cat]);
      const isOn = lvl > 0;

      ref.row.hidden = false;
      ref.row.dataset.level = String(lvl);
      ref.rankEl.textContent = isOn ? PRIORITY_LABELS[lvl] : '—';
      ref.nameEl.textContent = TASK_CATEGORY_LABELS[cat];

      const showMoves = isOn && activeCount > 1;
      ref.upBtn.hidden = !showMoves;
      ref.downBtn.hidden = !showMoves;
      if (showMoves) {
        ref.upBtn.setAttribute('aria-disabled', String(i === 0));
        ref.downBtn.setAttribute('aria-disabled', String(i === activeCount - 1));
      }

      ref.toggleBtn.textContent = isOn ? 'On' : 'Off';
      ref.toggleBtn.setAttribute('aria-pressed', String(isOn));
      ref.toggleBtn.dataset.tooltip = isOn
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

  return { element: list, update };
}
