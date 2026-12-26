import type { ActiveFloorEvent, ActivePaMessage, FloorBottleneck, GameVariant, GamingMoodTier, Grid, GridPos, GridTile, InspectorStatus, InspectorVisitType, Machine, ShiftName, SimEventKind, SimState, SlotTech, StaffRole } from './types';
import { createDefaultInspector } from './compliance';
import { createMachine } from './machine';
import { createDefaultPartsInventory } from './parts';
import { isWalkableTile } from './pathfinding';
import { createDefaultShiftState } from './shiftConfig';
import { createTech } from './tech';

export type PlaceableTileType = 'cabinet' | 'parts_cage' | 'break_room';

export interface WorldStatsSnapshot {
  readonly cash: number;
  readonly reputation: number;
  readonly openTickets: number;
  readonly activeMachines: number;
  readonly faultedMachines: number;
  readonly storedMachines: number;
  readonly storedCages: number;
  readonly techCount: number;
  readonly inspectorStatus: InspectorStatus;
  readonly inspectorTimerSec: number;
  readonly inspectorTotalSec: number;
  readonly inspectorVisitType: InspectorVisitType | null;
  readonly gamingMood: number;
  readonly gamingMoodTier: GamingMoodTier;
  readonly waitingForGaming: number;
  readonly policyUsed: number;
  readonly policyCapacity: number;
  readonly policyOverBandwidth: boolean;
  readonly internalAuditActive: boolean;
  readonly shiftName: ShiftName;
  readonly shiftDay: number;
  readonly shiftElapsedSec: number;
  readonly shiftDurationSec: number;
  readonly pendingCoinTests: number;
  readonly suppressGamingAlert: boolean;
  readonly maxPrioritySlots: number;
  readonly activeEvent: ActiveFloorEvent | null;
  readonly activeEvents: readonly ActiveFloorEvent[];
  readonly partPriceMultiplier: number;
  readonly variant?: GameVariant;
  readonly paCurrent?: ActivePaMessage | null;
  readonly terrarium?: {
    readonly handsOffShifts: number;
    readonly bestHandsOffShifts: number;
    readonly eventsSurvived: number;
    readonly fortifiedCount: number;
    readonly lastResetReason?: string;
    readonly digestReady: boolean;
    readonly stressTestActive: boolean;
    readonly stressTestRemainingSec: number;
    readonly stressTestClean: boolean;
    readonly topBottleneck: FloorBottleneck | null;
  } | null;
}

export const WORLD_TUNING = {
  gridWidth: 16, gridHeight: 12,
  startingCash: 10000, startingReputation: 100, minReputation: 0, maxReputation: 100,
  maxRawDtSec: 0.25, patronSpawnIntervalSec: 3, wageIntervalSec: 60, wageSimHoursPerPayroll: 1,
  patronAbandonedRepPenalty: 5, repairBonusCash: 25, repairReputationBonus: 1, techHireCost: 500,
  cashPopupThreshold: 15, maxQueuedEvents: 40, tipRadarChanceOnPayout: 0.25,
} as const;

export const HIRE_COSTS: Readonly<Record<StaffRole, number>> = {
  attendant: 300,
  green_tech: 500,
  lead_tech: 1200,
  bench_tech: 1400,
  cage_cashier: 400,
  cocktail_server: 320,
  club_host: 380,
};

export const BUILD_COSTS: Readonly<Record<PlaceableTileType, number>> = {
  cabinet: 1200, parts_cage: 800, break_room: 400,
};

export interface WorldCounters {
  patron: number;
  ticket: number;
  machine: number;
  tech: number;
  event: number;
  cashAccByMachine: Map<string, number>;
}

const worldCounters = new WeakMap<SimState, WorldCounters>();

export function getCounters(state: SimState): WorldCounters {
  let counters = worldCounters.get(state);
  if (!counters) {
    counters = {
      patron: 0,
      ticket: state.tickets.length,
      machine: state.machines.length,
      tech: state.techs.length,
      event: state.events.length,
      cashAccByMachine: new Map(),
    };
    worldCounters.set(state, counters);
  }
  return counters;
}

export function pushEvent(state: SimState, x: number, y: number, text: string, kind: SimEventKind): void {
  const counters = getCounters(state);
  counters.event += 1;
  state.events.push({ id: `ev-${counters.event}`, x, y, text, kind });
  if (state.events.length > WORLD_TUNING.maxQueuedEvents) {
    state.events.splice(0, state.events.length - WORLD_TUNING.maxQueuedEvents);
  }
}

export const clampReputation = (value: number): number =>
  Math.max(WORLD_TUNING.minReputation, Math.min(WORLD_TUNING.maxReputation, value));

function createFloorGrid(width: number, height: number): Grid {
  const tiles: GridTile[][] = [];
  for (let y = 0; y < height; y += 1) {
    const row: GridTile[] = [];
    for (let x = 0; x < width; x += 1) {
      row.push({ x, y, type: 'floor', walkable: true, entityId: null });
    }
    tiles.push(row);
  }
  return { width, height, tiles };
}

export function findWalkableSpawnTile(state: SimState): GridPos | null {
  let fallback: GridPos | null = null;
  for (let y = 0; y < state.grid.height; y += 1) {
    for (let x = 0; x < state.grid.width; x += 1) {
      const pos = { x, y };
      if (!isWalkableTile(state.grid, pos)) continue;
      if (fallback === null) fallback = pos;
      const occupied = state.techs.some(
        (tech) => Math.round(tech.pos.x) === x && Math.round(tech.pos.y) === y,
      );
      if (!occupied) return pos;
    }
  }
  return fallback;
}

export function createDefaultWorld(): SimState {
  const grid = createFloorGrid(WORLD_TUNING.gridWidth, WORLD_TUNING.gridHeight);

  // 3x2 break room zone in the upper-left corner
  for (let y = 1; y <= 2; y += 1) {
    for (let x = 1; x <= 3; x += 1) {
      grid.tiles[y][x] = { x, y, type: 'break_room', walkable: true, entityId: null };
    }
  }

  // 2 parts cage tiles in the upper-right area
  const partsCageCoords: readonly GridPos[] = [{ x: 13, y: 1 }, { x: 14, y: 1 }];
  for (const pos of partsCageCoords) {
    grid.tiles[pos.y][pos.x] = { x: pos.x, y: pos.y, type: 'parts_cage', walkable: false, entityId: null };
  }

  // 8 starter cabinets in two back-to-back facing banks with mixed hardware types & denoms
  const starterSpecs: readonly { x: number; y: number; facing: 'N' | 'S'; modelId: 'penny' | 'video' | 'high_limit'; cabinetType: 'reel' | 'video' | 'poker'; denom: 0.01 | 0.25 | 5; themeName: string }[] = [
    { x: 4, y: 5, facing: 'N', modelId: 'penny', cabinetType: 'reel', denom: 0.01, themeName: 'Lucky 7s' },
    { x: 5, y: 5, facing: 'N', modelId: 'penny', cabinetType: 'reel', denom: 0.01, themeName: 'Triple Cherry' },
    { x: 6, y: 5, facing: 'N', modelId: 'video', cabinetType: 'video', denom: 0.25, themeName: "Pharaoh's Fortune" },
    { x: 7, y: 5, facing: 'N', modelId: 'video', cabinetType: 'poker', denom: 0.25, themeName: 'Jacks or Better' },
    { x: 4, y: 8, facing: 'S', modelId: 'penny', cabinetType: 'reel', denom: 0.01, themeName: 'Bell Ringer' },
    { x: 5, y: 8, facing: 'S', modelId: 'video', cabinetType: 'video', denom: 0.25, themeName: "Dragon's Pearl" },
    { x: 6, y: 8, facing: 'S', modelId: 'high_limit', cabinetType: 'reel', denom: 5, themeName: 'Diamond Reserve' },
    { x: 7, y: 8, facing: 'S', modelId: 'high_limit', cabinetType: 'poker', denom: 5, themeName: 'Royal Crown' },
  ];
  const machines: Machine[] = starterSpecs.map((spec, index) => {
    const machine = createMachine(`cab-${index + 1}`, spec.x, spec.y, {
      facing: spec.facing,
      modelId: spec.modelId,
      cabinetType: spec.cabinetType,
      denom: spec.denom,
      themeName: spec.themeName,
    });
    grid.tiles[spec.y][spec.x] = { x: spec.x, y: spec.y, type: 'cabinet', walkable: false, entityId: machine.id };
    return machine;
  });

  const techs: SlotTech[] = [
    createTech('tech-1', 'Mia', 6, 10, 'attendant', { firstName: 'Mia', lastName: 'Reyes' }),
    createTech('tech-2', 'Alex', 2, 4, 'green_tech', { techTier: '0', firstName: 'Alex', lastName: 'Lin' }),
    createTech('tech-3', 'Morgan', 10, 4, 'lead_tech', { firstName: 'Morgan', lastName: 'Vance' }),
  ];

  const partsInventory = createDefaultPartsInventory();

  // Casino floor entrance doorway on the bottom edge
  grid.tiles[11][7] = { x: 7, y: 11, type: 'entrance', walkable: true, entityId: null };

  const state: SimState = {
    elapsedSec: 0, speed: 1, cash: WORLD_TUNING.startingCash, reputation: WORLD_TUNING.startingReputation,
    grid, machines, storedMachines: [], storedCages: 0, techs, patrons: [], tickets: [], events: [], partsInventory,
    partOrders: [], inspector: createDefaultInspector(),
    rooms: [
      {
        id: 'break_room',
        x: 1,
        y: 1,
        width: 3,
        height: 2,
        doorTile: { x: 2, y: 2 },
        facing: 'S',
        unlockedAtSec: 0,
      },
    ],
    shiftState: createDefaultShiftState(), shiftRecaps: [],
  };

  worldCounters.set(state, {
    patron: 0, ticket: 0, machine: machines.length, tech: techs.length, event: 0, cashAccByMachine: new Map(),
  });
  return state;
}
