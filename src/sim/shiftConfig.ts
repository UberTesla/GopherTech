import type {
  ShiftAccumulators,
  ShiftName,
  ShiftState,
  SimState,
  SlotTech,
  StaffShiftAssignment,
} from './types';

export const SHIFT_ORDER: readonly ShiftName[] = ['day', 'swing', 'graveyard'];

export const STAFF_SHIFT_OPTIONS: readonly StaffShiftAssignment[] = [
  'flex',
  'day',
  'swing',
  'graveyard',
];

export const SHIFT_LABELS: Readonly<Record<ShiftName, string>> = {
  day: 'DAY',
  swing: 'SWING',
  graveyard: 'GRAVE',
};

export const SHIFT_TUNING = {
  defaultDurationSec: 210,
  maxRecapEntries: 12,
  offShiftStaminaRecoverPerSec: 6,
} as const;

export interface ShiftModifier {
  readonly spawnRateMult: number;
  readonly coinInMult: number;
  readonly faultRateMult: number;
  readonly jackpotChanceMult: number;
  readonly gamingEtaMult: number;
  readonly highLimitPrefBonus: number;
  readonly label: string;
}

export const SHIFT_MODIFIERS: Readonly<Record<ShiftName, ShiftModifier>> = {
  day: {
    spawnRateMult: 1.0,
    coinInMult: 1.0,
    faultRateMult: 1.0,
    jackpotChanceMult: 1.0,
    gamingEtaMult: 1.0,
    highLimitPrefBonus: 0,
    label: 'Day Shift',
  },
  swing: {
    spawnRateMult: 1.5,
    coinInMult: 1.25,
    faultRateMult: 1.1,
    jackpotChanceMult: 1.35,
    gamingEtaMult: 1.0,
    highLimitPrefBonus: 0.45,
    label: 'Swing Shift (Peak)',
  },
  graveyard: {
    spawnRateMult: 0.45,
    coinInMult: 0.85,
    faultRateMult: 0.85,
    jackpotChanceMult: 0.8,
    gamingEtaMult: 1.25,
    highLimitPrefBonus: 0,
    label: 'Graveyard Shift (Quiet)',
  },
};

export function createDefaultShiftState(): ShiftState {
  return {
    current: 'day',
    day: 1,
    shiftElapsedSec: 0,
    shiftDurationSec: SHIFT_TUNING.defaultDurationSec,
  };
}

export function createEmptyShiftAccum(): ShiftAccumulators {
  return {
    actualWin: 0,
    theoWin: 0,
    payrollPaid: 0,
    faultsCleared: 0,
    gamingFines: 0,
    clubSignUps: 0,
  };
}

export function getEffectiveShiftState(state: Pick<SimState, 'shiftState'>): ShiftState {
  const s = state.shiftState;
  if (
    s &&
    (s.current === 'day' || s.current === 'swing' || s.current === 'graveyard') &&
    Number.isFinite(s.day) &&
    Number.isFinite(s.shiftElapsedSec) &&
    Number.isFinite(s.shiftDurationSec) &&
    s.shiftDurationSec > 0
  ) {
    return s;
  }
  return createDefaultShiftState();
}

export function getShiftModifier(shift: ShiftName): ShiftModifier {
  return SHIFT_MODIFIERS[shift];
}

export function getNextShift(current: ShiftName): { next: ShiftName; dayIncrement: number } {
  if (current === 'day') return { next: 'swing', dayIncrement: 0 };
  if (current === 'swing') return { next: 'graveyard', dayIncrement: 0 };
  return { next: 'day', dayIncrement: 1 };
}

export function getStaffAssignedShift(
  tech: Pick<SlotTech, 'assignedShift'>,
): StaffShiftAssignment {
  return tech.assignedShift ?? 'flex';
}

export function isTechScheduledForShift(
  tech: Pick<SlotTech, 'assignedShift'>,
  shift: ShiftName,
): boolean {
  const assigned = getStaffAssignedShift(tech);
  return assigned === 'flex' || assigned === shift;
}

export function isTechOnDuty(
  state: Pick<SimState, 'shiftState'>,
  tech: Pick<SlotTech, 'suspended' | 'assignedShift' | 'clockedOut'>,
): boolean {
  return (
    !tech.suspended &&
    !tech.clockedOut &&
    isTechScheduledForShift(tech, getEffectiveShiftState(state).current)
  );
}

export function recordShiftMetric(
  state: SimState,
  key: keyof ShiftAccumulators,
  delta: number,
): void {
  if (!Number.isFinite(delta) || delta === 0) return;
  if (!state.shiftAccum) {
    state.shiftAccum = createEmptyShiftAccum();
  }
  state.shiftAccum[key] += delta;
}
