import type { SimEventKind } from '../sim/types';

const SFX_MUTED_KEY = 'slot-tech-sim-sfx-muted';

interface ToneSpec {
  readonly freq: number;
  readonly endFreq?: number;
  readonly durationSec: number;
  readonly gain: number;
  readonly type: OscillatorType;
}

const EVENT_TONES: Readonly<Record<SimEventKind, ToneSpec>> = {
  cash: { freq: 880, endFreq: 1175, durationSec: 0.08, gain: 0.04, type: 'triangle' },
  repair: { freq: 523, endFreq: 784, durationSec: 0.14, gain: 0.06, type: 'sine' },
  warn: { freq: 440, endFreq: 392, durationSec: 0.11, gain: 0.045, type: 'triangle' },
  error: { freq: 240, endFreq: 170, durationSec: 0.18, gain: 0.065, type: 'sawtooth' },
};

let audioCtx: AudioContext | null = null;
let sfxMuted = loadInitialMuted();
let unlockInstalled = false;

function loadInitialMuted(): boolean {
  try {
    return globalThis.localStorage?.getItem(SFX_MUTED_KEY) === 'true';
  } catch {
    return false;
  }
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

export function isSfxMuted(): boolean {
  return sfxMuted;
}

export function setSfxMuted(muted: boolean): void {
  sfxMuted = muted;
  try {
    globalThis.localStorage?.setItem(SFX_MUTED_KEY, String(muted));
  } catch {
    // Ignore storage write errors in restricted browsing contexts.
  }
  if (!muted) {
    unlockAudio();
  }
}

function playNoteSequence(
  ctx: AudioContext,
  notes: readonly { freq: number; delay: number; dur: number; gain: number; type: OscillatorType }[],
): void {
  const base = ctx.currentTime;
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.freq, base + n.delay);
    gain.gain.setValueAtTime(n.gain, base + n.delay);
    gain.gain.exponentialRampToValueAtTime(0.0001, base + n.delay + n.dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(base + n.delay);
    osc.stop(base + n.delay + n.dur + 0.01);
  }
}

export function playEventSfx(kind: SimEventKind, text?: string): void {
  if (sfxMuted) return;
  const ctx = ensureAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Ignore autoplay rejection before user gesture.
    });
    return;
  }

  try {
    if (kind === 'cash' && text && /^\+\$[\d,]+!$/.test(text)) {
      const amount = Number(text.replace(/[^0-9]/g, ''));
      if (amount >= 1200) {
        playNoteSequence(ctx, [
          { freq: 523.25, delay: 0, dur: 0.14, gain: 0.06, type: 'triangle' },
          { freq: 659.25, delay: 0.09, dur: 0.14, gain: 0.06, type: 'triangle' },
          { freq: 783.99, delay: 0.18, dur: 0.14, gain: 0.065, type: 'triangle' },
          { freq: 1046.5, delay: 0.27, dur: 0.3, gain: 0.075, type: 'sine' },
        ]);
        return;
      }
      if (amount >= 50) {
        playNoteSequence(ctx, [
          { freq: 783.99, delay: 0, dur: 0.09, gain: 0.05, type: 'triangle' },
          { freq: 1174.66, delay: 0.07, dur: 0.14, gain: 0.055, type: 'triangle' },
        ]);
        return;
      }
    }

    const spec = EVENT_TONES[kind];
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = spec.type;
    osc.frequency.setValueAtTime(spec.freq, now);
    if (spec.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(spec.endFreq, now + spec.durationSec);
    }

    gain.gain.setValueAtTime(spec.gain, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + spec.durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + spec.durationSec + 0.01);
  } catch {
    // Never let audio playback errors disrupt simulation ticks.
  }
}
