import type { CabinetFacing, CabinetModelId, CabinetType, DenomValue, Grid, GridPos, Machine, SimEventKind, SimState, SlotTech } from './types';
import {
  CABINET_TYPE_DEFS,
  HIGH_LIMIT_DENOM_THRESHOLD,
  deriveLegacyModelId,
  formatDenom,
  getDefaultParHoldForMachine,
  getEffectiveCabinetType,
  getEffectiveDenom,
  getEffectiveMaxBet,
  getMachineJackpotProfile,
  isValidDenom,
  mapLegacyModelToCabinetType,
  mapLegacyModelToDenom,
} from './cabinetConfig';
import { appendFloorLog, appendPatronLog, appendTechLog } from './activityLog';
import { emitPaLine } from './flavor';
import { appendStaffLog } from './staffLog';
import { recordTerrariumHandpay } from './terrariumLoop';
import {
  GUEST_TUNING,
  applyJackpotHappinessAura,
  clampHappiness,
  enrollGuestOnHandPay,
  getPatronHappiness,
  kickGuestFromMachine,
} from './guests';
import { appendMealEntry, getStaffInitials } from './meal';
import { releaseTechAssignments } from './overrides';
import { findPath, isInBounds, isWalkableTile } from './pathfinding';
import { sendPatronLeaving } from './patron';
import { getMainCagePayoutBuffer, getOnDutyRoomStaff } from './roomConfig';
import { recordShiftMetric } from './shiftConfig';
import { grantTipBoost } from './techHelpers';

export const CABINET_FACINGS: readonly CabinetFacing[] = ['N', 'E', 'S', 'W'];

export const FACING_OFFSETS: Readonly<Record<CabinetFacing, GridPos>> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

export const PAR_HOLD_TUNING = {
  minParHoldPct: 3,
  maxParHoldPct: 14,
  stepPct: 0.5,
  spinIntervalSec: 2.5,
  bigWinChance: 0.03,
  bigWinMinMult: 1.2,
  bigWinSpanMult: 1.6,
  minEconomyBalance: 0.5,
  maxEconomyBalance: 2.5,
  economyBalanceStep: 0.25,
  defaultEconomyBalance: 1.0,
  minEffectiveHoldPct: 1,
  maxEffectiveHoldPct: 35,
  minBasePayoutRatio: 0.1,
  handPayDurationSec: 6,
  maxEvents: 40,
} as const;

export interface CabinetModelDef {
  readonly id: CabinetModelId;
  readonly label: string;
  readonly shortLabel: string;
  readonly cost: number;
  readonly defaultParHoldPct: number;
  readonly coinInPerSec: number;
  readonly jackpotThreshold: number;
  readonly jackpotChancePerSpin: number;
  readonly jackpotMin: number;
  readonly jackpotMax: number;
  readonly trimColor: number;
  readonly themes: readonly string[];
}

export const CABINET_MODELS: Readonly<Record<CabinetModelId, CabinetModelDef>> = {
  penny: {
    id: 'penny',
    label: 'Penny',
    shortLabel: '1¢',
    cost: 400,
    defaultParHoldPct: 11,
    coinInPerSec: 12,
    jackpotThreshold: 1200,
    jackpotChancePerSpin: 0.0004,
    jackpotMin: 1200,
    jackpotMax: 1650,
    trimColor: 0xd97706,
    themes: ['Lucky 7s', 'Triple Cherry', 'Bell Ringer', 'Golden Horseshoe', 'Copper Mine'],
  },
  video: {
    id: 'video',
    label: 'Video',
    shortLabel: 'VID',
    cost: 500,
    defaultParHoldPct: 8,
    coinInPerSec: 25,
    jackpotThreshold: 1200,
    jackpotChancePerSpin: 0.0007,
    jackpotMin: 1250,
    jackpotMax: 2400,
    trimColor: 0x38bdf8,
    themes: ["Pharaoh's Fortune", 'Neon Nights', "Dragon's Pearl", 'Wild Frontier', 'Midnight Express'],
  },
  high_limit: {
    id: 'high_limit',
    label: 'High Limit',
    shortLabel: 'HL',
    cost: 1200,
    defaultParHoldPct: 4.5,
    coinInPerSec: 65,
    jackpotThreshold: 2500,
    jackpotChancePerSpin: 0.001,
    jackpotMin: 2500,
    jackpotMax: 5200,
    trimColor: 0xfbbf24,
    themes: ['Diamond Reserve', 'Royal Crown', 'Velvet Vault', 'Sovereign Gold', 'Black Tie'],
  },
};

export const CABINET_MODEL_IDS: readonly CabinetModelId[] = ['penny', 'video', 'high_limit'];

function emitCabinetEvent(state: SimState, x: number, y: number, text: string, kind: SimEventKind): void {
  state.events.push({
    id: `cab-${Math.round(state.elapsedSec * 100)}-${state.events.length}`,
    x, y, text, kind,
  });
  if (state.events.length > PAR_HOLD_TUNING.maxEvents) {
    state.events.splice(0, state.events.length - PAR_HOLD_TUNING.maxEvents);
  }
}

export function getCabinetModel(modelId?: CabinetModelId): CabinetModelDef {
  return CABINET_MODELS[modelId ?? 'video'];
}

export function rotateFacing(facing: CabinetFacing = 'S'): CabinetFacing {
  const idx = CABINET_FACINGS.indexOf(facing);
  return CABINET_FACINGS[(idx + 1) % CABINET_FACINGS.length];
}

export function getCabinetFrontTile(pos: GridPos, facing: CabinetFacing = 'S'): GridPos {
  const off = FACING_OFFSETS[facing];
  return { x: pos.x + off.x, y: pos.y + off.y };
}

export function findCabinetInteractionTile(
  grid: Grid,
  from: GridPos,
  machine: Pick<Machine, 'pos' | 'facing'>,
): GridPos | null {
  const fromTile = { x: Math.round(from.x), y: Math.round(from.y) };
  const front = getCabinetFrontTile(machine.pos, machine.facing ?? 'S');
  if (!isInBounds(grid, front) || !isWalkableTile(grid, front)) return null;
  if (front.x === fromTile.x && front.y === fromTile.y) return front;
  const path = findPath(grid, fromTile, front);
  return path.length > 0 ? front : null;
}

export function pickThemeName(modelId: CabinetModelId, index: number): string {
  const themes = CABINET_MODELS[modelId].themes;
  const safe = Math.abs(Math.floor(index)) % themes.length;
  return themes[safe];
}

export function getCabinetDisplayName(
  machine: Pick<Machine, 'id' | 'themeName' | 'modelId'>,
): string {
  return machine.themeName && machine.themeName.trim().length > 0
    ? machine.themeName
    : machine.id.toUpperCase();
}

export function clampParHoldPct(pct: number): number {
  if (!Number.isFinite(pct)) return CABINET_MODELS.video.defaultParHoldPct;
  const stepped = Math.round(pct / PAR_HOLD_TUNING.stepPct) * PAR_HOLD_TUNING.stepPct;
  return Math.max(PAR_HOLD_TUNING.minParHoldPct, Math.min(PAR_HOLD_TUNING.maxParHoldPct, stepped));
}

export function clampEconomyBalance(value: number): number {
  if (!Number.isFinite(value)) return PAR_HOLD_TUNING.defaultEconomyBalance;
  const stepped = Math.round(value / PAR_HOLD_TUNING.economyBalanceStep) * PAR_HOLD_TUNING.economyBalanceStep;
  return Math.max(PAR_HOLD_TUNING.minEconomyBalance, Math.min(PAR_HOLD_TUNING.maxEconomyBalance, stepped));
}

export function getEffectiveParHoldPct(
  machine: Pick<Machine, 'modelId' | 'parHoldPct' | 'cabinetType' | 'denom'>,
): number {
  if (typeof machine.parHoldPct === 'number' && Number.isFinite(machine.parHoldPct)) {
    return clampParHoldPct(machine.parHoldPct);
  }
  return getDefaultParHoldForMachine(machine);
}

export interface CabinetHoldMetrics {
  readonly parHoldPct: number;
  readonly totalCoinIn: number;
  readonly totalPayouts: number;
  readonly theoWin: number;
  readonly actualWin: number;
  readonly actualHoldPct: number;
  readonly variancePct: number;
}

export function getCabinetHoldMetrics(
  machine: Pick<Machine, 'modelId' | 'parHoldPct' | 'cabinetType' | 'denom' | 'totalCoinIn' | 'totalPayouts' | 'totalRevenue'>,
): CabinetHoldMetrics {
  const parHoldPct = getEffectiveParHoldPct(machine);
  const totalCoinIn = typeof machine.totalCoinIn === 'number' && Number.isFinite(machine.totalCoinIn)
    ? Math.max(0, machine.totalCoinIn)
    : 0;
  const totalPayouts = typeof machine.totalPayouts === 'number' && Number.isFinite(machine.totalPayouts)
    ? Math.max(0, machine.totalPayouts)
    : 0;
  const theoWin = totalCoinIn * (parHoldPct / 100);
  const actualWin = totalCoinIn > 0 || totalPayouts > 0
    ? totalCoinIn - totalPayouts
    : (machine.totalRevenue ?? 0);
  const actualHoldPct = totalCoinIn > 0 ? (actualWin / totalCoinIn) * 100 : parHoldPct;
  const variancePct = actualHoldPct - parHoldPct;
  return { parHoldPct, totalCoinIn, totalPayouts, theoWin, actualWin, actualHoldPct, variancePct };
}

export function ensureMachineTask30Fields(machine: Machine): Machine {
  const legacyModelId = machine.modelId;
  const cabinetType: CabinetType = machine.cabinetType ?? mapLegacyModelToCabinetType(legacyModelId);
  const denom: DenomValue = machine.denom !== undefined && isValidDenom(machine.denom)
    ? machine.denom
    : mapLegacyModelToDenom(legacyModelId);
  const modelId: CabinetModelId = legacyModelId ?? deriveLegacyModelId(denom);
  const maxBet: number = typeof machine.maxBet === 'number' && Number.isFinite(machine.maxBet) && machine.maxBet >= 1
    ? Math.round(machine.maxBet)
    : CABINET_TYPE_DEFS[cabinetType].defaultMaxBet;
  const facing: CabinetFacing = machine.facing ?? 'S';
  const numMatch = /\d+/.exec(machine.id);
  const idx = numMatch ? Math.max(0, Number(numMatch[0]) - 1) : 0;
  const themeName = machine.themeName ?? pickThemeName(modelId, idx);
  const parHoldPct = machine.parHoldPct ?? getDefaultParHoldForMachine({ modelId, cabinetType, denom });
  const totalCoinIn = typeof machine.totalCoinIn === 'number' ? machine.totalCoinIn : 0;
  const totalPayouts = typeof machine.totalPayouts === 'number' ? machine.totalPayouts : 0;
  const spinAccumSec = typeof machine.spinAccumSec === 'number' ? machine.spinAccumSec : 0;

  if (
    machine.modelId === modelId &&
    machine.cabinetType === cabinetType &&
    machine.denom === denom &&
    machine.maxBet === maxBet &&
    machine.facing === facing &&
    machine.themeName === themeName &&
    machine.parHoldPct === parHoldPct &&
    machine.totalCoinIn === totalCoinIn &&
    machine.totalPayouts === totalPayouts &&
    machine.spinAccumSec === spinAccumSec
  ) {
    return machine;
  }
  return {
    ...machine,
    modelId,
    cabinetType,
    denom,
    maxBet,
    facing,
    themeName,
    parHoldPct,
    totalCoinIn,
    totalPayouts,
    spinAccumSec,
  };
}

export function rotateCabinet(
  state: SimState,
  machineId: string,
  allowInstalled = false,
): CabinetFacing | null {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return null;
  const machine = state.machines[idx];
  if (!allowInstalled && !machine.pendingInstall) return null;
  const nextFacing = rotateFacing(machine.facing ?? 'S');
  state.machines[idx] = { ...machine, facing: nextFacing };
  return nextFacing;
}

export function setCabinetParHold(
  state: SimState,
  machineId: string,
  newParPct: number,
): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return false;
  const machine = state.machines[idx];
  const prevPar = getEffectiveParHoldPct(machine);
  const nextPar = clampParHoldPct(newParPct);
  if (Math.abs(nextPar - prevPar) < 1e-6) return false;

  if (machine.patronId !== null) {
    kickGuestFromMachine(state, machineId, 'hard_tilt');
  } else {
    for (const patron of state.patrons) {
      if (patron.targetMachineId === machineId && patron.state === 'WALKING_TO_CABINET') {
        sendPatronLeaving(patron, state.grid);
      }
    }
  }

  const latest = state.machines[idx];
  const note = `PAR ${prevPar}% -> ${nextPar}%`;
  const nextState = latest.state === 'IN_USE' ? 'IDLE' : latest.state;
  const updated: Machine = {
    ...latest,
    state: nextState,
    patronId: latest.state === 'IN_USE' ? null : latest.patronId,
    parHoldPct: nextPar,
    parChangeNote: note,
    needsCoinTest: true,
    coinTestQueued: false,
    coinTestReason: 'SECURE_SETTING',
    coinTestOrigin: 'config',
    lastAudited: undefined,
    mealLog: [...(latest.mealLog ?? [])],
  };
  appendMealEntry(updated, {
    timestampSec: state.elapsedSec,
    initials: 'OP',
    role: 'player',
    authorRole: 'player',
    reason: 'PAR_CHANGE',
    note: `${note} (Coin Test req)`,
  });
  state.machines[idx] = updated;
  appendFloorLog(state, {
    category: 'cabinet',
    tone: 'warn',
    action: 'PAR CHANGE',
    detail: `${updated.id.toUpperCase()} ${note} (Coin Test req)`,
    machineId: updated.id,
  });
  emitCabinetEvent(state, updated.pos.x, updated.pos.y, note, 'warn');
  return true;
}

export function setMachineDenom(
  state: SimState,
  machineId: string,
  newDenom: DenomValue,
): boolean {
  if (!isValidDenom(newDenom)) return false;
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return false;
  const machine = state.machines[idx];
  if (machine.pendingInstall || machine.pendingRemoval) return false;

  const prevDenom = getEffectiveDenom(machine);
  if (newDenom === prevDenom) return false;

  if (machine.patronId !== null) {
    kickGuestFromMachine(state, machineId, 'hard_tilt');
  } else {
    for (const patron of state.patrons) {
      if (patron.targetMachineId === machineId && patron.state === 'WALKING_TO_CABINET') {
        sendPatronLeaving(patron, state.grid);
      }
    }
  }

  const latest = state.machines[idx];
  const crossedHighLimit =
    (prevDenom >= HIGH_LIMIT_DENOM_THRESHOLD) !== (newDenom >= HIGH_LIMIT_DENOM_THRESHOLD);
  const note = `DENOM ${formatDenom(prevDenom)} -> ${formatDenom(newDenom)}`;
  const nextState = latest.state === 'IN_USE' ? 'IDLE' : latest.state;
  const updated: Machine = {
    ...latest,
    state: nextState,
    patronId: latest.state === 'IN_USE' ? null : latest.patronId,
    cabinetType: getEffectiveCabinetType(latest),
    denom: newDenom,
    maxBet: getEffectiveMaxBet(latest),
    modelId: deriveLegacyModelId(newDenom),
    parChangeNote: note,
    needsCoinTest: true,
    coinTestQueued: false,
    coinTestReason: 'CONVERSION',
    coinTestOrigin: 'config',
    lastAudited: undefined,
    ...(crossedHighLimit ? { denomGamingSealRequired: true } : {}),
    mealLog: [...(latest.mealLog ?? [])],
  };
  appendMealEntry(updated, {
    timestampSec: state.elapsedSec,
    initials: 'OP',
    role: 'player',
    authorRole: 'player',
    reason: 'DENOM_CHANGE',
    note: `${note} (Coin Test req${crossedHighLimit ? ' · Gaming seal' : ''})`,
  });
  state.machines[idx] = updated;
  appendFloorLog(state, {
    category: 'cabinet',
    tone: 'warn',
    action: 'DENOM CHANGE',
    detail: `${updated.id.toUpperCase()} ${note} (Coin Test req${crossedHighLimit ? ' · Gaming seal' : ''})`,
    machineId: updated.id,
  });
  emitCabinetEvent(state, updated.pos.x, updated.pos.y, `DENOM ${formatDenom(newDenom)}`, 'warn');
  return true;
}

export function triggerJackpotLockup(
  state: SimState,
  machineId: string,
  amount?: number,
): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return false;
  const machine = state.machines[idx];
  if (machine.pendingInstall || machine.pendingRemoval) return false;

  const jp = getMachineJackpotProfile(machine);
  const payout = Math.round(amount !== undefined && amount > 0 ? amount : jp.threshold);

  for (const tech of state.techs) {
    if (
      tech.floorJob?.machineId === machineId ||
      (tech.assignedTicketId !== null &&
        state.tickets.some((t) => t.id === tech.assignedTicketId && t.machineId === machineId && t.status !== 'RESOLVED'))
    ) {
      releaseTechAssignments(state, tech);
      tech.state = 'IDLE';
    }
  }

  for (const ticket of state.tickets) {
    if (ticket.machineId === machineId && ticket.status !== 'RESOLVED') {
      ticket.status = 'RESOLVED';
      ticket.assignedTechId = null;
      ticket.needsEscalation = false;
    }
  }

  const lowCash = state.cash + getMainCagePayoutBuffer(state) < payout;
  const updated: Machine = {
    ...machine,
    state: 'JACKPOT_LOCKUP',
    activeFaultId: null,
    assignedTechId: null,
    pendingPayoutAmount: payout,
    needsPayout: lowCash,
    frustrationSec: 0,
    faultRollElapsedSec: 0,
  };
  state.machines[idx] = updated;
  const [cashier] = getOnDutyRoomStaff(state, 'main_cage');
  if (cashier) {
    appendTechLog(
      state,
      cashier,
      'PREP PAYOUT',
      `Prepared $${payout.toLocaleString()} hand-pay tray for ${updated.id.toUpperCase()}`,
      'info',
      updated.id,
    );
  }
  appendFloorLog(state, {
    category: 'cabinet',
    tone: lowCash ? 'warn' : 'ok',
    action: 'JACKPOT',
    detail: `${updated.id.toUpperCase()} lockup $${payout.toLocaleString()}${lowCash ? ' (low cash)' : ''}`,
    machineId: updated.id,
  });
  emitCabinetEvent(
    state,
    updated.pos.x,
    updated.pos.y,
    `+$${payout.toLocaleString()}!`,
    lowCash ? 'warn' : 'cash',
  );
  emitPaLine(state, 'win', { priority: 'high' });
  return true;
}

export function completeHandPay(
  state: SimState,
  machineId: string,
  tech: SlotTech,
): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId && m.state === 'JACKPOT_LOCKUP');
  if (idx === -1) return false;
  const machine = state.machines[idx];
  const payout = Math.max(0, Math.round(machine.pendingPayoutAmount ?? getMachineJackpotProfile(machine).threshold));

  if (state.cash + getMainCagePayoutBuffer(state) < payout) {
    state.machines[idx] = { ...machine, needsPayout: true, assignedTechId: null };
    emitCabinetEvent(state, machine.pos.x, machine.pos.y, 'NEEDS PAYOUT', 'error');
    return false;
  }

  state.cash -= payout;
  recordShiftMetric(state, 'actualWin', -payout);
  const nextCoinIn = machine.totalCoinIn ?? 0;
  const nextPayouts = (machine.totalPayouts ?? 0) + payout;
  const nextActualWin = nextCoinIn - nextPayouts;
  const updated: Machine = {
    ...machine,
    state: 'IDLE',
    patronId: null,
    assignedTechId: null,
    pendingPayoutAmount: undefined,
    needsPayout: false,
    totalPayouts: nextPayouts,
    totalRevenue: nextActualWin,
    metrics: {
      ...machine.metrics,
      totalRevenue: nextActualWin,
    },
    mealLog: [...(machine.mealLog ?? [])],
  };

  if (machine.patronId !== null) {
    enrollGuestOnHandPay(state, machine.patronId);
    const patron = state.patrons.find((p) => p.id === machine.patronId && p.state !== 'LEAVING');
    if (patron) {
      patron.happiness = clampHappiness(getPatronHappiness(patron) + GUEST_TUNING.fastHandPayBonus);
      appendPatronLog(
        state,
        patron,
        'HAND-PAY',
        `Paid $${payout.toLocaleString()} jackpot on ${machine.id.toUpperCase()} by ${tech.name}`,
        'ok',
        machine.id,
      );
      applyJackpotHappinessAura(state, machine.pos, patron.id);
      sendPatronLeaving(patron, state.grid);
    }
  } else {
    applyJackpotHappinessAura(state, machine.pos);
  }

  appendTechLog(
    state,
    tech,
    'HAND-PAY',
    `Completed $${payout.toLocaleString()} hand-pay on ${machine.id.toUpperCase()}`,
    'ok',
    machine.id,
  );
  appendStaffLog(state, {
    tech,
    kind: 'action',
    summary: `Hand-pay cleared $${payout.toLocaleString()} on ${machine.id.toUpperCase()}`,
    machineId: machine.id,
    tags: ['action', 'handpay', 'clean'],
  });
  const [cashier] = getOnDutyRoomStaff(state, 'main_cage');
  if (cashier) {
    appendTechLog(
      state,
      cashier,
      'VERIFIED PAYOUT',
      `Verified $${payout.toLocaleString()} hand-pay on ${updated.id.toUpperCase()} (faster clear)`,
      'ok',
      updated.id,
    );
    appendStaffLog(state, {
      tech: cashier,
      kind: 'action',
      summary: `Verified $${payout.toLocaleString()} payout on ${updated.id.toUpperCase()}`,
      machineId: updated.id,
      tags: ['action', 'cage', 'handpay'],
    });
  }
  appendMealEntry(updated, {
    timestampSec: state.elapsedSec,
    initials: getStaffInitials(tech),
    role: tech.role,
    authorRole: tech.role,
    reason: 'HAND_PAY',
    note: `${machine.id.toUpperCase()} Hand-pay $${payout.toLocaleString()}`,
  });
  state.machines[idx] = updated;
  tech.serviceCallsCompleted = (tech.serviceCallsCompleted ?? 0) + 1;
  if (tech.role === 'attendant') {
    grantTipBoost(tech, state);
  }
  emitCabinetEvent(state, updated.pos.x, updated.pos.y, `PAID $${payout.toLocaleString()}`, 'repair');
  recordTerrariumHandpay(state);
  return true;
}
