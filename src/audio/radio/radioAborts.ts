import type { FaultId, RadioCallFormat } from '../../sim/types';
import type { RadioExchangeTurnNumber } from '../radioExchange';
import type { RadioTuningInput } from './radioTuning';
export interface RadioAbortRecord {
  readonly exchangeId: string;
  readonly ticketId?: string | null;
  readonly machineId?: string | null;
  readonly locationTag?: string | null;
  readonly turnIndex: number;
  readonly reason: string;
  readonly caller: string;
  readonly timestampMs: number;
}

export interface CancelRadioExchangeOptions {
  readonly mode?: 'soft' | 'hard';
  readonly reason?: string;
  readonly caller?: string;
}

export interface RadioExchangeTechInfo {
  readonly staffId?: string;
  readonly name?: string;
  readonly voiceId?: string | null;
}

export interface RadioExchangeOptions {
  readonly exchangeId: string;
  readonly ticketId?: string | null;
  readonly machineId?: string | null;
  readonly locationTag?: string | null;
  readonly callerStaffId?: string;
  readonly callerName?: string | null;
  readonly callerVoiceId?: string | null;
  readonly tech?: RadioExchangeTechInfo | null;
  readonly resolveTech?: () => RadioExchangeTechInfo | null;
  readonly hasAvailableTech?: () => boolean;
  readonly themeName?: string;
  readonly spokenName?: string;
  readonly faultId?: FaultId | null;
  readonly symptomLabel?: string;
  readonly format?: RadioCallFormat;
  readonly startAtTurn?: 1 | 3;
  readonly force?: boolean;
  readonly bypassPoolCap?: boolean;
  readonly tuning?: RadioTuningInput;
  readonly rng?: () => number;
  readonly isStillRelevant?: () => boolean;
  readonly onTurnStart?: (turn: RadioExchangeTurnNumber) => void;
  readonly onConfirmed?: () => void;
  readonly onComplete?: () => void;
  readonly onError?: (reason: string) => void;
}

export interface ActiveExchangeHandle {
  readonly ticketId: string | null;
  readonly machineId: string | null;
  readonly attachTech: (tech: RadioExchangeTechInfo) => void;
  readonly recordAbort: (reason: string, caller: string) => void;
  techAssigned: boolean;
  confirmed: boolean;
  passedTurn2: boolean;
  completed: boolean;
  currentTurnIndex: number;
  softCancelled: boolean;
  hardCancelled: boolean;
  abortRecorded: boolean;
  wakePause: (() => void) | null;
}

let lastRadioAbort: RadioAbortRecord | null = null;
const abortListeners = new Set<(record: RadioAbortRecord | null) => void>();

function notifyAbortListeners(): void {
  const snap = lastRadioAbort ? { ...lastRadioAbort } : null;
  for (const cb of abortListeners) {
    try {
      cb(snap);
    } catch {
      // Ignore listener errors.
    }
  }
}

export function formatLastRadioAbort(record: RadioAbortRecord | null): string {
  if (!record) return 'none';
  return `${record.reason} via ${record.caller} @ T${record.turnIndex}`;
}

export function getLastRadioAbort(): RadioAbortRecord | null {
  return lastRadioAbort ? { ...lastRadioAbort } : null;
}

export function clearLastRadioAbort(): void {
  lastRadioAbort = null;
  notifyAbortListeners();
}

export function onRadioAbortChange(
  cb: (record: RadioAbortRecord | null) => void,
): () => void {
  abortListeners.add(cb);
  return () => {
    abortListeners.delete(cb);
  };
}

export function recordRadioAbort(
  record: Omit<RadioAbortRecord, 'timestampMs'>,
): RadioAbortRecord {
  const full: RadioAbortRecord = {
    exchangeId: record.exchangeId,
    ...(record.ticketId !== undefined ? { ticketId: record.ticketId } : {}),
    ...(record.machineId !== undefined ? { machineId: record.machineId } : {}),
    turnIndex: record.turnIndex,
    reason: record.reason,
    caller: record.caller,
    timestampMs: Date.now(),
  };
  lastRadioAbort = full;
  if (typeof console !== 'undefined' && typeof console.debug === 'function') {
    console.debug('[radio-abort]', {
      exchangeId: full.exchangeId,
      ticketId: full.ticketId ?? null,
      machineId: full.machineId ?? null,
      turnIndex: full.turnIndex,
      reason: full.reason,
      caller: full.caller,
    });
  }
  notifyAbortListeners();
  return full;
}

