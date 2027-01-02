import type { CabinetMoveLogEntry, Grid, GridPos, Machine, SimState } from '../types';
import { getEffectiveShiftState } from '../shiftConfig';

export const ASSET_ID_CONFIG = {
  startNumber: 1001,
  minDigits: 4,
  maxMoveLogEntries: 200,
} as const;

export function formatAssetId(num: number): string {
  const safe = Math.max(1, Math.floor(Number.isFinite(num) ? num : ASSET_ID_CONFIG.startNumber));
  return String(safe).padStart(ASSET_ID_CONFIG.minDigits, '0');
}

export function allocateAssetId(state: SimState): string {
  const used = new Set<string>();
  for (const m of state.machines) {
    if (m.assetId) used.add(m.assetId);
  }
  for (const m of state.storedMachines) {
    if (m.assetId) used.add(m.assetId);
  }
  let candidate = Math.max(
    ASSET_ID_CONFIG.startNumber,
    state.nextAssetNumber ?? ASSET_ID_CONFIG.startNumber,
  );
  let id = formatAssetId(candidate);
  while (used.has(id)) {
    candidate += 1;
    id = formatAssetId(candidate);
  }
  state.nextAssetNumber = candidate + 1;
  return id;
}

export function computeFloorLocation(
  pos: GridPos,
  grid: Pick<Grid, 'width' | 'height'>,
): string {
  const halfW = Math.max(1, Math.ceil(grid.width / 2));
  const halfH = Math.max(1, Math.ceil(grid.height / 2));
  const east = pos.x >= halfW ? 1 : 0;
  const south = pos.y >= halfH ? 1 : 0;
  const zone = 1 + south * 2 + east;
  const localRow = (pos.y >= halfH ? pos.y - halfH : pos.y) + 1;
  const localCol = (pos.x >= halfW ? pos.x - halfW : pos.x) + 1;
  return `Z${zone}-B${String(localRow).padStart(2, '0')}-${String(localCol).padStart(2, '0')}`;
}

export function formatMachineLocationRef(
  machine: Pick<Machine, 'id' | 'assetId' | 'floorLocation' | 'movePending' | 'pendingFloorLocation'>,
): string {
  if (machine.movePending && machine.pendingFloorLocation) {
    return `${machine.assetId ?? machine.id} (Pending: ${machine.pendingFloorLocation})`;
  }
  return machine.floorLocation ?? machine.assetId ?? machine.id;
}

export function ensureMachineAssetIds(state: SimState): void {
  for (const machine of state.machines) {
    if (!machine.assetId) {
      machine.assetId = allocateAssetId(state);
    }
    if (!machine.floorLocation) {
      machine.floorLocation = computeFloorLocation(machine.pos, state.grid);
    }
  }
  for (const machine of state.storedMachines) {
    if (!machine.assetId) {
      machine.assetId = allocateAssetId(state);
    }
    if (!machine.floorLocation) {
      machine.floorLocation = 'STORAGE';
    }
  }
}

export function recordCabinetMoveLog(
  state: SimState,
  entry: Omit<CabinetMoveLogEntry, 'id' | 'timestampSec' | 'day' | 'shift'>,
): CabinetMoveLogEntry {
  const shift = getEffectiveShiftState(state);
  if (!state.cabinetMoveLog) {
    state.cabinetMoveLog = [];
  }
  const full: CabinetMoveLogEntry = {
    id: `mv-${state.cabinetMoveLog.length + 1}-${Math.round(state.elapsedSec * 100)}`,
    timestampSec: state.elapsedSec,
    day: shift.day,
    shift: shift.current,
    ...entry,
  };
  state.cabinetMoveLog.push(full);
  if (state.cabinetMoveLog.length > ASSET_ID_CONFIG.maxMoveLogEntries) {
    state.cabinetMoveLog.splice(0, state.cabinetMoveLog.length - ASSET_ID_CONFIG.maxMoveLogEntries);
  }
  return full;
}

export function commitPendingCabinetMove(state: SimState, machine: Machine): Machine {
  if (!machine.movePending || !machine.pendingFloorLocation) {
    return machine;
  }
  const assetId = machine.assetId ?? allocateAssetId(state);
  const fromLocation = machine.floorLocation ?? 'UNASSIGNED';
  const toLocation = machine.pendingFloorLocation;
  recordCabinetMoveLog(state, {
    assetId,
    machineId: machine.id,
    fromLocation,
    toLocation,
    status: 'completed',
  });
  return {
    ...machine,
    assetId,
    floorLocation: toLocation,
    movePending: false,
    pendingFloorLocation: undefined,
  };
}
