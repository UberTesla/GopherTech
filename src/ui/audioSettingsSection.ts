import { getAvailablePaVoices, isPaVoiceSupported, onVoicesChanged } from '../audio/paVoice';
import { getNeuralVoiceStatus, onRadioStatusChange } from '../audio/radioAudio';
import type { RadioStatusSnapshot } from '../audio/radioAudio';
import { RADIO_ROGER_BEEP_OPTIONS } from '../audio/sfx';
import type { AudioPrefs, RadioRogerBeep } from '../audio/sfx';

export interface AudioSettingsCallbacks {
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
  onSetRadioEnabled?: (enabled: boolean) => void;
  onSetRadioVolume?: (volume: number) => void;
  onSetRadioEnhancedVoices?: (enabled: boolean) => void;
  onSetRadioRogerBeep?: (style: RadioRogerBeep) => void;
  onTestRadio?: () => void;
}

export interface AudioSettingsController {
  readonly element: HTMLElement;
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

function makeAudioSlider(
  label: string,
  ariaLabel: string,
  min: number,
  max: number,
  step: number,
  formatVal: (v: number) => string,
  onChange: (v: number) => void,
): { row: HTMLLabelElement; slider: HTMLInputElement; valEl: HTMLSpanElement } {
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
}

function formatRadioStatus(snap: RadioStatusSnapshot): { text: string; tone: string } {
  switch (snap.status) {
    case 'loading':
      return { text: 'Downloading / Loading...', tone: 'warn' };
    case 'ready':
      return {
        text: snap.device === 'webgpu' ? 'Ready (WebGPU)' : 'Ready (WASM)',
        tone: 'ok',
      };
    case 'error':
      return { text: 'Error — using standard voices', tone: 'error' };
    default:
      return { text: 'Off', tone: 'off' };
  }
}

export function createAudioSettingsSection(
  initialAudio: AudioPrefs,
  callbacks: AudioSettingsCallbacks,
): AudioSettingsController {
  const audioSection = createEl('section', 'hud-settings-section');
  audioSection.dataset.section = 'audio';
  audioSection.setAttribute('aria-label', 'Audio, PA announcer, and radio settings');
  const audioHead = createEl('div', 'hud-settings-head');
  audioHead.append(createEl('h3', 'hud-settings-heading', 'Audio & PA'));
  const audioRows = createEl('div', 'hud-settings-rows');

  const muteRow = makeCheckRow('Mute SFX', (muted) => callbacks.onSetAudioMuted?.(muted));
  const volRow = makeAudioSlider(
    'Volume',
    'SFX volume',
    0,
    100,
    5,
    (pct) => `${Math.round(pct)}%`,
    (pct) => callbacks.onSetAudioVolume?.(pct / 100),
  );
  const paRow = makeCheckRow('PA Announcer Ticker', (enabled) => callbacks.onSetPaEnabled?.(enabled));
  const paVoiceRow = makeCheckRow('PA Voice', (enabled) => callbacks.onSetPaVoiceEnabled?.(enabled));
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

  // Two-Way Radio subsection
  const radioSubhead = createEl('div', 'hud-settings-subhead', 'Two-Way Radio');
  const radioRow = makeCheckRow('Radio Service Calls', (enabled) => callbacks.onSetRadioEnabled?.(enabled));
  radioRow.row.dataset.tooltip = 'Dynamic spoken fault calls with cabinet theme names';
  const radioVolRow = makeAudioSlider(
    'Radio Volume',
    'Two-way radio volume',
    0,
    100,
    5,
    (pct) => `${Math.round(pct)}%`,
    (pct) => callbacks.onSetRadioVolume?.(pct / 100),
  );
  const radioEnhancedRow = makeCheckRow('Enhanced Radio Voices', (enabled) =>
    callbacks.onSetRadioEnhancedVoices?.(enabled),
  );
  const radioHelper = createEl(
    'p',
    'hud-settings-note hud-settings-note-left',
    'One-time download, cached locally (uses WebGPU when available)',
  );
  const radioStatusRow = createEl('div', 'hud-settings-row');
  radioStatusRow.append(createEl('span', 'hud-settings-row-label', 'Voice Engine'));
  const radioStatusBadge = createEl('span', 'hud-settings-radio-status', 'Off');
  radioStatusRow.append(radioStatusBadge);

  const rogerRow = createEl('label', 'hud-settings-row');
  rogerRow.append(createEl('span', 'hud-settings-row-label', 'Roger Beep'));
  const rogerSelect = document.createElement('select');
  rogerSelect.className = 'hud-settings-select hud-settings-voice-select';
  rogerSelect.setAttribute('aria-label', 'Radio roger beep style');
  for (const optDef of RADIO_ROGER_BEEP_OPTIONS) {
    const opt = document.createElement('option');
    opt.value = optDef.value;
    opt.textContent = optDef.label;
    rogerSelect.append(opt);
  }
  rogerSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    const match = RADIO_ROGER_BEEP_OPTIONS.find((o) => o.value === rogerSelect.value);
    if (match) callbacks.onSetRadioRogerBeep?.(match.value);
  });
  rogerRow.append(rogerSelect);

  const applyRadioStatus = (snap: RadioStatusSnapshot): void => {
    const formatted = formatRadioStatus(snap);
    radioStatusBadge.textContent = formatted.text;
    radioStatusBadge.dataset.tone = formatted.tone;
    if (snap.error) {
      radioStatusBadge.dataset.tooltip = snap.error;
    } else {
      delete radioStatusBadge.dataset.tooltip;
    }
  };
  applyRadioStatus(getNeuralVoiceStatus());
  const unsubscribeRadioStatus = onRadioStatusChange(applyRadioStatus);

  const audioFooter = createEl('div', 'hud-settings-footer hud-settings-footer-gap');
  const testRadioBtn = createEl('button', 'hud-btn hud-settings-reset-btn', 'Test Radio');
  testRadioBtn.type = 'button';
  testRadioBtn.dataset.tooltip = 'Preview active radio voice engine and squelch FX';
  testRadioBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onTestRadio?.();
  });
  const testPaBtn = createEl('button', 'hud-btn hud-settings-reset-btn', 'Test PA');
  testPaBtn.type = 'button';
  testPaBtn.dataset.tooltip = 'Preview current PA voice, rate, pitch, and intercom FX';
  testPaBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onTestPaVoice?.();
  });
  audioFooter.append(testRadioBtn, testPaBtn);

  audioRows.append(
    muteRow.row,
    volRow.row,
    paRow.row,
    paVoiceRow.row,
    paVolRow.row,
    paFxRow.row,
    voiceRow,
    voiceNote,
    paRateRow.row,
    paPitchRow.row,
    radioSubhead,
    radioRow.row,
    radioVolRow.row,
    radioEnhancedRow.row,
    radioHelper,
    radioStatusRow,
    rogerRow,
  );
  audioSection.append(audioHead, audioRows, audioFooter);

  function updateAudio(prefs: AudioPrefs): void {
    muteRow.input.checked = prefs.muted;
    const pct = Math.round(prefs.volume * 100);
    if (document.activeElement !== volRow.slider) volRow.slider.value = String(pct);
    volRow.valEl.textContent = `${pct}%`;

    paRow.input.checked = prefs.paEnabled;
    paVoiceRow.input.checked = prefs.paVoiceEnabled;
    const paPct = Math.round(prefs.paVolume * 100);
    if (document.activeElement !== paVolRow.slider) paVolRow.slider.value = String(paPct);
    paVolRow.valEl.textContent = `${paPct}%`;
    paFxRow.input.checked = prefs.paIntercomFx;

    lastVoiceUri = prefs.paVoiceUri;
    if (document.activeElement !== voiceSelect) {
      const hasMatch = Array.from(voiceSelect.options).some((o) => o.value === prefs.paVoiceUri);
      voiceSelect.value = hasMatch ? prefs.paVoiceUri : '';
    }
    if (document.activeElement !== paRateRow.slider) paRateRow.slider.value = String(prefs.paRate);
    paRateRow.valEl.textContent = `${prefs.paRate.toFixed(2)}×`;
    if (document.activeElement !== paPitchRow.slider) paPitchRow.slider.value = String(prefs.paPitch);
    paPitchRow.valEl.textContent = `${prefs.paPitch.toFixed(2)}×`;

    radioRow.input.checked = prefs.radioEnabled;
    const radioPct = Math.round(prefs.radioVolume * 100);
    if (document.activeElement !== radioVolRow.slider) radioVolRow.slider.value = String(radioPct);
    radioVolRow.valEl.textContent = `${radioPct}%`;
    radioEnhancedRow.input.checked = prefs.radioEnhancedVoices;
    if (document.activeElement !== rogerSelect) {
      rogerSelect.value = prefs.radioRogerBeep;
    }
  }

  function destroy(): void {
    unsubscribeVoices();
    unsubscribeRadioStatus();
  }

  updateAudio(initialAudio);
  return { element: audioSection, updateAudio, destroy };
}
