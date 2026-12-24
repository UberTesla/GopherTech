import './tooltip.css';

export const TOOLTIP_CONFIG = {
  delayMs: 200,
  offsetPx: 12,
  marginPx: 8,
} as const;

export interface CanvasHoverInfo {
  readonly title: string;
  readonly detail: string;
  readonly clientX: number;
  readonly clientY: number;
}

export interface TooltipController {
  readonly element: HTMLDivElement;
  showCanvasHover: (info: CanvasHoverInfo) => void;
  hideCanvasHover: () => void;
  destroy: () => void;
}

function isFinePointer(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );
}

export function createTooltipController(mountTarget: HTMLElement = document.body): TooltipController {
  const el = document.createElement('div');
  el.className = 'hud-tooltip';
  el.setAttribute('role', 'tooltip');
  el.hidden = true;

  const titleEl = document.createElement('div');
  titleEl.className = 'hud-tooltip-title';
  const detailEl = document.createElement('div');
  detailEl.className = 'hud-tooltip-detail';
  el.append(titleEl, detailEl);
  mountTarget.append(el);

  let delayTimer: number | undefined;
  let activeDomTarget: HTMLElement | null = null;
  let domTooltipVisible = false;
  let canvasHoverActive = false;

  const clearTimer = (): void => {
    if (delayTimer !== undefined) {
      window.clearTimeout(delayTimer);
      delayTimer = undefined;
    }
  };

  const clampPosition = (clientX: number, clientY: number): void => {
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(TOOLTIP_CONFIG.marginPx, window.innerWidth - rect.width - TOOLTIP_CONFIG.marginPx);
    const maxY = Math.max(TOOLTIP_CONFIG.marginPx, window.innerHeight - rect.height - TOOLTIP_CONFIG.marginPx);
    const rawX = clientX + TOOLTIP_CONFIG.offsetPx;
    const rawY = clientY + TOOLTIP_CONFIG.offsetPx;
    const x = rawX > maxX
      ? Math.max(TOOLTIP_CONFIG.marginPx, clientX - rect.width - TOOLTIP_CONFIG.offsetPx)
      : Math.max(TOOLTIP_CONFIG.marginPx, rawX);
    const y = rawY > maxY
      ? Math.max(TOOLTIP_CONFIG.marginPx, clientY - rect.height - TOOLTIP_CONFIG.offsetPx)
      : Math.max(TOOLTIP_CONFIG.marginPx, rawY);
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
  };

  const showContent = (title: string | undefined, detail: string, clientX: number, clientY: number): void => {
    if (title) {
      titleEl.textContent = title;
      titleEl.hidden = false;
    } else {
      titleEl.textContent = '';
      titleEl.hidden = true;
    }
    detailEl.textContent = detail;
    el.hidden = false;
    clampPosition(clientX, clientY);
  };

  const hideAll = (): void => {
    clearTimer();
    activeDomTarget = null;
    domTooltipVisible = false;
    canvasHoverActive = false;
    el.hidden = true;
  };

  const handlePointerOver = (event: PointerEvent): void => {
    if (!isFinePointer() || event.pointerType !== 'mouse') return;
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tooltip]') : null;
    if (!target || !target.dataset.tooltip) return;
    if (target === activeDomTarget) return;

    clearTimer();
    canvasHoverActive = false;
    domTooltipVisible = false;
    el.hidden = true;
    activeDomTarget = target;
    const x = event.clientX;
    const y = event.clientY;
    delayTimer = window.setTimeout(() => {
      delayTimer = undefined;
      if (activeDomTarget !== target || !target.isConnected) return;
      const text = target.dataset.tooltip;
      if (!text) return;
      domTooltipVisible = true;
      showContent(target.dataset.tooltipTitle, text, x, y);
    }, TOOLTIP_CONFIG.delayMs);
  };

  const handlePointerMove = (event: PointerEvent): void => {
    if (!isFinePointer() || event.pointerType !== 'mouse') return;
    if (domTooltipVisible && activeDomTarget) {
      clampPosition(event.clientX, event.clientY);
    }
  };

  const handlePointerOut = (event: PointerEvent): void => {
    if (!activeDomTarget) return;
    const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (related && activeDomTarget.contains(related)) return;
    clearTimer();
    activeDomTarget = null;
    domTooltipVisible = false;
    if (!canvasHoverActive) el.hidden = true;
  };

  const handlePointerDown = (): void => {
    hideAll();
  };

  document.addEventListener('pointerover', handlePointerOver, { passive: true });
  document.addEventListener('pointermove', handlePointerMove, { passive: true });
  document.addEventListener('pointerout', handlePointerOut, { passive: true });
  document.addEventListener('pointerdown', handlePointerDown, { passive: true });

  function showCanvasHover(info: CanvasHoverInfo): void {
    if (!isFinePointer() || domTooltipVisible || activeDomTarget !== null) return;
    canvasHoverActive = true;
    showContent(info.title, info.detail, info.clientX, info.clientY);
  }

  function hideCanvasHover(): void {
    if (!canvasHoverActive) return;
    canvasHoverActive = false;
    if (!domTooltipVisible) el.hidden = true;
  }

  function destroy(): void {
    hideAll();
    document.removeEventListener('pointerover', handlePointerOver);
    document.removeEventListener('pointermove', handlePointerMove);
    document.removeEventListener('pointerout', handlePointerOut);
    document.removeEventListener('pointerdown', handlePointerDown);
    el.remove();
  }

  return { element: el, showCanvasHover, hideCanvasHover, destroy };
}
