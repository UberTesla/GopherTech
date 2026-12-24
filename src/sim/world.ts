import type { Grid, GridPos, GridTile, InspectorStatus, InspectorVisitType, Machine, PartType, SimEventKind, SimSpeed, SimState, SlotTech, StaffRole } from './types';
import { createDefaultInspector, tickInspector } from './compliance';
import { FAULTS_BY_ID } from './faults';
import { createMachine, tickMachine, togglePower } from './machine';
import { isInBounds, isWalkableTile, manhattanDistance } from './pathfinding';
import { spawnPatronToIdleMachine, tickPatrons } from './patron';
import { TECH_TUNING, createTech, grantTipBoost, tickTech } from './tech';
export { COMPLIANCE_TUNING, scheduleInspector } from './compliance';
export { completeMachineInstall, completeMachineRemoval, deployStoredMachine, moveMachine, storeMachine } from './floorActions';

export type PlaceableTileType = 'cabinet' | 'parts_cage' | 'break_room';

export interface WorldStatsSnapshot {
  readonly cash: number;
  readonly reputation: number;
  readonly openTickets: number;
  readonly activeMachines: number;
  readonly faultedMachines: number;
  readonly storedMachines: number;
  readonly techCount: number;
  readonly inspectorStatus: InspectorStatus;
  readonly inspectorTimerSec: number;
  readonly inspectorVisitType: InspectorVisitType | null;
}

export const WORLD_TUNING = {
  gridWidth: 16, gridHeight: 12,
  startingCash: 10000, startingReputation: 100, minReputation: 0, maxReputation: 100,
  maxRawDtSec: 0.25, patronSpawnIntervalSec: 3, wageIntervalSec: 60, wageSimHoursPerPayroll: 1,
  patronAbandonedRepPenalty: 5, repairBonusCash: 25, repairReputationBonus: 1, techHireCost: 500,
  cashPopupThreshold: 15, maxQueuedEvents: 40, tipRadarChanceOnPayout: 0.25,
} as const;

export const HIRE_COSTS: Readonly<Record<StaffRole, number>> = {
  attendant: 300, green_tech: 500, lead_tech: 1200,
};

export const BUILD_COSTS: Readonly<Record<PlaceableTileType, number>> = {
  cabinet: 1200, parts_cage: 800, break_room: 400,
};

interface WorldCounters {
  patron: number;
  ticket: number;
  machine: number;
  tech: number;
  event: number;
  cashAccByMachine: Map<string, number>;
}

const worldCounters = new WeakMap<SimState, WorldCounters>();

function getCounters(state: SimState): WorldCounters {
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

function pushEvent(state: SimState, x: number, y: number, text: string, kind: SimEventKind): void {
  const counters = getCounters(state);
  counters.event += 1;
  state.events.push({ id: `ev-${counters.event}`, x, y, text, kind });
  if (state.events.length > WORLD_TUNING.maxQueuedEvents) {
    state.events.splice(0, state.events.length - WORLD_TUNING.maxQueuedEvents);
  }
}

const clampReputation = (value: number): number =>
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

function findWalkableSpawnTile(state: SimState): GridPos | null {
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

  // 8 starter cabinets in two banks with clear walking aisles
  const cabinetCoords: readonly GridPos[] = [
    { x: 4, y: 5 }, { x: 5, y: 5 }, { x: 6, y: 5 }, { x: 7, y: 5 },
    { x: 4, y: 8 }, { x: 5, y: 8 }, { x: 6, y: 8 }, { x: 7, y: 8 },
  ];
  const machines: Machine[] = cabinetCoords.map((pos, index) => {
    const machine = createMachine(`cab-${index + 1}`, pos.x, pos.y);
    grid.tiles[pos.y][pos.x] = { x: pos.x, y: pos.y, type: 'cabinet', walkable: false, entityId: machine.id };
    return machine;
  });

  const techs: SlotTech[] = [
    createTech('tech-1', 'Mia', 6, 10, 'attendant'),
    createTech('tech-2', 'Alex', 2, 4, 'green_tech'),
    createTech('tech-3', 'Morgan', 10, 4, 'lead_tech'),
  ];

  const partsInventory: Record<PartType, number> = {
    PRINTER_PAPER: 0, BILL_VALIDATOR: 0, BUTTON_PACK: 0, TOUCHSCREEN: 0, POWER_SUPPLY: 0,
  };

  // Casino floor entrance doorway on the bottom edge
  grid.tiles[11][7] = { x: 7, y: 11, type: 'entrance', walkable: true, entityId: null };

  const state: SimState = {
    elapsedSec: 0, speed: 1, cash: WORLD_TUNING.startingCash, reputation: WORLD_TUNING.startingReputation,
    grid, machines, storedMachines: [], techs, patrons: [], tickets: [], events: [], partsInventory,
    inspector: createDefaultInspector(),
  };

  worldCounters.set(state, {
    patron: 0, ticket: 0, machine: machines.length, tech: techs.length, event: 0, cashAccByMachine: new Map(),
  });
  return state;
}

export function tickWorld(
  state: SimState,
  rawDtSec: number,
  rng: () => number = Math.random,
): void {
  if (state.speed === 0 || rawDtSec <= 0) {
    return;
  }

  const dtSec = Math.min(rawDtSec, WORLD_TUNING.maxRawDtSec) * state.speed;
  const prevElapsed = state.elapsedSec;
  state.elapsedSec += dtSec;
  const counters = getCounters(state);

  // Spawn patrons at the entrance doorway to walk toward open IDLE cabinets
  const spawnTicks =
    Math.floor(state.elapsedSec / WORLD_TUNING.patronSpawnIntervalSec) -
    Math.floor(prevElapsed / WORLD_TUNING.patronSpawnIntervalSec);
  for (let s = 0; s < spawnTicks; s += 1) {
    const nextId = `patron-${counters.patron + 1}`;
    const spawned = spawnPatronToIdleMachine(state, nextId, rng);
    if (!spawned) break;
    counters.patron += 1;
  }

  // Move patrons along paths, seat on arrival, leave when sessions end or cabinets fault out
  tickPatrons(state, dtSec);
  // Advance Gaming Board inspector scheduling and on-site visit window
  tickInspector(state, dtSec);

  // Advance machines, collect revenue, queue fault tickets, apply abandonment penalties
  for (let i = 0; i < state.machines.length; i += 1) {
    const result = tickMachine(state.machines[i], dtSec, rng);
    state.machines[i] = result.machine;
    if (result.revenueEarned > 0) {
      state.cash += result.revenueEarned;
      const acc = (counters.cashAccByMachine.get(result.machine.id) ?? 0) + result.revenueEarned;
      if (acc >= WORLD_TUNING.cashPopupThreshold) {
        const remaining = acc % WORLD_TUNING.cashPopupThreshold;
        counters.cashAccByMachine.set(result.machine.id, remaining);
        pushEvent(state, result.machine.pos.x, result.machine.pos.y, `+$${WORLD_TUNING.cashPopupThreshold}`, 'cash');
        for (const tech of state.techs) {
          if (
            tech.role === 'attendant' &&
            (tech.tipBoostTimer ?? 0) <= 0 &&
            manhattanDistance(tech.pos, result.machine.pos) <= TECH_TUNING.tipRadarRangeTiles &&
            rng() < WORLD_TUNING.tipRadarChanceOnPayout
          ) {
            grantTipBoost(tech, state);
          }
        }
      } else {
        counters.cashAccByMachine.set(result.machine.id, acc);
      }
    }

    if (result.machine.state === 'FAULTED' && result.machine.activeFaultId !== null) {
      const hasActiveTicket = state.tickets.some(
        (t) => t.machineId === result.machine.id && t.status !== 'RESOLVED',
      );
      if (!hasActiveTicket) {
        counters.ticket += 1;
        state.tickets.push({
          id: `ticket-${counters.ticket}`,
          machineId: result.machine.id,
          faultId: result.machine.activeFaultId,
          severity: FAULTS_BY_ID[result.machine.activeFaultId].severity,
          status: 'OPEN',
          assignedTechId: null,
          createdAtSec: state.elapsedSec,
          assignedRole: FAULTS_BY_ID[result.machine.activeFaultId].initialRole,
          escalated: false,
        });
      }
    }

    if (result.patronAbandoned) {
      state.reputation = clampReputation(state.reputation - WORLD_TUNING.patronAbandonedRepPenalty);
      pushEvent(state, result.machine.pos.x, result.machine.pos.y, 'LEFT ANGRY', 'error');
    }
  }

  // Advance techs, emit part pickup & repair popups, and reward newly resolved tickets
  const unresolvedBefore = new Set(
    state.tickets.filter((t) => t.status !== 'RESOLVED').map((t) => t.id),
  );
  const prevParts = new Map(state.techs.map((t) => [t.id, t.carriedPart]));
  for (const tech of state.techs) {
    tickTech(tech, dtSec, state);
    if (prevParts.get(tech.id) === null && tech.carriedPart !== null) {
      pushEvent(state, tech.pos.x, tech.pos.y, '+PART', 'warn');
    }
  }
  for (const ticket of state.tickets) {
    if (ticket.status === 'RESOLVED' && unresolvedBefore.has(ticket.id)) {
      state.cash += WORLD_TUNING.repairBonusCash;
      state.reputation = clampReputation(state.reputation + WORLD_TUNING.repairReputationBonus);
      const machine = state.machines.find((m) => m.id === ticket.machineId);
      if (machine) {
        pushEvent(state, machine.pos.x, machine.pos.y, 'FIXED', 'repair');
      }
    }
  }

  // Periodic tech payroll deduction
  const wageTicks =
    Math.floor(state.elapsedSec / WORLD_TUNING.wageIntervalSec) -
    Math.floor(prevElapsed / WORLD_TUNING.wageIntervalSec);
  if (wageTicks > 0) {
    const totalWages = state.techs.reduce(
      (sum, tech) => sum + tech.wagePerHour * WORLD_TUNING.wageSimHoursPerPayroll * wageTicks,
      0,
    );
    state.cash -= totalWages;
  }
}

export function setSpeed(state: SimState, multiplier: SimSpeed): void {
  state.speed = multiplier;
}

export function placeTile(
  state: SimState,
  x: number,
  y: number,
  type: PlaceableTileType,
): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !isInBounds(state.grid, { x, y })) {
    return false;
  }

  const tile = state.grid.tiles[y][x];
  if (tile.type !== 'floor' || tile.entityId !== null) {
    return false;
  }

  if (type === 'cabinet' || type === 'parts_cage') {
    const hasTechHere = state.techs.some(
      (tech) => Math.round(tech.pos.x) === x && Math.round(tech.pos.y) === y,
    );
    if (hasTechHere) return false;
  }

  const cost = BUILD_COSTS[type];
  if (state.cash < cost) {
    return false;
  }

  state.cash -= cost;
  if (type === 'cabinet') {
    const counters = getCounters(state);
    counters.machine += 1;
    const machine = { ...createMachine(`cab-${counters.machine}`, x, y), state: 'POWERED_OFF' as const, pendingInstall: true };
    state.machines.push(machine);
    tile.type = 'cabinet';
    tile.walkable = false;
    tile.entityId = machine.id;
    pushEvent(state, x, y, 'INSTALL QUEUED', 'warn');
  } else if (type === 'parts_cage') {
    tile.type = 'parts_cage';
    tile.walkable = false;
    tile.entityId = null;
  } else {
    tile.type = 'break_room';
    tile.walkable = true;
    tile.entityId = null;
  }

  return true;
}

export function hireTech(state: SimState, name: string, role: StaffRole = 'green_tech'): SlotTech | null {
  const trimmedName = name.trim();
  const cost = HIRE_COSTS[role];
  if (trimmedName.length === 0 || state.cash < cost) {
    return null;
  }

  const spawn = findWalkableSpawnTile(state);
  if (spawn === null) {
    return null;
  }

  state.cash -= cost;
  const counters = getCounters(state);
  counters.tech += 1;
  const tech = createTech(`tech-${counters.tech}`, trimmedName, spawn.x, spawn.y, role);
  state.techs.push(tech);
  return tech;
}

export function toggleMachinePower(state: SimState, machineId: string): boolean {
  const machineIndex = state.machines.findIndex((m) => m.id === machineId);
  if (machineIndex === -1) return false;

  const machine = state.machines[machineIndex];
  if (machine.pendingRemoval || machine.pendingInstall) return false;
  const hasAssignedTech =
    machine.assignedTechId !== null ||
    state.tickets.some((t) => t.machineId === machineId && t.status === 'ASSIGNED');
  if (hasAssignedTech) return false;

  try {
    const nextMachine = togglePower(machine);
    state.machines[machineIndex] = nextMachine;
    if (nextMachine.state === 'POWERED_OFF') {
      state.tickets = state.tickets.filter(
        (t) => !(t.machineId === machineId && t.status === 'OPEN' && t.assignedTechId === null),
      );
    }
    return true;
  } catch {
    return false;
  }
}

export function prioritizeTicket(state: SimState, machineId: string): boolean {
  const ticket = state.tickets.find(
    (t) => t.machineId === machineId && t.status === 'OPEN' && t.assignedTechId === null,
  );
  if (!ticket || ticket.priorityBoost) return false;
  ticket.priorityBoost = true;
  return true;
}

export function getStatsSnapshot(state: SimState): WorldStatsSnapshot {
  let openTickets = 0;
  for (const ticket of state.tickets) {
    if (ticket.status !== 'RESOLVED') openTickets += 1;
  }

  let activeMachines = 0;
  let faultedMachines = 0;
  for (const machine of state.machines) {
    if (machine.state === 'IN_USE') {
      activeMachines += 1;
    } else if (
      machine.state === 'FAULTED' ||
      machine.state === 'DIAGNOSING' ||
      machine.state === 'AWAITING_PART' ||
      machine.state === 'AWAITING_INSPECTOR' ||
      machine.state === 'REPAIRING'
    ) {
      faultedMachines += 1;
    }
  }

  return {
    cash: state.cash, reputation: state.reputation, openTickets,
    activeMachines, faultedMachines, storedMachines: state.storedMachines.length, techCount: state.techs.length,
    inspectorStatus: state.inspector.status,
    inspectorTimerSec: state.inspector.status === 'SCHEDULED' ? state.inspector.etaSec : state.inspector.onSiteRemainingSec,
    inspectorVisitType: state.inspector.visitType,
  };
}
