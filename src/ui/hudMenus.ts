import './hudMenus.css';

export interface DrawerController {
  readonly id: string;
  readonly element: HTMLElement;
  readonly body: HTMLDivElement;
  readonly open: () => void;
  readonly close: () => void;
  readonly isOpen: () => boolean;
  readonly bindTrigger: (btn: HTMLButtonElement) => void;
  readonly onOpenChange?: (cb: (open: boolean) => void) => () => void;
}

const SUPPORTS_POPOVER =
  typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

const UI_KEEP_OPEN_SELECTOR = '.hud-overlay, .hud-drawer, .hud-diag-modal, .hud-tooltip, dialog';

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
    if (!this.drawers.some((d) => d.isOpen())) return;
    if (e.target instanceof Element && e.target.closest(UI_KEEP_OPEN_SELECTOR) !== null) return;
    this.closeAll();
  };
  private readonly handleDocKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return;
    this.closeAll();
  };

  constructor() {
    document.addEventListener('pointerdown', this.handleDocPointerDown);
    document.addEventListener('keydown', this.handleDocKeyDown);
  }

  public createDrawer(id: string, title: string): DrawerController {
    const el = createEl('section', 'hud-drawer');
    el.id = id;
    el.setAttribute('aria-label', title);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

    if (SUPPORTS_POPOVER) {
      el.setAttribute('popover', 'manual');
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

    const triggers: HTMLButtonElement[] = [];
    const openListeners = new Set<(open: boolean) => void>();
    const syncTriggers = (expanded: boolean): void => {
      for (const btn of triggers) {
        btn.setAttribute('aria-expanded', String(expanded));
      }
    };
    const notifyOpenChange = (open: boolean): void => {
      for (const cb of openListeners) {
        try {
          cb(open);
        } catch {
          // Ignore listener errors.
        }
      }
    };

    const isOpen = (): boolean =>
      SUPPORTS_POPOVER ? el.matches(':popover-open') : el.classList.contains('is-open');

    const close = (): void => {
      const wasOpen = isOpen();
      if (SUPPORTS_POPOVER) {
        if (wasOpen) {
          (el as HTMLElement & { hidePopover: () => void }).hidePopover();
        }
      } else {
        el.classList.remove('is-open');
        el.hidden = true;
      }
      syncTriggers(false);
      if (wasOpen) notifyOpenChange(false);
    };

    const controller: DrawerController = {
      id,
      element: el,
      body,
      open: () => {
        const wasOpen = isOpen();
        this.closeAll(controller);
        if (SUPPORTS_POPOVER) {
          if (!wasOpen) {
            (el as HTMLElement & { showPopover: () => void }).showPopover();
          }
        } else {
          el.hidden = false;
          el.classList.add('is-open');
        }
        syncTriggers(true);
        if (!wasOpen) notifyOpenChange(true);
      },
      close,
      isOpen,
      bindTrigger: (btn: HTMLButtonElement): void => {
        btn.setAttribute('aria-controls', id);
        btn.setAttribute('aria-expanded', String(isOpen()));
        triggers.push(btn);
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (isOpen()) close();
          else controller.open();
        });
      },
      onOpenChange: (cb: (open: boolean) => void): (() => void) => {
        openListeners.add(cb);
        return () => {
          openListeners.delete(cb);
        };
      },
    };

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
    });

    this.drawers.push(controller);
    return controller;
  }

  public closeAll(except?: DrawerController): void {
    for (const d of this.drawers) {
      if (d !== except) d.close();
    }
  }

  public destroy(): void {
    this.closeAll();
    document.removeEventListener('pointerdown', this.handleDocPointerDown);
    document.removeEventListener('keydown', this.handleDocKeyDown);
    for (const d of this.drawers) d.element.remove();
    this.drawers.length = 0;
  }
}
