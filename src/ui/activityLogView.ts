import './activityLogView.css';
import { formatLogTimestamp } from '../sim/activityLog';
import type { ActivityLogCategory, ActivityLogEntry } from '../sim/types';

export interface ActivityLogViewOptions {
  readonly showFilters?: boolean;
  readonly emptyText?: string;
  readonly onFocusMachine?: (machineId: string) => void;
}

export interface ActivityLogViewController {
  readonly element: HTMLElement;
  update: (entries: readonly ActivityLogEntry[]) => void;
}

type LogFilter = 'all' | 'staff' | 'guest' | 'cabinet' | 'parts' | 'gaming' | 'fines';

const FILTER_DEFS: readonly { id: LogFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'staff', label: 'Staff' },
  { id: 'guest', label: 'Guest' },
  { id: 'cabinet', label: 'Cab' },
  { id: 'parts', label: 'Parts' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'fines', label: 'Fines' },
];

const CATEGORY_LABELS: Readonly<Record<ActivityLogCategory, string>> = {
  staff: 'Staff',
  guest: 'Guest',
  cabinet: 'Cab',
  parts: 'Parts',
  gaming: 'Gaming',
  economy: 'Econ',
  system: 'Sys',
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

export function createActivityLogView(options: ActivityLogViewOptions = {}): ActivityLogViewController {
  const showFilters = Boolean(options.showFilters);
  const emptyText = options.emptyText ?? 'No activity recorded yet.';
  let activeFilter: LogFilter = 'all';
  let lastEntries: readonly ActivityLogEntry[] = [];
  let lastSignature = '';

  const root = createEl('div', 'hud-log-view');
  const filterButtons = new Map<LogFilter, HTMLButtonElement>();

  if (showFilters) {
    const filterBar = createEl('div', 'hud-log-filters');
    for (const def of FILTER_DEFS) {
      const btn = createEl('button', 'hud-btn hud-log-filter-btn', def.label);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(def.id === activeFilter));
      btn.addEventListener('click', () => {
        if (activeFilter === def.id) return;
        activeFilter = def.id;
        for (const [id, button] of filterButtons) {
          button.setAttribute('aria-pressed', String(id === activeFilter));
        }
        render(lastEntries, true);
      });
      filterButtons.set(def.id, btn);
      filterBar.append(btn);
    }
    root.append(filterBar);
  }

  const list = createEl('div', 'hud-log-list');
  list.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  root.append(list);

  function render(entries: readonly ActivityLogEntry[], force = false): void {
    lastEntries = entries;
    const fineCount = entries.filter((e) => e.action.includes('FINE')).length;
    const finesBtn = filterButtons.get('fines');
    if (finesBtn) {
      finesBtn.textContent = fineCount > 0 ? `Fines (${fineCount})` : 'Fines';
    }
    const filtered = activeFilter === 'all'
      ? entries
      : activeFilter === 'fines'
        ? entries.filter((e) => e.action.includes('FINE'))
        : entries.filter((e) => e.category === activeFilter);
    const newest = filtered.length > 0 ? filtered[filtered.length - 1] : null;
    const sig = newest
      ? `${activeFilter}|${fineCount}|${filtered.length}|${newest.timestampSec}|${newest.action}|${newest.detail}`
      : `${activeFilter}|${fineCount}|0`;
    if (!force && sig === lastSignature) return;
    lastSignature = sig;

    const nodes: HTMLElement[] = [];
    if (filtered.length === 0) {
      nodes.push(createEl('p', 'hud-log-empty', emptyText));
    } else {
      for (let i = filtered.length - 1; i >= 0; i -= 1) {
        const entry = filtered[i];
        const machineId = entry.machineId;
        const canFocus = machineId !== undefined && options.onFocusMachine !== undefined;
        let row: HTMLElement;
        if (canFocus) {
          const btn = createEl('button', 'hud-log-row hud-log-row-clickable');
          btn.type = 'button';
          const label = machineId.toUpperCase();
          btn.setAttribute('aria-label', `Inspect ${label}`);
          btn.dataset.tooltip = `Inspect ${label}`;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            options.onFocusMachine?.(machineId);
          });
          row = btn;
        } else {
          row = createEl('div', 'hud-log-row');
        }
        row.dataset.tone = entry.tone;
        const timeEl = createEl('span', 'hud-log-time', formatLogTimestamp(entry.timestampSec));
        const headEl = createEl('div', 'hud-log-head');
        if (showFilters) {
          headEl.append(createEl('span', 'hud-log-cat', CATEGORY_LABELS[entry.category]));
        }
        headEl.append(createEl('span', 'hud-log-action', entry.action));
        const detailEl = createEl('div', 'hud-log-detail', entry.detail);
        row.append(timeEl, headEl, detailEl);
        nodes.push(row);
      }
    }
    list.replaceChildren(...nodes);
  }

  render([], true);

  return {
    element: root,
    update: (entries) => render(entries, false),
  };
}
