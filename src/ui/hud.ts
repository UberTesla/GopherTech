import type { InspectorVisitType, PartOrder, PartStock, PartType, SimSpeed, StaffRole, Ticket } from '../sim/types';
import { BUILD_COSTS, HIRE_COSTS, WORLD_TUNING } from '../sim/world';
import type { StaffSnapshot, WorldStatsSnapshot } from '../sim/world';
import { createCameraControls } from './cameraControls';
import type { CameraCallbacks } from './cameraControls';
import { createDiagnosticModal } from './diagnosticModal';
import { createCabinetInspector } from './inspector';
import type { CabinetInspectorData } from './inspector';
import { createPartsPanel } from './partsPanel';
import { createStaffPanel } from './staffPanel';
import { createTicketQueue } from './ticketQueue';

export type PlacementMode = 'cabinet' | 'parts_cage' | 'deploy_stored' | 'move_machine' | null;

export interface HudCallbacks {
  onSetSpeed: (speed: SimSpeed) => void;
  onPlacementModeChange: (mode: PlacementMode) => void;
  onHireTech: (name: string, role: StaffRole) => boolean;
  onFireTech?: (techId: string) => boolean;
  onSendToRest?: (techId: string) => boolean;
  onFocusTech?: (techId: string) => void;
  onPrioritizeMachine?: (machineId: string) => boolean;
  onTogglePower?: (machineId: string) => boolean;
  onMoveMachine?: (machineId: string) => void;
  onStoreMachine?: (machineId: string) => boolean;
  onScheduleInspector?: (type: InspectorVisitType) => boolean;
  onCompleteManualDiagnosis?: (machineId: string) => boolean;
  onOrderPart?: (partType: PartType, qty: number, rush: boolean) => boolean;
  onRecyclePart?: (partType: PartType, qty: number) => boolean;
  onSwapFromDonor?: (targetMachineId: string, donorMachineId: string) => boolean;
  onRestoreDonor?: (machineId: string) => boolean;
  onSave?: () => boolean;
  onReset?: () => void;
  onCloseInspector?: () => void;
  camera?: CameraCallbacks;
  initialSpeed?: SimSpeed;
}

export interface HudController {
  updateHud: (
    snapshot: WorldStatsSnapshot,
    tickets: readonly Ticket[],
    partsInventory?: Readonly<Record<PartType, PartStock>>,
    partOrders?: readonly PartOrder[],
    staff?: readonly StaffSnapshot[],
  ) => void;
  updateInspector: (data: CabinetInspectorData | null) => void;
  setSpeedDisplay: (speed: SimSpeed) => void;
  setPlacementMode: (mode: PlacementMode, message?: string) => void;
  announce: (message: string) => void;
  destroy: () => void;
}

const HUD_CONFIG = {
  speedOptions: [
    { value: 0 as SimSpeed, label: 'Pause' },
    { value: 1 as SimSpeed, label: '1x' },
    { value: 2 as SimSpeed, label: '2x' },
    { value: 3 as SimSpeed, label: '3x' },
  ],
  techNames: ['Casey', 'Riley', 'Jordan', 'Taylor', 'Quinn', 'Sam', 'Drew', 'Jamie'] as readonly string[],
  statusClearDelayMs: 3500,
  saveFlashDurationMs: 1600,
  resetConfirmWindowMs: 3500,
} as const;

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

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

function createStatItem(label: string, initialValue: string): { root: HTMLDivElement; valueEl: HTMLSpanElement } {
  const root = createEl('div', 'hud-stat');
  const labelEl = createEl('span', 'hud-stat-label', label);
  const valueEl = createEl('span', 'hud-stat-value', initialValue);
  root.append(labelEl, valueEl);
  return { root, valueEl };
}

function installRovingTabindexFallback(toolbar: HTMLElement): void {
  if ('focusGroup' in HTMLElement.prototype) return;
  const items = Array.from(toolbar.querySelectorAll<HTMLButtonElement>('button'));
  if (items.length === 0) return;
  items.forEach((btn, i) => { btn.tabIndex = i === 0 ? 0 : -1; });
  toolbar.addEventListener('focusin', (event) => {
    const target = event.target as HTMLButtonElement | null;
    if (!target || !items.includes(target)) return;
    items.forEach((btn) => { btn.tabIndex = btn === target ? 0 : -1; });
  });
  toolbar.addEventListener('keydown', (event) => {
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (current === -1) return;
    const rtl = getComputedStyle(toolbar).direction === 'rtl';
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (current + (rtl ? -1 : 1) + items.length) % items.length;
    else if (event.key === 'ArrowLeft') nextIndex = (current + (rtl ? 1 : -1) + items.length) % items.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    else return;
    event.preventDefault();
    items[nextIndex].focus();
  });
}

export function initHud(
  callbacks: HudCallbacks,
  mountTarget: HTMLElement = document.body,
): HudController {
  let currentSpeed: SimSpeed = callbacks.initialSpeed ?? 1;
  let currentPlacementMode: PlacementMode = null;
  let hireCounter = 0;
  let statusTimer: number | undefined;
  let saveFlashTimer: number | undefined;
  let resetConfirmTimer: number | undefined;
  let resetArmed = false;

  const overlay = createEl('div', 'hud-overlay');

  // Top bar: economy/floor readouts + speed controls
  const topRow = createEl('div', 'hud-top-row');
  const topBar = createEl('header', 'hud-top-bar');
  topBar.setAttribute('aria-label', 'Floor status');

  const statsWrap = createEl('div', 'hud-stats');
  const cashStat = createStatItem('Cash', currencyFormatter.format(WORLD_TUNING.startingCash));
  const repStat = createStatItem('Rep', String(WORLD_TUNING.startingReputation));
  const activeStat = createStatItem('Active', '0');
  const faultedStat = createStatItem('Faulted', '0');
  statsWrap.append(cashStat.root, repStat.root, activeStat.root, faultedStat.root);

  const boardChip = createEl('span', 'hud-board-chip', '');
  boardChip.hidden = true;

  const speedToolbar = createEl('div', 'hud-toolbar');
  speedToolbar.setAttribute('role', 'toolbar');
  speedToolbar.setAttribute('focusgroup', 'toolbar wrap');
  speedToolbar.setAttribute('aria-label', 'Simulation speed');

  const speedButtons = new Map<SimSpeed, HTMLButtonElement>();
  for (const option of HUD_CONFIG.speedOptions) {
    const btn = createEl('button', 'hud-btn hud-speed-btn', option.label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(option.value === currentSpeed));
    btn.addEventListener('click', () => {
      setSpeedDisplay(option.value);
      callbacks.onSetSpeed(option.value);
    });
    speedButtons.set(option.value, btn);
    speedToolbar.append(btn);
  }
  installRovingTabindexFallback(speedToolbar);
  topBar.append(statsWrap, boardChip, speedToolbar);

  // Collapsible Parts Cage + Ticket Queue panels
  const topActions = createEl('div', 'hud-top-actions');
  const partsPanel = createPartsPanel({
    onOrderPart: (partType, qty, rush) => {
      if (callbacks.onOrderPart?.(partType, qty, rush)) {
        announce(rush ? 'Rush parts order submitted' : 'Standard parts order submitted');
      } else {
        announce('Insufficient cash to order part');
      }
    },
    onRecyclePart: (partType, qty) => {
      if (callbacks.onRecyclePart?.(partType, qty)) {
        announce('Recycled broken core for salvage credit');
      }
    },
  });
  const saveControls = createEl('div', 'hud-save-controls');
  const saveBtn = createEl('button', 'hud-btn hud-util-btn', 'Save');
  saveBtn.type = 'button';
  saveBtn.addEventListener('click', () => {
    const ok = callbacks.onSave?.() ?? false;
    if (ok) {
      if (saveFlashTimer !== undefined) window.clearTimeout(saveFlashTimer);
      saveBtn.textContent = 'Saved';
      saveBtn.dataset.saved = 'true';
      announce('Game saved');
      saveFlashTimer = window.setTimeout(() => {
        saveBtn.textContent = 'Save';
        saveBtn.dataset.saved = 'false';
        saveFlashTimer = undefined;
      }, HUD_CONFIG.saveFlashDurationMs);
    } else {
      announce('Save failed (storage unavailable)');
    }
  });

  const resetBtn = createEl('button', 'hud-btn hud-util-btn hud-reset-btn', 'Reset');
  resetBtn.type = 'button';
  const disarmReset = (): void => {
    resetArmed = false;
    resetBtn.textContent = 'Reset';
    resetBtn.dataset.confirm = 'false';
    if (resetConfirmTimer !== undefined) {
      window.clearTimeout(resetConfirmTimer);
      resetConfirmTimer = undefined;
    }
  };
  resetBtn.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.textContent = 'Confirm?';
      resetBtn.dataset.confirm = 'true';
      announce('Tap Confirm? again to reset floor');
      resetConfirmTimer = window.setTimeout(disarmReset, HUD_CONFIG.resetConfirmWindowMs);
      return;
    }
    disarmReset();
    diagnosticModal.close();
    callbacks.onReset?.();
    announce('Floor reset to default');
  });
  saveControls.append(saveBtn, resetBtn);

  const staffPanel = createStaffPanel({
    onFireTech: (techId) => {
      if (callbacks.onFireTech?.(techId)) {
        announce('Staff member dismissed');
      } else {
        announce('Cannot dismiss the last staff member');
      }
    },
    onSendToRest: (techId) => {
      if (callbacks.onSendToRest?.(techId)) {
        announce('Sent staff member to break room');
      }
    },
    onFocusTech: (techId) => callbacks.onFocusTech?.(techId),
  });

  const ticketQueue = createTicketQueue();
  topActions.append(staffPanel.element, partsPanel.element, ticketQueue.element, saveControls);
  topRow.append(topBar, topActions);

  let storedCount = 0;

  // Live status banner outside toolbars for placement hints & action feedback
  const statusEl = createEl('p', 'hud-status');
  statusEl.setAttribute('role', 'status');
  statusEl.hidden = true;

  // Bottom bar: mobile-friendly build & hire controls
  const bottomWrap = createEl('div', 'hud-bottom-wrap');
  const bottomBar = createEl('div', 'hud-bottom-bar');
  bottomBar.setAttribute('role', 'toolbar');
  bottomBar.setAttribute('focusgroup', 'toolbar wrap');
  bottomBar.setAttribute('aria-label', 'Build and staff controls');

  const cabinetBtn = createEl(
    'button',
    'hud-btn hud-action-btn',
    `Place Cabinet (${currencyFormatter.format(BUILD_COSTS.cabinet)})`,
  );
  cabinetBtn.type = 'button';
  cabinetBtn.setAttribute('aria-pressed', 'false');

  const partsBtn = createEl(
    'button',
    'hud-btn hud-action-btn',
    `Place Parts Cage (${currencyFormatter.format(BUILD_COSTS.parts_cage)})`,
  );
  partsBtn.type = 'button';
  partsBtn.setAttribute('aria-pressed', 'false');

  const hireRoles: readonly { role: StaffRole; label: string }[] = [
    { role: 'attendant', label: '+ Attendant' },
    { role: 'green_tech', label: '+ Green Tech' },
    { role: 'lead_tech', label: '+ Lead Tech' },
    { role: 'bench_tech', label: '+ Bench Tech' },
  ];
  const hireButtons = hireRoles.map(({ role, label }) => {
    const btn = createEl(
      'button',
      'hud-btn hud-action-btn hud-hire-btn',
      `${label} (${currencyFormatter.format(HIRE_COSTS[role])})`,
    );
    btn.type = 'button';
    btn.dataset.role = role;
    btn.addEventListener('click', () => {
      const name =
        hireCounter < HUD_CONFIG.techNames.length
          ? HUD_CONFIG.techNames[hireCounter]
          : `Staff ${hireCounter + 1}`;
      if (callbacks.onHireTech(name, role)) {
        hireCounter += 1;
        announce(`Hired ${name} (${label.slice(2)})`);
      } else {
        announce(`Insufficient cash to hire ${label.slice(2)}`);
      }
    });
    return btn;
  });

  const storageBtn = createEl('button', 'hud-btn hud-action-btn hud-storage-btn', 'Storage (0)');
  storageBtn.type = 'button';
  storageBtn.setAttribute('aria-pressed', 'false');

  const togglePlacement = (target: 'cabinet' | 'parts_cage' | 'deploy_stored'): void => {
    if (target === 'deploy_stored' && storedCount === 0) {
      announce('No cabinets in storage');
      return;
    }
    const next: PlacementMode = currentPlacementMode === target ? null : target;
    setPlacementMode(next);
    callbacks.onPlacementModeChange(next);
  };

  cabinetBtn.addEventListener('click', () => togglePlacement('cabinet'));
  partsBtn.addEventListener('click', () => togglePlacement('parts_cage'));
  storageBtn.addEventListener('click', () => togglePlacement('deploy_stored'));

  const diagnosticModal = createDiagnosticModal({
    onComplete: (machineId) => {
      if (callbacks.onCompleteManualDiagnosis?.(machineId)) {
        announce(`Diagnosis complete on ${machineId.toUpperCase()} — tech trained!`);
      }
    },
  });

  const inspector = createCabinetInspector({
    onPrioritize: (machineId) => {
      if (callbacks.onPrioritizeMachine?.(machineId)) {
        announce(`Priority dispatch queued for ${machineId}`);
      }
    },
    onTogglePower: (machineId) => {
      if (callbacks.onTogglePower?.(machineId)) {
        announce(`Toggled power on ${machineId}`);
      } else {
        announce(`Cannot toggle power on ${machineId} right now`);
      }
    },
    onMove: (machineId) => callbacks.onMoveMachine?.(machineId),
    onStore: (machineId) => {
      if (callbacks.onStoreMachine?.(machineId)) {
        announce(`Queued ${machineId.toUpperCase()} for removal`);
      } else {
        announce(`Cannot queue ${machineId.toUpperCase()} for removal right now`);
      }
    },
    onScheduleInspector: (type) => {
      if (callbacks.onScheduleInspector?.(type)) {
        announce(
          type === 'EMERGENCY'
            ? 'Emergency Gaming Board call-in submitted'
            : 'Gaming Board inspector scheduled',
        );
      } else {
        announce('Cannot schedule Gaming Board inspector right now');
      }
    },
    onStartManualDiagnosis: (data) => {
      diagnosticModal.open(data);
    },
    onSwapFromDonor: (targetId, donorId) => {
      if (callbacks.onSwapFromDonor?.(targetId, donorId)) {
        announce(`Swaptronics: pulled part from ${donorId.toUpperCase()} for ${targetId.toUpperCase()}`);
      } else {
        announce('Swaptronics failed (no free tech or ineligible donor)');
      }
    },
    onRestoreDonor: (machineId) => {
      if (callbacks.onRestoreDonor?.(machineId)) {
        announce(`Restored donor cabinet ${machineId.toUpperCase()}`);
      } else {
        announce('Cannot restore donor (missing stock)');
      }
    },
    onClose: () => callbacks.onCloseInspector?.(),
  });

  bottomBar.append(cabinetBtn, partsBtn, storageBtn, ...hireButtons);
  installRovingTabindexFallback(bottomBar);
  if (callbacks.camera) {
    bottomWrap.append(createCameraControls(callbacks.camera));
  }
  bottomWrap.append(inspector.element, statusEl, bottomBar);

  overlay.append(topRow, bottomWrap);
  mountTarget.append(overlay, diagnosticModal.element);

  function setSpeedDisplay(speed: SimSpeed): void {
    currentSpeed = speed;
    for (const [value, btn] of speedButtons.entries()) {
      btn.setAttribute('aria-pressed', String(value === speed));
    }
  }

  function setPlacementMode(mode: PlacementMode, message?: string): void {
    currentPlacementMode = mode;
    cabinetBtn.setAttribute('aria-pressed', String(mode === 'cabinet'));
    partsBtn.setAttribute('aria-pressed', String(mode === 'parts_cage'));
    storageBtn.setAttribute('aria-pressed', String(mode === 'deploy_stored'));

    if (message) {
      announce(message);
    } else if (mode === 'cabinet') {
      announce('Tap an empty floor tile to place a cabinet');
    } else if (mode === 'parts_cage') {
      announce('Tap an empty floor tile to place a parts cage');
    } else if (mode === 'deploy_stored') {
      announce('Tap an empty floor tile to deploy from storage');
    } else if (statusTimer === undefined) {
      statusEl.hidden = true;
      statusEl.textContent = '';
    }
  }

  function announce(message: string): void {
    if (statusTimer !== undefined) {
      window.clearTimeout(statusTimer);
      statusTimer = undefined;
    }
    statusEl.textContent = message;
    statusEl.hidden = false;

    if (currentPlacementMode === null) {
      statusTimer = window.setTimeout(() => {
        statusEl.hidden = true;
        statusEl.textContent = '';
        statusTimer = undefined;
      }, HUD_CONFIG.statusClearDelayMs);
    }
  }

  function updateHud(
    snapshot: WorldStatsSnapshot,
    tickets: readonly Ticket[],
    partsInventory?: Readonly<Record<PartType, PartStock>>,
    partOrders?: readonly PartOrder[],
    staff?: readonly StaffSnapshot[],
  ): void {
    cashStat.valueEl.textContent = currencyFormatter.format(snapshot.cash);
    repStat.valueEl.textContent = String(Math.round(snapshot.reputation));
    activeStat.valueEl.textContent = String(snapshot.activeMachines);
    faultedStat.valueEl.textContent = String(snapshot.faultedMachines);
    faultedStat.root.dataset.alert = snapshot.faultedMachines > 0 ? 'true' : 'false';
    storedCount = snapshot.storedMachines;
    storageBtn.textContent = `Storage (${storedCount})`;

    if (snapshot.inspectorStatus === 'IDLE') {
      boardChip.hidden = true;
    } else {
      boardChip.hidden = false;
      boardChip.dataset.status = snapshot.inspectorStatus;
      const secs = Math.ceil(snapshot.inspectorTimerSec);
      boardChip.textContent =
        snapshot.inspectorStatus === 'SCHEDULED'
          ? `Board: ETA ${secs}s`
          : `Board: ON-SITE ${secs}s`;
    }

    if (partsInventory) partsPanel.update(partsInventory, partOrders ?? []);
    if (staff) staffPanel.update(staff);
    ticketQueue.update(tickets);
  }

  function destroy(): void {
    if (statusTimer !== undefined) {
      window.clearTimeout(statusTimer);
      statusTimer = undefined;
    }
    if (saveFlashTimer !== undefined) {
      window.clearTimeout(saveFlashTimer);
      saveFlashTimer = undefined;
    }
    if (resetConfirmTimer !== undefined) {
      window.clearTimeout(resetConfirmTimer);
      resetConfirmTimer = undefined;
    }
    staffPanel.destroy();
    diagnosticModal.close();
    diagnosticModal.element.remove();
    overlay.remove();
  }

  return {
    updateHud,
    updateInspector: inspector.update,
    setSpeedDisplay,
    setPlacementMode,
    announce,
    destroy,
  };
}
