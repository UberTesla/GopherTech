import type { CabinetFacing, CasinoRoom, CasinoRoomId, GridPos, SimState } from './types';
import { appendFloorLog } from './activityLog';
import { emitFloorEvent } from './floorActions';
import { findPath, isInBounds, manhattanDistance } from './pathfinding';
import {
  CASINO_ROOM_DEFS,
  ROOM_BLUEPRINT_REFUND_RATIO,
  getDefaultDoorForRoom,
  getRoom,
  getRoomDoorTile,
  getRoomExpansionCost,
  getRoomFacing,
  getRoomPerimeterDoorCandidates,
  getRoomTileCost,
} from './roomConfig';

export interface RoomFootprintValidation {
  readonly valid: boolean;
  readonly reason?: string;
  readonly blockedTiles: readonly GridPos[];
  readonly doorTile: GridPos;
  readonly facing: CabinetFacing;
}

const FACING_ORDER: readonly CabinetFacing[] = ['N', 'E', 'S', 'W'];

const DOOR_OFFSETS: Readonly<Record<CabinetFacing, GridPos>> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

export function ensureStarterBreakRoom(state: SimState): boolean {
  const rooms = state.rooms ?? [];
  if (rooms.some((r) => r.id === 'break_room')) return false;

  const { grid } = state;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      if (grid.tiles[y][x].type === 'break_room') {
        found = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!found) return false;

  const def = CASINO_ROOM_DEFS.break_room;
  const width = Math.min(grid.width - minX, Math.max(def.minWidth, maxX - minX + 1));
  const height = Math.min(grid.height - minY, Math.max(def.minHeight, maxY - minY + 1));
  const { doorTile, facing } = getDefaultDoorForRoom(
    { x: minX, y: minY, width, height },
    grid.width,
    grid.height,
  );
  if (!state.rooms) {
    state.rooms = [];
  }
  state.rooms.push({
    id: 'break_room',
    x: minX,
    y: minY,
    width,
    height,
    doorTile,
    facing,
    unlockedAtSec: 0,
  });
  return true;
}

function meetsMinSize(roomId: CasinoRoomId, width: number, height: number): boolean {
  const def = CASINO_ROOM_DEFS[roomId];
  return (
    (width >= def.minWidth && height >= def.minHeight) ||
    (width >= def.minHeight && height >= def.minWidth)
  );
}

function isTileInRoom(room: Pick<CasinoRoom, 'x' | 'y' | 'width' | 'height'>, pos: GridPos): boolean {
  return (
    pos.x >= room.x &&
    pos.x < room.x + room.width &&
    pos.y >= room.y &&
    pos.y < room.y + room.height
  );
}

function isExteriorTileClear(
  state: Pick<SimState, 'grid' | 'rooms'>,
  ext: GridPos,
  ignoreRoomId?: CasinoRoomId,
): boolean {
  if (!isInBounds(state.grid, ext)) return false;
  const tile = state.grid.tiles[ext.y][ext.x];
  if (tile.type === 'cabinet' || tile.type === 'parts_cage') return false;
  const occupiedByOtherRoom = (state.rooms ?? []).some(
    (r) => r.id !== ignoreRoomId && isTileInRoom(r, ext),
  );
  return !occupiedByOtherRoom;
}

export function validateRoomFootprint(
  state: Pick<SimState, 'grid' | 'rooms'>,
  roomId: CasinoRoomId,
  x: number,
  y: number,
  width: number,
  height: number,
  options?: { ignoreRoomId?: CasinoRoomId; facing?: CabinetFacing },
): RoomFootprintValidation {
  const def = CASINO_ROOM_DEFS[roomId];
  const rect = { x, y, width, height };
  const fallbackDoor = getDefaultDoorForRoom(rect, state.grid.width, state.grid.height, options?.facing);

  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return { valid: false, reason: 'Invalid room dimensions', blockedTiles: [], ...fallbackDoor };
  }

  if (!meetsMinSize(roomId, width, height)) {
    return {
      valid: false,
      reason: `${def.label} requires at least ${def.minWidth}×${def.minHeight}`,
      blockedTiles: [],
      ...fallbackDoor,
    };
  }

  const blockedTiles: GridPos[] = [];
  let outOfBounds = false;
  for (let dy = 0; dy < height; dy += 1) {
    for (let dx = 0; dx < width; dx += 1) {
      const tx = x + dx;
      const ty = y + dy;
      if (!isInBounds(state.grid, { x: tx, y: ty })) {
        outOfBounds = true;
        blockedTiles.push({ x: tx, y: ty });
        continue;
      }
      const tile = state.grid.tiles[ty][tx];
      const overlapsRoom = (state.rooms ?? []).some(
        (r) => r.id !== options?.ignoreRoomId && isTileInRoom(r, { x: tx, y: ty }),
      );
      if (
        tile.type === 'cabinet' ||
        tile.type === 'parts_cage' ||
        tile.type === 'entrance' ||
        overlapsRoom
      ) {
        blockedTiles.push({ x: tx, y: ty });
      }
    }
  }

  if (outOfBounds) {
    return {
      valid: false,
      reason: 'Room footprint extends outside the floor',
      blockedTiles,
      ...fallbackDoor,
    };
  }

  if (blockedTiles.length > 0) {
    return {
      valid: false,
      reason: 'Blocked by cabinet, parts cage, entrance, or another room',
      blockedTiles,
      ...fallbackDoor,
    };
  }

  // Pick a valid door whose exterior tile is walkable & unblocked
  const candidates = getRoomPerimeterDoorCandidates(rect);
  const cx = (state.grid.width - 1) / 2;
  const cy = (state.grid.height - 1) / 2;
  const sorted = [...candidates].sort((a, b) => {
    const aPref = options?.facing && a.side === options.facing ? -1000 : 0;
    const bPref = options?.facing && b.side === options.facing ? -1000 : 0;
    const aOut = DOOR_OFFSETS[a.side];
    const bOut = DOOR_OFFSETS[b.side];
    const aDist = Math.hypot(a.pos.x + aOut.x - cx, a.pos.y + aOut.y - cy);
    const bDist = Math.hypot(b.pos.x + bOut.x - cx, b.pos.y + bOut.y - cy);
    return aPref + aDist - (bPref + bDist);
  });

  const validDoor = sorted.find((c) => {
    const out = DOOR_OFFSETS[c.side];
    return isExteriorTileClear(state, { x: c.pos.x + out.x, y: c.pos.y + out.y }, options?.ignoreRoomId);
  });

  if (!validDoor) {
    return {
      valid: false,
      reason: 'No reachable exterior doorway tile available',
      blockedTiles: [],
      ...fallbackDoor,
    };
  }

  return {
    valid: true,
    blockedTiles: [],
    doorTile: { x: validDoor.pos.x, y: validDoor.pos.y },
    facing: validDoor.side,
  };
}

function findNearestWalkableRescueTile(state: SimState, origin: GridPos): GridPos {
  let best: GridPos = { x: Math.floor(state.grid.width / 2), y: Math.floor(state.grid.height / 2) };
  let bestDist = Infinity;
  for (let y = 0; y < state.grid.height; y += 1) {
    for (let x = 0; x < state.grid.width; x += 1) {
      const tile = state.grid.tiles[y][x];
      if (!tile.walkable || (tile.type !== 'floor' && tile.type !== 'break_room' && tile.type !== 'entrance')) {
        continue;
      }
      const d = manhattanDistance(origin, { x, y });
      if (d < bestDist) {
        bestDist = d;
        best = { x, y };
      }
    }
  }
  return best;
}

export function syncRoomWalkability(state: SimState): void {
  const { grid } = state;
  const rooms = state.rooms ?? [];

  // 1. Restore base walkability on floor / break_room tiles
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const tile = grid.tiles[y][x];
      if (tile.type === 'floor') {
        tile.walkable = true;
      } else if (tile.type === 'break_room') {
        tile.type = 'floor';
        tile.walkable = true;
      } else if (tile.type === 'entrance') {
        tile.walkable = true;
      }
    }
  }

  // 2. Apply room walkability: break_room is open walkable zone; other rooms have walls + doorway
  for (const room of rooms) {
    const door = getRoomDoorTile(room, grid.width, grid.height);
    if (room.id === 'break_room') {
      for (let dy = 0; dy < room.height; dy += 1) {
        for (let dx = 0; dx < room.width; dx += 1) {
          const tx = room.x + dx;
          const ty = room.y + dy;
          if (!isInBounds(grid, { x: tx, y: ty })) continue;
          const tile = grid.tiles[ty][tx];
          if (tile.type === 'floor' || tile.type === 'break_room') {
            tile.type = 'break_room';
            tile.walkable = true;
          }
        }
      }
      continue;
    }

    for (let dy = 0; dy < room.height; dy += 1) {
      for (let dx = 0; dx < room.width; dx += 1) {
        const tx = room.x + dx;
        const ty = room.y + dy;
        if (!isInBounds(grid, { x: tx, y: ty })) continue;
        const tile = grid.tiles[ty][tx];
        if (tile.type !== 'floor' && tile.type !== 'break_room') continue;
        const isDoor = tx === door.x && ty === door.y;
        const isInterior = dx > 0 && dx < room.width - 1 && dy > 0 && dy < room.height - 1;
        const isDoorEntry = Math.abs(tx - door.x) + Math.abs(ty - door.y) === 1;
        tile.walkable = isDoor || isInterior || isDoorEntry;
      }
    }
  }

  // 3. Rescue any tech or patron stranded on a newly non-walkable tile
  for (const tech of state.techs) {
    const tx = Math.round(tech.pos.x);
    const ty = Math.round(tech.pos.y);
    const tile = grid.tiles[ty]?.[tx];
    if (!tile || !tile.walkable) {
      const rescue = findNearestWalkableRescueTile(state, { x: tx, y: ty });
      tech.pos = { x: rescue.x, y: rescue.y };
      tech.path = [];
      if (tech.state === 'WALKING_TO_CABINET') tech.state = 'IDLE';
    }
  }
  for (const patron of state.patrons) {
    const px = Math.round(patron.x);
    const py = Math.round(patron.y);
    const tile = grid.tiles[py]?.[px];
    if (!tile || !tile.walkable) {
      const rescue = findNearestWalkableRescueTile(state, { x: px, y: py });
      patron.x = rescue.x;
      patron.y = rescue.y;
      patron.path = [];
    }
  }
}

export function repathRoomStaff(state: SimState, roomId: CasinoRoomId): void {
  if (roomId === 'break_room') {
    const breakRoom = getRoom(state, 'break_room');
    const door = breakRoom
      ? getRoomDoorTile(breakRoom, state.grid.width, state.grid.height)
      : null;
    for (const tech of state.techs) {
      if (tech.state !== 'RESTING') continue;
      if (!breakRoom || !door) {
        tech.path = [];
        tech.state = 'IDLE';
        if (tech.override?.kind === 'FORCE_REST') {
          tech.override = undefined;
        }
        continue;
      }
      const rounded = { x: Math.round(tech.pos.x), y: Math.round(tech.pos.y) };
      if (!isTileInRoom(breakRoom, rounded)) {
        tech.path = findPath(state.grid, rounded, door);
      }
    }
    return;
  }
  const role = CASINO_ROOM_DEFS[roomId].staffRole;
  if (!role) return;
  for (const tech of state.techs) {
    if (tech.role === role && tech.floorJob === null) {
      tech.path = [];
      if (tech.state === 'WALKING_TO_CABINET') {
        tech.state = 'IDLE';
      }
    }
  }
}

export function findRoomAtTile(
  state: Pick<SimState, 'rooms'>,
  pos: GridPos,
): CasinoRoom | undefined {
  return (state.rooms ?? []).find((r) => isTileInRoom(r, pos));
}

export function placeRoom(
  state: SimState,
  roomId: CasinoRoomId,
  x: number,
  y: number,
  width: number,
  height: number,
  options?: { facing?: CabinetFacing; free?: boolean },
): { ok: boolean; reason?: string } {
  const def = CASINO_ROOM_DEFS[roomId];
  if (getRoom(state, roomId) !== undefined) {
    return { ok: false, reason: `${def.label} is already unlocked` };
  }
  const validation = validateRoomFootprint(state, roomId, x, y, width, height, {
    facing: options?.facing,
  });
  if (!validation.valid) {
    return { ok: false, reason: validation.reason ?? 'Invalid room placement' };
  }

  const free = Boolean(options?.free || state.debugFreeRoomEdits);
  const cost = getRoomTileCost(roomId, width, height);
  if (!free && state.cash < cost) {
    return { ok: false, reason: `Needs $${cost.toLocaleString()} cash` };
  }
  if (!free) {
    state.cash -= cost;
  }

  const room: CasinoRoom = {
    id: roomId,
    x,
    y,
    width,
    height,
    doorTile: validation.doorTile,
    facing: validation.facing,
    unlockedAtSec: state.elapsedSec,
  };
  if (!state.rooms) {
    state.rooms = [];
  }
  state.rooms.push(room);
  syncRoomWalkability(state);
  repathRoomStaff(state, roomId);

  appendFloorLog(state, {
    category: 'system',
    tone: 'ok',
    action: 'ROOM UNLOCK',
    detail: `Placed ${def.label} ${width}×${height} at (${x},${y})${free ? ' (free)' : ` (-$${cost.toLocaleString()})`}`,
  });
  emitFloorEvent(state, validation.doorTile.x, validation.doorTile.y, `${def.shortLabel} OPEN`, 'repair');
  return { ok: true };
}

export function moveRoom(
  state: SimState,
  roomId: CasinoRoomId,
  x: number,
  y: number,
  options?: { width?: number; height?: number; facing?: CabinetFacing; free?: boolean },
): { ok: boolean; reason?: string } {
  const existing = getRoom(state, roomId);
  if (!existing) {
    return { ok: false, reason: 'Room is not unlocked' };
  }
  const width = options?.width ?? existing.width;
  const height = options?.height ?? existing.height;
  const validation = validateRoomFootprint(state, roomId, x, y, width, height, {
    ignoreRoomId: roomId,
    facing: options?.facing ?? existing.facing,
  });
  if (!validation.valid) {
    return { ok: false, reason: validation.reason ?? 'Cannot move room there' };
  }

  const free = Boolean(options?.free || state.debugFreeRoomEdits);
  const expandCost = getRoomExpansionCost(existing, width, height);
  if (!free && expandCost > 0 && state.cash < expandCost) {
    return { ok: false, reason: `Needs $${expandCost.toLocaleString()} for expansion` };
  }
  if (!free && expandCost > 0) {
    state.cash -= expandCost;
  }

  existing.x = x;
  existing.y = y;
  existing.width = width;
  existing.height = height;
  existing.doorTile = validation.doorTile;
  existing.facing = validation.facing;

  syncRoomWalkability(state);
  repathRoomStaff(state, roomId);
  emitFloorEvent(state, validation.doorTile.x, validation.doorTile.y, 'ROOM MOVED', 'repair');
  return { ok: true };
}

export function resizeRoom(
  state: SimState,
  roomId: CasinoRoomId,
  newWidth: number,
  newHeight: number,
  options?: { x?: number; y?: number; free?: boolean },
): { ok: boolean; reason?: string } {
  const existing = getRoom(state, roomId);
  if (!existing) {
    return { ok: false, reason: 'Room is not unlocked' };
  }
  const x = options?.x ?? existing.x;
  const y = options?.y ?? existing.y;
  const validation = validateRoomFootprint(state, roomId, x, y, newWidth, newHeight, {
    ignoreRoomId: roomId,
    facing: existing.facing,
  });
  if (!validation.valid) {
    return { ok: false, reason: validation.reason ?? 'Cannot resize room' };
  }

  const free = Boolean(options?.free || state.debugFreeRoomEdits);
  const cost = getRoomExpansionCost(existing, newWidth, newHeight);
  if (!free && cost > 0 && state.cash < cost) {
    return { ok: false, reason: `Needs $${cost.toLocaleString()} to expand room` };
  }
  if (!free && cost > 0) {
    state.cash -= cost;
  }

  existing.x = x;
  existing.y = y;
  existing.width = newWidth;
  existing.height = newHeight;
  existing.doorTile = validation.doorTile;
  existing.facing = validation.facing;

  syncRoomWalkability(state);
  repathRoomStaff(state, roomId);
  emitFloorEvent(state, validation.doorTile.x, validation.doorTile.y, `${newWidth}×${newHeight}`, 'repair');
  return { ok: true };
}

export function rotateRoomDoor(
  state: SimState,
  roomId: CasinoRoomId,
  targetTile?: GridPos,
): { ok: boolean; reason?: string; doorTile?: GridPos; facing?: CabinetFacing } {
  const existing = getRoom(state, roomId);
  if (!existing) {
    return { ok: false, reason: 'Room is not unlocked' };
  }
  const candidates = getRoomPerimeterDoorCandidates(existing);

  if (targetTile) {
    const hit = candidates.find((c) => c.pos.x === targetTile.x && c.pos.y === targetTile.y);
    if (!hit) {
      return { ok: false, reason: 'Pick a non-corner edge tile on the room perimeter' };
    }
    const out = DOOR_OFFSETS[hit.side];
    if (!isExteriorTileClear(state, { x: hit.pos.x + out.x, y: hit.pos.y + out.y }, roomId)) {
      return { ok: false, reason: 'Exterior doorway tile is blocked' };
    }
    existing.doorTile = { x: hit.pos.x, y: hit.pos.y };
    existing.facing = hit.side;
    syncRoomWalkability(state);
    repathRoomStaff(state, roomId);
    emitFloorEvent(state, hit.pos.x, hit.pos.y, `DOOR ${hit.side}`, 'repair');
    return { ok: true, doorTile: existing.doorTile, facing: existing.facing };
  }

  const currentFacing = getRoomFacing(existing, state.grid.width, state.grid.height);
  const startIdx = FACING_ORDER.indexOf(currentFacing);
  for (let step = 1; step <= 4; step += 1) {
    const side = FACING_ORDER[(startIdx + step) % 4];
    const sideMatches = candidates.filter((c) => c.side === side);
    for (const cand of sideMatches) {
      const out = DOOR_OFFSETS[cand.side];
      if (isExteriorTileClear(state, { x: cand.pos.x + out.x, y: cand.pos.y + out.y }, roomId)) {
        existing.doorTile = { x: cand.pos.x, y: cand.pos.y };
        existing.facing = cand.side;
        syncRoomWalkability(state);
        repathRoomStaff(state, roomId);
        emitFloorEvent(state, cand.pos.x, cand.pos.y, `DOOR ${cand.side}`, 'repair');
        return { ok: true, doorTile: existing.doorTile, facing: existing.facing };
      }
    }
  }
  return { ok: false, reason: 'No other reachable doorway side' };
}

export function returnRoomToBlueprint(
  state: SimState,
  roomId: CasinoRoomId,
): { ok: boolean; refund: number; reason?: string } {
  const rooms = state.rooms;
  if (!rooms) return { ok: false, refund: 0, reason: 'Room is not unlocked' };
  const idx = rooms.findIndex((r) => r.id === roomId);
  if (idx === -1) return { ok: false, refund: 0, reason: 'Room is not unlocked' };

  const [removed] = rooms.splice(idx, 1);
  const refund = Math.round(
    getRoomTileCost(removed.id, removed.width, removed.height) * ROOM_BLUEPRINT_REFUND_RATIO,
  );
  state.cash += refund;
  syncRoomWalkability(state);
  repathRoomStaff(state, roomId);

  const def = CASINO_ROOM_DEFS[roomId];
  appendFloorLog(state, {
    category: 'system',
    tone: 'warn',
    action: 'ROOM STORED',
    detail: `Returned ${def.label} to blueprint (+$${refund.toLocaleString()})`,
  });
  emitFloorEvent(state, removed.x, removed.y, `BLUEPRINT +$${refund}`, 'warn');
  return { ok: true, refund };
}
