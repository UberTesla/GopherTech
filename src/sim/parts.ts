import type { Grid, GridPos, Machine, PartOrder, PartStock, PartType, SimState, SlotTech } from './types';
import { appendFloorLog, appendTechLog } from './activityLog';
import { isHighLimitMachine } from './cabinetConfig';
import { findCabinetInteractionTile } from './cabinets';
import { FAULTS_BY_ID, getEffectiveRepairTime } from './faults';
import { emitFloorEvent } from './floorActions';
import { recordManualIntervention } from './terrariumLoop';
import { getEffectivePartPriceMultiplier, getEffectiveStandardOrderEtaMultiplier } from './floorEventConfig';
import { appendMealEntry, getStaffInitials } from './meal';
import { setAwaitingPart, startDiagnosis, startRepair } from './machine';
import { recordOpsMetric } from './metrics';
import { autoClearOosForPart } from './overrides';
import { findEntranceTile } from './patron';
import { getEffectiveAutoRestockMode } from './policyConfig';
import { getPartParLevel, isTaskCategoryActiveWithinCap } from './priorities';
import { getBreakRoomRecoveryMultiplier } from './roomConfig';
import { isTechOnDuty } from './shiftConfig';
import { appendStaffLog } from './staffLog';
import {
  PART_COSTS,
  TECH_TUNING,
  advanceAlongPath,
  clampStat,
  drainStamina,
  findNearestTilePath,
  isAdjacentToPartsCage,
  isOnBreakRoom,
} from './techHelpers';

export const PARTS_TUNING = {
  standardEtaSec: 75,
  rushEtaSec: 18,
  rushCostMultiplier: 1.75,
  salvageRefundRatio: 0.25,
  refurbFeeRatio: 0.15,
  baseRefurbSec: 12,
  tuitionMaxBreakChance: 0.35,
  tuitionXpBoost: 40,
  timerEpsilonSec: 1e-9,
} as const;

export const PART_TYPES: readonly PartType[] = [
  'PRINTER_PAPER',
  'BUTTON_PACK',
  'BILL_VALIDATOR',
  'TOUCHSCREEN',
  'POWER_SUPPLY',
];

export const STARTER_PARTS_STOCK: Readonly<Record<PartType, PartStock>> = {
  PRINTER_PAPER: { good: 10, broken: 0 },
  BILL_VALIDATOR: { good: 3, broken: 0 },
  BUTTON_PACK: { good: 4, broken: 0 },
  TOUCHSCREEN: { good: 2, broken: 0 },
  POWER_SUPPLY: { good: 2, broken: 0 },
};

let orderCounter = 0;

export const isConsumablePart = (partType: PartType): boolean => partType === 'PRINTER_PAPER';

export function createDefaultPartsInventory(): Record<PartType, PartStock> {
  return {
    PRINTER_PAPER: { ...STARTER_PARTS_STOCK.PRINTER_PAPER },
    BILL_VALIDATOR: { ...STARTER_PARTS_STOCK.BILL_VALIDATOR },
    BUTTON_PACK: { ...STARTER_PARTS_STOCK.BUTTON_PACK },
    TOUCHSCREEN: { ...STARTER_PARTS_STOCK.TOUCHSCREEN },
    POWER_SUPPLY: { ...STARTER_PARTS_STOCK.POWER_SUPPLY },
  };
}

export function getPartOrderCost(
  partType: PartType,
  qty: number,
  rush: boolean,
  priceMultiplier = 1,
): number {
  const baseUnit = rush
    ? Math.round(PART_COSTS[partType] * PARTS_TUNING.rushCostMultiplier)
    : PART_COSTS[partType];
  const unit = priceMultiplier === 1 ? baseUnit : Math.round(baseUnit * priceMultiplier);
  return unit * qty;
}

export function getPartSalvageValue(partType: PartType): number {
  return Math.max(1, Math.round(PART_COSTS[partType] * PARTS_TUNING.salvageRefundRatio));
}

export function getPartRefurbCost(partType: PartType): number {
  return Math.max(1, Math.round(PART_COSTS[partType] * PARTS_TUNING.refurbFeeRatio));
}

export function findPartsCageTile(grid: Grid): GridPos {
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      if (grid.tiles[y]?.[x]?.type === 'parts_cage') return { x, y };
    }
  }
  return findEntranceTile(grid);
}

export function orderPart(
  state: SimState,
  partType: PartType,
  qty = 1,
  rush = false,
  eventText?: string,
): PartOrder | null {
  if (!Number.isInteger(qty) || qty < 1) return null;
  const priceMult = getEffectivePartPriceMultiplier(state);
  const cost = getPartOrderCost(partType, qty, rush, priceMult);
  if (state.cash < cost) return null;

  state.cash -= cost;
  recordOpsMetric(state, 'partsOrdered', qty);
  const existing = state.partOrders.find((o) => o.partType === partType && o.rush === rush);
  if (existing) {
    const prevCost = existing.cost ?? getPartOrderCost(existing.partType, existing.qty, existing.rush);
    existing.qty += qty;
    existing.cost = prevCost + cost;
    const cage = findPartsCageTile(state.grid);
    appendFloorLog(state, {
      category: 'parts',
      tone: 'info',
      action: eventText === 'AUTO-ORDER' ? 'AUTO-ORDER' : 'ORDER',
      detail: `+${qty} ${partType.replaceAll('_', ' ')} (${rush ? 'Rush' : 'Std'}, -$${cost})`,
    });
    emitFloorEvent(state, cage.x, cage.y, eventText ?? (rush ? 'RUSH ORDER' : 'PART ORDERED'), 'warn');
    return existing;
  }

  const etaMult = rush ? 1 : getEffectiveStandardOrderEtaMultiplier(state);
  const etaSec = Math.round(
    (rush ? PARTS_TUNING.rushEtaSec : PARTS_TUNING.standardEtaSec) * etaMult,
  );
  let id: string;
  do {
    orderCounter += 1;
    id = `order-${orderCounter}-${Math.round(state.elapsedSec * 10)}`;
  } while (state.partOrders.some((o) => o.id === id));
  const order: PartOrder = {
    id,
    partType,
    qty,
    etaSec,
    totalEtaSec: etaSec,
    rush,
    cost,
  };
  state.partOrders.push(order);

  const cage = findPartsCageTile(state.grid);
  appendFloorLog(state, {
    category: 'parts',
    tone: 'info',
    action: eventText === 'AUTO-ORDER' ? 'AUTO-ORDER' : 'ORDER',
    detail: `${qty}× ${partType.replaceAll('_', ' ')} (${rush ? 'Rush' : 'Std'}, -$${cost})`,
  });
  emitFloorEvent(state, cage.x, cage.y, eventText ?? (rush ? 'RUSH ORDER' : 'PART ORDERED'), 'warn');
  return order;
}

export function cancelPartOrder(state: SimState, orderId: string): boolean {
  const idx = state.partOrders.findIndex((o) => o.id === orderId);
  if (idx === -1) return false;

  const [order] = state.partOrders.splice(idx, 1);
  const refund = order.cost ?? getPartOrderCost(order.partType, order.qty, order.rush);
  state.cash += refund;

  const cage = findPartsCageTile(state.grid);
  appendFloorLog(state, {
    category: 'parts',
    tone: 'warn',
    action: 'CANCEL ORDER',
    detail: `Cancelled ${order.qty}× ${order.partType.replaceAll('_', ' ')} (+$${refund})`,
  });
  emitFloorEvent(state, cage.x, cage.y, 'ORDER CANCELLED', 'warn');
  return true;
}

export function tickPartOrders(state: SimState, dtSec: number): void {
  if (dtSec <= 0 || state.partOrders.length === 0) return;
  const cage = findPartsCageTile(state.grid);
  const remaining: PartOrder[] = [];

  for (const order of state.partOrders) {
    order.etaSec = Math.max(0, order.etaSec - dtSec);
    if (order.etaSec <= PARTS_TUNING.timerEpsilonSec) {
      state.partsInventory[order.partType].good += order.qty;
      appendFloorLog(state, {
        category: 'parts',
        tone: 'ok',
        action: 'DELIVERED',
        detail: `${order.qty}× ${order.partType.replaceAll('_', ' ')} arrived`,
      });
      emitFloorEvent(state, cage.x, cage.y, 'PARTS ARRIVED', 'repair');
      autoClearOosForPart(state, order.partType);
    } else {
      remaining.push(order);
    }
  }
  state.partOrders = remaining;
}

export function recycleBrokenPart(state: SimState, partType: PartType, qty = 1): boolean {
  if (!Number.isInteger(qty) || qty < 1 || isConsumablePart(partType)) return false;
  const stock = state.partsInventory[partType];
  if (stock.broken < qty) return false;

  stock.broken -= qty;
  const credit = getPartSalvageValue(partType) * qty;
  state.cash += credit;
  const cage = findPartsCageTile(state.grid);
  appendFloorLog(state, {
    category: 'parts',
    tone: 'ok',
    action: 'RECYCLED',
    detail: `${qty}× ${partType.replaceAll('_', ' ')} core (+$${credit})`,
  });
  emitFloorEvent(state, cage.x, cage.y, `RECYCLED +$${credit}`, 'cash');
  return true;
}

function findNextRefurbCandidate(state: SimState): PartType | null {
  for (const part of PART_TYPES) {
    if (isConsumablePart(part)) continue;
    if (state.partsInventory[part].broken > 0 && state.cash >= getPartRefurbCost(part)) {
      return part;
    }
  }
  return null;
}

function startBenchRefurb(tech: SlotTech, state: SimState, part: PartType): boolean {
  const fee = getPartRefurbCost(part);
  if (state.partsInventory[part].broken <= 0 || state.cash < fee) return false;
  state.cash -= fee;
  state.partsInventory[part].broken -= 1;
  tech.refurbPart = part;
  tech.state = 'REPAIRING';
  tech.path = [];
  tech.actionRemainingSec = PARTS_TUNING.baseRefurbSec * (1 - clampStat(tech.skill) / 200);
  tech.actionTotalSec = tech.actionRemainingSec;
  return true;
}

export function tryStartBenchRefurb(tech: SlotTech, state: SimState): boolean {
  if (tech.role !== 'bench_tech' || !isTechOnDuty(state, tech) || !isTaskCategoryActiveWithinCap(state, tech, 'BENCH_REPAIR')) {
    return false;
  }
  const part = findNextRefurbCandidate(state);
  if (part === null) return false;
  if (isAdjacentToPartsCage(state.grid, tech.pos)) {
    if (startBenchRefurb(tech, state, part)) {
      tech.override = undefined;
      return true;
    }
    return false;
  }
  const path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true);
  if (path === null) return false;
  tech.refurbPart = part;
  tech.path = path;
  tech.state = 'WALKING_TO_PARTS';
  tech.override = undefined;
  return true;
}

export function runBenchAutoRestock(state: SimState): PartOrder[] {
  const mode = getEffectiveAutoRestockMode(state);
  if (mode === 'off') return [];
  const hasActiveBench = state.techs.some(
    (t) =>
      t.role === 'bench_tech' &&
      isTechOnDuty(state, t) &&
      t.state !== 'RESTING' &&
      isTaskCategoryActiveWithinCap(state, t, 'ORDERS'),
  );
  if (!hasActiveBench) return [];

  const placed: PartOrder[] = [];
  if (mode === 'rush_critical') {
    for (const part of PART_TYPES) {
      if (state.partsInventory[part].good > 0) continue;
      const neededByHighLimit = state.machines.some(
        (m) =>
          isHighLimitMachine(m) &&
          m.activeFaultId !== null &&
          FAULTS_BY_ID[m.activeFaultId].requiredPart === part,
      );
      if (!neededByHighLimit) continue;
      const hasRushInFlight = state.partOrders.some((o) => o.partType === part && o.rush);
      if (hasRushInFlight) continue;
      const rushCost = getPartOrderCost(part, 1, true);
      if (state.cash < rushCost) continue;
      const rushOrder = orderPart(state, part, 1, true, 'AUTO-RUSH');
      if (rushOrder) placed.push(rushOrder);
    }
  }

  for (const part of PART_TYPES) {
    const parLevel = getPartParLevel(state, part);
    if (parLevel <= 0) continue;
    const inFlightQty = state.partOrders
      .filter((o) => o.partType === part)
      .reduce((sum, o) => sum + o.qty, 0);
    const gap = parLevel - (state.partsInventory[part].good + inFlightQty);
    if (gap <= 0) continue;
    const cost = getPartOrderCost(part, gap, false);
    if (state.cash < cost) continue;
    const order = orderPart(state, part, gap, false, 'AUTO-ORDER');
    if (order) {
      placed.push(order);
      const bench = state.techs.find((t) => t.role === 'bench_tech' && isTechOnDuty(state, t));
      if (bench) {
        appendStaffLog(state, {
          tech: bench,
          kind: 'action',
          summary: `Auto-ordered ${gap}× ${part.replaceAll('_', ' ')}`,
          tags: ['action', 'restock', 'auto'],
        });
      }
    }
  }
  return placed;
}

export function tickBenchTech(tech: SlotTech, dtSec: number, state: SimState): SlotTech {
  if (dtSec <= 0) return tech;

  switch (tech.state) {
    case 'IDLE': {
      if (
        tech.override?.kind === 'MOVE_TO_TILE' ||
        tech.override?.kind === 'ASSIGN_MACHINE' ||
        tech.override?.kind === 'FORCE_REST'
      ) {
        tech.override = undefined;
      } else if (
        tech.override?.kind === 'RETURN_TO_FLOOR' &&
        tech.stamina >= TECH_TUNING.lowStaminaThreshold
      ) {
        tech.override = undefined;
      }
      if (tech.stamina < TECH_TUNING.lowStaminaThreshold && tech.override?.kind !== 'RETURN_TO_FLOOR') {
        const path = findNearestTilePath(state.grid, tech.pos, 'break_room', false);
        if (path !== null) {
          tech.path = path;
          tech.state = 'RESTING';
        }
        return tech;
      }
      tryStartBenchRefurb(tech, state);
      return tech;
    }

    case 'WALKING_TO_PARTS': {
      if (tech.path.length > 0) {
        drainStamina(tech, TECH_TUNING.walkStaminaDrainPerSec, dtSec);
        advanceAlongPath(tech, dtSec);
      }
      if (tech.path.length > 0) return tech;
      if (!isAdjacentToPartsCage(state.grid, tech.pos)) {
        tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
        return tech;
      }
      const part = tech.refurbPart ?? findNextRefurbCandidate(state);
      if (!part || !startBenchRefurb(tech, state, part)) {
        tech.refurbPart = null;
        tech.state = 'IDLE';
      }
      return tech;
    }

    case 'REPAIRING': {
      const part = tech.refurbPart;
      if (!part) {
        tech.state = 'IDLE';
        tech.actionRemainingSec = 0;
        tech.actionTotalSec = 0;
        return tech;
      }
      drainStamina(tech, TECH_TUNING.workStaminaDrainPerSec, dtSec);
      tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
      if (tech.actionRemainingSec > PARTS_TUNING.timerEpsilonSec) return tech;

      state.partsInventory[part].good += 1;
      recordOpsMetric(state, 'partsRefurbed', 1);
      appendStaffLog(state, {
        tech,
        kind: 'action',
        summary: `Refurbished 1× ${part.replaceAll('_', ' ')} core`,
        tags: ['action', 'bench_refurb', 'clean'],
      });
      appendTechLog(state, tech, 'REFURBISHED', `Refurbished 1× ${part.replaceAll('_', ' ')} core`, 'ok');
      emitFloorEvent(state, tech.pos.x, tech.pos.y, 'REFURBISHED!', 'repair');
      autoClearOosForPart(state, part);
      tech.refurbPart = null;
      tech.actionRemainingSec = 0;
      tech.actionTotalSec = 0;
      tech.state = 'IDLE';
      return tech;
    }

    case 'RESTING': {
      if (tech.path.length > 0) {
        advanceAlongPath(tech, dtSec);
        return tech;
      }
      if (isOnBreakRoom(state.grid, tech.pos)) {
        const regen = TECH_TUNING.staminaRecoverPerSec * getBreakRoomRecoveryMultiplier(state);
        tech.stamina = Math.min(TECH_TUNING.maxStat, tech.stamina + regen * dtSec);
        if (tech.stamina >= TECH_TUNING.restExitStamina) {
          if (tech.override?.kind === 'FORCE_REST') tech.override = undefined;
          tech.state = 'IDLE';
        }
      } else {
        tech.path = findNearestTilePath(state.grid, tech.pos, 'break_room', false) ?? [];
      }
      return tech;
    }

    case 'WALKING_TO_CABINET':
    case 'DIAGNOSING': {
      tech.state = 'IDLE';
      tech.path = [];
      return tech;
    }
  }
}

export function getEligibleDonorMachines(state: SimState, targetMachineId: string): Machine[] {
  return state.machines.filter(
    (m) =>
      m.id !== targetMachineId &&
      (m.state === 'IDLE' || m.state === 'IN_USE') &&
      !m.pendingRemoval &&
      !m.pendingInstall &&
      m.assignedTechId === null,
  );
}

export function swapPartFromDonor(
  state: SimState,
  targetMachineId: string,
  donorMachineId: string,
): boolean {
  if (targetMachineId === donorMachineId) return false;
  const targetIdx = state.machines.findIndex((m) => m.id === targetMachineId);
  const donorIdx = state.machines.findIndex((m) => m.id === donorMachineId);
  if (targetIdx === -1 || donorIdx === -1) return false;
  recordManualIntervention(state, 'Manual donor part swap');

  const target = state.machines[targetIdx];
  const donor = state.machines[donorIdx];
  if (target.activeFaultId === null) return false;
  if (
    target.state !== 'FAULTED' &&
    target.state !== 'DIAGNOSING' &&
    target.state !== 'AWAITING_PART' &&
    target.state !== 'OUT_OF_SERVICE'
  ) {
    return false;
  }

  const fault = FAULTS_BY_ID[target.activeFaultId];
  if (fault.requiredPart === null) return false;
  if (fault.requiresGamingBoard && !target.inspectorCleared) return false;

  const isDonorEligible =
    (donor.state === 'IDLE' || donor.state === 'IN_USE') &&
    !donor.pendingRemoval &&
    !donor.pendingInstall &&
    donor.assignedTechId === null;
  if (!isDonorEligible) return false;

  const ticket = state.tickets.find((t) => t.machineId === target.id && t.status !== 'RESOLVED');
  if (!ticket) return false;

  const tech =
    (ticket.assignedTechId !== null
      ? state.techs.find((t) => t.id === ticket.assignedTechId && t.role !== 'bench_tech')
      : undefined) ??
    state.techs.find((t) => t.role !== 'bench_tech' && t.state === 'IDLE' && t.assignedTicketId === null);
  if (!tech) return false;

  // Strip part from donor cabinet
  const updatedDonor: Machine = {
    ...donor,
    state: 'PARTS_DONOR',
    missingPart: fault.requiredPart,
    patronId: null,
    assignedTechId: null,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
  };
  appendMealEntry(updatedDonor, {
    timestampSec: state.elapsedSec, initials: getStaffInitials(tech),
    role: tech.role, reason: 'DONOR_PULL', faultId: fault.id, note: `Pulled ${fault.requiredPart} for ${target.id.toUpperCase()}`,
  });
  state.machines[donorIdx] = updatedDonor;

  // Advance target cleanly to REPAIRING
  let ready: Machine = target;
  if (ready.state === 'OUT_OF_SERVICE') ready = { ...ready, state: 'FAULTED', oosReason: undefined, oosDetail: undefined };
  if (ready.state === 'FAULTED') ready = startDiagnosis(ready, tech.id);
  if (ready.state === 'DIAGNOSING') ready = setAwaitingPart(ready);
  const updatedTarget = startRepair(ready, tech.id);
  if (!isConsumablePart(fault.requiredPart)) {
    updatedTarget.needsCoinTest = true;
    updatedTarget.coinTestReason = 'CPU_SWAP';
    updatedTarget.coinTestOrigin = 'repair';
  }
  appendMealEntry(updatedTarget, {
    timestampSec: state.elapsedSec, initials: getStaffInitials(tech),
    role: tech.role, reason: 'SWAP_IN', faultId: fault.id, note: `From ${donor.id.toUpperCase()}`,
  });
  state.machines[targetIdx] = updatedTarget;

  ticket.status = 'ASSIGNED';
  ticket.assignedTechId = tech.id;
  ticket.needsEscalation = false;

  const adj = findCabinetInteractionTile(state.grid, tech.pos, target);
  if (adj) tech.pos = { x: adj.x, y: adj.y };
  tech.assignedTicketId = ticket.id;
  tech.floorJob = null;
  tech.carriedPart = null;
  tech.path = [];
  tech.state = 'REPAIRING';
  tech.actionRemainingSec = getEffectiveRepairTime(fault, tech.speed);
  tech.actionTotalSec = tech.actionRemainingSec;

  emitFloorEvent(state, target.pos.x, target.pos.y, 'SWAPTRONICS!', 'warn');
  return true;
}

export function restoreDonorMachine(state: SimState, machineId: string): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId && m.state === 'PARTS_DONOR');
  if (idx === -1) return false;
  const machine = state.machines[idx];
  const part = machine.missingPart;
  if (!part || state.partsInventory[part].good <= 0) return false;

  state.partsInventory[part].good -= 1;
  const restored: Machine = {
    ...machine,
    state: 'IDLE',
    missingPart: undefined,
    patronId: null,
    assignedTechId: null,
    faultRollElapsedSec: 0,
    frustrationSec: 0,
    metrics: {
      ...machine.metrics,
      totalRepairCost: machine.metrics.totalRepairCost + PART_COSTS[part],
    },
  };
  appendMealEntry(restored, {
    timestampSec: state.elapsedSec, initials: 'OP', role: 'player',
    reason: 'DONOR_RESTORE', note: `Restored ${part}`,
  });
  state.machines[idx] = restored;
  emitFloorEvent(state, machine.pos.x, machine.pos.y, 'RESTORED', 'repair');
  return true;
}
