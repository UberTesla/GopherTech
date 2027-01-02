export type AudioBusId = 'master' | 'music' | 'ambience' | 'sfx' | 'pa' | 'radio';

export interface AudioBusPrefs {
  readonly muted: boolean;
  readonly masterVolume: number;
  readonly volume: number;
  readonly sfxEnabled: boolean;
  readonly musicEnabled: boolean;
  readonly musicVolume: number;
  readonly ambienceEnabled: boolean;
  readonly ambienceVolume: number;
  readonly paEnabled: boolean;
  readonly paVolume: number;
  readonly radioEnabled: boolean;
  readonly radioVolume: number;
}

export interface SpatialSfxInput {
  readonly distanceTiles?: number;
  readonly cameraZoom?: number;
}

export interface BusRoutingProfile {
  readonly channel: 'pa' | 'radio';
  readonly busId: 'pa_room_reverb' | 'radio_squelch';
  readonly usesRoomReverb: boolean;
  readonly usesRadioSquelch: boolean;
  readonly highpassHz: number;
  readonly lowpassHz: number;
  readonly wetMix: number;
  readonly decaySec: number;
}

export interface PaRoomReverbBus {
  readonly input: AudioNode;
  readonly output: GainNode;
  readonly dispose: () => void;
}

export const AUDIO_BUS_CONFIG = {
  defaults: {
    masterVolume: 1.0,
    sfxEnabled: true,
    sfxVolume: 0.8,
    musicEnabled: true,
    musicVolume: 0.25,
    ambienceEnabled: true,
    ambienceVolume: 0.45,
    paVolume: 0.9,
    radioVolume: 0.85,
  },
  paRoomReverb: {
    wetMix: 0.22,
    dryMix: 0.85,
    decaySec: 0.55,
    preDelaySec: 0.018,
    highpassHz: 180,
    lowpassHz: 4200,
    chimeGainRatio: 0.52,
    subtleChimeRatio: 0.6,
    voiceMakeupGain: 1.0,
    roomBedBaseGain: 0.008,
    roomBedLowpassHz: 650,
  },
  radioSquelch: {
    highpassHz: 320,
    lowpassHz: 3200,
    bandpassHz: 1450,
  },
  spatialSfx: {
    referenceZoom: 1.0,
    minZoom: 0.45,
    maxZoom: 1.6,
    zoomedOutFloor: 0.22,
    maxDistanceTiles: 14,
    minDistanceGain: 0.15,
  },
} as const;

export function clampAudioUnit(raw: number, fallback: number): number {
  if (!Number.isFinite(raw)) return fallback;
  return Math.max(0, Math.min(1, raw));
}

export function computeBusGain(bus: AudioBusId, prefs: AudioBusPrefs): number {
  if (prefs.muted) return 0;
  const master = clampAudioUnit(prefs.masterVolume, AUDIO_BUS_CONFIG.defaults.masterVolume);
  switch (bus) {
    case 'master':
      return master;
    case 'sfx':
      return prefs.sfxEnabled
        ? master * clampAudioUnit(prefs.volume, AUDIO_BUS_CONFIG.defaults.sfxVolume)
        : 0;
    case 'music':
      return prefs.musicEnabled
        ? master * clampAudioUnit(prefs.musicVolume, AUDIO_BUS_CONFIG.defaults.musicVolume)
        : 0;
    case 'ambience':
      return prefs.ambienceEnabled
        ? master * clampAudioUnit(prefs.ambienceVolume, AUDIO_BUS_CONFIG.defaults.ambienceVolume)
        : 0;
    case 'pa':
      return prefs.paEnabled
        ? master * clampAudioUnit(prefs.paVolume, AUDIO_BUS_CONFIG.defaults.paVolume)
        : 0;
    case 'radio':
      return prefs.radioEnabled
        ? master * clampAudioUnit(prefs.radioVolume, AUDIO_BUS_CONFIG.defaults.radioVolume)
        : 0;
  }
}

export function computeSpatialSfxAttenuation(opts?: SpatialSfxInput): number {
  if (!opts) return 1;
  const cfg = AUDIO_BUS_CONFIG.spatialSfx;

  let distFactor = 1;
  if (typeof opts.distanceTiles === 'number' && Number.isFinite(opts.distanceTiles) && opts.distanceTiles > 0) {
    const t = Math.max(0, Math.min(1, opts.distanceTiles / cfg.maxDistanceTiles));
    distFactor = 1 - t * (1 - cfg.minDistanceGain);
  }

  let zoomFactor = 1;
  if (typeof opts.cameraZoom === 'number' && Number.isFinite(opts.cameraZoom)) {
    if (opts.cameraZoom < cfg.referenceZoom) {
      const span = Math.max(0.01, cfg.referenceZoom - cfg.minZoom);
      const t = Math.max(0, Math.min(1, (cfg.referenceZoom - opts.cameraZoom) / span));
      zoomFactor = 1 - t * (1 - cfg.zoomedOutFloor);
    } else {
      zoomFactor = 1;
    }
  }

  return clampAudioUnit(distFactor * zoomFactor, 1);
}

export function getBusRoutingProfile(channel: 'pa' | 'radio'): BusRoutingProfile {
  if (channel === 'pa') {
    const p = AUDIO_BUS_CONFIG.paRoomReverb;
    return {
      channel: 'pa',
      busId: 'pa_room_reverb',
      usesRoomReverb: true,
      usesRadioSquelch: false,
      highpassHz: p.highpassHz,
      lowpassHz: p.lowpassHz,
      wetMix: p.wetMix,
      decaySec: p.decaySec,
    };
  }
  const r = AUDIO_BUS_CONFIG.radioSquelch;
  return {
    channel: 'radio',
    busId: 'radio_squelch',
    usesRoomReverb: false,
    usesRadioSquelch: true,
    highpassHz: r.highpassHz,
    lowpassHz: r.lowpassHz,
    wetMix: 0,
    decaySec: 0,
  };
}

/**
 * Balances PA chime level directly against announcement voice gain so chimes
 * complement speech in the hall instead of spiking louder than the voice.
 */
export function computeBalancedPaChimeGain(paVoiceGain: number, subtle = false): number {
  const safeVoice = clampAudioUnit(paVoiceGain, 0);
  const cfg = AUDIO_BUS_CONFIG.paRoomReverb;
  const scaled = safeVoice * cfg.chimeGainRatio * (subtle ? cfg.subtleChimeRatio : 1);
  return Math.min(safeVoice, Math.max(0, scaled));
}

export function buildSyntheticRoomImpulse(
  ctx: AudioContext,
  decaySec = AUDIO_BUS_CONFIG.paRoomReverb.decaySec,
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const safeDecay = Math.max(0.15, Math.min(1.5, Number.isFinite(decaySec) ? decaySec : 0.55));
  const length = Math.max(1, Math.floor(sampleRate * safeDecay));
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch);
    // Deterministic LCG noise per channel for soft, consistent hall diffuse tail.
    let seed = ch === 0 ? 0x13579bdf : 0x2468ace1;
    let smoothed = 0;
    for (let i = 0; i < length; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      const progress = i / length;
      const env = Math.pow(1 - progress, 2.8);
      // Gentle high-frequency damping so tail reads warm like a carpeted casino hall.
      smoothed = smoothed * 0.45 + white * 0.55;
      data[i] = smoothed * env * 0.55;
    }
  }
  return impulse;
}

export function createPaRoomReverbBus(
  ctx: AudioContext,
  destination: AudioNode,
  gainValue = 1,
): PaRoomReverbBus {
  const cfg = AUDIO_BUS_CONFIG.paRoomReverb;
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(cfg.highpassHz, ctx.currentTime);
  highpass.Q.setValueAtTime(0.6, ctx.currentTime);

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.setValueAtTime(cfg.lowpassHz, ctx.currentTime);
  lowpass.Q.setValueAtTime(0.55, ctx.currentTime);

  const dryGain = ctx.createGain();
  dryGain.gain.setValueAtTime(cfg.dryMix, ctx.currentTime);

  const output = ctx.createGain();
  output.gain.setValueAtTime(clampAudioUnit(gainValue, 1), ctx.currentTime);

  highpass.connect(lowpass);
  lowpass.connect(dryGain);
  dryGain.connect(output);
  output.connect(destination);

  let delay: DelayNode | null = null;
  let convolver: ConvolverNode | null = null;
  let wetGain: GainNode | null = null;

  try {
    if (typeof ctx.createConvolver === 'function') {
      convolver = ctx.createConvolver();
      convolver.buffer = buildSyntheticRoomImpulse(ctx, cfg.decaySec);
      wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(cfg.wetMix, ctx.currentTime);
      if (typeof ctx.createDelay === 'function') {
        delay = ctx.createDelay(0.1);
        delay.delayTime.setValueAtTime(cfg.preDelaySec, ctx.currentTime);
        lowpass.connect(delay);
        delay.connect(convolver);
      } else {
        lowpass.connect(convolver);
      }
      convolver.connect(wetGain);
      wetGain.connect(output);
    }
  } catch {
    // Gracefully stay dry-only if convolver/delay is unsupported.
  }

  return {
    input: highpass,
    output,
    dispose: () => {
      try {
        highpass.disconnect();
        lowpass.disconnect();
        dryGain.disconnect();
        delay?.disconnect();
        convolver?.disconnect();
        wetGain?.disconnect();
        output.disconnect();
      } catch {
        // Ignore disconnect errors during teardown.
      }
    },
  };
}
