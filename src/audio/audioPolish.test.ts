import { describe, expect, it } from 'vitest';
import {
  AUDIO_BUS_CONFIG,
  computeBalancedPaChimeGain,
  computeBusGain,
  computeSpatialSfxAttenuation,
  getBusRoutingProfile,
} from './audioBuses';
import {
  initCasinoAmbience,
  stopCasinoAmbience,
  syncCasinoAmbienceMix,
  updateAmbienceFloorActivity,
} from './casinoAmbience';
import { DEFAULT_AUDIO_PREFS } from './sfx';
import { playStepperSfx } from './stepperSfx';

describe('Task 63: audio buses, spatial attenuation, PA reverb routing & headless safety', () => {
  it('computes independent clamped bus gains across Master, Music, Ambience, SFX, PA, and Radio', () => {
    const base = { ...DEFAULT_AUDIO_PREFS };
    expect(computeBusGain('master', base)).toBe(1);
    expect(computeBusGain('music', base)).toBeCloseTo(base.musicVolume);
    expect(computeBusGain('ambience', base)).toBeCloseTo(base.ambienceVolume);
    expect(computeBusGain('sfx', base)).toBeCloseTo(base.volume);
    expect(computeBusGain('pa', base)).toBeCloseTo(base.paVolume);
    expect(computeBusGain('radio', base)).toBeCloseTo(base.radioVolume);

    // Master mute zeroes every bus
    const muted = { ...base, muted: true };
    for (const bus of ['master', 'music', 'ambience', 'sfx', 'pa', 'radio'] as const) {
      expect(computeBusGain(bus, muted)).toBe(0);
    }

    // Master volume scales every bus proportionally and clamps out-of-range inputs
    const scaled = { ...base, masterVolume: 0.5, musicVolume: 2, ambienceVolume: -1 };
    expect(computeBusGain('master', scaled)).toBe(0.5);
    expect(computeBusGain('music', scaled)).toBe(0.5);
    expect(computeBusGain('ambience', scaled)).toBe(0);
    expect(computeBusGain('sfx', scaled)).toBeCloseTo(0.5 * base.volume);
    expect(computeBusGain('pa', scaled)).toBeCloseTo(0.5 * base.paVolume);
    expect(computeBusGain('radio', scaled)).toBeCloseTo(0.5 * base.radioVolume);

    // Disabling one bus zeroes only that bus
    const musicOff = { ...base, musicEnabled: false };
    expect(computeBusGain('music', musicOff)).toBe(0);
    expect(computeBusGain('ambience', musicOff)).toBeGreaterThan(0);
    expect(computeBusGain('sfx', musicOff)).toBeGreaterThan(0);

    const ambienceOff = { ...base, ambienceEnabled: false };
    expect(computeBusGain('ambience', ambienceOff)).toBe(0);
    expect(computeBusGain('music', ambienceOff)).toBeGreaterThan(0);

    const sfxOff = { ...base, sfxEnabled: false };
    expect(computeBusGain('sfx', sfxOff)).toBe(0);
    expect(computeBusGain('pa', sfxOff)).toBeGreaterThan(0);
    expect(computeBusGain('radio', sfxOff)).toBeGreaterThan(0);
  });

  it('attenuates slot SFX cleanly with tile distance and zoom-out level', () => {
    expect(computeSpatialSfxAttenuation()).toBe(1);
    expect(computeSpatialSfxAttenuation({ distanceTiles: 0, cameraZoom: 1 })).toBe(1);

    const close = computeSpatialSfxAttenuation({ distanceTiles: 2, cameraZoom: 1 });
    const mid = computeSpatialSfxAttenuation({ distanceTiles: 7, cameraZoom: 1 });
    const far = computeSpatialSfxAttenuation({ distanceTiles: 30, cameraZoom: 1 });
    expect(close).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeCloseTo(AUDIO_BUS_CONFIG.spatialSfx.minDistanceGain);

    // Zoomed-out attenuation scales down smoothly; zoom-in caps at 1.0
    const zoomedIn = computeSpatialSfxAttenuation({ distanceTiles: 0, cameraZoom: 1.5 });
    const normal = computeSpatialSfxAttenuation({ distanceTiles: 0, cameraZoom: 1.0 });
    const zoomedOut = computeSpatialSfxAttenuation({ distanceTiles: 0, cameraZoom: 0.4 });
    expect(zoomedIn).toBe(1);
    expect(normal).toBe(1);
    expect(zoomedOut).toBeCloseTo(AUDIO_BUS_CONFIG.spatialSfx.zoomedOutFloor);
    expect(computeSpatialSfxAttenuation({ distanceTiles: Number.NaN, cameraZoom: Infinity })).toBe(1);
  });

  it('keeps PA on room-reverb bus and two-way radio on squelch bus', () => {
    const pa = getBusRoutingProfile('pa');
    const radio = getBusRoutingProfile('radio');

    expect(pa.busId).toBe('pa_room_reverb');
    expect(pa.usesRoomReverb).toBe(true);
    expect(pa.usesRadioSquelch).toBe(false);
    expect(pa.wetMix).toBeGreaterThan(0);
    expect(pa.decaySec).toBeGreaterThan(0);

    expect(radio.busId).toBe('radio_squelch');
    expect(radio.usesRoomReverb).toBe(false);
    expect(radio.usesRadioSquelch).toBe(true);
    expect(radio.wetMix).toBe(0);
    expect(radio.decaySec).toBe(0);
  });

  it('balances PA chime gain below announcement voice playback level', () => {
    for (const voiceGain of [0.2, 0.5, 0.9, 1.0]) {
      const normalChime = computeBalancedPaChimeGain(voiceGain, false);
      const subtleChime = computeBalancedPaChimeGain(voiceGain, true);
      expect(normalChime).toBeGreaterThan(0);
      expect(normalChime).toBeLessThanOrEqual(voiceGain);
      expect(subtleChime).toBeGreaterThan(0);
      expect(subtleChime).toBeLessThan(normalChime);
    }
    expect(computeBalancedPaChimeGain(0)).toBe(0);
    expect(computeBalancedPaChimeGain(-0.5)).toBe(0);
    expect(computeBalancedPaChimeGain(2.5)).toBeLessThanOrEqual(1);
  });

  it('no-ops cleanly in headless Node/Vitest for ambience engine and stepper SFX', () => {
    expect(() => initCasinoAmbience()).not.toThrow();
    expect(() => updateAmbienceFloorActivity(4, 10)).not.toThrow();
    expect(() => syncCasinoAmbienceMix()).not.toThrow();
    expect(() => stopCasinoAmbience()).not.toThrow();

    for (const cue of [
      'stepper_reel_spin',
      'stepper_reel_stop',
      'stepper_coin_bell',
      'stepper_attract_chime',
    ] as const) {
      expect(playStepperSfx(cue, { distanceTiles: 2, cameraZoom: 1 })).toBe(false);
    }
  });
});
