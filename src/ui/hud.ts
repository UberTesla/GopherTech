import type { ViewMode } from '../render/isoDraw';
import type { InspectorVisitType, PartOrder, PartStock, PartType, SimSpeed, StaffRole, Ticket } from '../sim/types';
import { BUILD_COSTS, HIRE_COSTS, WORLD_TUNING } from '../sim/world';
import type { StaffSnapshot, WorldStatsSnapshot } from '../sim/world';
import { createCameraControls } from './cameraControls';
import type { CameraCallbacks } from './cameraControls';
import { createDiagnosticModal } from './diagnosticModal';
import { DrawerManager } from './hudMenus';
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
  onSetViewMode?: (mode: ViewMode) => void;
  onCycleViewMode?: () => ViewMode;
  onRecenterCamera?: () => void;
  onToggleAudio?: (muted: boolean) => void;
  onSave?: () => boolean;
  onReset?: () => void;
  onCloseInspector?: () => void;
  camera?: CameraCallbacks;
  initialSpeed?: SimSpeed;
  initialViewMode?: ViewMode;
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
  setViewModeDisplay: (mode: ViewMode) => void;
  setPlacementMode: (mode: PlacementMode, message?: string) => void;
  announce: (message: string) => void;
  destroy: () => void;
}

const SFX_MUTED_KEY = 'slot-tech-sim-sfx-muted';
const VIEW_LABELS: Readonly<Record<ViewMode, string>> = { solid: 'Solid', xray: 'X-Ray', outline: 'Outline' };

const HUD_CONFIG = {
  speedOptions: [
    { value: 0 as SimSpeed, label: 'Pause', badge: '⏸' },
    { value: 1 as SimSpeed, label: '1x', badge: '1x' },
    { value: 2 as SimSpeed, label: '2x', badge: '2x' },
    { value: 3 as SimSpeed, label: '3x', badge: '3x' },
  ],
  techNames: ['Casey', 'Riley', 'Jordan', 'Taylor', 'Quinn', 'Sam', 'Drew', 'Jamie'] as readonly string[],
  statusClearDelayMs: 3500,
  saveFlashDurationMs: 1600,
  resetConfirmWindowMs: 3500,
} as const;

const currencyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

function createEl<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function createStatItem(label: string, initialValue: string): { root: HTMLDivElement; valueEl: HTMLSpanElement } {
  const root = createEl('div', 'hud-stat');
  const valueEl = createEl('span', 'hud-stat-value', initialValue);
  root.append(createEl('span', 'hud-stat-label', label), valueEl);
  return { root, valueEl };
}

function createCtrlSection(label: string): { section: HTMLDivElement; labelEl: HTMLSpanElement } {
  const section = createEl('div', 'hud-ctrl-section');
  const labelEl = createEl('span', 'hud-ctrl-label', label);
  section.append(labelEl);
  return { section, labelEl };
}

function loadSfxMuted(): boolean {
  try { return globalThis.localStorage?.getItem(SFX_MUTED_KEY) === 'true'; } catch { return false; }
}

export function initHud(callbacks: HudCallbacks, mountTarget: HTMLElement = document.body): HudController {
  let currentPlacementMode: PlacementMode = null;
  let currentSpeed: SimSpeed = callbacks.initialSpeed ?? 1;
  let currentViewMode: ViewMode = callbacks.initialViewMode ?? 'solid';
  let sfxMuted = loadSfxMuted();
  let storedCount = 0;
  let hireCounter = 0;
  let statusTimer: number | undefined;
  let saveFlashTimer: number | undefined;
  let resetConfirmTimer: number | undefined;
  let resetArmed = false;

  const overlay = createEl('div', 'hud-overlay');
  const drawers = new DrawerManager();

  // Top Bar: clean, single compact status strip only
  const topRow = createEl('div', 'hud-top-row');
  const topBar = createEl('header', 'hud-top-bar');
  topBar.setAttribute('aria-label', 'Floor status');

  const cashStat = createStatItem('Cash', currencyFmt.format(WORLD_TUNING.startingCash));
  const repStat = createStatItem('Rep', String(WORLD_TUNING.startingReputation));
  const activeStat = createStatItem('Active', '0');
  const faultedStat = createStatItem('Faulted', '0');
  const statsWrap = createEl('div', 'hud-stats');
  statsWrap.append(cashStat.root, repStat.root, activeStat.root, faultedStat.root);

  const boardChip = createEl('span', 'hud-board-chip', '');
  boardChip.hidden = true;
  topBar.append(statsWrap, boardChip);
  topRow.append(topBar);

  // Embedded panels reused inside consolidated drawers
  const diagnosticModal = createDiagnosticModal({
    onComplete: (machineId) => {
      if (callbacks.onCompleteManualDiagnosis?.(machineId)) {
        announce(`Diagnosis complete on ${machineId.toUpperCase()} — tech trained!`);
      }
    },
  });

  const partsPanel = createPartsPanel({
    onOrderPart: (partType, qty, rush) => {
      if (callbacks.onOrderPart?.(partType, qty, rush)) announce(rush ? 'Rush parts order submitted' : 'Standard parts order submitted');
      else announce('Insufficient cash to order part');
    },
    onRecyclePart: (partType, qty) => {
      if (callbacks.onRecyclePart?.(partType, qty)) announce('Recycled broken core for salvage credit');
    },
  }, { embedded: true });

  const staffPanel = createStaffPanel({
    onFireTech: (id) => announce(callbacks.onFireTech?.(id) ? 'Staff member dismissed' : 'Cannot dismiss the last staff member'),
    onSendToRest: (id) => { if (callbacks.onSendToRest?.(id)) announce('Sent staff member to break room'); },
    onFocusTech: (id) => { drawers.closeAll(); callbacks.onFocusTech?.(id); },
  }, { embedded: true });

  const ticketQueue = createTicketQueue({ embedded: true });

  // Drawer 1: Build
  const buildDrawer = drawers.createDrawer('hud-drawer-build', 'Build');
  const buildGrid = createEl('div', 'hud-drawer-grid');
  const cabinetBtn = createEl('button', 'hud-btn hud-drawer-btn', `Cabinet (${currencyFmt.format(BUILD_COSTS.cabinet)})`);
  const partsBtn = createEl('button', 'hud-btn hud-drawer-btn', `Parts Cage (${currencyFmt.format(BUILD_COSTS.parts_cage)})`);
  const storageBtn = createEl('button', 'hud-btn hud-drawer-btn hud-storage-btn', 'Storage (0)');
  const cancelPlaceBtn = createEl('button', 'hud-btn hud-drawer-btn', 'Cancel Placement');
  cabinetBtn.type = partsBtn.type = storageBtn.type = cancelPlaceBtn.type = 'button';
  cancelPlaceBtn.hidden = true;
  const togglePlacement = (target: 'cabinet' | 'parts_cage' | 'deploy_stored'): void => {
    if (target === 'deploy_stored' && storedCount === 0) { announce('No cabinets in storage'); return; }
    const next: PlacementMode = currentPlacementMode === target ? null : target;
    setPlacementMode(next);
    callbacks.onPlacementModeChange(next);
    if (next !== null) buildDrawer.close();
  };
  cabinetBtn.addEventListener('click', () => togglePlacement('cabinet'));
  partsBtn.addEventListener('click', () => togglePlacement('parts_cage'));
  storageBtn.addEventListener('click', () => togglePlacement('deploy_stored'));
  cancelPlaceBtn.addEventListener('click', () => { setPlacementMode(null); callbacks.onPlacementModeChange(null); buildDrawer.close(); });
  buildGrid.append(cabinetBtn, partsBtn, storageBtn, cancelPlaceBtn);
  buildDrawer.body.append(buildGrid);

  // Drawer 2: Staff
  const staffDrawer = drawers.createDrawer('hud-drawer-staff', 'Staff');
  const hireGrid = createEl('div', 'hud-drawer-grid');
  const hireRoles: readonly { role: StaffRole; label: string }[] = [
    { role: 'attendant', label: '+ Attendant' }, { role: 'green_tech', label: '+ Green Tech' },
    { role: 'lead_tech', label: '+ Lead Tech' }, { role: 'bench_tech', label: '+ Bench Tech' },
  ];
  for (const { role, label } of hireRoles) {
    const btn = createEl('button', 'hud-btn hud-drawer-hire-btn hud-hire-btn', `${label} (${currencyFmt.format(HIRE_COSTS[role])})`);
    btn.type = 'button'; btn.dataset.role = role;
    btn.addEventListener('click', () => {
      const name = hireCounter < HUD_CONFIG.techNames.length ? HUD_CONFIG.techNames[hireCounter] : `Staff ${hireCounter + 1}`;
      if (callbacks.onHireTech(name, role)) { hireCounter += 1; announce(`Hired ${name} (${label.slice(2)})`); }
      else announce(`Insufficient cash to hire ${label.slice(2)}`);
    });
    hireGrid.append(btn);
  }
  staffDrawer.body.append(hireGrid, staffPanel.element);

  // Drawer 3: Ops (Tickets / Parts)
  const opsDrawer = drawers.createDrawer('hud-drawer-ops', 'Operations');
  const opsTabs = createEl('div', 'hud-drawer-tabs hud-drawer-tabs-2');
  const ticketsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Tickets (0)');
  const partsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Parts');
  ticketsTabBtn.type = partsTabBtn.type = 'button';
  const selectOpsTab = (tab: 'tickets' | 'parts'): void => {
    ticketsTabBtn.setAttribute('aria-pressed', String(tab === 'tickets'));
    partsTabBtn.setAttribute('aria-pressed', String(tab === 'parts'));
    ticketQueue.element.hidden = tab !== 'tickets';
    partsPanel.element.hidden = tab !== 'parts';
  };
  ticketsTabBtn.addEventListener('click', () => selectOpsTab('tickets'));
  partsTabBtn.addEventListener('click', () => selectOpsTab('parts'));
  opsTabs.append(ticketsTabBtn, partsTabBtn);
  opsDrawer.body.append(opsTabs, ticketQueue.element, partsPanel.element);
  selectOpsTab('tickets');

  // Drawer 4: Unified Controls (Speed, View Mode, Camera, System)
  const controlsDrawer = drawers.createDrawer('hud-drawer-controls', 'Controls');
  const controlsNavBadge = createEl('span', 'hud-nav-badge', '1x');

  const speedSec = createCtrlSection('Speed');
  const speedGrid = createEl('div', 'hud-ctrl-grid-4');
  const speedButtons = new Map<SimSpeed, HTMLButtonElement>();
  for (const option of HUD_CONFIG.speedOptions) {
    const btn = createEl('button', 'hud-btn hud-ctrl-btn', option.label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(option.value === currentSpeed));
    btn.addEventListener('click', () => { setSpeedDisplay(option.value); callbacks.onSetSpeed(option.value); });
    speedButtons.set(option.value, btn);
    speedGrid.append(btn);
  }
  speedSec.section.append(speedGrid);

  const viewSec = createCtrlSection('View Mode');
  const viewGrid = createEl('div', 'hud-ctrl-grid-3');
  const viewButtons = new Map<ViewMode, HTMLButtonElement>();
  for (const mode of ['solid', 'xray', 'outline'] as const) {
    const btn = createEl('button', 'hud-btn hud-ctrl-btn', VIEW_LABELS[mode]);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(mode === currentViewMode));
    btn.addEventListener('click', () => { setViewModeDisplay(mode); callbacks.onSetViewMode?.(mode); announce(`View: ${VIEW_LABELS[mode]}`); });
    viewButtons.set(mode, btn);
    viewGrid.append(btn);
  }
  viewSec.section.append(viewGrid);

  controlsDrawer.body.append(speedSec.section, viewSec.section);

  if (callbacks.camera) {
    const camSec = createCtrlSection('Camera');
    camSec.section.append(createCameraControls({
      ...callbacks.camera,
      onRecenter: callbacks.onRecenterCamera ?? callbacks.camera.onReset,
    }));
    controlsDrawer.body.append(camSec.section);
  }

  const sysSec = createCtrlSection('System');
  const sysGrid = createEl('div', 'hud-ctrl-grid-3');
  const audioBtn = createEl('button', 'hud-btn hud-ctrl-btn', sfxMuted ? 'SFX: Off' : 'SFX: On');
  audioBtn.type = 'button';
  audioBtn.setAttribute('aria-pressed', String(!sfxMuted));
  audioBtn.addEventListener('click', () => {
    sfxMuted = !sfxMuted;
    try { globalThis.localStorage?.setItem(SFX_MUTED_KEY, String(sfxMuted)); } catch { /* noop */ }
    audioBtn.textContent = sfxMuted ? 'SFX: Off' : 'SFX: On';
    audioBtn.setAttribute('aria-pressed', String(!sfxMuted));
    callbacks.onToggleAudio?.(sfxMuted);
  });

  const saveBtn = createEl('button', 'hud-btn hud-ctrl-btn hud-util-btn', 'Save');
  saveBtn.type = 'button';
  saveBtn.addEventListener('click', () => {
    if (callbacks.onSave?.()) {
      if (saveFlashTimer !== undefined) window.clearTimeout(saveFlashTimer);
      saveBtn.textContent = 'Saved ✓'; saveBtn.dataset.saved = 'true'; announce('Game saved');
      saveFlashTimer = window.setTimeout(() => { saveBtn.textContent = 'Save'; saveBtn.dataset.saved = 'false'; saveFlashTimer = undefined; }, HUD_CONFIG.saveFlashDurationMs);
    } else announce('Save failed (storage unavailable)');
  });

  const resetBtn = createEl('button', 'hud-btn hud-ctrl-btn hud-util-btn hud-reset-btn', 'Reset');
  resetBtn.type = 'button';
  const disarmReset = (): void => {
    resetArmed = false; resetBtn.textContent = 'Reset'; resetBtn.dataset.confirm = 'false';
    if (resetConfirmTimer !== undefined) { window.clearTimeout(resetConfirmTimer); resetConfirmTimer = undefined; }
  };
  resetBtn.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true; resetBtn.textContent = 'Confirm?'; resetBtn.dataset.confirm = 'true';
      announce('Tap Confirm? again to wipe floor');
      resetConfirmTimer = window.setTimeout(disarmReset, HUD_CONFIG.resetConfirmWindowMs);
      return;
    }
    disarmReset(); diagnosticModal.close(); controlsDrawer.close(); callbacks.onReset?.(); announce('Floor reset to default');
  });
  sysGrid.append(audioBtn, saveBtn, resetBtn);
  sysSec.section.append(sysGrid);
  controlsDrawer.body.append(sysSec.section);

  // Cabinet Inspector & live status banner
  const statusEl = createEl('p', 'hud-status');
  statusEl.setAttribute('role', 'status'); statusEl.hidden = true;
  const inspector = createCabinetInspector({
    onPrioritize: (id) => { if (callbacks.onPrioritizeMachine?.(id)) announce(`Priority dispatch queued for ${id}`); },
    onTogglePower: (id) => announce(callbacks.onTogglePower?.(id) ? `Toggled power on ${id}` : `Cannot toggle power on ${id} right now`),
    onMove: (id) => callbacks.onMoveMachine?.(id),
    onStore: (id) => announce(callbacks.onStoreMachine?.(id) ? `Queued ${id.toUpperCase()} for removal` : `Cannot remove ${id.toUpperCase()} right now`),
    onScheduleInspector: (t) => announce(callbacks.onScheduleInspector?.(t) ? (t === 'EMERGENCY' ? 'Emergency Board call-in submitted' : 'Board inspector scheduled') : 'Cannot schedule inspector right now'),
    onStartManualDiagnosis: (d) => diagnosticModal.open(d),
    onSwapFromDonor: (t, d) => announce(callbacks.onSwapFromDonor?.(t, d) ? `Swaptronics: ${d.toUpperCase()} → ${t.toUpperCase()}` : 'Swaptronics failed'),
    onRestoreDonor: (id) => announce(callbacks.onRestoreDonor?.(id) ? `Restored ${id.toUpperCase()}` : 'Missing stock'),
    onClose: () => callbacks.onCloseInspector?.(),
  });

  // Consolidated 4-button bottom navigation bar
  const bottomWrap = createEl('div', 'hud-bottom-wrap');
  const bottomBar = createEl('nav', 'hud-bottom-bar');
  bottomBar.setAttribute('aria-label', 'Main controls');

  const buildNavBtn = createEl('button', 'hud-btn hud-nav-btn', 'Build');
  const staffNavBtn = createEl('button', 'hud-btn hud-nav-btn');
  const staffNavBadge = createEl('span', 'hud-nav-badge', '(0)');
  staffNavBtn.append(createEl('span', undefined, 'Staff'), staffNavBadge);
  const opsNavBtn = createEl('button', 'hud-btn hud-nav-btn');
  const opsNavBadge = createEl('span', 'hud-nav-badge', '(0)');
  opsNavBtn.append(createEl('span', undefined, 'Ops'), opsNavBadge);
  const controlsNavBtn = createEl('button', 'hud-btn hud-nav-btn');
  controlsNavBtn.append(createEl('span', undefined, '⚙ Controls'), controlsNavBadge);
  buildNavBtn.type = staffNavBtn.type = opsNavBtn.type = controlsNavBtn.type = 'button';

  buildDrawer.bindTrigger(buildNavBtn);
  staffDrawer.bindTrigger(staffNavBtn);
  opsDrawer.bindTrigger(opsNavBtn);
  controlsDrawer.bindTrigger(controlsNavBtn);
  bottomBar.append(buildNavBtn, staffNavBtn, opsNavBtn, controlsNavBtn);

  bottomWrap.append(inspector.element, statusEl, bottomBar);
  overlay.append(topRow, bottomWrap);
  mountTarget.append(overlay, buildDrawer.element, staffDrawer.element, opsDrawer.element, controlsDrawer.element, diagnosticModal.element);

  function setSpeedDisplay(speed: SimSpeed): void {
    currentSpeed = speed;
    for (const [value, btn] of speedButtons.entries()) btn.setAttribute('aria-pressed', String(value === speed));
    const opt = HUD_CONFIG.speedOptions.find((o) => o.value === speed);
    controlsNavBadge.textContent = opt ? opt.badge : `${speed}x`;
  }

  function setViewModeDisplay(mode: ViewMode): void {
    currentViewMode = mode;
    for (const [m, btn] of viewButtons.entries()) btn.setAttribute('aria-pressed', String(m === mode));
  }

  function setPlacementMode(mode: PlacementMode, message?: string): void {
    currentPlacementMode = mode;
    cabinetBtn.setAttribute('aria-pressed', String(mode === 'cabinet'));
    partsBtn.setAttribute('aria-pressed', String(mode === 'parts_cage'));
    storageBtn.setAttribute('aria-pressed', String(mode === 'deploy_stored'));
    cancelPlaceBtn.hidden = mode === null;
    if (message) announce(message);
    else if (mode === 'cabinet') announce('Tap an empty floor tile to place a cabinet');
    else if (mode === 'parts_cage') announce('Tap an empty floor tile to place a parts cage');
    else if (mode === 'deploy_stored') announce('Tap an empty floor tile to deploy from storage');
    else if (statusTimer === undefined) { statusEl.hidden = true; statusEl.textContent = ''; }
  }

  function announce(message: string): void {
    if (statusTimer !== undefined) { window.clearTimeout(statusTimer); statusTimer = undefined; }
    statusEl.textContent = message; statusEl.hidden = false;
    if (currentPlacementMode === null) {
      statusTimer = window.setTimeout(() => { statusEl.hidden = true; statusEl.textContent = ''; statusTimer = undefined; }, HUD_CONFIG.statusClearDelayMs);
    }
  }

  function updateHud(
    snapshot: WorldStatsSnapshot,
    tickets: readonly Ticket[],
    partsInventory?: Readonly<Record<PartType, PartStock>>,
    partOrders?: readonly PartOrder[],
    staff?: readonly StaffSnapshot[],
  ): void {
    cashStat.valueEl.textContent = currencyFmt.format(snapshot.cash);
    repStat.valueEl.textContent = String(Math.round(snapshot.reputation));
    activeStat.valueEl.textContent = String(snapshot.activeMachines);
    faultedStat.valueEl.textContent = String(snapshot.faultedMachines);
    faultedStat.root.dataset.alert = String(snapshot.faultedMachines > 0);
    storedCount = snapshot.storedMachines;
    storageBtn.textContent = `Storage (${storedCount})`;

    if (snapshot.inspectorStatus === 'IDLE') boardChip.hidden = true;
    else {
      boardChip.hidden = false; boardChip.dataset.status = snapshot.inspectorStatus;
      boardChip.textContent = snapshot.inspectorStatus === 'SCHEDULED'
        ? `Board: ETA ${Math.ceil(snapshot.inspectorTimerSec)}s`
        : `Board: ON-SITE ${Math.ceil(snapshot.inspectorTimerSec)}s`;
    }

    const tSummary = ticketQueue.update(tickets);
    const pSummary = partsInventory ? partsPanel.update(partsInventory, partOrders ?? []) : { outCount: 0, orderCount: 0, coreCount: 0 };
    const sSummary = staff ? staffPanel.update(staff) : { count: snapshot.techCount, tiredCount: 0 };

    ticketsTabBtn.textContent = `Tickets (${tSummary.openCount})`;
    partsTabBtn.textContent = pSummary.outCount > 0 ? `Parts (${pSummary.outCount}!)` : 'Parts';
    staffNavBadge.textContent = `(${sSummary.count})`;
    staffNavBtn.dataset.alert = String(sSummary.tiredCount > 0);
    opsNavBadge.textContent = `(${tSummary.openCount})`;
    opsNavBtn.dataset.alert = String(tSummary.hasAlert || pSummary.outCount > 0);
  }

  function destroy(): void {
    if (statusTimer !== undefined) window.clearTimeout(statusTimer);
    if (saveFlashTimer !== undefined) window.clearTimeout(saveFlashTimer);
    if (resetConfirmTimer !== undefined) window.clearTimeout(resetConfirmTimer);
    staffPanel.destroy();
    drawers.destroy();
    diagnosticModal.close();
    diagnosticModal.element.remove();
    overlay.remove();
  }

  setSpeedDisplay(currentSpeed);
  return { updateHud, updateInspector: inspector.update, setSpeedDisplay, setViewModeDisplay, setPlacementMode, announce, destroy };
}
