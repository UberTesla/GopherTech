import type { CabinetFacing, CasinoRoom, GridPos } from '../sim/types';
import { getRoomDoorTile, getRoomFacing } from '../sim/roomConfig';

export type RoomWallKind = 'back' | 'front';

export interface RoomWallSegment {
  readonly x: number;
  readonly y: number;
  readonly side: CabinetFacing;
  readonly kind: RoomWallKind;
}

/**
 * Pure helper converting any freeform CasinoRoom into cutaway wall segments.
 * - North & West outer edges -> 'back' (full-height shaded walls)
 * - South & East outer edges -> 'front' (low half-height cutaway walls)
 * - Omits the wall segment matching doorTile on its facing side.
 */
export function buildRoomWallSegments(
  room: Pick<CasinoRoom, 'x' | 'y' | 'width' | 'height' | 'doorTile' | 'facing'>,
  gridWidth = 16,
  gridHeight = 12,
): RoomWallSegment[] {
  const door = getRoomDoorTile(room, gridWidth, gridHeight);
  const facing = getRoomFacing(room, gridWidth, gridHeight);
  const segments: RoomWallSegment[] = [];

  for (let dx = 0; dx < room.width; dx += 1) {
    const tx = room.x + dx;
    // North edge (back wall)
    if (!(tx === door.x && room.y === door.y && facing === 'N')) {
      segments.push({ x: tx, y: room.y, side: 'N', kind: 'back' });
    }
    // South edge (front cutaway)
    const southY = room.y + room.height - 1;
    if (!(tx === door.x && southY === door.y && facing === 'S')) {
      segments.push({ x: tx, y: southY, side: 'S', kind: 'front' });
    }
  }

  for (let dy = 0; dy < room.height; dy += 1) {
    const ty = room.y + dy;
    // West edge (back wall)
    if (!(room.x === door.x && ty === door.y && facing === 'W')) {
      segments.push({ x: room.x, y: ty, side: 'W', kind: 'back' });
    }
    // East edge (front cutaway)
    const eastX = room.x + room.width - 1;
    if (!(eastX === door.x && ty === door.y && facing === 'E')) {
      segments.push({ x: eastX, y: ty, side: 'E', kind: 'front' });
    }
  }

  return segments;
}

/**
 * Selects safe interior tiles inside room bounds for decorative props,
 * never occupying doorTile or clipping outside the room.
 */
export function getRoomPropTiles(
  room: Pick<CasinoRoom, 'x' | 'y' | 'width' | 'height' | 'doorTile' | 'facing'>,
  gridWidth = 16,
  gridHeight = 12,
): GridPos[] {
  const door = getRoomDoorTile(room, gridWidth, gridHeight);
  const candidates: GridPos[] = [
    { x: room.x, y: room.y },
    { x: room.x + room.width - 1, y: room.y },
    { x: room.x, y: room.y + room.height - 1 },
  ];
  const safe: GridPos[] = [];
  const seen = new Set<string>();
  for (const p of candidates) {
    const key = `${p.x},${p.y}`;
    if (seen.has(key)) continue;
    if (p.x === door.x && p.y === door.y) continue;
    if (p.x < room.x || p.x >= room.x + room.width || p.y < room.y || p.y >= room.y + room.height) {
      continue;
    }
    seen.add(key);
    safe.push(p);
    if (safe.length >= 2) break;
  }
  return safe;
}
