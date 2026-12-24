import type { Ticket } from '../sim/types';
import { FAULT_META } from './inspector';

export interface TicketQueueController {
  readonly element: HTMLElement;
  update: (tickets: readonly Ticket[]) => void;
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

export function createTicketQueue(): TicketQueueController {
  let ticketsExpanded = false;
  let lastTicketSignature = '';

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

  function update(tickets: readonly Ticket[]): void {
    const open = tickets
      .filter((t) => t.status !== 'RESOLVED')
      .sort((a, b) => {
        const boostDiff = (b.priorityBoost ? 1 : 0) - (a.priorityBoost ? 1 : 0);
        if (boostDiff !== 0) return boostDiff;
        return a.severity !== b.severity ? a.severity - b.severity : a.createdAtSec - b.createdAtSec;
      });

    ticketBadge.textContent = `(${open.length})`;
    ticketToggle.dataset.alert = open.some((t) => t.severity === 1 || t.priorityBoost || t.needsEscalation) ? 'true' : 'false';

    const signature = open.map((t) => `${t.id}:${t.status}:${t.priorityBoost ? 1 : 0}:${t.needsEscalation ? 1 : 0}`).join('|');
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
      const statusText = ticket.needsEscalation
        ? 'STUMPED'
        : ticket.status === 'ASSIGNED'
          ? 'CLAIMED'
          : ticket.priorityBoost
            ? 'PRIORITY'
            : 'OPEN';
      const status = createEl('span', 'hud-ticket-state', statusText);
      status.dataset.claimed = String(ticket.status === 'ASSIGNED' && !ticket.needsEscalation);

      item.append(sev, info, status);
      ticketList.append(item);
    }
  }

  update([]);
  return { element: ticketArea, update };
}
