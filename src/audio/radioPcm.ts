export type NeuralBackendPreference = 'auto' | 'wasm' | 'webgpu';

export interface WaveformHealthResult {
  readonly ok: boolean;
  readonly peakAbs: number;
  readonly rms: number;
  readonly clippedRatio: number;
  readonly hfRatio: number;
  readonly hasNonFinite: boolean;
  readonly reason?: string;
}

export interface ValidateWaveformOptions {
  /** Optional minimum first-difference RMS / signal RMS ratio to catch muffled/low-passed corruption. */
  readonly minHfRatio?: number;
}

export function getRadioBackendCacheTag(device?: 'webgpu' | 'wasm' | null): string {
  return device === 'webgpu' ? 'webgpu-fp32' : 'wasm-q8';
}

/**
 * Pure health probe for synthesized Kokoro PCM waveforms. Catches silent
 * `onnxruntime-web` WebGPU `ConvTranspose` corruption (NaN, extreme spikes
 * > 2.0, heavy clipping > 5% past 1.05, dead-silent outputs, or optional
 * low high-frequency clarity when `minHfRatio` is provided).
 */
export function validateSynthesisWaveform(
  samples: Float32Array,
  opts: ValidateWaveformOptions = {},
): WaveformHealthResult {
  const len = samples.length;
  if (len === 0) {
    return {
      ok: false,
      peakAbs: 0,
      rms: 0,
      clippedRatio: 0,
      hfRatio: 0,
      hasNonFinite: false,
      reason: 'empty_output',
    };
  }

  let hasNonFinite = false;
  let peakAbs = 0;
  let sumSq = 0;
  let diffSq = 0;
  let prevFinite: number | null = null;
  let clippedCount = 0;
  for (let i = 0; i < len; i += 1) {
    const v = samples[i];
    if (!Number.isFinite(v)) {
      hasNonFinite = true;
      prevFinite = null;
      continue;
    }
    const a = Math.abs(v);
    if (a > peakAbs) peakAbs = a;
    if (a > 1.05) clippedCount += 1;
    sumSq += v * v;
    if (prevFinite !== null) {
      const d = v - prevFinite;
      diffSq += d * d;
    }
    prevFinite = v;
  }

  const rms = Math.sqrt(sumSq / len);
  const clippedRatio = clippedCount / len;
  const diffRms = Math.sqrt(diffSq / Math.max(1, len - 1));
  const hfRatio = rms > 0 ? diffRms / rms : 0;

  if (hasNonFinite) {
    return { ok: false, peakAbs, rms, clippedRatio, hfRatio, hasNonFinite: true, reason: 'non_finite_samples' };
  }
  if (peakAbs > 2.0) {
    return { ok: false, peakAbs, rms, clippedRatio, hfRatio, hasNonFinite: false, reason: 'peak_overflow' };
  }
  if (clippedRatio > 0.05) {
    return { ok: false, peakAbs, rms, clippedRatio, hfRatio, hasNonFinite: false, reason: 'excessive_clipping' };
  }
  if (rms < 0.002) {
    return { ok: false, peakAbs, rms, clippedRatio, hfRatio, hasNonFinite: false, reason: 'silent_output' };
  }
  if (typeof opts.minHfRatio === 'number' && opts.minHfRatio > 0 && hfRatio < opts.minHfRatio) {
    return { ok: false, peakAbs, rms, clippedRatio, hfRatio, hasNonFinite: false, reason: 'muffled_low_hf' };
  }
  return { ok: true, peakAbs, rms, clippedRatio, hfRatio, hasNonFinite: false };
}

export interface TrimSilenceOptions {
  /** Absolute sample amplitude threshold for leading silence (and trailing unless trailingThresholdDb is set). Defaults to 0.008 (~-42 dB). */
  readonly threshold?: number;
  /** Optional tighter trailing silence threshold in dBFS (e.g. -26 dB for intros/openers). */
  readonly trailingThresholdDb?: number;
  /** Natural silence padding kept at leading edge (and trailing unless trailingPadSec is set), in seconds. Defaults to 0.014 (14ms). */
  readonly padSec?: number;
  /** Optional trailing silence padding (seconds). Defaults to padSec (or min(padSec, 0.006) when trailingThresholdDb is set). */
  readonly trailingPadSec?: number;
  /** Linear fade-in applied at leading edge (seconds). Defaults to 0.004 (4ms). */
  readonly fadeSec?: number;
  /** Optional linear fade-out applied at trailing edge (seconds). Defaults to max(fadeSec, 0.012) when trailingThresholdDb is set, else fadeSec. */
  readonly trailingFadeSec?: number;
  /** Minimum retained duration (seconds) to prevent over-trimming very quiet clips. Defaults to 0.12 (120ms) when trailingThresholdDb is set. */
  readonly minRetainedSec?: number;
}

const DEFAULT_THRESHOLD = 0.008;
const DEFAULT_PAD_SEC = 0.014;
const DEFAULT_TRAILING_PAD_SEC = 0.006;
const DEFAULT_FADE_SEC = 0.004;
const DEFAULT_TRAILING_FADE_SEC = 0.012;
const DEFAULT_MIN_RETAINED_SEC = 0.12;
const MAX_SILENT_FALLBACK_SEC = 0.05;

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function makeRadioClauseCacheKey(
  voice: string,
  speed: number,
  clause: string,
  trailingThresholdDb?: number,
): string {
  const speedTag = Number.isFinite(speed) ? speed.toFixed(2) : '1.00';
  const trimTag =
    typeof trailingThresholdDb === 'number' && Number.isFinite(trailingThresholdDb)
      ? `|trim:${Math.round(trailingThresholdDb)}`
      : '';
  return `${voice}|${speedTag}${trimTag}|${clause.trim()}`;
}

/**
 * Pure PCM trimmer that strips leading/trailing silence from a Float32Array
 * while keeping a small edge pad and short linear fade ramps so spliced clips
 * sit flush with zero clicks. Always returns a newly allocated Float32Array.
 */
export function trimPcmSilence(
  samples: Float32Array,
  sampleRate: number,
  opts: TrimSilenceOptions = {},
): Float32Array {
  const len = samples.length;
  if (len === 0) return new Float32Array(0);

  const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 24000;
  const leadingThreshold = Math.max(0, opts.threshold ?? DEFAULT_THRESHOLD);
  const hasTrailingDb =
    typeof opts.trailingThresholdDb === 'number' && Number.isFinite(opts.trailingThresholdDb);
  const trailingThreshold = hasTrailingDb
    ? Math.max(0, dbToLinear(opts.trailingThresholdDb!))
    : leadingThreshold;

  const padSec = Math.max(0, opts.padSec ?? DEFAULT_PAD_SEC);
  const trailingPadSec =
    opts.trailingPadSec !== undefined
      ? Math.max(0, opts.trailingPadSec)
      : hasTrailingDb
        ? Math.min(padSec, DEFAULT_TRAILING_PAD_SEC)
        : padSec;
  const fadeSec = Math.max(0, opts.fadeSec ?? DEFAULT_FADE_SEC);
  const trailingFadeSec =
    opts.trailingFadeSec !== undefined
      ? Math.max(0, opts.trailingFadeSec)
      : hasTrailingDb
        ? Math.max(fadeSec, DEFAULT_TRAILING_FADE_SEC)
        : fadeSec;
  const hasMinFloor =
    hasTrailingDb ||
    (typeof opts.minRetainedSec === 'number' && Number.isFinite(opts.minRetainedSec));
  const minRetainedSec = hasMinFloor
    ? Math.max(0, opts.minRetainedSec ?? DEFAULT_MIN_RETAINED_SEC)
    : 0;

  const padSamples = Math.max(0, Math.round(sr * padSec));
  const trailingPadSamples = Math.max(0, Math.round(sr * trailingPadSec));
  const leadFadeSamples = Math.max(0, Math.round(sr * fadeSec));
  const trailFadeSamples = Math.max(0, Math.round(sr * trailingFadeSec));
  const minRetainedSamples = Math.max(0, Math.round(sr * minRetainedSec));

  let first = -1;
  for (let i = 0; i < len; i += 1) {
    if (Math.abs(samples[i]) >= leadingThreshold) {
      first = i;
      break;
    }
  }

  if (first === -1) {
    const fallbackSec = hasMinFloor
      ? Math.max(MAX_SILENT_FALLBACK_SEC, minRetainedSec)
      : MAX_SILENT_FALLBACK_SEC;
    const keepLen = Math.min(len, Math.max(1, Math.round(sr * fallbackSec)));
    const fallback = new Float32Array(keepLen);
    fallback.set(samples.subarray(0, keepLen));
    if (hasMinFloor) {
      const actualLeadFade = Math.min(leadFadeSamples, Math.floor(fallback.length / 2));
      const actualTrailFade = Math.min(trailFadeSamples, fallback.length - actualLeadFade);
      for (let i = 0; i < actualLeadFade; i += 1) {
        fallback[i] *= i / actualLeadFade;
      }
      for (let i = 0; i < actualTrailFade; i += 1) {
        fallback[fallback.length - 1 - i] *= i / actualTrailFade;
      }
    }
    return fallback;
  }

  let lastBase = first;
  for (let i = len - 1; i > first; i -= 1) {
    if (Math.abs(samples[i]) >= leadingThreshold) {
      lastBase = i;
      break;
    }
  }

  let lastTight = first;
  for (let i = lastBase; i > first; i -= 1) {
    if (Math.abs(samples[i]) >= trailingThreshold) {
      lastTight = i;
      break;
    }
  }

  const start = Math.max(0, first - padSamples);
  const baseEnd = Math.min(len, lastBase + 1 + padSamples);
  let end = Math.min(len, lastTight + 1 + trailingPadSamples);
  if (minRetainedSamples > 0) {
    const floorEnd = Math.min(Math.max(baseEnd, end), start + minRetainedSamples);
    end = Math.max(end, floorEnd);
  }

  const out = new Float32Array(Math.max(1, end - start));
  out.set(samples.subarray(start, end));

  const actualLeadFade = Math.min(leadFadeSamples, Math.floor(out.length / 2));
  const actualTrailFade = Math.min(trailFadeSamples, out.length - actualLeadFade);
  if (actualLeadFade > 0) {
    for (let i = 0; i < actualLeadFade; i += 1) {
      out[i] *= i / actualLeadFade;
    }
  }
  if (actualTrailFade > 0) {
    for (let i = 0; i < actualTrailFade; i += 1) {
      out[out.length - 1 - i] *= i / actualTrailFade;
    }
  }

  return out;
}
