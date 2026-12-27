export interface TrimSilenceOptions {
  /** Absolute sample amplitude threshold below which audio counts as silence. Defaults to 0.008 (~-42 dB). */
  readonly threshold?: number;
  /** Natural silence padding kept at both ends (seconds). Defaults to 0.014 (14ms). */
  readonly padSec?: number;
  /** Linear fade-in/out applied at trimmed edges (seconds) to avoid clicks. Defaults to 0.004 (4ms). */
  readonly fadeSec?: number;
}

const DEFAULT_THRESHOLD = 0.008;
const DEFAULT_PAD_SEC = 0.014;
const DEFAULT_FADE_SEC = 0.004;
const MAX_SILENT_FALLBACK_SEC = 0.05;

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
  const threshold = Math.max(0, opts.threshold ?? DEFAULT_THRESHOLD);
  const padSamples = Math.max(0, Math.round(sr * Math.max(0, opts.padSec ?? DEFAULT_PAD_SEC)));
  const fadeSamples = Math.max(0, Math.round(sr * Math.max(0, opts.fadeSec ?? DEFAULT_FADE_SEC)));

  let first = -1;
  for (let i = 0; i < len; i += 1) {
    if (Math.abs(samples[i]) >= threshold) {
      first = i;
      break;
    }
  }

  if (first === -1) {
    const keepLen = Math.min(len, Math.max(1, Math.round(sr * MAX_SILENT_FALLBACK_SEC)));
    const fallback = new Float32Array(keepLen);
    fallback.set(samples.subarray(0, keepLen));
    return fallback;
  }

  let last = first;
  for (let i = len - 1; i > first; i -= 1) {
    if (Math.abs(samples[i]) >= threshold) {
      last = i;
      break;
    }
  }

  const start = Math.max(0, first - padSamples);
  const end = Math.min(len, last + 1 + padSamples);
  const out = new Float32Array(end - start);
  out.set(samples.subarray(start, end));

  const actualFade = Math.min(fadeSamples, Math.floor(out.length / 2));
  if (actualFade > 0) {
    for (let i = 0; i < actualFade; i += 1) {
      const gain = i / actualFade;
      out[i] *= gain;
      out[out.length - 1 - i] *= gain;
    }
  }

  return out;
}
