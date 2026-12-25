import './analyticsPanel.css';
import { CABINET_TYPE_DEFS, formatDenom } from '../sim/cabinetConfig';
import type { OpsKpiSummary } from '../sim/metrics';
import { SHIFT_LABELS } from '../sim/shiftConfig';
import type { MetricsSnapshot, ShiftRecapEntry } from '../sim/types';
import type { MachineAnalyticsRow, MachineAnalyticsSnapshot } from '../sim/world';
import { createOpsChartsView } from './opsChartsView';

export type AnalyticsSortMode = 'uptime' | 'profit_desc' | 'profit_asc' | 'repeat';

export interface AnalyticsPanelCallbacks {
  onFocusMachine: (machineId: string) => void;
}

export interface AnalyticsPanelController {
  readonly element: HTMLElement;
  update: (
    analytics: MachineAnalyticsSnapshot,
    shiftRecaps?: readonly ShiftRecapEntry[],
    metricsHistory?: readonly MetricsSnapshot[],
    opsKpis?: OpsKpiSummary,
  ) => { flaggedCount: number; donorCount: number };
}

interface AnalyticsRowRefs {
  li: HTMLLIElement;
  btn: HTMLButtonElement;
  idEl: HTMLSpanElement;
  unitEl: HTMLSpanElement;
  stateEl: HTMLSpanElement;
  badgesEl: HTMLDivElement;
  repeatBadge: HTMLSpanElement;
  mealBadge: HTMLSpanElement;
  donorBadge: HTMLSpanElement;
  upSpan: HTMLSpanElement;
  actSpan: HTMLSpanElement;
  theoSpan: HTMLSpanElement;
  varSpan: HTMLSpanElement;
  faultSpan: HTMLSpanElement;
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function formatMoney(value: number): string {
  const rounded = Math.round(value);
  return rounded < 0 ? `-$${Math.abs(rounded)}` : `$${rounded}`;
}

function sortRows(rows: readonly MachineAnalyticsRow[], mode: AnalyticsSortMode): MachineAnalyticsRow[] {
  const copy = [...rows];
  copy.sort((a, b) => {
    if (mode === 'uptime') {
      if (a.uptimePct !== b.uptimePct) return a.uptimePct - b.uptimePct;
      if (a.faultCount !== b.faultCount) return b.faultCount - a.faultCount;
      return a.id.localeCompare(b.id);
    }
    if (mode === 'profit_desc') {
      if (a.netProfit !== b.netProfit) return b.netProfit - a.netProfit;
      return a.id.localeCompare(b.id);
    }
    if (mode === 'profit_asc') {
      if (a.netProfit !== b.netProfit) return a.netProfit - b.netProfit;
      return a.id.localeCompare(b.id);
    }
    // 'repeat'
    const flagDiff = (b.rootCauseFlagged ? 1 : 0) - (a.rootCauseFlagged ? 1 : 0);
    if (flagDiff !== 0) return flagDiff;
    if (a.faultCount !== b.faultCount) return b.faultCount - a.faultCount;
    if (a.missedSignOffs !== b.missedSignOffs) return b.missedSignOffs - a.missedSignOffs;
    if (a.uptimePct !== b.uptimePct) return a.uptimePct - b.uptimePct;
    return a.id.localeCompare(b.id);
  });
  return copy;
}

export function createAnalyticsPanel(callbacks: AnalyticsPanelCallbacks): AnalyticsPanelController {
  let sortMode: AnalyticsSortMode = 'uptime';
  let lastSnapshot: MachineAnalyticsSnapshot | null = null;
  let lastSignature = '';
  const rowRefs = new Map<string, AnalyticsRowRefs>();

  const root = createEl('section', 'hud-analytics-panel');
  root.setAttribute('aria-label', 'Floor analytics leaderboard');
  root.addEventListener('pointerdown', (e) => e.stopPropagation());

  // Sub-tab switcher: Cabinets vs Charts & KPIs
  const subTabs = createEl('div', 'hud-drawer-tabs hud-drawer-tabs-2');
  const cabinetsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Cabinets');
  const chartsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Charts & KPIs');
  cabinetsTabBtn.type = chartsTabBtn.type = 'button';

  const cabinetsPane = createEl('div', 'hud-analytics-panel');
  const chartsView = createOpsChartsView();

  const selectSubTab = (tab: 'cabinets' | 'charts'): void => {
    cabinetsTabBtn.setAttribute('aria-pressed', String(tab === 'cabinets'));
    chartsTabBtn.setAttribute('aria-pressed', String(tab === 'charts'));
    cabinetsPane.hidden = tab !== 'cabinets';
    chartsView.element.hidden = tab !== 'charts';
  };
  cabinetsTabBtn.addEventListener('click', () => selectSubTab('cabinets'));
  chartsTabBtn.addEventListener('click', () => selectSubTab('charts'));
  subTabs.append(cabinetsTabBtn, chartsTabBtn);
  selectSubTab('cabinets');

  // Top summary strip
  const summaryStrip = createEl('div', 'hud-analytics-summary');
  const mkSummaryCell = (label: string): { box: HTMLDivElement; val: HTMLSpanElement } => {
    const box = createEl('div', 'hud-analytics-cell');
    const val = createEl('span', 'hud-analytics-val', '—');
    box.append(createEl('span', 'hud-analytics-lbl', label), val);
    return { box, val };
  };
  const avgUptimeCell = mkSummaryCell('Avg Uptime');
  const avgMoodCell = mkSummaryCell('Avg Mood');
  const floorNetCell = mkSummaryCell('Floor Net');
  const flaggedCell = mkSummaryCell('Flagged');
  const donorsCell = mkSummaryCell('Donors');
  summaryStrip.append(avgUptimeCell.box, avgMoodCell.box, floorNetCell.box, flaggedCell.box, donorsCell.box);

  // Sort pills
  const sortBar = createEl('div', 'hud-analytics-sorts');
  const uptimeSortBtn = createEl('button', 'hud-btn hud-analytics-sort', 'Worst Uptime');
  const profitSortBtn = createEl('button', 'hud-btn hud-analytics-sort', 'Top Earners');
  const repeatSortBtn = createEl('button', 'hud-btn hud-analytics-sort', 'Repeat Issues');
  uptimeSortBtn.type = profitSortBtn.type = repeatSortBtn.type = 'button';

  const syncSortButtons = (): void => {
    uptimeSortBtn.setAttribute('aria-pressed', String(sortMode === 'uptime'));
    const isProfit = sortMode === 'profit_desc' || sortMode === 'profit_asc';
    profitSortBtn.setAttribute('aria-pressed', String(isProfit));
    profitSortBtn.textContent =
      sortMode === 'profit_asc'
        ? 'Biggest Loss ▲'
        : sortMode === 'profit_desc'
          ? 'Top Earners ▼'
          : 'Top Earners';
    repeatSortBtn.setAttribute('aria-pressed', String(sortMode === 'repeat'));
  };

  const applySort = (next: AnalyticsSortMode): void => {
    sortMode = next;
    syncSortButtons();
    if (lastSnapshot !== null) renderRows(lastSnapshot, true);
  };

  uptimeSortBtn.addEventListener('click', () => applySort('uptime'));
  profitSortBtn.addEventListener('click', () => {
    applySort(sortMode === 'profit_desc' ? 'profit_asc' : 'profit_desc');
  });
  repeatSortBtn.addEventListener('click', () => applySort('repeat'));
  syncSortButtons();
  sortBar.append(uptimeSortBtn, profitSortBtn, repeatSortBtn);

  const list = createEl('ul', 'hud-analytics-list');
  list.setAttribute('role', 'list');
  const emptyRow = createEl('li', 'hud-analytics-empty', 'No cabinets on the floor yet.');
  list.append(emptyRow);

  let lastRecapSig = '';
  const recapDetails = createEl('details', 'hud-shift-recaps');
  const recapSummary = createEl('summary', 'hud-shift-recaps-summary', 'Shift Recaps (0)');
  const recapList = createEl('ul', 'hud-shift-recap-list');
  recapList.setAttribute('role', 'list');
  recapDetails.append(recapSummary, recapList);

  cabinetsPane.append(summaryStrip, sortBar, list, recapDetails);
  root.append(subTabs, cabinetsPane, chartsView.element);

  function createRowRefs(machineId: string): AnalyticsRowRefs {
    const li = document.createElement('li');
    const btn = createEl('button', 'hud-analytics-row');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Focus ${machineId.toUpperCase()}`);
    btn.addEventListener('click', () => callbacks.onFocusMachine(machineId));

    const top = createEl('div', 'hud-analytics-row-top');
    const idEl = createEl('span', 'hud-analytics-id', '');
    const unitEl = createEl('span', 'hud-analytics-unit', machineId.toUpperCase());
    const stateEl = createEl('span', 'hud-analytics-state', '');

    const badgesEl = createEl('div', 'hud-analytics-badges');
    const repeatBadge = createEl('span', 'hud-analytics-badge hud-badge-repeat', 'REPEAT');
    repeatBadge.dataset.tooltip = 'Recurring fault flagged — next root-cause repair grants bonus XP & fault shield';
    const mealBadge = createEl('span', 'hud-analytics-badge hud-badge-meal', 'MEAL !');
    const donorBadge = createEl('span', 'hud-analytics-badge hud-badge-donor', 'DONOR');
    donorBadge.dataset.tooltip = 'Part stripped for Swaptronics — restore from Parts Cage stock';
    badgesEl.append(repeatBadge, mealBadge, donorBadge);
    top.append(idEl, unitEl, stateEl, badgesEl);

    const metrics = createEl('div', 'hud-analytics-metrics');
    const upSpan = createEl('span', 'hud-analytics-metric', '');
    const actSpan = createEl('span', 'hud-analytics-metric', '');
    const theoSpan = createEl('span', 'hud-analytics-metric', '');
    const varSpan = createEl('span', 'hud-analytics-metric', '');
    const faultSpan = createEl('span', 'hud-analytics-metric', '');
    metrics.append(upSpan, actSpan, theoSpan, varSpan, faultSpan);

    btn.append(top, metrics);
    li.append(btn);
    return {
      li,
      btn,
      idEl,
      unitEl,
      stateEl,
      badgesEl,
      repeatBadge,
      mealBadge,
      donorBadge,
      upSpan,
      actSpan,
      theoSpan,
      varSpan,
      faultSpan,
    };
  }

  function renderRows(analytics: MachineAnalyticsSnapshot, force = false): void {
    const sorted = sortRows(analytics.rows, sortMode);
    const signature =
      `${sortMode}|` +
      sorted
        .map(
          (r) =>
            `${r.id}:${r.themeName}:${r.cabinetType}:${r.denom}:${r.state}:${r.uptimePct}:${Math.round(r.actualWin)}:${Math.round(r.theoWin)}:${r.variancePct.toFixed(1)}:${r.faultCount}:${r.missedSignOffs}:${r.rootCauseFlagged ? 1 : 0}:${r.isDonor ? 1 : 0}:${r.needsPayout ? 1 : 0}`,
        )
        .join(',');
    if (!force && signature === lastSignature) return;
    lastSignature = signature;

    emptyRow.hidden = sorted.length > 0;
    const activeIds = new Set<string>();

    for (let i = 0; i < sorted.length; i += 1) {
      const row = sorted[i];
      activeIds.add(row.id);

      let ref = rowRefs.get(row.id);
      if (!ref) {
        ref = createRowRefs(row.id);
        rowRefs.set(row.id, ref);
      }

      ref.idEl.textContent = row.themeName;
      ref.unitEl.textContent = `${row.id.toUpperCase()} · ${CABINET_TYPE_DEFS[row.cabinetType].shortLabel} ${formatDenom(row.denom)}`;
      ref.stateEl.textContent = row.state.replaceAll('_', ' ');
      ref.stateEl.dataset.state = row.state;

      ref.repeatBadge.hidden = !row.rootCauseFlagged;
      ref.mealBadge.hidden = row.missedSignOffs <= 0;
      if (row.missedSignOffs > 0) {
        ref.mealBadge.dataset.tooltip = `${row.missedSignOffs} unsigned MEAL log entry(s) by tired Green Tech`;
      }
      ref.donorBadge.hidden = !row.isDonor;
      ref.badgesEl.hidden = !row.rootCauseFlagged && row.missedSignOffs <= 0 && !row.isDonor;

      ref.upSpan.textContent = `Up ${row.uptimePct}%`;
      ref.upSpan.dataset.tone = row.uptimePct < 70 ? 'neg' : row.uptimePct < 90 ? 'warn' : '';

      ref.actSpan.textContent = `Act ${formatMoney(row.actualWin)}`;
      ref.actSpan.dataset.tone = row.actualWin < 0 ? 'neg' : 'pos';

      ref.theoSpan.textContent = `Theo ${formatMoney(row.theoWin)}`;

      const varSign = row.variancePct >= 0 ? '+' : '';
      ref.varSpan.textContent = `Var ${varSign}${row.variancePct.toFixed(1)}%`;
      ref.varSpan.dataset.tone = row.variancePct < -1 ? 'neg' : row.variancePct > 1 ? 'pos' : '';

      ref.faultSpan.textContent = `F:${row.faultCount}`;

      if (list.children[i] !== ref.li) {
        list.insertBefore(ref.li, list.children[i] ?? null);
      }
    }

    for (const [id, ref] of rowRefs.entries()) {
      if (!activeIds.has(id)) {
        ref.li.remove();
        rowRefs.delete(id);
      }
    }
  }

  function update(
    analytics: MachineAnalyticsSnapshot,
    shiftRecaps: readonly ShiftRecapEntry[] = [],
    metricsHistory: readonly MetricsSnapshot[] = [],
    opsKpis?: OpsKpiSummary,
  ): { flaggedCount: number; donorCount: number } {
    lastSnapshot = analytics;
    const { summary } = analytics;
    avgUptimeCell.val.textContent = `${summary.floorAvgUptimePct}%`;
    avgUptimeCell.val.dataset.tone =
      summary.floorAvgUptimePct < 70 ? 'neg' : summary.floorAvgUptimePct < 90 ? 'warn' : 'pos';
    avgMoodCell.val.textContent = `${summary.floorAvgHappiness}%`;
    avgMoodCell.val.dataset.tone =
      summary.floorAvgHappiness < 40 ? 'neg' : summary.floorAvgHappiness < 65 ? 'warn' : 'pos';
    floorNetCell.val.textContent = formatMoney(summary.totalNetProfit);
    floorNetCell.val.dataset.tone = summary.totalNetProfit < 0 ? 'neg' : 'pos';
    flaggedCell.val.textContent = String(summary.flaggedCount);
    flaggedCell.val.dataset.tone = summary.flaggedCount > 0 ? 'warn' : '';
    donorsCell.val.textContent = String(summary.donorCount);
    donorsCell.val.dataset.tone = summary.donorCount > 0 ? 'donor' : '';

    renderRows(analytics);
    if (opsKpis) {
      chartsView.update(metricsHistory, opsKpis);
    }

    const recapSig = shiftRecaps
      .map((r) => `${r.day}:${r.shift}:${r.actualWin}:${r.theoWin}:${r.payrollPaid}:${r.faultsCleared}:${r.gamingFines}:${r.clubSignUps}`)
      .join('|');
    if (recapSig !== lastRecapSig) {
      lastRecapSig = recapSig;
      recapSummary.textContent = `Shift Recaps (${shiftRecaps.length})`;
      recapList.replaceChildren();
      if (shiftRecaps.length === 0) {
        recapList.append(createEl('li', 'hud-analytics-empty', 'No completed shifts yet.'));
      } else {
        for (let i = shiftRecaps.length - 1; i >= 0; i -= 1) {
          const r = shiftRecaps[i];
          const li = createEl('li', 'hud-shift-recap-row');
          const top = createEl('div', 'hud-shift-recap-top');
          top.append(
            createEl('span', 'hud-analytics-id', `Day ${r.day} · ${SHIFT_LABELS[r.shift]}`),
            createEl('span', 'hud-analytics-metric', `Act ${formatMoney(r.actualWin)} / Theo ${formatMoney(r.theoWin)}`),
          );
          const sub = createEl(
            'div',
            'hud-analytics-metrics',
            `Pay ${formatMoney(r.payrollPaid)} · Fixed ${r.faultsCleared} · Fines ${formatMoney(r.gamingFines)} · Club +${r.clubSignUps}`,
          );
          li.append(top, sub);
          recapList.append(li);
        }
      }
    }
    return { flaggedCount: summary.flaggedCount, donorCount: summary.donorCount };
  }

  return { element: root, update };
}
