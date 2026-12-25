import type { ActiveFloorEvent, FaultId, FloorEventId, SimState } from './types';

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
  maxConcurrentEvents: 3,
  concurrentRollDecay: 0.55,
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

type FloorEventStateSlice = Pick<SimState, 'activeEvent' | 'activeEvents'>;

export function getActiveFloorEvents(state: FloorEventStateSlice): readonly ActiveFloorEvent[] {
  if (Array.isArray(state.activeEvents)) {
    return state.activeEvents.filter((e) => e.remainingSec > 0);
  }
  if (state.activeEvent && state.activeEvent.remainingSec > 0) {
    return [state.activeEvent];
  }
  return [];
}

export function hasActiveFloorEvent(
  state: FloorEventStateSlice,
  id: FloorEventId,
): boolean {
  return getActiveFloorEvents(state).some((e) => e.id === id);
}

export function getActiveFloorEventModifiers(
  state: FloorEventStateSlice,
): FloorEventModifiers {
  const activeList = getActiveFloorEvents(state);
  if (activeList.length === 0) return NEUTRAL_MODIFIERS;

  let spawnRateMult = 1.0;
  let impatienceMult = 1.0;
  let coinInMult = 1.0;
  let jackpotChanceMult = 1.0;
  let partPriceMult = 1.0;
  let standardOrderEtaMult = 1.0;
  let surpriseAuditMult = 1.0;
  let graceTimerMult = 1.0;
  let drinkCompBonus = 0;
  let coinTestChance = 0;

  for (const active of activeList) {
    const def = FLOOR_EVENT_DEFS[active.id];
    if (!def) continue;
    spawnRateMult *= def.spawnRateMult;
    impatienceMult *= def.impatienceMult;
    coinInMult *= def.coinInMult;
    jackpotChanceMult *= def.jackpotChanceMult;
    partPriceMult *= def.partPriceMult;
    standardOrderEtaMult *= def.standardOrderEtaMult;
    surpriseAuditMult *= def.surpriseAuditMult;
    graceTimerMult *= def.graceTimerMult;
    drinkCompBonus += def.drinkCompBonus;
    coinTestChance += def.coinTestChance;
  }

  return {
    spawnRateMult,
    impatienceMult,
    coinInMult,
    jackpotChanceMult,
    partPriceMult,
    standardOrderEtaMult,
    surpriseAuditMult,
    graceTimerMult: Math.max(0.4, graceTimerMult),
    drinkCompBonus,
    coinTestChance: Math.min(0.85, coinTestChance),
  };
}

export function getEffectivePartPriceMultiplier(state: FloorEventStateSlice): number {
  return getActiveFloorEventModifiers(state).partPriceMult;
}

export function getEffectiveStandardOrderEtaMultiplier(state: FloorEventStateSlice): number {
  return getActiveFloorEventModifiers(state).standardOrderEtaMult;
}

export function getEffectiveGraceTimerMultiplier(state: FloorEventStateSlice): number {
  return getActiveFloorEventModifiers(state).graceTimerMult;
}

export function getEffectiveSurpriseAuditMultiplier(state: FloorEventStateSlice): number {
  return getActiveFloorEventModifiers(state).surpriseAuditMult;
}

export function getEffectiveDrinkCompBonus(state: FloorEventStateSlice): number {
  return getActiveFloorEventModifiers(state).drinkCompBonus;
}

export function getPowerFlickerCoinTestChance(state: FloorEventStateSlice): number {
  return getActiveFloorEventModifiers(state).coinTestChance;
}
