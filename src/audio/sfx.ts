import type { SimEventKind } from '../sim/types';

export const AUDIO_PREFS_STORAGE_KEY = 'slot_sim_audio_v1';
export const RADIO_ENHANCED_STORAGE_KEY = 'radioEnhancedVoices';
const LEGACY_SFX_MUTED_KEY = 'slot-tech-sim-sfx-muted';

export type SfxCue =
  | 'ka_ching'
  | 'fix_pop'
  | 'clutch_save'
  | 'jackpot_fanfare'
  | 'tilt_buzz'
  | 'spark_zap'
  | 'pa_chime'
  | 'pa_key_open'
  | 'pa_key_close'
  | 'drop_thud';

export const ALL_SFX_CUES: readonly SfxCue[] = [
  'ka_ching',
  'fix_pop',
  'clutch_save',
  'jackpot_fanfare',
  'tilt_buzz',
  'spark_zap',
  'pa_chime',
  'drop_thud',
];

export const PA_INTERCOM_CUES: readonly SfxCue[] = [
  'pa_chime',
  'pa_key_open',
  'pa_key_close',
];

export type RadioRogerBeep =
  | 'analog_click'
  | 'motorola_tpt'
  | 'motorola_mdc'
  | 'classic_k'
  | 'dual_pip'
  | 'off';

export const RADIO_ROGER_BEEP_OPTIONS: readonly { value: RadioRogerBeep; label: string }[] = [
  { value: 'analog_click', label: 'Analog Click' },
  { value: 'motorola_tpt', label: 'Motorola Chirp (TPT)' },
  { value: 'motorola_mdc', label: 'Motorola Squawk (MDC)' },
  { value: 'classic_k', label: 'Classic Radio Beep' },
  { value: 'dual_pip', label: 'Dual-Tone Roger' },
  { value: 'off', label: 'None' },
];

const VALID_ROGER_BEEPS = new Set<string>(RADIO_ROGER_BEEP_OPTIONS.map((o) => o.value));

export interface AudioPrefs {
  readonly muted: boolean;
  readonly volume: number;
  readonly paEnabled: boolean;
  readonly paVoiceEnabled: boolean;
  readonly paVolume: number;
  readonly paVoiceUri: string;
  readonly paRate: number;
  readonly paPitch: number;
  readonly paIntercomFx: boolean;
  readonly radioEnabled: boolean;
  readonly radioVolume: number;
  readonly radioEnhancedVoices: boolean;
  readonly radioRogerBeep: RadioRogerBeep;
}

export const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  muted: false,
  volume: 0.8,
  paEnabled: true,
  paVoiceEnabled: true,
  paVolume: 0.9,
  paVoiceUri: '',
  paRate: 0.93,
  paPitch: 0.94,
  paIntercomFx: true,
  radioEnabled: true,
  radioVolume: 0.85,
  radioEnhancedVoices: false,
  radioRogerBeep: 'analog_click',
};

const KA_CHING_COOLDOWN_MS = 350;
const COMBO_WINDOW_MS = 3000;
const DUCK_TARGET_GAIN = 0.35;
const DUCK_DOWN_SEC = 0.12;
const DUCK_UP_SEC = 0.25;
const INTERCOM_BED_BASE_GAIN = 0.025;

interface ToneNote {
  readonly freq: number;
  readonly endFreq?: number;
  readonly delay: number;
  readonly dur: number;
  readonly gain: number;
  readonly type: OscillatorType;
}

interface IntercomBedNodes {
  readonly source: AudioBufferSourceNode;
  readonly filter: BiquadFilterNode;
  readonly gain: GainNode;
}

let audioCtx: AudioContext | null = null;
let sfxBusGain: GainNode | null = null;
let radioBusGain: GainNode | null = null;
let sfxDucked = false;
let intercomBed: IntercomBedNodes | null = null;
let audioPrefs: AudioPrefs = loadInitialPrefs();
let audioSuppressed = false;
let unlockInstalled = false;
let audioUnlocked = false;
let lastKaChingMs = -Infinity;
let lastKaChingComboMs = -Infinity;
let kaChingCombo = 0;
let lastFixPopComboMs = -Infinity;
let fixPopCombo = 0;
const interruptListeners = new Set<() => void>();

function clampUnit(raw: number, fallback: number): number {
  if (!Number.isFinite(raw)) return fallback;
  return Math.max(0, Math.min(1, raw));
}

function clampRateOrPitch(raw: number, fallback: number): number {
  if (!Number.isFinite(raw)) return fallback;
  return Math.max(0.75, Math.min(1.25, raw));
}

export function sanitizeAudioPrefs(raw: unknown): AudioPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_AUDIO_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    muted: typeof obj.muted === 'boolean' ? obj.muted : DEFAULT_AUDIO_PREFS.muted,
    volume: typeof obj.volume === 'number' ? clampUnit(obj.volume, DEFAULT_AUDIO_PREFS.volume) : DEFAULT_AUDIO_PREFS.volume,
    paEnabled: typeof obj.paEnabled === 'boolean' ? obj.paEnabled : DEFAULT_AUDIO_PREFS.paEnabled,
    paVoiceEnabled:
      typeof obj.paVoiceEnabled === 'boolean' ? obj.paVoiceEnabled : DEFAULT_AUDIO_PREFS.paVoiceEnabled,
    paVolume:
      typeof obj.paVolume === 'number' ? clampUnit(obj.paVolume, DEFAULT_AUDIO_PREFS.paVolume) : DEFAULT_AUDIO_PREFS.paVolume,
    paVoiceUri: typeof obj.paVoiceUri === 'string' ? obj.paVoiceUri : DEFAULT_AUDIO_PREFS.paVoiceUri,
    paRate:
      typeof obj.paRate === 'number' ? clampRateOrPitch(obj.paRate, DEFAULT_AUDIO_PREFS.paRate) : DEFAULT_AUDIO_PREFS.paRate,
    paPitch:
      typeof obj.paPitch === 'number' ? clampRateOrPitch(obj.paPitch, DEFAULT_AUDIO_PREFS.paPitch) : DEFAULT_AUDIO_PREFS.paPitch,
    paIntercomFx:
      typeof obj.paIntercomFx === 'boolean' ? obj.paIntercomFx : DEFAULT_AUDIO_PREFS.paIntercomFx,
    radioEnabled:
      typeof obj.radioEnabled === 'boolean' ? obj.radioEnabled : DEFAULT_AUDIO_PREFS.radioEnabled,
    radioVolume:
      typeof obj.radioVolume === 'number'
        ? clampUnit(obj.radioVolume, DEFAULT_AUDIO_PREFS.radioVolume)
        : DEFAULT_AUDIO_PREFS.radioVolume,
    radioEnhancedVoices:
      typeof obj.radioEnhancedVoices === 'boolean'
        ? obj.radioEnhancedVoices
        : DEFAULT_AUDIO_PREFS.radioEnhancedVoices,
    radioRogerBeep:
      typeof obj.radioRogerBeep === 'string' && VALID_ROGER_BEEPS.has(obj.radioRogerBeep)
        ? (obj.radioRogerBeep as RadioRogerBeep)
        : DEFAULT_AUDIO_PREFS.radioRogerBeep,
  };
}

function notifyInterrupt(): void {
  for (const cb of interruptListeners) {
    try {
      cb();
    } catch {
      // Ignore listener errors.
    }
  }
}

export function onAudioInterrupt(cb: () => void): () => void {
  interruptListeners.add(cb);
  return () => {
    interruptListeners.delete(cb);
  };
}

function loadInitialPrefs(): AudioPrefs {
  try {
    const store = globalThis.localStorage;
    if (!store) return { ...DEFAULT_AUDIO_PREFS };
    const raw = store.getItem(AUDIO_PREFS_STORAGE_KEY);
    const standaloneEnhanced = store.getItem(RADIO_ENHANCED_STORAGE_KEY);
    if (raw) {
      const sanitized = sanitizeAudioPrefs(JSON.parse(raw));
      if (standaloneEnhanced === 'true' || standaloneEnhanced === 'false') {
        const parsed: unknown = JSON.parse(raw);
        const hasField =
          parsed &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed) &&
          typeof (parsed as Record<string, unknown>).radioEnhancedVoices === 'boolean';
        if (!hasField) {
          return { ...sanitized, radioEnhancedVoices: standaloneEnhanced === 'true' };
        }
      }
      return sanitized;
    }
    const legacyMuted = store.getItem(LEGACY_SFX_MUTED_KEY) === 'true';
    return {
      ...DEFAULT_AUDIO_PREFS,
      muted: legacyMuted,
      radioEnhancedVoices: standaloneEnhanced === 'true',
    };
  } catch {
    return { ...DEFAULT_AUDIO_PREFS };
  }
}

function persistPrefs(): void {
  try {
    const store = globalThis.localStorage;
    if (!store) return;
    store.setItem(AUDIO_PREFS_STORAGE_KEY, JSON.stringify(audioPrefs));
    store.setItem(LEGACY_SFX_MUTED_KEY, String(audioPrefs.muted));
    store.setItem(RADIO_ENHANCED_STORAGE_KEY, String(audioPrefs.radioEnhancedVoices));
  } catch {
    // Ignore storage write errors in restricted browsing contexts.
  }
}

export function shouldPlayThrottledSfx(lastMs: number, nowMs: number, cooldownMs: number): boolean {
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= cooldownMs;
}

export function computeComboPitch(comboCount: number): number {
  const clamped = Math.max(0, Math.min(Number.isFinite(comboCount) ? comboCount : 0, 6));
  return 1 + clamped * 0.06;
}

function getAudioContextCtor(): (typeof AudioContext) | null {
  if (typeof globalThis === 'undefined') return null;
  const w = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function ensureAudioContext(): AudioContext | null {
  if (audioCtx) return audioCtx;
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
    sfxBusGain = audioCtx.createGain();
    sfxBusGain.gain.setValueAtTime(sfxDucked ? DUCK_TARGET_GAIN : 1, audioCtx.currentTime);
    sfxBusGain.connect(audioCtx.destination);
    return audioCtx;
  } catch {
    return null;
  }
}

function getSfxDestination(ctx: AudioContext): AudioNode {
  if (!sfxBusGain) {
    sfxBusGain = ctx.createGain();
    sfxBusGain.gain.setValueAtTime(sfxDucked ? DUCK_TARGET_GAIN : 1, ctx.currentTime);
    sfxBusGain.connect(ctx.destination);
  }
  return sfxBusGain;
}

function unlockAudio(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  audioUnlocked = true;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Ignore autoplay rejection until the next valid user gesture.
    });
  }
}

export function getAudioContext(): AudioContext | null {
  return audioCtx;
}

export function isAudioUnlocked(): boolean {
  if (audioUnlocked) return true;
  return audioCtx !== null && audioCtx.state === 'running';
}

export function unlockAudioNow(): boolean {
  const ctx = ensureAudioContext();
  if (!ctx) return false;
  audioUnlocked = true;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Ignore autoplay rejection until the next valid user gesture.
    });
  }
  return true;
}

export function initAudioUnlock(): void {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const handleGesture = (): void => {
    unlockAudio();
  };
  window.addEventListener('pointerdown', handleGesture, { capture: true, passive: true });
  window.addEventListener('click', handleGesture, { capture: true, passive: true });
  window.addEventListener('keydown', handleGesture, { capture: true, passive: true });
}

export function getAudioPrefs(): AudioPrefs {
  return { ...audioPrefs };
}

export function isSfxMuted(): boolean {
  return audioPrefs.muted;
}

export function setMuted(muted: boolean): void {
  audioPrefs = { ...audioPrefs, muted };
  persistPrefs();
  if (muted) {
    stopPaIntercomBed();
    setSfxDucked(false);
    notifyInterrupt();
  } else {
    unlockAudio();
  }
}

export function setSfxMuted(muted: boolean): void {
  setMuted(muted);
}

export function setVolume(volume: number): void {
  audioPrefs = { ...audioPrefs, volume: clampUnit(volume, DEFAULT_AUDIO_PREFS.volume) };
  persistPrefs();
}

export function setPaEnabled(enabled: boolean): void {
  audioPrefs = { ...audioPrefs, paEnabled: enabled };
  persistPrefs();
  if (!enabled) notifyInterrupt();
}

export function setPaVoiceEnabled(enabled: boolean): void {
  audioPrefs = { ...audioPrefs, paVoiceEnabled: enabled };
  persistPrefs();
  if (!enabled) notifyInterrupt();
}

export function setPaVolume(volume: number): void {
  const next = clampUnit(volume, DEFAULT_AUDIO_PREFS.paVolume);
  audioPrefs = { ...audioPrefs, paVolume: next };
  persistPrefs();
  if (intercomBed && audioCtx) {
    try {
      intercomBed.gain.gain.setTargetAtTime(INTERCOM_BED_BASE_GAIN * next, audioCtx.currentTime, 0.04);
    } catch {
      // Ignore live gain ramp errors.
    }
  }
}

export function setPaVoiceUri(uri: string): void {
  audioPrefs = { ...audioPrefs, paVoiceUri: uri };
  persistPrefs();
}

export function setPaRate(rate: number): void {
  audioPrefs = { ...audioPrefs, paRate: clampRateOrPitch(rate, DEFAULT_AUDIO_PREFS.paRate) };
  persistPrefs();
}

export function setPaPitch(pitch: number): void {
  audioPrefs = { ...audioPrefs, paPitch: clampRateOrPitch(pitch, DEFAULT_AUDIO_PREFS.paPitch) };
  persistPrefs();
}

export function getRadioMasterGain(ctx: AudioContext): AudioNode {
  const sfxDest = getSfxDestination(ctx);
  if (!radioBusGain) {
    radioBusGain = ctx.createGain();
    radioBusGain.gain.setValueAtTime(audioPrefs.radioVolume, ctx.currentTime);
    radioBusGain.connect(sfxDest);
  }
  return radioBusGain;
}

export async function ensureUnlockedAudioContext(forceUnlock = false): Promise<AudioContext | null> {
  if (!forceUnlock && !audioUnlocked && audioCtx?.state !== 'running') {
    return null;
  }
  const ctx = ensureAudioContext();
  if (!ctx) return null;
  if (forceUnlock) {
    audioUnlocked = true;
  }
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return null;
    }
  }
  return ctx.state === 'running' ? ctx : null;
}

export function setPaIntercomFx(enabled: boolean): void {
  audioPrefs = { ...audioPrefs, paIntercomFx: enabled };
  persistPrefs();
  if (!enabled) {
    stopPaIntercomBed();
  }
}

export function setRadioEnabled(enabled: boolean): void {
  audioPrefs = { ...audioPrefs, radioEnabled: enabled };
  persistPrefs();
  if (!enabled) notifyInterrupt();
}

export function setRadioVolume(volume: number): void {
  const next = clampUnit(volume, DEFAULT_AUDIO_PREFS.radioVolume);
  audioPrefs = { ...audioPrefs, radioVolume: next };
  persistPrefs();
  if (radioBusGain && audioCtx) {
    try {
      radioBusGain.gain.setTargetAtTime(next, audioCtx.currentTime, 0.04);
    } catch {
      // Ignore live gain ramp errors.
    }
  }
}

export function setRadioEnhancedVoices(enabled: boolean): void {
  audioPrefs = { ...audioPrefs, radioEnhancedVoices: enabled };
  persistPrefs();
}

export function setRadioRogerBeep(style: RadioRogerBeep): void {
  if (!VALID_ROGER_BEEPS.has(style)) return;
  audioPrefs = { ...audioPrefs, radioRogerBeep: style };
  persistPrefs();
}

export function setAudioSuppressed(suppressed: boolean): void {
  audioSuppressed = suppressed;
  if (suppressed) {
    stopPaIntercomBed();
    setSfxDucked(false);
    notifyInterrupt();
  }
}

export function isAudioSuppressed(): boolean {
  return audioSuppressed;
}

export function setSfxDucked(ducked: boolean): void {
  sfxDucked = ducked;
  if (!audioCtx || !sfxBusGain) return;
  try {
    const param = sfxBusGain.gain;
    const now = audioCtx.currentTime;
    const target = ducked ? DUCK_TARGET_GAIN : 1;
    const duration = ducked ? DUCK_DOWN_SEC : DUCK_UP_SEC;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + duration);
  } catch {
    // Ignore scheduling errors if context is closing.
  }
}

function isPaCue(name: SfxCue): boolean {
  return name === 'pa_chime' || name === 'pa_key_open' || name === 'pa_key_close';
}

function scheduleNotes(
  ctx: AudioContext,
  notes: readonly ToneNote[],
  volumeScale: number,
  destination: AudioNode,
): void {
  const base = ctx.currentTime;
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.freq, base + n.delay);
    if (n.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, n.endFreq), base + n.delay + n.dur);
    }
    const peak = Math.max(0.0002, n.gain * volumeScale);
    gain.gain.setValueAtTime(peak, base + n.delay);
    gain.gain.exponentialRampToValueAtTime(0.0001, base + n.delay + n.dur);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(base + n.delay);
    osc.stop(base + n.delay + n.dur + 0.015);
  }
}

function scheduleNoiseBurst(
  ctx: AudioContext,
  durationSec: number,
  gainPeak: number,
  destination: AudioNode,
  opts?: { centerFreq?: number; q?: number },
): void {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(opts?.centerFreq ?? 2100, ctx.currentTime);
  if (opts?.q !== undefined) {
    filter.Q.setValueAtTime(opts.q, ctx.currentTime);
  }
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.0002, gainPeak), ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  src.start(ctx.currentTime);
  src.stop(ctx.currentTime + durationSec + 0.01);
}

export function startPaIntercomBed(): boolean {
  stopPaIntercomBed();
  if (audioSuppressed || audioPrefs.muted || !audioPrefs.paIntercomFx || audioPrefs.paVolume <= 0) {
    return false;
  }
  const ctx = ensureAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    if (!audioUnlocked) return false;
    ctx.resume().catch(() => {
      // Ignore autoplay rejection until the next gesture.
    });
  } else if (ctx.state !== 'running') {
    return false;
  }
  try {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.floor(sampleRate * 1.5));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150, ctx.currentTime);
    filter.Q.setValueAtTime(0.65, ctx.currentTime);

    const gain = ctx.createGain();
    const target = Math.max(0.0002, INTERCOM_BED_BASE_GAIN * audioPrefs.paVolume);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(target, ctx.currentTime + 0.05);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(ctx.currentTime);
    intercomBed = { source, filter, gain };
    return true;
  } catch {
    stopPaIntercomBed();
    return false;
  }
}

export function stopPaIntercomBed(): void {
  const bed = intercomBed;
  intercomBed = null;
  if (!bed) return;
  try {
    bed.source.stop();
  } catch {
    // Source may already be stopped.
  }
  try {
    bed.source.disconnect();
    bed.filter.disconnect();
    bed.gain.disconnect();
  } catch {
    // Ignore disconnect errors.
  }
}

export async function playPaClipBuffer(
  arrayBuffer: ArrayBuffer,
): Promise<{ stop: () => void; ended: Promise<void> } | null> {
  if (audioSuppressed || audioPrefs.muted || audioPrefs.paVolume <= 0) return null;
  const ctx = ensureAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    if (!audioUnlocked) return null;
    try {
      await ctx.resume();
    } catch {
      return null;
    }
  }
  if (ctx.state !== 'running') return null;
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    if (audioSuppressed || audioPrefs.muted || audioPrefs.paVolume <= 0) return null;
    const source = ctx.createBufferSource();
    source.buffer = decoded;
    const useFx = audioPrefs.paIntercomFx;
    const filter = useFx ? ctx.createBiquadFilter() : null;
    const gain = ctx.createGain();
    const gainLevel = Math.max(0.0002, audioPrefs.paVolume * (useFx ? 1.15 : 1));
    gain.gain.setValueAtTime(gainLevel, ctx.currentTime);
    if (filter) {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1250, ctx.currentTime);
      filter.Q.setValueAtTime(0.7, ctx.currentTime);
      source.connect(filter);
      filter.connect(gain);
    } else {
      source.connect(gain);
    }
    gain.connect(ctx.destination);

    let stopped = false;
    let resolveEnded: (() => void) | null = null;
    const ended = new Promise<void>((resolve) => {
      resolveEnded = resolve;
    });
    const cleanup = (): void => {
      if (stopped) return;
      stopped = true;
      try {
        source.disconnect();
        filter?.disconnect();
        gain.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
      resolveEnded?.();
      resolveEnded = null;
    };
    source.onended = cleanup;
    source.start(ctx.currentTime);
    return {
      stop: () => {
        if (stopped) return;
        try {
          source.stop();
        } catch {
          // Ignore stop errors.
        }
        cleanup();
      },
      ended,
    };
  } catch {
    return null;
  }
}

export function playSfx(
  name: SfxCue,
  opts?: { combo?: number; nowMs?: number; subtle?: boolean },
): boolean {
  const paCue = isPaCue(name);
  const activeVolume = paCue ? audioPrefs.paVolume : audioPrefs.volume;
  if (audioSuppressed || audioPrefs.muted || activeVolume <= 0) {
    return false;
  }
  const nowMs = opts?.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
  if (name === 'ka_ching') {
    if (!shouldPlayThrottledSfx(lastKaChingMs, nowMs, KA_CHING_COOLDOWN_MS)) {
      return false;
    }
    lastKaChingMs = nowMs;
  }

  let pitch = 1;
  if (name === 'ka_ching') {
    if (opts?.combo !== undefined) {
      pitch = computeComboPitch(opts.combo);
    } else {
      kaChingCombo = nowMs - lastKaChingComboMs <= COMBO_WINDOW_MS ? Math.min(6, kaChingCombo + 1) : 0;
      lastKaChingComboMs = nowMs;
      pitch = computeComboPitch(kaChingCombo);
    }
  } else if (name === 'fix_pop') {
    if (opts?.combo !== undefined) {
      pitch = computeComboPitch(opts.combo);
    } else {
      fixPopCombo = nowMs - lastFixPopComboMs <= COMBO_WINDOW_MS ? Math.min(6, fixPopCombo + 1) : 0;
      lastFixPopComboMs = nowMs;
      pitch = computeComboPitch(fixPopCombo);
    }
  }

  const ctx = ensureAudioContext();
  if (!ctx) return false;
  const scheduleCue = (): boolean => {
    const sfxDest = getSfxDestination(ctx);
    try {
      switch (name) {
        case 'ka_ching':
          scheduleNotes(ctx, [
            { freq: 987.77 * pitch, delay: 0, dur: 0.07, gain: 0.05, type: 'triangle' },
            { freq: 1318.51 * pitch, delay: 0.055, dur: 0.14, gain: 0.06, type: 'sine' },
          ], activeVolume, sfxDest);
          break;
        case 'fix_pop':
          scheduleNotes(ctx, [
            { freq: 440 * pitch, endFreq: 784 * pitch, delay: 0, dur: 0.1, gain: 0.065, type: 'sine' },
            { freq: 1046.5 * pitch, delay: 0.06, dur: 0.09, gain: 0.04, type: 'triangle' },
          ], activeVolume, sfxDest);
          break;
        case 'clutch_save':
          scheduleNotes(ctx, [
            { freq: 523.25, delay: 0, dur: 0.08, gain: 0.055, type: 'triangle' },
            { freq: 659.25, delay: 0.06, dur: 0.08, gain: 0.06, type: 'triangle' },
            { freq: 1046.5, delay: 0.12, dur: 0.2, gain: 0.07, type: 'sine' },
          ], activeVolume, sfxDest);
          break;
        case 'jackpot_fanfare':
          scheduleNotes(ctx, [
            { freq: 523.25, delay: 0, dur: 0.13, gain: 0.065, type: 'triangle' },
            { freq: 659.25, delay: 0.085, dur: 0.13, gain: 0.065, type: 'triangle' },
            { freq: 783.99, delay: 0.17, dur: 0.13, gain: 0.07, type: 'triangle' },
            { freq: 1046.5, delay: 0.26, dur: 0.34, gain: 0.08, type: 'sine' },
            { freq: 1318.51, delay: 0.3, dur: 0.28, gain: 0.045, type: 'sine' },
          ], activeVolume, sfxDest);
          break;
        case 'tilt_buzz':
          scheduleNotes(ctx, [
            { freq: 175, endFreq: 135, delay: 0, dur: 0.1, gain: 0.06, type: 'sawtooth' },
            { freq: 155, endFreq: 115, delay: 0.12, dur: 0.11, gain: 0.055, type: 'sawtooth' },
          ], activeVolume, sfxDest);
          break;
        case 'spark_zap':
          scheduleNoiseBurst(ctx, 0.11, 0.055 * activeVolume, sfxDest);
          scheduleNotes(ctx, [
            { freq: 1400, endFreq: 190, delay: 0, dur: 0.09, gain: 0.05, type: 'sawtooth' },
          ], activeVolume, sfxDest);
          break;
        case 'pa_chime': {
          const chimeScale = activeVolume * (opts?.subtle ? 0.55 : 1);
          scheduleNotes(ctx, [
            { freq: 783.99, delay: 0, dur: 0.22, gain: 0.055, type: 'sine' },
            { freq: 659.25, delay: 0.2, dur: 0.3, gain: 0.05, type: 'sine' },
          ], chimeScale, ctx.destination);
          break;
        }
        case 'pa_key_open':
          scheduleNoiseBurst(ctx, 0.032, 0.04 * activeVolume, ctx.destination, { centerFreq: 1600, q: 1.8 });
          scheduleNotes(ctx, [
            { freq: 280, endFreq: 180, delay: 0, dur: 0.022, gain: 0.035, type: 'triangle' },
          ], activeVolume, ctx.destination);
          break;
        case 'pa_key_close':
          scheduleNoiseBurst(ctx, 0.028, 0.035 * activeVolume, ctx.destination, { centerFreq: 1250, q: 2.0 });
          scheduleNotes(ctx, [
            { freq: 210, endFreq: 110, delay: 0, dur: 0.024, gain: 0.03, type: 'triangle' },
          ], activeVolume, ctx.destination);
          break;
        case 'drop_thud':
          scheduleNotes(ctx, [
            { freq: 165, endFreq: 55, delay: 0, dur: 0.09, gain: 0.075, type: 'sine' },
          ], activeVolume, sfxDest);
          break;
      }
      return true;
    } catch {
      return false;
    }
  };
  if (ctx.state === 'suspended') {
    if (audioUnlocked) {
      ctx.resume()
        .then(() => {
          if (!audioSuppressed && !audioPrefs.muted) {
            scheduleCue();
          }
        })
        .catch(() => {
          // Ignore autoplay rejection before user gesture.
        });
      return true;
    }
    ctx.resume().catch(() => {
      // Ignore autoplay rejection before user gesture.
    });
    return false;
  }
  return scheduleCue();
}

export function playEventSfx(kind: SimEventKind, text?: string): void {
  const upper = (text ?? '').toUpperCase();
  if (kind === 'cash' && upper && /^\+\$[\d,]+!$/.test(upper)) {
    const amount = Number(upper.replace(/[^0-9]/g, ''));
    if (amount >= 1200) {
      playSfx('jackpot_fanfare');
      return;
    }
    playSfx('ka_ching');
    return;
  }
  if (/JACKPOT/.test(upper)) {
    playSfx('jackpot_fanfare');
    return;
  }
  if (/PART FRIED|FLEX DAMAGED|POWER FLICKER/.test(upper)) {
    playSfx('spark_zap');
    return;
  }
  if (upper === 'FIXED' || upper === 'COIN TEST OK') {
    playSfx('fix_pop');
    return;
  }
  if (kind === 'cash') {
    playSfx('ka_ching');
  } else if (kind === 'repair') {
    playSfx('fix_pop');
  } else if (kind === 'error') {
    playSfx('tilt_buzz');
  }
}
