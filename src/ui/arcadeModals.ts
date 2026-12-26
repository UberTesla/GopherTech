import './arcadeModals.css';
import type { ArcadeRunState, ShiftRecapEntry } from '../sim/types';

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
});

export interface ArcadeNewRunModalController {
  readonly element: HTMLDialogElement;
  open: () => void;
  close: () => void;
}

export function createArcadeNewRunModal(callbacks: {
  onStartFridayNight: () => void;
  onStartSandbox: () => void;
}): ArcadeNewRunModalController {
  const dialog = document.createElement('dialog');
  dialog.className = 'hud-arcade-modal';
  dialog.setAttribute('aria-label', 'Start new floor');

  const inner = createEl('div', 'hud-arcade-modal-inner');
  inner.append(
    createEl('h2', 'hud-arcade-modal-title', 'New Arcade Floor'),
    createEl(
      'p',
      'hud-arcade-modal-sub',
      'Choose a focused 3-shift challenge or open-ended floor management.',
    ),
  );

  const grid = createEl('div', 'hud-arcade-mode-grid');
  const fnBtn = document.createElement('button');
  fnBtn.type = 'button';
  fnBtn.className = 'hud-arcade-mode-card';
  fnBtn.dataset.mode = 'friday_night';
  fnBtn.append(
    createEl('strong', undefined, 'Friday Night (3 Shifts)'),
    createEl('span', undefined, '6 cabinets, $4k start, hit $10k target across 3 shifts.'),
  );
  fnBtn.addEventListener('click', () => {
    dialog.close();
    callbacks.onStartFridayNight();
  });

  const sbBtn = document.createElement('button');
  sbBtn.type = 'button';
  sbBtn.className = 'hud-arcade-mode-card';
  sbBtn.dataset.mode = 'sandbox';
  sbBtn.append(
    createEl('strong', undefined, 'Sandbox'),
    createEl('span', undefined, 'Standard 8-cabinet floor with no shift limit or fail state.'),
  );
  sbBtn.addEventListener('click', () => {
    dialog.close();
    callbacks.onStartSandbox();
  });

  grid.append(fnBtn, sbBtn);

  const actions = createEl('div', 'hud-arcade-actions');
  const cancelBtn = createEl('button', 'hud-btn', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => dialog.close());
  actions.append(cancelBtn);

  inner.append(grid, actions);
  dialog.append(inner);

  return {
    element: dialog,
    open: () => {
      if (!dialog.open) dialog.showModal();
    },
    close: () => {
      if (dialog.open) dialog.close();
    },
  };
}

export interface ArcadeRunReportModalController {
  readonly element: HTMLDialogElement;
  open: (run: ArcadeRunState, cash: number, recaps: readonly ShiftRecapEntry[]) => void;
  close: () => void;
}

const FAIL_LABELS: Readonly<Record<string, string>> = {
  bankrupt: 'Bankrupt (cash fell to -$1,000)',
  shutdown: 'Gaming Shutdown (Gaming Rep hit 0)',
  missed_target: 'Missed cash target at end of Shift 3',
};

export function createArcadeRunReportModal(callbacks: {
  onPlayAgain: () => void;
  onKeepPlayingSandbox: () => void;
}): ArcadeRunReportModalController {
  const dialog = document.createElement('dialog');
  dialog.className = 'hud-arcade-modal';
  dialog.setAttribute('aria-label', 'Friday Night run report');

  const inner = createEl('div', 'hud-arcade-modal-inner');
  const titleEl = createEl('h2', 'hud-arcade-modal-title', 'Run Complete');
  const subEl = createEl('p', 'hud-arcade-modal-sub', '');
  const statsEl = createEl('div', 'hud-arcade-stats');
  const gradesEl = createEl('div', 'hud-arcade-grades');

  const actions = createEl('div', 'hud-arcade-actions');
  const keepBtn = createEl('button', 'hud-btn', 'Keep Playing in Sandbox');
  keepBtn.type = 'button';
  keepBtn.addEventListener('click', () => {
    dialog.close();
    callbacks.onKeepPlayingSandbox();
  });
  const againBtn = createEl('button', 'hud-btn', 'Play Again');
  againBtn.type = 'button';
  againBtn.addEventListener('click', () => {
    dialog.close();
    callbacks.onPlayAgain();
  });
  actions.append(keepBtn, againBtn);

  inner.append(titleEl, subEl, statsEl, gradesEl, actions);
  dialog.append(inner);

  function addStat(lbl: string, val: string): void {
    const box = createEl('div', 'hud-arcade-stat');
    box.append(createEl('span', 'hud-arcade-stat-lbl', lbl), createEl('span', 'hud-arcade-stat-val', val));
    statsEl.append(box);
  }

  return {
    element: dialog,
    open: (run, cash, recaps) => {
      const won = run.status === 'won';
      titleEl.textContent = won ? 'Friday Night Cleared!' : 'Friday Night Ended';
      subEl.textContent = won
        ? 'You kept the floor humming and beat the cash target.'
        : (run.failReason ? FAIL_LABELS[run.failReason] ?? 'Run failed.' : 'Run failed.');
      statsEl.replaceChildren();
      addStat('Final Cash', currencyFmt.format(cash));
      addStat('Target', currencyFmt.format(run.targetCash));
      addStat('Shifts', `${run.shiftsCompleted} / ${run.maxShifts}`);
      addStat('Status', won ? 'WON' : 'FAILED');
      gradesEl.replaceChildren();
      for (const r of recaps.slice(-3)) {
        if (r.grade) {
          const pill = createEl(
            'span',
            'hud-arcade-grade-pill',
            `D${r.day} ${r.shift.toUpperCase()}: ${r.grade}`,
          );
          gradesEl.append(pill);
        }
      }
      if (!dialog.open) dialog.showModal();
    },
    close: () => {
      if (dialog.open) dialog.close();
    },
  };
}
