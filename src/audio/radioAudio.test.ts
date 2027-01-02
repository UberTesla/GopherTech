import { describe, expect, it } from 'vitest';
import { setRadioEnhancedVoices } from './sfx';
import {
  DEFAULT_RADIO_TUNING,
  NEURAL_RADIO_VOICES,
  RADIO_STANDBY_WARM_VOICES,
  RADIO_VOICE_PRIORITY,
  ROGER_LOCATION_FREE_CHANCE,
  analyzeRadioClauses,
  buildClausePauseArray,
  buildRadioRogerCall,
  buildRadioRogerCallText,
  buildRadioServiceCall,
  buildRadioServiceCallText,
  clearStaffVoiceBindings,
  computeClauseSynthesisSpeed,
  computeRadioVoiceReadiness,
  disableNeuralVoices,
  enableNeuralVoices,
  expandIntroLocationClauses,
  formatRadioFaultLabel,
  getActiveRadioCaption,
  getEffectiveNeuralVoicePool,
  getNeuralVoiceStatus,
  getRadioReadinessSnapshot,
  getRadioTuning,
  getRadioUseAllVoices,
  getWarmupNeuralVoicePool,
  initRadioAudio,
  makeRadioClauseCacheKey,
  normalizeRadioThemeName,
  pickNextRadioVoice,
  pickNonRepeatingVoice,
  pickStandbyRadioVoices,
  pickWeightedVoice,
  previewRogerBeep,
  prewarmRadioFloor,
  resetRadioTuning,
  resolveStaffVoiceId,
  samplePauseRangeMs,
  sampleRogerDelayMs,
  sanitizeRadioTuning,
  selectBestNeuralVoice,
  setRadioStaffCount,
  setRadioTuning,
  setRadioUseAllVoices,
  speakRadioCall,
  splitRadioCallClauses,
  stopRadioCalls,
  stripTtsMarkup,
  syncRadioStaffRoster,
} from './radioAudio';
import {
  ALL_RADIO_FAULT_CLAUSES,
  ALL_RADIO_INTRO_CLAUSES,
  ALL_RADIO_LOCATION_CLAUSES,
  ALL_RADIO_ROGER_CLAUSES,
  ALL_RADIO_ROGER_OPENERS,
  resolveFaultClauseId,
  resolveLocationClauseId,
} from './radioClauses';
import { trimPcmSilence } from './radioPcm';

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

  it('formats all fault IDs into attendant-style phrasing and expands awkward abbreviations', () => {
    expect(formatRadioFaultLabel('BILL_VAL_JAM')).toBe('bill acceptor is jammed');
    expect(formatRadioFaultLabel('PSU_FAULT')).toBe('machine went dark');
    expect(formatRadioFaultLabel('TITO_PAPER_OUT')).toBe('out of ticket paper');
    expect(formatRadioFaultLabel('TOUCH_DRIFT')).toBe("touchscreen isn't working right");
    expect(formatRadioFaultLabel('RAM_CLEAR_TILT')).toBe("machine's locked up with an error");
    expect(formatRadioFaultLabel(null, 'BV_COMM_FAIL')).toBe('bill validator comm fail');
    expect(formatRadioFaultLabel(undefined, 'TITO/PSU Check')).toBe('ticket power supply check');
    expect(formatRadioFaultLabel(null, '')).toBe("machine's tilted");
  });

  it('builds 3-part composable intro/location/fault calls and expands structured intros cleanly', () => {
    expect(splitRadioCallClauses('Hey, slot tech? — at Dragon Link — bill acceptor is jammed.')).toEqual([
      'Hey, slot tech?',
      'at Dragon Link',
      'bill acceptor is jammed.',
    ]);
    expect(splitRadioCallClauses('Simple call.')).toEqual(['Simple call.']);
    expect(splitRadioCallClauses('   ')).toEqual([]);

    expect(
      expandIntroLocationClauses(['Hey, slot tech? at Dragon Link', 'bill acceptor is jammed.']),
    ).toEqual({
      clauses: ['Hey, slot [tech](+1)?', 'at Dragon Link', 'bill acceptor is jammed.'],
      hasIntroSplit: true,
    });
    expect(
      analyzeRadioClauses(['Hey, slot tech?', 'at Dragon Link', 'bill acceptor is jammed.']),
    ).toEqual({
      clauses: ['Hey, slot [tech](+1)?', 'at Dragon Link', 'bill acceptor is jammed.'],
      hasIntroSplit: true,
      clauseKinds: ['intro', 'location', 'fault'],
    });
    expect(
      analyzeRadioClauses(['Copy that.', 'at Dragon Link']),
    ).toEqual({
      clauses: ['Copy that.', 'at Dragon Link'],
      hasIntroSplit: true,
      clauseKinds: ['roger_opener', 'location'],
    });
    expect(expandIntroLocationClauses(['Copy that', 'heading there now.'])).toEqual({
      clauses: ['Copy that', 'heading there now.'],
      hasIntroSplit: false,
    });

    expect(
      buildRadioServiceCallText({
        themeName: 'Dragon Link™',
        faultId: 'BILL_VAL_JAM',
        rng: () => 0,
      }),
    ).toBe('Hey, slot tech? — at Dragon Link — bill acceptor is jammed.');

    const custom = buildRadioServiceCall({
      themeName: 'Dragon Link',
      faultId: 'TOUCH_DRIFT',
      introId: 'intro_hey_slot_tech',
    });
    expect(custom.text).toBe("Hey, slot tech? — at Dragon Link — touchscreen isn't working right.");
    expect(custom.text).not.toContain('[');
    expect(custom.clauses).toEqual([
      'Hey, slot [tech](+1)?',
      'at Dragon Link',
      "touchscreen isn't working right.",
    ]);

    expect(
      buildRadioServiceCallText({
        themeName: undefined,
        faultId: 'PSU_FAULT',
        introId: 'intro_floor_to_tech',
      }),
    ).toBe('Floor to tech. — on the floor — machine went dark.');

    expect(
      buildRadioServiceCallText({
        themeName: 'Dragon Link',
        faultId: 'BUTTON_STUCK',
        introId: 'intro_heads_up_slot_tech',
      }),
    ).toBe('Heads up, slot tech. — at Dragon Link — button is stuck.');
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
    clearStaffVoiceBindings();
    setRadioStaffCount(4);
    setRadioUseAllVoices(false);
    prewarmRadioFloor(['Dragon Link', 'Neon Nights']);
    let snap = getRadioReadinessSnapshot();
    expect(getRadioUseAllVoices()).toBe(false);
    expect(snap.activePoolSize).toBe(4);
    expect(snap.standbyTargetVoices).toBe(RADIO_STANDBY_WARM_VOICES);
    expect(snap.warmPoolSize).toBe(6);
    expect(snap.totalVoices).toBe(27);
    expect(snap.clausesPerVoice).toBe(16); // 12 faults + 4 generic Turn 2 go-ahead clauses
    expect(snap.targetClauses).toBe(6 * 16);

    setRadioUseAllVoices(true);
    snap = getRadioReadinessSnapshot();
    expect(getRadioUseAllVoices()).toBe(true);
    expect(snap.activePoolSize).toBe(27);
    expect(snap.warmPoolSize).toBe(27);
    expect(snap.standbyTargetVoices).toBe(0);
    expect(snap.targetClauses).toBe(27 * 16);

    // Reset module flags cleanly for any subsequent test
    clearStaffVoiceBindings();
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

  it('sanitizes, updates, hydrates legacy pauses, and resets live radio tuning parameters safely', () => {
    expect(DEFAULT_RADIO_TUNING.locationToFaultPauseMs).toBe(280);
    expect(DEFAULT_RADIO_TUNING.turn1To2PauseMs).toEqual({ min: 450, max: 1100 });
    expect(DEFAULT_RADIO_TUNING.turn2To3PauseMs).toEqual({ min: 250, max: 600 });
    expect(DEFAULT_RADIO_TUNING.turn3To4PauseMs).toEqual({ min: 300, max: 800 });

    expect(
      sanitizeRadioTuning({
        introToLocationPauseMs: 900,
        locationToFaultPauseMs: 900,
        introSpeedMultiplier: 2.0,
        introTrailingTrimDb: -5,
        rogerDelayMinSec: 3.5,
        rogerDelayMaxSec: 1.0,
        speedScale: 0.1,
        pitchCents: 9999,
        hissLevel: -1,
      }),
    ).toEqual({
      introToLocationPauseMs: 500,
      locationToFaultPauseMs: 600,
      turn1To2PauseMs: { min: 450, max: 1100 },
      turn2To3PauseMs: { min: 250, max: 600 },
      turn3To4PauseMs: { min: 300, max: 800 },
      introSpeedMultiplier: 1.25,
      introTrailingTrimDb: -15,
      rogerDelayMinSec: 3.5,
      rogerDelayMaxSec: 3.5,
      speedScale: 0.7,
      pitchCents: 600,
      highpassHzOffset: 0,
      lowpassHzOffset: 0,
      hissLevel: 0,
    });

    // Legacy single-pause hydration keeps locationToFaultPauseMs from old value and defaults introToLocationPauseMs + turn pause ranges
    const fromLegacySec = sanitizeRadioTuning({ clausePauseSec: 0.35 });
    expect(fromLegacySec.locationToFaultPauseMs).toBe(350);
    expect(fromLegacySec.introToLocationPauseMs).toBe(160);
    expect(fromLegacySec.turn1To2PauseMs).toEqual({ min: 450, max: 1100 });
    expect(fromLegacySec.turn2To3PauseMs).toEqual({ min: 250, max: 600 });
    expect(fromLegacySec.turn3To4PauseMs).toEqual({ min: 300, max: 800 });

    const fromLegacyMs = sanitizeRadioTuning({ clausePauseMs: 340 });
    expect(fromLegacyMs.locationToFaultPauseMs).toBe(340);
    expect(fromLegacyMs.introToLocationPauseMs).toBe(160);

    const fromBothLegacy = sanitizeRadioTuning({ introPauseSec: 0.08, clausePauseSec: 0.42 });
    expect(fromBothLegacy.introToLocationPauseMs).toBe(80);
    expect(fromBothLegacy.locationToFaultPauseMs).toBe(420);

    const updated = setRadioTuning({
      introToLocationPauseMs: 120,
      locationToFaultPauseMs: 420,
      turn1To2PauseMs: { min: 600 },
      introSpeedMultiplier: 1.12,
      introTrailingTrimDb: -22,
      rogerDelayMinSec: 1.2,
      rogerDelayMaxSec: 2.8,
      speedScale: 1.12,
      pitchCents: -150,
    });
    expect(updated.introToLocationPauseMs).toBe(120);
    expect(updated.locationToFaultPauseMs).toBe(420);
    expect(updated.turn1To2PauseMs).toEqual({ min: 600, max: 1100 });
    expect(updated.introSpeedMultiplier).toBe(1.12);
    expect(updated.introTrailingTrimDb).toBe(-22);
    expect(updated.rogerDelayMinSec).toBe(1.2);
    expect(updated.rogerDelayMaxSec).toBe(2.8);
    expect(updated.speedScale).toBe(1.12);
    expect(updated.pitchCents).toBe(-150);
    expect(getRadioTuning().locationToFaultPauseMs).toBe(420);

    // Raising min above max pushes max up to preserve min <= max
    expect(setRadioTuning({ turn1To2PauseMs: { min: 1500 } }).turn1To2PauseMs).toEqual({
      min: 1500,
      max: 1500,
    });

    // Lowering max below min drags min down smoothly
    const lowered = setRadioTuning({ rogerDelayMaxSec: 0.5 });
    expect(lowered.rogerDelayMaxSec).toBe(0.5);
    expect(lowered.rogerDelayMinSec).toBe(0.5);

    // Randomized delay and pause range sampling stay within [min, max]
    expect(samplePauseRangeMs({ min: 450, max: 1100 }, () => 0)).toBe(450);
    expect(samplePauseRangeMs({ min: 450, max: 1100 }, () => 0.5)).toBe(775);
    expect(samplePauseRangeMs({ min: 450, max: 1100 }, () => 1)).toBe(1100);
    expect(sampleRogerDelayMs({ rogerDelayMinSec: 0.6, rogerDelayMaxSec: 2.0 }, () => 0)).toBe(600);
    expect(sampleRogerDelayMs({ rogerDelayMinSec: 0.6, rogerDelayMaxSec: 2.0 }, () => 0.5)).toBe(1300);
    expect(sampleRogerDelayMs({ rogerDelayMinSec: 0.6, rogerDelayMaxSec: 2.0 }, () => 1)).toBe(2000);

    const reset = resetRadioTuning();
    expect(reset).toEqual(DEFAULT_RADIO_TUNING);
  });

  it('trims leading and trailing silence cleanly without mutating source samples', () => {
    const sr = 1000;
    const raw = new Float32Array(200);
    for (let i = 80; i < 120; i += 1) raw[i] = 0.5;
    const trimmed = trimPcmSilence(raw, sr, { threshold: 0.01, padSec: 0.01, fadeSec: 0.004 });
    // 40 speech samples + 10 pad before + 10 pad after = 60 samples
    expect(trimmed.length).toBe(60);
    expect(trimmed[0]).toBe(0); // fade-in starts at zero
    expect(trimmed[trimmed.length - 1]).toBe(0); // fade-out ends at zero
    expect(trimmed[30]).toBe(0.5); // speech core intact
    expect(raw[80]).toBe(0.5); // source untouched

    // Silent input falls back to a short bounded slice; empty input returns empty
    const silent = new Float32Array(300);
    expect(trimPcmSilence(silent, sr).length).toBe(50);
    expect(trimPcmSilence(new Float32Array(0), sr).length).toBe(0);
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

  it('derives exhaustive unique radio intro, location, fault, roger, and opener clauses for pre-baking', () => {
    expect(ALL_RADIO_INTRO_CLAUSES.length).toBe(6);
    expect(ALL_RADIO_LOCATION_CLAUSES.length).toBe(52); // 22 base + 30 expanded catalog themes
    expect(ALL_RADIO_FAULT_CLAUSES.length).toBe(12); // 11 faults (incl. CASHBOX_FULL) + fallback tilt
    expect(ALL_RADIO_ROGER_CLAUSES.length).toBe(6);
    expect(ALL_RADIO_ROGER_OPENERS.length).toBe(4);
    const allIds = [
      ...ALL_RADIO_INTRO_CLAUSES.map((c) => c.id),
      ...ALL_RADIO_LOCATION_CLAUSES.map((c) => c.id),
      ...ALL_RADIO_FAULT_CLAUSES.map((c) => c.id),
      ...ALL_RADIO_ROGER_CLAUSES.map((c) => c.id),
      ...ALL_RADIO_ROGER_OPENERS.map((c) => c.id),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(ALL_RADIO_ROGER_CLAUSES.map((c) => c.text)).toContain(buildRadioRogerCallText(() => 0));
    expect(ALL_RADIO_LOCATION_CLAUSES.find((c) => c.id === 'loc_the_floor')?.text).toBe('on the floor');
    expect(ALL_RADIO_LOCATION_CLAUSES.find((c) => c.id === 'loc_dragons_pearl')?.text).toBe("at Dragon's Pearl");

    expect(resolveLocationClauseId("Dragon's Pearl")).toBe('loc_dragons_pearl');
    expect(resolveLocationClauseId('Aces & Faces')).toBe('loc_aces_and_faces');
    expect(resolveLocationClauseId('Unknown Custom Cab')).toBe('loc_the_floor');
    expect(resolveLocationClauseId(undefined)).toBe('loc_the_floor');

    expect(resolveFaultClauseId('BILL_VAL_JAM')).toBe('flt_bill_val_jam');
    expect(resolveFaultClauseId('PSU_FAULT')).toBe('flt_psu_fault');
    expect(resolveFaultClauseId(null)).toBe('flt_service_tilt');
  });

  it('binds staff members to stable distinct voices and avoids matching the caller voice', () => {
    const pool = NEURAL_RADIO_VOICES.slice(0, 4);
    const bindings = new Map<string, string>();
    const vAtt = resolveStaffVoiceId('att-1', pool, bindings);
    const vTech = resolveStaffVoiceId('tech-1', pool, bindings, vAtt);
    expect(vAtt).toBe(pool[0].id);
    expect(vTech).toBe(pool[1].id);
    expect(vTech).not.toBe(vAtt);
    // Stable on repeat calls
    expect(resolveStaffVoiceId('att-1', pool, bindings)).toBe(vAtt);
    expect(resolveStaffVoiceId('tech-1', pool, bindings, vAtt)).toBe(vTech);
    // Reassigns cleanly if avoiding the current voice
    expect(resolveStaffVoiceId('tech-2', pool, bindings, pool[0].id)).toBe(pool[2].id);
    expect(resolveStaffVoiceId('x', [], bindings)).toBeNull();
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

  it('strips Kokoro misaki inline stress markup cleanly without altering plain text', () => {
    expect(stripTtsMarkup('Hey, slot [tech](+1)?')).toBe('Hey, slot tech?');
    expect(stripTtsMarkup('On my way   [now](-2).')).toBe('On my way now.');
    expect(stripTtsMarkup('Plain radio call, no markup! — at Dragon Link.')).toBe(
      'Plain radio call, no markup! — at Dragon Link.',
    );
    expect(stripTtsMarkup('   [Copy](+1)   that.  ')).toBe('Copy that.');
  });

  it('never ends any attendant intro or roger clause/opener with a dangling preposition', () => {
    const dangling = /\b(to|at|on|for|in|by)$/i;
    const allOpenersAndIntros = [
      ...ALL_RADIO_INTRO_CLAUSES,
      ...ALL_RADIO_ROGER_OPENERS,
      ...ALL_RADIO_ROGER_CLAUSES,
    ];
    for (const c of allOpenersAndIntros) {
      const cleaned = stripTtsMarkup(c.text).replace(/[.!?,;:\s]+$/g, '');
      expect(cleaned).not.toMatch(dangling);
    }
  });

  it('mixes 1-part location-free rogers and 2-part standalone opener + location replies deterministically', () => {
    expect(ROGER_LOCATION_FREE_CHANCE).toBe(0.55);

    const makeSeqRng = (vals: readonly number[]): (() => number) => {
      let i = 0;
      return () => vals[Math.min(i++, vals.length - 1)];
    };

    const onePart = buildRadioRogerCall({
      themeName: 'Dragon Link',
      rng: makeSeqRng([0.2, 0.0]),
    });
    expect(onePart.locationFree).toBe(true);
    expect(onePart.clauses.length).toBe(1);
    expect(ALL_RADIO_ROGER_CLAUSES.map((c) => c.text)).toContain(onePart.text);
    expect(buildClausePauseArray(onePart.clauses.length, false, DEFAULT_RADIO_TUNING)).toEqual([]);

    const twoPart = buildRadioRogerCall({
      themeName: 'Dragon Link',
      rng: makeSeqRng([0.8, 0.0]),
    });
    expect(twoPart.locationFree).toBe(false);
    expect(twoPart.clauses).toEqual(['Copy that.', 'at Dragon Link']);
    expect(twoPart.text).toBe('Copy that. — at Dragon Link');
    expect(ALL_RADIO_ROGER_OPENERS.map((o) => o.text)).toContain(twoPart.clauses[0]);
    expect(buildClausePauseArray(twoPart.clauses.length, true, DEFAULT_RADIO_TUNING)).toEqual([
      DEFAULT_RADIO_TUNING.introToLocationPauseMs / 1000,
    ]);
    expect(buildClausePauseArray(3, true, DEFAULT_RADIO_TUNING)).toEqual([
      DEFAULT_RADIO_TUNING.introToLocationPauseMs / 1000,
      DEFAULT_RADIO_TUNING.locationToFaultPauseMs / 1000,
    ]);
  });

  it('applies introSpeedMultiplier only to intros and includes effective speed/trim in cache keys', () => {
    const baseSpeed = 1.0;
    const tDefault = sanitizeRadioTuning({ introSpeedMultiplier: 1.08 });
    const tFaster = sanitizeRadioTuning({ introSpeedMultiplier: 1.2 });

    expect(computeClauseSynthesisSpeed(baseSpeed, 'intro', tDefault)).toBeCloseTo(1.08, 4);
    expect(computeClauseSynthesisSpeed(baseSpeed, 'intro', tFaster)).toBeCloseTo(1.2, 4);
    expect(computeClauseSynthesisSpeed(baseSpeed, 'location', tFaster)).toBe(baseSpeed);
    expect(computeClauseSynthesisSpeed(baseSpeed, 'fault', tFaster)).toBe(baseSpeed);
    expect(computeClauseSynthesisSpeed(baseSpeed, 'roger', tFaster)).toBe(baseSpeed);
    expect(computeClauseSynthesisSpeed(baseSpeed, 'roger_opener', tFaster)).toBe(baseSpeed);

    // Respects max/min synthesis bounds
    expect(
      computeClauseSynthesisSpeed(1.9, 'intro', sanitizeRadioTuning({ speedScale: 1.4, introSpeedMultiplier: 1.25 })),
    ).toBe(2.0);

    const keyA = makeRadioClauseCacheKey(
      'af_heart',
      computeClauseSynthesisSpeed(baseSpeed, 'intro', tDefault),
      'Hey, slot [tech](+1)?',
      -26,
    );
    const keyB = makeRadioClauseCacheKey(
      'af_heart',
      computeClauseSynthesisSpeed(baseSpeed, 'intro', tFaster),
      'Hey, slot [tech](+1)?',
      -26,
    );
    const keyC = makeRadioClauseCacheKey(
      'af_heart',
      computeClauseSynthesisSpeed(baseSpeed, 'intro', tDefault),
      'Hey, slot [tech](+1)?',
      -35,
    );
    expect(keyA).not.toBe(keyB);
    expect(keyA).not.toBe(keyC);
  });

  it('trims more trailing low-level tail at -26 dB than -40 dB, fades to zero, and enforces the 120ms floor', () => {
    const sr = 1000;
    const raw = new Float32Array(500);
    for (let i = 100; i < 300; i += 1) raw[i] = 0.5; // speech core
    for (let i = 300; i < 400; i += 1) raw[i] = 0.02; // ~-34 dB breathy tail

    const loose = trimPcmSilence(raw, sr, { trailingThresholdDb: -40 });
    const tight = trimPcmSilence(raw, sr, { trailingThresholdDb: -26 });
    expect(tight.length).toBeLessThan(loose.length);
    expect(tight[tight.length - 1]).toBe(0);
    expect(loose[loose.length - 1]).toBe(0);
    expect(tight[0]).toBe(0);

    // Leading trim unchanged between -40 dB and -26 dB: 100 - 14 = 86, so sample 14 in output is core speech start
    expect(tight[14]).toBeCloseTo(0.5, 4);
    expect(loose[14]).toBeCloseTo(0.5, 4);

    // Very quiet clip respects minimum 120 ms retained length floor
    const quiet = new Float32Array(300);
    for (let i = 50; i < 250; i += 1) quiet[i] = 0.02;
    const quietTrimmed = trimPcmSilence(quiet, sr, { trailingThresholdDb: -26 });
    expect(quietTrimmed.length).toBe(120);
    expect(quietTrimmed[quietTrimmed.length - 1]).toBe(0);

    // All-silent clip with tighter trailing trim also respects the 120 ms floor
    const silent = new Float32Array(300);
    expect(trimPcmSilence(silent, sr, { trailingThresholdDb: -26 }).length).toBe(120);
  });

  it('orders NEURAL_RADIO_VOICES by RADIO_VOICE_PRIORITY and preserves legacy saved voice bindings in roster sync', () => {
    expect(NEURAL_RADIO_VOICES.map((v) => v.id)).toEqual([...RADIO_VOICE_PRIORITY]);
    expect(NEURAL_RADIO_VOICES[0].id).toBe('af_heart');
    expect(NEURAL_RADIO_VOICES[1].id).toBe('am_michael');
    expect(NEURAL_RADIO_VOICES[2].id).toBe('af_bella');
    expect(NEURAL_RADIO_VOICES[26].id).toBe('am_adam');

    // Direct helper checks
    expect(pickNextRadioVoice({ assignedVoices: [], existingVoiceId: 'am_adam' })).toBe('am_adam');
    expect(pickStandbyRadioVoices(['am_adam', 'af_heart'], 2, false)).toEqual([
      'am_michael',
      'af_bella',
    ]);

    // Legacy binding preserved by resolveStaffVoiceId even when outside small active pool
    const legacyBindings = new Map<string, string>([['legacy-tech', 'am_adam']]);
    expect(
      resolveStaffVoiceId('legacy-tech', NEURAL_RADIO_VOICES.slice(0, 2), legacyBindings),
    ).toBe('am_adam');

    // syncRadioStaffRoster preserves legacy binding and warms active + next 2 highest-priority unassigned voices
    clearStaffVoiceBindings();
    setRadioUseAllVoices(false);
    const staff = [{ id: 's1', radioVoiceId: 'am_adam' }, { id: 's2' }];
    syncRadioStaffRoster(staff);
    expect(staff[0].radioVoiceId).toBe('am_adam');
    expect(staff[1].radioVoiceId).toBe('af_heart');
    const snap = getRadioReadinessSnapshot();
    expect(snap.activePoolSize).toBe(2);
    expect(snap.standbyTargetVoices).toBe(2);
    expect(snap.warmPoolSize).toBe(4);

    clearStaffVoiceBindings();
    setRadioUseAllVoices(false);
    setRadioStaffCount(1);
  });
});
