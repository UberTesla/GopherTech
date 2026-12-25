import type { FaultId, FloorEventId, SimState } from './types';

export const FLOOR_EVENT_IDS: readonly FloorEventId[] = [
  'POWER_FLICKER',
  'HEAT_WAVE',
  'PARTS_SURGE',
  'VIP_SURGE',
  'AUDIT_WAVE',
];

export const FLOOR_EVENT_TUNING = {
  baseShiftRollChance: 0.35,
  elevatedRollChance: 0.45,
  annoyedMoodThreshold: 40,
  minFlickerTilts: 2,
  maxFlickerTilts: 4,
  immediateVipCount: 2,
} as const;

export interface FloorEventDef {
  readonly id: FloorEventId;
  readonly name: string;
  readonly icon: string;
  readonly durationSec: number;
  readonly summary: string;
  readonly spawnRateMult: number;
  readonly impatienceMult: number;
  readonly coinInMult: number;
  readonly jackpotChanceMult: number;
  readonly partPriceMult: number;
  readonly standardOrderEtaMult: number;
  readonly surpriseAuditMult: number;
  readonly graceTimerMult: number;
  readonly drinkCompBonus: number;
  readonly coinTestChance: number;
  readonly tiltFaultPool?: readonly FaultId[];
}

export const FLOOR_EVENT_DEFS: Readonly<Record<FloorEventId, FloorEventDef>> = {
  POWER_FLICKER: {
    id: 'POWER_FLICKER',
    name: 'Power Flicker',
    icon: '⚡',
    durationSec: 120,
    summary: '2–4 cabinets tilted; elevated Coin Test chance after repairs.',
    spawnRateMult: 1.0,
    impatienceMult: 1.0,
    coinInMult: 1.0,
    jackpotChanceMult: 1.0,
    partPriceMult: 1.0,
    standardOrderEtaMult: 1.0,
    surpriseAuditMult: 1.0,
    graceTimerMult: 1.0,
    drinkCompBonus: 0,
    coinTestChance: 0.35,
    tiltFaultPool: ['RAM_CLEAR_TILT', 'TOUCH_DEAD', 'BILL_VAL_FAIL', 'PSU_FAULT', 'TOUCH_DRIFT'],
  },
  HEAT_WAVE: {
    id: 'HEAT_WAVE',
    name: 'Heat Wave',
    icon: '☀',
    durationSec: 150,
    summary: 'Surge in walk-ins; faster mood drop on downed cabs; Drink Comps boosted.',
    spawnRateMult: 1.35,
    impatienceMult: 1.45,
    coinInMult: 1.0,
    jackpotChanceMult: 1.0,
    partPriceMult: 1.0,
    standardOrderEtaMult: 1.0,
    surpriseAuditMult: 1.0,
    graceTimerMult: 1.0,
    drinkCompBonus: 5,
    coinTestChance: 0,
  },
  PARTS_SURGE: {
    id: 'PARTS_SURGE',
    name: 'Parts Surge',
    icon: '📦',
    durationSec: 180,
    summary: 'Vendor prices +50% and Standard shipments delayed 1.5× — use Bench Tech cores!',
    spawnRateMult: 1.0,
    impatienceMult: 1.0,
    coinInMult: 1.0,
    jackpotChanceMult: 1.0,
    partPriceMult: 1.5,
    standardOrderEtaMult: 1.5,
    surpriseAuditMult: 1.0,
    graceTimerMult: 1.0,
    drinkCompBonus: 0,
    coinTestChance: 0,
  },
  VIP_SURGE: {
    id: 'VIP_SURGE',
    name: 'VIP Surge',
    icon: '💎',
    durationSec: 150,
    summary: 'Gold/Platinum guests targeting High Limit; boosted coin-in & hand-pay odds.',
    spawnRateMult: 1.25,
    impatienceMult: 1.0,
    coinInMult: 1.3,
    jackpotChanceMult: 1.6,
    partPriceMult: 1.0,
    standardOrderEtaMult: 1.0,
    surpriseAuditMult: 1.0,
    graceTimerMult: 1.0,
    drinkCompBonus: 0,
    coinTestChance: 0,
  },
  AUDIT_WAVE: {
    id: 'AUDIT_WAVE',
    name: 'Audit Wave',
    icon: '🛡',
    durationSec: 150,
    summary: 'Elevated Gaming surprise audit odds & tighter escort grace timers — run Internal Audit!',
    spawnRateMult: 1.0,
    impatienceMult: 1.0,
    coinInMult: 1.0,
    jackpotChanceMult: 1.0,
    partPriceMult: 1.0,
    standardOrderEtaMult: 1.0,
    surpriseAuditMult: 3.0,
    graceTimerMult: 0.65,
    drinkCompBonus: 0,
    coinTestChance: 0,
  },
};

export interface FloorEventModifiers {
  readonly spawnRateMult: number;
  readonly impatienceMult: number;
  readonly coinInMult: number;
  readonly jackpotChanceMult: number;
  readonly partPriceMult: number;
  readonly standardOrderEtaMult: number;
  readonly surpriseAuditMult: number;
  readonly graceTimerMult: number;
  readonly drinkCompBonus: number;
  readonly coinTestChance: number;
}

const NEUTRAL_MODIFIERS: FloorEventModifiers = {
  spawnRateMult: 1.0,
  impatienceMult: 1.0,
  coinInMult: 1.0,
  jackpotChanceMult: 1.0,
  partPriceMult: 1.0,
  standardOrderEtaMult: 1.0,
  surpriseAuditMult: 1.0,
  graceTimerMult: 1.0,
  drinkCompBonus: 0,
  coinTestChance: 0,
};

export function getActiveFloorEventModifiers(
  state: Pick<SimState, 'activeEvent'>,
): FloorEventModifiers {
  const active = state.activeEvent;
  if (!active || active.remainingSec <= 0) return NEUTRAL_MODIFIERS;
  const def = FLOOR_EVENT_DEFS[active.id];
  return def ?? NEUTRAL_MODIFIERS;
}

export function getEffectivePartPriceMultiplier(state: Pick<SimState, 'activeEvent'>): number {
  return getActiveFloorEventModifiers(state).partPriceMult;
}

export function getEffectiveStandardOrderEtaMultiplier(state: Pick<SimState, 'activeEvent'>): number {
  return getActiveFloorEventModifiers(state).standardOrderEtaMult;
}

export function getEffectiveGraceTimerMultiplier(state: Pick<SimState, 'activeEvent'>): number {
  return getActiveFloorEventModifiers(state).graceTimerMult;
}

export function getEffectiveSurpriseAuditMultiplier(state: Pick<SimState, 'activeEvent'>): number {
  return getActiveFloorEventModifiers(state).surpriseAuditMult;
}

export function getEffectiveDrinkCompBonus(state: Pick<SimState, 'activeEvent'>): number {
  return getActiveFloorEventModifiers(state).drinkCompBonus;
}

export function getPowerFlickerCoinTestChance(state: Pick<SimState, 'activeEvent'>): number {
  return getActiveFloorEventModifiers(state).coinTestChance;
}
