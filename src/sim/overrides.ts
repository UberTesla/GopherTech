import type { Machine, OosReason, PartType, SimState, SlotTech, Ticket } from './types';
import { appendFloorLog } from './activityLog';
import { findCabinetInteractionTile } from './cabinets';
import { createTicketDispatchFields, emitSimRadioEvent, getTechRoleForFault } from './dispatchConfig';
import { FAULTS_BY_ID } from './faults';
import { emitFloorEvent } from './floorActions';
import { appendMealEntry, getStaffInitials } from './meal';
import { findPath } from './pathfinding';
import { sendPatronLeaving } from './patron';
import { isSupportRole } from './roomConfig';
import { TECH_TUNING, roundPos } from './techHelpers';

function getOosEventText(reason: OosReason): string {
  if (reason === 'NO_PARTS') return 'OOS — NO PARTS';
  if (reason === 'AWAITING_BOARD' || reason === 'gaming') return 'OOS — GAMING';
  if (reason === 'fine' || reason === 'GAMING_SHUTDOWN') return 'OOS — FINE';
  if (reason === 'coin_test') return 'OOS — COIN TEST';
  if (reason === 'audit') return 'OOS — AUDIT';
  if (reason === 'fault') return 'OOS — FAULT';
  if (reason === 'DONOR') return 'OOS — DONOR';
  return 'TAGGED OOS';
}

export function releaseTechAssignments(state: SimState, tech: SlotTech): void {
  if (tech.carriedPart !== null) {
    state.partsInventory[tech.carriedPart].good += 1;
    tech.carriedPart = null;
  }
  if (tech.role === 'bench_tech' && tech.state === 'REPAIRING' && tech.refurbPart) {
    state.partsInventory[tech.refurbPart].broken += 1;
  }

  for (const ticket of state.tickets) {
    if (
      ticket.status !== 'RESOLVED' &&
      (ticket.id === tech.assignedTicketId || ticket.assignedTechId === tech.id)
    ) {
      ticket.status = 'OPEN';
      ticket.assignedTechId = null;
      ticket.needsEscalation = false;
      if (ticket.triageStatus === 'ATTENDANT_ASSESSING') {
        ticket.triageStatus = 'PENDING_ATTENDANT';
      }
      const mIdx = state.machines.findIndex((m) => m.id === ticket.machineId);
      if (mIdx !== -1) {
        const m = state.machines[mIdx];
        if (m.state === 'DIAGNOSING' || m.state === 'REPAIRING') {
          state.machines[mIdx] = {
            ...m,
            state: 'FAULTED',
            assignedTechId: null,
            inspectorCleared: false,
          };
        } else if (m.assignedTechId === tech.id) {
          state.machines[mIdx] = { ...m, assignedTechId: null };
        }
      }
    }
  }

  for (let i = 0; i < state.machines.length; i += 1) {
    const m = state.machines[i];
    if (m.assignedTechId !== tech.id) continue;
    state.machines[i] =
      m.state === 'DIAGNOSING' || m.state === 'REPAIRING'
        ? { ...m, state: 'FAULTED', assignedTechId: null, inspectorCleared: false }
        : { ...m, assignedTechId: null };
  }

  tech.assignedTicketId = null;
  tech.floorJob = null;
  tech.refurbPart = null;
  tech.path = [];
  tech.actionRemainingSec = 0;
  tech.override = undefined;
}

export function setMachineOos(
  state: SimState,
  machineId: string,
  reason: OosReason,
  actor?: SlotTech,
  detail?: string,
): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return false;
  const machine = state.machines[idx];
  if (machine.pendingRemoval || machine.pendingInstall) return false;
  if (
    machine.state === 'OUT_OF_SERVICE' &&
    machine.oosReason === reason &&
    (!detail || machine.oosDetail === detail)
  ) {
    return false;
  }

  // Release any patron targeting or seated at this cabinet without extra frustration penalty
  for (const patron of state.patrons) {
    if (patron.targetMachineId === machineId && patron.state !== 'LEAVING') {
      sendPatronLeaving(patron, state.grid);
    }
  }

  // Release any tech currently working on this cabinet's tickets or floor jobs
  const ticketIds = new Set(
    state.tickets.filter((t) => t.machineId === machineId && t.status !== 'RESOLVED').map((t) => t.id),
  );
  for (const tech of state.techs) {
    const workingTicket = tech.assignedTicketId !== null && ticketIds.has(tech.assignedTicketId);
    const workingJob = tech.floorJob?.machineId === machineId;
    const overriddenHere =
      tech.override?.kind === 'ASSIGN_MACHINE' && tech.override.targetMachineId === machineId;
    if (workingTicket || workingJob || overriddenHere) {
      if (tech.carriedPart !== null) {
        state.partsInventory[tech.carriedPart].good += 1;
        tech.carriedPart = null;
      }
      tech.assignedTicketId = null;
      tech.floorJob = null;
      tech.path = [];
      tech.actionRemainingSec = 0;
      tech.state = 'IDLE';
      if (tech.override?.kind === 'ASSIGN_MACHINE') tech.override = undefined;
    }
  }

  for (const ticket of state.tickets) {
    if (ticket.machineId === machineId && ticket.status !== 'RESOLVED') {
      ticket.status = 'OPEN';
      ticket.assignedTechId = null;
      ticket.needsEscalation = false;
      if (ticket.triageStatus === 'ATTENDANT_ASSESSING') {
        ticket.triageStatus = 'PENDING_ATTENDANT';
      }
    }
  }

  const updated: Machine = {
    ...machine,
    state: 'OUT_OF_SERVICE',
    oosReason: reason,
    oosDetail: detail,
    pendingOos: undefined,
    ...(reason === 'fine' || reason === 'GAMING_SHUTDOWN' || reason === 'gaming' || reason === 'AWAITING_BOARD'
      ? { lastAudited: undefined }
      : {}),
    patronId: null,
    assignedTechId: null,
    frustrationSec: 0,
    faultRollElapsedSec: 0,
  };
  const isGamingShutdown = (reason === 'fine' || reason === 'GAMING_SHUTDOWN') && !actor;
  appendMealEntry(updated, {
    timestampSec: state.elapsedSec,
    initials: isGamingShutdown ? 'GB' : actor ? getStaffInitials(actor) : 'PL',
    role: isGamingShutdown ? 'inspector' : actor ? actor.role : 'player',
    ...(isGamingShutdown ? { authorRole: 'inspector' as const } : {}),
    reason: 'TAG_OOS',
    ...(updated.activeFaultId !== null ? { faultId: updated.activeFaultId } : {}),
    note: detail ? `${reason}: ${detail}` : reason,
  });
  state.machines[idx] = updated;
  const isGamingCategory =
    reason === 'fine' ||
    reason === 'GAMING_SHUTDOWN' ||
    reason === 'AWAITING_BOARD' ||
    reason === 'gaming' ||
    reason === 'audit' ||
    reason === 'coin_test';
  const isFineTone = reason === 'fine' || reason === 'GAMING_SHUTDOWN';
  appendFloorLog(state, {
    category: isGamingCategory ? 'gaming' : 'cabinet',
    tone: isFineTone ? 'error' : 'warn',
    action: 'OOS',
    detail: `${machineId.toUpperCase()} — ${reason}${detail ? `: ${detail}` : ''}`,
    machineId,
  });
  emitFloorEvent(
    state,
    updated.pos.x,
    updated.pos.y,
    getOosEventText(reason),
    isFineTone ? 'error' : 'warn',
  );
  return true;
}

export function clearMachineOos(state: SimState, machineId: string, auto = false): boolean {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) return false;
  const machine = state.machines[idx];
  if (machine.state !== 'OUT_OF_SERVICE') return false;

  const prevReason = machine.oosReason;
  const nextState =
    machine.missingPart !== undefined
      ? 'PARTS_DONOR'
      : machine.activeFaultId !== null &&
          prevReason === 'AWAITING_BOARD' &&
          FAULTS_BY_ID[machine.activeFaultId].requiresGamingBoard
        ? 'AWAITING_INSPECTOR'
        : machine.activeFaultId !== null
          ? 'FAULTED'
          : 'IDLE';

  const updated: Machine = {
    ...machine,
    state: nextState,
    oosReason: undefined,
    oosDetail: undefined,
    pendingOos: undefined,
    patronId: null,
    assignedTechId: null,
    frustrationSec: 0,
    faultRollElapsedSec: 0,
  };
  appendMealEntry(updated, {
    timestampSec: state.elapsedSec,
    initials: 'PL',
    role: 'player',
    reason: 'CLEAR_OOS',
    ...(updated.activeFaultId !== null ? { faultId: updated.activeFaultId } : {}),
    ...(auto ? { note: 'Auto-cleared' } : {}),
  });
  state.machines[idx] = updated;

  if ((nextState === 'FAULTED' || nextState === 'AWAITING_INSPECTOR') && updated.activeFaultId !== null) {
    for (const t of state.tickets) {
      if (t.machineId === machineId && t.status !== 'RESOLVED' && t.faultId !== updated.activeFaultId) {
        t.status = 'RESOLVED';
        t.assignedTechId = null;
        t.needsEscalation = false;
        for (const tech of state.techs) {
          if (tech.assignedTicketId === t.id) {
            tech.assignedTicketId = null;
            tech.path = [];
            tech.actionRemainingSec = 0;
            tech.state = 'IDLE';
            if (tech.override?.kind === 'ASSIGN_MACHINE') tech.override = undefined;
          }
        }
      }
    }
    const hasOpen = state.tickets.some(
      (t) => t.machineId === machineId && t.status !== 'RESOLVED' && t.faultId === updated.activeFaultId,
    );
    if (!hasOpen) {
      const def = FAULTS_BY_ID[updated.activeFaultId];
      state.tickets.push({
        id: `ticket-oos-${state.tickets.length + 1}-${Math.round(state.elapsedSec * 10)}`,
        machineId,
        faultId: updated.activeFaultId,
        severity: def.severity,
        status: 'OPEN',
        assignedTechId: null,
        createdAtSec: state.elapsedSec,
        ...createTicketDispatchFields(state, updated.activeFaultId),
        escalated: false,
      });
    }
  }

  emitFloorEvent(state, updated.pos.x, updated.pos.y, 'IN SERVICE', 'repair');
  return true;
}

export function autoClearOosForPart(state: SimState, partType: PartType): void {
  if (state.partsInventory[partType].good <= 0) return;
  for (const m of state.machines) {
    if (
      m.state === 'OUT_OF_SERVICE' &&
      m.oosReason === 'NO_PARTS' &&
      m.activeFaultId !== null &&
      FAULTS_BY_ID[m.activeFaultId].requiredPart === partType
    ) {
      clearMachineOos(state, m.id, true);
    }
  }
}

export function autoClearOosForInspector(state: SimState): void {
  for (const m of state.machines) {
    if (m.state === 'OUT_OF_SERVICE' && m.oosReason === 'AWAITING_BOARD') {
      clearMachineOos(state, m.id, true);
    }
  }
}

export function assignTechToMachine(state: SimState, techId: string, machineId: string): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech || tech.role === 'bench_tech' || isSupportRole(tech.role)) return false;

  let mIdx = state.machines.findIndex((m) => m.id === machineId);
  if (mIdx === -1) return false;
  let machine = state.machines[mIdx];
  if (
    machine.pendingRemoval ||
    machine.pendingInstall ||
    machine.state === 'POWERED_OFF' ||
    machine.state === 'REBOOTING'
  ) {
    return false;
  }

  if (machine.state === 'OUT_OF_SERVICE') {
    if (machine.activeFaultId === null && machine.missingPart === undefined) return false;
    if (machine.activeFaultId !== null) {
      const req = FAULTS_BY_ID[machine.activeFaultId].requiredPart;
      if (req !== null && state.partsInventory[req].good <= 0) return false;
    }
    if (!clearMachineOos(state, machineId, false)) return false;
    mIdx = state.machines.findIndex((m) => m.id === machineId);
    machine = state.machines[mIdx];
  }

  const techTile = roundPos(tech.pos);
  const adj = findCabinetInteractionTile(state.grid, techTile, machine);
  if (adj === null) return false;
  const path = findPath(state.grid, techTile, adj);
  if (path.length === 0 && (techTile.x !== adj.x || techTile.y !== adj.y)) return false;

  if (machine.state === 'PARTS_DONOR') {
    if (!machine.missingPart || state.partsInventory[machine.missingPart].good <= 0) return false;
    releaseTechAssignments(state, tech);
    for (const other of state.techs) {
      if (other.id !== tech.id && other.floorJob?.machineId === machineId) {
        releaseTechAssignments(state, other);
        other.state = 'IDLE';
      }
    }
    tech.floorJob = { machineId, kind: 'restore_donor' };
    tech.path = path;
    tech.actionRemainingSec = 0;
    tech.state = 'WALKING_TO_CABINET';
    tech.override = { kind: 'ASSIGN_MACHINE', targetMachineId: machineId };
    emitFloorEvent(state, machine.pos.x, machine.pos.y, 'DISPATCHED', 'repair');
    return true;
  }

  if (machine.activeFaultId === null) return false;
  let ticket: Ticket | undefined = state.tickets.find(
    (t) => t.machineId === machineId && t.status !== 'RESOLVED',
  );
  if (!ticket) {
    const def = FAULTS_BY_ID[machine.activeFaultId];
    ticket = {
      id: `ticket-ovr-${state.tickets.length + 1}-${Math.round(state.elapsedSec * 10)}`,
      machineId,
      faultId: machine.activeFaultId,
      severity: def.severity,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: state.elapsedSec,
      assignedRole: def.initialRole,
      escalated: false,
    };
    state.tickets.push(ticket);
  }

  const prevEscalatedBy = ticket.escalatedByTechId;
  if (tech.assignedTicketId !== ticket.id) {
    releaseTechAssignments(state, tech);
  }
  for (const other of state.techs) {
    if (other.id !== tech.id && (other.assignedTicketId === ticket.id || ticket.assignedTechId === other.id)) {
      releaseTechAssignments(state, other);
      other.state = 'IDLE';
    }
  }
  if (prevEscalatedBy !== undefined) ticket.escalatedByTechId = prevEscalatedBy;

  ticket.status = 'ASSIGNED';
  ticket.assignedTechId = tech.id;
  ticket.needsEscalation = false;
  if (
    tech.role !== 'attendant' &&
    (ticket.triageStatus === 'PENDING_ATTENDANT' || ticket.triageStatus === 'ATTENDANT_ASSESSING')
  ) {
    ticket.triageStatus = 'CALLED_TECH';
    ticket.assignedRole = getTechRoleForFault(ticket.faultId);
  } else if (tech.role === 'attendant' && !ticket.triageStatus) {
    ticket.triageStatus = 'PENDING_ATTENDANT';
  }
  ticket.escalated = tech.role === 'lead_tech' || Boolean(ticket.escalated);
  if (
    tech.role !== 'attendant' &&
    ticket.triageStatus === 'CALLED_TECH' &&
    Boolean(ticket.calledByStaffId) &&
    Boolean(ticket.radioCallId) &&
    !ticket.rogerSent
  ) {
    ticket.rogerSent = true;
    emitSimRadioEvent(state, {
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
  }
  tech.assignedTicketId = ticket.id;
  tech.floorJob = null;
  tech.path = path;
  tech.actionRemainingSec = 0;
  tech.state = 'WALKING_TO_CABINET';
  tech.override = { kind: 'ASSIGN_MACHINE', targetMachineId: machineId };
  emitFloorEvent(state, machine.pos.x, machine.pos.y, 'DISPATCHED', 'repair');
  return true;
}

export function cancelTechOverride(state: SimState, techId: string): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech || !tech.override) return false;
  const wasForceRest = tech.override.kind === 'FORCE_REST';
  tech.override = undefined;
  if (wasForceRest && tech.state === 'RESTING' && tech.stamina >= TECH_TUNING.lowStaminaThreshold) {
    tech.state = 'IDLE';
    tech.path = [];
  }
  return true;
}

export function recallTechToFloor(state: SimState, techId: string): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech || tech.state !== 'RESTING') return false;
  tech.override = { kind: 'RETURN_TO_FLOOR' };
  tech.state = 'IDLE';
  tech.path = [];
  emitFloorEvent(state, tech.pos.x, tech.pos.y, 'BACK ON FLOOR', 'warn');
  return true;
}
