import './audioDebugPanel.css';
import {
  DEFAULT_RADIO_TUNING,
  NEURAL_RADIO_VOICES,
  auditionVoiceVersion,
  buildFourPartRadioExchange,
  clearRadioClipCache,
  getActiveRadioCaption,
  getKokoroVoiceMemorySnapshot,
  getNeuralBackendPreference,
  getNeuralVoiceStatus,
  getRadioReadinessSnapshot,
  getRadioTuning,
  getRadioUseAllVoices,
  getRadioVoiceStatuses,
  getWebGpuProbeSnapshot,
  onNeuralBackendChange,
  onRadioCaptionChange,
  onRadioReadinessChange,
  onRadioTuningChange,
  onRadioVoiceMemoryChange,
  onWebGpuProbeChange,
  previewRogerBeep,
  radioClipCache,
  resetRadioTuning,
  setNeuralBackendPreference,
  setRadioTuning,
  setRadioUseAllVoices,
  speakRadioCall,
  speakRadioExchange,
  stopRadioCalls,
} from '../audio/radioAudio';
import type {
  NeuralBackendPreference,
  PauseRangeMs,
  RadioReadinessSnapshot,
  RadioTuningConfig,
  VoiceCompareResult,
  VoiceCompareVersion,
  WebGpuProbeSnapshot,
} from '../audio/radioAudio';
import { ALL_RADIO_FAULT_CLAUSES, ALL_RADIO_LOCATION_CLAUSES } from '../audio/radioClauses';
import { RADIO_ROGER_BEEP_OPTIONS, getAudioPrefs } from '../audio/sfx';
import type { RadioRogerBeep } from '../audio/sfx';
import { collectAudioStorageTelemetry, formatBytes } from '../audio/storageStats';
import type { FaultId } from '../sim/types';

export interface AudioDebugPanelCallbacks {
  onAnnounce?: (msg: string) => void;
  onSetRadioEnhancedVoices?: (enabled: boolean) => void;
  onSetRadioRogerBeep?: (style: RadioRogerBeep) => void;
  onClearRadioCache?: () => void;
}

export interface AudioDebugPanelController {
  readonly element: HTMLElement;
  setVisible?: (visible: boolean) => void;
  destroy: () => void;
}

type VoiceGroupFilter = 'all' | 'us_f' | 'us_m' | 'uk_f' | 'uk_m';
type RangeKey = 'turn1To2PauseMs' | 'turn2To3PauseMs' | 'turn3To4PauseMs';
type ScalarKey =
  | 'locationToFaultPauseMs'
  | 'speedScale'
  | 'pitchCents'
  | 'highpassHzOffset'
  | 'lowpassHzOffset'
  | 'hissLevel';

const PHRASE_PRESETS: readonly { label: string; text: string }[] = [
  {
    label: 'Turn 1 (Hail)',
    text: 'Sarah to available tech.',
  },
  {
    label: 'Turn 3 (Dispatch)',
    text: "Can I get you to Dragon Link? — touchscreen isn't working right.",
  },
  {
    label: 'Turn 4 (Confirm)',
    text: 'Copy, Dragon Link.',
  },
  {
    label: 'Jackpot Lockup',
    text: 'Need a hand at Triple Stars. — jackpot lockup.',
  },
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

function makeBtn(
  label: string,
  onClick: () => void,
  tone?: 'accent' | 'ok' | 'warn',
): HTMLButtonElement {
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

export function createAudioDebugPanel(
  callbacks: AudioDebugPanelCallbacks,
): AudioDebugPanelController {
  let selectedVoiceId = NEURAL_RADIO_VOICES[0].id;
  let activeFilter: VoiceGroupFilter = 'all';
  let activeSpeakingVoice = getActiveRadioCaption()?.voiceLabel ?? '';
  let testExchangeSeq = 0;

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
  const mkStat = (grid: HTMLElement, label: string): HTMLSpanElement => {
    const box = createEl('div', 'audio-lab-stat');
    const val = createEl('span', 'audio-lab-stat-val', '—');
    box.append(createEl('span', 'audio-lab-stat-lbl', label), val);
    grid.append(box);
    return val;
  };
  const readyVal = mkStat(statusGrid, 'Ready');
  const clausesVal = mkStat(statusGrid, 'Clauses');
  const engineVal = mkStat(statusGrid, 'Engine');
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
        next
          ? '[AUDIO LAB] All-27 pool: warming all 27 voices'
          : '[AUDIO LAB] Priority order: staff + 2 standby',
      );
    },
    'accent',
  );
  const stopBtn = makeBtn('Stop', () => stopRadioCalls(), 'warn');
  statusBtns.append(enableEnhBtn, allVoicesBtn, stopBtn);
  statusSec.append(statusGrid, statusBtns);

  // 1b. 3-Version Voice Engine Compare (Web Speech / WASM q8 / WebGPU fp32)
  const compareSec = createEl('section', 'audio-lab-section');
  compareSec.append(createEl('span', 'audio-lab-heading', 'Voice Engine Compare (3 Versions)'));
  const backendRow = createEl('div', 'audio-lab-row');
  const backendBtns = new Map<NeuralBackendPreference, HTMLButtonElement>();
  for (const [pref, label] of [
    ['auto', 'Auto (Safe)'],
    ['wasm', 'Force WASM'],
    ['webgpu', 'Force WebGPU'],
  ] as const) {
    const btn = makeBtn(
      label,
      () => {
        setNeuralBackendPreference(pref);
        callbacks.onAnnounce?.(`[AUDIO LAB] Neural backend: ${label}`);
      },
      pref === 'auto' ? 'ok' : pref === 'wasm' ? 'accent' : 'warn',
    );
    btn.setAttribute('aria-pressed', String(getNeuralBackendPreference() === pref));
    backendBtns.set(pref, btn);
    backendRow.append(btn);
  }

  const probeLine = createEl('p', 'audio-lab-note', 'WebGPU probe: Not run');
  const syncProbe = (probe: WebGpuProbeSnapshot | null): void => {
    if (!probe) {
      probeLine.textContent = 'WebGPU probe: Not run';
      return;
    }
    const peak = Number.isFinite(probe.health.peakAbs) ? probe.health.peakAbs.toFixed(2) : 'NaN';
    const hf = Number.isFinite(probe.health.hfRatio) ? probe.health.hfRatio.toFixed(2) : 'NaN';
    if (probe.health.ok) {
      probeLine.textContent = `WebGPU probe: OK (pk ${peak} · hf ${hf} · rms ${probe.health.rms.toFixed(3)})`;
    } else {
      probeLine.textContent = `WebGPU probe: CORRUPT ${probe.health.reason ?? 'bad_pcm'} (pk ${peak} · hf ${hf})${probe.fellBackToWasm ? ' → Auto WASM' : ''}`;
    }
  };
  const syncBackend = (pref: NeuralBackendPreference): void => {
    for (const [p, el] of backendBtns.entries()) {
      el.setAttribute('aria-pressed', String(p === pref));
    }
  };

  const compareGrid = createEl('div', 'audio-lab-status-grid');
  const compareCells: Record<VoiceCompareVersion, HTMLSpanElement> = {
    webspeech: mkStat(compareGrid, '1. Browser TTS'),
    wasm: mkStat(compareGrid, '2. WASM (q8)'),
    webgpu: mkStat(compareGrid, '3. WebGPU (fp32)'),
  };
  compareCells.webspeech.textContent = 'Idle';
  compareCells.wasm.textContent = 'Idle';
  compareCells.webgpu.textContent = 'Idle';

  const getComparePhrase = (): string => {
    const custom = customInput.value.trim();
    if (custom) return custom;
    const { themeName, faultId } = getSelectedLocationAndFault();
    return buildFourPartRadioExchange({
      callerName: 'Sarah',
      techName: 'Mike',
      themeName,
      faultId,
    }).turns[2].text;
  };

  const formatCompareResult = (res: VoiceCompareResult): string => {
    if (!res.ok) {
      const stats = res.health && Number.isFinite(res.health.peakAbs)
        ? ` · pk ${res.health.peakAbs.toFixed(2)} · hf ${res.health.hfRatio.toFixed(2)}`
        : '';
      return `${res.error ?? 'Error'}${stats}`;
    }
    if (res.health) {
      return `OK · ${res.latencyMs}ms · pk ${res.health.peakAbs.toFixed(2)} · hf ${res.health.hfRatio.toFixed(2)}`;
    }
    return `OK · ${res.latencyMs}ms`;
  };

  let compareBusy = false;
  const runCompareOne = async (version: VoiceCompareVersion): Promise<void> => {
    const text = getComparePhrase();
    compareCells[version].textContent = '…';
    const res = await auditionVoiceVersion(version, {
      text,
      voiceId: selectedVoiceId,
      speakerName: version === 'webspeech' ? 'Browser' : version.toUpperCase(),
      onPhase: (phase) => {
        compareCells[version].textContent =
          phase === 'loading' ? 'Loading…' : phase === 'synth' ? 'Synth…' : 'Playing…';
      },
    });
    compareCells[version].textContent = formatCompareResult(res);
  };

  const compareBtns = createEl('div', 'audio-lab-row');
  compareBtns.append(
    makeBtn('1. Browser', () => {
      if (!compareBusy) void runCompareOne('webspeech');
    }),
    makeBtn(
      '2. WASM q8',
      () => {
        if (!compareBusy) void runCompareOne('wasm');
      },
      'accent',
    ),
    makeBtn(
      '3. WebGPU',
      () => {
        if (!compareBusy) void runCompareOne('webgpu');
      },
      'warn',
    ),
    makeBtn(
      'Compare 1→2→3',
      () => {
        if (compareBusy) return;
        compareBusy = true;
        const prevPref = getNeuralBackendPreference();
        void (async () => {
          try {
            callbacks.onAnnounce?.('[AUDIO LAB] Running 1→2→3 voice comparison…');
            await runCompareOne('webspeech');
            await runCompareOne('wasm');
            await runCompareOne('webgpu');
            callbacks.onAnnounce?.('[AUDIO LAB] 1→2→3 comparison complete');
          } finally {
            setNeuralBackendPreference(prevPref);
            compareBusy = false;
          }
        })();
      },
      'ok',
    ),
  );
  compareSec.append(backendRow, probeLine, compareGrid, compareBtns);

  // 2. Storage & Voices telemetry block
  const storageSec = createEl('section', 'audio-lab-section');
  storageSec.append(createEl('span', 'audio-lab-heading', 'Storage & Voices'));
  const storageGrid = createEl('div', 'audio-lab-status-grid');
  const stModelVal = mkStat(storageGrid, 'Model');
  const stVoicesVal = mkStat(storageGrid, 'Voices Load/Cache');
  const stRamVal = mkStat(storageGrid, 'Clip RAM');
  const stIdbVal = mkStat(storageGrid, 'Clip IDB');
  const stHitVal = mkStat(storageGrid, 'Hit Rate');
  const stOriginVal = mkStat(storageGrid, 'Origin');

  let panelVisible = false;
  let storageTimer: number | null = null;
  let storageRefreshing = false;
  let lastCachedVoiceCount = 0;
  let lastCachedVoiceBytes = 0;
  let lastVoicesEstimated = true;

  const syncClipAndVoiceCells = (): void => {
    const c = radioClipCache.getStats();
    const vm = getKokoroVoiceMemorySnapshot();
    const vEst = vm.estimated || lastVoicesEstimated ? '~' : '';
    const vBytes = Math.max(vm.loadedBytes, lastCachedVoiceBytes);
    stVoicesVal.textContent = `${vm.loadedCount}/${lastCachedVoiceCount} (${vEst}${formatBytes(vBytes)})`;
    stRamVal.textContent = `${c.ramClipCount} · ${formatBytes(c.ramBytes)}`;
    stIdbVal.textContent = c.idbAvailable
      ? `${c.idbClipCount} · ${formatBytes(c.idbBytes)}`
      : 'RAM-only';
    const totalLookups = c.l1Hits + c.l2Hits + c.misses;
    const hitRate = totalLookups > 0 ? (c.l1Hits + c.l2Hits) / totalLookups : 0;
    stHitVal.textContent =
      totalLookups > 0 ? `${Math.round(hitRate * 100)}% (${c.l1Hits}/${c.l2Hits})` : '—';
  };

  const refreshStorage = async (): Promise<void> => {
    if (storageRefreshing) return;
    storageRefreshing = true;
    try {
      const clipStats = await radioClipCache.syncIdbStats();
      const status = getNeuralVoiceStatus();
      const tel = await collectAudioStorageTelemetry({
        clipCacheStats: clipStats,
        voiceMemory: getKokoroVoiceMemorySnapshot(),
        modelStatus: status.status,
        modelDevice: status.device,
      });
      lastCachedVoiceCount = tel.kokoroVoices.cachedCount;
      lastCachedVoiceBytes = tel.kokoroVoices.cachedBytes;
      lastVoicesEstimated = tel.kokoroVoices.estimated;
      const mEst = tel.kokoroModel.estimated ? '~' : '';
      stModelVal.textContent =
        tel.kokoroModel.bytes > 0 ? `${mEst}${formatBytes(tel.kokoroModel.bytes)}` : '0 B';
      syncClipAndVoiceCells();
      stOriginVal.textContent = tel.originStorage.available
        ? `${formatBytes(tel.originStorage.usage)}/${formatBytes(tel.originStorage.quota)}`
        : 'N/A';
    } catch {
      // Ignore storage inspection errors cleanly.
    } finally {
      storageRefreshing = false;
    }
  };

  const storageBtns = createEl('div', 'audio-lab-row');
  storageBtns.append(
    makeBtn('Refresh', () => {
      void refreshStorage();
    }, 'accent'),
    makeBtn('Clear Cache', () => {
      if (callbacks.onClearRadioCache) {
        callbacks.onClearRadioCache();
        window.setTimeout(() => void refreshStorage(), 60);
      } else {
        void clearRadioClipCache().then(() => refreshStorage());
      }
    }, 'warn'),
  );
  storageSec.append(storageGrid, storageBtns);

  // 3. Live Tuning Sliders (turn-around pause ranges + Loc→Fault + EQ/speed/pitch/hiss)
  const tuneSec = createEl('section', 'audio-lab-section');
  tuneSec.append(createEl('span', 'audio-lab-heading', 'Live Radio Tuning'));
  const sliderSyncers: Array<(t: RadioTuningConfig) => void> = [];

  const addRangePairSlider = (
    key: RangeKey,
    bound: 'min' | 'max',
    label: string,
    maxLimit: number,
    step: number,
  ): void => {
    const row = createEl('label', 'audio-lab-slider-row');
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = String(maxLimit);
    input.step = String(step);
    const val = createEl('span', 'audio-lab-slider-val', `${DEFAULT_RADIO_TUNING[key][bound]}ms`);
    input.addEventListener('input', (e) => {
      e.stopPropagation();
      const num = Math.round(Number(input.value));
      const cur: PauseRangeMs = getRadioTuning()[key];
      const next: PauseRangeMs =
        bound === 'min'
          ? { min: num, max: Math.max(num, cur.max) }
          : { min: Math.min(num, cur.min), max: num };
      val.textContent = `${num}ms`;
      setRadioTuning({ [key]: next });
    });
    row.append(createEl('span', undefined, label), input, val);
    tuneSec.append(row);
    sliderSyncers.push((t) => {
      const num = t[key][bound];
      input.value = String(num);
      val.textContent = `${Math.round(num)}ms`;
    });
  };

  const addScalarSlider = (
    key: ScalarKey,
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
      setRadioTuning({ [key]: num });
    });
    row.append(createEl('span', undefined, label), input, val);
    tuneSec.append(row);
    sliderSyncers.push((t) => {
      const num = t[key];
      input.value = String(num);
      val.textContent = fmt(num);
    });
  };

  addRangePairSlider('turn1To2PauseMs', 'min', 'Turn 1→2 Min (ms)', 3000, 50);
  addRangePairSlider('turn1To2PauseMs', 'max', 'Turn 1→2 Max (ms)', 5000, 50);
  addRangePairSlider('turn2To3PauseMs', 'min', 'Turn 2→3 Min (ms)', 2000, 50);
  addRangePairSlider('turn2To3PauseMs', 'max', 'Turn 2→3 Max (ms)', 3000, 50);
  addRangePairSlider('turn3To4PauseMs', 'min', 'Turn 3→4 Min (ms)', 2500, 50);
  addRangePairSlider('turn3To4PauseMs', 'max', 'Turn 3→4 Max (ms)', 4000, 50);
  addScalarSlider('locationToFaultPauseMs', 'Loc → Fault Pause (ms)', 0, 600, 10, (v) => `${Math.round(v)}ms`);
  addScalarSlider('speedScale', 'Speed Scale', 0.7, 1.4, 0.02, (v) => `${v.toFixed(2)}×`);
  addScalarSlider('pitchCents', 'Pitch Shift', -600, 600, 25, (v) => `${v >= 0 ? '+' : ''}${(v / 100).toFixed(1)}st`);
  addScalarSlider('highpassHzOffset', 'High-Pass Offset', -150, 300, 10, (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}Hz`);
  addScalarSlider('lowpassHzOffset', 'Low-Pass Offset', -1000, 1500, 50, (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}Hz`);
  addScalarSlider('hissLevel', 'Radio Hiss', 0, 0.08, 0.005, (v) => v.toFixed(3));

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
    callbacks.onSetRadioRogerBeep?.(beepSelect.value as RadioRogerBeep);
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

  // 4. Sample & Custom Phrase Runner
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
  customInput.value = PHRASE_PRESETS[1].text;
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

  const getSelectedLocationAndFault = (): { themeName: string; faultId: FaultId | null } => {
    const themeName = locSelect.value;
    const rawFlt = fltSelect.value;
    const faultId = rawFlt && rawFlt !== 'SERVICE_TILT' ? (rawFlt as FaultId) : null;
    return { themeName, faultId };
  };

  const speakThemeForVoice = (voiceId: string): void => {
    const { themeName, faultId } = getSelectedLocationAndFault();
    const exchange = buildFourPartRadioExchange({
      callerName: 'Sarah',
      techName: 'Mike',
      themeName,
      faultId,
    });
    void speakRadioCall(exchange.turns[2].text, {
      voiceId,
      speakerName: 'Sarah',
      themeName,
      faultId,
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
    makeBtn('Speak Confirm', () => {
      const { themeName, faultId } = getSelectedLocationAndFault();
      const ex = buildFourPartRadioExchange({ techName: 'Mike', themeName, faultId });
      void speakRadioCall(ex.turns[3].text, {
        voiceId: selectedVoiceId,
        speakerName: 'Mike',
        bypassPoolCap: true,
        force: true,
        onError: (reason) => callbacks.onAnnounce?.(`[AUDIO LAB] ${reason}`),
      });
    }),
    makeBtn(
      'Test 4-Part Call',
      () => {
        const { themeName, faultId } = getSelectedLocationAndFault();
        const attIdx = NEURAL_RADIO_VOICES.findIndex((v) => v.id === selectedVoiceId);
        const techVoice =
          NEURAL_RADIO_VOICES[(Math.max(0, attIdx) + 1) % NEURAL_RADIO_VOICES.length];
        testExchangeSeq += 1;
        void speakRadioExchange({
          exchangeId: `audio-lab-${testExchangeSeq}`,
          callerName: 'Sarah',
          callerVoiceId: selectedVoiceId,
          tech: { name: 'Mike', voiceId: techVoice.id },
          themeName,
          faultId,
          bypassPoolCap: true,
          force: true,
          onError: (reason) => callbacks.onAnnounce?.(`[AUDIO LAB] ${reason}`),
        });
        callbacks.onAnnounce?.(
          `[AUDIO LAB] 4-Part Call (${selectedVoiceId} ↔ ${techVoice.id})`,
        );
      },
      'accent',
    ),
  );
  phraseSec.append(voiceSelect, tfRow, customInput, presetRow, phraseBtns);

  // 5. All 27 Voices Grid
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
  root.append(statusSec, compareSec, storageSec, tuneSec, phraseSec, gridSec);

  function syncTuning(t: RadioTuningConfig): void {
    for (const fn of sliderSyncers) {
      fn(t);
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

  const stopStorageTimer = (): void => {
    if (storageTimer !== null) {
      window.clearInterval(storageTimer);
      storageTimer = null;
    }
  };

  const setVisible = (visible: boolean): void => {
    panelVisible = visible;
    stopStorageTimer();
    if (panelVisible) {
      void refreshStorage();
      storageTimer = window.setInterval(() => {
        if (!panelVisible) {
          stopStorageTimer();
          return;
        }
        void refreshStorage();
      }, 3000);
    }
  };

  syncTuning(getRadioTuning());
  syncReadiness(getRadioReadinessSnapshot());
  syncBackend(getNeuralBackendPreference());
  syncProbe(getWebGpuProbeSnapshot());

  const unsubReadiness = onRadioReadinessChange(syncReadiness);
  const unsubTuning = onRadioTuningChange(syncTuning);
  const unsubBackend = onNeuralBackendChange(syncBackend);
  const unsubProbe = onWebGpuProbeChange(syncProbe);
  const unsubCaption = onRadioCaptionChange((cap) => {
    activeSpeakingVoice = cap?.voiceLabel ?? '';
    syncVoiceCards();
  });
  const unsubCache = radioClipCache.onChange(() => {
    if (panelVisible) syncClipAndVoiceCells();
  });
  const unsubVoiceMem = onRadioVoiceMemoryChange(() => {
    if (panelVisible) syncClipAndVoiceCells();
  });

  return {
    element: root,
    setVisible,
    destroy: () => {
      panelVisible = false;
      stopStorageTimer();
      unsubReadiness();
      unsubTuning();
      unsubBackend();
      unsubProbe();
      unsubCaption();
      unsubCache();
      unsubVoiceMem();
    },
  };
}
