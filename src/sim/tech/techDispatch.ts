import type { Grid, Machine, SimState, SlotTech, StaffRole, Ticket } from '../types';
import { isHighLimitMachine } from '../cabinetConfig';
import { findCabinetInteractionTile } from '../cabinets';
import { emitSimRadioEvent, getTechRoleForFault, hasOnDutyAttendantForTriage } from '../dispatchConfig';
import { FAULTS_BY_ID } from '../faults';
import { emitFloorEvent } from '../floorActions';
import { findPath, manhattanDistance } from '../pathfinding';
import { getTaskPriority, getTicketTaskCategory } from '../priorities';
import { getTechTier } from '../progression';
import { isSupportRole } from '../roomConfig';
import { appendStaffLog } from '../staffLog';
import { roundPos } from '../techHelpers';
import { isTicketGatedByRadioCall } from '../radio/radioCallWeighting';
import { canClearCashboxFull } from '../world/cashboxDrop';
export function setTechActionTimer(tech: SlotTech, sec: number): void {
  tech.actionRemainingSec = sec;
  tech.actionTotalSec = sec;
}

export function resetTechToIdle(tech: SlotTech): void {
  tech.state = 'IDLE'; tech.assignedTicketId = null; tech.floorJob = null; tech.path = []; setTechActionTimer(tech, 0);
  if (tech.override?.kind === 'ASSIGN_MACHINE' || tech.override?.kind === 'MOVE_TO_TILE') {
    tech.override = undefined;
  }
}

export function findTicketAndMachine(
  tech: SlotTech,
  state: SimState,
): { ticket: Ticket; machine: Machine; machineIndex: number } | null {
  if (tech.assignedTicketId === null) return null;
  const ticket = state.tickets.find((t) => t.id === tech.assignedTicketId);
  if (!ticket) return null;
  const machineIndex = state.machines.findIndex((m) => m.id === ticket.machineId);
  if (machineIndex === -1) return null;
  const machine = state.machines[machineIndex];
  if (
    ticket.status === 'RESOLVED' ||
    machine.activeFaultId === null ||
    ticket.faultId !== machine.activeFaultId
  ) {
    ticket.status = 'RESOLVED';
    ticket.assignedTechId = null;
    ticket.needsEscalation = false;
    return null;
  }
  return { ticket, machine, machineIndex };
}

export function countUrgentMalfunctions(state: SimState): number {
  let count = 0;
  for (const t of state.tickets) {
    if (t.status === 'RESOLVED') continue;
    if (t.needsEscalation) {
      count += 1;
      continue;
    }
    if (t.status === 'OPEN' && t.severity === 1 && getTicketTaskCategory(t) === 'MALFUNCTIONS') {
      count += 1;
    }
  }
  return count;
}

export function claimNextTicket(
  tech: SlotTech,
  tickets: Ticket[],
  machines: Machine[],
  grid: Grid,
  inspectorOnSite = false,
  categoryFilter?: 'MALFUNCTIONS' | 'CUSTOMER_SERVICE',
  highLimitPriority = false,
  options?: { deferUnpairedTrainee?: boolean; allowDiagFirst?: boolean },
  dispatchCtx?: { state: SimState },
): Ticket | null {
  if (tech.suspended || tech.clockedOut || isSupportRole(tech.role)) return null;
  const isLeadCapable = tech.role === 'lead_tech' || tech.role === 'bench_tech';
  const machineById = new Map(machines.map((m) => [m.id, m]));
  const attendantOnDutyForTriage = dispatchCtx ? hasOnDutyAttendantForTriage(dispatchCtx.state) : false;
  const getTargetRole = (t: Ticket): StaffRole =>
    t.assignedRole ?? (t.triageStatus === 'CALLED_TECH' ? getTechRoleForFault(t.faultId) : FAULTS_BY_ID[t.faultId].initialRole);
  const isRoleEligible = (t: Ticket): boolean => {
    const cat = getTicketTaskCategory(t);
    if (categoryFilter !== undefined && cat !== categoryFilter) return false;
    if (getTaskPriority(tech, cat) <= 0) return false;
    if (t.triageStatus === 'PENDING_ATTENDANT') {
      if (tech.role === 'attendant') return true;
      // Fallback: if no attendant is on duty, techs pick up unassessed tickets so nothing stalls.
      if (attendantOnDutyForTriage) return false;
      if (options?.deferUnpairedTrainee) {
        const fDef = FAULTS_BY_ID[t.faultId];
        if (fDef.requiresGamingBoard) return false;
        if (t.severity <= 2 && !options.allowDiagFirst) return false;
      }
      if (isLeadCapable) return true;
      const fallbackTechRole = getTechRoleForFault(t.faultId);
      const tier = getTechTier(tech) ?? '0';
      if (tier === 'II') return true;
      if (tier === 'I') return !FAULTS_BY_ID[t.faultId].requiresGamingBoard;
      return fallbackTechRole === 'green_tech' || !FAULTS_BY_ID[t.faultId].requiresGamingBoard;
    }
    if (t.triageStatus === 'CALLED_TECH' && tech.role === 'attendant') return false;
    if (isTicketGatedByRadioCall(t, dispatchCtx?.state?.elapsedSec)) return false;
    if (t.faultId === 'CASHBOX_FULL' && dispatchCtx?.state && !canClearCashboxFull(dispatchCtx.state, tech)) {
      return false;
    }
    if (options?.deferUnpairedTrainee) {
      const fDef = FAULTS_BY_ID[t.faultId];
      if (fDef.requiresGamingBoard) return false;
      if (t.severity <= 2 && !options.allowDiagFirst) return false;
    }
    if (isLeadCapable) return true;
    const target = getTargetRole(t);
    if (tech.role === 'attendant') return !t.escalated && target === 'attendant';
    const tier = getTechTier(tech) ?? '0';
    if (tier === 'II') return true;
    if (tier === 'I') {
      return !FAULTS_BY_ID[t.faultId].requiresGamingBoard;
    }
    return target === 'green_tech' || (!t.escalated && target === 'attendant');
  };
  const candidates = tickets
    .filter((t) => {
      if (!isRoleEligible(t)) return false;
      const m = machineById.get(t.machineId);
      if (!m || m.activeFaultId === null || m.activeFaultId !== t.faultId) return false;
      const isLeadTakeover =
        isLeadCapable &&
        t.status === 'ASSIGNED' &&
        Boolean(t.needsEscalation) &&
        t.assignedTechId === t.escalatedByTechId &&
        m.state === 'DIAGNOSING';
      if (isLeadTakeover) return true;
      if (t.status !== 'OPEN' || t.assignedTechId !== null) return false;
      return (
        m.state === 'FAULTED' ||
        m.state === 'AWAITING_PART' ||
        (inspectorOnSite && m.state === 'AWAITING_INSPECTOR')
      );
    })
    .sort((a, b) => {
      const prioDiff =
        getTaskPriority(tech, getTicketTaskCategory(a)) -
        getTaskPriority(tech, getTicketTaskCategory(b));
      if (prioDiff !== 0) return prioDiff;
      const boostDiff = (b.priorityBoost ? 1 : 0) - (a.priorityBoost ? 1 : 0);
      if (boostDiff !== 0) return boostDiff;
      if (isLeadCapable) {
        const needsEscDiff = (b.needsEscalation ? 1 : 0) - (a.needsEscalation ? 1 : 0);
        if (needsEscDiff !== 0) return needsEscDiff;
        const escDiff = (b.escalated ? 1 : 0) - (a.escalated ? 1 : 0);
        if (escDiff !== 0) return escDiff;
        const leadDiff = (getTargetRole(b) === 'lead_tech' ? 1 : 0) - (getTargetRole(a) === 'lead_tech' ? 1 : 0);
        if (leadDiff !== 0) return leadDiff;
      }
      if (a.severity !== b.severity) return a.severity - b.severity;
      if (highLimitPriority) {
        const mA = machineById.get(a.machineId);
        const mB = machineById.get(b.machineId);
        const hlDiff =
          (mB && isHighLimitMachine(mB) ? 1 : 0) -
          (mA && isHighLimitMachine(mA) ? 1 : 0);
        if (hlDiff !== 0) return hlDiff;
      }
      const distDiff =
        manhattanDistance(tech.pos, machineById.get(a.machineId)!.pos) -
        manhattanDistance(tech.pos, machineById.get(b.machineId)!.pos);
      return distDiff !== 0 ? distDiff : a.createdAtSec - b.createdAtSec;
    });

  const techTile = roundPos(tech.pos);
  for (const ticket of candidates) {
    const machine = machineById.get(ticket.machineId)!;
    const adj = findCabinetInteractionTile(grid, techTile, machine);
    if (adj === null) continue;

    const path = findPath(grid, techTile, adj);
    if (path.length === 0 && (techTile.x !== adj.x || techTile.y !== adj.y)) continue;

    ticket.status = 'ASSIGNED';
    ticket.assignedTechId = tech.id;
    tech.assignedTicketId = ticket.id;
    tech.path = path;
    setTechActionTimer(tech, 0);
    tech.state = 'WALKING_TO_CABINET';
    if (
      dispatchCtx?.state &&
      tech.role !== 'attendant' &&
      ticket.triageStatus === 'CALLED_TECH' &&
      Boolean(ticket.calledByStaffId) &&
      Boolean(ticket.radioCallId) &&
      !ticket.rogerSent
    ) {
      ticket.rogerSent = true;
      emitSimRadioEvent(dispatchCtx.state, {
        kind: 'tech_roger',
        callId: ticket.radioCallId,
        machineId: machine.id,
        themeName: machine.themeName,
        spokenName: machine.spokenName,
        faultId: ticket.faultId,
        speakerStaffId: tech.id,
        speakerName: tech.name,
        speakerRole: tech.role,
        callerStaffId: ticket.calledByStaffId,
      });
      emitFloorEvent(dispatchCtx.state, tech.pos.x, tech.pos.y, 'ROGER', 'repair');
      appendStaffLog(dispatchCtx.state, {
        tech,
        kind: 'action',
        summary: `Acknowledged dispatch to ${machine.id.toUpperCase()}`,
        machineId: machine.id,
        tags: ['action', 'dispatch'],
      });
    }
    return ticket;
  }
  return null;
}
