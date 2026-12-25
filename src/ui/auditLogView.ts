import './auditReport.css';
import { SHIFT_LABELS } from '../sim/shiftConfig';
import type { AuditReportEntry } from '../sim/types';

export interface AuditLogViewCallbacks {
  readonly onOpenReport: (report: AuditReportEntry) => void;
}

export interface AuditLogViewController {
  readonly element: HTMLElement;
  update: (entries: readonly AuditReportEntry[]) => void;
}

type AuditFilter = 'all' | 'internal' | 'gaming';

const FILTER_DEFS: readonly { id: AuditFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'internal', label: 'Internal' },
  { id: 'gaming', label: 'Gaming' },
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

export function createAuditLogView(callbacks: AuditLogViewCallbacks): AuditLogViewController {
  let activeFilter: AuditFilter = 'all';
  let lastEntries: readonly AuditReportEntry[] = [];
  let lastSig = '';

  const root = createEl('div', 'hud-audit-log-view');
  const filterBar = createEl('div', 'hud-audit-filters');
  const filterBtns = new Map<AuditFilter, HTMLButtonElement>();
  for (const def of FILTER_DEFS) {
    const btn = createEl('button', 'hud-btn hud-audit-filter-btn', def.label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(def.id === activeFilter));
    btn.addEventListener('click', () => {
      if (activeFilter === def.id) return;
      activeFilter = def.id;
      for (const [id, b] of filterBtns) {
        b.setAttribute('aria-pressed', String(id === activeFilter));
      }
      render(lastEntries, true);
    });
    filterBtns.set(def.id, btn);
    filterBar.append(btn);
  }

  const list = createEl('div', 'hud-audit-list');
  list.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  root.append(filterBar, list);

  function render(entries: readonly AuditReportEntry[], force = false): void {
    lastEntries = entries;
    const filtered = activeFilter === 'all'
      ? entries
      : activeFilter === 'internal'
        ? entries.filter((e) => e.kind === 'internal')
        : entries.filter((e) => e.kind !== 'internal');
    const newest = filtered.length > 0 ? filtered[filtered.length - 1] : null;
    const sig = newest
      ? `${activeFilter}|${filtered.length}|${newest.id}`
      : `${activeFilter}|0`;
    if (!force && sig === lastSig) return;
    lastSig = sig;

    if (filtered.length === 0) {
      list.replaceChildren(
        createEl(
          'p',
          'hud-audit-empty',
          'No audits completed yet. Run an Internal Audit or wait for a Gaming inspection.',
        ),
      );
      return;
    }

    const nodes: HTMLElement[] = [];
    for (let i = filtered.length - 1; i >= 0; i -= 1) {
      const report = filtered[i];
      const row = createEl('button', 'hud-audit-row');
      row.type = 'button';
      row.dataset.pass = String(report.passed);
      row.addEventListener('click', () => callbacks.onOpenReport(report));

      const top = createEl('div', 'hud-audit-row-top');
      top.append(createEl('span', 'hud-audit-row-time', `D${report.day} · ${SHIFT_LABELS[report.shift]}`));
      const kindBadge = createEl(
        'span',
        'hud-audit-row-kind',
        report.kind === 'internal' ? 'INTERNAL' : report.kind === 'gaming_surprise' ? 'SURPRISE' : 'GAMING',
      );
      kindBadge.dataset.kind = report.kind;
      const statusBadge = createEl(
        'span',
        'hud-audit-status',
        report.passed ? 'PASS' : `${report.violationsFound} ISSUE${report.violationsFound === 1 ? '' : 'S'}`,
      );
      statusBadge.dataset.pass = String(report.passed);
      top.append(kindBadge, statusBadge);

      row.append(top, createEl('span', 'hud-audit-row-summary', report.summary));
      nodes.push(row);
    }
    list.replaceChildren(...nodes);
  }

  render([], true);
  return {
    element: root,
    update: (entries) => render(entries, false),
  };
}
