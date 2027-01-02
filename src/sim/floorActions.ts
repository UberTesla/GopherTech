import type { CabinetFacing, Machine, SimEventKind, SimState, SlotTech } from './types';
import { isHighLimitMachine } from './cabinetConfig';
import { findCabinetInteractionTile } from './cabinets';
import { releaseTechAssignments } from './overrides';
import { findPath, isInBounds, manhattanDistance } from './pathfinding';
import { sendPatronLeaving } from './patron';
import { isPolicyEffective } from './policyConfig';
import { getTaskPriority } from './priorities';
import { getTechTier } from './progression';
import { isSupportRole } from './roomConfig';
import { isTechOnDuty } from './shiftConfig';
import { allocateAssetId, computeFloorLocation, recordCabinetMoveLog } from './world/assetLocations';

const MAX_FLOOR_EVENTS = 40;

function canRelocateMachine(state: SimState, machine: Machine): boolean {
  const allowedState =
    machine.state === 'IDLE' || machine.state === 'IN_USE' || machine.state === 'POWERED_OFF';
  if (!allowedState || machine.assignedTechId !== null || machine.pendingRemoval || machine.pendingInstall) {
    return false;
  }
  return !state.tickets.some((t) => t.machineId === machine.id && t.status === 'ASSIGNED');
}

function isFloorTileFree(state: SimState, x: number, y: number): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !isInBounds(state.grid, { x, y })) {
    return false;
  }
  const tile = state.grid.tiles[y][x];
  if (tile.type !== 'floor' || tile.entityId !== null) return false;
  if (state.techs.some((t) => Math.round(t.pos.x) === x && Math.round(t.pos.y) === y)) return false;
  return !state.patrons.some((p) => Math.round(p.x) === x && Math.round(p.y) === y);
}

export function emitFloorEvent(
  state: SimState,
  x: number,
  y: number,
  text: string,
  kind: SimEventKind,
): void {
  state.events.push({
    id: `floor-${Math.round(state.elapsedSec * 100)}-${state.events.length}`,
    x, y, text, kind,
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
  facing?: CabinetFacing,
): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return false;
  const machine = state.machines[idx];
  const isSameSpot = machine.pos.x === targetX && machine.pos.y === targetY;
  if (machine.pendingRemoval || machine.pendingInstall) {
    return false;
  }
  if (!isSameSpot && !isFloorTileFree(state, targetX, targetY)) {
    return false;
  }

  for (const patron of state.patrons) {
    if (patron.targetMachineId === machineId && patron.state !== 'LEAVING') {
      sendPatronLeaving(patron, state.grid);
    }
  }

  const ticketIds = new Set(
    state.tickets.filter((t) => t.machineId === machineId && t.status !== 'RESOLVED').map((t) => t.id),
  );
  for (const tech of state.techs) {
    const workingTicket = tech.assignedTicketId !== null && ticketIds.has(tech.assignedTicketId);
    const workingJob = tech.floorJob?.machineId === machineId;
    const overriddenHere =
      tech.override?.kind === 'ASSIGN_MACHINE' && tech.override.targetMachineId === machineId;
    if (workingTicket || workingJob || overriddenHere || machine.assignedTechId === tech.id) {
      releaseTechAssignments(state, tech);
      tech.state = 'IDLE';
    }
  }

  for (const ticket of state.tickets) {
    if (ticket.machineId === machineId && ticket.status !== 'RESOLVED') {
      ticket.status = 'OPEN';
      ticket.assignedTechId = null;
      ticket.needsEscalation = false;
    }
  }

  const { x: oldX, y: oldY } = machine.pos;
  const assetId = machine.assetId ?? allocateAssetId(state);
  const fromLocation = machine.floorLocation ?? computeFloorLocation(machine.pos, state.grid);
  const toLocation = computeFloorLocation({ x: targetX, y: targetY }, state.grid);
  state.grid.tiles[oldY][oldX] = { x: oldX, y: oldY, type: 'floor', walkable: true, entityId: null };
  state.machines[idx] = {
    ...machine,
    assetId,
    floorLocation: fromLocation,
    movePending: true,
    pendingFloorLocation: toLocation,
    pos: { x: targetX, y: targetY },
    ...(facing !== undefined ? { facing } : {}),
    state: 'POWERED_OFF',
    oosReason: undefined,
    oosDetail: undefined,
    pendingInstall: true,
    pendingRemoval: false,
    needsCoinTest: false,
    coinTestQueued: false,
    coinTestReason: 'MOVE',
    patronId: null,
    assignedTechId: null,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
  };
  recordCabinetMoveLog(state, {
    assetId,
    machineId: machine.id,
    fromLocation,
    toLocation,
    status: 'pending',
  });
  state.grid.tiles[targetY][targetX] = { x: targetX, y: targetY, type: 'cabinet', walkable: false, entityId: machine.id };
  emitFloorEvent(state, targetX, targetY, 'INSTALL QUEUED', 'warn');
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
    pendingInstall: false,
    needsCoinTest: false,
    coinTestQueued: false,
    coinTestReason: undefined,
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
  state.grid.tiles[y][x] = { x, y, type: 'floor', walkable: true, entityId: null };
  state.storedMachines.push({
    ...machine, state: 'POWERED_OFF', pendingRemoval: false, pendingInstall: false,
    needsCoinTest: false, coinTestQueued: false, coinTestReason: undefined,
    patronId: null, assignedTechId: null, faultRollElapsedSec: 0, frustrationSec: 0,
  });
  emitFloorEvent(state, x, y, 'STORED', 'warn');
  return true;
}

export function completeMachineInstall(state: SimState, machineId: string): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId && m.pendingInstall);
  if (idx === -1) return false;

  const machine = state.machines[idx];
  const nextState =
    machine.missingPart !== undefined
      ? 'PARTS_DONOR'
      : machine.activeFaultId !== null
        ? 'FAULTED'
        : 'IDLE';
  state.machines[idx] = {
    ...machine, state: nextState, pendingInstall: false, pendingRemoval: false,
    needsCoinTest: true,
    coinTestQueued: false,
    coinTestReason: machine.coinTestReason ?? 'INSTALL',
    coinTestOrigin: machine.coinTestOrigin ?? 'manual',
    patronId: null, assignedTechId: null, faultRollElapsedSec: 0, frustrationSec: 0,
  };
  emitFloorEvent(state, machine.pos.x, machine.pos.y, 'INSTALLED', 'repair');
  return true;
}

export function deployStoredMachine(
  state: SimState,
  machineId: string,
  targetX: number,
  targetY: number,
  facing?: CabinetFacing,
): boolean {
  const idx = state.storedMachines.findIndex((m) => m.id === machineId);
  if (idx === -1 || !isFloorTileFree(state, targetX, targetY)) return false;

  const [stored] = state.storedMachines.splice(idx, 1);
  const assetId = stored.assetId ?? allocateAssetId(state);
  const fromLocation = 'STORAGE';
  const toLocation = computeFloorLocation({ x: targetX, y: targetY }, state.grid);
  const deployed: Machine = {
    ...stored,
    assetId,
    floorLocation: fromLocation,
    movePending: true,
    pendingFloorLocation: toLocation,
    pos: { x: targetX, y: targetY },
    ...(facing !== undefined ? { facing } : {}),
    state: 'POWERED_OFF',
    pendingInstall: true,
    pendingRemoval: false,
    needsCoinTest: false,
    coinTestQueued: false,
    coinTestReason: 'INSTALL',
    patronId: null,
    assignedTechId: null,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
  };
  recordCabinetMoveLog(state, {
    assetId,
    machineId: deployed.id,
    fromLocation,
    toLocation,
    status: 'pending',
  });
  state.machines.push(deployed);
  state.grid.tiles[targetY][targetX] = { x: targetX, y: targetY, type: 'cabinet', walkable: false, entityId: deployed.id };
  emitFloorEvent(state, targetX, targetY, 'INSTALL QUEUED', 'warn');
  return true;
}

export function claimNextHandPayJob(tech: SlotTech, state: SimState): boolean {
  if (!isTechOnDuty(state, tech) || tech.role === 'bench_tech' || isSupportRole(tech.role)) return false;
  const techTile = { x: Math.round(tech.pos.x), y: Math.round(tech.pos.y) };
  const hlPrio = isPolicyEffective(state, 'highLimitPriority');
  const candidates = state.machines
    .filter(
      (m) =>
        m.state === 'JACKPOT_LOCKUP' &&
        !m.needsPayout &&
        m.assignedTechId === null &&
        !m.pendingInstall &&
        !m.pendingRemoval,
    )
    .sort((a, b) => {
      if (hlPrio) {
        const hlDiff =
          (isHighLimitMachine(b) ? 1 : 0) -
          (isHighLimitMachine(a) ? 1 : 0);
        if (hlDiff !== 0) return hlDiff;
      }
      return manhattanDistance(techTile, a.pos) - manhattanDistance(techTile, b.pos);
    });

  for (const m of candidates) {
    const adj = findCabinetInteractionTile(state.grid, techTile, m);
    if (adj === null) continue;
    const path = findPath(state.grid, techTile, adj);
    if (path.length === 0 && (techTile.x !== adj.x || techTile.y !== adj.y)) continue;

    m.assignedTechId = tech.id;
    tech.floorJob = { machineId: m.id, kind: 'hand_pay' };
    tech.path = path;
    tech.actionRemainingSec = 0;
    tech.state = 'WALKING_TO_CABINET';
    return true;
  }
  return false;
}

export function claimNextCoinTestJob(tech: SlotTech, state: SimState): boolean {
  if (tech.role === 'attendant' || isSupportRole(tech.role) || !isTechOnDuty(state, tech)) return false;
  const isSenior =
    tech.role === 'lead_tech' || (tech.role === 'green_tech' && getTechTier(tech) === 'II');
  const techTile = { x: Math.round(tech.pos.x), y: Math.round(tech.pos.y) };
  const candidates = state.machines
    .filter(
      (m) =>
        m.assignedTechId === null &&
        m.needsCoinTest === true &&
        m.coinTestQueued === true &&
        (!m.requiresSeniorCoinTest || isSenior) &&
        !m.pendingInstall &&
        !m.pendingRemoval &&
        (m.state === 'IDLE' || m.state === 'OUT_OF_SERVICE'),
    )
    .sort((a, b) => manhattanDistance(techTile, a.pos) - manhattanDistance(techTile, b.pos));

  for (const m of candidates) {
    const adj = findCabinetInteractionTile(state.grid, techTile, m);
    if (adj === null) continue;
    const path = findPath(state.grid, techTile, adj);
    if (path.length === 0 && (techTile.x !== adj.x || techTile.y !== adj.y)) continue;

    m.assignedTechId = tech.id;
    tech.floorJob = { machineId: m.id, kind: 'coin_test' };
    tech.path = path;
    tech.actionRemainingSec = 0;
    tech.state = 'WALKING_TO_CABINET';
    return true;
  }
  return false;
}

export function claimNextFloorJob(tech: SlotTech, state: SimState): boolean {
  if (tech.role === 'attendant' || isSupportRole(tech.role) || !isTechOnDuty(state, tech) || getTaskPriority(tech, 'INSTALLS') <= 0) return false;
  const isSenior =
    tech.role === 'lead_tech' || (tech.role === 'green_tech' && getTechTier(tech) === 'II');
  const unpairedTraineeBlocked =
    isPolicyEffective(state, 'autoPairTrainees') &&
    tech.role === 'green_tech' &&
    (getTechTier(tech) === '0' || (tech.shadowRequiredRemaining ?? 0) > 0) &&
    !tech.pairedWithTechId;
  const techTile = { x: Math.round(tech.pos.x), y: Math.round(tech.pos.y) };
  const candidates = state.machines
    .filter((m) => {
      if (m.assignedTechId !== null) return false;
      if (m.pendingRemoval || m.pendingInstall) return true;
      if (
        m.needsCoinTest === true &&
        m.coinTestQueued === true &&
        (!m.requiresSeniorCoinTest || isSenior) &&
        !unpairedTraineeBlocked &&
        (m.state === 'IDLE' || m.state === 'OUT_OF_SERVICE')
      ) {
        return true;
      }
      return (
        m.state === 'PARTS_DONOR' &&
        m.missingPart !== undefined &&
        state.partsInventory[m.missingPart].good > 0
      );
    })
    .sort((a, b) => manhattanDistance(techTile, a.pos) - manhattanDistance(techTile, b.pos));

  for (const m of candidates) {
    const adj = findCabinetInteractionTile(state.grid, techTile, m);
    if (adj === null) continue;
    const path = findPath(state.grid, techTile, adj);
    if (path.length === 0 && (techTile.x !== adj.x || techTile.y !== adj.y)) continue;

    m.assignedTechId = tech.id;
    const kind = m.pendingRemoval
      ? 'remove'
      : m.pendingInstall
        ? 'install'
        : m.needsCoinTest && m.coinTestQueued
          ? 'coin_test'
          : 'restore_donor';
    tech.floorJob = { machineId: m.id, kind };
    tech.path = path;
    tech.actionRemainingSec = 0;
    tech.state = 'WALKING_TO_CABINET';
    return true;
  }
  return false;
}
