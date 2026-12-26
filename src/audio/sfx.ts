import type { SimEventKind } from '../sim/types';

export const AUDIO_PREFS_STORAGE_KEY = 'slot_sim_audio_v1';
const LEGACY_SFX_MUTED_KEY = 'slot-tech-sim-sfx-muted';

export type SfxCue =
  | 'ka_ching'
  | 'fix_pop'
  | 'clutch_save'
  | 'jackpot_fanfare'
  | 'tilt_buzz'
  | 'spark_zap'
  | 'pa_chime'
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

export interface AudioPrefs {
  readonly muted: boolean;
  readonly volume: number;
  readonly paEnabled: boolean;
}

const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  muted: false,
  volume: 0.8,
  paEnabled: true,
};

const KA_CHING_COOLDOWN_MS = 350;
const COMBO_WINDOW_MS = 3000;

interface ToneNote {
  readonly freq: number;
  readonly endFreq?: number;
  readonly delay: number;
  readonly dur: number;
  readonly gain: number;
  readonly type: OscillatorType;
}

let audioCtx: AudioContext | null = null;
let audioPrefs: AudioPrefs = loadInitialPrefs();
let audioSuppressed = false;
let unlockInstalled = false;
let lastKaChingMs = -Infinity;
let lastKaChingComboMs = -Infinity;
let kaChingCombo = 0;
let lastFixPopComboMs = -Infinity;
let fixPopCombo = 0;

function clampVolume(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_AUDIO_PREFS.volume;
  return Math.max(0, Math.min(1, raw));
}

function loadInitialPrefs(): AudioPrefs {
  try {
    const store = globalThis.localStorage;
    if (!store) return DEFAULT_AUDIO_PREFS;
    const raw = store.getItem(AUDIO_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        return {
          muted: typeof obj.muted === 'boolean' ? obj.muted : DEFAULT_AUDIO_PREFS.muted,
          volume: typeof obj.volume === 'number' ? clampVolume(obj.volume) : DEFAULT_AUDIO_PREFS.volume,
          paEnabled: typeof obj.paEnabled === 'boolean' ? obj.paEnabled : DEFAULT_AUDIO_PREFS.paEnabled,
        };
      }
    }
    const legacyMuted = store.getItem(LEGACY_SFX_MUTED_KEY) === 'true';
    return { ...DEFAULT_AUDIO_PREFS, muted: legacyMuted };
  } catch {
    return DEFAULT_AUDIO_PREFS;
  }
}

function persistPrefs(): void {
  try {
    const store = globalThis.localStorage;
    if (!store) return;
    store.setItem(AUDIO_PREFS_STORAGE_KEY, JSON.stringify(audioPrefs));
    store.setItem(LEGACY_SFX_MUTED_KEY, String(audioPrefs.muted));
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
    return audioCtx;
  } catch {
    return null;
  }
}

function unlockAudio(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Ignore autoplay rejection until the next valid user gesture.
    });
  }
}

export function initAudioUnlock(): void {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const handleGesture = (): void => {
    unlockAudio();
  };
  window.addEventListener('pointerdown', handleGesture, { passive: true });
  window.addEventListener('keydown', handleGesture, { passive: true });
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
  if (!muted) unlockAudio();
}

export function setSfxMuted(muted: boolean): void {
  setMuted(muted);
}

export function setVolume(volume: number): void {
  audioPrefs = { ...audioPrefs, volume: clampVolume(volume) };
  persistPrefs();
}

export function setPaEnabled(enabled: boolean): void {
  audioPrefs = { ...audioPrefs, paEnabled: enabled };
  persistPrefs();
}

export function setAudioSuppressed(suppressed: boolean): void {
  audioSuppressed = suppressed;
}

export function isAudioSuppressed(): boolean {
  return audioSuppressed;
}

function scheduleNotes(ctx: AudioContext, notes: readonly ToneNote[], volumeScale: number): void {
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
    gain.connect(ctx.destination);
    osc.start(base + n.delay);
    osc.stop(base + n.delay + n.dur + 0.015);
  }
}

function scheduleNoiseBurst(ctx: AudioContext, durationSec: number, gainPeak: number): void {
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
  filter.frequency.setValueAtTime(2100, ctx.currentTime);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.0002, gainPeak), ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(ctx.currentTime);
  src.stop(ctx.currentTime + durationSec + 0.01);
}

export function playSfx(name: SfxCue, opts?: { combo?: number; nowMs?: number }): boolean {
  if (audioSuppressed || audioPrefs.muted || audioPrefs.volume <= 0) {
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
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Ignore autoplay rejection before user gesture.
    });
    return false;
  }

  const vol = audioPrefs.volume;
  try {
    switch (name) {
      case 'ka_ching':
        scheduleNotes(ctx, [
          { freq: 987.77 * pitch, delay: 0, dur: 0.07, gain: 0.05, type: 'triangle' },
          { freq: 1318.51 * pitch, delay: 0.055, dur: 0.14, gain: 0.06, type: 'sine' },
        ], vol);
        break;
      case 'fix_pop':
        scheduleNotes(ctx, [
          { freq: 440 * pitch, endFreq: 784 * pitch, delay: 0, dur: 0.1, gain: 0.065, type: 'sine' },
          { freq: 1046.5 * pitch, delay: 0.06, dur: 0.09, gain: 0.04, type: 'triangle' },
        ], vol);
        break;
      case 'clutch_save':
        scheduleNotes(ctx, [
          { freq: 523.25, delay: 0, dur: 0.08, gain: 0.055, type: 'triangle' },
          { freq: 659.25, delay: 0.06, dur: 0.08, gain: 0.06, type: 'triangle' },
          { freq: 1046.5, delay: 0.12, dur: 0.2, gain: 0.07, type: 'sine' },
        ], vol);
        break;
      case 'jackpot_fanfare':
        scheduleNotes(ctx, [
          { freq: 523.25, delay: 0, dur: 0.13, gain: 0.065, type: 'triangle' },
          { freq: 659.25, delay: 0.085, dur: 0.13, gain: 0.065, type: 'triangle' },
          { freq: 783.99, delay: 0.17, dur: 0.13, gain: 0.07, type: 'triangle' },
          { freq: 1046.5, delay: 0.26, dur: 0.34, gain: 0.08, type: 'sine' },
          { freq: 1318.51, delay: 0.3, dur: 0.28, gain: 0.045, type: 'sine' },
        ], vol);
        break;
      case 'tilt_buzz':
        scheduleNotes(ctx, [
          { freq: 175, endFreq: 135, delay: 0, dur: 0.1, gain: 0.06, type: 'sawtooth' },
          { freq: 155, endFreq: 115, delay: 0.12, dur: 0.11, gain: 0.055, type: 'sawtooth' },
        ], vol);
        break;
      case 'spark_zap':
        scheduleNoiseBurst(ctx, 0.11, 0.055 * vol);
        scheduleNotes(ctx, [
          { freq: 1400, endFreq: 190, delay: 0, dur: 0.09, gain: 0.05, type: 'sawtooth' },
        ], vol);
        break;
      case 'pa_chime':
        scheduleNotes(ctx, [
          { freq: 783.99, delay: 0, dur: 0.22, gain: 0.055, type: 'sine' },
          { freq: 659.25, delay: 0.2, dur: 0.3, gain: 0.05, type: 'sine' },
        ], vol);
        break;
      case 'drop_thud':
        scheduleNotes(ctx, [
          { freq: 165, endFreq: 55, delay: 0, dur: 0.09, gain: 0.075, type: 'sine' },
        ], vol);
        break;
    }
    return true;
  } catch {
    return false;
  }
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
