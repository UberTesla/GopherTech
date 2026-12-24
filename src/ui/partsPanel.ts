import './partsPanel.css';
import type { PartOrder, PartStock, PartType } from '../sim/types';
import { PART_TYPES, getPartOrderCost, getPartSalvageValue } from '../sim/world';

export const PART_LABELS: Readonly<Record<PartType, string>> = {
  PRINTER_PAPER: 'TITO Paper',
  BUTTON_PACK: 'Button Pack',
  BILL_VALIDATOR: 'Bill Validator',
  TOUCHSCREEN: 'Touchscreen',
  POWER_SUPPLY: 'Power Supply',
};

export interface PartsPanelCallbacks {
  onOrderPart: (partType: PartType, qty: number, rush: boolean) => void;
  onRecyclePart: (partType: PartType, qty: number) => void;
  onCancelOrder?: (orderId: string) => void;
}

export interface PartsPanelController {
  readonly element: HTMLElement;
  update: (
    inventory: Readonly<Record<PartType, PartStock>>,
    orders: readonly PartOrder[],
  ) => { outCount: number; orderCount: number; coreCount: number };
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

export function createPartsPanel(
  callbacks: PartsPanelCallbacks,
  options: { embedded?: boolean } = {},
): PartsPanelController {
  const embedded = Boolean(options.embedded);
  let expanded = embedded;
  let lastOrderSig = '';

  const area = createEl('div', 'hud-parts-area');
  const toggle = createEl('button', 'hud-btn hud-parts-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'hud-parts-panel');
  const toggleText = createEl('span', undefined, 'Parts');
  const badge = createEl('span', 'hud-parts-badge', '');
  toggle.append(toggleText, badge);

  const panel = createEl('section', embedded ? 'hud-parts-embedded' : 'hud-parts-panel');
  panel.id = 'hud-parts-panel';
  panel.setAttribute('aria-label', 'Parts Cage inventory');
  panel.hidden = !embedded;
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());

  toggle.addEventListener('click', () => {
    expanded = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    panel.hidden = !expanded;
  });

  const list = createEl('ul', 'hud-parts-list');
  list.setAttribute('role', 'list');

  const rowRefs = new Map<
    PartType,
    { row: HTMLLIElement; counts: HTMLSpanElement; recycleBtn: HTMLButtonElement; broken: number }
  >();

  for (const part of PART_TYPES) {
    const isPaper = part === 'PRINTER_PAPER';
    const row = createEl('li', 'hud-parts-row');
    const head = createEl('div', 'hud-parts-row-head');
    const name = createEl('span', 'hud-parts-name', PART_LABELS[part]);
    const counts = createEl('span', 'hud-parts-counts', '0 good');
    head.append(name, counts);

    const actions = createEl('div', 'hud-parts-actions');
    const stdCost = getPartOrderCost(part, 1, false);
    const rushCost = getPartOrderCost(part, 1, true);
    const salvage = getPartSalvageValue(part);

    const orderBtn = createEl('button', 'hud-btn hud-parts-btn', `Order $${stdCost}`);
    orderBtn.type = 'button';
    orderBtn.addEventListener('click', () => callbacks.onOrderPart(part, 1, false));

    const rushBtn = createEl('button', 'hud-btn hud-parts-btn hud-parts-rush', `Rush $${rushCost}`);
    rushBtn.type = 'button';
    rushBtn.addEventListener('click', () => callbacks.onOrderPart(part, 1, true));

    const recycleBtn = createEl(
      'button',
      'hud-btn hud-parts-btn hud-parts-recycle',
      isPaper ? '—' : `Sell +$${salvage}`,
    );
    recycleBtn.type = 'button';
    recycleBtn.setAttribute('aria-disabled', 'true');
    const ref = { row, counts, recycleBtn, broken: 0 };
    if (!isPaper) {
      recycleBtn.addEventListener('click', () => {
        if (ref.broken <= 0) return;
        callbacks.onRecyclePart(part, 1);
      });
    }

    actions.append(orderBtn, rushBtn, recycleBtn);
    row.append(head, actions);
    list.append(row);
    rowRefs.set(part, ref);
  }

  const ordersBox = createEl('div', 'hud-parts-orders');
  ordersBox.hidden = true;
  const ordersTitle = createEl('p', 'hud-parts-orders-title', 'Incoming Shipments');
  const orderList = createEl('ul', 'hud-parts-order-list');
  orderList.setAttribute('role', 'list');
  ordersBox.append(ordersTitle, orderList);

  panel.append(list, ordersBox);
  area.append(toggle, panel);

  function update(
    inventory: Readonly<Record<PartType, PartStock>>,
    orders: readonly PartOrder[],
  ): { outCount: number; orderCount: number; coreCount: number } {
    let outCount = 0;
    let coreCount = 0;

    for (const part of PART_TYPES) {
      const ref = rowRefs.get(part)!;
      const stock = inventory[part];
      const isPaper = part === 'PRINTER_PAPER';
      if (stock.good === 0) outCount += 1;
      coreCount += stock.broken;
      ref.broken = stock.broken;
      ref.row.dataset.low = String(stock.good === 0);
      ref.counts.textContent = isPaper
        ? `${stock.good} good`
        : `${stock.good} good · ${stock.broken} core`;
      ref.recycleBtn.setAttribute('aria-disabled', String(isPaper || stock.broken <= 0));
    }

    toggle.dataset.alert = String(outCount > 0);
    badge.textContent = outCount > 0
      ? `(${outCount} out)`
      : orders.length > 0
        ? `(${orders.length} en route)`
        : coreCount > 0
          ? `(${coreCount} core)`
          : '';

    ordersBox.hidden = orders.length === 0;
    const sig = orders.map((o) => `${o.id}:${Math.ceil(o.etaSec)}`).join('|');
    if (sig !== lastOrderSig) {
      lastOrderSig = sig;
      orderList.replaceChildren();
      for (const o of orders) {
        const item = createEl('li', 'hud-parts-order-item');
        const meta = createEl('span', 'hud-parts-order-meta');
        const eta = createEl('span', undefined, `${Math.ceil(o.etaSec)}s`);
        const cancelBtn = createEl('button', 'hud-btn hud-parts-cancel', '✕');
        cancelBtn.type = 'button';
        cancelBtn.setAttribute('aria-label', 'Cancel order');
        cancelBtn.title = 'Cancel order';
        cancelBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          callbacks.onCancelOrder?.(o.id);
        });
        meta.append(eta, cancelBtn);
        item.append(
          createEl('span', undefined, `+${o.qty} ${PART_LABELS[o.partType]}${o.rush ? ' (RUSH)' : ''}`),
          meta,
        );
        orderList.append(item);
      }
    }
    return { outCount, orderCount: orders.length, coreCount };
  }

  return { element: embedded ? panel : area, update };
}
