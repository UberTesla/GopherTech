import './timerRing.css';

export type TimerRingTone = 'accent' | 'warn' | 'ok' | 'gold' | 'purple';

export interface TimerRingOptions {
  size?: number;
  showText?: boolean;
  tone?: TimerRingTone;
  ariaLabel?: string;
}

export interface TimerRingController {
  readonly element: HTMLSpanElement;
  update: (remainingSec: number, totalSec: number, tone?: TimerRingTone) => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const OUTER_R = 15;
const OUTER_CIRC = 2 * Math.PI * OUTER_R;
const PIE_R = 7.5;
const PIE_CIRC = 2 * Math.PI * PIE_R;

function createSvgEl<K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG_NS, tag);
}

export function createTimerRing(options: TimerRingOptions = {}): TimerRingController {
  const showText = Boolean(options.showText);
  const size = options.size ?? (showText ? 34 : 18);
  const root = document.createElement('span');
  root.className = 'hud-timer-ring';
  root.dataset.tone = options.tone ?? 'accent';
  root.style.inlineSize = `${size}px`;
  root.style.blockSize = `${size}px`;
  if (options.ariaLabel) {
    root.setAttribute('aria-label', options.ariaLabel);
    root.setAttribute('role', 'img');
  } else {
    root.setAttribute('aria-hidden', 'true');
  }

  const svg = createSvgEl('svg');
  svg.setAttribute('class', 'hud-timer-ring-svg');
  svg.setAttribute('viewBox', '0 0 36 36');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));

  const track = createSvgEl('circle');
  track.setAttribute('class', 'hud-timer-ring-track');
  track.setAttribute('cx', '18');
  track.setAttribute('cy', '18');
  track.setAttribute('r', String(OUTER_R));

  const pie = createSvgEl('circle');
  pie.setAttribute('class', 'hud-timer-ring-pie');
  pie.setAttribute('cx', '18');
  pie.setAttribute('cy', '18');
  pie.setAttribute('r', String(PIE_R));
  pie.setAttribute('stroke-dasharray', String(PIE_CIRC));
  pie.setAttribute('stroke-dashoffset', '0');

  const arc = createSvgEl('circle');
  arc.setAttribute('class', 'hud-timer-ring-arc');
  arc.setAttribute('cx', '18');
  arc.setAttribute('cy', '18');
  arc.setAttribute('r', String(OUTER_R));
  arc.setAttribute('stroke-dasharray', String(OUTER_CIRC));
  arc.setAttribute('stroke-dashoffset', '0');

  svg.append(track, pie, arc);
  root.append(svg);

  let textEl: HTMLSpanElement | null = null;
  if (showText) {
    textEl = document.createElement('span');
    textEl.className = 'hud-timer-ring-text';
    textEl.textContent = '0s';
    root.append(textEl);
  }

  function update(remainingSec: number, totalSec: number, tone?: TimerRingTone): void {
    const safeRemaining = Math.max(0, remainingSec);
    const ratio = totalSec > 0 ? Math.max(0, Math.min(1, safeRemaining / totalSec)) : 0;
    const inv = 1 - ratio;
    pie.setAttribute('stroke-dashoffset', (PIE_CIRC * inv).toFixed(2));
    arc.setAttribute('stroke-dashoffset', (OUTER_CIRC * inv).toFixed(2));
    if (tone !== undefined) root.dataset.tone = tone;
    if (textEl) textEl.textContent = `${Math.ceil(safeRemaining)}s`;
  }

  return { element: root, update };
}
