import { describe, expect, it } from 'vitest';
import {
  ALL_SFX_CUES,
  DEFAULT_AUDIO_PREFS,
  PA_INTERCOM_CUES,
  computeComboPitch,
  isAudioSuppressed,
  playSfx,
  sanitizeAudioPrefs,
  setAudioSuppressed,
  setSfxDucked,
  shouldPlayThrottledSfx,
  startPaIntercomBed,
  stopPaIntercomBed,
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

  it('sanitizes legacy and out-of-range slot_sim_audio_v1 payloads safely', () => {
    expect(sanitizeAudioPrefs(null)).toEqual(DEFAULT_AUDIO_PREFS);
    expect(sanitizeAudioPrefs([])).toEqual(DEFAULT_AUDIO_PREFS);

    // Legacy v1 object with only muted, volume, paEnabled
    const legacy = sanitizeAudioPrefs({ muted: true, volume: 0.4, paEnabled: false });
    expect(legacy).toEqual({
      ...DEFAULT_AUDIO_PREFS,
      muted: true,
      volume: 0.4,
      paEnabled: false,
    });

    // Out-of-range numeric values & legacy removed PA TTS fields ignored safely
    const clamped = sanitizeAudioPrefs({
      muted: 'yes',
      masterVolume: 3,
      volume: 5,
      sfxEnabled: 'nope',
      musicEnabled: false,
      musicVolume: -1,
      ambienceEnabled: 'yes',
      ambienceVolume: 4,
      paEnabled: 1,
      paVoiceEnabled: false,
      paVolume: -2,
      paVoiceUri: 'legacy-voice',
      paRate: 3,
      paPitch: 0.2,
      paIntercomFx: false,
      radioEnabled: false,
      radioVolume: 2.5,
      radioEnhancedVoices: true,
      radioRogerBeep: 'motorola_mdc',
    });
    expect(clamped).toEqual({
      muted: DEFAULT_AUDIO_PREFS.muted,
      masterVolume: 1,
      volume: 1,
      sfxEnabled: DEFAULT_AUDIO_PREFS.sfxEnabled,
      musicEnabled: false,
      musicVolume: 0,
      ambienceEnabled: DEFAULT_AUDIO_PREFS.ambienceEnabled,
      ambienceVolume: 1,
      paEnabled: DEFAULT_AUDIO_PREFS.paEnabled,
      paVoiceEnabled: false,
      paVolume: 0,
      paIntercomFx: false,
      radioEnabled: false,
      radioVolume: 1,
      radioEnhancedVoices: true,
      radioRogerBeep: 'motorola_mdc',
    });

    // Invalid roger beep falls back to default
    expect(sanitizeAudioPrefs({ radioRogerBeep: 'laser_pew' }).radioRogerBeep).toBe(
      DEFAULT_AUDIO_PREFS.radioRogerBeep,
    );

    // Non-finite numbers fall back to defaults
    const nonFinite = sanitizeAudioPrefs({
      masterVolume: Number.NaN,
      volume: Number.NaN,
      musicVolume: Infinity,
      ambienceVolume: -Infinity,
      paVolume: Infinity,
      radioVolume: Number.NaN,
    });
    expect(nonFinite.masterVolume).toBe(DEFAULT_AUDIO_PREFS.masterVolume);
    expect(nonFinite.volume).toBe(DEFAULT_AUDIO_PREFS.volume);
    expect(nonFinite.musicVolume).toBe(DEFAULT_AUDIO_PREFS.musicVolume);
    expect(nonFinite.ambienceVolume).toBe(DEFAULT_AUDIO_PREFS.ambienceVolume);
    expect(nonFinite.paVolume).toBe(DEFAULT_AUDIO_PREFS.paVolume);
    expect(nonFinite.radioVolume).toBe(DEFAULT_AUDIO_PREFS.radioVolume);
  });

  it('supports suppression and safe headless no-op playback for all cues & intercom FX', () => {
    expect(ALL_SFX_CUES.length).toBe(8);
    expect(PA_INTERCOM_CUES).toContain('pa_key_open');
    expect(PA_INTERCOM_CUES).toContain('pa_key_close');
    setAudioSuppressed(true);
    expect(isAudioSuppressed()).toBe(true);
    for (const cue of ALL_SFX_CUES) {
      expect(playSfx(cue)).toBe(false);
    }
    for (const cue of PA_INTERCOM_CUES) {
      expect(playSfx(cue)).toBe(false);
    }
    expect(startPaIntercomBed()).toBe(false);
    setAudioSuppressed(false);
    expect(isAudioSuppressed()).toBe(false);
    // In headless Vitest without AudioContext, all Web Audio helpers safely no-op
    expect(() => playSfx('jackpot_fanfare')).not.toThrow();
    expect(playSfx('jackpot_fanfare')).toBe(false);
    expect(playSfx('pa_key_open')).toBe(false);
    expect(playSfx('pa_key_close')).toBe(false);
    expect(startPaIntercomBed()).toBe(false);
    expect(() => stopPaIntercomBed()).not.toThrow();
    expect(() => setSfxDucked(true)).not.toThrow();
    expect(() => setSfxDucked(false)).not.toThrow();
  });
});
