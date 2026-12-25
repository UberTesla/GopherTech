import './auditReport.css';
import { SHIFT_LABELS } from '../sim/shiftConfig';
import type { AuditReportEntry } from '../sim/types';

export interface AuditReportModalCallbacks {
  onSweepCoinTests?: () => void;
}

export interface AuditSweepContext {
  readonly batchEnabled: boolean;
  readonly pendingCoinTests: number;
}

export interface AuditReportModalController {
  readonly element: HTMLDialogElement;
  open: (report: AuditReportEntry, sweepContext?: AuditSweepContext) => void;
  close: () => void;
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

function getAuditTitle(report: AuditReportEntry): string {
  if (report.kind === 'internal') return 'Internal Audit Report';
  if (report.kind === 'gaming_surprise') return 'Surprise Gaming Audit Report';
  return 'Gaming Audit Report';
}

export function createAuditReportModal(
  callbacks: AuditReportModalCallbacks = {},
): AuditReportModalController {
  const dialog = document.createElement('dialog');
  dialog.className = 'hud-audit-modal';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'hud-audit-modal-title');
  dialog.addEventListener('pointerdown', (e) => e.stopPropagation());

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e: PointerEvent): boolean => {
      if (e.target !== dialog) return false;
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e) && dialog.open) dialog.close();
    });
  }

  const head = createEl('div', 'hud-audit-head');
  const titleWrap = createEl('div', 'hud-audit-title-wrap');
  const titleEl = createEl('h2', 'hud-audit-title', 'Audit Report');
  titleEl.id = 'hud-audit-modal-title';
  const statusEl = createEl('span', 'hud-audit-status', 'PASS');
  titleWrap.append(titleEl, statusEl);
  const xBtn = createEl('button', 'hud-diag-close', '×');
  xBtn.type = 'button';
  xBtn.setAttribute('aria-label', 'Close audit report');
  xBtn.addEventListener('click', () => dialog.close());
  head.append(titleWrap, xBtn);

  const body = createEl('div', 'hud-audit-body');
  const metaEl = createEl('p', 'hud-audit-meta', '');
  const metricsGrid = createEl('div', 'hud-audit-metrics');
  const metricCells: { lbl: HTMLSpanElement; val: HTMLSpanElement }[] = [];
  for (let i = 0; i < 4; i += 1) {
    const box = createEl('div', 'hud-audit-metric');
    const lbl = createEl('span', 'hud-audit-metric-lbl', '');
    const val = createEl('span', 'hud-audit-metric-val', '0');
    box.append(lbl, val);
    metricsGrid.append(box);
    metricCells.push({ lbl, val });
  }
  const summaryEl = createEl('p', 'hud-audit-summary-line', '');
  const findingsWrap = createEl('div', 'hud-audit-findings-wrap');
  findingsWrap.append(createEl('span', 'hud-audit-findings-title', 'Findings'));
  const findingsList = createEl('ul', 'hud-audit-findings');
  findingsWrap.append(findingsList);
  body.append(metaEl, metricsGrid, summaryEl, findingsWrap);

  const foot = createEl('div', 'hud-audit-foot');
  const sweepBtn = createEl('button', 'hud-btn hud-policy-audit-btn', 'Sweep Coin Tests');
  sweepBtn.type = 'button';
  sweepBtn.hidden = true;
  sweepBtn.addEventListener('click', () => {
    callbacks.onSweepCoinTests?.();
    if (dialog.open) dialog.close();
  });
  const closeBtn = createEl('button', 'hud-btn', 'Close');
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', () => dialog.close());
  foot.append(sweepBtn, closeBtn);

  dialog.append(head, body, foot);

  function open(report: AuditReportEntry, sweepContext?: AuditSweepContext): void {
    titleEl.textContent = getAuditTitle(report);
    statusEl.dataset.pass = String(report.passed);
    statusEl.textContent = report.passed ? 'PASS' : 'ISSUES FOUND';
    metaEl.textContent = `Day ${report.day} · ${SHIFT_LABELS[report.shift]} · ${report.auditorName} (${report.auditorInitials})`;
    summaryEl.textContent = report.summary;

    const repSign = report.gamingRepDelta > 0 ? '+' : '';
    const esc = report.escalatedToCoinTest ?? 0;
    const fineEsc = report.fineOosEscalated ?? 0;
    const stats: readonly [string, string][] =
      report.kind === 'internal'
        ? [
            ['MEAL Fixed', String(report.mealFlagsFixed)],
            esc > 0
              ? ['Escalated', `${esc}${fineEsc > 0 ? ` (${fineEsc} fine)` : ''}`]
              : ['Coin Tests', String(report.coinTestsQueued)],
            ['Seals Staged', String(report.sealsStaged)],
            ['G-Rep', `${repSign}${report.gamingRepDelta}`],
          ]
        : [
            ['Violations', String(report.violationsFound)],
            ['Total Fines', `$${report.finesTotal.toLocaleString()}`],
            ['G-Rep', `${repSign}${report.gamingRepDelta}`],
            ['Result', report.passed ? 'CLEAN' : 'FINED'],
          ];
    for (let i = 0; i < 4; i += 1) {
      metricCells[i].lbl.textContent = stats[i][0];
      metricCells[i].val.textContent = stats[i][1];
    }

    const canSweep =
      report.kind === 'internal' &&
      Boolean(sweepContext?.batchEnabled) &&
      (sweepContext?.pendingCoinTests ?? 0) > 0;
    sweepBtn.hidden = !canSweep;
    if (canSweep) {
      sweepBtn.textContent = `Sweep Coin Tests (${sweepContext!.pendingCoinTests})`;
    }

    const items = report.findings.map((line) => createEl('li', undefined, line));
    findingsList.replaceChildren(...items);
    if (!dialog.open) dialog.showModal();
  }

  function close(): void {
    if (dialog.open) dialog.close();
  }

  return { element: dialog, open, close };
}
