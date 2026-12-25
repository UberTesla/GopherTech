import './opsChartsView.css';
import type { OpsKpiSummary } from '../sim/metrics';
import type { MetricsSnapshot } from '../sim/types';

export interface OpsChartsViewController {
  readonly element: HTMLElement;
  update: (history: readonly MetricsSnapshot[], kpis: OpsKpiSummary) => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const CHART_W = 280;
const CHART_H = 84;
const PAD_L = 32;
const PAD_R = 8;
const PAD_T = 8;
const PAD_B = 16;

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

function createSvg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, string | number>> = {},
  text?: string,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== undefined) el.textContent = text;
  return el;
}

function formatCompactMoney(val: number): string {
  const rounded = Math.round(val);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? '-' : '';
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1)}k`;
  return `${sign}$${abs}`;
}

function buildPolylinePoints(
  values: readonly number[],
  minVal: number,
  maxVal: number,
): string {
  if (values.length === 0) return '';
  const innerW = CHART_W - PAD_L - PAD_R;
  const innerH = CHART_H - PAD_T - PAD_B;
  const range = Math.max(1e-6, maxVal - minVal);
  const denom = Math.max(1, values.length - 1);
  return values
    .map((v, i) => {
      const x = PAD_L + (i / denom) * innerW;
      const y = PAD_T + (1 - (v - minVal) / range) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function buildLineChartSvg(
  seriesA: readonly number[],
  seriesB: readonly number[],
  colorA: string,
  colorB: string,
  fixedRange?: readonly [number, number],
  formatTick: (v: number) => string = (v) => String(Math.round(v)),
  label?: string,
): SVGSVGElement {
  const svg = createSvg('svg', {
    class: 'hud-ops-svg',
    viewBox: `0 0 ${CHART_W} ${CHART_H}`,
    role: 'img',
    'aria-label': label ?? 'Trend chart',
  });

  const combined = [...seriesA, ...seriesB];
  let minVal = fixedRange ? fixedRange[0] : Math.min(0, ...combined);
  let maxVal = fixedRange ? fixedRange[1] : Math.max(100, ...combined);
  if (maxVal - minVal < 1) maxVal = minVal + 1;
  if (!fixedRange) {
    const pad = (maxVal - minVal) * 0.08;
    if (minVal < 0) minVal -= pad;
    maxVal += pad;
  }

  const innerH = CHART_H - PAD_T - PAD_B;
  const midVal = (minVal + maxVal) / 2;
  const ticks: readonly { y: number; val: number }[] = [
    { y: PAD_T, val: maxVal },
    { y: PAD_T + innerH / 2, val: midVal },
    { y: PAD_T + innerH, val: minVal },
  ];

  for (const t of ticks) {
    svg.append(
      createSvg('line', {
        x1: PAD_L,
        y1: t.y.toFixed(1),
        x2: CHART_W - PAD_R,
        y2: t.y.toFixed(1),
        class: 'hud-ops-gridline',
      }),
      createSvg(
        'text',
        { x: PAD_L - 4, y: (t.y + 3).toFixed(1), class: 'hud-ops-axis-lbl', 'text-anchor': 'end' },
        formatTick(t.val),
      ),
    );
  }

  if (minVal < 0 && maxVal > 0) {
    const zeroY = PAD_T + (1 - (0 - minVal) / (maxVal - minVal)) * innerH;
    svg.append(
      createSvg('line', {
        x1: PAD_L,
        y1: zeroY.toFixed(1),
        x2: CHART_W - PAD_R,
        y2: zeroY.toFixed(1),
        class: 'hud-ops-zeroline',
      }),
    );
  }

  svg.append(
    createSvg('polyline', {
      fill: 'none',
      stroke: colorA,
      'stroke-width': 1.8,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
      points: buildPolylinePoints(seriesA, minVal, maxVal),
    }),
    createSvg('polyline', {
      fill: 'none',
      stroke: colorB,
      'stroke-width': 1.8,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
      points: buildPolylinePoints(seriesB, minVal, maxVal),
    }),
  );

  return svg;
}

function buildPartsBarSvg(ordered: number, refurbed: number): SVGSVGElement {
  const w = CHART_W;
  const h = 42;
  const svg = createSvg('svg', {
    class: 'hud-ops-svg',
    viewBox: `0 0 ${w} ${h}`,
    role: 'img',
    'aria-label': 'Parts ordered versus bench refurbished',
  });
  const maxVal = Math.max(1, ordered, refurbed);
  const barMaxW = w - 102;
  const ordW = Math.max(ordered > 0 ? 4 : 0, (ordered / maxVal) * barMaxW);
  const refW = Math.max(refurbed > 0 ? 4 : 0, (refurbed / maxVal) * barMaxW);

  svg.append(
    createSvg('text', { x: 2, y: 14, class: 'hud-ops-bar-lbl' }, 'Ordered'),
    createSvg('rect', { x: 58, y: 6, width: barMaxW, height: 10, rx: 3, class: 'hud-ops-bar-track' }),
    createSvg('rect', { x: 58, y: 6, width: ordW.toFixed(1), height: 10, rx: 3, fill: '#f59e0b' }),
    createSvg('text', { x: w - 4, y: 14, class: 'hud-ops-bar-val', 'text-anchor': 'end' }, String(ordered)),

    createSvg('text', { x: 2, y: 32, class: 'hud-ops-bar-lbl' }, 'Refurbed'),
    createSvg('rect', { x: 58, y: 24, width: barMaxW, height: 10, rx: 3, class: 'hud-ops-bar-track' }),
    createSvg('rect', { x: 58, y: 24, width: refW.toFixed(1), height: 10, rx: 3, fill: '#06b6d4' }),
    createSvg('text', { x: w - 4, y: 32, class: 'hud-ops-bar-val', 'text-anchor': 'end' }, String(refurbed)),
  );
  return svg;
}

export function createOpsChartsView(): OpsChartsViewController {
  let lastSig = '';
  const root = createEl('div', 'hud-ops-charts');

  // 6 KPI Cards
  const kpiGrid = createEl('div', 'hud-ops-kpi-grid');
  const mkKpi = (label: string, tooltip: string): HTMLSpanElement => {
    const cell = createEl('div', 'hud-ops-kpi-card');
    cell.dataset.tooltip = tooltip;
    const val = createEl('span', 'hud-ops-kpi-val', '—');
    cell.append(createEl('span', 'hud-ops-kpi-lbl', label), val);
    kpiGrid.append(cell);
    return val;
  };
  const mttrVal = mkKpi('Avg MTTR', 'Mean time to repair resolved tickets');
  const gamingWaitVal = mkKpi('Gaming Wait', 'Average inspector arrival wait time');
  const holdVal = mkKpi('Act / Theo %', 'Actual hold % vs. weighted Par/Theo hold %');
  const clubVal = mkKpi('Club Conv.', 'Players Club enrollment rate (sign-ups ÷ pitches)');
  const compVal = mkKpi('Comp Leak', 'Comp spend as a percentage of total coin-in');
  const breakVal = mkKpi('Breakage', 'Tuition-tax part breakage rate across repairs');
  const coinTestPassVal = mkKpi('Coin Test Pass', 'Coin test pass rate (passed ÷ total attempts)');
  const coinTestCell = coinTestPassVal.parentElement as HTMLDivElement;

  // Empty state
  const emptyEl = createEl(
    'p',
    'hud-ops-empty',
    'Collecting samples every 20s… Seed sample history in Debug to preview charts immediately.',
  );

  // Chart 1: Theo vs Actual Net Hold
  const holdCard = createEl('div', 'hud-ops-chart-card');
  const holdHead = createEl('div', 'hud-ops-chart-head');
  const holdLegend = createEl('div', 'hud-ops-legend');
  holdLegend.append(
    createEl('span', 'hud-ops-dot-theo', '● Theo'),
    createEl('span', 'hud-ops-dot-actual', '● Actual'),
  );
  const cashReadout = createEl('span', 'hud-ops-cash-tag', 'Cash —');
  holdHead.append(createEl('span', 'hud-ops-chart-title', 'Net Hold (Theo vs. Actual)'), cashReadout);
  const holdSvgSlot = createEl('div', 'hud-ops-svg-slot');
  holdCard.append(holdHead, holdLegend, holdSvgSlot);

  // Chart 2: Uptime % & Avg Happiness
  const healthCard = createEl('div', 'hud-ops-chart-card');
  const healthHead = createEl('div', 'hud-ops-chart-head');
  const healthLegend = createEl('div', 'hud-ops-legend');
  healthLegend.append(
    createEl('span', 'hud-ops-dot-uptime', '● Uptime %'),
    createEl('span', 'hud-ops-dot-mood', '● Happiness'),
  );
  healthHead.append(createEl('span', 'hud-ops-chart-title', 'Floor Uptime & Guest Happiness'), healthLegend);
  const healthSvgSlot = createEl('div', 'hud-ops-svg-slot');
  healthCard.append(healthHead, healthSvgSlot);

  // Chart 3: Parts Ordered vs Bench Refurbed
  const partsCard = createEl('div', 'hud-ops-chart-card');
  const partsHead = createEl('div', 'hud-ops-chart-head');
  partsHead.append(createEl('span', 'hud-ops-chart-title', 'Parts Ordered vs. Bench Refurbed'));
  const partsSvgSlot = createEl('div', 'hud-ops-svg-slot');
  partsCard.append(partsHead, partsSvgSlot);

  root.append(kpiGrid, emptyEl, holdCard, healthCard, partsCard);

  function update(history: readonly MetricsSnapshot[], kpis: OpsKpiSummary): void {
    mttrVal.textContent = kpis.avgMttrSec > 0 ? `${kpis.avgMttrSec.toFixed(1)}s` : '—';
    gamingWaitVal.textContent = kpis.gamingAvgWaitSec > 0 ? `${kpis.gamingAvgWaitSec.toFixed(1)}s` : '—';
    holdVal.textContent = `${kpis.actualHoldPct.toFixed(1)}/${kpis.theoHoldPct.toFixed(1)}%`;
    holdVal.dataset.tone = kpis.actualHoldPct + 1 < kpis.theoHoldPct ? 'neg' : kpis.actualHoldPct > kpis.theoHoldPct ? 'pos' : '';
    clubVal.textContent = `${kpis.clubConversionPct.toFixed(1)}%`;
    compVal.textContent = `${kpis.compLeakagePct.toFixed(2)}%`;
    breakVal.textContent = `${kpis.breakageRatePct.toFixed(1)}%`;
    breakVal.dataset.tone = kpis.breakageRatePct >= 15 ? 'neg' : kpis.breakageRatePct > 0 ? 'warn' : '';
    if (kpis.coinTestPassRatePct === null) {
      coinTestPassVal.textContent = '—';
      coinTestPassVal.dataset.tone = '';
      coinTestCell.dataset.tooltip = 'No coin tests completed yet (0 passed / 0 failed)';
    } else {
      coinTestPassVal.textContent = `${kpis.coinTestPassRatePct.toFixed(1)}%`;
      coinTestPassVal.dataset.tone =
        kpis.coinTestPassRatePct < 75 ? 'neg' : kpis.coinTestPassRatePct < 90 ? 'warn' : 'pos';
      coinTestCell.dataset.tooltip = `${kpis.coinTestPassed} passed / ${kpis.coinTestFailed} failed`;
    }

    const last = history.length > 0 ? history[history.length - 1] : null;
    const sig = last
      ? `${history.length}|${last.t}|${last.cash}|${last.theoWin}|${last.actualWin}|${last.uptimePct}|${last.avgHappiness}|${kpis.totalPartsOrdered}|${kpis.totalPartsRefurbed}`
      : `0|${kpis.totalPartsOrdered}|${kpis.totalPartsRefurbed}`;
    if (sig === lastSig) return;
    lastSig = sig;

    const hasChart = history.length >= 2;
    emptyEl.hidden = hasChart;
    holdCard.hidden = !hasChart;
    healthCard.hidden = !hasChart;

    if (hasChart && last) {
      cashReadout.textContent = `Cash ${formatCompactMoney(last.cash)}`;
      holdSvgSlot.replaceChildren(
        buildLineChartSvg(
          history.map((h) => h.theoWin),
          history.map((h) => h.actualWin),
          '#38bdf8',
          '#4ade80',
          undefined,
          formatCompactMoney,
          'Theoretical versus actual net hold over time',
        ),
      );
      healthSvgSlot.replaceChildren(
        buildLineChartSvg(
          history.map((h) => h.uptimePct),
          history.map((h) => h.avgHappiness),
          '#38bdf8',
          '#fbbf24',
          [0, 100],
          (v) => `${Math.round(v)}%`,
          'Floor uptime percentage and average guest happiness over time',
        ),
      );
    }

    partsSvgSlot.replaceChildren(
      buildPartsBarSvg(kpis.totalPartsOrdered, kpis.totalPartsRefurbed),
    );
  }

  return { element: root, update };
}
