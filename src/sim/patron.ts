import type { Grid, GridPos, Patron, PatronTier, SimState } from './types';
import { appendPatronLog, appendTechLog } from './activityLog';
import { getEffectiveDenom, isHighLimitMachine } from './cabinetConfig';
import { findCabinetInteractionTile } from './cabinets';
import { hasActiveFloorEvent } from './floorEventConfig';
import {
  GUEST_TUNING,
  PATRON_TIER_CONFIG,
  getPatronDisplayName,
  isDenomPreferredForTier,
} from './guests';
import { assignPatron } from './machine';
import { promotePendingOosOnSeatClear } from './machineOos';
import { findPath } from './pathfinding';
import { getOnDutyRoomStaff } from './roomConfig';
import { getEffectiveShiftState, getShiftModifier } from './shiftConfig';

export const PATRON_TUNING = {
  walkTilesPerSec: 2.2,
  defaultPatience: 60,
  minSessionSec: 40,
  maxSessionSec: 80,
} as const;

export function findEntranceTile(grid: Grid): GridPos {
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      if (grid.tiles[y]?.[x]?.type === 'entrance') {
        return { x, y };
      }
    }
  }
  return { x: Math.floor(grid.width / 2), y: Math.max(0, grid.height - 1) };
}

function advancePatronAlongPath(patron: Patron, dtSec: number): boolean {
  let remaining = PATRON_TUNING.walkTilesPerSec * dtSec;
  while (patron.path.length > 0 && remaining > 0) {
    const next = patron.path[0];
    const dx = next.x - patron.x;
    const dy = next.y - patron.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= remaining || dist === 0) {
      patron.x = next.x;
      patron.y = next.y;
      patron.path.shift();
      remaining -= dist;
    } else {
      const ratio = remaining / dist;
      patron.x += dx * ratio;
      patron.y += dy * ratio;
      remaining = 0;
    }
  }
  return patron.path.length === 0;
}

export function sendPatronLeaving(patron: Patron, grid: Grid): void {
  const entrance = findEntranceTile(grid);
  patron.state = 'LEAVING';
  patron.targetMachineId = null;
  patron.path = findPath(grid, { x: patron.x, y: patron.y }, entrance);
}

export function spawnPatronToIdleMachine(
  state: SimState,
  patronId: string,
  rng: () => number,
  forcedTier?: PatronTier,
): Patron | null {
  const targetedIds = new Set(
    state.patrons
      .filter((p) => p.state === 'WALKING_TO_CABINET' && p.targetMachineId !== null)
      .map((p) => p.targetMachineId!),
  );

  const openMachines = state.machines.filter(
    (m) => m.state === 'IDLE' && !m.needsCoinTest && !m.pendingOos && !targetedIds.has(m.id),
  );
  if (openMachines.length === 0) return null;

  const hasVipSurge = hasActiveFloorEvent(state, 'VIP_SURGE');
  const hasHeatWave = hasActiveFloorEvent(state, 'HEAT_WAVE');
  let tier: PatronTier = forcedTier ?? 'bronze';
  if (forcedTier === undefined && hasVipSurge) {
    const r = Math.max(0, Math.min(0.9999, rng()));
    tier = r < 0.25 ? 'platinum' : r < 0.85 ? 'gold' : 'silver';
  } else if (forcedTier === undefined && hasHeatWave) {
    const r = Math.max(0, Math.min(0.9999, rng()));
    tier = r < 0.55 ? 'bronze' : r < 0.9 ? 'silver' : 'gold';
  }
  const tierDef = PATRON_TIER_CONFIG[tier];
  const shiftMod = getShiftModifier(getEffectiveShiftState(state).current);
  const denomMatches = openMachines.filter((m) =>
    isDenomPreferredForTier(tier, getEffectiveDenom(m)),
  );
  const pool =
    forcedTier === undefined &&
    !hasVipSurge &&
    shiftMod.highLimitPrefBonus > 0 &&
    rng() < shiftMod.highLimitPrefBonus
      ? (() => {
          const hl = openMachines.filter((m) => isHighLimitMachine(m));
          return hl.length > 0 ? hl : (denomMatches.length > 0 ? denomMatches : openMachines);
        })()
      : denomMatches.length > 0
        ? denomMatches
        : openMachines;

  const startPick = Math.min(pool.length - 1, Math.floor(Math.max(0, rng()) * pool.length));
  const entrance = findEntranceTile(state.grid);
  let targetMachine: (typeof pool)[number] | null = null;
  let path: GridPos[] = [];
  for (let i = 0; i < pool.length; i += 1) {
    const candidate = pool[(startPick + i) % pool.length];
    const adjacent = findCabinetInteractionTile(state.grid, entrance, candidate);
    if (adjacent === null) continue;
    const candidatePath = findPath(state.grid, entrance, adjacent);
    const alreadyThere = entrance.x === adjacent.x && entrance.y === adjacent.y;
    if (candidatePath.length === 0 && !alreadyThere) continue;
    targetMachine = candidate;
    path = candidatePath;
    break;
  }
  if (targetMachine === null) return null;

  const sessionRange = PATRON_TUNING.maxSessionSec - PATRON_TUNING.minSessionSec;
  const patron: Patron = {
    id: patronId,
    x: entrance.x,
    y: entrance.y,
    state: 'WALKING_TO_CABINET',
    targetMachineId: targetMachine.id,
    path,
    patience: Math.max(25, Math.round(PATRON_TUNING.defaultPatience / tierDef.impatienceMultiplier)),
    sessionRemainingSec: PATRON_TUNING.minSessionSec + Math.max(0, Math.min(1, rng())) * sessionRange,
    tier,
    happiness: GUEST_TUNING.defaultHappiness,
    isTracked: false,
    trackedCoinIn: 0,
    trackedNetWin: 0,
  };
  state.patrons.push(patron);
  appendPatronLog(
    state,
    patron,
    'ARRIVED',
    `Walked in targeting ${targetMachine.id.toUpperCase()}`,
    'info',
    targetMachine.id,
  );
  return patron;
}

export function tickPatrons(state: SimState, dtSec: number): void {
  if (dtSec <= 0) return;

  const survivors: Patron[] = [];

  for (const patron of state.patrons) {
    switch (patron.state) {
      case 'WALKING_TO_CABINET': {
        const arrived = patron.path.length === 0 || advancePatronAlongPath(patron, dtSec);
        if (arrived) {
          const machineIdx = patron.targetMachineId !== null
            ? state.machines.findIndex((m) => m.id === patron.targetMachineId)
            : -1;
          const machine = machineIdx !== -1 ? state.machines[machineIdx] : undefined;
          if (machine && machine.state === 'IDLE' && !machine.needsCoinTest && !machine.pendingOos) {
            state.machines[machineIdx] = assignPatron(machine, patron.id);
            patron.state = 'PLAYING';
            appendPatronLog(
              state,
              patron,
              'SEATED',
              `Started playing ${machine.id.toUpperCase()}`,
              'info',
              machine.id,
            );
          } else {
            sendPatronLeaving(patron, state.grid);
          }
        }
        survivors.push(patron);
        break;
      }

      case 'PLAYING': {
        const machineIdx = patron.targetMachineId !== null
          ? state.machines.findIndex((m) => m.id === patron.targetMachineId)
          : -1;
        const machine = machineIdx !== -1 ? state.machines[machineIdx] : undefined;
        if (!machine || machine.patronId !== patron.id) {
          sendPatronLeaving(patron, state.grid);
        } else if (machine.state === 'IN_USE') {
          patron.sessionRemainingSec -= dtSec;
          if (patron.sessionRemainingSec <= 0) {
            state.machines[machineIdx] = {
              ...machine,
              state: 'IDLE',
              patronId: null,
              faultRollElapsedSec: 0,
              frustrationSec: 0,
            };
            const [cashier] = getOnDutyRoomStaff(state, 'main_cage');
            if (cashier) {
              appendTechLog(
                state,
                cashier,
                'TITO CASH-OUT',
                `Redeemed voucher for ${getPatronDisplayName(patron)} (${machine.id.toUpperCase()})`,
                'ok',
                machine.id,
              );
            }
            sendPatronLeaving(patron, state.grid);
            promotePendingOosOnSeatClear(state, machine.id);
          }
        }
        survivors.push(patron);
        break;
      }

      case 'LEAVING': {
        const exited = patron.path.length === 0 || advancePatronAlongPath(patron, dtSec);
        if (!exited) {
          survivors.push(patron);
        }
        break;
      }

      default: {
        const _exhaustive: never = patron.state;
        throw new Error(`Unhandled patron state: ${String(_exhaustive)}`);
      }
    }
  }

  state.patrons = survivors;
}
