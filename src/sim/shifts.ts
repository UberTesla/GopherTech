import type { ShiftName, ShiftRecapEntry, SimState, SlotTech, StaffShiftAssignment } from './types';
import { appendFloorLog, appendTechLog } from './activityLog';
import { applyArcadeShiftRollover } from './arcadeLoop';
import { emitPaLine } from './flavor';
import { emitFloorEvent } from './floorActions';
import { rollShiftFloorEvent } from './floorEvents';
import { sampleMetricsSnapshot } from './metrics';
import { findEntranceTile } from './patron';
import { runInternalAudit } from './policies';
import { getPolicyBandwidthSnapshot, isPolicyEffective } from './policyConfig';
import {
  SHIFT_LABELS,
  SHIFT_TUNING,
  createEmptyShiftAccum,
  getEffectiveShiftState,
  getNextShift,
  isTechScheduledForShift,
} from './shiftConfig';
import { appendStaffLog } from './staffLog';

export function isTechBusyWithUrgentWork(tech: SlotTech): boolean {
  return (
    tech.assignedTicketId !== null ||
    tech.floorJob !== null ||
    tech.state === 'DIAGNOSING' ||
    tech.state === 'REPAIRING' ||
    tech.state === 'WALKING_TO_PARTS'
  );
}

export function setStaffShift(
  state: SimState,
  techId: string,
  shift: StaffShiftAssignment,
): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech) return false;
  tech.assignedShift = shift;
  const currentShift = getEffectiveShiftState(state).current;

  if (isTechScheduledForShift(tech, currentShift)) {
    tech.clockedOut = false;
  } else if (!isTechBusyWithUrgentWork(tech)) {
    tech.clockedOut = true;
    tech.state = 'IDLE';
    tech.path = [];
    tech.override = undefined;
  }

  appendTechLog(state, tech, 'SHIFT', `Assigned to ${shift.toUpperCase()} shift`, 'info');
  return true;
}

export function transitionToShift(
  state: SimState,
  targetShift?: ShiftName,
  rng: () => number = Math.random,
): ShiftRecapEntry {
  const current = getEffectiveShiftState(state);
  const accum = state.shiftAccum ?? createEmptyShiftAccum();
  sampleMetricsSnapshot(state);
  const recap: ShiftRecapEntry = {
    day: current.day,
    shift: current.current,
    actualWin: Math.round(accum.actualWin),
    theoWin: Math.round(accum.theoWin),
    payrollPaid: Math.round(accum.payrollPaid),
    faultsCleared: accum.faultsCleared,
    gamingFines: Math.round(accum.gamingFines),
    clubSignUps: accum.clubSignUps,
    completedAtSec: state.elapsedSec,
  };

  const gradedRecap = applyArcadeShiftRollover(state, recap);
  if (!Array.isArray(state.shiftRecaps)) state.shiftRecaps = [];
  state.shiftRecaps.push(gradedRecap);
  if (state.shiftRecaps.length > SHIFT_TUNING.maxRecapEntries) {
    state.shiftRecaps.splice(0, state.shiftRecaps.length - SHIFT_TUNING.maxRecapEntries);
  }
  state.shiftAccum = createEmptyShiftAccum();

  let nextShift: ShiftName;
  let nextDay = current.day;
  if (targetShift !== undefined) {
    nextShift = targetShift;
    if (current.current === 'graveyard' && targetShift === 'day') {
      nextDay += 1;
    }
  } else {
    const step = getNextShift(current.current);
    nextShift = step.next;
    nextDay += step.dayIncrement;
  }

  state.shiftState = {
    current: nextShift,
    day: nextDay,
    shiftElapsedSec: 0,
    shiftDurationSec: current.shiftDurationSec,
  };

  // Clock on-shift staff in; gracefully clock off-shift staff out when idle
  for (const tech of state.techs) {
    const wasOff = Boolean(tech.clockedOut);
    if (isTechScheduledForShift(tech, nextShift)) {
      tech.clockedOut = false;
      if (wasOff) {
        appendStaffLog(state, {
          tech,
          kind: 'action',
          summary: `Clocked in for D${nextDay} ${SHIFT_LABELS[nextShift]}`,
          tags: ['action', 'shift', 'shift_system'],
        });
      }
    } else if (!isTechBusyWithUrgentWork(tech)) {
      tech.clockedOut = true;
      tech.state = 'IDLE';
      tech.path = [];
      tech.override = undefined;
      if (!wasOff) {
        appendStaffLog(state, {
          tech,
          kind: 'action',
          summary: `Clocked out at end of ${SHIFT_LABELS[current.current]}`,
          tags: ['action', 'shift', 'shift_system'],
        });
      }
    }
  }

  const entrance = findEntranceTile(state.grid);
  emitFloorEvent(state, entrance.x, entrance.y, `D${nextDay} · ${SHIFT_LABELS[nextShift]}`, 'warn');
  emitPaLine(state, 'shift', { priority: 'low', rng });
  appendFloorLog(state, {
    category: 'system',
    tone: 'info',
    action: 'SHIFT',
    detail: `D${recap.day} ${SHIFT_LABELS[recap.shift]} ended (Act $${recap.actualWin} / Theo $${recap.theoWin}, ${recap.faultsCleared} fixed, Fines $${recap.gamingFines}, Club +${recap.clubSignUps}) → D${nextDay} ${SHIFT_LABELS[nextShift]}`,
  });

  const bw = getPolicyBandwidthSnapshot(state);
  if (bw.overBandwidth) {
    appendFloorLog(state, {
      category: 'system',
      tone: 'warn',
      action: 'BANDWIDTH',
      detail: `Shift handoff dropped bandwidth to ${bw.capacity} (used ${bw.used}) — excess policies paused`,
    });
  }

  if (nextShift === 'graveyard' && isPolicyEffective(state, 'autoInternalAudit')) {
    runInternalAudit(state);
  }

  if (targetShift === undefined) {
    rollShiftFloorEvent(state, rng);
  }

  return recap;
}

export function tickShift(
  state: SimState,
  dtSec: number,
  rng: () => number = Math.random,
): boolean {
  if (dtSec <= 0) return false;
  const current = getEffectiveShiftState(state);
  state.shiftState = current;
  current.shiftElapsedSec += dtSec;
  if (current.shiftElapsedSec >= current.shiftDurationSec) {
    transitionToShift(state, undefined, rng);
    return true;
  }
  return false;
}
