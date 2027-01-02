import type {
  CabinetFacing,
  CabinetModelId,
  CabinetType,
  DenomValue,
  DisciplineLevel,
  FaultId,
  SimState,
  SimSpeed,
  StaffLogTag,
  StaffRole,
  StaffRoleBadge,
  StaffShiftAssignment,
  SlotTech,
  TaskCategory,
  TechOverride,
  TechState,
  TechTier,
} from '../types';
import type { PromotionEligibility } from '../progression';
import { DEBUG_CONFIG } from '../debug';
import { tickWorld } from './worldTick';
import { isInBounds } from '../pathfinding';
import {
  CABINET_TYPE_DEFS,
  deriveLegacyModelId,
  formatDenom,
  getCabinetPlacementCost,
  mapLegacyModelToCabinetType,
  mapLegacyModelToDenom,
} from '../cabinetConfig';
import { CABINET_MODELS } from '../cabinets';
import { appendFloorLog, appendTechLog } from '../activityLog';
import { BUILD_COSTS, HIRE_COSTS, findWalkableSpawnTile, getCounters, pushEvent } from '../worldSetup';
import type { PlaceableTileType } from '../worldSetup';
import { createMachine, togglePower } from '../machine';
import { pickUniqueStaffName, getPromotionEligibility, getStaffRoleBadge, getStaffFullName } from '../progression';
import { createTech, isRunningToJackpot } from '../tech';
import { fireStaff, DISCIPLINE_LABELS, getTerminationDisputeRisk } from '../hrCompliance';
import { findNearestTilePath } from '../techHelpers';
import { releaseTechAssignments } from '../overrides';
import { getStaffInitials } from '../meal';
import { getStaffLogHighlightSummary, appendStaffLog } from '../staffLog';
import { getStaffAssignedShift } from '../shiftConfig';
import { getEffectiveTaskPriorities } from '../priorities';
import { WORLD_TUNING } from '../worldSetup';
import { allocateAssetId, computeFloorLocation } from './assetLocations';
import { createThemeLicense, pickRandomCompatibleTheme } from './themeLicenses';

export function setSpeed(state: SimState, multiplier: SimSpeed): void {
  state.speed = multiplier;
}

export function debugTimeWarp(
  state: SimState,
  totalSec: number,
  rng: () => number = Math.random,
): void {
  if (totalSec <= 0) return;
  const prevSpeed = state.speed;
  if (prevSpeed === 0) state.speed = 1;
  let remaining = totalSec;
  while (remaining > 1e-9) {
    const step = Math.min(DEBUG_CONFIG.timeWarpStepSec, remaining);
    tickWorld(state, step, rng);
    remaining -= step;
  }
  state.speed = prevSpeed;
}

export function placeTile(
  state: SimState,
  x: number,
  y: number,
  type: PlaceableTileType,
  options?: {
    facing?: CabinetFacing;
    modelId?: CabinetModelId;
    cabinetType?: CabinetType;
    denom?: DenomValue;
    maxBet?: number;
    rng?: () => number;
  },
): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !isInBounds(state.grid, { x, y })) {
    return false;
  }

  const tile = state.grid.tiles[y][x];
  if (tile.type !== 'floor' || tile.entityId !== null) {
    return false;
  }

  if (type === 'cabinet' || type === 'parts_cage') {
    const hasTechHere = state.techs.some(
      (tech) => Math.round(tech.pos.x) === x && Math.round(tech.pos.y) === y,
    );
    if (hasTechHere) return false;
  }

  const hasExplicitSplit = options?.cabinetType !== undefined || options?.denom !== undefined;
  const legacyModelId: CabinetModelId = options?.modelId ?? 'video';
  const cabinetType: CabinetType = options?.cabinetType ?? mapLegacyModelToCabinetType(legacyModelId);
  const denom: DenomValue = options?.denom ?? mapLegacyModelToDenom(legacyModelId);
  const modelId: CabinetModelId = hasExplicitSplit ? deriveLegacyModelId(denom) : legacyModelId;
  const cost = type === 'cabinet'
    ? (hasExplicitSplit ? getCabinetPlacementCost(cabinetType, denom) : CABINET_MODELS[modelId].cost)
    : BUILD_COSTS[type];
  if (state.cash < cost) {
    return false;
  }

  state.cash -= cost;
  if (type === 'cabinet') {
    const counters = getCounters(state);
    counters.machine += 1;
    const allowedLegacyNames =
      !hasExplicitSplit && options?.modelId !== undefined
        ? CABINET_MODELS[legacyModelId].themes
        : undefined;
    const pickedTheme = pickRandomCompatibleTheme(cabinetType, options?.rng, allowedLegacyNames);
    const license = createThemeLicense(state, pickedTheme.id);
    const machine = {
      ...createMachine(`cab-${counters.machine}`, x, y, {
        facing: options?.facing ?? 'S',
        modelId,
        cabinetType,
        denom,
        ...(options?.maxBet !== undefined ? { maxBet: options.maxBet } : {}),
        themeName: pickedTheme.name,
      }),
      themeId: pickedTheme.id,
      licenseId: license.licenseId,
      state: 'POWERED_OFF' as const,
      pendingInstall: true,
      coinTestReason: 'INSTALL' as const,
      assetId: allocateAssetId(state),
      floorLocation: computeFloorLocation({ x, y }, state.grid),
    };
    state.machines.push(machine);
    tile.type = 'cabinet';
    tile.walkable = false;
    tile.entityId = machine.id;
    appendFloorLog(state, {
      category: 'cabinet',
      tone: 'info',
      action: 'BUILD',
      detail: `Queued ${CABINET_TYPE_DEFS[cabinetType].label} (${formatDenom(denom)}) ${machine.id.toUpperCase()} at (${x}, ${y})`,
      machineId: machine.id,
    });
    pushEvent(state, x, y, 'INSTALL QUEUED', 'warn');
  } else if (type === 'parts_cage') {
    tile.type = 'parts_cage';
    tile.walkable = false;
    tile.entityId = null;
    appendFloorLog(state, {
      category: 'parts',
      tone: 'info',
      action: 'BUILD',
      detail: `Placed Parts Cage at (${x}, ${y})`,
    });
  } else {
    tile.type = 'break_room';
    tile.walkable = true;
    tile.entityId = null;
    appendFloorLog(state, {
      category: 'system',
      tone: 'info',
      action: 'BUILD',
      detail: `Placed Break Room at (${x}, ${y})`,
    });
  }

  return true;
}

export function hireTech(state: SimState, name: string, role: StaffRole = 'green_tech'): SlotTech | null {
  const trimmedName = name.trim();
  const cost = HIRE_COSTS[role];
  if (trimmedName.length === 0 || state.cash < cost) {
    return null;
  }

  const spawn = findWalkableSpawnTile(state);
  if (spawn === null) {
    return null;
  }

  state.cash -= cost;
  const counters = getCounters(state);
  counters.tech += 1;
  const picked = pickUniqueStaffName(state.techs, trimmedName);
  const tech = createTech(`tech-${counters.tech}`, picked.fullName, spawn.x, spawn.y, role, {
    firstName: picked.firstName,
    lastName: picked.lastName,
    ...(role === 'green_tech' ? { techTier: '0' as const } : {}),
  });
  state.techs.push(tech);
  appendTechLog(state, tech, 'HIRED', `Joined as ${role.replace('_', ' ')} (-$${cost})`, 'ok');
  return tech;
}

export function toggleMachinePower(state: SimState, machineId: string): boolean {
  const machineIndex = state.machines.findIndex((m) => m.id === machineId);
  if (machineIndex === -1) return false;

  const machine = state.machines[machineIndex];
  if (machine.pendingRemoval || machine.pendingInstall) return false;
  const hasAssignedTech =
    machine.assignedTechId !== null ||
    state.tickets.some((t) => t.machineId === machineId && t.status === 'ASSIGNED');
  if (hasAssignedTech) return false;

  try {
    const nextMachine = togglePower(machine);
    state.machines[machineIndex] = nextMachine;
    if (nextMachine.state === 'POWERED_OFF') {
      for (const t of state.tickets) {
        if (t.machineId === machineId && t.status !== 'RESOLVED') {
          t.status = 'RESOLVED';
          t.assignedTechId = null;
          t.needsEscalation = false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function prioritizeTicket(state: SimState, machineId: string): boolean {
  const ticket = state.tickets.find(
    (t) => t.machineId === machineId && t.status === 'OPEN' && t.assignedTechId === null,
  );
  if (!ticket || ticket.priorityBoost) return false;
  ticket.priorityBoost = true;
  return true;
}

export interface StaffSnapshot {
  readonly id: string;
  readonly name: string;
  readonly fullName: string;
  readonly initials: string;
  readonly role: StaffRole;
  readonly techTier?: TechTier;
  readonly roleBadge: StaffRoleBadge;
  readonly promotedFromWithin: boolean;
  readonly promotion: PromotionEligibility;
  readonly pairedWithTechId?: string;
  readonly pairedWithName?: string;
  readonly shadowRequiredRemaining: number;
  readonly disciplineLevel: DisciplineLevel;
  readonly disciplineLabel: string;
  readonly disciplineCount: number;
  readonly terminationDisputeRiskPct: number;
  readonly terminationSettlementCash: number;
  readonly suspended: boolean;
  readonly suspendedReason?: string;
  readonly assignedShift: StaffShiftAssignment;
  readonly clockedOut: boolean;
  readonly taskPriorities: Readonly<Record<TaskCategory, number>>;
  readonly state: TechState;
  readonly stamina: number;
  readonly wage: number;
  readonly knownFaults: Readonly<Partial<Record<FaultId, number>>>;
  readonly runningToJackpot: boolean;
  readonly currentTicketId: string | null;
  readonly override?: TechOverride;
  readonly logTotal: number;
  readonly logHasAttention: boolean;
  readonly logHighlights: readonly { readonly tag: StaffLogTag; readonly count: number }[];
}

/** Dismisses a staff member and releases active jobs. Keeps at least 1 staff member on the floor. */
export function fireTech(
  state: SimState,
  techId: string,
  rng: () => number = Math.random,
): boolean {
  return fireStaff(state, techId, rng).fired;
}

export function sendTechToRest(state: SimState, techId: string): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech || tech.state === 'RESTING') return false;

  const path = findNearestTilePath(state.grid, tech.pos, 'break_room', false);
  if (path === null) return false;

  releaseTechAssignments(state, tech);
  tech.override = { kind: 'FORCE_REST' };
  tech.path = path;
  tech.state = 'RESTING';
  appendTechLog(state, tech, 'BREAK', 'Sent to break room', 'info');
  appendStaffLog(state, {
    tech,
    kind: 'action',
    summary: 'Sent to break room',
    tags: ['action', 'break', 'manual'],
  });
  pushEvent(state, tech.pos.x, tech.pos.y, 'ON BREAK', 'warn');
  return true;
}

export function getStaffSnapshot(state: SimState): StaffSnapshot[] {
  return state.techs.map((tech) => {
    const partner = tech.pairedWithTechId
      ? state.techs.find((t) => t.id === tech.pairedWithTechId)
      : undefined;
    const discLevel: DisciplineLevel = tech.disciplineLevel ?? 0;
    const dispute = getTerminationDisputeRisk(state, tech);
    const logSummary = getStaffLogHighlightSummary(state, tech.id);
    return {
      id: tech.id,
      name: tech.name,
      fullName: getStaffFullName(tech),
      initials: getStaffInitials(tech),
      role: tech.role,
      ...(tech.techTier !== undefined ? { techTier: tech.techTier } : {}),
      roleBadge: getStaffRoleBadge(tech),
      promotedFromWithin: Boolean(tech.promotedFromWithin),
      promotion: getPromotionEligibility(tech),
      ...(partner ? { pairedWithTechId: partner.id, pairedWithName: getStaffFullName(partner) } : {}),
      shadowRequiredRemaining: tech.shadowRequiredRemaining ?? 0,
      disciplineLevel: discLevel,
      disciplineLabel: DISCIPLINE_LABELS[discLevel],
      disciplineCount: tech.disciplineHistory?.length ?? 0,
      terminationDisputeRiskPct: dispute.riskPct,
      terminationSettlementCash: dispute.settlementCash,
      suspended: Boolean(tech.suspended),
      ...(tech.suspendedReason ? { suspendedReason: tech.suspendedReason } : {}),
      assignedShift: getStaffAssignedShift(tech),
      clockedOut: Boolean(tech.clockedOut),
      taskPriorities: getEffectiveTaskPriorities(tech),
      state: tech.state,
      stamina: tech.stamina,
      wage: tech.wagePerHour * WORLD_TUNING.wageSimHoursPerPayroll,
      knownFaults: { ...tech.knownFaults },
      runningToJackpot: isRunningToJackpot(tech),
      currentTicketId: tech.assignedTicketId,
      ...(tech.override ? { override: { ...tech.override } } : {}),
      logTotal: logSummary.total,
      logHasAttention: logSummary.hasAttention,
      logHighlights: logSummary.highlights,
    };
  });
}
