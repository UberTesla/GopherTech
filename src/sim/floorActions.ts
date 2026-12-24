import type { Machine, SimEventKind, SimState } from './types';
import { isInBounds } from './pathfinding';

const MAX_FLOOR_EVENTS = 40;

function canRelocateMachine(state: SimState, machine: Machine): boolean {
  const allowedState =
    machine.state === 'IDLE' || machine.state === 'IN_USE' || machine.state === 'POWERED_OFF';
  if (!allowedState || machine.assignedTechId !== null || machine.pendingRemoval) {
    return false;
  }
  return !state.tickets.some((t) => t.machineId === machine.id && t.status === 'ASSIGNED');
}

function isFloorTileFree(state: SimState, x: number, y: number): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !isInBounds(state.grid, { x, y })) {
    return false;
  }
  const tile = state.grid.tiles[y][x];
  if (tile.type !== 'floor' || tile.entityId !== null) {
    return false;
  }
  const hasTech = state.techs.some(
    (tech) => Math.round(tech.pos.x) === x && Math.round(tech.pos.y) === y,
  );
  if (hasTech) return false;
  const hasPatron = state.patrons.some(
    (patron) => Math.round(patron.x) === x && Math.round(patron.y) === y,
  );
  return !hasPatron;
}

function emitFloorEvent(
  state: SimState,
  x: number,
  y: number,
  text: string,
  kind: SimEventKind,
): void {
  state.events.push({
    id: `floor-${Math.round(state.elapsedSec * 100)}-${state.events.length}`,
    x,
    y,
    text,
    kind,
  });
  if (state.events.length > MAX_FLOOR_EVENTS) {
    state.events.splice(0, state.events.length - MAX_FLOOR_EVENTS);
  }
}

export function moveMachine(
  state: SimState,
  machineId: string,
  targetX: number,
  targetY: number,
): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return false;

  const machine = state.machines[idx];
  if (machine.pos.x === targetX && machine.pos.y === targetY) return false;
  if (!canRelocateMachine(state, machine) || !isFloorTileFree(state, targetX, targetY)) {
    return false;
  }

  const oldX = machine.pos.x;
  const oldY = machine.pos.y;
  state.grid.tiles[oldY][oldX] = {
    x: oldX,
    y: oldY,
    type: 'floor',
    walkable: true,
    entityId: null,
  };

  state.machines[idx] = {
    ...machine,
    pos: { x: targetX, y: targetY },
    state: machine.state === 'IN_USE' ? 'IDLE' : machine.state,
    patronId: null,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
  };

  state.grid.tiles[targetY][targetX] = {
    x: targetX,
    y: targetY,
    type: 'cabinet',
    walkable: false,
    entityId: machine.id,
  };

  emitFloorEvent(state, targetX, targetY, 'MOVED', 'repair');
  return true;
}

export function storeMachine(state: SimState, machineId: string): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return false;

  const machine = state.machines[idx];
  if (!canRelocateMachine(state, machine)) return false;

  state.machines[idx] = {
    ...machine,
    state: 'POWERED_OFF',
    pendingRemoval: true,
    patronId: null,
    assignedTechId: null,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
  };

  state.tickets = state.tickets.filter(
    (t) => !(t.machineId === machineId && t.status === 'OPEN' && t.assignedTechId === null),
  );

  emitFloorEvent(state, machine.pos.x, machine.pos.y, 'OUT OF SERVICE', 'warn');
  return true;
}

export function completeMachineRemoval(state: SimState, machineId: string): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId && m.pendingRemoval);
  if (idx === -1) return false;

  const [machine] = state.machines.splice(idx, 1);
  const { x, y } = machine.pos;
  state.grid.tiles[y][x] = {
    x,
    y,
    type: 'floor',
    walkable: true,
    entityId: null,
  };

  state.storedMachines.push({
    ...machine,
    state: 'POWERED_OFF',
    pendingRemoval: false,
    patronId: null,
    assignedTechId: null,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
  });

  emitFloorEvent(state, x, y, 'STORED', 'warn');
  return true;
}

export function deployStoredMachine(
  state: SimState,
  machineId: string,
  targetX: number,
  targetY: number,
): boolean {
  const idx = state.storedMachines.findIndex((m) => m.id === machineId);
  if (idx === -1 || !isFloorTileFree(state, targetX, targetY)) {
    return false;
  }

  const [stored] = state.storedMachines.splice(idx, 1);
  const deployed: Machine = {
    ...stored,
    pos: { x: targetX, y: targetY },
    state: 'IDLE',
    pendingRemoval: false,
    patronId: null,
    assignedTechId: null,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
  };
  state.machines.push(deployed);
  state.grid.tiles[targetY][targetX] = {
    x: targetX,
    y: targetY,
    type: 'cabinet',
    walkable: false,
    entityId: deployed.id,
  };

  emitFloorEvent(state, targetX, targetY, 'DEPLOYED', 'repair');
  return true;
}
