import type { AuditKind, AuditReportEntry, SimState } from './types';
import { getEffectiveShiftState } from './shiftConfig';

export const AUDIT_LOG_TUNING = {
  maxEntries: 50,
} as const;

let auditSeq = 0;

export interface AppendAuditReportInput {
  readonly kind: AuditKind;
  readonly auditorName: string;
  readonly auditorInitials: string;
  readonly passed: boolean;
  readonly mealFlagsFixed: number;
  readonly coinTestsQueued: number;
  readonly sealsStaged: number;
  readonly escalatedToCoinTest?: number;
  readonly fineOosEscalated?: number;
  readonly violationsFound: number;
  readonly finesTotal: number;
  readonly gamingRepDelta: number;
  readonly summary: string;
  readonly findings: readonly string[];
}

export function appendAuditReport(
  state: SimState,
  input: AppendAuditReportInput,
): AuditReportEntry {
  if (!Array.isArray(state.auditLog)) {
    state.auditLog = [];
  }
  const shift = getEffectiveShiftState(state);
  let id: string;
  do {
    auditSeq += 1;
    id = `audit-${auditSeq}-${Math.round(state.elapsedSec * 10)}`;
  } while (state.auditLog.some((e) => e.id === id));

  const entry: AuditReportEntry = {
    id,
    t: Math.round(state.elapsedSec),
    day: shift.day,
    shift: shift.current,
    kind: input.kind,
    auditorName: input.auditorName,
    auditorInitials: input.auditorInitials,
    passed: input.passed,
    mealFlagsFixed: input.mealFlagsFixed,
    coinTestsQueued: input.coinTestsQueued,
    sealsStaged: input.sealsStaged,
    ...(input.escalatedToCoinTest !== undefined ? { escalatedToCoinTest: input.escalatedToCoinTest } : {}),
    ...(input.fineOosEscalated !== undefined ? { fineOosEscalated: input.fineOosEscalated } : {}),
    violationsFound: input.violationsFound,
    finesTotal: Math.round(input.finesTotal),
    gamingRepDelta: Math.round(input.gamingRepDelta),
    summary: input.summary,
    findings: [...input.findings],
  };

  state.auditLog.push(entry);
  if (state.auditLog.length > AUDIT_LOG_TUNING.maxEntries) {
    state.auditLog.splice(0, state.auditLog.length - AUDIT_LOG_TUNING.maxEntries);
  }
  return entry;
}
