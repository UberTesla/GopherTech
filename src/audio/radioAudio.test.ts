import { describe, expect, it } from 'vitest';
import {
  NEURAL_RADIO_VOICES,
  buildRadioServiceCallText,
  disableNeuralVoices,
  enableNeuralVoices,
  formatRadioFaultLabel,
  getNeuralVoiceStatus,
  initRadioAudio,
  normalizeRadioThemeName,
  pickNonRepeatingVoice,
  speakRadioCall,
  stopRadioCalls,
} from './radioAudio';

describe('radioAudio pure helpers & headless safety', () => {
  it('normalizes slot theme names, prefers spokenName, strips symbols, and falls back to the floor', () => {
    expect(normalizeRadioThemeName('Dragon Link™')).toBe('Dragon Link');
    expect(normalizeRadioThemeName('Lock & Load!!')).toBe('Lock and Load');
    expect(normalizeRadioThemeName('Pharaohs® Fortune***')).toBe('Pharaohs Fortune');
    expect(normalizeRadioThemeName('Wild VII', 'Wild Seven')).toBe('Wild Seven');
    expect(normalizeRadioThemeName('')).toBe('the floor');
    expect(normalizeRadioThemeName(undefined)).toBe('the floor');
    expect(normalizeRadioThemeName('™®!')).toBe('the floor');
  });

  it('formats all fault IDs and expands awkward abbreviations cleanly', () => {
    expect(formatRadioFaultLabel('BILL_VAL_JAM')).toBe('bill validator jam');
    expect(formatRadioFaultLabel('PSU_FAULT')).toBe('power supply fault');
    expect(formatRadioFaultLabel('TITO_PAPER_OUT')).toBe('ticket paper out');
    expect(formatRadioFaultLabel('RAM_CLEAR_TILT')).toBe('ram clear tilt');
    expect(formatRadioFaultLabel(null, 'BV_COMM_FAIL')).toBe('bill validator comm fail');
    expect(formatRadioFaultLabel(undefined, 'TITO/PSU Check')).toBe('ticket power supply check');
    expect(formatRadioFaultLabel(null, '')).toBe('service tilt');
  });

  it('builds dynamic service call templates embedding the slot theme and fault label', () => {
    expect(
      buildRadioServiceCallText({
        themeName: 'Dragon Link™',
        faultId: 'BILL_VAL_JAM',
        rng: () => 0,
      }),
    ).toBe('Slot tech needed at Dragon Link, bill validator jam.');

    expect(
      buildRadioServiceCallText({
        themeName: 'Neon Nights',
        faultId: 'DOOR_OPEN_TILT',
        rng: () => 0.4,
      }),
    ).toBe('Service call on Neon Nights, door open tilt.');

    expect(
      buildRadioServiceCallText({
        themeName: undefined,
        faultId: 'PSU_FAULT',
        rng: () => 0.9,
      }),
    ).toBe('Can we get a tech on the floor for a power supply fault?');
  });

  it('never repeats the same speaker twice in a row when multiple voices exist', () => {
    const voices = NEURAL_RADIO_VOICES;
    expect(voices.length).toBe(7);
    expect(new Set(voices.map((v) => v.id)).size).toBe(7);

    let last: string | null = null;
    for (let i = 0; i < 20; i += 1) {
      const pick = pickNonRepeatingVoice(voices, last, (v) => v.id, () => 0) as (typeof voices)[number] | null;
      expect(pick).not.toBeNull();
      if (last !== null) {
        expect(pick!.id).not.toBe(last);
      }
      last = pick!.id;
    }

    // Single-voice pool returns that voice instead of null
    expect(pickNonRepeatingVoice([voices[0]], voices[0].id, (v) => v.id)?.id).toBe(voices[0].id);
    // Empty pool returns null
    expect(pickNonRepeatingVoice([], null, (v: { id: string }) => v.id)).toBeNull();
  });

  it('no-ops cleanly in headless Node/Vitest without Worker or speechSynthesis', async () => {
    expect(() => initRadioAudio()).not.toThrow();
    await expect(speakRadioCall('Service call on Neon Nights, stuck button.', { force: true })).resolves.toBeUndefined();
    expect(() => stopRadioCalls()).not.toThrow();

    let reported: string | undefined;
    enableNeuralVoices((status) => {
      reported = status;
    });
    expect(reported).toBe('error');
    expect(getNeuralVoiceStatus().status).toBe('error');

    disableNeuralVoices();
    expect(getNeuralVoiceStatus().status).toBe('off');
  });
});
