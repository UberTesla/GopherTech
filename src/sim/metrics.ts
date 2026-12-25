import type { CabinetModelId, MetricsSnapshot, OpsMetricsAccum, ShiftName, SimState } from './types';
import { SHIFT_ORDER, getEffectiveShiftState } from './shiftConfig';

export const METRICS_TUNING = {
  maxHistoryEntries: 80,
  sampleIntervalSec: 20,
  defaultParByModel: {
    penny: 11,
    video: 8,
    high_limit: 4.5,
  } as Readonly<Record<CabinetModelId, number>>,
  defaultHappiness: 75,
} as const;

export interface OpsKpiSummary {
  readonly avgMttrSec: number;
  readonly gamingAvgWaitSec: number;
  readonly actualHoldPct: number;
  readonly theoHoldPct: number;
  readonly clubConversionPct: number;
  readonly compLeakagePct: number;
  readonly breakageRatePct: number;
  readonly totalPartsOrdered: number;
  readonly totalPartsRefurbed: number;
  readonly coinTestPassed: number;
  readonly coinTestFailed: number;
  readonly coinTestPassRatePct: number | null;
}

export function createEmptyOpsAccum(): OpsMetricsAccum {
  return {
    mttrTotalSec: 0,
    mttrCount: 0,
    gamingWaitTotalSec: 0,
    gamingWaitCount: 0,
    compsIssued: 0,
    compCostTotal: 0,
    partsOrdered: 0,
    partsRefurbed: 0,
    clubSignups: 0,
    clubPitches: 0,
    misdiagnosisBreakages: 0,
    totalRepairs: 0,
  };
}

export function ensureOpsAccum(state: SimState): OpsMetricsAccum {
  if (!state.opsAccum) {
    state.opsAccum = createEmptyOpsAccum();
  }
  return state.opsAccum;
}

export function recordOpsMetric(
  state: SimState,
  key: keyof OpsMetricsAccum,
  delta: number,
): void {
  if (!Number.isFinite(delta) || delta === 0) return;
  const accum = ensureOpsAccum(state);
  accum[key] += delta;
}

export function recordMttrSample(state: SimState, durationSec: number): void {
  if (!Number.isFinite(durationSec) || durationSec < 0) return;
  const accum = ensureOpsAccum(state);
  accum.mttrTotalSec += durationSec;
  accum.mttrCount += 1;
}

export function recordGamingWaitSample(state: SimState, waitSec: number): void {
  if (!Number.isFinite(waitSec) || waitSec < 0) return;
  const accum = ensureOpsAccum(state);
  accum.gamingWaitTotalSec += waitSec;
  accum.gamingWaitCount += 1;
}

function safePct(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
  return (numerator / denominator) * 100;
}

function computeFloorCoinTotals(state: Pick<SimState, 'machines'>): {
  coinIn: number;
  actualWin: number;
  theoWin: number;
  avgUptimePct: number;
} {
  let coinIn = 0;
  let actualWin = 0;
  let theoWin = 0;
  let uptimeSum = 0;

  for (const m of state.machines) {
    const modelId: CabinetModelId = m.modelId ?? 'video';
    const parPct = m.parHoldPct ?? METRICS_TUNING.defaultParByModel[modelId];
    const mCoinIn = m.totalCoinIn ?? 0;
    const mPayouts = m.totalPayouts ?? 0;
    coinIn += mCoinIn;
    actualWin += mCoinIn - mPayouts;
    theoWin += mCoinIn * (parPct / 100);

    const up = m.metrics?.uptimeSec ?? 0;
    const down = m.metrics?.downtimeSec ?? 0;
    const total = up + down;
    uptimeSum += total > 0 ? Math.max(0, Math.min(100, (up / total) * 100)) : 100;
  }

  const avgUptimePct = state.machines.length > 0 ? Math.round(uptimeSum / state.machines.length) : 100;
  return { coinIn, actualWin, theoWin, avgUptimePct };
}

function computeAvgHappiness(state: Pick<SimState, 'patrons'>): number {
  const active = state.patrons.filter((p) => p.state !== 'LEAVING');
  if (active.length === 0) return METRICS_TUNING.defaultHappiness;
  let sum = 0;
  for (const p of active) {
    sum += Number.isFinite(p.happiness) ? (p.happiness as number) : METRICS_TUNING.defaultHappiness;
  }
  return Math.max(0, Math.min(100, Math.round(sum / active.length)));
}

function pushHistory(state: SimState, snapshot: MetricsSnapshot): void {
  if (!Array.isArray(state.metricsHistory)) {
    state.metricsHistory = [];
  }
  state.metricsHistory.push(snapshot);
  if (state.metricsHistory.length > METRICS_TUNING.maxHistoryEntries) {
    state.metricsHistory.splice(0, state.metricsHistory.length - METRICS_TUNING.maxHistoryEntries);
  }
}

export function sampleMetricsSnapshot(state: SimState): MetricsSnapshot {
  const shift = getEffectiveShiftState(state);
  const accum = ensureOpsAccum(state);
  const totals = computeFloorCoinTotals(state);
  const openTickets = state.tickets.filter((t) => t.status !== 'RESOLVED').length;

  const snapshot: MetricsSnapshot = {
    t: Math.round(state.elapsedSec),
    day: shift.day,
    shift: shift.current,
    cash: Math.round(state.cash),
    theoWin: Math.round(totals.theoWin),
    actualWin: Math.round(totals.actualWin),
    uptimePct: totals.avgUptimePct,
    avgHappiness: computeAvgHappiness(state),
    openTickets,
    avgMttr: accum.mttrCount > 0 ? Math.round((accum.mttrTotalSec / accum.mttrCount) * 10) / 10 : 0,
    gamingWait:
      accum.gamingWaitCount > 0
        ? Math.round((accum.gamingWaitTotalSec / accum.gamingWaitCount) * 10) / 10
        : 0,
    compsIssued: accum.compsIssued,
    partsOrdered: accum.partsOrdered,
    partsRefurbed: accum.partsRefurbed,
    clubSignups: accum.clubSignups,
    clubPitches: accum.clubPitches,
    misdiagnosisBreakages: accum.misdiagnosisBreakages,
  };

  pushHistory(state, snapshot);
  state.lastMetricsSampleSec = state.elapsedSec;
  return snapshot;
}

export function maybeSampleMetrics(state: SimState): MetricsSnapshot | null {
  if (
    state.lastMetricsSampleSec !== undefined &&
    state.elapsedSec - state.lastMetricsSampleSec < METRICS_TUNING.sampleIntervalSec
  ) {
    return null;
  }
  return sampleMetricsSnapshot(state);
}

export function computeOpsKpis(
  state: Pick<SimState, 'machines' | 'opsAccum' | 'coinTestStats'>,
): OpsKpiSummary {
  const accum = state.opsAccum ?? createEmptyOpsAccum();
  const totals = computeFloorCoinTotals(state);
  const ctPassed = state.coinTestStats?.passed ?? 0;
  const ctFailed = state.coinTestStats?.failed ?? 0;
  const ctTotal = ctPassed + ctFailed;

  const avgMttrSec =
    accum.mttrCount > 0 ? Math.round((accum.mttrTotalSec / accum.mttrCount) * 10) / 10 : 0;
  const gamingAvgWaitSec =
    accum.gamingWaitCount > 0
      ? Math.round((accum.gamingWaitTotalSec / accum.gamingWaitCount) * 10) / 10
      : 0;

  return {
    avgMttrSec,
    gamingAvgWaitSec,
    actualHoldPct: Math.round(safePct(totals.actualWin, totals.coinIn) * 10) / 10,
    theoHoldPct: Math.round(safePct(totals.theoWin, totals.coinIn) * 10) / 10,
    clubConversionPct: Math.round(safePct(accum.clubSignups, accum.clubPitches) * 10) / 10,
    compLeakagePct: Math.round(safePct(accum.compCostTotal, totals.coinIn) * 100) / 100,
    breakageRatePct:
      Math.round(safePct(accum.misdiagnosisBreakages, accum.totalRepairs + accum.misdiagnosisBreakages) * 10) / 10,
    totalPartsOrdered: accum.partsOrdered,
    totalPartsRefurbed: accum.partsRefurbed,
    coinTestPassed: ctPassed,
    coinTestFailed: ctFailed,
    coinTestPassRatePct: ctTotal > 0 ? Math.round((ctPassed / ctTotal) * 1000) / 10 : null,
  };
}

export function seedSampleMetricsHistory(state: SimState, count = 40): MetricsSnapshot[] {
  const clampedCount = Math.max(2, Math.min(METRICS_TUNING.maxHistoryEntries, Math.floor(count)));
  const shift = getEffectiveShiftState(state);
  const snapshots: MetricsSnapshot[] = [];

  let cash = 9200;
  let theoWin = 0;
  let actualWin = 0;
  let partsOrdered = 0;
  let partsRefurbed = 0;
  let compsIssued = 0;
  let clubSignups = 0;
  let clubPitches = 0;
  let breakages = 0;

  const midIdx = Math.floor(clampedCount * 0.45);
  const faultIdx = Math.floor(clampedCount * 0.6);

  for (let i = 0; i < clampedCount; i += 1) {
    const t = i * METRICS_TUNING.sampleIntervalSec;
    const shiftOffset = Math.floor((i * 3) / clampedCount);
    const sName: ShiftName = SHIFT_ORDER[shiftOffset % SHIFT_ORDER.length];
    const day = Math.max(1, shift.day - 1 + Math.floor(shiftOffset / SHIFT_ORDER.length));

    const theoStep = 140 + (i % 5) * 28;
    theoWin += theoStep;

    // Mid-shift jackpot dip followed by steady recovery
    const jackpotDip = i === midIdx ? -1850 : i === midIdx + 1 ? -650 : 0;
    const variance = Math.sin(i * 0.7) * 90;
    const actualStep = theoStep + variance + jackpotDip;
    actualWin += actualStep;
    cash += actualStep - 45;

    // Fault spike drops uptime and happiness temporarily
    const distFromFault = Math.abs(i - faultIdx);
    const uptimePct = distFromFault <= 2 ? 64 + distFromFault * 8 : Math.min(98, 91 + (i % 6));
    const avgHappiness = distFromFault <= 2 ? 52 + distFromFault * 6 : Math.min(92, 74 + Math.round(Math.sin(i * 0.5) * 8));
    const openTickets = distFromFault <= 2 ? 4 - distFromFault : i % 3 === 0 ? 1 : 0;

    if (i % 6 === 2) partsOrdered += 2;
    if (i % 5 === 1) partsRefurbed += 1;
    if (i % 4 === 0) compsIssued += 1;
    if (i % 3 === 0) {
      clubPitches += 1;
      if (i % 6 === 0) clubSignups += 1;
    }
    if (i === faultIdx || i === faultIdx + 2) breakages += 1;

    snapshots.push({
      t,
      day,
      shift: sName,
      cash: Math.round(cash),
      theoWin: Math.round(theoWin),
      actualWin: Math.round(actualWin),
      uptimePct,
      avgHappiness,
      openTickets,
      avgMttr: Math.round((24 + (distFromFault <= 2 ? 18 : 0) - i * 0.15) * 10) / 10,
      gamingWait: Math.round((42 + (i % 4) * 5) * 10) / 10,
      compsIssued,
      partsOrdered,
      partsRefurbed,
      clubSignups,
      clubPitches,
      misdiagnosisBreakages: breakages,
    });
  }

  state.metricsHistory = snapshots;
  state.lastMetricsSampleSec = state.elapsedSec;
  state.opsAccum = {
    mttrTotalSec: 26 * 18,
    mttrCount: 18,
    gamingWaitTotalSec: 46 * 4,
    gamingWaitCount: 4,
    compsIssued,
    compCostTotal: compsIssued * 25,
    partsOrdered,
    partsRefurbed,
    clubSignups,
    clubPitches,
    misdiagnosisBreakages: breakages,
    totalRepairs: 22,
  };
  return snapshots;
}

export function clearMetricsHistory(state: SimState): void {
  state.metricsHistory = [];
  state.lastMetricsSampleSec = state.elapsedSec;
}
