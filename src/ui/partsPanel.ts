import './partsPanel.css';
import type { PartOrder, PartStock, PartType } from '../sim/types';
import {
  AUTO_RESTOCK_TUNING,
  DEFAULT_PART_PAR_LEVELS,
  PARTS_TUNING,
  PART_TYPES,
  getPartOrderCost,
  getPartSalvageValue,
} from '../sim/world';
import { createTimerRing } from './timerRing';
import type { TimerRingController } from './timerRing';

export const PART_LABELS: Readonly<Record<PartType, string>> = {
  PRINTER_PAPER: 'TITO Paper',
  BUTTON_PACK: 'Button Pack',
  BILL_VALIDATOR: 'Bill Validator',
  TOUCHSCREEN: 'Touchscreen',
  POWER_SUPPLY: 'Power Supply',
};

export interface PartsRestockSnapshot {
  readonly enabled: boolean;
  readonly parLevels: Readonly<Record<PartType, number>>;
  readonly hasBenchTech: boolean;
}

export interface PartsPanelCallbacks {
  onOrderPart: (partType: PartType, qty: number, rush: boolean) => void;
  onRecyclePart: (partType: PartType, qty: number) => void;
  onCancelOrder?: (orderId: string) => void;
  onMoveCage?: () => void;
  onStoreCage?: () => void;
  onToggleAutoRestock?: (enabled: boolean) => void;
  onSetPartParLevel?: (partType: PartType, par: number) => void;
}

export interface PartsPanelController {
  readonly element: HTMLElement;
  update: (
    inventory: Readonly<Record<PartType, PartStock>>,
    orders: readonly PartOrder[],
    cageCountOnFloor?: number,
    restock?: PartsRestockSnapshot,
    priceMultiplier?: number,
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

interface OrderRowRefs {
  item: HTMLLIElement;
  ring: TimerRingController;
  nameEl: HTMLSpanElement;
  qtyEl: HTMLSpanElement;
  tierEl: HTMLSpanElement;
}

const ORDER_MULTIPLIERS = [1, 10, 100] as const;

export function createPartsPanel(
  callbacks: PartsPanelCallbacks,
  options: { embedded?: boolean } = {},
): PartsPanelController {
  const embedded = Boolean(options.embedded);
  let expanded = embedded;
  let selectedQty: (typeof ORDER_MULTIPLIERS)[number] = 1;
  let currentPriceMult = 1;
  const orderRows = new Map<string, OrderRowRefs>();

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

  const qtyBar = createEl('div', 'hud-parts-qty-bar');
  qtyBar.append(createEl('span', 'hud-parts-qty-label', 'Order Qty'));
  const qtyGroup = createEl('div', 'hud-parts-qty-group');
  qtyGroup.setAttribute('role', 'group');
  qtyGroup.setAttribute('aria-label', 'Order quantity multiplier');
  const qtyButtons = new Map<number, HTMLButtonElement>();

  const list = createEl('ul', 'hud-parts-list');
  list.setAttribute('role', 'list');

  let restockEnabled = false;
  const currentParLevels: Record<PartType, number> = { ...DEFAULT_PART_PAR_LEVELS };

  const restockBar = createEl('div', 'hud-parts-restock-bar');
  const restockLabel = createEl('span', 'hud-parts-qty-label', 'Auto-Restock');
  const restockToggle = createEl('button', 'hud-btn hud-parts-restock-btn', 'OFF');
  restockToggle.type = 'button';
  restockToggle.setAttribute('aria-pressed', 'false');
  restockToggle.dataset.tooltip = 'Bench Tech places Standard orders when stock drops below Par';
  restockToggle.addEventListener('click', () => {
    callbacks.onToggleAutoRestock?.(!restockEnabled);
  });
  restockBar.append(restockLabel, restockToggle);

  const rowRefs = new Map<
    PartType,
    {
      row: HTMLLIElement;
      counts: HTMLSpanElement;
      parVal: HTMLSpanElement;
      parDownBtn: HTMLButtonElement;
      parUpBtn: HTMLButtonElement;
      orderBtn: HTMLButtonElement;
      rushBtn: HTMLButtonElement;
      recycleBtn: HTMLButtonElement;
      broken: number;
    }
  >();

  const syncOrderButtonLabels = (): void => {
    for (const [m, btn] of qtyButtons.entries()) {
      btn.setAttribute('aria-pressed', String(m === selectedQty));
    }
    for (const part of PART_TYPES) {
      const ref = rowRefs.get(part);
      if (!ref) continue;
      const surgeTag = currentPriceMult > 1 ? ' !' : '';
      ref.orderBtn.textContent = `Order $${getPartOrderCost(part, selectedQty, false, currentPriceMult).toLocaleString()}${surgeTag}`;
      ref.rushBtn.textContent = `Rush $${getPartOrderCost(part, selectedQty, true, currentPriceMult).toLocaleString()}${surgeTag}`;
      if (currentPriceMult > 1) {
        const tip = `Parts Surge active (${currentPriceMult.toFixed(1)}× vendor pricing)`;
        ref.orderBtn.dataset.tooltip = tip;
        ref.rushBtn.dataset.tooltip = tip;
      } else {
        delete ref.orderBtn.dataset.tooltip;
        delete ref.rushBtn.dataset.tooltip;
      }
    }
  };

  for (const mult of ORDER_MULTIPLIERS) {
    const btn = createEl('button', 'hud-btn hud-parts-qty-btn', `×${mult}`);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(mult === selectedQty));
    btn.addEventListener('click', () => {
      selectedQty = mult;
      syncOrderButtonLabels();
    });
    qtyButtons.set(mult, btn);
    qtyGroup.append(btn);
  }
  qtyBar.append(qtyGroup);

  for (const part of PART_TYPES) {
    const isPaper = part === 'PRINTER_PAPER';
    const row = createEl('li', 'hud-parts-row');
    const head = createEl('div', 'hud-parts-row-head');
    const name = createEl('span', 'hud-parts-name', PART_LABELS[part]);
    const counts = createEl('span', 'hud-parts-counts', '0 good');
    head.append(name, counts);

    const parWrap = createEl('div', 'hud-parts-par-row');
    parWrap.append(createEl('span', 'hud-parts-par-label', 'Par'));
    const parDownBtn = createEl('button', 'hud-btn hud-parts-par-btn', '−');
    parDownBtn.type = 'button';
    parDownBtn.setAttribute('aria-label', `Decrease ${PART_LABELS[part]} par level`);
    const parVal = createEl('span', 'hud-parts-par-val', String(currentParLevels[part]));
    const parUpBtn = createEl('button', 'hud-btn hud-parts-par-btn', '+');
    parUpBtn.type = 'button';
    parUpBtn.setAttribute('aria-label', `Increase ${PART_LABELS[part]} par level`);
    parDownBtn.addEventListener('click', () => {
      const next = Math.max(AUTO_RESTOCK_TUNING.minParLevel, currentParLevels[part] - 1);
      callbacks.onSetPartParLevel?.(part, next);
    });
    parUpBtn.addEventListener('click', () => {
      const next = Math.min(AUTO_RESTOCK_TUNING.maxParLevel, currentParLevels[part] + 1);
      callbacks.onSetPartParLevel?.(part, next);
    });
    parWrap.append(parDownBtn, parVal, parUpBtn);

    const actions = createEl('div', 'hud-parts-actions');
    const salvage = getPartSalvageValue(part);

    const orderBtn = createEl('button', 'hud-btn hud-parts-btn', `Order $${getPartOrderCost(part, selectedQty, false).toLocaleString()}`);
    orderBtn.type = 'button';
    orderBtn.addEventListener('click', () => callbacks.onOrderPart(part, selectedQty, false));

    const rushBtn = createEl('button', 'hud-btn hud-parts-btn hud-parts-rush', `Rush $${getPartOrderCost(part, selectedQty, true).toLocaleString()}`);
    rushBtn.type = 'button';
    rushBtn.addEventListener('click', () => callbacks.onOrderPart(part, selectedQty, true));

    const recycleBtn = createEl(
      'button',
      'hud-btn hud-parts-btn hud-parts-recycle',
      isPaper ? '—' : `Sell +$${salvage}`,
    );
    recycleBtn.type = 'button';
    recycleBtn.setAttribute('aria-disabled', 'true');
    const ref = { row, counts, parVal, parDownBtn, parUpBtn, orderBtn, rushBtn, recycleBtn, broken: 0 };
    if (!isPaper) {
      recycleBtn.addEventListener('click', () => {
        if (ref.broken <= 0) return;
        callbacks.onRecyclePart(part, 1);
      });
    }

    actions.append(orderBtn, rushBtn, recycleBtn);
    row.append(head, parWrap, actions);
    list.append(row);
    rowRefs.set(part, ref);
  }

  const ordersBox = createEl('div', 'hud-parts-orders');
  ordersBox.hidden = true;
  const ordersHead = createEl('div', 'hud-parts-orders-head');
  const ordersTitle = createEl('p', 'hud-parts-orders-title', 'Incoming Shipments');
  const ordersCount = createEl('span', 'hud-parts-orders-count', '0 active');
  ordersHead.append(ordersTitle, ordersCount);
  const orderList = createEl('ul', 'hud-parts-order-list');
  orderList.setAttribute('role', 'list');
  ordersBox.append(ordersHead, orderList);

  let currentCageCount = 1;
  const cageActions = createEl('div', 'hud-parts-cage-actions');
  const moveCageBtn = createEl('button', 'hud-btn hud-parts-btn hud-parts-cage-move', 'Move Cage');
  const storeCageBtn = createEl('button', 'hud-btn hud-parts-btn hud-parts-cage-store', 'Stash in Backroom');
  moveCageBtn.type = storeCageBtn.type = 'button';
  moveCageBtn.addEventListener('click', () => {
    if (currentCageCount <= 0) return;
    callbacks.onMoveCage?.();
  });
  storeCageBtn.addEventListener('click', () => {
    if (currentCageCount <= 0) return;
    callbacks.onStoreCage?.();
  });
  cageActions.append(moveCageBtn, storeCageBtn);

  panel.append(qtyBar, restockBar, list, ordersBox, cageActions);
  area.append(toggle, panel);

  function update(
    inventory: Readonly<Record<PartType, PartStock>>,
    orders: readonly PartOrder[],
    cageCountOnFloor = 1,
    restock?: PartsRestockSnapshot,
    priceMultiplier = 1,
  ): { outCount: number; orderCount: number; coreCount: number } {
    if (priceMultiplier !== currentPriceMult) {
      currentPriceMult = priceMultiplier;
      syncOrderButtonLabels();
    }
    if (restock) {
      restockEnabled = restock.enabled;
      restockToggle.textContent = restock.enabled ? 'ON' : 'OFF';
      restockToggle.setAttribute('aria-pressed', String(restock.enabled));
      restockToggle.dataset.tooltip = restock.hasBenchTech
        ? 'Bench Tech places Standard orders when stock drops below Par'
        : 'Requires an active Bench Tech with Auto-Orders enabled';
      for (const part of PART_TYPES) {
        currentParLevels[part] = restock.parLevels[part] ?? DEFAULT_PART_PAR_LEVELS[part];
      }
    }
    currentCageCount = cageCountOnFloor;
    const noCage = cageCountOnFloor <= 0;
    moveCageBtn.setAttribute('aria-disabled', String(noCage));
    storeCageBtn.setAttribute('aria-disabled', String(noCage));
    if (noCage) {
      moveCageBtn.dataset.tooltip = 'No Parts Cage on floor — place one from Build';
      storeCageBtn.dataset.tooltip = 'No Parts Cage on floor — place one from Build';
    } else {
      delete moveCageBtn.dataset.tooltip;
      delete storeCageBtn.dataset.tooltip;
    }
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
      ref.parVal.textContent = String(currentParLevels[part]);
      ref.parDownBtn.setAttribute('aria-disabled', String(currentParLevels[part] <= AUTO_RESTOCK_TUNING.minParLevel));
      ref.parUpBtn.setAttribute('aria-disabled', String(currentParLevels[part] >= AUTO_RESTOCK_TUNING.maxParLevel));
      ref.counts.textContent = isPaper
        ? `${stock.good} good`
        : `${stock.good} good · ${stock.broken} core`;
      ref.recycleBtn.setAttribute('aria-disabled', String(isPaper || stock.broken <= 0));
      if (isPaper) ref.recycleBtn.dataset.tooltip = 'Thermal paper is consumable and cannot be recycled';
      else if (stock.broken <= 0) ref.recycleBtn.dataset.tooltip = 'No broken cores in Parts Cage to sell';
      else delete ref.recycleBtn.dataset.tooltip;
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
    ordersCount.textContent = `${orders.length} active`;

    const sortedOrders = [...orders].sort(
      (a, b) => a.etaSec - b.etaSec || a.id.localeCompare(b.id),
    );
    const activeIds = new Set<string>();

    for (let i = 0; i < sortedOrders.length; i += 1) {
      const o = sortedOrders[i];
      activeIds.add(o.id);
      const totalSec =
        o.totalEtaSec && o.totalEtaSec > 0
          ? o.totalEtaSec
          : o.rush
            ? PARTS_TUNING.rushEtaSec
            : PARTS_TUNING.standardEtaSec;
      const tone = o.rush ? 'warn' : 'accent';

      let ref = orderRows.get(o.id);
      if (!ref) {
        const item = createEl('li', 'hud-parts-order-item');
        item.dataset.rush = String(o.rush);

        const ring = createTimerRing({
          size: 36,
          showText: true,
          tone,
          ariaLabel: `${PART_LABELS[o.partType]} ETA`,
        });

        const info = createEl('div', 'hud-parts-order-info');
        const mainLine = createEl('div', 'hud-parts-order-main');
        const nameEl = createEl('span', 'hud-parts-order-name', PART_LABELS[o.partType]);
        const qtyEl = createEl('span', 'hud-parts-order-qty', `×${o.qty}`);
        mainLine.append(nameEl, qtyEl);

        const subLine = createEl('div', 'hud-parts-order-sub');
        const tierEl = createEl('span', 'hud-parts-tier-pill', o.rush ? 'RUSH' : 'STD');
        tierEl.dataset.rush = String(o.rush);
        const routeEl = createEl('span', 'hud-parts-order-route', 'En route');
        subLine.append(tierEl, routeEl);
        info.append(mainLine, subLine);

        const cancelBtn = createEl('button', 'hud-btn hud-parts-cancel', '✕');
        cancelBtn.type = 'button';
        cancelBtn.setAttribute('aria-label', `Cancel ${PART_LABELS[o.partType]} order`);
        cancelBtn.title = 'Cancel order & refund';
        cancelBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          callbacks.onCancelOrder?.(o.id);
        });

        item.append(ring.element, info, cancelBtn);
        ref = { item, ring, nameEl, qtyEl, tierEl };
        orderRows.set(o.id, ref);
      }

      ref.item.dataset.rush = String(o.rush);
      ref.nameEl.textContent = PART_LABELS[o.partType];
      ref.qtyEl.textContent = `×${o.qty}`;
      ref.tierEl.textContent = o.rush ? 'RUSH' : 'STD';
      ref.tierEl.dataset.rush = String(o.rush);
      ref.ring.update(o.etaSec, totalSec, tone);

      if (orderList.children[i] !== ref.item) {
        orderList.insertBefore(ref.item, orderList.children[i] ?? null);
      }
    }

    for (const [id, ref] of orderRows.entries()) {
      if (!activeIds.has(id)) {
        ref.item.remove();
        orderRows.delete(id);
      }
    }
    return { outCount, orderCount: orders.length, coreCount };
  }

  return { element: embedded ? panel : area, update };
}
