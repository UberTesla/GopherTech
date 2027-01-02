import type { CabinetFacing, CabinetModelId, CabinetType, DenomValue, FaultDef, FaultId, Machine, MachineState } from './types';
import {
  CABINET_TYPE_DEFS,
  deriveLegacyModelId,
  getDefaultParHoldForMachine,
  getMachineCoinInPerSec,
  getMachineJackpotProfile,
  mapLegacyModelToCabinetType,
  mapLegacyModelToDenom,
  pickThemeNameByType,
} from './cabinetConfig';
import { PAR_HOLD_TUNING, clampEconomyBalance, getEffectiveParHoldPct, pickThemeName } from './cabinets';
import { FAULTS_BY_ID, getRebootTime, pickWeightedFault } from './faults';
import { MEAL_TUNING, createDefaultMetrics } from './meal';
import { getSymptomMappingForFault } from './symptomMatrix';
import { advanceCashboxFill } from './world/cashboxDrop';

export const MACHINE_TUNING = {
  revenuePerSec: 2.5,
  wearPerSec: 0.2,
  maxWear: 100,
  // Balanced tilt cadence (v0.58.0): fewer, more spaced-out error tilts to keep radio traffic breathable.
  faultRollIntervalSec: 18,
  baseFaultChancePerRoll: 0.025,
  maxWearFaultBonus: 0.115,
  postRepairCooldownSec: 45,
  maxFrustrationSec: 45,
  wearRecoveryOnRepair: 25,
  timerEpsilonSec: 1e-9,
} as const;

export interface MachineTickResult {
  machine: Machine;
  revenueEarned: number;
  coinInEarned?: number;
  payoutDeducted?: number;
  winPopupAmount?: number;
  jackpotHitAmount?: number;
  faultTriggered: FaultDef | null;
  patronAbandoned: boolean;
  rebootCompleted: boolean;
}

function assertState(
  machine: Machine,
  allowed: readonly MachineState[],
  action: string,
): void {
  if (!allowed.includes(machine.state)) {
    throw new Error(
      `Machine "${machine.id}" cannot perform "${action}" from state "${machine.state}" (allowed: ${allowed.join(', ')})`,
    );
  }
}

function assertNonEmptyId(value: string, label: string, machineId: string): void {
  if (value.trim().length === 0) {
    throw new Error(`Machine "${machineId}" requires a non-empty ${label}`);
  }
}

export interface CreateMachineOptions {
  facing?: CabinetFacing;
  modelId?: CabinetModelId;
  cabinetType?: CabinetType;
  denom?: DenomValue;
  maxBet?: number;
  themeName?: string;
}

export function createMachine(
  id: string,
  x: number,
  y: number,
  opts: CreateMachineOptions = {},
): Machine {
  const cabinetType: CabinetType = opts.cabinetType ?? mapLegacyModelToCabinetType(opts.modelId);
  const denom: DenomValue = opts.denom ?? mapLegacyModelToDenom(opts.modelId);
  const modelId: CabinetModelId = opts.modelId ?? deriveLegacyModelId(denom);
  const maxBet: number = opts.maxBet ?? CABINET_TYPE_DEFS[cabinetType].defaultMaxBet;
  const numMatch = /\d+/.exec(id);
  const idx = numMatch ? Math.max(0, Number(numMatch[0]) - 1) : 0;
  const themeName =
    opts.themeName ??
    (opts.cabinetType !== undefined ? pickThemeNameByType(cabinetType, idx) : pickThemeName(modelId, idx));
  return {
    id,
    pos: { x, y },
    state: 'IDLE',
    activeFaultId: null,
    patronId: null,
    assignedTechId: null,
    wear: 0,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
    rebootRemainingSec: 0,
    totalRevenue: 0,
    facing: opts.facing ?? 'S',
    modelId,
    cabinetType,
    denom,
    maxBet,
    themeName,
    parHoldPct: getDefaultParHoldForMachine({ cabinetType, denom, modelId }),
    totalCoinIn: 0,
    totalPayouts: 0,
    spinAccumSec: 0,
    cashboxFill: 0,
    mealLog: [],
    metrics: createDefaultMetrics(0),
  };
}

export function assignPatron(machine: Machine, patronId: string): Machine {
  assertState(machine, ['IDLE'], 'assignPatron');
  assertNonEmptyId(patronId, 'patronId', machine.id);

  return {
    ...machine,
    state: 'IN_USE',
    patronId,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
  };
}

export function triggerFault(machine: Machine, fault: FaultDef | FaultId): Machine {
  assertState(machine, ['IN_USE', 'IDLE'], 'triggerFault');
  const faultDef = typeof fault === 'string' ? FAULTS_BY_ID[fault] : fault;
  const mapping = getSymptomMappingForFault(faultDef.id);

  return {
    ...machine,
    state: 'FAULTED',
    activeFaultId: faultDef.id,
    symptomId: mapping.symptomId,
    hiddenRootCauseId: mapping.rootCause.id,
    assignedTechId: null,
    faultRollElapsedSec: 0,
    faultCooldownRemainingSec: 0,
    frustrationSec: 0,
    rebootRemainingSec: 0,
    faultIdentified: false,
    metrics: {
      ...(machine.metrics ?? createDefaultMetrics(machine.totalRevenue)),
      faultCount: (machine.metrics?.faultCount ?? 0) + 1,
    },
  };
}

export function startDiagnosis(machine: Machine, techId: string): Machine {
  assertState(machine, ['FAULTED'], 'startDiagnosis');
  assertNonEmptyId(techId, 'techId', machine.id);

  if (machine.activeFaultId === null) {
    throw new Error(`Machine "${machine.id}" cannot startDiagnosis without an activeFaultId`);
  }

  return {
    ...machine,
    state: 'DIAGNOSING',
    assignedTechId: techId,
  };
}

export function setAwaitingPart(machine: Machine): Machine {
  assertState(machine, ['DIAGNOSING'], 'setAwaitingPart');

  if (machine.activeFaultId === null) {
    throw new Error(`Machine "${machine.id}" cannot setAwaitingPart without an activeFaultId`);
  }

  const faultDef = FAULTS_BY_ID[machine.activeFaultId];
  if (faultDef.requiredPart === null) {
    throw new Error(
      `Machine "${machine.id}" fault "${faultDef.id}" does not require a replacement part`,
    );
  }

  return {
    ...machine,
    state: 'AWAITING_PART',
  };
}

export function setAwaitingInspector(machine: Machine): Machine {
  assertState(machine, ['DIAGNOSING', 'AWAITING_PART'], 'setAwaitingInspector');

  if (machine.activeFaultId === null) {
    throw new Error(`Machine "${machine.id}" cannot setAwaitingInspector without an activeFaultId`);
  }

  const faultDef = FAULTS_BY_ID[machine.activeFaultId];
  if (!faultDef.requiresGamingBoard) {
    throw new Error(
      `Machine "${machine.id}" fault "${faultDef.id}" does not require Gaming Board approval`,
    );
  }

  return {
    ...machine,
    state: 'AWAITING_INSPECTOR',
    assignedTechId: null,
    inspectorCleared: false,
    lastAudited: undefined,
  };
}

export function startRepair(machine: Machine, techId: string): Machine {
  assertState(machine, ['DIAGNOSING', 'AWAITING_PART', 'AWAITING_INSPECTOR'], 'startRepair');
  assertNonEmptyId(techId, 'techId', machine.id);

  if (machine.activeFaultId === null) {
    throw new Error(`Machine "${machine.id}" cannot startRepair without an activeFaultId`);
  }

  const faultDef = FAULTS_BY_ID[machine.activeFaultId];
  if (machine.state === 'DIAGNOSING' && faultDef.requiredPart !== null) {
    throw new Error(
      `Machine "${machine.id}" fault "${faultDef.id}" requires part "${faultDef.requiredPart}" and must transition through AWAITING_PART before repair`,
    );
  }
  if (faultDef.requiresGamingBoard && !machine.inspectorCleared) {
    throw new Error(
      `Machine "${machine.id}" fault "${faultDef.id}" requires Gaming Board approval before repair`,
    );
  }

  return {
    ...machine,
    state: 'REPAIRING',
    assignedTechId: techId,
  };
}

export function startReboot(machine: Machine): Machine {
  assertState(machine, ['REPAIRING'], 'startReboot');

  if (machine.activeFaultId === null) {
    throw new Error(`Machine "${machine.id}" cannot startReboot without an activeFaultId`);
  }

  const rebootRemainingSec = getRebootTime(FAULTS_BY_ID[machine.activeFaultId]);

  return {
    ...machine,
    state: 'REBOOTING',
    assignedTechId: null,
    rebootRemainingSec,
  };
}

export function togglePower(machine: Machine): Machine {
  if (machine.state === 'POWERED_OFF') {
    return {
      ...machine,
      state: 'IDLE',
      patronId: null,
      assignedTechId: null,
      activeFaultId: null,
      faultRollElapsedSec: 0,
      frustrationSec: 0,
      rebootRemainingSec: 0,
      inspectorCleared: false,
      missingPart: undefined,
      oosReason: undefined,
      oosDetail: undefined,
      diagnosticSession: undefined,
      diagnosticCase: undefined,
      symptomId: undefined,
      hiddenRootCauseId: undefined,
      faultIdentified: undefined,
    };
  }

  if (machine.state === 'IDLE' || machine.state === 'IN_USE') {
    return {
      ...machine,
      state: 'POWERED_OFF',
      patronId: null,
      assignedTechId: null,
      activeFaultId: null,
      faultRollElapsedSec: 0,
      frustrationSec: 0,
      rebootRemainingSec: 0,
      inspectorCleared: false,
      missingPart: undefined,
      oosReason: undefined,
      oosDetail: undefined,
      diagnosticSession: undefined,
      diagnosticCase: undefined,
      symptomId: undefined,
      hiddenRootCauseId: undefined,
      faultIdentified: undefined,
    };
  }

  throw new Error(
    `Machine "${machine.id}" cannot perform "togglePower" while in state "${machine.state}"`,
  );
}

export function tickMachine(
  machine: Machine,
  dtSec: number,
  rng: () => number = Math.random,
  betMultiplier = 1,
  impatienceMultiplier = 1,
  economyBalance: number = PAR_HOLD_TUNING.defaultEconomyBalance,
  shiftMults?: { faultRateMult?: number; jackpotChanceMult?: number },
): MachineTickResult {
  if (dtSec <= 0) {
    return {
      machine,
      revenueEarned: 0,
      faultTriggered: null,
      patronAbandoned: false,
      rebootCompleted: false,
    };
  }

  switch (machine.state) {
    case 'IN_USE': {
      const jp = getMachineJackpotProfile(machine);
      const baseCoinInPerSec = getMachineCoinInPerSec(machine);
      const parHoldPct = getEffectiveParHoldPct(machine);
      const balance = clampEconomyBalance(economyBalance);
      const effectiveHoldPct = Math.max(
        PAR_HOLD_TUNING.minEffectiveHoldPct,
        Math.min(PAR_HOLD_TUNING.maxEffectiveHoldPct, parHoldPct * balance),
      );
      const effectiveJackpotChance =
        (jp.chancePerSpin / balance) * (shiftMults?.jackpotChanceMult ?? 1);
      const coinInEarned = baseCoinInPerSec * betMultiplier * dtSec;
      const spinCoinIn = baseCoinInPerSec * betMultiplier * PAR_HOLD_TUNING.spinIntervalSec;
      const avgBigWinMult = PAR_HOLD_TUNING.bigWinMinMult + PAR_HOLD_TUNING.bigWinSpanMult / 2;
      const avgBigWinRtp = PAR_HOLD_TUNING.bigWinChance * avgBigWinMult;
      const avgJackpot = (jp.min + jp.max) / 2;
      const avgJackpotRtp = spinCoinIn > 0 ? (effectiveJackpotChance * avgJackpot) / spinCoinIn : 0;
      const targetRtp = 1 - effectiveHoldPct / 100;
      const basePayoutRatio = Math.max(
        PAR_HOLD_TUNING.minBasePayoutRatio,
        targetRtp - avgBigWinRtp - avgJackpotRtp,
      );
      let payoutDeducted = coinInEarned * basePayoutRatio;
      let winPopupAmount = 0;
      let jackpotHitAmount = 0;
      let spinAccumSec = (machine.spinAccumSec ?? 0) + dtSec;

      while (spinAccumSec >= PAR_HOLD_TUNING.spinIntervalSec) {
        spinAccumSec -= PAR_HOLD_TUNING.spinIntervalSec;
        const spinRoll = rng();
        if (spinRoll < effectiveJackpotChance) {
          const span = jp.max - jp.min;
          jackpotHitAmount = Math.round(jp.min + Math.max(0, Math.min(1, rng())) * span);
          break;
        }
        if (spinRoll < effectiveJackpotChance + PAR_HOLD_TUNING.bigWinChance) {
          const lineWin = Math.round(
            spinCoinIn * (PAR_HOLD_TUNING.bigWinMinMult + rng() * PAR_HOLD_TUNING.bigWinSpanMult),
          );
          payoutDeducted += lineWin;
          winPopupAmount = Math.max(winPopupAmount, lineWin);
        }
      }

      const revenueEarned = coinInEarned - payoutDeducted;
      const wear = Math.min(MACHINE_TUNING.maxWear, machine.wear + MACHINE_TUNING.wearPerSec * dtSec);
      const cashboxProgress = advanceCashboxFill(machine, coinInEarned);
      const prevCooldown = machine.faultCooldownRemainingSec ?? 0;
      const nextCooldown = Math.max(0, prevCooldown - dtSec);
      const rollableDt = Math.max(0, dtSec - prevCooldown);
      let faultRollElapsedSec = machine.faultRollElapsedSec + rollableDt;
      const nextTotalCoinIn = (machine.totalCoinIn ?? 0) + coinInEarned;
      const nextTotalPayouts = (machine.totalPayouts ?? 0) + payoutDeducted;
      const nextTotalRevenue = nextTotalCoinIn - nextTotalPayouts;
      const prevMetrics = machine.metrics ?? createDefaultMetrics(machine.totalRevenue);
      const prevShield = prevMetrics.rootCauseShieldSec ?? 0;
      const nextShield = Math.max(0, prevShield - dtSec);

      let updatedMachine: Machine = {
        ...machine,
        wear,
        cashboxFill: cashboxProgress.cashboxFill,
        faultRollElapsedSec,
        faultCooldownRemainingSec: nextCooldown,
        totalCoinIn: nextTotalCoinIn,
        totalPayouts: nextTotalPayouts,
        totalRevenue: nextTotalRevenue,
        spinAccumSec,
        metrics: {
          ...prevMetrics,
          totalRevenue: nextTotalRevenue,
          rootCauseShieldSec: nextShield,
        },
      };

      if (jackpotHitAmount > 0) {
        updatedMachine = {
          ...updatedMachine,
          state: 'JACKPOT_LOCKUP',
          pendingPayoutAmount: jackpotHitAmount,
          assignedTechId: null,
          faultRollElapsedSec: 0,
          frustrationSec: 0,
        };
        return {
          machine: updatedMachine,
          revenueEarned,
          coinInEarned,
          payoutDeducted,
          winPopupAmount,
          jackpotHitAmount,
          faultTriggered: null,
          patronAbandoned: false,
          rebootCompleted: false,
        };
      }

      if (cashboxProgress.reachedFull) {
        const cashboxFault = FAULTS_BY_ID.CASHBOX_FULL;
        return {
          machine: triggerFault(updatedMachine, cashboxFault),
          revenueEarned,
          coinInEarned,
          payoutDeducted,
          winPopupAmount,
          jackpotHitAmount,
          faultTriggered: cashboxFault,
          patronAbandoned: false,
          rebootCompleted: false,
        };
      }

      while (faultRollElapsedSec >= MACHINE_TUNING.faultRollIntervalSec) {
        faultRollElapsedSec -= MACHINE_TUNING.faultRollIntervalSec;
        const rawFaultChance =
          (MACHINE_TUNING.baseFaultChancePerRoll +
            (wear / MACHINE_TUNING.maxWear) * MACHINE_TUNING.maxWearFaultBonus) *
          (shiftMults?.faultRateMult ?? 1);
        const faultChance = prevShield > 0
          ? rawFaultChance * MEAL_TUNING.rootCauseShieldFaultMultiplier
          : rawFaultChance;

        if (rng() < faultChance) {
          const fault = pickWeightedFault(rng);
          updatedMachine = triggerFault(updatedMachine, fault);
          return {
            machine: updatedMachine,
            revenueEarned,
            coinInEarned,
            payoutDeducted,
            winPopupAmount,
            jackpotHitAmount: 0,
            faultTriggered: fault,
            patronAbandoned: false,
            rebootCompleted: false,
          };
        }
      }

      updatedMachine = {
        ...updatedMachine,
        faultRollElapsedSec,
      };

      return {
        machine: updatedMachine,
        revenueEarned,
        coinInEarned,
        payoutDeducted,
        winPopupAmount,
        jackpotHitAmount: 0,
        faultTriggered: null,
        patronAbandoned: false,
        rebootCompleted: false,
      };
    }

    case 'FAULTED': {
      if (machine.patronId === null) {
        return {
          machine,
          revenueEarned: 0,
          faultTriggered: null,
          patronAbandoned: false,
          rebootCompleted: false,
        };
      }

      const nextFrustration = machine.frustrationSec + dtSec * impatienceMultiplier;
      if (nextFrustration >= MACHINE_TUNING.maxFrustrationSec - MACHINE_TUNING.timerEpsilonSec) {
        return {
          machine: {
            ...machine,
            frustrationSec: MACHINE_TUNING.maxFrustrationSec,
            patronId: null,
          },
          revenueEarned: 0,
          faultTriggered: null,
          patronAbandoned: true,
          rebootCompleted: false,
        };
      }

      return {
        machine: {
          ...machine,
          frustrationSec: nextFrustration,
        },
        revenueEarned: 0,
        faultTriggered: null,
        patronAbandoned: false,
        rebootCompleted: false,
      };
    }

    case 'REBOOTING': {
      const rebootRemainingSec = Math.max(0, machine.rebootRemainingSec - dtSec);
      if (rebootRemainingSec <= MACHINE_TUNING.timerEpsilonSec) {
        return {
          machine: {
            ...machine,
            state: 'IDLE',
            wear: Math.max(0, machine.wear - MACHINE_TUNING.wearRecoveryOnRepair),
            activeFaultId: null,
            assignedTechId: null,
            patronId: null,
            frustrationSec: 0,
            faultRollElapsedSec: 0,
            faultCooldownRemainingSec: MACHINE_TUNING.postRepairCooldownSec,
            rebootRemainingSec: 0,
            inspectorCleared: false,
            missingPart: undefined,
            oosReason: undefined,
      oosDetail: undefined,
            diagnosticSession: undefined,
            diagnosticCase: undefined,
            symptomId: undefined,
            hiddenRootCauseId: undefined,
            faultIdentified: undefined,
          },
          revenueEarned: 0,
          faultTriggered: null,
          patronAbandoned: false,
          rebootCompleted: true,
        };
      }

      return {
        machine: {
          ...machine,
          rebootRemainingSec,
        },
        revenueEarned: 0,
        faultTriggered: null,
        patronAbandoned: false,
        rebootCompleted: false,
      };
    }

    case 'IDLE':
    case 'DIAGNOSING':
    case 'AWAITING_PART':
    case 'AWAITING_INSPECTOR':
    case 'REPAIRING':
    case 'JACKPOT_LOCKUP':
    case 'PARTS_DONOR':
    case 'OUT_OF_SERVICE':
    case 'POWERED_OFF':
      return {
        machine,
        revenueEarned: 0,
        faultTriggered: null,
        patronAbandoned: false,
        rebootCompleted: false,
      };

    default: {
      const _exhaustive: never = machine.state;
      throw new Error(`Unhandled machine state: ${String(_exhaustive)}`);
    }
  }
}
