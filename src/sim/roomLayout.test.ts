import { describe, expect, it } from 'vitest';
import { findPath, isWalkableTile } from './pathfinding';
import {
  CASINO_ROOM_DEFS,
  ROOM_BLUEPRINT_REFUND_RATIO,
  createDefaultWorld,
  ensureStarterBreakRoom,
  findRoomAtTile,
  getRoom,
  getRoomDoorOutsideTile,
  getRoomDoorTile,
  getRoomExpansionCost,
  getRoomPerimeterDoorCandidates,
  getRoomTileCost,
  hireTech,
  moveRoom,
  placeRoom,
  resizeRoom,
  returnRoomToBlueprint,
  rotateRoomDoor,
  validateRoomFootprint,
} from './world';

describe('Task 37: Freeform Casino Room Placement, Resizing & Relocation', () => {
  it('enforces minimum dimensions, bounds, and overlap rejection with blockedTiles', () => {
    const state = createDefaultWorld();
    state.cash = 50000;

    // Below minimum size for main_cage (3x3)
    const tooSmall = validateRoomFootprint(state, 'main_cage', 6, 0, 2, 2);
    expect(tooSmall.valid).toBe(false);
    expect(placeRoom(state, 'main_cage', 6, 0, 2, 2).ok).toBe(false);

    // Out of bounds
    const oob = validateRoomFootprint(state, 'players_club_desk', 15, 11, 2, 2);
    expect(oob.valid).toBe(false);
    expect(oob.blockedTiles.length).toBeGreaterThan(0);

    // Overlapping starter cabinets at (4..7, 5)
    const cabConflict = validateRoomFootprint(state, 'players_club_desk', 4, 4, 2, 2);
    expect(cabConflict.valid).toBe(false);
    expect(cabConflict.blockedTiles.some((p) => p.x === 4 && p.y === 5)).toBe(true);

    // Valid central island room placement
    const ok = placeRoom(state, 'players_club_desk', 9, 6, 2, 2);
    expect(ok.ok).toBe(true);
    expect(findRoomAtTile(state, { x: 9, y: 6 })?.id).toBe('players_club_desk');

    // Overlapping an existing room is rejected
    const roomConflict = validateRoomFootprint(state, 'restrooms', 10, 6, 2, 2);
    expect(roomConflict.valid).toBe(false);
    expect(roomConflict.blockedTiles.some((p) => p.x === 10 && p.y === 6)).toBe(true);
  });

  it('supports central island rooms with doorway pathing and wall walkability', () => {
    const state = createDefaultWorld();
    state.cash = 50000;
    expect(placeRoom(state, 'main_cage', 9, 4, 3, 3).ok).toBe(true);
    const room = getRoom(state, 'main_cage')!;
    const door = getRoomDoorTile(room, state.grid.width, state.grid.height);
    const out = getRoomDoorOutsideTile(room, state.grid.width, state.grid.height);

    expect(isWalkableTile(state.grid, door)).toBe(true);
    expect(isWalkableTile(state.grid, out)).toBe(true);
    // Interior center tile of 3x3 room is walkable
    expect(isWalkableTile(state.grid, { x: 10, y: 5 })).toBe(true);
    // Non-door corner wall tile blocks pathing
    expect(isWalkableTile(state.grid, { x: 11, y: 4 })).toBe(false);

    // A* routes cleanly from outside entrance to room doorway
    const path = findPath(state.grid, { x: 7, y: 11 }, door);
    expect(path.length).toBeGreaterThan(0);
    expect(path.at(-1)).toEqual(door);
  });

  it('relocates and resizes rooms, charges expansion cost (unless free bypass), and preserves staff', () => {
    const state = createDefaultWorld();
    state.cash = 50000;
    expect(placeRoom(state, 'main_cage', 6, 0, 3, 3).ok).toBe(true);
    const cashier = hireTech(state, 'Morgan Sato', 'cage_cashier')!;
    cashier.path = [{ x: 6, y: 0 }, { x: 7, y: 1 }];
    cashier.state = 'WALKING_TO_CABINET';

    // Resize 3x3 -> 4x3 charges 1 extra tile
    const room = getRoom(state, 'main_cage')!;
    const expectedExpandCost = getRoomExpansionCost(room, 4, 3);
    expect(expectedExpandCost).toBe(CASINO_ROOM_DEFS.main_cage.tileCost * 3);
    const cashBeforeResize = state.cash;
    expect(resizeRoom(state, 'main_cage', 4, 3).ok).toBe(true);
    expect(state.cash).toBe(cashBeforeResize - expectedExpandCost);
    expect(room.width).toBe(4);
    expect(cashier.path).toEqual([]);
    expect(cashier.state).toBe('IDLE');

    // Debug free edits bypass expansion cost
    state.debugFreeRoomEdits = true;
    const cashBeforeFree = state.cash;
    expect(resizeRoom(state, 'main_cage', 4, 4).ok).toBe(true);
    expect(state.cash).toBe(cashBeforeFree);
    state.debugFreeRoomEdits = false;

    // Relocate cleanly updates walkability and keeps cashier intact
    expect(moveRoom(state, 'main_cage', 10, 0, { width: 3, height: 3 }).ok).toBe(true);
    expect(getRoom(state, 'main_cage')?.x).toBe(10);
    expect(isWalkableTile(state.grid, { x: 6, y: 0 })).toBe(true);
    expect(state.techs.some((t) => t.id === cashier.id)).toBe(true);
  });

  it('rotates doorTile along valid perimeter edges and keeps it reachable', () => {
    const state = createDefaultWorld();
    state.cash = 50000;
    expect(placeRoom(state, 'service_bar', 9, 4, 3, 2).ok).toBe(true);
    const room = getRoom(state, 'service_bar')!;
    const candidates = getRoomPerimeterDoorCandidates(room);
    const rotated = rotateRoomDoor(state, 'service_bar');
    expect(rotated.ok).toBe(true);
    expect(candidates.some((c) => c.pos.x === rotated.doorTile?.x && c.pos.y === rotated.doorTile?.y)).toBe(true);
    expect(isWalkableTile(state.grid, rotated.doorTile!)).toBe(true);
    expect(isWalkableTile(state.grid, getRoomDoorOutsideTile(room, state.grid.width, state.grid.height))).toBe(true);
  });

  it('returns a room to blueprint with 50% refund and restores walkability', () => {
    const state = createDefaultWorld();
    state.cash = 50000;
    expect(placeRoom(state, 'restrooms', 12, 9, 2, 2).ok).toBe(true);
    const expectedRefund = Math.round(getRoomTileCost('restrooms', 2, 2) * ROOM_BLUEPRINT_REFUND_RATIO);
    const before = state.cash;
    const res = returnRoomToBlueprint(state, 'restrooms');
    expect(res.ok).toBe(true);
    expect(res.refund).toBe(expectedRefund);
    expect(state.cash).toBe(before + expectedRefund);
    expect(getRoom(state, 'restrooms')).toBeUndefined();
    expect(isWalkableTile(state.grid, { x: 12, y: 9 })).toBe(true);
  });

  it('treats starter break_room as movable/removable and migrates legacy saves', () => {
    const state = createDefaultWorld();
    expect(getRoom(state, 'break_room')).toMatchObject({ id: 'break_room', x: 1, y: 1, width: 3, height: 2 });
    expect(findRoomAtTile(state, { x: 1, y: 1 })?.id).toBe('break_room');

    const restingTech = state.techs[0];
    restingTech.pos = { x: 2, y: 1 };
    restingTech.state = 'RESTING';
    restingTech.path = [];

    // Move break room across the floor
    expect(moveRoom(state, 'break_room', 10, 8).ok).toBe(true);
    expect(state.grid.tiles[1][1].type).toBe('floor');
    expect(state.grid.tiles[8][10].type).toBe('break_room');
    expect(restingTech.path.length).toBeGreaterThan(0);

    // Return break room to blueprint clears all break_room tiles
    expect(returnRoomToBlueprint(state, 'break_room').ok).toBe(true);
    expect(getRoom(state, 'break_room')).toBeUndefined();
    expect(state.grid.tiles[8][10].type).toBe('floor');
    expect(restingTech.state).toBe('IDLE');
    expect(restingTech.path).toEqual([]);

    // Legacy migration: rooms missing while break_room tiles exist on grid
    const legacy = createDefaultWorld();
    delete legacy.rooms;
    expect(ensureStarterBreakRoom(legacy)).toBe(true);
    expect(getRoom(legacy, 'break_room')).toMatchObject({ id: 'break_room', x: 1, y: 1, width: 3, height: 2 });
    expect(ensureStarterBreakRoom(legacy)).toBe(false);
  });
});
