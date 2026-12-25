import type {
  DisciplineActionKind,
  DisciplineEntry,
  DisciplineIssuer,
  DisciplineLevel,
  SimState,
  SlotTech,
  StaffLogTag,
} from './types';
import { getEffectiveShiftState } from './shiftConfig';
import { appendStaffLog, deriveDisciplineTags } from './staffLog';

export const DISCIPLINE_LOG_TUNING = {
  maxEntries: 80,
} as const;

let disciplineSeq = 0;

export function formatDottedInitials(
  tech: Pick<SlotTech, 'name' | 'firstName' | 'lastName'>,
): string {
  const first = tech.firstName?.trim().replace(/[^a-zA-Z0-9]/g, '') ?? '';
  const last = tech.lastName?.trim().replace(/[^a-zA-Z0-9]/g, '') ?? '';
  if (first.length > 0 && last.length > 0) {
    return `${first[0].toUpperCase()}.${last[0].toUpperCase()}.`;
  }
  const cleaned = tech.name.trim().replace(/[^a-zA-Z0-9\s]/g, '');
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0].toUpperCase()}.${parts[1][0].toUpperCase()}.`;
  }
  if (parts.length === 1 && parts[0].length >= 2) {
    return `${parts[0][0].toUpperCase()}.${parts[0][1].toUpperCase()}.`;
  }
  if (parts.length === 1) {
    return `${parts[0][0].toUpperCase()}.`;
  }
  return '?.?.';
}

function getTechDisplayName(tech: Pick<SlotTech, 'name' | 'firstName' | 'lastName'>): string {
  const first = tech.firstName?.trim() ?? '';
  const last = tech.lastName?.trim() ?? '';
  if (first.length > 0 && last.length > 0) return `${first} ${last}`;
  return tech.name;
}

export function disciplineLevelToAction(level: DisciplineLevel): DisciplineActionKind {
  if (level <= 0) return 'coaching';
  if (level === 1) return 'verbal';
  if (level === 2) return 'written';
  return 'pip';
}

export interface AppendDisciplineInput {
  readonly tech: Pick<SlotTech, 'id' | 'name' | 'firstName' | 'lastName' | 'disciplineLevel'>;
  readonly action: DisciplineActionKind;
  readonly reason: string;
  readonly issuedBy: DisciplineIssuer;
  readonly levelAfter?: DisciplineLevel;
  readonly tags?: readonly StaffLogTag[];
  readonly machineId?: string;
}

export function appendDisciplineEntry(
  state: SimState,
  input: AppendDisciplineInput,
): DisciplineEntry {
  if (!Array.isArray(state.disciplineLog)) {
    state.disciplineLog = [];
  }
  const shift = getEffectiveShiftState(state);
  let id: string;
  do {
    disciplineSeq += 1;
    id = `disc-${disciplineSeq}-${Math.round(state.elapsedSec * 10)}`;
  } while (state.disciplineLog.some((e) => e.id === id));

  const tags = deriveDisciplineTags({
    action: input.action,
    issuedBy: input.issuedBy,
    reason: input.reason,
    tags: input.tags,
  });

  const entry: DisciplineEntry = {
    id,
    t: state.elapsedSec,
    day: shift.day,
    shift: shift.current,
    staffId: input.tech.id,
    initials: formatDottedInitials(input.tech),
    staffName: getTechDisplayName(input.tech),
    action: input.action,
    reason: input.reason,
    issuedBy: input.issuedBy,
    levelAfter: input.levelAfter ?? input.tech.disciplineLevel ?? 0,
    tags,
  };
  state.disciplineLog.push(entry);
  if (state.disciplineLog.length > DISCIPLINE_LOG_TUNING.maxEntries) {
    state.disciplineLog.splice(0, state.disciplineLog.length - DISCIPLINE_LOG_TUNING.maxEntries);
  }
  appendStaffLog(state, {
    staffId: entry.staffId,
    staffName: entry.staffName,
    initials: entry.initials,
    kind: 'discipline',
    summary: `${entry.action.toUpperCase()}: ${entry.reason}`,
    ...(input.machineId ? { machineId: input.machineId } : {}),
    tags,
    sourceDisciplineId: entry.id,
  });
  return entry;
}
