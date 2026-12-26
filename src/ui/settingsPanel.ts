import './settingsPanel.css';
import { getAvailablePaVoices, isPaVoiceSupported, onVoicesChanged } from '../audio/paVoice';
import { DEFAULT_AUDIO_PREFS } from '../audio/sfx';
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
  onSetPaVoiceEnabled?: (enabled: boolean) => void;
  onSetPaVolume?: (volume: number) => void;
  onSetPaVoiceUri?: (uri: string) => void;
  onSetPaRate?: (rate: number) => void;
  onSetPaPitch?: (pitch: number) => void;
  onSetPaIntercomFx?: (enabled: boolean) => void;
  onTestPaVoice?: () => void;
}

export interface SettingsPanelController {
  readonly element: HTMLElement;
  update: (config: GraphicsConfig) => void;
  updateAudio: (prefs: AudioPrefs) => void;
  destroy: () => void;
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
  initialAudio: AudioPrefs = DEFAULT_AUDIO_PREFS,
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
  const paVoiceRow = makeCheckRow('PA Voice', (enabled) => callbacks.onSetPaVoiceEnabled?.(enabled));

  const makeAudioSlider = (
    label: string,
    ariaLabel: string,
    min: number,
    max: number,
    step: number,
    formatVal: (v: number) => string,
    onChange: (v: number) => void,
  ): { row: HTMLLabelElement; slider: HTMLInputElement; valEl: HTMLSpanElement } => {
    const row = createEl('label', 'hud-settings-row');
    row.append(createEl('span', 'hud-settings-row-label', label));
    const wrap = createEl('div', 'hud-settings-slider-wrap');
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = String(min);
    slider.max = String(max);
    slider.step = String(step);
    slider.className = 'hud-settings-slider';
    slider.setAttribute('aria-label', ariaLabel);
    const valEl = createEl('span', 'hud-settings-slider-val', formatVal(min));
    slider.addEventListener('input', (e) => {
      e.stopPropagation();
      const v = Number(slider.value);
      valEl.textContent = formatVal(v);
      onChange(v);
    });
    wrap.append(slider, valEl);
    row.append(wrap);
    return { row, slider, valEl };
  };

  const paVolRow = makeAudioSlider(
    'PA Volume',
    'PA announcer volume',
    0,
    100,
    5,
    (pct) => `${Math.round(pct)}%`,
    (pct) => callbacks.onSetPaVolume?.(pct / 100),
  );

  const paFxRow = makeCheckRow('Intercom FX', (enabled) => callbacks.onSetPaIntercomFx?.(enabled));
  paFxRow.row.dataset.tooltip = 'Casino chime, desk mic clicks, and subtle speaker hiss bed';

  const voiceSupported = isPaVoiceSupported();
  const voiceRow = createEl('label', 'hud-settings-row');
  voiceRow.append(createEl('span', 'hud-settings-row-label', 'Voice'));
  const voiceSelect = document.createElement('select');
  voiceSelect.className = 'hud-settings-select hud-settings-voice-select';
  voiceSelect.setAttribute('aria-label', 'PA announcer voice');
  voiceSelect.disabled = !voiceSupported;
  voiceSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    callbacks.onSetPaVoiceUri?.(voiceSelect.value);
  });
  voiceRow.append(voiceSelect);

  const voiceNote = createEl('p', 'hud-settings-note', 'Browser TTS unavailable');
  voiceNote.hidden = voiceSupported;

  let lastVoiceUri = initialAudio.paVoiceUri;
  const populateVoices = (): void => {
    const prev = lastVoiceUri;
    voiceSelect.textContent = '';
    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.textContent = 'Auto (Recommended)';
    voiceSelect.append(autoOpt);
    if (voiceSupported) {
      for (const v of getAvailablePaVoices()) {
        const opt = document.createElement('option');
        opt.value = v.voiceURI;
        opt.textContent = `${v.name} (${v.lang})`;
        voiceSelect.append(opt);
      }
    }
    const hasMatch = Array.from(voiceSelect.options).some((o) => o.value === prev);
    voiceSelect.value = hasMatch ? prev : '';
  };
  populateVoices();
  const unsubscribeVoices = onVoicesChanged(populateVoices);

  const paRateRow = makeAudioSlider(
    'Rate',
    'PA speech rate',
    0.75,
    1.25,
    0.01,
    (v) => `${v.toFixed(2)}×`,
    (v) => callbacks.onSetPaRate?.(v),
  );
  const paPitchRow = makeAudioSlider(
    'Pitch',
    'PA speech pitch',
    0.75,
    1.25,
    0.01,
    (v) => `${v.toFixed(2)}×`,
    (v) => callbacks.onSetPaPitch?.(v),
  );

  const audioFooter = createEl('div', 'hud-settings-footer');
  const testPaBtn = createEl('button', 'hud-btn hud-settings-reset-btn', 'Test PA');
  testPaBtn.type = 'button';
  testPaBtn.dataset.tooltip = 'Preview current PA voice, rate, pitch, and intercom FX';
  testPaBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onTestPaVoice?.();
  });
  audioFooter.append(testPaBtn);

  audioRows.append(
    muteRow.row,
    volRow,
    paRow.row,
    paVoiceRow.row,
    paVolRow.row,
    paFxRow.row,
    voiceRow,
    voiceNote,
    paRateRow.row,
    paPitchRow.row,
  );
  audioSection.append(audioHead, audioRows, audioFooter);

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
    paVoiceRow.input.checked = prefs.paVoiceEnabled;
    const paPct = Math.round(prefs.paVolume * 100);
    if (document.activeElement !== paVolRow.slider) {
      paVolRow.slider.value = String(paPct);
    }
    paVolRow.valEl.textContent = `${paPct}%`;
    paFxRow.input.checked = prefs.paIntercomFx;
    lastVoiceUri = prefs.paVoiceUri;
    if (document.activeElement !== voiceSelect) {
      const hasMatch = Array.from(voiceSelect.options).some((o) => o.value === prefs.paVoiceUri);
      voiceSelect.value = hasMatch ? prefs.paVoiceUri : '';
    }
    if (document.activeElement !== paRateRow.slider) {
      paRateRow.slider.value = String(prefs.paRate);
    }
    paRateRow.valEl.textContent = `${prefs.paRate.toFixed(2)}×`;
    if (document.activeElement !== paPitchRow.slider) {
      paPitchRow.slider.value = String(prefs.paPitch);
    }
    paPitchRow.valEl.textContent = `${prefs.paPitch.toFixed(2)}×`;
  }

  function destroy(): void {
    unsubscribeVoices();
  }

  update(initialConfig);
  updateAudio(initialAudio);
  return { element: root, update, updateAudio, destroy };
}
