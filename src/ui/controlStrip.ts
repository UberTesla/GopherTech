import type { ProjectionMode } from '../render/iso';
import type { ViewMode } from '../render/isoDraw';
import type { SimSpeed } from '../sim/types';

export interface ControlStripCallbacks {
  onSetSpeed: (speed: SimSpeed) => void;
  onSetViewMode?: (mode: ViewMode) => void;
  onCycleViewMode?: () => ViewMode;
  onToggleProjection?: () => ProjectionMode;
  onRecenterCamera?: () => void;
  onToggleAudio?: (muted: boolean) => void;
  onSave?: () => boolean;
  onReset?: () => void;
  onBeforeReset?: () => void;
  onToggleSettings?: () => void;
  onToggleDebug?: () => void;
  onAnnounce: (message: string) => void;
  initialSpeed: SimSpeed;
  initialViewMode: ViewMode;
  initialProjection: ProjectionMode;
  initialAudioMuted?: boolean;
  allowHighSpeeds?: boolean;
}

export interface ControlStripController {
  readonly element: HTMLElement;
  setSpeedDisplay: (speed: SimSpeed) => void;
  setViewModeDisplay: (mode: ViewMode) => void;
  setProjectionDisplay: (mode: ProjectionMode) => void;
  setAudioMutedDisplay: (muted: boolean) => void;
  destroy: () => void;
}

const SFX_MUTED_KEY = 'slot-tech-sim-sfx-muted';
const SAVE_FLASH_MS = 1600;
const RESET_CONFIRM_MS = 3500;

const SPEED_OPTIONS: readonly { value: SimSpeed; text: string; label: string }[] = [
  { value: 0, text: '⏸', label: 'Pause simulation' },
  { value: 1, text: '1x', label: 'Normal speed (1x)' },
  { value: 2, text: '2x', label: 'Fast speed (2x)' },
  { value: 3, text: '3x', label: 'Fastest speed (3x)' },
];

const VIEW_SHORT: Readonly<Record<ViewMode, string>> = {
  solid: 'Sol',
  xray: 'X-R',
  outline: 'Out',
};

const VIEW_FULL: Readonly<Record<ViewMode, string>> = {
  solid: 'Solid',
  xray: 'X-Ray',
  outline: 'Outline',
};

function loadSfxMuted(): boolean {
  try { return globalThis.localStorage?.getItem(SFX_MUTED_KEY) === 'true'; } catch { return false; }
}

function makeBtn(text: string, ariaLabel: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'hud-btn hud-strip-btn';
  btn.textContent = text;
  btn.setAttribute('aria-label', ariaLabel);
  btn.dataset.tooltip = ariaLabel;
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, string>>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function createProjectionIcon(mode: ProjectionMode): SVGSVGElement {
  const svg = createSvgEl('svg', {
    viewBox: '0 0 16 16',
    width: '15',
    height: '15',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.4',
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
    class: 'hud-strip-icon',
    'aria-hidden': 'true',
  });
  if (mode === 'iso') {
    svg.append(
      createSvgEl('polygon', {
        points: '8,1.5 14,5 8,8.5 2,5',
        fill: 'currentColor',
        'fill-opacity': '0.24',
      }),
      createSvgEl('path', { d: 'M2,5 V11 L8,14.5 L14,11 V5 M8,8.5 V14.5' }),
    );
  } else {
    svg.append(
      createSvgEl('rect', { x: '2', y: '2', width: '12', height: '12', rx: '1.5' }),
      createSvgEl('path', { d: 'M8,2 V14 M2,8 H14' }),
      createSvgEl('rect', { x: '3.5', y: '3.5', width: '3', height: '3', fill: 'currentColor', 'fill-opacity': '0.35', stroke: 'none' }),
      createSvgEl('rect', { x: '9.5', y: '9.5', width: '3', height: '3', fill: 'currentColor', 'fill-opacity': '0.35', stroke: 'none' }),
    );
  }
  return svg;
}

function makeSep(): HTMLSpanElement {
  const sep = document.createElement('span');
  sep.className = 'hud-strip-sep';
  sep.setAttribute('aria-hidden', 'true');
  return sep;
}

export function createControlStrip(callbacks: ControlStripCallbacks): ControlStripController {
  let currentViewMode: ViewMode = callbacks.initialViewMode;
  let currentProjection: ProjectionMode = callbacks.initialProjection;
  let sfxMuted = callbacks.initialAudioMuted ?? loadSfxMuted();
  let saveFlashTimer: number | undefined;
  let resetConfirmTimer: number | undefined;
  let resetArmed = false;

  const strip = document.createElement('div');
  strip.className = 'hud-control-strip';
  strip.setAttribute('role', 'toolbar');
  strip.setAttribute('aria-label', 'Game and camera controls');
  strip.addEventListener('pointerdown', (e) => e.stopPropagation());

  // 1. Speed controls
  const speedButtons = new Map<SimSpeed, HTMLButtonElement>();
  const speedOptions = callbacks.allowHighSpeeds
    ? [
        ...SPEED_OPTIONS,
        { value: 4 as SimSpeed, text: '4x', label: 'Very fast speed (4x)' },
        { value: 8 as SimSpeed, text: '8x', label: 'Watch speed (8x)' },
      ]
    : SPEED_OPTIONS;
  for (const opt of speedOptions) {
    const btn = makeBtn(opt.text, opt.label, () => {
      setSpeedDisplay(opt.value);
      callbacks.onSetSpeed(opt.value);
    });
    btn.setAttribute('aria-pressed', String(opt.value === callbacks.initialSpeed));
    speedButtons.set(opt.value, btn);
    strip.append(btn);
  }

  // 2. Projection toggle (Iso / Top-Down) + Fit/Recenter
  strip.append(makeSep());
  const projBtn = makeBtn(
    '',
    `Projection: ${currentProjection === 'topdown' ? 'Top-Down' : 'Isometric'} (T to toggle)`,
    () => {
      const next: ProjectionMode = callbacks.onToggleProjection
        ? callbacks.onToggleProjection()
        : currentProjection === 'iso' ? 'topdown' : 'iso';
      setProjectionDisplay(next);
      callbacks.onAnnounce(`Projection: ${next === 'topdown' ? 'Top-Down' : 'Isometric'}`);
    },
  );
  setProjectionDisplay(currentProjection);
  strip.append(projBtn);

  // 3. View mode 1-tap cycle
  strip.append(makeSep());
  const viewBtn = makeBtn(`👁 ${VIEW_SHORT[currentViewMode]}`, `View mode: ${VIEW_FULL[currentViewMode]} (tap to cycle)`, () => {
    const next: ViewMode = callbacks.onCycleViewMode
      ? callbacks.onCycleViewMode()
      : currentViewMode === 'solid' ? 'xray' : currentViewMode === 'xray' ? 'outline' : 'solid';
    if (!callbacks.onCycleViewMode) callbacks.onSetViewMode?.(next);
    setViewModeDisplay(next);
    callbacks.onAnnounce(`View: ${VIEW_FULL[next]}`);
  });
  viewBtn.dataset.mode = currentViewMode;
  strip.append(viewBtn);

  // 4. System controls (Save, 2-tap Reset)
  strip.append(makeSep());
  const audioBtn = makeBtn(sfxMuted ? '🔇' : '🔊', sfxMuted ? 'Unmute audio SFX' : 'Mute audio SFX', () => {
    setAudioMutedDisplay(!sfxMuted);
    try { globalThis.localStorage?.setItem(SFX_MUTED_KEY, String(sfxMuted)); } catch { /* noop */ }
    callbacks.onToggleAudio?.(sfxMuted);
  });
  audioBtn.setAttribute('aria-pressed', String(!sfxMuted));

  const saveBtn = makeBtn('💾', 'Save floor', () => {
    if (callbacks.onSave?.()) {
      if (saveFlashTimer !== undefined) window.clearTimeout(saveFlashTimer);
      saveBtn.textContent = '✓';
      saveBtn.dataset.saved = 'true';
      callbacks.onAnnounce('Game saved');
      saveFlashTimer = window.setTimeout(() => {
        saveBtn.textContent = '💾';
        saveBtn.dataset.saved = 'false';
        saveFlashTimer = undefined;
      }, SAVE_FLASH_MS);
    } else {
      callbacks.onAnnounce('Save failed (storage unavailable)');
    }
  });

  const disarmReset = (): void => {
    resetArmed = false;
    resetBtn.textContent = '↺';
    resetBtn.setAttribute('aria-label', 'Reset floor');
    resetBtn.dataset.tooltip = 'Reset floor';
    resetBtn.dataset.confirm = 'false';
    if (resetConfirmTimer !== undefined) {
      window.clearTimeout(resetConfirmTimer);
      resetConfirmTimer = undefined;
    }
  };
  const resetBtn = makeBtn('↺', 'Reset floor', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.textContent = 'Confirm?';
      resetBtn.setAttribute('aria-label', 'Tap again to confirm floor reset');
      resetBtn.dataset.tooltip = 'Tap again to confirm floor reset';
      resetBtn.dataset.confirm = 'true';
      callbacks.onAnnounce('Tap Confirm? again to wipe floor');
      resetConfirmTimer = window.setTimeout(disarmReset, RESET_CONFIRM_MS);
      return;
    }
    disarmReset();
    callbacks.onBeforeReset?.();
    callbacks.onReset?.();
    callbacks.onAnnounce('Floor reset to default');
  });
  resetBtn.classList.add('hud-reset-btn');

  strip.append(saveBtn, resetBtn);

  let cleanupFullscreen: (() => void) | undefined;
  if (typeof document !== 'undefined' && document.fullscreenEnabled) {
    const fsBtn = makeBtn('⛶', 'Toggle fullscreen', () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => { /* ignore */ });
      } else {
        document.documentElement.requestFullscreen().catch(() => { /* ignore */ });
      }
    });
    const syncFsState = (): void => {
      const active = Boolean(document.fullscreenElement);
      fsBtn.setAttribute('aria-pressed', String(active));
      const label = active ? 'Exit fullscreen' : 'Enter fullscreen';
      fsBtn.setAttribute('aria-label', label);
      fsBtn.dataset.tooltip = label;
    };
    syncFsState();
    document.addEventListener('fullscreenchange', syncFsState);
    cleanupFullscreen = () => document.removeEventListener('fullscreenchange', syncFsState);
    strip.append(fsBtn);
  }

  // Place compact Speaker/Mute toggle right beside Settings gear
  strip.append(makeSep());
  strip.append(audioBtn);

  if (callbacks.onToggleSettings) {
    const settingsBtn = makeBtn('⚙', 'Display & Graphics Settings', () => {
      callbacks.onToggleSettings?.();
    });
    strip.append(settingsBtn);
  }

  if (callbacks.onToggleDebug) {
    const debugBtn = makeBtn('🐛', 'Toggle Debug Panel', () => {
      callbacks.onToggleDebug?.();
    });
    strip.append(debugBtn);
  }

  function setSpeedDisplay(speed: SimSpeed): void {
    for (const [value, btn] of speedButtons.entries()) {
      btn.setAttribute('aria-pressed', String(value === speed));
    }
  }

  function setViewModeDisplay(mode: ViewMode): void {
    currentViewMode = mode;
    viewBtn.textContent = `👁 ${VIEW_SHORT[mode]}`;
    viewBtn.dataset.mode = mode;
    const label = `View mode: ${VIEW_FULL[mode]} (tap to cycle)`;
    viewBtn.setAttribute('aria-label', label);
    viewBtn.dataset.tooltip = label;
  }

  function setProjectionDisplay(mode: ProjectionMode): void {
    currentProjection = mode;
    projBtn.replaceChildren(createProjectionIcon(mode));
    projBtn.dataset.projection = mode;
    projBtn.setAttribute('aria-pressed', String(mode === 'topdown'));
    const label = `Projection: ${mode === 'topdown' ? 'Top-Down' : 'Isometric'} (T to toggle)`;
    projBtn.setAttribute('aria-label', label);
    projBtn.dataset.tooltip = label;
  }

  function setAudioMutedDisplay(muted: boolean): void {
    sfxMuted = muted;
    audioBtn.textContent = muted ? '🔇' : '🔊';
    const label = muted ? 'Unmute audio SFX' : 'Mute audio SFX';
    audioBtn.setAttribute('aria-label', label);
    audioBtn.dataset.tooltip = label;
    audioBtn.setAttribute('aria-pressed', String(!muted));
  }

  function destroy(): void {
    cleanupFullscreen?.();
    if (saveFlashTimer !== undefined) window.clearTimeout(saveFlashTimer);
    if (resetConfirmTimer !== undefined) window.clearTimeout(resetConfirmTimer);
  }

  return { element: strip, setSpeedDisplay, setViewModeDisplay, setProjectionDisplay, setAudioMutedDisplay, destroy };
}
