import { getRadioMasterGain } from '../sfx';
import type { RadioRogerBeep } from '../sfx';
import { trimPcmSilence } from '../radioPcm';

export interface RadioBusNodes {
  readonly input: GainNode;
  readonly highpass: BiquadFilterNode;
  readonly lowpass: BiquadFilterNode;
  readonly compressor: DynamicsCompressorNode;
  readonly disconnect: () => void;
}

let noiseBuffer: AudioBuffer | null = null;
export function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    const length = Math.max(1, Math.floor((ctx.sampleRate || 44100) * 2));
    noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate || 44100);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
  }
  return noiseBuffer;
}

export function createRadioBus(ctx: AudioContext, lowFreq = 340, highFreq = 2900): RadioBusNodes {
  const input = ctx.createGain();
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(lowFreq, ctx.currentTime);

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.setValueAtTime(highFreq, ctx.currentTime);

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-24, ctx.currentTime);
  compressor.knee.setValueAtTime(12, ctx.currentTime);
  compressor.ratio.setValueAtTime(8, ctx.currentTime);
  compressor.attack.setValueAtTime(0.003, ctx.currentTime);
  compressor.release.setValueAtTime(0.12, ctx.currentTime);

  input.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(compressor);
  compressor.connect(getRadioMasterGain(ctx));

  return {
    input,
    highpass,
    lowpass,
    compressor,
    disconnect: () => {
      try {
        input.disconnect();
        highpass.disconnect();
        lowpass.disconnect();
        compressor.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
    },
  };
}

export function scheduleTone(
  ctx: AudioContext,
  dest: AudioNode,
  when: number,
  freq: number,
  dur: number,
  peakGain: number,
  type: OscillatorType = 'sine',
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, when);
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(peakGain, when + 0.003);
  gain.gain.setValueAtTime(peakGain, Math.max(when + 0.003, when + dur - 0.006));
  gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(when);
  osc.stop(when + dur + 0.01);
}

export function playSquelch(
  ctx: AudioContext,
  dest: AudioNode,
  when: number,
  isClosing: boolean,
  durationOverride?: number,
): number {
  const duration = durationOverride ?? (isClosing ? 0.065 : 0.045);
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(isClosing ? 1900 : 1400, when);
  filter.frequency.exponentialRampToValueAtTime(isClosing ? 850 : 2200, when + duration);
  filter.Q.setValueAtTime(2.2, when);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(0.18, when + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  src.start(when);
  src.stop(when + duration + 0.01);
  return duration;
}

export function playRogerBeep(
  ctx: AudioContext,
  dest: AudioNode,
  when: number,
  style: RadioRogerBeep,
): number {
  switch (style) {
    case 'off':
      return 0;
    case 'analog_click':
      return playSquelch(ctx, dest, when, true, 0.065);
    case 'motorola_tpt': {
      // Three-tone crisp Motorola talk-permit chirp (910 / 1360 / 1820 Hz)
      const tones = [910, 1360, 1820];
      let t = when;
      for (const freq of tones) {
        scheduleTone(ctx, dest, t, freq, 0.028, 0.14, 'square');
        t += 0.038;
      }
      const tail = playSquelch(ctx, dest, t, true, 0.04);
      return t + tail - when;
    }
    case 'motorola_mdc': {
      // Classic Motorola MDC-1200 digital data-burst squawk (1200 / 1800 Hz FSK)
      const bitDur = 0.0085;
      const pattern = [1200, 1800, 1200, 1800, 1800, 1200, 1800, 1200, 1200, 1800, 1200, 1800, 1800];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      let t = when;
      osc.frequency.setValueAtTime(pattern[0], t);
      for (let i = 1; i < pattern.length; i += 1) {
        t += bitDur;
        osc.frequency.setValueAtTime(pattern[i], t);
      }
      const burstDur = pattern.length * bitDur;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.linearRampToValueAtTime(0.11, when + 0.004);
      gain.gain.setValueAtTime(0.11, when + burstDur - 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + burstDur);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(when);
      osc.stop(when + burstDur + 0.01);
      const tail = playSquelch(ctx, dest, when + burstDur + 0.008, true, 0.04);
      return burstDur + 0.008 + tail;
    }
    case 'classic_k': {
      scheduleTone(ctx, dest, when, 1050, 0.075, 0.14, 'sine');
      const tail = playSquelch(ctx, dest, when + 0.08, true, 0.04);
      return 0.08 + tail;
    }
    case 'dual_pip': {
      scheduleTone(ctx, dest, when, 1480, 0.045, 0.12, 'triangle');
      scheduleTone(ctx, dest, when + 0.055, 1046, 0.045, 0.12, 'triangle');
      const tail = playSquelch(ctx, dest, when + 0.105, true, 0.04);
      return 0.105 + tail;
    }
  }
}

export function startHiss(
  ctx: AudioContext,
  dest: AudioNode,
  when: number,
  level = 0.025,
  stopAt?: number,
): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  src.loop = true;

  const safeLevel = Math.max(0, level);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, when);
  const fadeInEnd = when + 0.005;
  gain.gain.linearRampToValueAtTime(safeLevel, fadeInEnd);
  src.connect(gain);
  gain.connect(dest);
  src.start(when);
  if (stopAt !== undefined) {
    const safeStop = Math.max(fadeInEnd + 0.005, stopAt);
    const fadeOutStart = Math.max(fadeInEnd, safeStop - 0.01);
    gain.gain.setValueAtTime(safeLevel, fadeOutStart);
    gain.gain.linearRampToValueAtTime(0, safeStop);
    src.stop(safeStop);
  }
  return src;
}


export function spliceAudioBuffers(
  ctx: AudioContext,
  a: AudioBuffer,
  b: AudioBuffer,
  pauseSec: number,
): AudioBuffer {
  const sampleRate = a.sampleRate || ctx.sampleRate || 24000;
  const trimmedA = trimPcmSilence(a.getChannelData(0), sampleRate);
  const trimmedB = trimPcmSilence(b.getChannelData(0), b.sampleRate || sampleRate);
  const gapLen = Math.max(0, Math.round(sampleRate * Math.max(0, pauseSec)));
  const totalLen = trimmedA.length + gapLen + trimmedB.length;
  const out = ctx.createBuffer(1, Math.max(1, totalLen), sampleRate);
  const dest = out.getChannelData(0);
  dest.set(trimmedA, 0);
  dest.set(trimmedB.subarray(0, Math.min(trimmedB.length, Math.max(0, totalLen - trimmedA.length - gapLen))), trimmedA.length + gapLen);
  return out;
}


export function splicePcmChunks(
  chunks: readonly Float32Array[],
  sampleRate: number,
  pauseSecs: readonly number[],
  fallbackPauseSec = 0,
): Float32Array {
  const gapCount = Math.max(0, chunks.length - 1);
  const gapLens: number[] = [];
  let totalGapLen = 0;
  for (let i = 0; i < gapCount; i += 1) {
    const candidatePause = pauseSecs[i];
    const rawPause =
      typeof candidatePause === 'number' && Number.isFinite(candidatePause)
        ? candidatePause
        : fallbackPauseSec;
    const clampedPause = Math.max(0, Math.min(1.5, Number.isFinite(rawPause) ? rawPause : 0));
    const len = Math.max(0, Math.round(sampleRate * clampedPause));
    gapLens.push(len);
    totalGapLen += len;
  }
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0) + totalGapLen;
  const output = new Float32Array(Math.max(1, totalLen));
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    output.set(chunks[i], offset);
    offset += chunks[i].length + (gapLens[i] ?? 0);
  }
  return output;
}

