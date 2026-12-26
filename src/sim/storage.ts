import type { PartStock, SimState } from './types';
import { FAULTS_BY_ID } from './faults';
import { ensurePatronTask31Fields } from './guests';
import { ensureMachineMealAndMetrics } from './meal';
import { PART_TYPES } from './parts';
import { ensureTechHierarchyFields } from './progression';
import { ensureStarterBreakRoom, syncRoomWalkability } from './roomLayout';
import { DEFAULT_VARIANT, getVariantSaveKey } from './variant';
import type { GameVariant } from './variant';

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
  if (
    value.speed !== 0 &&
    value.speed !== 1 &&
    value.speed !== 2 &&
    value.speed !== 3 &&
    value.speed !== 4 &&
    value.speed !== 8
  ) {
    return false;
  }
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
  variant?: GameVariant,
): boolean {
  if (!store) return false;
  try {
    const resolvedVariant: GameVariant = variant ?? state.variant ?? DEFAULT_VARIANT;
    const key = getVariantSaveKey(SAVE_KEY, resolvedVariant);
    const sanitized: SimState = {
      ...state,
      variant: resolvedVariant,
      events: [],
      paState: undefined,
    };
    const envelope: SavedWorldEnvelope = {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      state: sanitized,
    };
    store.setItem(key, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

function reconcileLoadedWorld(state: SimState): SimState {
  const nonFaultStates = new Set([
    'IDLE',
    'IN_USE',
    'REBOOTING',
    'JACKPOT_LOCKUP',
    'POWERED_OFF',
    'PARTS_DONOR',
  ]);
  const machines = state.machines.map((m) => {
    if (
      m.state === 'AWAITING_INSPECTOR' &&
      (m.activeFaultId === null || !FAULTS_BY_ID[m.activeFaultId]?.requiresGamingBoard)
    ) {
      return {
        ...m,
        state: m.activeFaultId !== null ? ('FAULTED' as const) : ('IDLE' as const),
        assignedTechId: null,
      };
    }
    return m;
  });

  const machineById = new Map(machines.map((m) => [m.id, m]));
  const remainingUnresolved = new Set<string>();
  const tickets = state.tickets.map((t) => {
    if (t.status === 'RESOLVED') return t;
    const m = machineById.get(t.machineId);
    const stale =
      !m ||
      m.activeFaultId === null ||
      m.activeFaultId !== t.faultId ||
      nonFaultStates.has(m.state);
    if (stale) {
      return {
        ...t,
        status: 'RESOLVED' as const,
        assignedTechId: null,
        needsEscalation: false,
      };
    }
    remainingUnresolved.add(t.id);
    return t;
  });

  const techs = state.techs.map((tech) => {
    if (tech.assignedTicketId !== null && !remainingUnresolved.has(tech.assignedTicketId)) {
      return {
        ...tech,
        assignedTicketId: null,
        state: 'IDLE' as const,
        path: [],
        actionRemainingSec: 0,
        ...(tech.override?.kind === 'ASSIGN_MACHINE' ? { override: undefined } : {}),
      };
    }
    return tech;
  });

  const reconciled: SimState = {
    ...state,
    machines,
    tickets,
    techs,
  };
  ensureStarterBreakRoom(reconciled);
  if ((reconciled.rooms?.length ?? 0) > 0) {
    syncRoomWalkability(reconciled);
  }
  return reconciled;
}

export function loadWorld(
  store: SaveStorage | null = getDefaultStorage(),
  variant: GameVariant = DEFAULT_VARIANT,
): SimState | null {
  if (!store) return null;
  try {
    const raw = store.getItem(getVariantSaveKey(SAVE_KEY, variant));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== SAVE_VERSION) return null;
    if (!isValidSavedState(parsed.state)) return null;
    return reconcileLoadedWorld({
      ...parsed.state,
      variant: parsed.state.variant ?? variant,
      paState: undefined,
      machines: parsed.state.machines.map(ensureMachineMealAndMetrics),
      storedMachines: parsed.state.storedMachines.map(ensureMachineMealAndMetrics),
      techs: parsed.state.techs.map(ensureTechHierarchyFields),
      patrons: parsed.state.patrons.map(ensurePatronTask31Fields),
      events: [],
    });
  } catch {
    return null;
  }
}

export function clearSave(
  store: SaveStorage | null = getDefaultStorage(),
  variant: GameVariant = DEFAULT_VARIANT,
): void {
  if (!store) return;
  try {
    store.removeItem(getVariantSaveKey(SAVE_KEY, variant));
  } catch {
    // Ignore storage removal errors in restricted browsing contexts.
  }
}
