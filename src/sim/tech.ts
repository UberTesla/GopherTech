import type { Grid, Machine, SimState, SlotTech, StaffRole, Ticket } from './types';
import { FAULTS_BY_ID, getEffectiveDiagTime, getEffectiveRepairTime } from './faults';
import { setAwaitingInspector, setAwaitingPart, startDiagnosis, startReboot, startRepair } from './machine';
import { claimNextFloorJob, completeMachineInstall, completeMachineRemoval, emitFloorEvent } from './floorActions';
import { findNearestWalkableAdjacent, findPath, manhattanDistance } from './pathfinding';
import {
  PART_COSTS,
  TECH_TUNING,
  advanceAlongPath,
  clampStat,
  drainStamina,
  findNearestTilePath,
  grantTipBoost,
  isAdjacentToPartsCage,
  isOnBreakRoom,
  roundPos,
} from './techHelpers';
export { PART_COSTS, ROLE_DEFAULTS, TECH_TUNING, createTech, grantTipBoost } from './techHelpers';
export type { TechStatsInput } from './techHelpers';

function resetTechToIdle(tech: SlotTech): void {
  tech.state = 'IDLE'; tech.assignedTicketId = null; tech.floorJob = null; tech.path = []; tech.actionRemainingSec = 0;
}

function findTicketAndMachine(
  tech: SlotTech,
  state: SimState,
): { ticket: Ticket; machine: Machine; machineIndex: number } | null {
  if (tech.assignedTicketId === null) return null;
  const ticket = state.tickets.find((t) => t.id === tech.assignedTicketId);
  if (!ticket) return null;
  const machineIndex = state.machines.findIndex((m) => m.id === ticket.machineId);
  if (machineIndex === -1) return null;
  return { ticket, machine: state.machines[machineIndex], machineIndex };
}

export function claimNextTicket(
  tech: SlotTech,
  tickets: Ticket[],
  machines: Machine[],
  grid: Grid,
  inspectorOnSite = false,
): Ticket | null {
  const machineById = new Map(machines.map((m) => [m.id, m]));
  const getTargetRole = (t: Ticket): StaffRole => t.assignedRole ?? FAULTS_BY_ID[t.faultId].initialRole;
  const isRoleEligible = (t: Ticket): boolean => {
    if (tech.role === 'lead_tech') return true;
    if (tech.role === 'attendant') return !t.escalated && getTargetRole(t) === 'attendant';
    return getTargetRole(t) === 'green_tech';
  };
  const candidates = tickets
    .filter((t) => {
      if (t.status !== 'OPEN' || t.assignedTechId !== null || !isRoleEligible(t)) return false;
      const m = machineById.get(t.machineId);
      return (
        m !== undefined &&
        (m.state === 'FAULTED' ||
          m.state === 'AWAITING_PART' ||
          (inspectorOnSite && m.state === 'AWAITING_INSPECTOR'))
      );
    })
    .sort((a, b) => {
      const boostDiff = (b.priorityBoost ? 1 : 0) - (a.priorityBoost ? 1 : 0);
      if (boostDiff !== 0) return boostDiff;
      if (tech.role === 'lead_tech') {
        const escDiff = (b.escalated ? 1 : 0) - (a.escalated ? 1 : 0);
        if (escDiff !== 0) return escDiff;
        const leadDiff = (getTargetRole(b) === 'lead_tech' ? 1 : 0) - (getTargetRole(a) === 'lead_tech' ? 1 : 0);
        if (leadDiff !== 0) return leadDiff;
      }
      if (a.severity !== b.severity) return a.severity - b.severity;
      const distDiff =
        manhattanDistance(tech.pos, machineById.get(a.machineId)!.pos) -
        manhattanDistance(tech.pos, machineById.get(b.machineId)!.pos);
      return distDiff !== 0 ? distDiff : a.createdAtSec - b.createdAtSec;
    });

  const techTile = roundPos(tech.pos);
  for (const ticket of candidates) {
    const machine = machineById.get(ticket.machineId)!;
    const adj = findNearestWalkableAdjacent(grid, techTile, machine.pos);
    if (adj === null) continue;

    const path = findPath(grid, techTile, adj);
    if (path.length === 0 && (techTile.x !== adj.x || techTile.y !== adj.y)) continue;

    ticket.status = 'ASSIGNED';
    ticket.assignedTechId = tech.id;
    tech.assignedTicketId = ticket.id;
    tech.path = path;
    tech.actionRemainingSec = 0;
    tech.state = 'WALKING_TO_CABINET';
    return ticket;
  }
  return null;
}

export function tickTech(tech: SlotTech, dtSec: number, state: SimState): SlotTech {
  if (dtSec <= 0) return tech;
  if ((tech.tipBoostTimer ?? 0) > 0) {
    tech.tipBoostTimer = Math.max(0, (tech.tipBoostTimer ?? 0) - dtSec);
  }

  switch (tech.state) {
    case 'IDLE': {
      if (tech.stamina < TECH_TUNING.lowStaminaThreshold) {
        const path = findNearestTilePath(state.grid, tech.pos, 'break_room', false);
        if (path !== null) {
          tech.path = path;
          tech.state = 'RESTING';
        }
        return tech;
      }
      if (!claimNextTicket(tech, state.tickets, state.machines, state.grid, state.inspector.status === 'ON_SITE')) {
        claimNextFloorJob(tech, state);
      }
      return tech;
    }

    case 'WALKING_TO_CABINET': {
      if (tech.path.length > 0) {
        drainStamina(tech, TECH_TUNING.walkStaminaDrainPerSec, dtSec);
        advanceAlongPath(tech, dtSec);
      }
      if (tech.path.length > 0) return tech;

      if (tech.floorJob) {
        const job = tech.floorJob;
        const machine = state.machines.find(
          (m) => m.id === job.machineId && (job.kind === 'install' ? m.pendingInstall : m.pendingRemoval),
        );
        if (!machine) { resetTechToIdle(tech); return tech; }
        const baseSec = job.kind === 'install' ? TECH_TUNING.baseInstallSec : TECH_TUNING.baseRemovalSec;
        tech.state = 'REPAIRING';
        tech.actionRemainingSec = baseSec * (1 - clampStat(tech.speed) / 200);
        return tech;
      }

      const ctx = findTicketAndMachine(tech, state);
      if (!ctx) {
        resetTechToIdle(tech);
        return tech;
      }
      const { ticket, machine, machineIndex } = ctx;
      const fault = FAULTS_BY_ID[ticket.faultId];

      if (machine.state === 'FAULTED') {
        state.machines[machineIndex] = startDiagnosis(machine, tech.id);
        tech.state = 'DIAGNOSING';
        tech.actionRemainingSec = getEffectiveDiagTime(fault, tech.skill);
      } else if (machine.state === 'AWAITING_PART') {
        if (fault.requiredPart === null || tech.carriedPart === fault.requiredPart) {
          state.machines[machineIndex] = startRepair(machine, tech.id);
          tech.state = 'REPAIRING';
          tech.actionRemainingSec = getEffectiveRepairTime(fault, tech.speed);
        } else {
          tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
          tech.state = 'WALKING_TO_PARTS';
        }
      } else if (machine.state === 'AWAITING_INSPECTOR') {
        if (state.inspector.status === 'ON_SITE') {
          state.machines[machineIndex] = startRepair({ ...machine, inspectorCleared: true }, tech.id);
          emitFloorEvent(state, machine.pos.x, machine.pos.y, 'SEAL BROKEN', 'warn');
          tech.state = 'REPAIRING';
          tech.actionRemainingSec = getEffectiveRepairTime(fault, tech.speed);
        } else {
          ticket.status = 'OPEN';
          ticket.assignedTechId = null;
          resetTechToIdle(tech);
        }
      } else {
        resetTechToIdle(tech);
      }
      return tech;
    }

    case 'DIAGNOSING': {
      const ctx = findTicketAndMachine(tech, state);
      if (!ctx || ctx.machine.state !== 'DIAGNOSING') {
        resetTechToIdle(tech);
        return tech;
      }
      drainStamina(tech, TECH_TUNING.workStaminaDrainPerSec, dtSec);
      tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
      if (tech.actionRemainingSec > TECH_TUNING.timerEpsilonSec) return tech;
      tech.actionRemainingSec = 0;

      const { ticket, machine, machineIndex } = ctx;
      const fault = FAULTS_BY_ID[ticket.faultId];
      if (fault.requiresGamingBoard && !machine.inspectorCleared) {
        if (state.inspector.status === 'ON_SITE') {
          if (fault.requiredPart !== null && tech.carriedPart !== fault.requiredPart) {
            state.machines[machineIndex] = setAwaitingPart(machine);
            tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
            tech.state = 'WALKING_TO_PARTS';
          } else {
            const ready = fault.requiredPart !== null ? setAwaitingPart(machine) : machine;
            state.machines[machineIndex] = startRepair({ ...ready, inspectorCleared: true }, tech.id);
            emitFloorEvent(state, machine.pos.x, machine.pos.y, 'SEAL BROKEN', 'warn');
            tech.state = 'REPAIRING';
            tech.actionRemainingSec = getEffectiveRepairTime(fault, tech.speed);
          }
        } else {
          state.machines[machineIndex] = setAwaitingInspector(machine);
          ticket.status = 'OPEN';
          ticket.assignedTechId = null;
          emitFloorEvent(state, machine.pos.x, machine.pos.y, 'NEED BOARD', 'warn');
          resetTechToIdle(tech);
        }
      } else if (fault.requiredPart !== null && tech.carriedPart !== fault.requiredPart) {
        state.machines[machineIndex] = setAwaitingPart(machine);
        tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
        tech.state = 'WALKING_TO_PARTS';
      } else {
        const ready = fault.requiredPart !== null ? setAwaitingPart(machine) : machine;
        state.machines[machineIndex] = startRepair(ready, tech.id);
        tech.state = 'REPAIRING';
        tech.actionRemainingSec = getEffectiveRepairTime(fault, tech.speed);
      }
      return tech;
    }

    case 'WALKING_TO_PARTS': {
      if (tech.path.length > 0) {
        drainStamina(tech, TECH_TUNING.walkStaminaDrainPerSec, dtSec);
        advanceAlongPath(tech, dtSec);
      }
      if (tech.path.length > 0) return tech;

      const ctx = findTicketAndMachine(tech, state);
      if (!ctx) {
        resetTechToIdle(tech);
        return tech;
      }
      if (!isAdjacentToPartsCage(state.grid, tech.pos)) {
        tech.path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true) ?? [];
        return tech;
      }

      const fault = FAULTS_BY_ID[ctx.ticket.faultId];
      if (fault.requiredPart !== null && tech.carriedPart !== fault.requiredPart) {
        const part = fault.requiredPart;
        if (state.partsInventory[part] > 0) {
          state.partsInventory[part] -= 1;
        } else {
          state.cash -= PART_COSTS[part];
        }
        tech.carriedPart = part;
      }

      const adj = findNearestWalkableAdjacent(state.grid, tech.pos, ctx.machine.pos);
      if (adj !== null) {
        tech.path = findPath(state.grid, tech.pos, adj);
        tech.state = 'WALKING_TO_CABINET';
      }
      return tech;
    }

    case 'REPAIRING': {
      if (tech.floorJob) {
        const job = tech.floorJob;
        const target = state.machines.find(
          (m) => m.id === job.machineId && (job.kind === 'install' ? m.pendingInstall : m.pendingRemoval),
        );
        if (!target) { resetTechToIdle(tech); return tech; }
        drainStamina(tech, TECH_TUNING.workStaminaDrainPerSec, dtSec);
        tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
        if (tech.actionRemainingSec > TECH_TUNING.timerEpsilonSec) return tech;
        if (job.kind === 'install') completeMachineInstall(state, job.machineId);
        else completeMachineRemoval(state, job.machineId);
        resetTechToIdle(tech);
        return tech;
      }

      const ctx = findTicketAndMachine(tech, state);
      if (!ctx || ctx.machine.state !== 'REPAIRING') {
        resetTechToIdle(tech);
        return tech;
      }
      drainStamina(tech, TECH_TUNING.workStaminaDrainPerSec, dtSec);
      tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
      if (tech.actionRemainingSec > TECH_TUNING.timerEpsilonSec) return tech;
      tech.actionRemainingSec = 0;

      const fault = FAULTS_BY_ID[ctx.ticket.faultId];
      if (fault.requiredPart !== null && tech.carriedPart === fault.requiredPart) {
        tech.carriedPart = null;
      }
      if (fault.requiresGamingBoard) {
        emitFloorEvent(state, ctx.machine.pos.x, ctx.machine.pos.y, 'RE-SEALED', 'repair');
      }
      state.machines[ctx.machineIndex] = startReboot(ctx.machine);
      ctx.ticket.status = 'RESOLVED';
      if (tech.role === 'attendant' && state.elapsedSec - ctx.ticket.createdAtSec <= TECH_TUNING.tipQuickResolveSec) {
        grantTipBoost(tech, state);
      }
      resetTechToIdle(tech);
      return tech;
    }

    case 'RESTING': {
      if (tech.path.length > 0) {
        advanceAlongPath(tech, dtSec);
        return tech;
      }
      if (isOnBreakRoom(state.grid, tech.pos)) {
        tech.stamina = Math.min(TECH_TUNING.maxStat, tech.stamina + TECH_TUNING.staminaRecoverPerSec * dtSec);
        if (tech.stamina >= TECH_TUNING.restExitStamina) tech.state = 'IDLE';
      } else {
        tech.path = findNearestTilePath(state.grid, tech.pos, 'break_room', false) ?? [];
      }
      return tech;
    }

    default: {
      const _exhaustive: never = tech.state;
      throw new Error(`Unhandled tech state: ${String(_exhaustive)}`);
    }
  }
}
