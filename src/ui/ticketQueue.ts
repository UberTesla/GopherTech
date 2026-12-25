import type { Ticket } from '../sim/types';
import { FAULT_META } from './inspector';

export interface TicketQueueOptions {
  readonly embedded?: boolean;
  readonly onFocusMachine?: (machineId: string) => void;
}

export interface TicketQueueController {
  readonly element: HTMLElement;
  update: (tickets: readonly Ticket[]) => { openCount: number; hasAlert: boolean };
}

interface TicketRowRefs {
  li: HTMLLIElement;
  btn: HTMLButtonElement;
  sevEl: HTMLSpanElement;
  faultEl: HTMLSpanElement;
  metaEl: HTMLSpanElement;
  statusEl: HTMLSpanElement;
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

export function createTicketQueue(options: TicketQueueOptions = {}): TicketQueueController {
  const embedded = Boolean(options.embedded);
  let ticketsExpanded = embedded;
  let lastTicketSignature = '';
  const rowRefs = new Map<string, TicketRowRefs>();

  const ticketArea = createEl('div', 'hud-ticket-area');
  const ticketToggle = createEl('button', 'hud-btn hud-ticket-toggle');
  ticketToggle.type = 'button';
  ticketToggle.setAttribute('aria-expanded', 'false');
  ticketToggle.setAttribute('aria-controls', 'hud-ticket-panel');
  const ticketToggleText = createEl('span', undefined, 'Tickets');
  const ticketBadge = createEl('span', 'hud-ticket-badge', '(0)');
  ticketToggle.append(ticketToggleText, ticketBadge);

  const ticketPanel = createEl('section', embedded ? 'hud-ticket-embedded' : 'hud-ticket-panel');
  ticketPanel.id = 'hud-ticket-panel';
  ticketPanel.setAttribute('aria-label', 'Open tickets');
  ticketPanel.hidden = !embedded;

  const ticketList = createEl('ul', 'hud-ticket-list');
  ticketList.setAttribute('role', 'list');
  const emptyRow = createEl('li', 'hud-ticket-empty', 'No open tickets');
  ticketList.append(emptyRow);
  ticketPanel.append(ticketList);

  ticketToggle.addEventListener('click', () => {
    ticketsExpanded = !ticketsExpanded;
    ticketToggle.setAttribute('aria-expanded', String(ticketsExpanded));
    ticketPanel.hidden = !ticketsExpanded;
  });

  ticketArea.append(ticketToggle, ticketPanel);

  function createRowRefs(ticket: Ticket): TicketRowRefs {
    const li = document.createElement('li');
    const btn = createEl('button', 'hud-ticket-item hud-ticket-btn');
    btn.type = 'button';
    const machineLabel = ticket.machineId.toUpperCase();
    btn.setAttribute('aria-label', `Inspect ${machineLabel}`);
    btn.dataset.tooltip = `Inspect ${machineLabel}`;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      options.onFocusMachine?.(ticket.machineId);
    });

    const sevEl = createEl('span', 'hud-ticket-sev', '');
    const info = createEl('div', 'hud-ticket-info');
    const faultEl = createEl('span', 'hud-ticket-fault', '');
    const metaEl = createEl('span', 'hud-ticket-meta', '');
    info.append(faultEl, metaEl);
    const statusEl = createEl('span', 'hud-ticket-state', '');

    btn.append(sevEl, info, statusEl);
    li.append(btn);
    return { li, btn, sevEl, faultEl, metaEl, statusEl };
  }

  function update(tickets: readonly Ticket[]): { openCount: number; hasAlert: boolean } {
    const open = tickets
      .filter((t) => t.status !== 'RESOLVED')
      .sort((a, b) => {
        const boostDiff = (b.priorityBoost ? 1 : 0) - (a.priorityBoost ? 1 : 0);
        if (boostDiff !== 0) return boostDiff;
        return a.severity !== b.severity ? a.severity - b.severity : a.createdAtSec - b.createdAtSec;
      });

    const hasAlert = open.some((t) => t.severity === 1 || t.priorityBoost || t.needsEscalation);
    ticketBadge.textContent = `(${open.length})`;
    ticketToggle.dataset.alert = String(hasAlert);

    const signature = open
      .map((t) => `${t.id}:${t.machineId}:${t.status}:${t.severity}:${t.priorityBoost ? 1 : 0}:${t.needsEscalation ? 1 : 0}`)
      .join('|');
    if (signature !== lastTicketSignature) {
      lastTicketSignature = signature;
      emptyRow.hidden = open.length > 0;
      const activeIds = new Set<string>();

      for (let i = 0; i < open.length; i += 1) {
        const ticket = open[i];
        activeIds.add(ticket.id);

        let ref = rowRefs.get(ticket.id);
        if (!ref) {
          ref = createRowRefs(ticket);
          rowRefs.set(ticket.id, ref);
        }

        ref.btn.dataset.severity = String(ticket.severity);
        ref.sevEl.textContent = `SEV ${ticket.severity}`;
        ref.faultEl.textContent = FAULT_META[ticket.faultId].label;
        ref.metaEl.textContent = ticket.machineId.toUpperCase();
        const statusText = ticket.needsEscalation
          ? 'STUMPED'
          : ticket.status === 'ASSIGNED'
            ? 'CLAIMED'
            : ticket.priorityBoost
              ? 'PRIORITY'
              : 'OPEN';
        ref.statusEl.textContent = statusText;
        ref.statusEl.dataset.claimed = String(ticket.status === 'ASSIGNED' && !ticket.needsEscalation);

        if (ticketList.children[i] !== ref.li) {
          ticketList.insertBefore(ref.li, ticketList.children[i] ?? null);
        }
      }

      for (const [id, ref] of rowRefs.entries()) {
        if (!activeIds.has(id)) {
          ref.li.remove();
          rowRefs.delete(id);
        }
      }
    }
    return { openCount: open.length, hasAlert };
  }

  update([]);
  return { element: embedded ? ticketPanel : ticketArea, update };
}
