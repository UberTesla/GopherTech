import { getMealInkClass } from '../sim/meal';
import type { MealEntry } from '../sim/types';

export interface MealLogViewController {
  readonly element: HTMLElement;
  update: (entries: readonly MealEntry[]) => void;
}

function formatTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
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

export function createMealLogView(): MealLogViewController {
  let lastSig = '';
  const root = createEl('div', 'hud-meal-log');
  const list = createEl('ul', 'hud-meal-list');
  list.setAttribute('role', 'list');
  root.append(list);

  function update(entries: readonly MealEntry[]): void {
    const sig = entries
      .map((e) => `${Math.floor(e.timestampSec)}:${e.initials}:${e.authorRole ?? e.role}:${e.reason}:${e.missedSignOff ? 1 : 0}`)
      .join('|');
    if (sig === lastSig) return;
    lastSig = sig;

    list.replaceChildren();
    if (entries.length === 0) {
      list.append(createEl('li', 'hud-meal-empty', 'No cabinet entries yet'));
      return;
    }

    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const e = entries[i];
      const inkClass = getMealInkClass(e);
      const item = createEl('li', `hud-meal-item ${inkClass}`);
      if (e.reason === 'ROOT_CAUSE') item.dataset.kind = 'root_cause';
      else if (e.missedSignOff) item.dataset.kind = 'unsigned';
      else if ((e.authorRole ?? e.role) === 'inspector' || e.initials === 'GB') item.dataset.kind = 'inspector';

      const head = createEl('div', 'hud-meal-head');
      head.append(
        createEl('span', 'hud-meal-time', formatTime(e.timestampSec)),
        createEl('span', 'hud-meal-init', e.initials),
        createEl('span', 'hud-meal-reason', e.reason),
      );
      if (e.missedSignOff) {
        head.append(createEl('span', 'hud-meal-flag', 'UNSIGNED'));
      }
      item.append(head);

      const detailParts: string[] = [];
      if (e.faultId) detailParts.push(e.faultId);
      if (e.note) detailParts.push(e.note);
      if (detailParts.length > 0) {
        item.append(createEl('div', 'hud-meal-note', detailParts.join(' · ')));
      }
      list.append(item);
    }
  }

  update([]);
  return { element: root, update };
}
