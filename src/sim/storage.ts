import type { PartStock, SimState } from './types';
import { ensurePatronTask31Fields } from './guests';
import { ensureMachineMealAndMetrics } from './meal';
import { PART_TYPES } from './parts';
import { ensureTechHierarchyFields } from './progression';

export const SAVE_KEY = 'slot-tech-sim-save';
export const SAVE_VERSION = 1;

export type SaveStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface SavedWorldEnvelope {
  readonly version: number;
  readonly savedAt: number;
  readonly state: SimState;
}

function getDefaultStorage(): SaveStorage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidPartStock(value: unknown): value is PartStock {
  return (
    isRecord(value) &&
    typeof value.good === 'number' &&
    Number.isFinite(value.good) &&
    value.good >= 0 &&
    typeof value.broken === 'number' &&
    Number.isFinite(value.broken) &&
    value.broken >= 0
  );
}

function isValidSavedState(value: unknown): value is SimState {
  if (!isRecord(value)) return false;
  if (typeof value.elapsedSec !== 'number' || !Number.isFinite(value.elapsedSec)) return false;
  if (value.speed !== 0 && value.speed !== 1 && value.speed !== 2 && value.speed !== 3) return false;
  if (typeof value.cash !== 'number' || !Number.isFinite(value.cash)) return false;
  if (typeof value.reputation !== 'number' || !Number.isFinite(value.reputation)) return false;

  if (!isRecord(value.grid)) return false;
  const { width, height, tiles } = value.grid;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !Array.isArray(tiles) ||
    tiles.length !== height
  ) {
    return false;
  }
  for (const row of tiles) {
    if (!Array.isArray(row) || row.length !== width) return false;
  }

  if (
    !Array.isArray(value.machines) ||
    !Array.isArray(value.storedMachines) ||
    !Array.isArray(value.techs) ||
    !Array.isArray(value.patrons) ||
    !Array.isArray(value.tickets) ||
    !Array.isArray(value.partOrders)
  ) {
    return false;
  }

  if (!isRecord(value.partsInventory)) return false;
  for (const part of PART_TYPES) {
    if (!isValidPartStock(value.partsInventory[part])) return false;
  }

  if (!isRecord(value.inspector)) return false;
  const { status, etaSec, onSiteRemainingSec } = value.inspector;
  if (
    (status !== 'IDLE' && status !== 'SCHEDULED' && status !== 'ON_SITE') ||
    typeof etaSec !== 'number' ||
    !Number.isFinite(etaSec) ||
    typeof onSiteRemainingSec !== 'number' ||
    !Number.isFinite(onSiteRemainingSec)
  ) {
    return false;
  }

  return true;
}

export function saveWorld(
  state: SimState,
  store: SaveStorage | null = getDefaultStorage(),
): boolean {
  if (!store) return false;
  try {
    const sanitized: SimState = { ...state, events: [] };
    const envelope: SavedWorldEnvelope = {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      state: sanitized,
    };
    store.setItem(SAVE_KEY, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

export function loadWorld(store: SaveStorage | null = getDefaultStorage()): SimState | null {
  if (!store) return null;
  try {
    const raw = store.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== SAVE_VERSION) return null;
    if (!isValidSavedState(parsed.state)) return null;
    return {
      ...parsed.state,
      machines: parsed.state.machines.map(ensureMachineMealAndMetrics),
      storedMachines: parsed.state.storedMachines.map(ensureMachineMealAndMetrics),
      techs: parsed.state.techs.map(ensureTechHierarchyFields),
      patrons: parsed.state.patrons.map(ensurePatronTask31Fields),
      events: [],
    };
  } catch {
    return null;
  }
}

export function clearSave(store: SaveStorage | null = getDefaultStorage()): void {
  if (!store) return;
  try {
    store.removeItem(SAVE_KEY);
  } catch {
    // Ignore storage removal errors in restricted browsing contexts.
  }
}
