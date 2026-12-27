import { describe, expect, it } from 'vitest';
import { setRadioEnhancedVoices } from './sfx';
import {
  DEFAULT_RADIO_TUNING,
  NEURAL_RADIO_VOICES,
  RADIO_STANDBY_WARM_VOICES,
  buildRadioServiceCallText,
  computeRadioVoiceReadiness,
  disableNeuralVoices,
  enableNeuralVoices,
  formatRadioFaultLabel,
  getActiveRadioCaption,
  getEffectiveNeuralVoicePool,
  getNeuralVoiceStatus,
  getRadioReadinessSnapshot,
  getRadioTuning,
  getRadioUseAllVoices,
  getWarmupNeuralVoicePool,
  initRadioAudio,
  normalizeRadioThemeName,
  pickNonRepeatingVoice,
  pickWeightedVoice,
  previewRogerBeep,
  prewarmRadioFloor,
  resetRadioTuning,
  sanitizeRadioTuning,
  selectBestNeuralVoice,
  setRadioStaffCount,
  setRadioTuning,
  setRadioUseAllVoices,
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
    expect(voices.length).toBe(27);
    expect(new Set(voices.map((v) => v.id)).size).toBe(27);
    expect(voices.some((v) => v.id === 'am_santa')).toBe(false);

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

  it('applies recency-decay weighting to avoid back-to-back repeats and ping-ponging', () => {
    const voices = NEURAL_RADIO_VOICES;
    // Never repeats immediately across 30 consecutive calls
    const history: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      const r = (i * 0.37) % 1;
      const pick = pickWeightedVoice(voices, history, (v) => v.id, () => r)!;
      if (history.length > 0) {
        expect(pick.id).not.toBe(history[history.length - 1]);
      }
      history.push(pick.id);
      if (history.length > 5) history.shift();
    }

    // Fresh voices dominate over voices used 2–4 calls ago
    const recent = ['v1', 'v2', 'v3', 'v4', 'v5']; // v5 = most recent (weight 0), v4 = 0.12, ...
    const pool = ['v1', 'v2', 'v3', 'v4', 'v5', 'freshA', 'freshB'];
    const counts = new Map<string, number>();
    const samples = 200;
    for (let i = 0; i < samples; i += 1) {
      const chosen = pickWeightedVoice(pool, recent, (v) => v, () => i / samples)!;
      counts.set(chosen, (counts.get(chosen) ?? 0) + 1);
    }
    expect(counts.get('v5') ?? 0).toBe(0);
    expect((counts.get('freshA') ?? 0) + (counts.get('freshB') ?? 0)).toBeGreaterThan(
      (counts.get('v4') ?? 0) * 4,
    );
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
      'am_michael',
    );
  });

  it('caps the effective voice pool to staff count unless debug all-voices override is enabled', () => {
    const voices = NEURAL_RADIO_VOICES;
    expect(getEffectiveNeuralVoicePool([], 4, false)).toEqual([]);
    expect(getEffectiveNeuralVoicePool(voices, 0, false).length).toBe(1);
    expect(getEffectiveNeuralVoicePool(voices, 1, false).map((v) => v.id)).toEqual(['af_heart']);
    expect(getEffectiveNeuralVoicePool(voices, 4, false).map((v) => v.id)).toEqual([
      'af_heart',
      'am_michael',
      'af_bella',
      'am_fenrir',
    ]);
    expect(getEffectiveNeuralVoicePool(voices, 99, false).length).toBe(27);
    expect(getEffectiveNeuralVoicePool(voices, 2, true).length).toBe(27);
  });

  it('computes voice readiness across cached and baked clauses accurately', () => {
    const pool = getEffectiveNeuralVoicePool(NEURAL_RADIO_VOICES, 3, false);
    const clauses = [
      { id: 'loc_a', text: 'Slot tech needed at Alpha' },
      { id: 'flt_b', text: 'bill validator jam.' },
    ];
    const cached = new Map<string, Set<string>>([
      ['af_heart', new Set(['Slot tech needed at Alpha', 'bill validator jam.'])],
      ['am_michael', new Set(['Slot tech needed at Alpha'])],
      ['am_puck', new Set(['Slot tech needed at Alpha'])],
    ]);
    const baked = {
      am_puck: { flt_b: 'am_puck/flt_b.mp3' },
    };

    const snap = computeRadioVoiceReadiness({
      voices: NEURAL_RADIO_VOICES,
      activePool: pool,
      targetClauses: clauses,
      cachedClausesByVoice: cached,
      bakedClipsByVoice: baked,
      status: 'ready',
      device: 'webgpu',
      useAllVoices: false,
      staffCount: 3,
    });

    expect(snap.readyVoices).toBe(1); // af_heart
    expect(snap.warmingVoices).toBe(1); // am_michael
    expect(snap.activePoolSize).toBe(3);
    expect(snap.totalVoices).toBe(27);
    expect(snap.readyVoicesAll).toBe(2); // af_heart + am_puck
    expect(snap.cachedClauses).toBe(3);
    expect(snap.targetClauses).toBe(6);
    expect(snap.clausesPerVoice).toBe(2);
    expect(snap.device).toBe('webgpu');
    expect(snap.useAllVoices).toBe(false);
    expect(snap.staffCount).toBe(3);
  });

  it('tracks staff count and all-voices override cleanly in headless mode', () => {
    setRadioStaffCount(4);
    setRadioUseAllVoices(false);
    prewarmRadioFloor(['Dragon Link', 'Neon Nights']);
    let snap = getRadioReadinessSnapshot();
    expect(getRadioUseAllVoices()).toBe(false);
    expect(snap.activePoolSize).toBe(4);
    expect(snap.standbyTargetVoices).toBe(RADIO_STANDBY_WARM_VOICES);
    expect(snap.warmPoolSize).toBe(6);
    expect(snap.totalVoices).toBe(27);
    expect(snap.clausesPerVoice).toBe(13); // Dragon Link + the floor (Neon Nights maps to loc_the_floor) + 11 faults
    expect(snap.targetClauses).toBe(6 * 13);

    setRadioUseAllVoices(true);
    snap = getRadioReadinessSnapshot();
    expect(getRadioUseAllVoices()).toBe(true);
    expect(snap.activePoolSize).toBe(27);
    expect(snap.warmPoolSize).toBe(27);
    expect(snap.standbyTargetVoices).toBe(0);
    expect(snap.targetClauses).toBe(27 * 13);

    // Reset module flags cleanly for any subsequent test
    setRadioUseAllVoices(false);
    setRadioStaffCount(1);
  });

  it('always includes standby reserve voices in warmup pool and tracks standby readiness', () => {
    const voices = NEURAL_RADIO_VOICES;
    expect(getWarmupNeuralVoicePool([], 4, false)).toEqual([]);
    expect(getWarmupNeuralVoicePool(voices, 1, false).length).toBe(3); // 1 + 2 standby
    expect(getWarmupNeuralVoicePool(voices, 4, false).length).toBe(6); // 4 + 2 standby
    expect(getWarmupNeuralVoicePool(voices, 26, false).length).toBe(27); // clamped to 27
    expect(getWarmupNeuralVoicePool(voices, 2, true).length).toBe(27);

    const active = getEffectiveNeuralVoicePool(voices, 2, false);
    const warm = getWarmupNeuralVoicePool(voices, 2, false);
    const clauses = [{ id: 'flt_a', text: 'ticket paper out.' }];
    const cached = new Map<string, Set<string>>([
      ['af_heart', new Set(['ticket paper out.'])],
      ['am_michael', new Set(['ticket paper out.'])],
      ['af_bella', new Set(['ticket paper out.'])], // first standby voice ready
    ]);
    const snap = computeRadioVoiceReadiness({
      voices,
      activePool: active,
      warmPool: warm,
      targetClauses: clauses,
      cachedClausesByVoice: cached,
      status: 'ready',
      device: 'webgpu',
      useAllVoices: false,
      staffCount: 2,
    });
    expect(snap.readyVoices).toBe(2);
    expect(snap.standbyReadyVoices).toBe(1);
    expect(snap.standbyTargetVoices).toBe(2);
    expect(snap.cachedClauses).toBe(3);
    expect(snap.targetClauses).toBe(4);
  });

  it('sanitizes, updates, and resets live radio tuning parameters safely', () => {
    expect(sanitizeRadioTuning({ clausePauseSec: 5, speedScale: 0.1, pitchCents: 9999, hissLevel: -1 })).toEqual({
      clausePauseSec: 1.0,
      speedScale: 0.7,
      pitchCents: 600,
      highpassHzOffset: 0,
      lowpassHzOffset: 0,
      hissLevel: 0,
    });

    const updated = setRadioTuning({ clausePauseSec: 0.42, speedScale: 1.12, pitchCents: -150 });
    expect(updated.clausePauseSec).toBe(0.42);
    expect(updated.speedScale).toBe(1.12);
    expect(updated.pitchCents).toBe(-150);
    expect(getRadioTuning().clausePauseSec).toBe(0.42);

    const reset = resetRadioTuning();
    expect(reset).toEqual(DEFAULT_RADIO_TUNING);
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
