import './settingsPanel.css';
import type { AudioPrefs } from '../audio/sfx';
import {
  FPS_CAP_OPTIONS,
  GLOWS_MODE_OPTIONS,
  GRAPHICS_PRESET_META,
  NAMED_GRAPHICS_PRESETS,
  POPUPS_MODE_OPTIONS,
  RESOLUTION_CAP_OPTIONS,
  SPRITE_MODE_OPTIONS,
} from '../render/graphicsSettings';
import type {
  FpsCap,
  GlowsAndBeaconsMode,
  GraphicsConfig,
  NamedGraphicsPreset,
  ResolutionCap,
  SpriteMode,
  FloatingPopupsMode,
} from '../render/graphicsSettings';

export interface SettingsPanelCallbacks {
  onApplyPreset: (preset: NamedGraphicsPreset) => void;
  onUpdateSetting: <K extends Exclude<keyof GraphicsConfig, 'preset'>>(
    key: K,
    value: GraphicsConfig[K],
  ) => void;
  onResetAuto: () => void;
  onSetAudioMuted?: (muted: boolean) => void;
  onSetAudioVolume?: (volume: number) => void;
  onSetPaEnabled?: (enabled: boolean) => void;
}

export interface SettingsPanelController {
  readonly element: HTMLElement;
  update: (config: GraphicsConfig) => void;
  updateAudio: (prefs: AudioPrefs) => void;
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

function makeSelectRow<T extends string | number>(
  label: string,
  options: readonly { value: T; label: string }[],
  onChange: (value: T) => void,
): { row: HTMLLabelElement; select: HTMLSelectElement } {
  const row = createEl('label', 'hud-settings-row');
  row.append(createEl('span', 'hud-settings-row-label', label));
  const select = document.createElement('select');
  select.className = 'hud-settings-select';
  for (const opt of options) {
    const el = document.createElement('option');
    el.value = String(opt.value);
    el.textContent = opt.label;
    select.append(el);
  }
  select.addEventListener('change', (e) => {
    e.stopPropagation();
    const match = options.find((o) => String(o.value) === select.value);
    if (match) onChange(match.value);
  });
  row.append(select);
  return { row, select };
}

function makeCheckRow(
  label: string,
  onChange: (checked: boolean) => void,
): { row: HTMLLabelElement; input: HTMLInputElement } {
  const row = createEl('label', 'hud-settings-row');
  row.append(createEl('span', 'hud-settings-row-label', label));
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.className = 'hud-settings-check';
  input.addEventListener('change', (e) => {
    e.stopPropagation();
    onChange(input.checked);
  });
  row.append(input);
  return { row, input };
}

export function createSettingsPanel(
  initialConfig: GraphicsConfig,
  callbacks: SettingsPanelCallbacks,
  initialAudio: AudioPrefs = { muted: false, volume: 0.8, paEnabled: true },
): SettingsPanelController {
  const root = createEl('div', 'hud-settings-panel');
  root.addEventListener('pointerdown', (e) => e.stopPropagation());

  // Display / Graphics section (structured so future Audio / Save sections slot in as siblings)
  const displaySection = createEl('section', 'hud-settings-section');
  displaySection.dataset.section = 'display';
  displaySection.setAttribute('aria-label', 'Display and graphics settings');

  const head = createEl('div', 'hud-settings-head');
  head.append(createEl('h3', 'hud-settings-heading', 'Display / Graphics'));
  const customBadge = createEl('span', 'hud-settings-custom-badge', 'Custom');
  customBadge.hidden = true;
  head.append(customBadge);

  const presetRow = createEl('div', 'hud-settings-presets');
  presetRow.setAttribute('role', 'group');
  presetRow.setAttribute('aria-label', 'Graphics intensity preset');
  const presetBtns = new Map<NamedGraphicsPreset, HTMLButtonElement>();
  for (const preset of NAMED_GRAPHICS_PRESETS) {
    const meta = GRAPHICS_PRESET_META[preset];
    const btn = createEl('button', 'hud-btn hud-settings-preset-btn', meta.label);
    btn.type = 'button';
    btn.dataset.preset = preset;
    btn.dataset.tooltip = meta.summary;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onApplyPreset(preset);
    });
    presetBtns.set(preset, btn);
    presetRow.append(btn);
  }

  const summaryEl = createEl('p', 'hud-settings-summary');

  const advDetails = document.createElement('details');
  advDetails.className = 'hud-settings-advanced';
  const advSummary = document.createElement('summary');
  advSummary.textContent = 'Advanced Options';
  const rowsWrap = createEl('div', 'hud-settings-rows');

  const spriteRow = makeSelectRow<SpriteMode>(
    'Sprite Mode',
    SPRITE_MODE_OPTIONS.map((v) => ({
      value: v,
      label: v === 'sprites' ? 'Sprites' : 'Minimal',
    })),
    (v) => callbacks.onUpdateSetting('spriteMode', v),
  );
  const carpetRow = makeCheckRow('Carpet Pattern', (v) => callbacks.onUpdateSetting('carpetPattern', v));
  const propsRow = makeCheckRow('Room Props & Ropes', (v) => callbacks.onUpdateSetting('roomProps', v));
  const shadowsRow = makeCheckRow('Contact Shadows', (v) => callbacks.onUpdateSetting('shadows', v));
  const glowsRow = makeSelectRow<GlowsAndBeaconsMode>(
    'Glows & Beacons',
    GLOWS_MODE_OPTIONS.map((v) => ({
      value: v,
      label: v === 'off' ? 'Off' : v === 'static' ? 'Static' : 'Animated',
    })),
    (v) => callbacks.onUpdateSetting('glowsAndBeacons', v),
  );
  const bobRow = makeCheckRow('Character Walk Bob', (v) => callbacks.onUpdateSetting('characterBob', v));
  const popupsRow = makeSelectRow<FloatingPopupsMode>(
    'Floating Popups',
    POPUPS_MODE_OPTIONS.map((v) => ({
      value: v,
      label: v === 'off' ? 'Off' : v === 'important' ? 'Important' : 'All',
    })),
    (v) => callbacks.onUpdateSetting('floatingPopups', v),
  );
  const hudFxRow = makeCheckRow('HUD Blur & Shadows', (v) => callbacks.onUpdateSetting('hudEffects', v));
  const resCapRow = makeSelectRow<ResolutionCap>(
    'Resolution Cap',
    RESOLUTION_CAP_OPTIONS.map((v) => ({ value: v, label: `${v}×` })),
    (v) => callbacks.onUpdateSetting('resolutionCap', v),
  );
  const fpsCapRow = makeSelectRow<FpsCap>(
    'FPS Cap',
    FPS_CAP_OPTIONS.map((v) => ({ value: v, label: v === 'auto' ? 'Auto' : `${v} FPS` })),
    (v) => callbacks.onUpdateSetting('fpsCap', v),
  );
  const reducedMotionRow = makeCheckRow('Reduced Motion', (v) => callbacks.onUpdateSetting('reducedMotion', v));
  const showFpsRow = makeCheckRow('Show FPS Counter', (v) => callbacks.onUpdateSetting('showFps', v));

  rowsWrap.append(
    spriteRow.row,
    carpetRow.row,
    propsRow.row,
    shadowsRow.row,
    glowsRow.row,
    bobRow.row,
    popupsRow.row,
    hudFxRow.row,
    resCapRow.row,
    fpsCapRow.row,
    reducedMotionRow.row,
    showFpsRow.row,
  );
  advDetails.append(advSummary, rowsWrap);

  const footer = createEl('div', 'hud-settings-footer');
  const resetBtn = createEl('button', 'hud-btn hud-settings-reset-btn', 'Reset to Auto');
  resetBtn.type = 'button';
  resetBtn.dataset.tooltip = 'Auto-detect recommended display preset for this device';
  resetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onResetAuto();
  });
  footer.append(resetBtn);

  // Audio & PA sibling section
  const audioSection = createEl('section', 'hud-settings-section');
  audioSection.dataset.section = 'audio';
  audioSection.setAttribute('aria-label', 'Audio and PA announcer settings');
  const audioHead = createEl('div', 'hud-settings-head');
  audioHead.append(createEl('h3', 'hud-settings-heading', 'Audio & PA'));
  const audioRows = createEl('div', 'hud-settings-rows');

  const muteRow = makeCheckRow('Mute SFX', (muted) => callbacks.onSetAudioMuted?.(muted));
  const volRow = createEl('label', 'hud-settings-row');
  volRow.append(createEl('span', 'hud-settings-row-label', 'Volume'));
  const volWrap = createEl('div', 'hud-settings-slider-wrap');
  const volSlider = document.createElement('input');
  volSlider.type = 'range';
  volSlider.min = '0';
  volSlider.max = '100';
  volSlider.step = '5';
  volSlider.className = 'hud-settings-slider';
  volSlider.setAttribute('aria-label', 'SFX volume');
  const volVal = createEl('span', 'hud-settings-slider-val', '80%');
  volSlider.addEventListener('input', (e) => {
    e.stopPropagation();
    const pct = Number(volSlider.value);
    volVal.textContent = `${pct}%`;
    callbacks.onSetAudioVolume?.(pct / 100);
  });
  volWrap.append(volSlider, volVal);
  volRow.append(volWrap);

  const paRow = makeCheckRow('PA Announcer Ticker', (enabled) => callbacks.onSetPaEnabled?.(enabled));
  audioRows.append(muteRow.row, volRow, paRow.row);
  audioSection.append(audioHead, audioRows);

  displaySection.append(head, presetRow, summaryEl, advDetails, footer);
  root.append(displaySection, audioSection);

  function update(config: GraphicsConfig): void {
    for (const [preset, btn] of presetBtns.entries()) {
      btn.setAttribute('aria-pressed', String(config.preset === preset));
    }
    customBadge.hidden = config.preset !== 'custom';
    summaryEl.textContent = GRAPHICS_PRESET_META[config.preset].summary;
    spriteRow.select.value = config.spriteMode;
    carpetRow.input.checked = config.carpetPattern;
    propsRow.input.checked = config.roomProps;
    shadowsRow.input.checked = config.shadows;
    glowsRow.select.value = config.glowsAndBeacons;
    bobRow.input.checked = config.characterBob;
    popupsRow.select.value = config.floatingPopups;
    hudFxRow.input.checked = config.hudEffects;
    resCapRow.select.value = String(config.resolutionCap);
    fpsCapRow.select.value = String(config.fpsCap);
    reducedMotionRow.input.checked = config.reducedMotion;
    showFpsRow.input.checked = config.showFps;
  }

  function updateAudio(prefs: AudioPrefs): void {
    muteRow.input.checked = prefs.muted;
    const pct = Math.round(prefs.volume * 100);
    if (document.activeElement !== volSlider) {
      volSlider.value = String(pct);
    }
    volVal.textContent = `${pct}%`;
    paRow.input.checked = prefs.paEnabled;
  }

  update(initialConfig);
  updateAudio(initialAudio);
  return { element: root, update, updateAudio };
}
