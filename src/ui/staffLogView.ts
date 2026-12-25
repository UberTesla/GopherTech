import './staffLogView.css';
import { SHIFT_LABELS } from '../sim/shiftConfig';
import {
  STAFF_LOG_TAG_META,
  SUPERVISOR_FLAG_TAGS,
  getFormerStaffLogProfiles,
  getStaffLog,
  getStaffTagCounts,
} from '../sim/staffLog';
import type {
  SimState,
  StaffLogEntry,
  StaffLogKind,
  StaffLogTag,
  SupervisorFlagTag,
} from '../sim/types';

export interface StaffLogViewCallbacks {
  readonly onToggleTag: (staffId: string, entryId: string, tag: SupervisorFlagTag) => void;
  readonly onAddNote: (staffId: string, summary: string, tags: readonly SupervisorFlagTag[]) => void;
  readonly onFocusMachine?: (machineId: string) => void;
}

export interface StaffLogViewController {
  readonly element: HTMLElement;
  selectStaff: (staffId: string) => void;
  update: (state: SimState) => void;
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

export function createStaffLogView(callbacks: StaffLogViewCallbacks): StaffLogViewController {
  let selectedStaffId = '';
  let kindFilter: 'all' | StaffLogKind = 'all';
  let matchMode: 'any' | 'all' = 'any';
  const activeTags = new Set<StaffLogTag>();
  let searchQuery = '';
  const pendingNoteFlags = new Set<SupervisorFlagTag>();
  let lastState: SimState | null = null;
  let lastSelectSig = '';
  let lastChipSig = '';
  let lastListSig = '';

  const root = createEl('div', 'hud-slog-view');

  // Top selector row (Active Roster + Former Staff)
  const topRow = createEl('div', 'hud-slog-top');
  const staffSelect = document.createElement('select');
  staffSelect.className = 'hud-slog-select';
  staffSelect.setAttribute('aria-label', 'Select employee log');
  staffSelect.addEventListener('change', () => {
    selectedStaffId = staffSelect.value;
    activeTags.clear();
    render(true);
  });
  topRow.append(createEl('span', 'hud-slog-lbl', 'File'), staffSelect);

  // Kind switcher + Match mode + Clear
  const ctrlRow = createEl('div', 'hud-slog-ctrl');
  const kindGroup = createEl('div', 'hud-slog-kind-group');
  const kindBtns = new Map<'all' | StaffLogKind, HTMLButtonElement>();
  for (const [val, label] of [
    ['all', 'All'],
    ['action', 'Actions'],
    ['discipline', 'Discipline'],
  ] as const) {
    const btn = createEl('button', 'hud-btn hud-slog-mini-btn', label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(val === kindFilter));
    btn.addEventListener('click', () => {
      kindFilter = val;
      for (const [k, b] of kindBtns) b.setAttribute('aria-pressed', String(k === kindFilter));
      render(true);
    });
    kindBtns.set(val, btn);
    kindGroup.append(btn);
  }

  const matchBtn = createEl('button', 'hud-btn hud-slog-mini-btn', 'Match: Any');
  matchBtn.type = 'button';
  matchBtn.dataset.tooltip = 'Toggle whether entries must match ANY or ALL selected tags';
  matchBtn.addEventListener('click', () => {
    matchMode = matchMode === 'any' ? 'all' : 'any';
    matchBtn.textContent = matchMode === 'any' ? 'Match: Any' : 'Match: All';
    render(true);
  });

  const clearBtn = createEl('button', 'hud-btn hud-slog-mini-btn', 'Clear');
  clearBtn.type = 'button';
  clearBtn.addEventListener('click', () => {
    activeTags.clear();
    searchQuery = '';
    searchInput.value = '';
    kindFilter = 'all';
    for (const [k, b] of kindBtns) b.setAttribute('aria-pressed', String(k === kindFilter));
    render(true);
  });
  ctrlRow.append(kindGroup, matchBtn, clearBtn);

  // Search box
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'hud-slog-search';
  searchInput.placeholder = 'Search summary, detail, cab, or tag…';
  searchInput.setAttribute('aria-label', 'Search staff log');
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    render(true);
  });

  // Tag filter chips
  const chipWrap = createEl('div', 'hud-slog-chips');

  // Quick Note bar
  const noteBar = createEl('form', 'hud-slog-note-bar');
  const noteInput = document.createElement('input');
  noteInput.type = 'text';
  noteInput.className = 'hud-slog-note-input';
  noteInput.placeholder = 'Add supervisor note…';
  noteInput.setAttribute('aria-label', 'Supervisor note');
  const noteFlags = createEl('div', 'hud-slog-note-flags');
  const noteFlagBtns = new Map<SupervisorFlagTag, HTMLButtonElement>();
  for (const flag of SUPERVISOR_FLAG_TAGS) {
    const b = createEl('button', 'hud-btn hud-slog-flag-chip', STAFF_LOG_TAG_META[flag].label);
    b.type = 'button';
    b.dataset.tone = STAFF_LOG_TAG_META[flag].tone;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => {
      if (pendingNoteFlags.has(flag)) pendingNoteFlags.delete(flag);
      else pendingNoteFlags.add(flag);
      b.setAttribute('aria-pressed', String(pendingNoteFlags.has(flag)));
    });
    noteFlagBtns.set(flag, b);
    noteFlags.append(b);
  }
  const noteSubmit = createEl('button', 'hud-btn hud-slog-note-btn', 'Add Note');
  noteSubmit.type = 'submit';
  noteBar.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!selectedStaffId) return;
    const text = noteInput.value.trim();
    if (!text) return;
    callbacks.onAddNote(selectedStaffId, text, [...pendingNoteFlags]);
    noteInput.value = '';
    pendingNoteFlags.clear();
    for (const b of noteFlagBtns.values()) b.setAttribute('aria-pressed', 'false');
    render(true);
  });
  const noteTop = createEl('div', 'hud-slog-note-top');
  noteTop.append(noteInput, noteSubmit);
  noteBar.append(noteTop, noteFlags);

  // Entry list
  const list = createEl('div', 'hud-slog-list');
  list.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

  root.append(topRow, ctrlRow, searchInput, chipWrap, noteBar, list);

  function syncStaffSelect(state: SimState): void {
    const former = getFormerStaffLogProfiles(state);
    const sig =
      state.techs.map((t) => `${t.id}:${t.name}`).join('|') +
      '##' +
      former.map((f) => `${f.staffId}:${f.count}`).join('|');
    if (sig !== lastSelectSig && document.activeElement !== staffSelect) {
      lastSelectSig = sig;
      const groups: HTMLElement[] = [];
      const activeGroup = document.createElement('optgroup');
      activeGroup.label = 'Active Staff';
      for (const t of state.techs) {
        const opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = t.name;
        activeGroup.append(opt);
      }
      groups.push(activeGroup);

      if (former.length > 0) {
        const formerGroup = document.createElement('optgroup');
        formerGroup.label = 'Former Staff';
        for (const f of former) {
          const opt = document.createElement('option');
          opt.value = f.staffId;
          opt.textContent = `${f.staffName} (${f.initials}) · ${f.count}`;
          formerGroup.append(opt);
        }
        groups.push(formerGroup);
      }
      staffSelect.replaceChildren(...groups);
    }

    const existsActive = state.techs.some((t) => t.id === selectedStaffId);
    const existsFormer = former.some((f) => f.staffId === selectedStaffId);
    if (!selectedStaffId || (!existsActive && !existsFormer)) {
      selectedStaffId = state.techs[0]?.id ?? former[0]?.staffId ?? '';
    }
    if (document.activeElement !== staffSelect && staffSelect.value !== selectedStaffId) {
      staffSelect.value = selectedStaffId;
    }
  }

  function renderChips(state: SimState, force: boolean): void {
    if (!selectedStaffId) {
      chipWrap.replaceChildren();
      lastChipSig = '';
      return;
    }
    const counts = getStaffTagCounts(state, selectedStaffId);
    const entries = (Object.entries(counts) as [StaffLogTag, number][])
      .filter(([, c]) => c > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const sig =
      entries.map(([t, c]) => `${t}:${c}`).join('|') +
      '#' +
      [...activeTags].sort().join(',');
    if (!force && sig === lastChipSig) return;
    lastChipSig = sig;

    const nodes = entries.map(([tag, count]) => {
      const meta = STAFF_LOG_TAG_META[tag];
      const chip = createEl('button', 'hud-slog-tag-chip', `${meta.label} (${count})`);
      chip.type = 'button';
      chip.dataset.tone = meta.tone;
      chip.setAttribute('aria-pressed', String(activeTags.has(tag)));
      chip.addEventListener('click', () => {
        if (activeTags.has(tag)) activeTags.delete(tag);
        else activeTags.add(tag);
        render(true);
      });
      return chip;
    });
    chipWrap.replaceChildren(...nodes);
  }

  function buildEntryNode(entry: StaffLogEntry): HTMLElement {
    const row = createEl('div', 'hud-slog-row');
    row.dataset.kind = entry.kind;

    const head = createEl('div', 'hud-slog-head');
    head.append(
      createEl('span', 'hud-slog-time', `D${entry.day} · ${SHIFT_LABELS[entry.shift]}`),
      createEl('span', `hud-slog-kind`, entry.kind === 'discipline' ? 'DISC' : 'ACT'),
    );
    if (entry.machineId && callbacks.onFocusMachine) {
      const cabBtn = createEl('button', 'hud-slog-cab-btn', entry.machineId.toUpperCase());
      cabBtn.type = 'button';
      cabBtn.dataset.tooltip = `Inspect ${entry.machineId.toUpperCase()}`;
      cabBtn.addEventListener('click', () => callbacks.onFocusMachine?.(entry.machineId!));
      head.append(cabBtn);
    }

    const summaryEl = createEl('div', 'hud-slog-summary', entry.summary);
    row.append(head, summaryEl);

    if (entry.detail) {
      row.append(createEl('div', 'hud-slog-detail', entry.detail));
    }

    const tagsRow = createEl('div', 'hud-slog-entry-tags');
    for (const tag of entry.tags) {
      const meta = STAFF_LOG_TAG_META[tag];
      const pill = createEl('span', 'hud-slog-pill', meta.label);
      pill.dataset.tone = meta.tone;
      tagsRow.append(pill);
    }
    row.append(tagsRow);

    const flagRow = createEl('div', 'hud-slog-flag-row');
    for (const flag of SUPERVISOR_FLAG_TAGS) {
      const on = entry.tags.includes(flag);
      const btn = createEl('button', 'hud-slog-flag-toggle', `${on ? '✓ ' : '+ '}${STAFF_LOG_TAG_META[flag].label}`);
      btn.type = 'button';
      btn.dataset.tone = STAFF_LOG_TAG_META[flag].tone;
      btn.setAttribute('aria-pressed', String(on));
      btn.addEventListener('click', () => {
        callbacks.onToggleTag(entry.staffId, entry.id, flag);
        render(true);
      });
      flagRow.append(btn);
    }
    row.append(flagRow);
    return row;
  }

  function render(force: boolean): void {
    if (!lastState) return;
    syncStaffSelect(lastState);
    renderChips(lastState, force);
    if (!selectedStaffId) {
      list.replaceChildren(createEl('p', 'hud-slog-empty', 'No staff selected.'));
      return;
    }

    const filtered = getStaffLog(lastState, selectedStaffId, {
      kind: kindFilter,
      tags: [...activeTags],
      matchMode,
      search: searchQuery,
    });
    const sig =
      `${selectedStaffId}|${kindFilter}|${matchMode}|${searchQuery}|${[...activeTags].sort().join(',')}|` +
      filtered.map((e) => `${e.id}:${e.tags.join(',')}`).join(';');
    if (!force && sig === lastListSig) return;
    lastListSig = sig;

    if (filtered.length === 0) {
      list.replaceChildren(createEl('p', 'hud-slog-empty', 'No log entries match this filter.'));
      return;
    }
    list.replaceChildren(...filtered.map(buildEntryNode));
  }

  return {
    element: root,
    selectStaff(staffId: string) {
      selectedStaffId = staffId;
      activeTags.clear();
      if (lastState) render(true);
    },
    update(state: SimState) {
      lastState = state;
      render(false);
    },
  };
}
