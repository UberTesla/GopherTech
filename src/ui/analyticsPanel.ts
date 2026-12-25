import './analyticsPanel.css';
import { SHIFT_LABELS } from '../sim/shiftConfig';
import type { ShiftRecapEntry } from '../sim/types';
import type { MachineAnalyticsRow, MachineAnalyticsSnapshot } from '../sim/world';

export type AnalyticsSortMode = 'uptime' | 'profit_desc' | 'profit_asc' | 'repeat';

export interface AnalyticsPanelCallbacks {
  onFocusMachine: (machineId: string) => void;
}

export interface AnalyticsPanelController {
  readonly element: HTMLElement;
  update: (
    analytics: MachineAnalyticsSnapshot,
    shiftRecaps?: readonly ShiftRecapEntry[],
  ) => { flaggedCount: number; donorCount: number };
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

  const root = createEl('section', 'hud-analytics-panel');
  root.setAttribute('aria-label', 'Floor analytics leaderboard');
  root.addEventListener('pointerdown', (e) => e.stopPropagation());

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

  let lastRecapSig = '';
  const recapDetails = createEl('details', 'hud-shift-recaps');
  const recapSummary = createEl('summary', 'hud-shift-recaps-summary', 'Shift Recaps (0)');
  const recapList = createEl('ul', 'hud-shift-recap-list');
  recapList.setAttribute('role', 'list');
  recapDetails.append(recapSummary, recapList);

  root.append(summaryStrip, sortBar, list, recapDetails);

  function renderRows(analytics: MachineAnalyticsSnapshot, force = false): void {
    const sorted = sortRows(analytics.rows, sortMode);
    const signature =
      `${sortMode}|` +
      sorted
        .map(
          (r) =>
            `${r.id}:${r.themeName}:${r.state}:${r.uptimePct}:${Math.round(r.actualWin)}:${Math.round(r.theoWin)}:${r.variancePct.toFixed(1)}:${r.faultCount}:${r.missedSignOffs}:${r.rootCauseFlagged ? 1 : 0}:${r.isDonor ? 1 : 0}:${r.needsPayout ? 1 : 0}`,
        )
        .join(',');
    if (!force && signature === lastSignature) return;
    lastSignature = signature;

    list.replaceChildren();
    if (sorted.length === 0) {
      const empty = createEl('li', 'hud-analytics-empty', 'No cabinets on the floor yet.');
      list.append(empty);
      return;
    }

    for (const row of sorted) {
      const li = document.createElement('li');
      const btn = createEl('button', 'hud-analytics-row');
      btn.type = 'button';
      btn.setAttribute('aria-label', `Focus ${row.id.toUpperCase()}`);
      btn.addEventListener('click', () => callbacks.onFocusMachine(row.id));

      const top = createEl('div', 'hud-analytics-row-top');
      const idEl = createEl('span', 'hud-analytics-id', row.themeName);
      const unitEl = createEl('span', 'hud-analytics-unit', row.id.toUpperCase());
      const stateEl = createEl('span', 'hud-analytics-state', row.state.replaceAll('_', ' '));
      stateEl.dataset.state = row.state;
      top.append(idEl, unitEl, stateEl);

      const badges = createEl('div', 'hud-analytics-badges');
      if (row.rootCauseFlagged) {
        const b = createEl('span', 'hud-analytics-badge hud-badge-repeat', 'REPEAT');
        b.dataset.tooltip = 'Recurring fault flagged — next root-cause repair grants bonus XP & fault shield';
        badges.append(b);
      }
      if (row.missedSignOffs > 0) {
        const b = createEl('span', 'hud-analytics-badge hud-badge-meal', 'MEAL !');
        b.dataset.tooltip = `${row.missedSignOffs} unsigned MEAL log entry(s) by tired Green Tech`;
        badges.append(b);
      }
      if (row.isDonor) {
        const b = createEl('span', 'hud-analytics-badge hud-badge-donor', 'DONOR');
        b.dataset.tooltip = 'Part stripped for Swaptronics — restore from Parts Cage stock';
        badges.append(b);
      }
      if (badges.childElementCount > 0) top.append(badges);

      const metrics = createEl('div', 'hud-analytics-metrics');
      const upSpan = createEl('span', 'hud-analytics-metric', `Up ${row.uptimePct}%`);
      if (row.uptimePct < 70) upSpan.dataset.tone = 'neg';
      else if (row.uptimePct < 90) upSpan.dataset.tone = 'warn';

      const actSpan = createEl('span', 'hud-analytics-metric', `Act ${formatMoney(row.actualWin)}`);
      actSpan.dataset.tone = row.actualWin < 0 ? 'neg' : 'pos';

      const theoSpan = createEl('span', 'hud-analytics-metric', `Theo ${formatMoney(row.theoWin)}`);

      const varSign = row.variancePct >= 0 ? '+' : '';
      const varSpan = createEl('span', 'hud-analytics-metric', `Var ${varSign}${row.variancePct.toFixed(1)}%`);
      varSpan.dataset.tone = row.variancePct < -1 ? 'neg' : row.variancePct > 1 ? 'pos' : '';

      const faultSpan = createEl('span', 'hud-analytics-metric', `F:${row.faultCount}`);
      metrics.append(upSpan, actSpan, theoSpan, varSpan, faultSpan);

      btn.append(top, metrics);
      li.append(btn);
      list.append(li);
    }
  }

  function update(
    analytics: MachineAnalyticsSnapshot,
    shiftRecaps: readonly ShiftRecapEntry[] = [],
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
