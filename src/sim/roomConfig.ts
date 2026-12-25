import type { CabinetFacing, CasinoRoom, CasinoRoomId, GridPos, SimState, SlotTech, StaffRole } from './types';
import { isTechOnDuty } from './shiftConfig';

export const CASINO_ROOM_IDS: readonly CasinoRoomId[] = [
  'main_cage',
  'service_bar',
  'players_club_desk',
  'break_room',
  'restrooms',
];

export const SUPPORT_ROLES: readonly StaffRole[] = [
  'cage_cashier',
  'cocktail_server',
  'club_host',
];

export function isSupportRole(role: StaffRole): boolean {
  return role === 'cage_cashier' || role === 'cocktail_server' || role === 'club_host';
}

export const ROOM_BLUEPRINT_REFUND_RATIO = 0.5;

export interface CasinoRoomDef {
  readonly id: CasinoRoomId;
  readonly label: string;
  readonly shortLabel: string;
  readonly cost: number;
  readonly tileCost: number;
  readonly defaultX: number;
  readonly defaultY: number;
  readonly width: number;
  readonly height: number;
  readonly minWidth: number;
  readonly minHeight: number;
  readonly staffRole: StaffRole | null;
  readonly summary: string;
}

export const CASINO_ROOM_DEFS: Readonly<Record<CasinoRoomId, CasinoRoomDef>> = {
  main_cage: {
    id: 'main_cage',
    label: 'Main Cage',
    shortLabel: 'MAIN CAGE',
    cost: 2200,
    tileCost: 220,
    defaultX: 6,
    defaultY: 0,
    width: 3,
    height: 3,
    minWidth: 3,
    minHeight: 3,
    staffRole: 'cage_cashier',
    summary: 'Boosts payout cash buffer & speeds hand-pays (faster with Cashier).',
  },
  service_bar: {
    id: 'service_bar',
    label: 'Service Bar',
    shortLabel: 'SERVICE BAR',
    cost: 1600,
    tileCost: 180,
    defaultX: 12,
    defaultY: 4,
    width: 3,
    height: 2,
    minWidth: 3,
    minHeight: 2,
    staffRole: 'cocktail_server',
    summary: 'Anchors Cocktail Servers for passive drinks & floor comfort lift.',
  },
  players_club_desk: {
    id: 'players_club_desk',
    label: 'Players Club Desk',
    shortLabel: 'CLUB DESK',
    cost: 1400,
    tileCost: 160,
    defaultX: 1,
    defaultY: 8,
    width: 2,
    height: 2,
    minWidth: 2,
    minHeight: 2,
    staffRole: 'club_host',
    summary: 'Passively enrolls happy anonymous guests (stronger with Club Host).',
  },
  break_room: {
    id: 'break_room',
    label: 'Break Room',
    shortLabel: 'BREAK ROOM',
    cost: 800,
    tileCost: 120,
    defaultX: 1,
    defaultY: 1,
    width: 3,
    height: 2,
    minWidth: 2,
    minHeight: 2,
    staffRole: null,
    summary: 'Dedicated recovery zone — speeds stamina regen for resting staff.',
  },
  restrooms: {
    id: 'restrooms',
    label: 'Restrooms',
    shortLabel: 'RESTROOMS',
    cost: 1000,
    tileCost: 140,
    defaultX: 12,
    defaultY: 9,
    width: 2,
    height: 2,
    minWidth: 2,
    minHeight: 2,
    staffRole: null,
    summary: 'Prevents long-session guest comfort decay & early departures.',
  },
};

export const ROOM_TUNING = {
  mainCagePayoutBufferBase: 1500,
  mainCagePayoutBufferPerCashier: 1000,
  mainCageHandPayMultUnstaffed: 0.75,
  mainCageHandPayMultStaffed: 0.45,
  breakRoomRecoveryMult: 1.45,
  serviceBarCashFloor: 300,
  serviceBarDrinkCost: 6,
  serviceBarDrinkHappiness: 9,
  serviceBarDrinkExtendSec: 18,
  serviceBarDrinkCooldownSec: 32,
  serviceBarFloorMoodLiftPerSec: 0.08,
  clubDeskPassiveChancePerSec: 0.025,
  clubDeskPassiveHappinessMin: 65,
  clubDeskPitchCooldownSec: 25,
  clubHostBonusChance: 0.15,
  clubHostPitchDurationSec: 2.5,
  cocktailServeDurationSec: 2.0,
  restroomComfortThresholdSec: 55,
  restroomDecayPerSecNoRoom: 0.45,
  restroomDecayPerSecOvercrowded: 0.18,
  restroomComfortCapacity: 8,
  supportRestEnterStamina: 20,
  supportRestExitStamina: 90,
} as const;

export function getRoom(
  state: Pick<SimState, 'rooms'>,
  roomId: CasinoRoomId,
): CasinoRoom | undefined {
  return state.rooms?.find((r) => r.id === roomId);
}

export function hasRoom(state: Pick<SimState, 'rooms'>, roomId: CasinoRoomId): boolean {
  return getRoom(state, roomId) !== undefined;
}

export function countRoomStaff(
  state: Pick<SimState, 'techs' | 'shiftState'>,
  roomId: CasinoRoomId,
): number {
  const role = CASINO_ROOM_DEFS[roomId].staffRole;
  if (role === null) return 0;
  let count = 0;
  for (const tech of state.techs) {
    if (tech.role === role && isTechOnDuty(state, tech)) {
      count += 1;
    }
  }
  return count;
}

export function getOnDutyRoomStaff(
  state: Pick<SimState, 'techs' | 'shiftState' | 'rooms'>,
  roomId: CasinoRoomId,
): SlotTech[] {
  if (!hasRoom(state, roomId)) return [];
  const role = CASINO_ROOM_DEFS[roomId].staffRole;
  if (role === null) return [];
  return state.techs.filter((tech) => tech.role === role && isTechOnDuty(state, tech));
}

export function isRoomStaffed(
  state: Pick<SimState, 'techs' | 'shiftState' | 'rooms'>,
  roomId: CasinoRoomId,
): boolean {
  if (!hasRoom(state, roomId)) return false;
  const role = CASINO_ROOM_DEFS[roomId].staffRole;
  if (role === null) return true;
  return countRoomStaff(state, roomId) > 0;
}

export function getHandPayDurationMultiplier(
  state: Pick<SimState, 'rooms' | 'techs' | 'shiftState'>,
): number {
  if (!hasRoom(state, 'main_cage')) return 1;
  return countRoomStaff(state, 'main_cage') > 0
    ? ROOM_TUNING.mainCageHandPayMultStaffed
    : ROOM_TUNING.mainCageHandPayMultUnstaffed;
}

export function getMainCagePayoutBuffer(
  state: Pick<SimState, 'rooms' | 'techs' | 'shiftState'>,
): number {
  if (!hasRoom(state, 'main_cage')) return 0;
  const cashiers = countRoomStaff(state, 'main_cage');
  return (
    ROOM_TUNING.mainCagePayoutBufferBase +
    cashiers * ROOM_TUNING.mainCagePayoutBufferPerCashier
  );
}

export function getBreakRoomRecoveryMultiplier(state: Pick<SimState, 'rooms'>): number {
  return hasRoom(state, 'break_room') ? ROOM_TUNING.breakRoomRecoveryMult : 1;
}

export interface RoomDoorCandidate {
  readonly pos: GridPos;
  readonly side: CabinetFacing;
}

const DOOR_OUT_OFFSET: Readonly<Record<CabinetFacing, GridPos>> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

export function getRoomPerimeterDoorCandidates(
  room: Pick<CasinoRoom, 'x' | 'y' | 'width' | 'height'>,
): RoomDoorCandidate[] {
  const candidates: RoomDoorCandidate[] = [];
  const xStart = room.width >= 3 ? room.x + 1 : room.x;
  const xEnd = room.width >= 3 ? room.x + room.width - 2 : room.x + room.width - 1;
  const yStart = room.height >= 3 ? room.y + 1 : room.y;
  const yEnd = room.height >= 3 ? room.y + room.height - 2 : room.y + room.height - 1;

  for (let x = xStart; x <= xEnd; x += 1) {
    candidates.push({ pos: { x, y: room.y }, side: 'N' });
  }
  for (let y = yStart; y <= yEnd; y += 1) {
    candidates.push({ pos: { x: room.x + room.width - 1, y }, side: 'E' });
  }
  for (let x = xStart; x <= xEnd; x += 1) {
    candidates.push({ pos: { x, y: room.y + room.height - 1 }, side: 'S' });
  }
  for (let y = yStart; y <= yEnd; y += 1) {
    candidates.push({ pos: { x: room.x, y }, side: 'W' });
  }
  return candidates;
}

export function getDefaultDoorForRoom(
  room: Pick<CasinoRoom, 'x' | 'y' | 'width' | 'height'>,
  gridWidth = 16,
  gridHeight = 12,
  preferredSide?: CabinetFacing,
): { doorTile: GridPos; facing: CabinetFacing } {
  const candidates = getRoomPerimeterDoorCandidates(room);
  const cx = (gridWidth - 1) / 2;
  const cy = (gridHeight - 1) / 2;

  const sideCandidates = preferredSide
    ? candidates.filter((c) => c.side === preferredSide)
    : candidates;
  const pool = sideCandidates.length > 0 ? sideCandidates : candidates;

  let best = pool[0] ?? { pos: { x: room.x, y: room.y }, side: 'S' as CabinetFacing };
  let bestScore = Infinity;
  for (const c of pool) {
    const out = DOOR_OUT_OFFSET[c.side];
    const ox = c.pos.x + out.x;
    const oy = c.pos.y + out.y;
    const inBounds = ox >= 0 && ox < gridWidth && oy >= 0 && oy < gridHeight;
    const dist = Math.hypot(ox - cx, oy - cy) + (inBounds ? 0 : 100);
    if (dist < bestScore) {
      bestScore = dist;
      best = c;
    }
  }
  return { doorTile: { x: best.pos.x, y: best.pos.y }, facing: best.side };
}

export function getRoomDoorTile(
  room: Pick<CasinoRoom, 'x' | 'y' | 'width' | 'height' | 'doorTile' | 'facing'>,
  gridWidth = 16,
  gridHeight = 12,
): GridPos {
  if (room.doorTile) {
    const candidates = getRoomPerimeterDoorCandidates(room);
    if (candidates.some((c) => c.pos.x === room.doorTile!.x && c.pos.y === room.doorTile!.y)) {
      return { x: room.doorTile.x, y: room.doorTile.y };
    }
  }
  return getDefaultDoorForRoom(room, gridWidth, gridHeight, room.facing).doorTile;
}

export function getRoomFacing(
  room: Pick<CasinoRoom, 'x' | 'y' | 'width' | 'height' | 'doorTile' | 'facing'>,
  gridWidth = 16,
  gridHeight = 12,
): CabinetFacing {
  if (room.doorTile) {
    const candidates = getRoomPerimeterDoorCandidates(room);
    const match = candidates.find((c) => c.pos.x === room.doorTile!.x && c.pos.y === room.doorTile!.y);
    if (match) return match.side;
  }
  if (room.facing) return room.facing;
  return getDefaultDoorForRoom(room, gridWidth, gridHeight).facing;
}

export function getRoomDoorOutsideTile(
  room: Pick<CasinoRoom, 'x' | 'y' | 'width' | 'height' | 'doorTile' | 'facing'>,
  gridWidth = 16,
  gridHeight = 12,
): GridPos {
  const door = getRoomDoorTile(room, gridWidth, gridHeight);
  const facing = getRoomFacing(room, gridWidth, gridHeight);
  const out = DOOR_OUT_OFFSET[facing];
  return { x: door.x + out.x, y: door.y + out.y };
}

export function getRoomTileCost(roomId: CasinoRoomId, width: number, height: number): number {
  const def = CASINO_ROOM_DEFS[roomId];
  const minArea = def.minWidth * def.minHeight;
  const extraTiles = Math.max(0, width * height - minArea);
  return def.cost + extraTiles * def.tileCost;
}

export function getRoomExpansionCost(
  room: Pick<CasinoRoom, 'id' | 'width' | 'height'>,
  newWidth: number,
  newHeight: number,
): number {
  const def = CASINO_ROOM_DEFS[room.id];
  const added = Math.max(0, newWidth * newHeight - room.width * room.height);
  return added * def.tileCost;
}
