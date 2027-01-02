import { COMPLIANCE_TUNING, canDismissInspectorEarly } from '../../sim/compliance';
import { FAULTS_BY_ID } from '../../sim/faults';
import {
  COMP_CONFIG,
  PATRON_TIER_CONFIG,
  canIssueComp,
  getPatronDisplayName,
  getPatronHappiness,
  getPatronTier,
} from '../../sim/guests';
import { DISCIPLINE_LABELS, isMentorEligible } from '../../sim/hrCompliance';
import { hasEligibleAuditorOnShift } from '../../sim/machineAudit';
import { getStaffInitials } from '../../sim/meal';
import { PART_TYPES } from '../../sim/parts';
import { countWaitingForGaming, getGamingMood, getMaxPrioritySlots, isPolicyEffective } from '../../sim/policyConfig';
import { getEffectiveTaskPriorities } from '../../sim/priorities';
import {
  getPromotionEligibility,
  getStaffFullName,
  getStaffRoleBadge,
  getStaffRoleLabel,
} from '../../sim/progression';
import {
  CASINO_ROOM_DEFS,
  ROOM_BLUEPRINT_REFUND_RATIO,
  countRoomStaff,
  getRoom,
  getRoomDoorTile,
  getRoomExpansionCost,
  getRoomFacing,
  getRoomTileCost,
  isRoomStaffed,
  isSupportRole,
} from '../../sim/roomConfig';
import { getStaffAssignedShift } from '../../sim/shiftConfig';
import { isRunningToJackpot } from '../../sim/techHelpers';
import type { DisciplineLevel, SimState, StaffRole } from '../../sim/types';
import { countPartsCages, getEligibleDonorMachines } from '../../sim/world';
import type {
  EntityInspectionSnapshot,
  MachineInspectionSnapshot,
  SelectedEntityRef,
} from './sceneTypes';

export function buildMachineInspectionSnapshot(
  simState: SimState,
  machineId: string | null,
): MachineInspectionSnapshot | null {
  const machine = machineId !== null ? simState.machines.find((m) => m.id === machineId) : undefined;
  if (!machine) return null;
    const fault = machine.activeFaultId !== null ? FAULTS_BY_ID[machine.activeFaultId] : null;
    const ticket = simState.tickets.find((t) => t.machineId === machine.id && t.status !== 'RESOLVED') ?? null;
    const rawTechId =
      machine.diagnosticSession?.techId ??
      ticket?.escalatedByTechId ??
      ticket?.assignedTechId ??
      machine.assignedTechId;
    const resolvedTech =
      (rawTechId !== null ? simState.techs.find((t) => t.id === rawTechId) : undefined) ??
      simState.techs.find((t) => t.role !== 'bench_tech' && !isSupportRole(t.role)) ??
      simState.techs[0];
    const assignedTechId = resolvedTech?.id ?? null;
    const assignedTechName = resolvedTech?.name ?? null;
    const assignedTechMasteryPct =
      resolvedTech && fault
        ? resolvedTech.role === 'lead_tech'
          ? 100
          : Math.round(resolvedTech.knownFaults[fault.id] ?? 0)
        : 0;
    const eligibleDonorIds = getEligibleDonorMachines(simState, machine.id).map((m) => m.id);
    const dispatchableStaff = simState.techs
      .filter((t) => t.role !== 'bench_tech' && !isSupportRole(t.role))
      .map((t) => ({ id: t.id, name: t.name, role: t.role, state: t.state }));
    const dismissCheck = canDismissInspectorEarly(simState);
    return {
      machine, fault, ticket, inspector: simState.inspector,
      assignedTechId, assignedTechName, assignedTechMasteryPct,
      partsInventory: simState.partsInventory, eligibleDonorIds, dispatchableStaff,
      strictCoinTestActive: isPolicyEffective(simState, 'strictCoinTest'),
      gamingMood: getGamingMood(simState),
      waitingForGaming: countWaitingForGaming(simState),
      canDismissGaming: dismissCheck.ok,
      ...(dismissCheck.reason ? { dismissGamingReason: dismissCheck.reason } : {}),
      hasEligibleAuditorOnShift: hasEligibleAuditorOnShift(simState),
      debugRevealHiddenCause: Boolean(simState.debugRevealHiddenCause),
      preferGracefulOos: isPolicyEffective(simState, 'preferGracefulOos'),
      licenseInventory: simState.licenseInventory ?? [],
      cash: simState.cash,
  };
}

export function buildEntityInspectionSnapshot(
  simState: SimState,
  ref: SelectedEntityRef,
): EntityInspectionSnapshot | null {

    if (ref.kind === 'tech') {
      const tech = simState.techs.find((t) => t.id === ref.id);
      if (!tech) { return null; }
      const partner = tech.pairedWithTechId
        ? simState.techs.find((t) => t.id === tech.pairedWithTechId)
        : undefined;
      const discLevel: DisciplineLevel = tech.disciplineLevel ?? 0;
      const eligibleMentors = simState.techs
        .filter((t) => t.id !== tech.id && isMentorEligible(t))
        .map((t) => ({ id: t.id, fullName: getStaffFullName(t), roleBadge: getStaffRoleBadge(t) }));
      const ticket = tech.assignedTicketId !== null
        ? simState.tickets.find((t) => t.id === tech.assignedTicketId)
        : undefined;
      return {
        kind: 'tech',
        id: tech.id,
        name: tech.name,
        fullName: getStaffFullName(tech),
        initials: getStaffInitials(tech),
        role: tech.role,
        roleBadge: getStaffRoleBadge(tech),
        roleLabel: getStaffRoleLabel(tech),
        promotedFromWithin: Boolean(tech.promotedFromWithin),
        promotion: getPromotionEligibility(tech),
        ...(partner ? { pairedWithTechId: partner.id, pairedWithName: getStaffFullName(partner) } : {}),
        shadowRequiredRemaining: tech.shadowRequiredRemaining ?? 0,
        disciplineLevel: discLevel,
        disciplineLabel: DISCIPLINE_LABELS[discLevel],
        disciplineCount: tech.disciplineHistory?.length ?? 0,
        suspended: Boolean(tech.suspended),
        ...(tech.suspendedReason ? { suspendedReason: tech.suspendedReason } : {}),
        assignedShift: getStaffAssignedShift(tech),
        clockedOut: Boolean(tech.clockedOut),
        eligibleMentors,
        taskPriorities: getEffectiveTaskPriorities(tech),
        maxPrioritySlots: getMaxPrioritySlots(simState),
        state: tech.state,
        stamina: tech.stamina,
        carriedPart: tech.carriedPart,
        ...(tech.override ? { override: { ...tech.override } } : {}),
        currentMachineId: ticket?.machineId ?? (tech.floorJob?.machineId || null),
        floorJobKind: tech.floorJob?.kind ?? null,
        actionRemainingSec: tech.actionRemainingSec,
        actionTotalSec: tech.actionTotalSec ?? 0,
        runningToJackpot: isRunningToJackpot(tech),
        knownFaults: { ...tech.knownFaults },
        activityLog: tech.activityLog ?? [],
      };
    }

    if (ref.kind === 'patron') {
      const patron = simState.patrons.find((p) => p.id === ref.id);
      if (!patron) { return null; }
      const tier = getPatronTier(patron);
      const tierDef = PATRON_TIER_CONFIG[tier];
      const drinkChk = canIssueComp(simState, patron, 'drink');
      const freePlayChk = canIssueComp(simState, patron, 'free_play');
      const mealChk = canIssueComp(simState, patron, 'meal');
      return {
        kind: 'patron',
        id: patron.id,
        state: patron.state,
        tier,
        tierLabel: tierDef.label,
        tierShort: tierDef.shortLabel,
        happiness: getPatronHappiness(patron),
        isTracked: Boolean(patron.isTracked),
        displayName: getPatronDisplayName(patron),
        trackedCoinIn: patron.trackedCoinIn ?? 0,
        trackedNetWin: patron.trackedNetWin ?? 0,
        compEligibility: {
          drink: { ok: drinkChk.ok, cost: COMP_CONFIG.drink.cost, ...(drinkChk.reason ? { reason: drinkChk.reason } : {}) },
          free_play: { ok: freePlayChk.ok, cost: COMP_CONFIG.free_play.cost, ...(freePlayChk.reason ? { reason: freePlayChk.reason } : {}) },
          meal: { ok: mealChk.ok, cost: COMP_CONFIG.meal.cost, ...(mealChk.reason ? { reason: mealChk.reason } : {}) },
        },
        patience: patron.patience,
        seatedMachineId: patron.targetMachineId,
        sessionRemainingSec: patron.sessionRemainingSec,
        activityLog: patron.activityLog ?? [],
      };
    }

    if (ref.kind === 'inspector') {
      const insp = simState.inspector;
      if (insp.status === 'IDLE') { return null; }
      const currentMachine = simState.machines.find(
        (m) =>
          (m.state === 'REPAIRING' && m.activeFaultId !== null && Boolean(FAULTS_BY_ID[m.activeFaultId].requiresGamingBoard)) ||
          m.state === 'AWAITING_INSPECTOR',
      );
      const dismissCheck = canDismissInspectorEarly(simState);
      return {
        kind: 'inspector',
        status: insp.status,
        etaSec: insp.etaSec,
        totalEtaSec: insp.totalEtaSec ?? (insp.visitType === 'EMERGENCY' ? COMPLIANCE_TUNING.emergencyEtaSec : COMPLIANCE_TUNING.standardEtaSec),
        onSiteRemainingSec: insp.onSiteRemainingSec,
        onSiteTotalSec: insp.onSiteTotalSec ?? COMPLIANCE_TUNING.onSiteVisitSec,
        visitType: insp.visitType,
        currentMachineId: currentMachine?.id ?? null,
        canDismissEarly: dismissCheck.ok,
        ...(dismissCheck.reason ? { dismissBlockedReason: dismissCheck.reason } : {}),
      };
    }

    if (ref.kind === 'room') {
      const room = getRoom(simState, ref.id);
      if (!room) {
        return null;
      }
      const def = CASINO_ROOM_DEFS[room.id];
      const staffCount = countRoomStaff(simState, room.id);
      const freeEdits = Boolean(simState.debugFreeRoomEdits);
      const roleLabels: Partial<Record<StaffRole, string>> = {
        cage_cashier: 'Cage Cashier',
        cocktail_server: 'Cocktail Server',
        club_host: 'Club Host',
      };
      return {
        kind: 'room',
        id: room.id,
        label: def.label,
        x: room.x,
        y: room.y,
        width: room.width,
        height: room.height,
        minWidth: def.minWidth,
        minHeight: def.minHeight,
        tileCost: def.tileCost,
        facing: getRoomFacing(room, simState.grid.width, simState.grid.height),
        doorTile: getRoomDoorTile(room, simState.grid.width, simState.grid.height),
        staffed: isRoomStaffed(simState, room.id),
        staffCount,
        requiresStaff: def.staffRole !== null,
        staffRoleLabel: def.staffRole ? (roleLabels[def.staffRole] ?? def.staffRole) : null,
        summary: def.summary,
        expandWCost: freeEdits ? 0 : getRoomExpansionCost(room, room.width + 1, room.height),
        expandHCost: freeEdits ? 0 : getRoomExpansionCost(room, room.width, room.height + 1),
        canShrinkW:
          (room.width - 1 >= def.minWidth && room.height >= def.minHeight) ||
          (room.width - 1 >= def.minHeight && room.height >= def.minWidth),
        canShrinkH:
          (room.width >= def.minWidth && room.height - 1 >= def.minHeight) ||
          (room.width >= def.minHeight && room.height - 1 >= def.minWidth),
        refundAmount: Math.round(getRoomTileCost(room.id, room.width, room.height) * ROOM_BLUEPRINT_REFUND_RATIO),
      };
    }

    // Parts Cage
    const tile = simState.grid.tiles[ref.y]?.[ref.x];
    if (!tile || tile.type !== 'parts_cage') {
      return null;
    }
    let totalGood = 0;
    let totalBroken = 0;
    let outCount = 0;
    for (const p of PART_TYPES) {
      const s = simState.partsInventory[p];
      totalGood += s.good;
      totalBroken += s.broken;
      if (s.good <= 0) outCount += 1;
    }
    return {
      kind: 'cage',
      x: ref.x,
      y: ref.y,
      totalGood,
      totalBroken,
      outCount,
      activeOrderCount: simState.partOrders.length,
      cageCountOnFloor: countPartsCages(simState.grid),
    };
}
