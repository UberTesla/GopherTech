import type {
  DisciplineEntry,
  DisciplineIssuer,
  SimState,
  SlotTech,
  StaffLogEntry,
  StaffLogFilter,
  StaffLogKind,
  StaffLogTag,
  StaffLogTagGroup,
  StaffLogTagTone,
  SupervisorFlagTag,
} from './types';
import { getEffectiveShiftState } from './shiftConfig';

export const STAFF_LOG_TUNING = {
  maxEntriesPerStaff: 100,
} as const;

export const SUPERVISOR_FLAG_TAGS: readonly SupervisorFlagTag[] = [
  'follow_up',
  'needs_review',
  'commend',
  'resolved',
];

const SUPERVISOR_FLAG_SET: ReadonlySet<string> = new Set(SUPERVISOR_FLAG_TAGS);

export interface StaffLogTagMeta {
  readonly label: string;
  readonly group: StaffLogTagGroup;
  readonly tone: StaffLogTagTone;
}

export const STAFF_LOG_TAG_META: Readonly<Record<StaffLogTag, StaffLogTagMeta>> = {
  // Category
  action: { label: 'Action', group: 'category', tone: 'neutral' },
  discipline: { label: 'Discipline', group: 'category', tone: 'danger' },

  // Action
  repair: { label: 'Repair', group: 'action', tone: 'ok' },
  diagnostic: { label: 'Diagnostic', group: 'action', tone: 'accent' },
  coin_test: { label: 'Coin Test', group: 'action', tone: 'accent' },
  audit: { label: 'Audit', group: 'action', tone: 'purple' },
  remediate: { label: 'Remediate', group: 'action', tone: 'purple' },
  meal: { label: 'MEAL', group: 'action', tone: 'neutral' },
  gaming: { label: 'Gaming', group: 'action', tone: 'warn' },
  shadow: { label: 'Shadow', group: 'action', tone: 'accent' },
  handpay: { label: 'Hand-Pay', group: 'action', tone: 'ok' },
  comp: { label: 'Comp', group: 'action', tone: 'neutral' },
  players_club: { label: 'Club', group: 'action', tone: 'ok' },
  drink_service: { label: 'Drink', group: 'action', tone: 'neutral' },
  cage: { label: 'Cage', group: 'action', tone: 'neutral' },
  break: { label: 'Break', group: 'action', tone: 'neutral' },
  dispatch: { label: 'Dispatch', group: 'action', tone: 'accent' },
  shift: { label: 'Shift', group: 'action', tone: 'neutral' },
  restock: { label: 'Restock', group: 'action', tone: 'neutral' },
  bench_refurb: { label: 'Refurb', group: 'action', tone: 'ok' },
  promotion: { label: 'Promo', group: 'action', tone: 'ok' },

  // Discipline
  coaching: { label: 'Coach', group: 'discipline', tone: 'accent' },
  verbal: { label: 'Verbal', group: 'discipline', tone: 'warn' },
  written: { label: 'Written', group: 'discipline', tone: 'danger' },
  pip: { label: 'PIP', group: 'discipline', tone: 'danger' },
  suspend: { label: 'Suspend', group: 'discipline', tone: 'danger' },
  reinstate: { label: 'Reinstate', group: 'discipline', tone: 'ok' },
  dispute: { label: 'Dispute', group: 'discipline', tone: 'danger' },
  terminated: { label: 'Terminated', group: 'discipline', tone: 'danger' },
  cleared: { label: 'Cleared', group: 'discipline', tone: 'ok' },

  // Outcome / Risk
  clean: { label: 'Clean', group: 'outcome', tone: 'ok' },
  error: { label: 'Error', group: 'outcome', tone: 'danger' },
  breakage: { label: 'Breakage', group: 'outcome', tone: 'danger' },
  repeat_call: { label: 'Repeat', group: 'outcome', tone: 'warn' },
  stumped: { label: 'Stumped', group: 'outcome', tone: 'warn' },
  blind_swap: { label: 'Blind Swap', group: 'outcome', tone: 'danger' },
  soak_skipped: { label: 'No Soak', group: 'outcome', tone: 'warn' },
  evidence_spoilage: { label: 'Spoiled Ev.', group: 'outcome', tone: 'danger' },

  // Source
  manual: { label: 'Manual', group: 'source', tone: 'neutral' },
  auto: { label: 'Auto', group: 'source', tone: 'neutral' },
  policy: { label: 'Policy', group: 'source', tone: 'purple' },
  internal_audit: { label: 'Int. Audit', group: 'source', tone: 'purple' },
  gaming_board: { label: 'Gaming Bd', group: 'source', tone: 'warn' },
  hr_dispute: { label: 'HR Dispute', group: 'source', tone: 'danger' },
  shift_system: { label: 'Shift Sys', group: 'source', tone: 'neutral' },

  // Supervisor Flags
  follow_up: { label: 'Follow Up', group: 'flag', tone: 'warn' },
  needs_review: { label: 'Needs Review', group: 'flag', tone: 'danger' },
  commend: { label: 'Commend', group: 'flag', tone: 'ok' },
  resolved: { label: 'Resolved', group: 'flag', tone: 'accent' },
};

const ISSUER_TO_TAG: Readonly<Record<DisciplineIssuer, StaffLogTag>> = {
  manual: 'manual',
  policy: 'policy',
  internal_audit: 'internal_audit',
  gaming: 'gaming_board',
  hr_dispute: 'hr_dispute',
};

const HIGHLIGHT_PRIORITY: readonly StaffLogTag[] = [
  'breakage',
  'evidence_spoilage',
  'error',
  'repeat_call',
  'discipline',
  'stumped',
  'follow_up',
  'needs_review',
];

let staffLogSeq = 0;

export function isSupervisorFlagTag(tag: StaffLogTag): tag is SupervisorFlagTag {
  return SUPERVISOR_FLAG_SET.has(tag);
}

function getTechName(tech: Pick<SlotTech, 'name' | 'firstName' | 'lastName'>): string {
  const first = tech.firstName?.trim() ?? '';
  const last = tech.lastName?.trim() ?? '';
  if (first.length > 0 && last.length > 0) return `${first} ${last}`;
  return tech.name;
}

function getTechDottedInitials(tech: Pick<SlotTech, 'name' | 'firstName' | 'lastName'>): string {
  const first = tech.firstName?.trim().replace(/[^a-zA-Z0-9]/g, '') ?? '';
  const last = tech.lastName?.trim().replace(/[^a-zA-Z0-9]/g, '') ?? '';
  if (first.length > 0 && last.length > 0) {
    return `${first[0].toUpperCase()}.${last[0].toUpperCase()}.`;
  }
  const cleaned = tech.name.trim().replace(/[^a-zA-Z0-9\s]/g, '');
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0].toUpperCase()}.${parts[1][0].toUpperCase()}.`;
  if (parts.length === 1 && parts[0].length >= 2) return `${parts[0][0].toUpperCase()}.${parts[0][1].toUpperCase()}.`;
  if (parts.length === 1) return `${parts[0][0].toUpperCase()}.`;
  return '?.?.';
}

function normalizeTags(kind: StaffLogKind, tags: readonly StaffLogTag[]): StaffLogTag[] {
  const out: StaffLogTag[] = [];
  const seen = new Set<StaffLogTag>();
  const add = (t: StaffLogTag): void => {
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  };
  add(kind);
  for (const t of tags) {
    if (t in STAFF_LOG_TAG_META) add(t);
  }
  return out;
}

export function deriveDisciplineTags(
  entry: Pick<DisciplineEntry, 'action' | 'issuedBy' | 'reason' | 'tags'>,
): StaffLogTag[] {
  const list: StaffLogTag[] = [
    'discipline',
    entry.action,
    ISSUER_TO_TAG[entry.issuedBy] ?? 'manual',
  ];
  if (entry.action === 'coaching' && /cleared discipline/i.test(entry.reason)) {
    list.push('cleared');
  }
  if (entry.tags) {
    list.push(...entry.tags);
  }
  return normalizeTags('discipline', list);
}

export type AppendStaffLogInput = (
  | { readonly tech: Pick<SlotTech, 'id' | 'name' | 'firstName' | 'lastName'> }
  | { readonly staffId: string; readonly staffName: string; readonly initials: string }
) & {
  readonly kind: StaffLogKind;
  readonly summary: string;
  readonly detail?: string;
  readonly machineId?: string;
  readonly tags?: readonly StaffLogTag[];
  readonly sourceDisciplineId?: string;
};

export function appendStaffLog(
  state: SimState,
  input: AppendStaffLogInput,
): StaffLogEntry {
  const staffId = 'tech' in input ? input.tech.id : input.staffId;
  const staffName = 'tech' in input ? getTechName(input.tech) : input.staffName;
  const initials = 'tech' in input ? getTechDottedInitials(input.tech) : input.initials;

  if (!state.staffLogs) state.staffLogs = {};
  let bucket = state.staffLogs[staffId];
  if (!Array.isArray(bucket)) {
    bucket = [];
    state.staffLogs[staffId] = bucket;
  }

  const shift = getEffectiveShiftState(state);
  staffLogSeq += 1;
  const entry: StaffLogEntry = {
    id: `slog-${staffLogSeq}-${Math.round(state.elapsedSec * 10)}`,
    t: state.elapsedSec,
    day: shift.day,
    shift: shift.current,
    staffId,
    initials,
    staffName,
    kind: input.kind,
    summary: input.summary,
    ...(input.detail ? { detail: input.detail } : {}),
    ...(input.machineId ? { machineId: input.machineId } : {}),
    tags: normalizeTags(input.kind, input.tags ?? []),
    ...(input.sourceDisciplineId ? { sourceDisciplineId: input.sourceDisciplineId } : {}),
  };

  bucket.push(entry);
  if (bucket.length > STAFF_LOG_TUNING.maxEntriesPerStaff) {
    bucket.splice(0, bucket.length - STAFF_LOG_TUNING.maxEntriesPerStaff);
  }
  return entry;
}

function synthesizeLegacyDisciplineEntry(d: DisciplineEntry): StaffLogEntry {
  return {
    id: d.id,
    t: d.t,
    day: d.day,
    shift: d.shift,
    staffId: d.staffId,
    initials: d.initials,
    staffName: d.staffName,
    kind: 'discipline',
    summary: `${d.action.toUpperCase()}: ${d.reason}`,
    tags: deriveDisciplineTags(d),
    sourceDisciplineId: d.id,
  };
}

export function toggleStaffLogTag(
  state: SimState,
  staffId: string,
  entryId: string,
  tag: StaffLogTag,
): boolean {
  if (!isSupervisorFlagTag(tag)) return false;

  if (!state.staffLogs) state.staffLogs = {};
  const bucket = state.staffLogs[staffId];
  let entry = bucket?.find((e) => e.id === entryId || e.sourceDisciplineId === entryId);

  if (!entry) {
    const legacy = (state.disciplineLog ?? []).find(
      (d) => d.staffId === staffId && d.id === entryId,
    );
    if (!legacy) return false;
    entry = synthesizeLegacyDisciplineEntry(legacy);
    if (!state.staffLogs[staffId]) state.staffLogs[staffId] = [];
    state.staffLogs[staffId].push(entry);
  }

  const idx = entry.tags.indexOf(tag);
  if (idx >= 0) {
    entry.tags.splice(idx, 1);
  } else {
    entry.tags.push(tag);
  }
  return true;
}

export function addStaffNote(
  state: SimState,
  staffId: string,
  summary: string,
  tags?: readonly StaffLogTag[],
): StaffLogEntry | null {
  const trimmed = summary.trim();
  if (!trimmed) return null;

  const active = state.techs.find((t) => t.id === staffId);
  if (active) {
    return appendStaffLog(state, {
      tech: active,
      kind: 'action',
      summary: trimmed,
      tags: ['action', 'manual', ...(tags ?? [])],
    });
  }

  const stored = state.staffLogs?.[staffId];
  const lastStored = stored && stored.length > 0 ? stored[stored.length - 1] : null;
  if (lastStored) {
    return appendStaffLog(state, {
      staffId,
      staffName: lastStored.staffName,
      initials: lastStored.initials,
      kind: 'action',
      summary: trimmed,
      tags: ['action', 'manual', ...(tags ?? [])],
    });
  }

  const legacy = [...(state.disciplineLog ?? [])].reverse().find((d) => d.staffId === staffId);
  if (!legacy) return null;
  return appendStaffLog(state, {
    staffId,
    staffName: legacy.staffName,
    initials: legacy.initials,
    kind: 'action',
    summary: trimmed,
    tags: ['action', 'manual', ...(tags ?? [])],
  });
}

function getMergedEntriesForStaff(
  state: Pick<SimState, 'staffLogs' | 'disciplineLog'>,
  staffId: string,
): StaffLogEntry[] {
  const stored = state.staffLogs?.[staffId] ?? [];
  const mirroredDiscIds = new Set<string>();
  for (const e of stored) {
    if (e.sourceDisciplineId) mirroredDiscIds.add(e.sourceDisciplineId);
  }

  const combined: { entry: StaffLogEntry; order: number }[] = [];
  let seq = 0;
  for (const d of state.disciplineLog ?? []) {
    if (d.staffId === staffId && !mirroredDiscIds.has(d.id)) {
      combined.push({ entry: synthesizeLegacyDisciplineEntry(d), order: seq++ });
    }
  }
  for (const e of stored) {
    combined.push({ entry: e, order: seq++ });
  }

  combined.sort((a, b) => {
    if (b.entry.t !== a.entry.t) return b.entry.t - a.entry.t;
    return b.order - a.order;
  });
  return combined.map((c) => c.entry);
}

export function getStaffLog(
  state: Pick<SimState, 'staffLogs' | 'disciplineLog'>,
  staffId: string,
  filter?: StaffLogFilter,
): StaffLogEntry[] {
  const merged = getMergedEntriesForStaff(state, staffId);
  if (!filter) return merged;

  const kindFilter = filter.kind ?? 'all';
  const tags = filter.tags ?? [];
  const matchMode = filter.matchMode ?? 'any';
  const machineFilter = filter.machineId?.trim().toLowerCase() ?? '';
  const query = filter.search?.trim().toLowerCase() ?? '';

  return merged.filter((entry) => {
    if (kindFilter !== 'all' && entry.kind !== kindFilter) return false;
    if (machineFilter && (entry.machineId ?? '').toLowerCase() !== machineFilter) return false;
    if (tags.length > 0) {
      const hasMatch =
        matchMode === 'all'
          ? tags.every((t) => entry.tags.includes(t))
          : tags.some((t) => entry.tags.includes(t));
      if (!hasMatch) return false;
    }
    if (query) {
      const tagText = entry.tags.map((t) => `${t} ${STAFF_LOG_TAG_META[t].label}`).join(' ');
      const haystack = `${entry.summary} ${entry.detail ?? ''} ${entry.machineId ?? ''} ${tagText}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function getStaffTagCounts(
  state: Pick<SimState, 'staffLogs' | 'disciplineLog'>,
  staffId: string,
): Partial<Record<StaffLogTag, number>> {
  const counts: Partial<Record<StaffLogTag, number>> = {};
  for (const entry of getMergedEntriesForStaff(state, staffId)) {
    for (const tag of entry.tags) {
      counts[tag] = (counts[tag] ?? 0) + 1;
    }
  }
  return counts;
}

export interface FormerStaffLogProfile {
  readonly staffId: string;
  readonly staffName: string;
  readonly initials: string;
  readonly count: number;
}

export function getFormerStaffLogProfiles(
  state: Pick<SimState, 'techs' | 'staffLogs' | 'disciplineLog'>,
): FormerStaffLogProfile[] {
  const activeIds = new Set(state.techs.map((t) => t.id));
  const seenIds = new Set<string>();
  const map = new Map<string, { staffName: string; initials: string }>();

  for (const [id, list] of Object.entries(state.staffLogs ?? {})) {
    if (activeIds.has(id) || list.length === 0) continue;
    const latest = list[list.length - 1];
    seenIds.add(id);
    map.set(id, { staffName: latest.staffName, initials: latest.initials });
  }
  for (const d of state.disciplineLog ?? []) {
    if (activeIds.has(d.staffId) || seenIds.has(d.staffId)) continue;
    seenIds.add(d.staffId);
    map.set(d.staffId, { staffName: d.staffName, initials: d.initials });
  }

  return [...map.entries()]
    .map(([staffId, info]) => ({
      staffId,
      staffName: info.staffName,
      initials: info.initials,
      count: getMergedEntriesForStaff(state, staffId).length,
    }))
    .sort((a, b) => a.staffName.localeCompare(b.staffName));
}

export interface StaffLogHighlightSummary {
  readonly total: number;
  readonly hasAttention: boolean;
  readonly highlights: readonly { readonly tag: StaffLogTag; readonly count: number }[];
}

export function getStaffLogHighlightSummary(
  state: Pick<SimState, 'staffLogs' | 'disciplineLog'>,
  staffId: string,
): StaffLogHighlightSummary {
  const entries = getMergedEntriesForStaff(state, staffId);
  const counts: Partial<Record<StaffLogTag, number>> = {};
  let hasAttention = false;

  for (const e of entries) {
    const isResolved = e.tags.includes('resolved');
    if (
      e.tags.includes('follow_up') ||
      e.tags.includes('needs_review') ||
      (!isResolved && (e.kind === 'discipline' || e.tags.includes('error')))
    ) {
      hasAttention = true;
    }
    for (const tag of e.tags) {
      counts[tag] = (counts[tag] ?? 0) + 1;
    }
  }

  const highlights: { tag: StaffLogTag; count: number }[] = [];
  for (const tag of HIGHLIGHT_PRIORITY) {
    const c = counts[tag] ?? 0;
    if (c > 0 && highlights.length < 3) {
      highlights.push({ tag, count: c });
    }
  }
  return { total: entries.length, hasAttention, highlights };
}
