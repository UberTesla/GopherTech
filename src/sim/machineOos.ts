import type {
  Machine,
  OosReason,
  PendingOosFollowUp,
  SimState,
} from './types';
import { appendFloorLog } from './activityLog';
import { FAULTS_BY_ID } from './faults';
import { emitFloorEvent } from './floorActions';
import { kickGuestFromMachine } from './guests';
import { requestMachineAudit } from './machineAudit';
import { setMachineOos } from './overrides';
import { sendPatronLeaving } from './patron';

export interface RequestMachineOosOptions {
  readonly mode: 'immediate' | 'graceful';
  readonly reason?: string;
  readonly requestedBy?: 'player' | 'policy';
  readonly followUp?: PendingOosFollowUp;
}

export interface RequestMachineOosResult {
  readonly outcome: 'already_oos' | 'oos_now' | 'queued' | 'not_found' | 'blocked';
  readonly forcedByBlocker?: boolean;
  readonly wasGraceful?: boolean;
  readonly reason?: string;
}

const VALID_OOS_REASONS: Readonly<Record<string, OosReason>> = {
  NO_PARTS: 'NO_PARTS',
  AWAITING_BOARD: 'AWAITING_BOARD',
  MANUAL: 'MANUAL',
  DONOR: 'DONOR',
  GAMING_SHUTDOWN: 'GAMING_SHUTDOWN',
  fault: 'fault',
  gaming: 'gaming',
  fine: 'fine',
  audit: 'audit',
  coin_test: 'coin_test',
  manual: 'MANUAL',
};

function mapReasonToOosReason(reason?: string): OosReason {
  if (!reason) return 'MANUAL';
  return VALID_OOS_REASONS[reason] ?? 'MANUAL';
}

function getFollowUpSuffix(followUp?: PendingOosFollowUp): string {
  if (followUp === 'audit_only') return ' (follow-up: Spot Audit)';
  if (followUp === 'remediate') return ' (follow-up: Audit & Remediate)';
  return '';
}

function releaseIncomingWalkers(state: SimState, machineId: string): void {
  for (const patron of state.patrons) {
    if (patron.state === 'WALKING_TO_CABINET' && patron.targetMachineId === machineId) {
      sendPatronLeaving(patron, state.grid);
    }
  }
}

export function isHardOosBlocker(
  machine: Pick<
    Machine,
    | 'state'
    | 'activeFaultId'
    | 'oosReason'
    | 'denomGamingSealRequired'
    | 'unflaggedSealIssue'
    | 'diagnosticCase'
  >,
): boolean {
  if (machine.state === 'AWAITING_INSPECTOR' || machine.state === 'JACKPOT_LOCKUP') {
    return true;
  }
  if (
    machine.oosReason === 'fine' ||
    machine.oosReason === 'GAMING_SHUTDOWN' ||
    machine.oosReason === 'AWAITING_BOARD' ||
    machine.oosReason === 'gaming'
  ) {
    return true;
  }
  if (Boolean(machine.denomGamingSealRequired) || Boolean(machine.unflaggedSealIssue)) {
    return true;
  }
  if (Boolean(machine.diagnosticCase?.disputedJackpot)) {
    return true;
  }
  if (machine.activeFaultId !== null) {
    if (
      machine.state === 'FAULTED' ||
      machine.state === 'DIAGNOSING' ||
      machine.state === 'AWAITING_PART' ||
      machine.state === 'REPAIRING' ||
      Boolean(FAULTS_BY_ID[machine.activeFaultId]?.requiresGamingBoard)
    ) {
      return true;
    }
  }
  return false;
}

export function isMachineOccupied(
  state: Pick<SimState, 'patrons'>,
  machine: Pick<Machine, 'id' | 'patronId' | 'state'>,
): boolean {
  if (machine.patronId !== null || machine.state === 'IN_USE') {
    return true;
  }
  return state.patrons.some((p) => p.state === 'PLAYING' && p.targetMachineId === machine.id);
}

export function requestMachineOos(
  state: SimState,
  machineId: string,
  opts: RequestMachineOosOptions,
): RequestMachineOosResult {
  const idx = state.machines.findIndex((m) => m.id === machineId);
  if (idx === -1) {
    return { outcome: 'not_found', reason: 'Cabinet not found' };
  }

  const machine = state.machines[idx];
  if (machine.pendingInstall || machine.pendingRemoval) {
    return { outcome: 'blocked', reason: 'Cabinet is being installed or removed' };
  }

  const alreadyOos =
    machine.state === 'OUT_OF_SERVICE' &&
    !(machine.oosReason === 'coin_test' && Boolean(machine.needsCoinTest));
  if (alreadyOos) {
    machine.pendingOos = undefined;
    return { outcome: 'already_oos', wasGraceful: false };
  }

  const hardBlocker = isHardOosBlocker(machine);
  const occupied = isMachineOccupied(state, machine);

  if (opts.mode === 'immediate' || hardBlocker || !occupied) {
    const forcedByBlocker = opts.mode === 'graceful' && occupied && hardBlocker;
    machine.pendingOos = undefined;
    if (occupied) {
      kickGuestFromMachine(state, machineId, hardBlocker ? 'hard_tilt' : 'manual');
    }
    const oosReason = mapReasonToOosReason(opts.reason);
    const detail =
      opts.reason && opts.reason !== 'manual' && opts.reason !== 'MANUAL'
        ? opts.reason
        : undefined;
    setMachineOos(state, machineId, oosReason, undefined, detail);
    if (opts.followUp === 'audit_only' || opts.followUp === 'remediate') {
      requestMachineAudit(state, machineId, opts.followUp, { forceClearSeat: true });
    }
    return { outcome: 'oos_now', forcedByBlocker, wasGraceful: false };
  }

  const reason = opts.reason ?? 'manual';
  const requestedBy = opts.requestedBy ?? 'player';
  const followUp = opts.followUp && opts.followUp !== 'none' ? opts.followUp : undefined;

  state.machines[idx] = {
    ...machine,
    pendingOos: {
      requestedAtSec: state.elapsedSec,
      reason,
      requestedBy,
      ...(followUp ? { followUp } : {}),
    },
  };

  releaseIncomingWalkers(state, machineId);

  appendFloorLog(state, {
    category: 'cabinet',
    tone: 'info',
    action: 'PENDING OOS',
    detail: `${machine.id.toUpperCase()} queued OOS after current guest leaves${getFollowUpSuffix(followUp)}`,
    machineId,
  });
  emitFloorEvent(state, machine.pos.x, machine.pos.y, 'OOS QUEUED', 'warn');

  return { outcome: 'queued', forcedByBlocker: false, wasGraceful: true };
}

export function cancelPendingOos(state: SimState, machineId: string): boolean {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine || !machine.pendingOos) return false;
  machine.pendingOos = undefined;
  appendFloorLog(state, {
    category: 'cabinet',
    tone: 'info',
    action: 'OOS CANCEL',
    detail: `${machine.id.toUpperCase()} cancelled pending OOS`,
    machineId,
  });
  return true;
}

export function promotePendingOosOnSeatClear(state: SimState, machineId: string): boolean {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine || !machine.pendingOos) return false;
  if (isMachineOccupied(state, machine)) return false;

  const req = machine.pendingOos;
  machine.pendingOos = undefined;

  if (isHardOosBlocker(machine) || machine.state === 'OUT_OF_SERVICE') {
    return false;
  }

  const oosReason = mapReasonToOosReason(req.reason);
  const detail = req.reason === 'audit' ? 'Queued after guest' : 'After guest left';
  setMachineOos(state, machineId, oosReason, undefined, detail);

  if (req.followUp === 'audit_only' || req.followUp === 'remediate') {
    requestMachineAudit(state, machineId, req.followUp, { forceClearSeat: true });
  }
  return true;
}

export function sweepPendingOos(state: SimState): number {
  let promoted = 0;
  for (const m of state.machines) {
    if (!m.pendingOos) continue;
    if (isHardOosBlocker(m) || m.state === 'OUT_OF_SERVICE') {
      m.pendingOos = undefined;
      continue;
    }
    releaseIncomingWalkers(state, m.id);
    if (!isMachineOccupied(state, m)) {
      if (promotePendingOosOnSeatClear(state, m.id)) {
        promoted += 1;
      }
    }
  }
  return promoted;
}

export function forceGuestLeaveForDebug(
  state: SimState,
  machineId?: string,
): { machineId: string; patronId: string; promotedToOos: boolean } | null {
  const findTarget = (): Machine | undefined => {
    if (machineId !== undefined) {
      const m = state.machines.find((x) => x.id === machineId);
      if (m && isMachineOccupied(state, m)) return m;
    }
    const pendingOcc = state.machines.find((x) => Boolean(x.pendingOos) && isMachineOccupied(state, x));
    if (pendingOcc) return pendingOcc;
    return state.machines.find((x) => isMachineOccupied(state, x));
  };

  const machine = findTarget();
  if (!machine) return null;

  const patron = state.patrons.find(
    (p) => p.id === machine.patronId || (p.state === 'PLAYING' && p.targetMachineId === machine.id),
  );
  if (!patron) return null;

  const mIdx = state.machines.findIndex((x) => x.id === machine.id);
  if (mIdx !== -1) {
    state.machines[mIdx] = {
      ...state.machines[mIdx],
      state: state.machines[mIdx].state === 'IN_USE' ? 'IDLE' : state.machines[mIdx].state,
      patronId: null,
      frustrationSec: 0,
      faultRollElapsedSec: 0,
    };
  }
  sendPatronLeaving(patron, state.grid);

  const promotedToOos = promotePendingOosOnSeatClear(state, machine.id);
  return { machineId: machine.id, patronId: patron.id, promotedToOos };
}
