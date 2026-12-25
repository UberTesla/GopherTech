import './roomsPanel.css';
import type { RoomSnapshot } from '../sim/rooms';
import type { CasinoRoomId } from '../sim/types';

export interface RoomsPanelCallbacks {
  onUnlockRoom: (roomId: CasinoRoomId) => void;
}

export interface RoomsPanelController {
  readonly element: HTMLElement;
  update: (rooms: readonly RoomSnapshot[], cash: number) => void;
}

interface RoomRowRefs {
  row: HTMLLIElement;
  dotEl: HTMLSpanElement;
  badgeEl: HTMLSpanElement;
  unlockBtn: HTMLButtonElement;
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
    const unlockBtn = createEl('button', 'hud-btn hud-room-unlock-btn', `Unlock (${currencyFmt.format(room.cost)})`);
    unlockBtn.type = 'button';
    unlockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onUnlockRoom(room.id);
    });
    foot.append(badgeEl, unlockBtn);

    row.append(head, summaryEl, foot);
    list.append(row);

    const refs: RoomRowRefs = { row, dotEl, badgeEl, unlockBtn, footprintEl };
    rowMap.set(room.id, refs);
    return refs;
  }

  function update(rooms: readonly RoomSnapshot[], cash: number): void {
    for (const room of rooms) {
      const refs = getOrCreateRow(room);
      refs.row.dataset.unlocked = String(room.unlocked);
      refs.footprintEl.textContent = room.footprintText;

      if (!room.unlocked) {
        refs.dotEl.dataset.status = 'locked';
        refs.badgeEl.dataset.tone = 'locked';
        refs.badgeEl.textContent = room.requiresStaff && room.staffRoleLabel
          ? `Locked · Needs ${room.staffRoleLabel}`
          : 'Locked';
        refs.unlockBtn.hidden = false;
        refs.unlockBtn.disabled = cash < room.cost;
        refs.unlockBtn.textContent = `Unlock (${currencyFmt.format(room.cost)})`;
        refs.unlockBtn.dataset.tooltip = cash < room.cost
          ? `Requires ${currencyFmt.format(room.cost)} cash`
          : `Unlock ${room.label} on the floor`;
      } else if (!room.requiresStaff) {
        refs.dotEl.dataset.status = 'staffed';
        refs.badgeEl.dataset.tone = 'ok';
        refs.badgeEl.textContent = 'Open · Self-Service';
        refs.unlockBtn.hidden = true;
      } else if (room.staffed) {
        refs.dotEl.dataset.status = 'staffed';
        refs.badgeEl.dataset.tone = 'ok';
        refs.badgeEl.textContent = `Staffed (${room.staffCount} ${room.staffRoleLabel ?? 'Staff'})`;
        refs.unlockBtn.hidden = true;
      } else {
        refs.dotEl.dataset.status = 'unstaffed';
        refs.badgeEl.dataset.tone = 'warn';
        refs.badgeEl.textContent = `Unstaffed · Hire ${room.staffRoleLabel ?? 'Support'}`;
        refs.unlockBtn.hidden = true;
      }
    }
  }

  return { element: root, update };
}
