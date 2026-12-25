import { SHIFT_LABELS } from '../sim/shiftConfig';
import { STAFF_LOG_TAG_META, deriveDisciplineTags } from '../sim/staffLog';
import type { DisciplineActionKind, DisciplineEntry, DisciplineIssuer } from '../sim/types';
import type { StaffSnapshot } from '../sim/world';

export interface DisciplineLogViewCallbacks {
  readonly onOpenStaffLog?: (staffId: string) => void;
}

export interface DisciplineLogViewController {
  readonly element: HTMLElement;
  update: (entries: readonly DisciplineEntry[], staff?: readonly StaffSnapshot[]) => void;
}

const ACTION_LABELS: Readonly<Record<DisciplineActionKind, string>> = {
  coaching: 'COACH',
  verbal: 'VERBAL',
  written: 'WRITTEN',
  pip: 'PIP',
  suspend: 'SUSPEND',
  reinstate: 'REINSTATE',
  dispute: 'DISPUTE',
};

const ISSUER_LABELS: Readonly<Record<DisciplineIssuer, string>> = {
  manual: 'manual',
  policy: 'policy',
  internal_audit: 'audit',
  gaming: 'gaming',
  hr_dispute: 'hr dispute',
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

export function createDisciplineLogView(
  callbacks: DisciplineLogViewCallbacks = {},
): DisciplineLogViewController {
  let selectedStaffId = '';
  let lastEntries: readonly DisciplineEntry[] = [];
  let lastStaff: readonly StaffSnapshot[] = [];
  let lastListSig = '';
  let lastOptionsSig = '';

  const root = createEl('div', 'hud-disc-view');
  const filterRow = createEl('div', 'hud-disc-filter-row');
  const filterLabel = createEl('span', 'hud-disc-filter-lbl', 'Staff');
  const staffSelect = document.createElement('select');
  staffSelect.className = 'hud-disc-select';
  staffSelect.setAttribute('aria-label', 'Filter discipline log by staff member');
  staffSelect.addEventListener('change', () => {
    selectedStaffId = staffSelect.value;
    renderList(true);
  });
  filterRow.append(filterLabel, staffSelect);

  const list = createEl('div', 'hud-disc-list');
  list.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  root.append(filterRow, list);

  function syncOptions(): void {
    const namesById = new Map<string, string>();
    for (const member of lastStaff) {
      namesById.set(member.id, `${member.fullName} (${member.initials})`);
    }
    for (const entry of lastEntries) {
      if (!namesById.has(entry.staffId)) {
        namesById.set(entry.staffId, `${entry.staffName} (${entry.initials})`);
      }
    }
    const items = [...namesById.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    const sig = items.map(([id, label]) => `${id}:${label}`).join('|');
    if (sig === lastOptionsSig || document.activeElement === staffSelect) return;
    lastOptionsSig = sig;

    const prev = selectedStaffId;
    const opts: HTMLOptionElement[] = [];
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = 'All Staff';
    opts.push(allOpt);
    for (const [id, label] of items) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = label;
      opts.push(opt);
    }
    staffSelect.replaceChildren(...opts);
    if (prev && namesById.has(prev)) {
      staffSelect.value = prev;
    } else {
      selectedStaffId = '';
      staffSelect.value = '';
    }
  }

  function renderList(force = false): void {
    const filtered = selectedStaffId
      ? lastEntries.filter((e) => e.staffId === selectedStaffId)
      : lastEntries;
    const newest = filtered.length > 0 ? filtered[filtered.length - 1] : null;
    const sig = newest
      ? `${selectedStaffId}|${filtered.length}|${newest.id}|${newest.action}|${newest.reason}`
      : `${selectedStaffId}|0`;
    if (!force && sig === lastListSig) return;
    lastListSig = sig;

    if (filtered.length === 0) {
      list.replaceChildren(createEl('p', 'hud-disc-empty', 'No discipline entries recorded yet.'));
      return;
    }

    const nodes: HTMLElement[] = [];
    for (let i = filtered.length - 1; i >= 0; i -= 1) {
      const entry = filtered[i];
      const row = createEl('div', 'hud-disc-row');
      row.dataset.action = entry.action;

      const meta = createEl('div', 'hud-disc-meta');
      const timeBadge = createEl('span', 'hud-disc-time', `D${entry.day} · ${SHIFT_LABELS[entry.shift]}`);
      let initialsEl: HTMLElement;
      if (callbacks.onOpenStaffLog) {
        const btn = createEl('button', 'hud-slog-cab-btn', entry.initials);
        btn.type = 'button';
        btn.dataset.tooltip = `Open ${entry.staffName}'s staff log`;
        btn.addEventListener('click', () => callbacks.onOpenStaffLog?.(entry.staffId));
        initialsEl = btn;
      } else {
        initialsEl = createEl('span', 'hud-disc-initials', entry.initials);
        initialsEl.dataset.tooltip = entry.staffName;
      }
      const actionBadge = createEl('span', 'hud-disc-action', ACTION_LABELS[entry.action]);
      actionBadge.dataset.action = entry.action;
      const sourceBadge = createEl('span', 'hud-disc-source', ISSUER_LABELS[entry.issuedBy]);
      sourceBadge.dataset.source = entry.issuedBy;
      meta.append(timeBadge, initialsEl, actionBadge, sourceBadge);

      const reasonEl = createEl('div', 'hud-disc-reason', entry.reason);
      const tagsRow = createEl('div', 'hud-slog-entry-tags');
      for (const tag of deriveDisciplineTags(entry)) {
        const tMeta = STAFF_LOG_TAG_META[tag];
        const pill = createEl('span', 'hud-slog-pill', tMeta.label);
        pill.dataset.tone = tMeta.tone;
        tagsRow.append(pill);
      }
      row.append(meta, reasonEl, tagsRow);
      nodes.push(row);
    }
    list.replaceChildren(...nodes);
  }

  function update(entries: readonly DisciplineEntry[], staff?: readonly StaffSnapshot[]): void {
    lastEntries = entries;
    if (staff) lastStaff = staff;
    syncOptions();
    renderList(false);
  }

  update([], []);
  return { element: root, update };
}
