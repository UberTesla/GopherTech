import type { CasinoRoom, CasinoRoomId, SimState, SlotTech, StaffRole } from './types';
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

export interface CasinoRoomDef {
  readonly id: CasinoRoomId;
  readonly label: string;
  readonly shortLabel: string;
  readonly cost: number;
  readonly defaultX: number;
  readonly defaultY: number;
  readonly width: number;
  readonly height: number;
  readonly staffRole: StaffRole | null;
  readonly summary: string;
}

export const CASINO_ROOM_DEFS: Readonly<Record<CasinoRoomId, CasinoRoomDef>> = {
  main_cage: {
    id: 'main_cage',
    label: 'Main Cage',
    shortLabel: 'MAIN CAGE',
    cost: 2200,
    defaultX: 6,
    defaultY: 0,
    width: 3,
    height: 2,
    staffRole: 'cage_cashier',
    summary: 'Boosts payout cash buffer & speeds hand-pays (faster with Cashier).',
  },
  service_bar: {
    id: 'service_bar',
    label: 'Service Bar',
    shortLabel: 'SERVICE BAR',
    cost: 1600,
    defaultX: 12,
    defaultY: 4,
    width: 3,
    height: 2,
    staffRole: 'cocktail_server',
    summary: 'Anchors Cocktail Servers for passive drinks & floor comfort lift.',
  },
  players_club_desk: {
    id: 'players_club_desk',
    label: 'Players Club Desk',
    shortLabel: 'CLUB DESK',
    cost: 1400,
    defaultX: 1,
    defaultY: 8,
    width: 3,
    height: 2,
    staffRole: 'club_host',
    summary: 'Passively enrolls happy anonymous guests (stronger with Club Host).',
  },
  break_room: {
    id: 'break_room',
    label: 'Break Room',
    shortLabel: 'BREAK ROOM',
    cost: 800,
    defaultX: 1,
    defaultY: 1,
    width: 3,
    height: 2,
    staffRole: null,
    summary: 'Dedicated recovery zone — speeds stamina regen for resting staff.',
  },
  restrooms: {
    id: 'restrooms',
    label: 'Restrooms',
    shortLabel: 'RESTROOMS',
    cost: 1000,
    defaultX: 12,
    defaultY: 9,
    width: 3,
    height: 2,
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
