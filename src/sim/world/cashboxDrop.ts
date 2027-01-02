import type { CashboxDropLogEntry, CoordinationRole, Machine, SimState, SlotTech } from '../types';
import { getEffectiveShiftState } from '../shiftConfig';
import { computeFloorLocation } from './assetLocations';

export const CASHBOX_TUNING = {
  maxFillPct: 100,
  fillPerDollarCoinIn: 0.005, // ~$20,000 coin-in per full bill stacker
  maxDropLogEntries: 200,
  requiredCoordinationRoles: ['security', 'surveillance', 'cage', 'tech'] as readonly CoordinationRole[],
} as const;

export function advanceCashboxFill(
  machine: Pick<Machine, 'cashboxFill'>,
  coinInEarned: number,
): { cashboxFill: number; reachedFull: boolean } {
  const prev = Math.max(0, Math.min(CASHBOX_TUNING.maxFillPct, machine.cashboxFill ?? 0));
  const delta = Math.max(0, coinInEarned) * CASHBOX_TUNING.fillPerDollarCoinIn;
  const next = Math.min(CASHBOX_TUNING.maxFillPct, prev + delta);
  return {
    cashboxFill: next,
    reachedFull: next >= CASHBOX_TUNING.maxFillPct,
  };
}

export function isMultiDeptDropActive(
  state: Pick<SimState, 'multiDeptDropCoordinationEnabled'>,
): boolean {
  return Boolean(state.multiDeptDropCoordinationEnabled);
}

/**
 * While Security, Surveillance, and Cage roles are not yet active on the floor,
 * any single field slot tech may clear `CASHBOX_FULL` like a normal tilt.
 */
export function canClearCashboxFull(
  state: Pick<SimState, 'multiDeptDropCoordinationEnabled'>,
  tech: Pick<SlotTech, 'role'>,
): boolean {
  if (!isMultiDeptDropActive(state)) {
    return tech.role === 'green_tech' || tech.role === 'lead_tech' || tech.role === 'bench_tech';
  }
  return tech.role === 'lead_tech';
}

export function recordCashboxDropLog(
  state: SimState,
  entry: Omit<CashboxDropLogEntry, 'id' | 'timestampSec' | 'day' | 'shift'>,
): CashboxDropLogEntry {
  const shift = getEffectiveShiftState(state);
  if (!state.cashboxDropLog) {
    state.cashboxDropLog = [];
  }
  const full: CashboxDropLogEntry = {
    id: `drop-${state.cashboxDropLog.length + 1}-${Math.round(state.elapsedSec * 100)}`,
    timestampSec: state.elapsedSec,
    day: shift.day,
    shift: shift.current,
    ...entry,
  };
  state.cashboxDropLog.push(full);
  if (state.cashboxDropLog.length > CASHBOX_TUNING.maxDropLogEntries) {
    state.cashboxDropLog.splice(0, state.cashboxDropLog.length - CASHBOX_TUNING.maxDropLogEntries);
  }
  return full;
}

export function runScheduledDrop(
  state: SimState,
  opts?: { machineIds?: readonly string[]; zonePrefix?: string },
): { droppedCount: number; entries: CashboxDropLogEntry[] } {
  const idSet = opts?.machineIds ? new Set(opts.machineIds) : null;
  const zonePrefix = opts?.zonePrefix;
  const entries: CashboxDropLogEntry[] = [];

  for (const machine of state.machines) {
    if (idSet && !idSet.has(machine.id)) continue;
    const floorLocation = machine.floorLocation ?? computeFloorLocation(machine.pos, state.grid);
    if (zonePrefix && !floorLocation.startsWith(zonePrefix)) continue;

    const previousFillPct = Math.max(0, Math.min(CASHBOX_TUNING.maxFillPct, machine.cashboxFill ?? 0));
    machine.cashboxFill = 0;
    const entry = recordCashboxDropLog(state, {
      assetId: machine.assetId ?? machine.id,
      machineId: machine.id,
      floorLocation,
      previousFillPct,
      trigger: 'scheduled_drop',
    });
    entries.push(entry);
  }

  return { droppedCount: entries.length, entries };
}

export function resetCashboxOnClear(state: SimState, machine: Machine): Machine {
  const floorLocation = machine.floorLocation ?? computeFloorLocation(machine.pos, state.grid);
  const previousFillPct = Math.max(
    0,
    Math.min(CASHBOX_TUNING.maxFillPct, machine.cashboxFill ?? CASHBOX_TUNING.maxFillPct),
  );
  recordCashboxDropLog(state, {
    assetId: machine.assetId ?? machine.id,
    machineId: machine.id,
    floorLocation,
    previousFillPct,
    trigger: 'tilt_clear',
  });
  return {
    ...machine,
    cashboxFill: 0,
  };
}
