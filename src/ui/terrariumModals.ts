import './terrariumModals.css';
import type { CasinoRoomId, CheckInDigest } from '../sim/types';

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

const currencyFmt = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
  signDisplay: 'exceptZero',
});

export interface CheckInDigestModalController {
  readonly element: HTMLDialogElement;
  open: (digest: CheckInDigest, note?: string) => void;
  close: () => void;
}

export function createCheckInDigestModal(callbacks: {
  onAcknowledge: () => void;
  onFocusMachine?: (machineId: string) => void;
  onFocusRoom?: (roomId: CasinoRoomId) => void;
}): CheckInDigestModalController {
  const dialog = document.createElement('dialog');
  dialog.className = 'hud-digest-modal';
  dialog.setAttribute('aria-label', 'Executive Check-In Digest');

  const inner = createEl('div', 'hud-digest-inner');
  const titleEl = createEl('h2', 'hud-digest-title', 'Executive Check-In Digest');
  const subEl = createEl('p', 'hud-digest-sub', '');
  const gridEl = createEl('div', 'hud-digest-grid');
  const bnWrap = createEl('div', 'hud-digest-bottlenecks');

  const actions = createEl('div', 'hud-digest-actions');
  const closeBtn = createEl('button', 'hud-btn', 'Close');
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', () => dialog.close());
  const ackBtn = createEl('button', 'hud-btn', 'Acknowledge & Reset');
  ackBtn.type = 'button';
  ackBtn.addEventListener('click', () => {
    dialog.close();
    callbacks.onAcknowledge();
  });
  actions.append(closeBtn, ackBtn);

  inner.append(titleEl, subEl, gridEl, bnWrap, actions);
  dialog.append(inner);

  function addCell(lbl: string, val: string): void {
    const cell = createEl('div', 'hud-digest-cell');
    cell.append(
      createEl('span', 'hud-digest-cell-lbl', lbl),
      createEl('span', 'hud-digest-cell-val', val),
    );
    gridEl.append(cell);
  }

  return {
    element: dialog,
    open: (digest, note) => {
      const mins = Math.floor(digest.elapsedSec / 60);
      const secs = Math.floor(digest.elapsedSec % 60);
      subEl.textContent = note
        ? `${note} · Since D${digest.startDay} ${digest.startShift.toUpperCase()} (${mins}m ${secs}s)`
        : `Since D${digest.startDay} ${digest.startShift.toUpperCase()} · ${digest.shiftsElapsed} shift(s) · ${mins}m ${secs}s`;

      gridEl.replaceChildren();
      addCell('Net Cash', currencyFmt.format(digest.netCashDelta));
      addCell('Auto Repairs', String(digest.autoRepairs));
      addCell('Coin Tests', `${digest.coinTestsPassed}✓ / ${digest.coinTestsFailed}✕`);
      addCell('Audits', String(digest.auditsCompleted));
      addCell('Hand-Pays', String(digest.handpays));
      addCell('Events', String(digest.eventsAbsorbed));
      addCell('Fines', String(digest.fines));
      addCell('Interventions', String(digest.manualInterventions));
      addCell('Shifts', String(digest.shiftsElapsed));

      bnWrap.replaceChildren();
      if (digest.topBottlenecks.length === 0) {
        bnWrap.append(createEl('p', 'hud-digest-sub', 'No active bottlenecks — castle is holding steady.'));
      } else {
        bnWrap.append(createEl('span', 'hud-digest-cell-lbl', 'Top Bottlenecks'));
        for (const bn of digest.topBottlenecks) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'hud-digest-bn-btn';
          btn.dataset.severity = bn.severity;
          btn.append(
            createEl('strong', undefined, `${bn.severity.toUpperCase()}: ${bn.title}`),
            createEl('span', undefined, bn.detail),
          );
          btn.addEventListener('click', () => {
            dialog.close();
            if (bn.targetMachineId) callbacks.onFocusMachine?.(bn.targetMachineId);
            else if (bn.targetRoomId) callbacks.onFocusRoom?.(bn.targetRoomId);
          });
          bnWrap.append(btn);
        }
      }

      if (!dialog.open) dialog.showModal();
    },
    close: () => {
      if (dialog.open) dialog.close();
    },
  };
}
