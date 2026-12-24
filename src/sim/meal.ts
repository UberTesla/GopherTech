import type { FaultId, Machine, MachineMetrics, MealEntry, MealRole, SlotTech } from './types';

export const MEAL_TUNING = {
  maxLogEntries: 25,
  repeatFaultThreshold: 2,
  repeatTotalEntriesThreshold: 3,
  leadSpotChance: 0.85,
  greenBaseSpotChance: 0.12,
  greenMasterySpotBonus: 0.48,
  attendantSpotChance: 0.25,
  benchSpotChance: 0.55,
  sloppyGreenStaminaThreshold: 40,
  sloppyGreenChance: 0.35,
  rootCauseBonusXp: 25,
  rootCauseShieldDurationSec: 180,
  rootCauseShieldFaultMultiplier: 0.4,
} as const;

export function createDefaultMetrics(totalRevenue = 0): MachineMetrics {
  return {
    uptimeSec: 0,
    downtimeSec: 0,
    totalRevenue,
    totalRepairCost: 0,
    faultCount: 0,
  };
}

export function ensureMachineMealAndMetrics(machine: Machine): Machine {
  const hasLog = Array.isArray(machine.mealLog);
  const m = machine.metrics;
  const hasMetrics =
    m !== undefined &&
    m !== null &&
    typeof m.uptimeSec === 'number' &&
    typeof m.downtimeSec === 'number' &&
    typeof m.totalRevenue === 'number' &&
    typeof m.totalRepairCost === 'number' &&
    typeof m.faultCount === 'number';
  if (hasLog && hasMetrics) return machine;
  return {
    ...machine,
    mealLog: hasLog ? machine.mealLog : [],
    metrics: hasMetrics ? m : createDefaultMetrics(machine.totalRevenue ?? 0),
  };
}

export function getStaffInitials(name: string, role?: MealRole): string {
  if (role === 'inspector') return 'GB';
  if (role === 'player') return 'OP';
  const cleaned = name.trim().replace(/[^a-zA-Z0-9\s]/g, '');
  if (cleaned.length === 0) return '??';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  const word = parts[0];
  return (word.length >= 2 ? word.slice(0, 2) : `${word}X`).toUpperCase();
}

export function appendMealEntry(machine: Machine, entry: MealEntry): void {
  if (!Array.isArray(machine.mealLog)) machine.mealLog = [];
  machine.mealLog.push(entry);
  if (machine.mealLog.length > MEAL_TUNING.maxLogEntries) {
    machine.mealLog.splice(0, machine.mealLog.length - MEAL_TUNING.maxLogEntries);
  }
}

export function shouldFlagMissedSignOff(tech: SlotTech, rng: () => number): boolean {
  if (tech.role !== 'green_tech') return false;
  if (tech.stamina >= MEAL_TUNING.sloppyGreenStaminaThreshold) return false;
  return rng() < MEAL_TUNING.sloppyGreenChance;
}

export function checkAndFlagRepeatIssue(
  machine: Machine,
  tech: SlotTech,
  faultId: FaultId,
  elapsedSec: number,
  rng: () => number,
): boolean {
  if (machine.metrics.rootCauseFlagged) return false;
  const recent = machine.mealLog ?? [];
  const sameFaultCount = recent.filter(
    (e) => e.faultId === faultId && (e.reason === 'DIAG' || e.reason === 'PLAYER_DIAG'),
  ).length;
  const totalDiagEntries = recent.filter(
    (e) => e.reason === 'DIAG' || e.reason === 'PLAYER_DIAG',
  ).length;

  const hasPattern =
    sameFaultCount >= MEAL_TUNING.repeatFaultThreshold ||
    totalDiagEntries >= MEAL_TUNING.repeatTotalEntriesThreshold;
  if (!hasPattern) return false;

  const mastery = Math.max(0, Math.min(100, tech.knownFaults[faultId] ?? 0));
  const spotChance =
    tech.role === 'lead_tech'
      ? MEAL_TUNING.leadSpotChance
      : tech.role === 'green_tech'
        ? MEAL_TUNING.greenBaseSpotChance + (mastery / 100) * MEAL_TUNING.greenMasterySpotBonus
        : tech.role === 'bench_tech'
          ? MEAL_TUNING.benchSpotChance
          : MEAL_TUNING.attendantSpotChance;

  if (rng() >= spotChance) return false;

  machine.metrics = {
    ...machine.metrics,
    rootCauseFlagged: true,
    flaggedFaultId: faultId,
  };
  appendMealEntry(machine, {
    timestampSec: elapsedSec,
    initials: getStaffInitials(tech.name, tech.role),
    role: tech.role,
    reason: 'ROOT_CAUSE',
    faultId,
    note: 'RECURRING FAULT SPOTTED',
  });
  return true;
}

export function getRepairMealReason(faultId: FaultId, hasPart: boolean): string {
  if (faultId === 'RAM_CLEAR_TILT') return 'RAM_CLEAR';
  if (hasPart) return 'PART_SWAP';
  if (faultId === 'TITO_JAM' || faultId === 'BILL_VAL_JAM') return 'JAM_CLEAR';
  return 'REPAIR';
}
