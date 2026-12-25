import type { CabinetModelId, CabinetType, DenomValue, FaultId, Machine, MachineMetrics, MachineState, MealEntry, MealRole, SimState, SlotTech } from './types';
import { getEffectiveCabinetType, getEffectiveDenom } from './cabinetConfig';
import { ensureMachineTask30Fields, getCabinetDisplayName, getCabinetHoldMetrics } from './cabinets';
import { getPatronHappiness } from './guests';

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
  const withLog = hasLog && hasMetrics
    ? machine
    : {
        ...machine,
        mealLog: hasLog ? machine.mealLog : [],
        metrics: hasMetrics ? m : createDefaultMetrics(machine.totalRevenue ?? 0),
      };
  let migrated = withLog;
  if (migrated.oosReason === 'GAMING_SHUTDOWN') {
    migrated = {
      ...migrated,
      oosReason: 'fine',
    };
  }
  if (
    migrated.state === 'OUT_OF_SERVICE' &&
    (migrated.oosReason === 'MANUAL' || migrated.oosReason === undefined) &&
    migrated.mealLog.length > 0
  ) {
    const tail = migrated.mealLog.slice(-4);
    let fineIdx = -1;
    let tagIdx = -1;
    for (let i = tail.length - 1; i >= 0; i -= 1) {
      if (fineIdx === -1 && tail[i].reason === 'GAMING_FINE') fineIdx = i;
      if (tagIdx === -1 && tail[i].reason === 'TAG_OOS') tagIdx = i;
    }
    if (fineIdx !== -1 && (tagIdx === -1 || fineIdx <= tagIdx)) {
      const fineEntry = tail[fineIdx];
      migrated = {
        ...migrated,
        oosReason: 'fine',
        oosDetail: migrated.oosDetail ?? fineEntry.note ?? 'Major Gaming violation',
      };
    }
  }
  if (migrated.needsCoinTest && migrated.coinTestOrigin === undefined) {
    const derivedOrigin =
      migrated.coinTestReason === 'AUDIT'
        ? 'audit'
        : migrated.coinTestReason === 'FINE'
          ? 'fine'
          : migrated.coinTestReason === 'SECURE_SETTING' || migrated.coinTestReason === 'CONVERSION'
            ? 'config'
            : migrated.coinTestReason === 'RAM_CLEAR' || migrated.coinTestReason === 'CPU_SWAP'
              ? 'repair'
              : 'manual';
    migrated = {
      ...migrated,
      coinTestOrigin: derivedOrigin,
    };
  }
  if (
    migrated.state === 'OUT_OF_SERVICE' &&
    migrated.oosReason === 'coin_test' &&
    migrated.needsCoinTest === true &&
    migrated.activeFaultId === null &&
    migrated.missingPart === undefined &&
    !migrated.diagnosticCase?.disputedJackpot
  ) {
    migrated = {
      ...migrated,
      state: 'IDLE',
      oosReason: undefined,
      oosDetail: undefined,
    };
  }
  return ensureMachineTask30Fields(migrated);
}

export type MealInkClass = 'meal-ink-tech' | 'meal-ink-attendant' | 'meal-ink-gaming';

export function getMealInkClass(
  entry: Pick<MealEntry, 'authorRole' | 'role' | 'initials'>,
): MealInkClass {
  const effectiveRole = entry.authorRole ?? entry.role;
  if (effectiveRole === 'inspector' || entry.initials === 'GB') return 'meal-ink-gaming';
  if (effectiveRole === 'attendant') return 'meal-ink-attendant';
  return 'meal-ink-tech';
}

export function getStaffInitials(
  input: string | { name: string; firstName?: string; lastName?: string; role?: MealRole },
  role?: MealRole,
): string {
  if (typeof input !== 'string') {
    if (input.role === 'inspector') return 'GB';
    if (input.role === 'player') return 'OP';
    const first = input.firstName?.trim().replace(/[^a-zA-Z0-9]/g, '') ?? '';
    const last = input.lastName?.trim().replace(/[^a-zA-Z0-9]/g, '') ?? '';
    if (first.length > 0 && last.length > 0) {
      return `${first[0]}${last[0]}`.toUpperCase();
    }
    return getStaffInitials(input.name, input.role);
  }
  if (role === 'inspector') return 'GB';
  if (role === 'player') return 'OP';
  const cleaned = input.trim().replace(/[^a-zA-Z0-9\s]/g, '');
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
  if (entry.missedSignOff === true) {
    machine.lastAudited = undefined;
  }
  machine.mealLog.push({
    ...entry,
    authorRole: entry.authorRole ?? entry.role,
  });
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
  const tierBonus =
    tech.role === 'green_tech'
      ? tech.techTier === 'II'
        ? 0.35
        : tech.techTier === 'I'
          ? 0.15
          : 0
      : 0;
  const spotChance = Math.min(
    0.95,
    tech.role === 'lead_tech'
      ? MEAL_TUNING.leadSpotChance
      : tech.role === 'green_tech'
        ? MEAL_TUNING.greenBaseSpotChance + (mastery / 100) * MEAL_TUNING.greenMasterySpotBonus + tierBonus
        : tech.role === 'bench_tech'
          ? MEAL_TUNING.benchSpotChance
          : MEAL_TUNING.attendantSpotChance,
  );

  if (rng() >= spotChance) return false;

  machine.metrics = {
    ...machine.metrics,
    rootCauseFlagged: true,
    flaggedFaultId: faultId,
  };
  appendMealEntry(machine, {
    timestampSec: elapsedSec,
    initials: getStaffInitials(tech),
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

export interface MachineAnalyticsRow {
  readonly id: string;
  readonly themeName: string;
  readonly modelId: CabinetModelId;
  readonly cabinetType: CabinetType;
  readonly denom: DenomValue;
  readonly state: MachineState;
  readonly uptimePct: number;
  readonly netProfit: number;
  readonly totalCoinIn: number;
  readonly totalPayouts: number;
  readonly parHoldPct: number;
  readonly theoWin: number;
  readonly actualWin: number;
  readonly actualHoldPct: number;
  readonly variancePct: number;
  readonly needsPayout: boolean;
  readonly faultCount: number;
  readonly mealEntries: number;
  readonly missedSignOffs: number;
  readonly rootCauseFlagged: boolean;
  readonly flaggedFaultId?: FaultId;
  readonly isDonor: boolean;
}

export interface MachineAnalyticsSummary {
  readonly floorAvgUptimePct: number;
  readonly floorAvgHappiness: number;
  readonly totalNetProfit: number;
  readonly flaggedCount: number;
  readonly donorCount: number;
}

export interface MachineAnalyticsSnapshot {
  readonly rows: readonly MachineAnalyticsRow[];
  readonly summary: MachineAnalyticsSummary;
}

export function getMachineAnalyticsSnapshot(state: SimState): MachineAnalyticsSnapshot {
  let uptimeSum = 0;
  let totalNetProfit = 0;
  let flaggedCount = 0;
  let donorCount = 0;

  const rows: MachineAnalyticsRow[] = state.machines.map((machine) => {
    const metrics = machine.metrics;
    const mealLog = Array.isArray(machine.mealLog) ? machine.mealLog : [];
    const uptimeSec = typeof metrics?.uptimeSec === 'number' ? metrics.uptimeSec : 0;
    const downtimeSec = typeof metrics?.downtimeSec === 'number' ? metrics.downtimeSec : 0;
    const totalSec = uptimeSec + downtimeSec;
    const uptimePct = totalSec > 0 ? Math.max(0, Math.min(100, Math.round((uptimeSec / totalSec) * 100))) : 100;
    const totalRevenue = typeof metrics?.totalRevenue === 'number' ? metrics.totalRevenue : (machine.totalRevenue ?? 0);
    const totalRepairCost = typeof metrics?.totalRepairCost === 'number' ? metrics.totalRepairCost : 0;
    const hold = getCabinetHoldMetrics(machine);
    const actualWin = hold.totalCoinIn > 0 || hold.totalPayouts > 0 ? hold.actualWin : totalRevenue;
    const netProfit = actualWin - totalRepairCost;
    const faultCount = typeof metrics?.faultCount === 'number' ? metrics.faultCount : 0;
    const missedSignOffs = mealLog.filter((e) => e.missedSignOff === true).length;
    const rootCauseFlagged = Boolean(metrics?.rootCauseFlagged);
    const isDonor = machine.state === 'PARTS_DONOR';

    uptimeSum += uptimePct;
    totalNetProfit += netProfit;
    if (rootCauseFlagged) flaggedCount += 1;
    if (isDonor) donorCount += 1;

    return {
      id: machine.id,
      themeName: getCabinetDisplayName(machine),
      modelId: machine.modelId ?? 'video',
      cabinetType: getEffectiveCabinetType(machine),
      denom: getEffectiveDenom(machine),
      state: machine.state,
      uptimePct,
      netProfit,
      totalCoinIn: hold.totalCoinIn,
      totalPayouts: hold.totalPayouts,
      parHoldPct: hold.parHoldPct,
      theoWin: hold.theoWin,
      actualWin,
      actualHoldPct: hold.actualHoldPct,
      variancePct: hold.variancePct,
      needsPayout: Boolean(machine.needsPayout),
      faultCount,
      mealEntries: mealLog.length,
      missedSignOffs,
      rootCauseFlagged,
      ...(metrics?.flaggedFaultId !== undefined ? { flaggedFaultId: metrics.flaggedFaultId } : {}),
      isDonor,
    };
  });

  const floorAvgUptimePct = rows.length > 0 ? Math.round(uptimeSum / rows.length) : 100;
  const activePatrons = state.patrons.filter((p) => p.state !== 'LEAVING');
  const floorAvgHappiness = activePatrons.length > 0
    ? Math.round(activePatrons.reduce((sum, p) => sum + getPatronHappiness(p), 0) / activePatrons.length)
    : 75;
  return {
    rows,
    summary: { floorAvgUptimePct, floorAvgHappiness, totalNetProfit, flaggedCount, donorCount },
  };
}
