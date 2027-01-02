import type {
  FaultId,
  SimRadioEvent,
  SimRadioEventKind,
  SimState,
  StaffRole,
  TicketTriageStatus,
} from './types';
import { FAULTS_BY_ID } from './faults';
import { getTaskPriority } from './priorities';
import { getEffectiveShiftState, isTechScheduledForShift } from './shiftConfig';

export const ATTENDANT_TOGGLEABLE_FAULTS: readonly FaultId[] = [
  'TITO_PAPER_OUT',
  'TITO_JAM',
  'BILL_VAL_JAM',
  'DOOR_OPEN_TILT',
  'TOUCH_DRIFT',
];

export const DEFAULT_ATTENDANT_RESPONSIBILITIES: Readonly<Record<FaultId, boolean>> = {
  TITO_PAPER_OUT: true,
  TITO_JAM: true,
  BILL_VAL_JAM: true,
  DOOR_OPEN_TILT: false,
  TOUCH_DRIFT: false,
  BILL_VAL_FAIL: false,
  BUTTON_STUCK: false,
  TOUCH_DEAD: false,
  PSU_FAULT: false,
  RAM_CLEAR_TILT: false,
  CASHBOX_FULL: false,
};

export const DISPATCH_TUNING = {
  attendantAssessBaseSec: 1.8,
  attendantAssessMinSec: 0.9,
  maxQueuedRadioEvents: 30,
} as const;

export interface FaultDispatchMeta {
  readonly faultId: FaultId;
  readonly label: string;
  readonly attendantCallout: string;
  readonly toggleable: boolean;
  readonly lockReason?: 'Part Swap' | 'Gaming Seal';
}

export const FAULT_DISPATCH_META: readonly FaultDispatchMeta[] = [
  {
    faultId: 'TITO_PAPER_OUT',
    label: 'Ticket Paper Out',
    attendantCallout: 'Out of ticket paper',
    toggleable: true,
  },
  {
    faultId: 'TITO_JAM',
    label: 'Ticket Printer Jam',
    attendantCallout: 'Printer is jammed',
    toggleable: true,
  },
  {
    faultId: 'BILL_VAL_JAM',
    label: 'Bill Validator Jam',
    attendantCallout: 'Bill acceptor is jammed',
    toggleable: true,
  },
  {
    faultId: 'DOOR_OPEN_TILT',
    label: 'Door Open Tilt',
    attendantCallout: 'Says door open',
    toggleable: true,
  },
  {
    faultId: 'TOUCH_DRIFT',
    label: 'Touchscreen Drift',
    attendantCallout: "Touchscreen isn't working right",
    toggleable: true,
  },
  {
    faultId: 'BILL_VAL_FAIL',
    label: 'Bill Validator Fail',
    attendantCallout: "Won't take any bills",
    toggleable: false,
    lockReason: 'Part Swap',
  },
  {
    faultId: 'BUTTON_STUCK',
    label: 'Stuck Button',
    attendantCallout: 'Button is stuck',
    toggleable: false,
    lockReason: 'Part Swap',
  },
  {
    faultId: 'TOUCH_DEAD',
    label: 'Dead Touchscreen',
    attendantCallout: "Touchscreen isn't responding",
    toggleable: false,
    lockReason: 'Part Swap',
  },
  {
    faultId: 'PSU_FAULT',
    label: 'Power Supply Fault',
    attendantCallout: 'Machine went dark',
    toggleable: false,
    lockReason: 'Part Swap',
  },
  {
    faultId: 'RAM_CLEAR_TILT',
    label: 'RAM Clear / Logic Tilt',
    attendantCallout: "Machine's locked up with an error",
    toggleable: false,
    lockReason: 'Gaming Seal',
  },
  {
    faultId: 'CASHBOX_FULL',
    label: 'Cashbox Full',
    attendantCallout: 'Cashbox is full',
    toggleable: false,
  },
];

let radioEventSeq = 0;

export function isAttendantFirstDispatchEnabled(
  state: Pick<SimState, 'attendantFirstDispatch'>,
): boolean {
  return state.attendantFirstDispatch !== false;
}

export function setAttendantFirstDispatch(state: SimState, enabled: boolean): boolean {
  state.attendantFirstDispatch = Boolean(enabled);
  return state.attendantFirstDispatch;
}

export function isFaultToggleableForAttendant(faultId: FaultId): boolean {
  return ATTENDANT_TOGGLEABLE_FAULTS.includes(faultId);
}

export function canAttendantHandleFault(
  state: Pick<SimState, 'attendantResponsibilities'>,
  faultId: FaultId,
): boolean {
  if (!isFaultToggleableForAttendant(faultId)) return false;
  const override = state.attendantResponsibilities?.[faultId];
  return typeof override === 'boolean'
    ? override
    : DEFAULT_ATTENDANT_RESPONSIBILITIES[faultId];
}

export function getEffectiveAttendantResponsibilities(
  state: Pick<SimState, 'attendantResponsibilities'>,
): Record<FaultId, boolean> {
  const result = { ...DEFAULT_ATTENDANT_RESPONSIBILITIES };
  for (const id of ATTENDANT_TOGGLEABLE_FAULTS) {
    result[id] = canAttendantHandleFault(state, id);
  }
  return result;
}

export function setAttendantResponsibility(
  state: SimState,
  faultId: FaultId,
  attendantHandles: boolean,
): boolean {
  if (!isFaultToggleableForAttendant(faultId)) return false;
  state.attendantResponsibilities = {
    ...(state.attendantResponsibilities ?? {}),
    [faultId]: Boolean(attendantHandles),
  };
  return true;
}

export function resetDispatchResponsibilities(state: SimState): void {
  state.attendantFirstDispatch = true;
  state.attendantResponsibilities = { ...DEFAULT_ATTENDANT_RESPONSIBILITIES };
}

export function getTechRoleForFault(faultId: FaultId): StaffRole {
  const base = FAULTS_BY_ID[faultId].initialRole;
  return base === 'attendant' ? 'green_tech' : base;
}

export function hasOnDutyAttendantForTriage(
  state: Pick<SimState, 'techs' | 'shiftState'>,
): boolean {
  const currentShift = getEffectiveShiftState(state).current;
  return state.techs.some(
    (tech) =>
      tech.role === 'attendant' &&
      !tech.suspended &&
      !tech.clockedOut &&
      isTechScheduledForShift(tech, currentShift) &&
      getTaskPriority(tech, 'CUSTOMER_SERVICE') > 0,
  );
}

export function shouldStartAttendantTriage(
  state: Pick<SimState, 'attendantFirstDispatch' | 'techs' | 'shiftState'>,
): boolean {
  return isAttendantFirstDispatchEnabled(state) && hasOnDutyAttendantForTriage(state);
}

export function createTicketDispatchFields(
  state: Pick<SimState, 'attendantFirstDispatch' | 'attendantResponsibilities' | 'techs' | 'shiftState'>,
  faultId: FaultId,
): { assignedRole: StaffRole; triageStatus?: TicketTriageStatus } {
  if (shouldStartAttendantTriage(state)) {
    return {
      assignedRole: 'attendant',
      triageStatus: 'PENDING_ATTENDANT',
    };
  }
  if (canAttendantHandleFault(state, faultId) && hasOnDutyAttendantForTriage(state)) {
    return {
      assignedRole: 'attendant',
      triageStatus: 'HANDLED_BY_ATTENDANT',
    };
  }
  return {
    assignedRole: getTechRoleForFault(faultId),
  };
}

export function emitSimRadioEvent(
  state: SimState,
  input: {
    kind: SimRadioEventKind;
    callId?: string;
    machineId: string;
    themeName?: string;
    spokenName?: string;
    faultId: FaultId;
    speakerStaffId: string;
    speakerName: string;
    speakerRole: StaffRole;
    callerStaffId?: string;
  },
): SimRadioEvent {
  if (!Array.isArray(state.radioEvents)) {
    state.radioEvents = [];
  }
  if (input.kind === 'tech_roger' && input.callId) {
    const existing = state.radioEvents.find(
      (e) => e.kind === 'tech_roger' && e.callId === input.callId,
    );
    if (existing) return existing;
  }
  radioEventSeq += 1;
  const ev: SimRadioEvent = {
    id: `radio-${Math.round(state.elapsedSec * 10)}-${radioEventSeq}`,
    ...(input.callId ? { callId: input.callId } : {}),
    kind: input.kind,
    machineId: input.machineId,
    ...(input.themeName ? { themeName: input.themeName } : {}),
    ...(input.spokenName ? { spokenName: input.spokenName } : {}),
    faultId: input.faultId,
    speakerStaffId: input.speakerStaffId,
    speakerName: input.speakerName,
    speakerRole: input.speakerRole,
    ...(input.callerStaffId ? { callerStaffId: input.callerStaffId } : {}),
  };
  state.radioEvents.push(ev);
  if (state.radioEvents.length > DISPATCH_TUNING.maxQueuedRadioEvents) {
    state.radioEvents.splice(0, state.radioEvents.length - DISPATCH_TUNING.maxQueuedRadioEvents);
  }
  return ev;
}
