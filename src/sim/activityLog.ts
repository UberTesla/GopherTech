import type {
  ActivityLogCategory,
  ActivityLogEntry,
  ActivityLogTone,
  Patron,
  SimState,
  SlotTech,
} from './types';

export const ACTIVITY_LOG_TUNING = {
  maxEntityEntries: 30,
  maxFloorEntries: 120,
} as const;

export interface FloorLogInput {
  category: ActivityLogCategory;
  tone?: ActivityLogTone;
  action: string;
  detail: string;
  subjectId?: string;
  machineId?: string;
}

function pushBounded(list: ActivityLogEntry[], entry: ActivityLogEntry, cap: number): void {
  list.push(entry);
  if (list.length > cap) {
    list.splice(0, list.length - cap);
  }
}

export function appendFloorLog(state: SimState, input: FloorLogInput): ActivityLogEntry {
  if (!Array.isArray(state.activityLog)) {
    state.activityLog = [];
  }
  const entry: ActivityLogEntry = {
    timestampSec: state.elapsedSec,
    category: input.category,
    tone: input.tone ?? 'info',
    action: input.action,
    detail: input.detail,
    ...(input.subjectId !== undefined ? { subjectId: input.subjectId } : {}),
    ...(input.machineId !== undefined ? { machineId: input.machineId } : {}),
  };
  pushBounded(state.activityLog, entry, ACTIVITY_LOG_TUNING.maxFloorEntries);
  return entry;
}

export function appendTechLog(
  state: SimState,
  tech: SlotTech,
  action: string,
  detail: string,
  tone: ActivityLogTone = 'info',
  machineId?: string,
): ActivityLogEntry {
  if (!Array.isArray(tech.activityLog)) {
    tech.activityLog = [];
  }
  const entry: ActivityLogEntry = {
    timestampSec: state.elapsedSec,
    category: 'staff',
    tone,
    action,
    detail,
    subjectId: tech.id,
    ...(machineId !== undefined ? { machineId } : {}),
  };
  pushBounded(tech.activityLog, entry, ACTIVITY_LOG_TUNING.maxEntityEntries);
  const fullName =
    tech.firstName?.trim() && tech.lastName?.trim()
      ? `${tech.firstName.trim()} ${tech.lastName.trim()}`
      : tech.name;
  appendFloorLog(state, {
    category: 'staff',
    tone,
    action,
    detail: `${fullName}: ${detail}`,
    subjectId: tech.id,
    ...(machineId !== undefined ? { machineId } : {}),
  });
  return entry;
}

export function appendPatronLog(
  state: SimState,
  patron: Patron,
  action: string,
  detail: string,
  tone: ActivityLogTone = 'info',
  machineId?: string,
): ActivityLogEntry {
  if (!Array.isArray(patron.activityLog)) {
    patron.activityLog = [];
  }
  const entry: ActivityLogEntry = {
    timestampSec: state.elapsedSec,
    category: 'guest',
    tone,
    action,
    detail,
    subjectId: patron.id,
    ...(machineId !== undefined ? { machineId } : {}),
  };
  pushBounded(patron.activityLog, entry, ACTIVITY_LOG_TUNING.maxEntityEntries);
  const label =
    patron.isTracked && patron.playerName && patron.playerName.trim().length > 0
      ? patron.playerName
      : `${(patron.tier ?? 'bronze').toUpperCase()} Guest`;
  appendFloorLog(state, {
    category: 'guest',
    tone,
    action,
    detail: `${label}: ${detail}`,
    subjectId: patron.id,
    ...(machineId !== undefined ? { machineId } : {}),
  });
  return entry;
}

export function formatLogTimestamp(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
