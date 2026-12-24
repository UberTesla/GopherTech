import type { InspectorVisitType, SimSpeed, StaffRole, Ticket } from '../sim/types';
import { BUILD_COSTS, HIRE_COSTS, WORLD_TUNING } from '../sim/world';
import type { WorldStatsSnapshot } from '../sim/world';
import { createCameraControls } from './cameraControls';
import type { CameraCallbacks } from './cameraControls';
import { createCabinetInspector, FAULT_META } from './inspector';
import type { CabinetInspectorData } from './inspector';

export type PlacementMode = 'cabinet' | 'parts_cage' | 'deploy_stored' | 'move_machine' | null;

export interface HudCallbacks {
  onSetSpeed: (speed: SimSpeed) => void;
  onPlacementModeChange: (mode: PlacementMode) => void;
  onHireTech: (name: string, role: StaffRole) => boolean;
  onPrioritizeMachine?: (machineId: string) => boolean;
  onTogglePower?: (machineId: string) => boolean;
  onMoveMachine?: (machineId: string) => void;
  onStoreMachine?: (machineId: string) => boolean;
  onScheduleInspector?: (type: InspectorVisitType) => boolean;
  onCloseInspector?: () => void;
  camera?: CameraCallbacks;
  initialSpeed?: SimSpeed;
}

export interface HudController {
  updateHud: (snapshot: WorldStatsSnapshot, tickets: readonly Ticket[]) => void;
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
  let ticketsExpanded = false;
  let hireCounter = 0;
  let statusTimer: number | undefined;
  let lastTicketSignature = '';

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

  // Collapsible ticket queue panel
  const ticketArea = createEl('div', 'hud-ticket-area');
  const ticketToggle = createEl('button', 'hud-btn hud-ticket-toggle');
  ticketToggle.type = 'button';
  ticketToggle.setAttribute('aria-expanded', 'false');
  ticketToggle.setAttribute('aria-controls', 'hud-ticket-panel');
  const ticketToggleText = createEl('span', undefined, 'Tickets');
  const ticketBadge = createEl('span', 'hud-ticket-badge', '(0)');
  ticketToggle.append(ticketToggleText, ticketBadge);

  const ticketPanel = createEl('section', 'hud-ticket-panel');
  ticketPanel.id = 'hud-ticket-panel';
  ticketPanel.setAttribute('aria-label', 'Open tickets');
  ticketPanel.hidden = true;

  const ticketList = createEl('ul', 'hud-ticket-list');
  ticketList.setAttribute('role', 'list');
  ticketPanel.append(ticketList);

  ticketToggle.addEventListener('click', () => {
    ticketsExpanded = !ticketsExpanded;
    ticketToggle.setAttribute('aria-expanded', String(ticketsExpanded));
    ticketPanel.hidden = !ticketsExpanded;
  });

  ticketArea.append(ticketToggle, ticketPanel);
  topRow.append(topBar, ticketArea);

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
    onClose: () => callbacks.onCloseInspector?.(),
  });

  bottomBar.append(cabinetBtn, partsBtn, storageBtn, ...hireButtons);
  installRovingTabindexFallback(bottomBar);
  if (callbacks.camera) {
    bottomWrap.append(createCameraControls(callbacks.camera));
  }
  bottomWrap.append(inspector.element, statusEl, bottomBar);

  overlay.append(topRow, bottomWrap);
  mountTarget.append(overlay);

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

  function updateTicketList(tickets: readonly Ticket[]): void {
    const open = tickets
      .filter((t) => t.status !== 'RESOLVED')
      .sort((a, b) => {
        const boostDiff = (b.priorityBoost ? 1 : 0) - (a.priorityBoost ? 1 : 0);
        if (boostDiff !== 0) return boostDiff;
        return a.severity !== b.severity ? a.severity - b.severity : a.createdAtSec - b.createdAtSec;
      });

    ticketBadge.textContent = `(${open.length})`;
    ticketToggle.dataset.alert = open.some((t) => t.severity === 1 || t.priorityBoost) ? 'true' : 'false';

    const signature = open.map((t) => `${t.id}:${t.status}:${t.priorityBoost ? 1 : 0}`).join('|');
    if (signature === lastTicketSignature) return;
    lastTicketSignature = signature;

    ticketList.replaceChildren();
    if (open.length === 0) {
      ticketList.append(createEl('li', 'hud-ticket-empty', 'No open tickets'));
      return;
    }

    for (const ticket of open) {
      const item = createEl('li', 'hud-ticket-item');
      item.dataset.severity = String(ticket.severity);

      const sev = createEl('span', 'hud-ticket-sev', `SEV ${ticket.severity}`);
      const info = createEl('div', 'hud-ticket-info');
      info.append(
        createEl('span', 'hud-ticket-fault', FAULT_META[ticket.faultId].label),
        createEl('span', 'hud-ticket-meta', ticket.machineId),
      );
      const statusText =
        ticket.status === 'ASSIGNED' ? 'CLAIMED' : ticket.priorityBoost ? 'PRIORITY' : 'OPEN';
      const status = createEl('span', 'hud-ticket-state', statusText);
      status.dataset.claimed = String(ticket.status === 'ASSIGNED');

      item.append(sev, info, status);
      ticketList.append(item);
    }
  }

  function updateHud(snapshot: WorldStatsSnapshot, tickets: readonly Ticket[]): void {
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

    updateTicketList(tickets);
  }

  function destroy(): void {
    if (statusTimer !== undefined) {
      window.clearTimeout(statusTimer);
      statusTimer = undefined;
    }
    overlay.remove();
  }

  updateTicketList([]);
  return {
    updateHud,
    updateInspector: inspector.update,
    setSpeedDisplay,
    setPlacementMode,
    announce,
    destroy,
  };
}
