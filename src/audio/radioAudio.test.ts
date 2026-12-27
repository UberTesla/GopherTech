import { describe, expect, it } from 'vitest';
import { setRadioEnhancedVoices } from './sfx';
import {
  NEURAL_RADIO_VOICES,
  buildRadioServiceCallText,
  disableNeuralVoices,
  enableNeuralVoices,
  formatRadioFaultLabel,
  getActiveRadioCaption,
  getNeuralVoiceStatus,
  initRadioAudio,
  normalizeRadioThemeName,
  pickNonRepeatingVoice,
  previewRogerBeep,
  prewarmRadioFloor,
  selectBestNeuralVoice,
  speakRadioCall,
  splitRadioCallClauses,
  stopRadioCalls,
} from './radioAudio';
import {
  ALL_RADIO_FAULT_CLAUSES,
  ALL_RADIO_LOCATION_CLAUSES,
  resolveFaultClauseId,
  resolveLocationClauseId,
} from './radioClauses';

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

  it('splits radio call clauses on pause markers and embeds pauses in service templates', () => {
    expect(splitRadioCallClauses('Slot tech needed at Dragon Link — bill validator jam.')).toEqual([
      'Slot tech needed at Dragon Link',
      'bill validator jam.',
    ]);
    expect(splitRadioCallClauses('Simple call.')).toEqual(['Simple call.']);
    expect(splitRadioCallClauses('   ')).toEqual([]);

    expect(
      buildRadioServiceCallText({
        themeName: 'Dragon Link™',
        faultId: 'BILL_VAL_JAM',
        rng: () => 0,
      }),
    ).toBe('Slot tech needed at Dragon Link — bill validator jam.');

    expect(
      buildRadioServiceCallText({
        themeName: 'Neon Nights',
        faultId: 'DOOR_OPEN_TILT',
        rng: () => 0.4,
      }),
    ).toBe('Service call on Neon Nights — door open tilt.');

    expect(
      buildRadioServiceCallText({
        themeName: undefined,
        faultId: 'PSU_FAULT',
        rng: () => 0.9,
      }),
    ).toBe('Tech to the floor — power supply fault.');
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

  it('prefers cached warm neural voices without repeating lastVoiceId and honors explicit overrides', () => {
    const warm = new Set(['af_sarah', 'am_michael']);
    expect(selectBestNeuralVoice(NEURAL_RADIO_VOICES, 'af_sarah', warm, null, () => 0)?.id).toBe(
      'am_michael',
    );
    expect(selectBestNeuralVoice(NEURAL_RADIO_VOICES, 'am_michael', warm, null, () => 0)?.id).toBe(
      'af_sarah',
    );
    expect(selectBestNeuralVoice(NEURAL_RADIO_VOICES, 'af_sarah', warm, 'am_fenrir')?.id).toBe(
      'am_fenrir',
    );
    // Single warm voice matching lastVoiceId falls back to full pool so it alternates
    const oneWarm = new Set(['af_heart']);
    expect(selectBestNeuralVoice(NEURAL_RADIO_VOICES, 'af_heart', oneWarm, null, () => 0)?.id).toBe(
      'af_bella',
    );
  });

  it('no-ops cleanly in headless Node/Vitest without Worker or speechSynthesis', async () => {
    expect(() => initRadioAudio()).not.toThrow();
    expect(() => prewarmRadioFloor(['Dragon Link', 'Neon Nights'])).not.toThrow();
    await expect(speakRadioCall('Service call on Neon Nights — stuck button.', { force: true })).resolves.toBeUndefined();
    await expect(previewRogerBeep('motorola_tpt')).resolves.toBeUndefined();
    expect(getActiveRadioCaption()).toBeNull();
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

  it('derives exhaustive unique radio location and fault clauses for pre-baking', () => {
    expect(ALL_RADIO_LOCATION_CLAUSES.length).toBe(22);
    expect(ALL_RADIO_FAULT_CLAUSES.length).toBe(11);
    const allIds = [
      ...ALL_RADIO_LOCATION_CLAUSES.map((c) => c.id),
      ...ALL_RADIO_FAULT_CLAUSES.map((c) => c.id),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);

    expect(resolveLocationClauseId("Dragon's Pearl")).toBe('loc_dragons_pearl');
    expect(resolveLocationClauseId('Aces & Faces')).toBe('loc_aces_and_faces');
    expect(resolveLocationClauseId('Unknown Custom Cab')).toBe('loc_the_floor');
    expect(resolveLocationClauseId(undefined)).toBe('loc_the_floor');

    expect(resolveFaultClauseId('BILL_VAL_JAM')).toBe('flt_bill_val_jam');
    expect(resolveFaultClauseId('PSU_FAULT')).toBe('flt_psu_fault');
    expect(resolveFaultClauseId(null)).toBe('flt_service_tilt');
  });

  it('refuses low-quality Web Speech fallback when radioEnhancedVoices is enabled', async () => {
    setRadioEnhancedVoices(true);
    let errorMsg: string | undefined;
    await speakRadioCall('Service call on Neon Nights — stuck button.', {
      force: true,
      onError: (reason) => {
        errorMsg = reason;
      },
    });
    setRadioEnhancedVoices(false);
    expect(errorMsg).toBe('Enhanced voices unavailable');
    expect(getActiveRadioCaption()).toBeNull();
  });
});
