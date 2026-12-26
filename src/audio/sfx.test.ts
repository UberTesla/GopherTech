import { describe, expect, it } from 'vitest';
import {
  ALL_SFX_CUES,
  computeComboPitch,
  isAudioSuppressed,
  playSfx,
  setAudioSuppressed,
  shouldPlayThrottledSfx,
} from './sfx';

describe('sfx helpers & headless safety', () => {
  it('computes combo pitch scaling capped at combo 6', () => {
    expect(computeComboPitch(0)).toBeCloseTo(1.0);
    expect(computeComboPitch(1)).toBeCloseTo(1.06);
    expect(computeComboPitch(3)).toBeCloseTo(1.18);
    expect(computeComboPitch(6)).toBeCloseTo(1.36);
    expect(computeComboPitch(20)).toBeCloseTo(1.36);
    expect(computeComboPitch(-2)).toBeCloseTo(1.0);
  });

  it('gates throttled SFX cleanly', () => {
    expect(shouldPlayThrottledSfx(-Infinity, 0, 350)).toBe(true);
    expect(shouldPlayThrottledSfx(1000, 1200, 350)).toBe(false);
    expect(shouldPlayThrottledSfx(1000, 1349, 350)).toBe(false);
    expect(shouldPlayThrottledSfx(1000, 1350, 350)).toBe(true);
  });

  it('supports suppression and safe headless no-op playback for all 8 cues', () => {
    expect(ALL_SFX_CUES.length).toBe(8);
    setAudioSuppressed(true);
    expect(isAudioSuppressed()).toBe(true);
    for (const cue of ALL_SFX_CUES) {
      expect(playSfx(cue)).toBe(false);
    }
    setAudioSuppressed(false);
    expect(isAudioSuppressed()).toBe(false);
    // In headless Vitest without AudioContext, playSfx safely returns false without throwing
    expect(() => playSfx('jackpot_fanfare')).not.toThrow();
    expect(playSfx('jackpot_fanfare')).toBe(false);
  });
});
