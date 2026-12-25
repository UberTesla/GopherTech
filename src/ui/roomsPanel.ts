import './roomsPanel.css';
import type { RoomSnapshot } from '../sim/rooms';
import type { CasinoRoomId } from '../sim/types';

export interface RoomsPanelCallbacks {
  onUnlockRoom: (roomId: CasinoRoomId) => void;
  onStartPlaceRoom?: (roomId: CasinoRoomId) => void;
  onMoveRoom?: (roomId: CasinoRoomId) => void;
  onSelectRoom?: (roomId: CasinoRoomId) => void;
}

export interface RoomsPanelController {
  readonly element: HTMLElement;
  update: (rooms: readonly RoomSnapshot[], cash: number) => void;
}

interface RoomRowRefs {
  row: HTMLLIElement;
  dotEl: HTMLSpanElement;
  badgeEl: HTMLSpanElement;
  placeBtn: HTMLButtonElement;
  unlockBtn: HTMLButtonElement;
  moveBtn: HTMLButtonElement;
  editBtn: HTMLButtonElement;
  footprintEl: HTMLSpanElement;
}

const currencyFmt = new Intl.NumberFormat('en-US', {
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

export function createRoomsPanel(callbacks: RoomsPanelCallbacks): RoomsPanelController {
  const root = createEl('div', 'hud-rooms-panel');
  const list = createEl('ul', 'hud-rooms-list');
  root.append(list);

  const rowMap = new Map<CasinoRoomId, RoomRowRefs>();

  function getOrCreateRow(room: RoomSnapshot): RoomRowRefs {
    const existing = rowMap.get(room.id);
    if (existing) return existing;

    const row = createEl('li', 'hud-room-card');
    const head = createEl('div', 'hud-room-head');
    const titleWrap = createEl('div', 'hud-room-title-wrap');
    const dotEl = createEl('span', 'hud-room-dot');
    const titleEl = createEl('span', 'hud-room-title', room.label);
    titleWrap.append(dotEl, titleEl);

    const footprintEl = createEl('span', 'hud-room-footprint', room.footprintText);
    head.append(titleWrap, footprintEl);

    const summaryEl = createEl('p', 'hud-room-summary', room.summary);

    const foot = createEl('div', 'hud-room-foot');
    const badgeEl = createEl('span', 'hud-room-badge', 'Locked');
    const actionsWrap = createEl('div', 'hud-room-actions');
    const placeBtn = createEl('button', 'hud-btn hud-room-unlock-btn hud-room-place-btn', 'Place');
    const unlockBtn = createEl('button', 'hud-btn hud-room-unlock-btn', 'Auto');
    const moveBtn = createEl('button', 'hud-btn hud-room-unlock-btn hud-room-place-btn', 'Move');
    const editBtn = createEl('button', 'hud-btn hud-room-unlock-btn', 'Edit');
    placeBtn.type = unlockBtn.type = moveBtn.type = editBtn.type = 'button';
    moveBtn.hidden = true;
    editBtn.hidden = true;
    moveBtn.dataset.tooltip = 'Relocate this room on the floor (R to rotate)';
    editBtn.dataset.tooltip = 'Open room card to resize, change doorway, or return to blueprint';
    placeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onStartPlaceRoom?.(room.id);
    });
    unlockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onUnlockRoom(room.id);
    });
    moveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onMoveRoom?.(room.id);
    });
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onSelectRoom?.(room.id);
    });
    actionsWrap.append(placeBtn, unlockBtn, moveBtn, editBtn);
    foot.append(badgeEl, actionsWrap);

    row.append(head, summaryEl, foot);
    list.append(row);

    const refs: RoomRowRefs = { row, dotEl, badgeEl, placeBtn, unlockBtn, moveBtn, editBtn, footprintEl };
    rowMap.set(room.id, refs);
    return refs;
  }

  function update(rooms: readonly RoomSnapshot[], cash: number): void {
    for (const room of rooms) {
      const refs = getOrCreateRow(room);
      refs.row.dataset.unlocked = String(room.unlocked);
      refs.footprintEl.textContent = room.unlocked
        ? `${room.footprintText} · Door ${room.facing}`
        : `Min ${room.minWidth}×${room.minHeight} · +$${room.tileCost}/tile`;
      refs.footprintEl.dataset.tooltip = room.unlocked
        ? `Size ${room.width}×${room.height} · Door faces ${room.facing} at (${room.doorTile.x},${room.doorTile.y})`
        : `Minimum footprint ${room.minWidth}×${room.minHeight} · +$${room.tileCost} per extra tile`;

      if (!room.unlocked) {
        refs.dotEl.dataset.status = 'locked';
        refs.badgeEl.dataset.tone = 'locked';
        refs.badgeEl.textContent = room.requiresStaff && room.staffRoleLabel
          ? `${currencyFmt.format(room.cost)} · ${room.staffRoleLabel}`
          : currencyFmt.format(room.cost);
        refs.badgeEl.dataset.tooltip = room.requiresStaff && room.staffRoleLabel
          ? `Unlock cost ${currencyFmt.format(room.cost)} · Optional ${room.staffRoleLabel} activates full bonuses`
          : `Unlock cost ${currencyFmt.format(room.cost)} · Self-service room`;
        refs.placeBtn.hidden = false;
        refs.placeBtn.disabled = cash < room.cost;
        refs.placeBtn.textContent = 'Place Room';
        refs.placeBtn.dataset.tooltip = cash < room.cost
          ? `Requires ${currencyFmt.format(room.cost)} cash`
          : `Place ${room.label} anywhere on the floor (+$${room.tileCost}/extra tile)`;
        refs.unlockBtn.hidden = false;
        refs.unlockBtn.disabled = cash < room.cost;
        refs.unlockBtn.textContent = 'Auto';
        refs.unlockBtn.dataset.tooltip = cash < room.cost
          ? `Requires ${currencyFmt.format(room.cost)} cash`
          : `Place ${room.label} at default spot`;
        refs.moveBtn.hidden = true;
        refs.editBtn.hidden = true;
      } else if (!room.requiresStaff) {
        refs.dotEl.dataset.status = 'staffed';
        refs.badgeEl.dataset.tone = 'ok';
        refs.badgeEl.textContent = 'Open · Self-Service';
        refs.badgeEl.dataset.tooltip = 'Self-service room — no staff required';
        refs.placeBtn.hidden = true;
        refs.unlockBtn.hidden = true;
        refs.moveBtn.hidden = false;
        refs.editBtn.hidden = false;
      } else if (room.staffed) {
        refs.dotEl.dataset.status = 'staffed';
        refs.badgeEl.dataset.tone = 'ok';
        refs.badgeEl.textContent = `Staffed (${room.staffCount} ${room.staffRoleLabel ?? 'Staff'})`;
        refs.badgeEl.dataset.tooltip = 'Staffed and active on the current shift';
        refs.placeBtn.hidden = true;
        refs.unlockBtn.hidden = true;
        refs.moveBtn.hidden = false;
        refs.editBtn.hidden = false;
      } else {
        refs.dotEl.dataset.status = 'unstaffed';
        refs.badgeEl.dataset.tone = 'warn';
        refs.badgeEl.textContent = `Unstaffed · Hire ${room.staffRoleLabel ?? 'Support'}`;
        refs.badgeEl.dataset.tooltip = `Hire a ${room.staffRoleLabel ?? 'support staff member'} in Staff → + Hire to activate full room bonuses`;
        refs.placeBtn.hidden = true;
        refs.unlockBtn.hidden = true;
        refs.moveBtn.hidden = false;
        refs.editBtn.hidden = false;
      }
    }
  }

  return { element: root, update };
}
