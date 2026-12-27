import './audioDebugPanel.css';
import {
  DEFAULT_RADIO_TUNING,
  NEURAL_RADIO_VOICES,
  buildRadioRogerCallText,
  buildRadioServiceCallText,
  getActiveRadioCaption,
  getRadioReadinessSnapshot,
  getRadioTuning,
  getRadioUseAllVoices,
  getRadioVoiceStatuses,
  onRadioCaptionChange,
  onRadioReadinessChange,
  onRadioTuningChange,
  previewRogerBeep,
  resetRadioTuning,
  sampleRogerDelayMs,
  setRadioTuning,
  setRadioUseAllVoices,
  speakRadioCall,
  stopRadioCalls,
  stripTtsMarkup,
} from '../audio/radioAudio';
import type { RadioReadinessSnapshot, RadioTuningConfig } from '../audio/radioAudio';
import { ALL_RADIO_FAULT_CLAUSES, ALL_RADIO_INTRO_CLAUSES, ALL_RADIO_LOCATION_CLAUSES } from '../audio/radioClauses';
import { RADIO_ROGER_BEEP_OPTIONS, getAudioPrefs } from '../audio/sfx';
import type { FaultId } from '../sim/types';
import type { RadioRogerBeep } from '../audio/sfx';

export interface AudioDebugPanelCallbacks {
  onAnnounce?: (msg: string) => void;
  onSetRadioEnhancedVoices?: (enabled: boolean) => void;
  onSetRadioRogerBeep?: (style: RadioRogerBeep) => void;
}

export interface AudioDebugPanelController {
  readonly element: HTMLElement;
  destroy: () => void;
}

type VoiceGroupFilter = 'all' | 'us_f' | 'us_m' | 'uk_f' | 'uk_m';

const PHRASE_PRESETS: readonly { label: string; text: string }[] = [
  { label: 'Attendant Call', text: "Hey, slot tech? — at Dragon Link — touchscreen isn't working right." },
  { label: 'Tech Roger (2-Part)', text: 'Copy that. — at Dragon Link' },
  { label: 'Tech Roger (1-Part)', text: 'Copy, on my way.' },
  { label: 'Jackpot Lockup', text: 'Heads up, slot tech. — at Triple Stars — jackpot lockup.' },
];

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

function makeBtn(label: string, onClick: () => void, tone?: 'accent' | 'ok' | 'warn'): HTMLButtonElement {
  const btn = createEl('button', 'hud-btn audio-lab-btn', label);
  btn.type = 'button';
  if (tone) btn.dataset.tone = tone;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

function matchesGroup(id: string, filter: VoiceGroupFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'us_f') return id.startsWith('af_');
  if (filter === 'us_m') return id.startsWith('am_');
  if (filter === 'uk_f') return id.startsWith('bf_');
  return id.startsWith('bm_');
}

export function createAudioDebugPanel(callbacks: AudioDebugPanelCallbacks): AudioDebugPanelController {
  let selectedVoiceId = NEURAL_RADIO_VOICES[0].id;
  let activeFilter: VoiceGroupFilter = 'all';
  let activeSpeakingVoice = getActiveRadioCaption()?.voiceLabel ?? '';

  const root = createEl('div', 'audio-lab');
  root.addEventListener('pointerdown', (e) => e.stopPropagation());
  root.append(
    createEl(
      'p',
      'audio-lab-note',
      'Temporary tuning & audition workbench. Changes apply live to radio calls (not persisted to saves).',
    ),
  );

  // 1. Status & Pool controls
  const statusSec = createEl('section', 'audio-lab-section');
  statusSec.append(createEl('span', 'audio-lab-heading', 'Engine & Warming'));
  const statusGrid = createEl('div', 'audio-lab-status-grid');
  const mkStat = (label: string): HTMLSpanElement => {
    const box = createEl('div', 'audio-lab-stat');
    const val = createEl('span', 'audio-lab-stat-val', '—');
    box.append(createEl('span', 'audio-lab-stat-lbl', label), val);
    statusGrid.append(box);
    return val;
  };
  const readyVal = mkStat('Ready');
  const clausesVal = mkStat('Clauses');
  const engineVal = mkStat('Engine');
  const statusBtns = createEl('div', 'audio-lab-row');
  const enableEnhBtn = makeBtn(
    'Enable Enhanced',
    () => callbacks.onSetRadioEnhancedVoices?.(true),
    'ok',
  );
  const allVoicesBtn = makeBtn(
    'All 27: OFF (Priority order)',
    () => {
      const next = !getRadioUseAllVoices();
      setRadioUseAllVoices(next);
      callbacks.onAnnounce?.(
        next ? '[AUDIO LAB] All-27 pool: warming all 27 voices' : '[AUDIO LAB] Priority order: staff + 2 standby',
      );
    },
    'accent',
  );
  const stopBtn = makeBtn('Stop', () => stopRadioCalls(), 'warn');
  statusBtns.append(enableEnhBtn, allVoicesBtn, stopBtn);
  statusSec.append(statusGrid, statusBtns);

  // 2. Live Tuning Sliders
  const tuneSec = createEl('section', 'audio-lab-section');
  tuneSec.append(createEl('span', 'audio-lab-heading', 'Live Radio Tuning'));
  const sliderRefs: { key: keyof RadioTuningConfig; input: HTMLInputElement; val: HTMLSpanElement; fmt: (v: number) => string }[] = [];
  const addSlider = (
    key: keyof RadioTuningConfig,
    label: string,
    min: number,
    max: number,
    step: number,
    fmt: (v: number) => string,
  ): void => {
    const row = createEl('label', 'audio-lab-slider-row');
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const val = createEl('span', 'audio-lab-slider-val', fmt(DEFAULT_RADIO_TUNING[key]));
    input.addEventListener('input', (e) => {
      e.stopPropagation();
      const num = Number(input.value);
      val.textContent = fmt(num);
      setRadioTuning({ [key]: num } as Partial<RadioTuningConfig>);
    });
    row.append(createEl('span', undefined, label), input, val);
    tuneSec.append(row);
    sliderRefs.push({ key, input, val, fmt });
  };
  addSlider('introToLocationPauseMs', 'Intro → Loc Pause (ms)', 0, 500, 10, (v) => `${Math.round(v)}ms`);
  addSlider('locationToFaultPauseMs', 'Loc → Fault Pause (ms)', 0, 600, 10, (v) => `${Math.round(v)}ms`);
  addSlider('introSpeedMultiplier', 'Intro Speed', 0.95, 1.25, 0.01, (v) => `${v.toFixed(2)}×`);
  addSlider('introTrailingTrimDb', 'Intro Trim (dB)', -45, -15, 1, (v) => `${Math.round(v)}dB`);
  addSlider('rogerDelayMinSec', 'Roger Delay Min', 0, 5.0, 0.1, (v) => `${v.toFixed(1)}s`);
  addSlider('rogerDelayMaxSec', 'Roger Delay Max', 0, 8.0, 0.1, (v) => `${v.toFixed(1)}s`);
  addSlider('speedScale', 'Speed Scale', 0.7, 1.4, 0.02, (v) => `${v.toFixed(2)}×`);
  addSlider('pitchCents', 'Pitch Shift', -600, 600, 25, (v) => `${v >= 0 ? '+' : ''}${(v / 100).toFixed(1)}st`);
  addSlider('highpassHzOffset', 'High-Pass Offset', -150, 300, 10, (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}Hz`);
  addSlider('lowpassHzOffset', 'Low-Pass Offset', -1000, 1500, 50, (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}Hz`);
  addSlider('hissLevel', 'Radio Hiss', 0, 0.08, 0.005, (v) => v.toFixed(3));

  const beepRow = createEl('div', 'audio-lab-row');
  const beepSelect = document.createElement('select');
  beepSelect.className = 'audio-lab-select';
  beepSelect.style.flex = '1 1 120px';
  beepSelect.setAttribute('aria-label', 'Roger beep style');
  for (const optDef of RADIO_ROGER_BEEP_OPTIONS) {
    const opt = document.createElement('option');
    opt.value = optDef.value;
    opt.textContent = `Beep: ${optDef.label}`;
    beepSelect.append(opt);
  }
  beepSelect.value = getAudioPrefs().radioRogerBeep;
  beepSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    const style = beepSelect.value as RadioRogerBeep;
    callbacks.onSetRadioRogerBeep?.(style);
  });
  beepRow.append(beepSelect, makeBtn('Preview Beep', () => void previewRogerBeep(beepSelect.value as RadioRogerBeep)));

  const tuneBtns = createEl('div', 'audio-lab-row');
  tuneBtns.append(
    makeBtn('Reset Defaults', () => {
      resetRadioTuning();
      callbacks.onAnnounce?.('[AUDIO LAB] Reset radio tuning to defaults');
    }),
    makeBtn('Copy Tuning JSON', () => {
      const json = JSON.stringify(getRadioTuning(), null, 2);
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(json).then(
          () => callbacks.onAnnounce?.('[AUDIO LAB] Copied tuning JSON to clipboard'),
          () => callbacks.onAnnounce?.(`[AUDIO LAB] ${json}`),
        );
      } else {
        callbacks.onAnnounce?.(`[AUDIO LAB] ${json}`);
      }
    }, 'accent'),
  );
  tuneSec.append(beepRow, tuneBtns);

  // 3. Sample & Custom Phrase Runner
  const phraseSec = createEl('section', 'audio-lab-section');
  phraseSec.append(createEl('span', 'audio-lab-heading', 'Sample & Custom Phrase'));
  const voiceSelect = document.createElement('select');
  voiceSelect.className = 'audio-lab-select';
  voiceSelect.setAttribute('aria-label', 'Select voice to sample');
  for (const v of NEURAL_RADIO_VOICES) {
    const opt = document.createElement('option');
    opt.value = v.id;
    opt.textContent = `${v.id} — ${v.role}`;
    voiceSelect.append(opt);
  }
  voiceSelect.addEventListener('change', () => {
    selectedVoiceId = voiceSelect.value;
    syncVoiceCards();
  });

  const introSelect = document.createElement('select');
  introSelect.className = 'audio-lab-select';
  introSelect.setAttribute('aria-label', 'Select opening phrase');
  const randIntroOpt = document.createElement('option');
  randIntroOpt.value = '';
  randIntroOpt.textContent = `Intro: Random (${ALL_RADIO_INTRO_CLAUSES.length} options)`;
  introSelect.append(randIntroOpt);
  for (const intro of ALL_RADIO_INTRO_CLAUSES) {
    const opt = document.createElement('option');
    opt.value = intro.id;
    opt.textContent = stripTtsMarkup(intro.label ?? intro.text);
    introSelect.append(opt);
  }

  const tfRow = createEl('div', 'audio-lab-select-pair');
  const locSelect = document.createElement('select');
  locSelect.className = 'audio-lab-select';
  locSelect.setAttribute('aria-label', 'Select theme location');
  for (const loc of ALL_RADIO_LOCATION_CLAUSES) {
    const opt = document.createElement('option');
    opt.value = loc.label ?? loc.text;
    opt.textContent = loc.label ?? loc.id;
    locSelect.append(opt);
  }
  const fltSelect = document.createElement('select');
  fltSelect.className = 'audio-lab-select';
  fltSelect.setAttribute('aria-label', 'Select fault');
  for (const flt of ALL_RADIO_FAULT_CLAUSES) {
    const opt = document.createElement('option');
    opt.value = flt.label ?? '';
    opt.textContent = flt.text.replace(/\.$/, '');
    fltSelect.append(opt);
  }
  tfRow.append(locSelect, fltSelect);

  const customInput = document.createElement('input');
  customInput.type = 'text';
  customInput.className = 'audio-lab-input';
  customInput.placeholder = 'Custom phrase (use — for tuned pause)';
  customInput.value = PHRASE_PRESETS[0].text;
  customInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      speakCustomForVoice(selectedVoiceId);
    }
  });

  const presetRow = createEl('div', 'audio-lab-chips');
  for (const p of PHRASE_PRESETS) {
    const chip = createEl('button', 'audio-lab-chip', p.label);
    chip.type = 'button';
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      customInput.value = p.text;
    });
    presetRow.append(chip);
  }

  const getCurrentThemeCall = (): { text: string; themeName: string; faultId: FaultId | null } => {
    const themeName = locSelect.value;
    const rawFlt = fltSelect.value;
    const faultId = rawFlt && rawFlt !== 'SERVICE_TILT' ? (rawFlt as FaultId) : null;
    const introId = introSelect.value || undefined;
    const text = buildRadioServiceCallText({
      themeName,
      faultId,
      ...(introId ? { introId } : {}),
    });
    return { text, themeName, faultId };
  };

  const speakThemeForVoice = (voiceId: string): void => {
    const call = getCurrentThemeCall();
    void speakRadioCall(call.text, {
      voiceId,
      themeName: call.themeName,
      faultId: call.faultId,
      bypassPoolCap: true,
      force: true,
      onError: (reason) => callbacks.onAnnounce?.(`[AUDIO LAB] ${reason}`),
    });
  };

  const speakCustomForVoice = (voiceId: string): void => {
    const text = customInput.value.trim();
    if (!text) return;
    void speakRadioCall(text, {
      voiceId,
      bypassPoolCap: true,
      force: true,
      onError: (reason) => callbacks.onAnnounce?.(`[AUDIO LAB] ${reason}`),
    });
  };

  const phraseBtns = createEl('div', 'audio-lab-row');
  phraseBtns.append(
    makeBtn('Speak Theme + Tilt', () => speakThemeForVoice(selectedVoiceId), 'accent'),
    makeBtn('Speak Custom', () => speakCustomForVoice(selectedVoiceId), 'ok'),
    makeBtn(
      'Speak Tech Roger',
      () => {
        void speakRadioCall(buildRadioRogerCallText({ themeName: locSelect.value }), {
          voiceId: selectedVoiceId,
          speakerName: 'Tech',
          bypassPoolCap: true,
          force: true,
          onError: (reason) => callbacks.onAnnounce?.(`[AUDIO LAB] ${reason}`),
        });
      },
    ),
    makeBtn(
      'Test Call + Roger',
      () => {
        const call = getCurrentThemeCall();
        const attIdx = NEURAL_RADIO_VOICES.findIndex((v) => v.id === selectedVoiceId);
        const techVoice = NEURAL_RADIO_VOICES[(Math.max(0, attIdx) + 1) % NEURAL_RADIO_VOICES.length];
        const delayMs = sampleRogerDelayMs(getRadioTuning());
        void speakRadioCall(call.text, {
          voiceId: selectedVoiceId,
          speakerName: 'Attendant',
          themeName: call.themeName,
          faultId: call.faultId,
          bypassPoolCap: true,
          force: true,
          onError: (reason) => callbacks.onAnnounce?.(`[AUDIO LAB] ${reason}`),
        });
        void speakRadioCall(buildRadioRogerCallText({ themeName: call.themeName }), {
          voiceId: techVoice.id,
          speakerName: 'Tech',
          delayBeforeMs: delayMs,
          bypassPoolCap: true,
          force: false,
          onError: (reason) => callbacks.onAnnounce?.(`[AUDIO LAB] ${reason}`),
        });
        callbacks.onAnnounce?.(`[AUDIO LAB] Call + Roger (${(delayMs / 1000).toFixed(1)}s delay)`);
      },
      'accent',
    ),
  );
  phraseSec.append(voiceSelect, introSelect, tfRow, customInput, presetRow, phraseBtns);

  // 4. All 27 Voices Grid
  const gridSec = createEl('section', 'audio-lab-section');
  gridSec.append(createEl('span', 'audio-lab-heading', 'Audition Voices (Click to Sample)'));
  const filterRow = createEl('div', 'audio-lab-chips');
  const filterBtns = new Map<VoiceGroupFilter, HTMLButtonElement>();
  for (const [id, label] of [
    ['all', 'All (27)'],
    ['us_f', 'US F (11)'],
    ['us_m', 'US M (8)'],
    ['uk_f', 'UK F (4)'],
    ['uk_m', 'UK M (4)'],
  ] as const) {
    const btn = createEl('button', 'audio-lab-chip', label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(id === activeFilter));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      activeFilter = id;
      for (const [fid, el] of filterBtns.entries()) {
        el.setAttribute('aria-pressed', String(fid === id));
      }
      syncVoiceCards();
    });
    filterBtns.set(id, btn);
    filterRow.append(btn);
  }
  const auditionBtn = makeBtn(
    'Audition Filtered (Theme + Tilt)',
    () => {
      const voices = NEURAL_RADIO_VOICES.filter((v) => matchesGroup(v.id, activeFilter));
      for (const v of voices) speakThemeForVoice(v.id);
      callbacks.onAnnounce?.(`[AUDIO LAB] Queued ${voices.length} voice samples`);
    },
    'accent',
  );
  const voiceGrid = createEl('div', 'audio-lab-voice-grid');
  const voiceCardRefs = new Map<
    string,
    { card: HTMLButtonElement; dot: HTMLSpanElement; poolTag: HTMLSpanElement }
  >();
  for (const v of NEURAL_RADIO_VOICES) {
    const card = createEl('button', 'audio-lab-voice-card');
    card.type = 'button';
    card.dataset.tooltip = `${v.id} — ${v.role} (HP ${v.low}Hz / LP ${v.high}Hz / ${v.speed}×)`;
    const top = createEl('div', 'audio-lab-voice-top');
    const dot = createEl('span', 'audio-lab-dot');
    const idEl = createEl('span', 'audio-lab-voice-id', v.id);
    const poolTag = createEl('span', 'audio-lab-pool-tag', '');
    poolTag.hidden = true;
    top.append(dot, idEl, poolTag);
    card.append(top, createEl('span', 'audio-lab-voice-role', v.role));
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      selectedVoiceId = v.id;
      voiceSelect.value = v.id;
      syncVoiceCards();
      speakThemeForVoice(v.id);
    });
    voiceCardRefs.set(v.id, { card, dot, poolTag });
    voiceGrid.append(card);
  }
  gridSec.append(filterRow, auditionBtn, voiceGrid);
  root.append(statusSec, tuneSec, phraseSec, gridSec);

  function syncTuning(t: RadioTuningConfig): void {
    for (const ref of sliderRefs) {
      ref.input.value = String(t[ref.key]);
      ref.val.textContent = ref.fmt(t[ref.key]);
    }
  }

  function syncVoiceCards(): void {
    const statuses = getRadioVoiceStatuses();
    for (const st of statuses) {
      const ref = voiceCardRefs.get(st.id);
      if (!ref) continue;
      ref.card.hidden = !matchesGroup(st.id, activeFilter);
      ref.card.dataset.selected = String(st.id === selectedVoiceId);
      ref.card.dataset.speaking = String(st.id === activeSpeakingVoice);
      ref.dot.dataset.state = st.ready ? 'ready' : st.cachedClauses > 0 ? 'warming' : 'cold';
      if (st.inActivePool) {
        ref.poolTag.textContent = 'ACT';
        ref.poolTag.dataset.pool = 'act';
        ref.poolTag.hidden = false;
      } else if (st.inWarmPool) {
        ref.poolTag.textContent = 'RES';
        ref.poolTag.dataset.pool = 'res';
        ref.poolTag.hidden = false;
      } else {
        ref.poolTag.hidden = true;
      }
    }
  }

  function syncReadiness(snap: RadioReadinessSnapshot): void {
    const devLabel = snap.device === 'webgpu' ? 'WebGPU' : snap.device === 'wasm' ? 'WASM' : snap.status;
    engineVal.textContent = snap.status === 'ready' ? devLabel : snap.status.toUpperCase();
    readyVal.textContent = snap.useAllVoices
      ? `${snap.readyVoices}/${snap.totalVoices}`
      : `${snap.readyVoices}/${snap.activePoolSize} (+${snap.standbyReadyVoices}/${snap.standbyTargetVoices})`;
    clausesVal.textContent = `${snap.cachedClauses}/${snap.targetClauses}`;
    enableEnhBtn.hidden = snap.status === 'ready' || snap.status === 'loading';
    allVoicesBtn.textContent = snap.useAllVoices
      ? `All ${snap.totalVoices}: ON (All-27 pool)`
      : `All ${snap.totalVoices}: OFF (Priority order)`;
    allVoicesBtn.setAttribute('aria-pressed', String(snap.useAllVoices));
    beepSelect.value = getAudioPrefs().radioRogerBeep;
    syncVoiceCards();
  }

  syncTuning(getRadioTuning());
  syncReadiness(getRadioReadinessSnapshot());

  const unsubReadiness = onRadioReadinessChange(syncReadiness);
  const unsubTuning = onRadioTuningChange(syncTuning);
  const unsubCaption = onRadioCaptionChange((cap) => {
    activeSpeakingVoice = cap?.voiceLabel ?? '';
    syncVoiceCards();
  });

  return {
    element: root,
    destroy: () => {
      unsubReadiness();
      unsubTuning();
      unsubCaption();
    },
  };
}
