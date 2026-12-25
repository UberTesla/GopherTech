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

export interface FineLogInput {
  tier?: string;
  cashFine: number;
  repHit: number;
  reason: string;
  multiplier?: number;
  machineId?: string;
  techId?: string;
}

function pushBounded(list: ActivityLogEntry[], entry: ActivityLogEntry, cap: number): void {
  list.push(entry);
  if (list.length > cap) {
    list.splice(0, list.length - cap);
  }
}

export function appendFineLog(state: SimState, input: FineLogInput): ActivityLogEntry {
  const parts: string[] = [];
  if (input.tier) parts.push(input.tier);
  parts.push(`-$${input.cashFine}`);
  if (input.multiplier !== undefined && input.multiplier > 1) {
    parts.push(`(${input.multiplier}×)`);
  }
  parts.push(`· Rep -${input.repHit}`);
  if (input.machineId) parts.push(`· ${input.machineId.toUpperCase()}`);
  const detail = `${parts.join(' ')} — ${input.reason}`;

  const floorEntry = appendFloorLog(state, {
    category: 'gaming',
    tone: 'error',
    action: 'GAMING FINE',
    detail,
    ...(input.techId !== undefined ? { subjectId: input.techId } : {}),
    ...(input.machineId !== undefined ? { machineId: input.machineId } : {}),
  });

  if (input.techId !== undefined) {
    const tech = state.techs.find((t) => t.id === input.techId);
    if (tech) {
      if (!Array.isArray(tech.activityLog)) {
        tech.activityLog = [];
      }
      pushBounded(
        tech.activityLog,
        {
          timestampSec: state.elapsedSec,
          category: 'gaming',
          tone: 'error',
          action: 'GAMING FINE',
          detail,
          subjectId: tech.id,
          ...(input.machineId !== undefined ? { machineId: input.machineId } : {}),
        },
        ACTIVITY_LOG_TUNING.maxEntityEntries,
      );
    }
  }
  return floorEntry;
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
