import { describe, expect, it } from 'vitest';
import {
  getNeuralBackendPreference,
  makeRadioClipCacheKey,
  setNeuralBackendPreference,
} from './radioAudio';
import { getRadioBackendCacheTag, validateSynthesisWaveform } from './radioPcm';

describe('Task 52.2: WebGPU waveform health probe & backend-tagged cache keys', () => {
  it('accepts clean speech-range waveforms', () => {
    const sr = 24000;
    const pcm = new Float32Array(sr / 2);
    for (let i = 0; i < pcm.length; i += 1) {
      pcm[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.45;
    }
    const res = validateSynthesisWaveform(pcm);
    expect(res.ok).toBe(true);
    expect(res.hasNonFinite).toBe(false);
    expect(res.peakAbs).toBeCloseTo(0.45, 2);
    expect(res.clippedRatio).toBe(0);
    expect(res.reason).toBeUndefined();
  });

  it('rejects empty, silent, non-finite, peak-overflow, and excessively clipped PCM', () => {
    expect(validateSynthesisWaveform(new Float32Array(0)).reason).toBe('empty_output');
    expect(validateSynthesisWaveform(new Float32Array(1024)).reason).toBe('silent_output');

    const withNaN = new Float32Array(256).fill(0.2);
    withNaN[42] = Number.NaN;
    expect(validateSynthesisWaveform(withNaN)).toMatchObject({
      ok: false,
      hasNonFinite: true,
      reason: 'non_finite_samples',
    });

    // Simulate Windows WebGPU ConvTranspose vocoder explosion.
    const spike = new Float32Array(256).fill(0.2);
    spike[100] = 312.5;
    expect(validateSynthesisWaveform(spike)).toMatchObject({
      ok: false,
      reason: 'peak_overflow',
    });

    // Excessive clipping (> 5% of samples above 1.05 without hitting 2.0).
    const clipped = new Float32Array(200).fill(0.3);
    for (let i = 0; i < 20; i += 1) clipped[i] = 1.25;
    expect(validateSynthesisWaveform(clipped)).toMatchObject({
      ok: false,
      reason: 'excessive_clipping',
    });
  });

  it('distinguishes crisp high-frequency speech-like PCM from muffled low-hf rumble when minHfRatio is set', () => {
    const sr = 24000;
    const muffled = new Float32Array(sr / 2);
    const crisp = new Float32Array(sr / 2);
    for (let i = 0; i < muffled.length; i += 1) {
      // 180 Hz rumble only -> very low first-difference ratio
      muffled[i] = Math.sin((2 * Math.PI * 180 * i) / sr) * 0.45;
      // Mixed speech-like harmonic + consonant energy -> higher first-difference ratio
      crisp[i] =
        Math.sin((2 * Math.PI * 300 * i) / sr) * 0.25 +
        Math.sin((2 * Math.PI * 2400 * i) / sr) * 0.25;
    }

    const muffledRes = validateSynthesisWaveform(muffled, { minHfRatio: 0.14 });
    expect(muffledRes.ok).toBe(false);
    expect(muffledRes.reason).toBe('muffled_low_hf');
    expect(muffledRes.hfRatio).toBeLessThan(0.14);

    const crispRes = validateSynthesisWaveform(crisp, { minHfRatio: 0.14 });
    expect(crispRes.ok).toBe(true);
    expect(crispRes.hfRatio).toBeGreaterThan(0.14);
  });

  it('produces distinct backend cache tags and non-colliding clip cache keys', () => {
    expect(getRadioBackendCacheTag('webgpu')).toBe('webgpu-fp32');
    expect(getRadioBackendCacheTag('wasm')).toBe('wasm-q8');
    expect(getRadioBackendCacheTag(undefined)).toBe('wasm-q8');

    const gpuKey = makeRadioClipCacheKey('af_heart', 1.0, 'Copy.', {
      modelId: getRadioBackendCacheTag('webgpu'),
    });
    const wasmKey = makeRadioClipCacheKey('af_heart', 1.0, 'Copy.', {
      modelId: getRadioBackendCacheTag('wasm'),
    });
    const legacyKey = makeRadioClipCacheKey('af_heart', 1.0, 'Copy.');

    expect(gpuKey).not.toBe(wasmKey);
    expect(gpuKey).not.toBe(legacyKey);
    expect(wasmKey).not.toBe(legacyKey);
  });

  it('updates neural backend preference safely in headless mode', () => {
    expect(getNeuralBackendPreference()).toBe('auto');
    setNeuralBackendPreference('wasm');
    expect(getNeuralBackendPreference()).toBe('wasm');
    setNeuralBackendPreference('webgpu');
    expect(getNeuralBackendPreference()).toBe('webgpu');
    setNeuralBackendPreference('auto');
    expect(getNeuralBackendPreference()).toBe('auto');
  });
});
