import './hudMenus.css';

export interface DrawerController {
  readonly id: string;
  readonly element: HTMLElement;
  readonly body: HTMLDivElement;
  readonly open: () => void;
  readonly close: () => void;
  readonly isOpen: () => boolean;
  readonly bindTrigger: (btn: HTMLButtonElement) => void;
}

const SUPPORTS_POPOVER =
  typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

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

export class DrawerManager {
  private readonly drawers: DrawerController[] = [];
  private readonly handleDocPointerDown = (e: PointerEvent): void => {
    if (SUPPORTS_POPOVER) return;
    const target = e.target as Node | null;
    for (const d of this.drawers) {
      if (d.isOpen() && target && !d.element.contains(target)) {
        d.close();
      }
    }
  };
  private readonly handleDocKeyDown = (e: KeyboardEvent): void => {
    if (SUPPORTS_POPOVER || e.key !== 'Escape') return;
    this.closeAll();
  };

  constructor() {
    if (!SUPPORTS_POPOVER) {
      document.addEventListener('pointerdown', this.handleDocPointerDown);
      document.addEventListener('keydown', this.handleDocKeyDown);
    }
  }

  public createDrawer(id: string, title: string): DrawerController {
    const el = createEl('section', 'hud-drawer');
    el.id = id;
    el.setAttribute('aria-label', title);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

    if (SUPPORTS_POPOVER) {
      el.setAttribute('popover', 'auto');
    } else {
      el.hidden = true;
    }

    const head = createEl('div', 'hud-drawer-head');
    const heading = createEl('h2', 'hud-drawer-title', title);
    const closeBtn = createEl('button', 'hud-drawer-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', `Close ${title}`);
    head.append(heading, closeBtn);

    const body = createEl('div', 'hud-drawer-body');
    el.append(head, body);

    const isOpen = (): boolean =>
      SUPPORTS_POPOVER ? el.matches(':popover-open') : el.classList.contains('is-open');

    const close = (): void => {
      if (SUPPORTS_POPOVER) {
        if (el.matches(':popover-open')) (el as HTMLElement & { hidePopover: () => void }).hidePopover();
      } else {
        el.classList.remove('is-open');
        el.hidden = true;
      }
    };

    const open = (): void => {
      if (!SUPPORTS_POPOVER) this.closeAll();
      if (SUPPORTS_POPOVER) {
        if (!el.matches(':popover-open')) (el as HTMLElement & { showPopover: () => void }).showPopover();
      } else {
        el.hidden = false;
        el.classList.add('is-open');
      }
    };

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
    });

    const bindTrigger = (btn: HTMLButtonElement): void => {
      if (SUPPORTS_POPOVER) {
        btn.setAttribute('popovertarget', id);
        btn.setAttribute('popovertargetaction', 'toggle');
      } else {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (isOpen()) close();
          else open();
        });
      }
    };

    const controller: DrawerController = { id, element: el, body, open, close, isOpen, bindTrigger };
    this.drawers.push(controller);
    return controller;
  }

  public closeAll(): void {
    for (const d of this.drawers) d.close();
  }

  public destroy(): void {
    this.closeAll();
    if (!SUPPORTS_POPOVER) {
      document.removeEventListener('pointerdown', this.handleDocPointerDown);
      document.removeEventListener('keydown', this.handleDocKeyDown);
    }
    for (const d of this.drawers) d.element.remove();
    this.drawers.length = 0;
  }
}
