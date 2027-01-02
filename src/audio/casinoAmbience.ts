import { computeBusGain } from './audioBuses';
import {
  getAudioContext,
  getAudioPrefs,
  isAudioSuppressed,
  isAudioUnlocked,
  onAudioInterrupt,
  onAudioPrefsChange,
  onAudioUnlock,
  onSfxDuckChange,
} from './sfx';

export const AMBIENCE_CONFIG = {
  crowdBufferSec: 3.0,
  crowdFilterHz: 420,
  crowdBaseGain: 0.055,
  crowdActivityBoost: 0.06,
  hvacBaseHz: 60,
  hvacHarmonicHz: 120,
  hvacBaseGain: 0.008,
  hvacHarmonicGain: 0.004,
  distantChimeIntervalMs: 3600,
  distantChimeBaseChance: 0.3,
  distantChimeActivityBonus: 0.45,
  distantChimeGain: 0.018,
  distantChimeNotesHz: [783.99, 987.77, 1046.5, 1174.66, 1318.51, 1567.98] as readonly number[],
  musicChordIntervalMs: 4500,
  musicPadGain: 0.032,
  musicPadFilterHz: 950,
  musicChordsHz: [
    [220.0, 261.63, 329.63, 392.0], // Am7
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [196.0, 246.94, 293.66, 349.23], // G7
    [196.0, 261.63, 329.63, 392.0], // C/G
  ] as readonly (readonly number[])[],
  duckScale: 0.45,
  gainRampSec: 0.18,
} as const;

interface AmbienceEngineNodes {
  readonly ctx: AudioContext;
  readonly ambienceBus: GainNode;
  readonly musicBus: GainNode;
  readonly crowdSource: AudioBufferSourceNode;
  readonly crowdFilter: BiquadFilterNode;
  readonly crowdGain: GainNode;
  readonly hvacOscA: OscillatorNode;
  readonly hvacOscB: OscillatorNode;
  readonly hvacGainA: GainNode;
  readonly hvacGainB: GainNode;
}

let initialized = false;
let nodes: AmbienceEngineNodes | null = null;
let chimeTimer: number | null = null;
let musicTimer: number | null = null;
let chordIndex = 0;
let activityRatio = 0.35;
let ducked = false;
const unsubs: (() => void)[] = [];

function isTabHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden;
}

function createCrowdNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * AMBIENCE_CONFIG.crowdBufferSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  // Soft brown-noise curve for natural low casino floor murmur.
  let last = 0;
  let seed = 0x51a7b3cd;
  for (let i = 0; i < length; i += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    last = (last + 0.03 * white) / 1.03;
    data[i] = Math.max(-1, Math.min(1, last * 2.8));
  }
  return buffer;
}

function stopTimers(): void {
  if (chimeTimer !== null) {
    clearInterval(chimeTimer);
    chimeTimer = null;
  }
  if (musicTimer !== null) {
    clearInterval(musicTimer);
    musicTimer = null;
  }
}

function scheduleDistantChime(): void {
  if (!nodes || isAudioSuppressed() || isTabHidden()) return;
  const prefs = getAudioPrefs();
  if (computeBusGain('ambience', prefs) <= 0.005) return;
  const chance =
    AMBIENCE_CONFIG.distantChimeBaseChance +
    activityRatio * AMBIENCE_CONFIG.distantChimeActivityBonus;
  if (Math.random() > chance) return;

  const { ctx, ambienceBus } = nodes;
  if (ctx.state !== 'running') return;
  const pool = AMBIENCE_CONFIG.distantChimeNotesHz;
  const baseHz = pool[Math.floor(Math.random() * pool.length)];
  const secondHz = pool[(pool.indexOf(baseHz) + 2) % pool.length];
  const now = ctx.currentTime;

  try {
    for (const [offset, freq] of [
      [0, baseHz],
      [0.14, secondHz],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(AMBIENCE_CONFIG.distantChimeGain, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.55);
      osc.connect(gain);
      gain.connect(ambienceBus);
      osc.start(now + offset);
      osc.stop(now + offset + 0.58);
    }
  } catch {
    // Ignore transient scheduling errors.
  }
}

function playLoungeChord(): void {
  if (!nodes || isAudioSuppressed() || isTabHidden()) return;
  const prefs = getAudioPrefs();
  if (computeBusGain('music', prefs) <= 0.005) return;

  const { ctx, musicBus } = nodes;
  if (ctx.state !== 'running') return;
  const chord = AMBIENCE_CONFIG.musicChordsHz[chordIndex % AMBIENCE_CONFIG.musicChordsHz.length];
  chordIndex += 1;
  const now = ctx.currentTime;
  const durSec = AMBIENCE_CONFIG.musicChordIntervalMs / 1000;

  try {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(AMBIENCE_CONFIG.musicPadFilterHz, now);
    filter.Q.setValueAtTime(0.5, now);
    filter.connect(musicBus);

    for (let i = 0; i < chord.length; i += 1) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(chord[i], now);
      const peak = AMBIENCE_CONFIG.musicPadGain / chord.length;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.65);
      gain.gain.setValueAtTime(peak * 0.85, now + Math.max(0.8, durSec - 0.8));
      gain.gain.linearRampToValueAtTime(0.0001, now + durSec + 0.35);
      osc.connect(gain);
      gain.connect(filter);
      osc.start(now);
      osc.stop(now + durSec + 0.4);
    }
  } catch {
    // Ignore transient scheduling errors.
  }
}

function ensureNodes(): AmbienceEngineNodes | null {
  if (!isAudioUnlocked()) return null;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return null;
  if (nodes && nodes.ctx === ctx) return nodes;
  if (nodes) stopCasinoAmbience();

  try {
    const now = ctx.currentTime;
    const ambienceBus = ctx.createGain();
    ambienceBus.gain.setValueAtTime(0.0001, now);
    ambienceBus.connect(ctx.destination);

    const musicBus = ctx.createGain();
    musicBus.gain.setValueAtTime(0.0001, now);
    musicBus.connect(ctx.destination);

    const crowdSource = ctx.createBufferSource();
    crowdSource.buffer = createCrowdNoiseBuffer(ctx);
    crowdSource.loop = true;

    const crowdFilter = ctx.createBiquadFilter();
    crowdFilter.type = 'lowpass';
    crowdFilter.frequency.setValueAtTime(AMBIENCE_CONFIG.crowdFilterHz, now);
    crowdFilter.Q.setValueAtTime(0.6, now);

    const crowdGain = ctx.createGain();
    crowdGain.gain.setValueAtTime(
      AMBIENCE_CONFIG.crowdBaseGain + activityRatio * AMBIENCE_CONFIG.crowdActivityBoost,
      now,
    );

    crowdSource.connect(crowdFilter);
    crowdFilter.connect(crowdGain);
    crowdGain.connect(ambienceBus);
    crowdSource.start(now);

    const hvacOscA = ctx.createOscillator();
    hvacOscA.type = 'sine';
    hvacOscA.frequency.setValueAtTime(AMBIENCE_CONFIG.hvacBaseHz, now);
    const hvacGainA = ctx.createGain();
    hvacGainA.gain.setValueAtTime(AMBIENCE_CONFIG.hvacBaseGain, now);
    hvacOscA.connect(hvacGainA);
    hvacGainA.connect(ambienceBus);
    hvacOscA.start(now);

    const hvacOscB = ctx.createOscillator();
    hvacOscB.type = 'sine';
    hvacOscB.frequency.setValueAtTime(AMBIENCE_CONFIG.hvacHarmonicHz, now);
    const hvacGainB = ctx.createGain();
    hvacGainB.gain.setValueAtTime(AMBIENCE_CONFIG.hvacHarmonicGain, now);
    hvacOscB.connect(hvacGainB);
    hvacGainB.connect(ambienceBus);
    hvacOscB.start(now);

    nodes = {
      ctx,
      ambienceBus,
      musicBus,
      crowdSource,
      crowdFilter,
      crowdGain,
      hvacOscA,
      hvacOscB,
      hvacGainA,
      hvacGainB,
    };

    stopTimers();
    chimeTimer = setInterval(scheduleDistantChime, AMBIENCE_CONFIG.distantChimeIntervalMs) as unknown as number;
    musicTimer = setInterval(playLoungeChord, AMBIENCE_CONFIG.musicChordIntervalMs) as unknown as number;
    playLoungeChord();
    return nodes;
  } catch {
    stopCasinoAmbience();
    return null;
  }
}

export function syncCasinoAmbienceMix(): void {
  const prefs = getAudioPrefs();
  const suppress = isAudioSuppressed() || isTabHidden();
  const duck = ducked ? AMBIENCE_CONFIG.duckScale : 1;
  const targetAmbience = suppress ? 0 : computeBusGain('ambience', prefs) * duck;
  const targetMusic = suppress ? 0 : computeBusGain('music', prefs) * duck;

  if (!nodes && (targetAmbience > 0.001 || targetMusic > 0.001)) {
    ensureNodes();
  }
  if (!nodes) return;

  try {
    const now = nodes.ctx.currentTime;
    const tc = AMBIENCE_CONFIG.gainRampSec;
    nodes.ambienceBus.gain.setTargetAtTime(targetAmbience, now, tc);
    nodes.musicBus.gain.setTargetAtTime(targetMusic, now, tc);
    nodes.crowdGain.gain.setTargetAtTime(
      AMBIENCE_CONFIG.crowdBaseGain + activityRatio * AMBIENCE_CONFIG.crowdActivityBoost,
      now,
      0.35,
    );
  } catch {
    // Ignore live ramp errors if context is closing.
  }
}

export function updateAmbienceFloorActivity(activeMachines: number, totalMachines: number): void {
  if (!Number.isFinite(activeMachines) || !Number.isFinite(totalMachines) || totalMachines <= 0) {
    activityRatio = 0.25;
  } else {
    activityRatio = Math.max(0.1, Math.min(1, activeMachines / totalMachines));
  }
  if (nodes) {
    try {
      nodes.crowdGain.gain.setTargetAtTime(
        AMBIENCE_CONFIG.crowdBaseGain + activityRatio * AMBIENCE_CONFIG.crowdActivityBoost,
        nodes.ctx.currentTime,
        0.5,
      );
    } catch {
      // Ignore gain ramp errors.
    }
  }
}

export function stopCasinoAmbience(): void {
  stopTimers();
  const current = nodes;
  nodes = null;
  if (!current) return;
  try {
    current.crowdSource.stop();
    current.hvacOscA.stop();
    current.hvacOscB.stop();
  } catch {
    // Ignore already-stopped nodes.
  }
  try {
    current.crowdSource.disconnect();
    current.crowdFilter.disconnect();
    current.crowdGain.disconnect();
    current.hvacOscA.disconnect();
    current.hvacOscB.disconnect();
    current.hvacGainA.disconnect();
    current.hvacGainB.disconnect();
    current.ambienceBus.disconnect();
    current.musicBus.disconnect();
  } catch {
    // Ignore disconnect errors.
  }
}

export function initCasinoAmbience(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  unsubs.push(
    onAudioUnlock(() => {
      syncCasinoAmbienceMix();
    }),
  );
  unsubs.push(
    onAudioPrefsChange(() => {
      syncCasinoAmbienceMix();
    }),
  );
  unsubs.push(
    onSfxDuckChange((isDucked) => {
      ducked = isDucked;
      syncCasinoAmbienceMix();
    }),
  );
  unsubs.push(
    onAudioInterrupt(() => {
      if (isAudioSuppressed() || getAudioPrefs().muted) {
        syncCasinoAmbienceMix();
      }
    }),
  );

  const onVisibility = (): void => {
    syncCasinoAmbienceMix();
  };
  const onExit = (): void => {
    stopCasinoAmbience();
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    unsubs.push(() => document.removeEventListener('visibilitychange', onVisibility));
  }
  window.addEventListener('pagehide', onExit);
  window.addEventListener('beforeunload', onExit);
  unsubs.push(() => {
    window.removeEventListener('pagehide', onExit);
    window.removeEventListener('beforeunload', onExit);
  });

  syncCasinoAmbienceMix();
}
