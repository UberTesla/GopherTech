import {
  ensureUnlockedAudioContext,
  getAudioPrefs,
  getRadioMasterGain,
  isAudioSuppressed,
  onAudioInterrupt,
} from './sfx';
import type { RadioRogerBeep } from './sfx';
import {
  ALL_RADIO_FAULT_CLAUSES,
  ALL_RADIO_INTRO_CLAUSES,
  ALL_RADIO_ROGER_CLAUSES,
  ALL_RADIO_ROGER_OPENERS,
  GENERIC_TURN2_GO_AHEAD_CLAUSES,
  ROGER_LOCATION_FREE_CHANCE,
  formatRadioFaultLabel,
  normalizeRadioThemeName,
  resolveFaultClauseId,
  resolveLocationClauseId,
  stripTtsMarkup,
} from './radioClauses';
import {
  decodeInt16ToFloat32,
  encodeFloat32ToInt16,
  makeRadioClipCacheKey,
  radioClipCache,
} from './radioClipCache';
import {
  FALLBACK_CALLER_LABELS,
  buildFourPartRadioExchange,
  extractFirstName,
  pickUnbiasedVariationIndex,
  rebuildExchangeTechTurns,
  resetExchangeVariationHistory,
  runRadioExchangeScript,
} from './radioExchange';
import type {
  BuildFourPartExchangeOptions,
  ExchangeVariationHistory,
  FourPartRadioExchange,
  RadioExchangeTurnNumber,
  RadioExchangeTurnSpec,
} from './radioExchange';
import {
  getRadioBackendCacheTag,
  makeRadioClauseCacheKey,
  trimPcmSilence,
  validateSynthesisWaveform,
} from './radioPcm';
import type { NeuralBackendPreference, WaveformHealthResult } from './radioPcm';
import type { KokoroVoiceMemorySnapshot } from './storageStats';
import { cancelVoiceChannel, cancelVoiceExchange, enqueueVoiceTurn } from './voiceQueue';
import {
  RADIO_VOICE_PRIORITY,
  getRadioVoicePriorityIndex,
  isValidRadioVoiceId,
  pickNextRadioVoice,
  pickStandbyRadioVoices,
  syncStaffRadioVoices,
} from '../sim/radioVoices';
import type { RadioVoiceGender, RadioVoiceId, StaffVoiceRecord } from '../sim/radioVoices';
import type { FaultId } from '../sim/types';

export {
  FALLBACK_CALLER_LABELS,
  RADIO_VOICE_PRIORITY,
  ROGER_LOCATION_FREE_CHANCE,
  buildFourPartRadioExchange,
  decodeInt16ToFloat32,
  encodeFloat32ToInt16,
  extractFirstName,
  formatRadioFaultLabel,
  getRadioBackendCacheTag,
  isValidRadioVoiceId,
  makeRadioClauseCacheKey,
  makeRadioClipCacheKey,
  normalizeRadioThemeName,
  pickNextRadioVoice,
  pickStandbyRadioVoices,
  pickUnbiasedVariationIndex,
  radioClipCache,
  resetExchangeVariationHistory,
  stripTtsMarkup,
  syncStaffRadioVoices,
  validateSynthesisWaveform,
};
export type {
  BuildFourPartExchangeOptions,
  NeuralBackendPreference,
  WaveformHealthResult,
  ExchangeVariationHistory,
  FourPartRadioExchange,
  KokoroVoiceMemorySnapshot,
  RadioExchangeTurnNumber,
  RadioExchangeTurnSpec,
  RadioVoiceGender,
  RadioVoiceId,
  StaffVoiceRecord,
};

export interface NeuralRadioVoice {
  readonly id: string;
  readonly role: string;
  readonly low: number;
  readonly high: number;
  readonly speed: number;
}

export const NEURAL_RADIO_VOICES: readonly NeuralRadioVoice[] = [
  // Ordered to match RADIO_VOICE_PRIORITY (official Kokoro-82M quality, interleaved F/M; am_adam last)
  { id: 'af_heart', role: 'US F · Neutral baseline', low: 340, high: 3000, speed: 1.02 },
  { id: 'am_michael', role: 'US M · Neutral baseline', low: 300, high: 2800, speed: 1.0 },
  { id: 'af_bella', role: 'US F · Slightly brisk, clear', low: 380, high: 3150, speed: 1.06 },
  { id: 'am_fenrir', role: 'US M · Slightly punchier', low: 290, high: 2650, speed: 1.05 },
  { id: 'bf_emma', role: 'UK F · Brisk, tidy', low: 375, high: 3120, speed: 1.04 },
  { id: 'am_puck', role: 'US M · Upbeat, clear', low: 360, high: 3050, speed: 1.04 },
  { id: 'af_kore', role: 'US F · Firm, clear', low: 370, high: 3080, speed: 1.02 },
  { id: 'bm_george', role: 'UK M · Warm, resonant', low: 285, high: 2680, speed: 0.97 },
  { id: 'af_sarah', role: 'US F · Plain, matter-of-fact', low: 350, high: 2900, speed: 1.0 },
  { id: 'bm_fable', role: 'UK M · Light, expressive', low: 325, high: 2920, speed: 1.03 },
  { id: 'af_aoede', role: 'US F · Smooth, steady', low: 345, high: 2950, speed: 1.0 },
  { id: 'af_nicole', role: 'US F · Quieter, close-mic', low: 320, high: 2750, speed: 0.96 },
  { id: 'bm_lewis', role: 'UK M · Dry, direct', low: 305, high: 2750, speed: 1.02 },
  { id: 'af_alloy', role: 'US F · Even, balanced', low: 355, high: 2980, speed: 1.01 },
  { id: 'am_liam', role: 'US M · Calm, measured', low: 295, high: 2740, speed: 0.97 },
  { id: 'af_nova', role: 'US F · Bright, energetic', low: 385, high: 3180, speed: 1.05 },
  { id: 'am_echo', role: 'US M · Crisp, dry', low: 315, high: 2860, speed: 1.03 },
  { id: 'bf_isabella', role: 'UK F · Even, poised', low: 350, high: 2990, speed: 0.99 },
  { id: 'am_onyx', role: 'US M · Deep, calm', low: 280, high: 2600, speed: 0.96 },
  { id: 'af_sky', role: 'US F · Light, crisp', low: 390, high: 3160, speed: 1.05 },
  { id: 'am_eric', role: 'US M · Direct, clipped', low: 310, high: 2760, speed: 1.04 },
  { id: 'af_jessica', role: 'US F · Relaxed, natural', low: 335, high: 2920, speed: 0.99 },
  { id: 'bm_daniel', role: 'UK M · Formal, steady', low: 300, high: 2780, speed: 1.0 },
  { id: 'af_river', role: 'US F · Soft, conversational', low: 330, high: 2880, speed: 0.98 },
  { id: 'bf_alice', role: 'UK F · Clear, composed', low: 365, high: 3060, speed: 1.01 },
  { id: 'bf_lily', role: 'UK F · Soft, polite', low: 340, high: 2940, speed: 0.98 },
  { id: 'am_adam', role: 'US M · Steady, warm', low: 285, high: 2700, speed: 0.99 },
];

export type NeuralVoiceStatus = 'off' | 'loading' | 'ready' | 'error';

export interface RadioStatusSnapshot {
  readonly status: NeuralVoiceStatus;
  readonly device?: 'webgpu' | 'wasm';
  readonly error?: string;
}

export interface RadioReadinessSnapshot {
  readonly status: NeuralVoiceStatus;
  readonly device?: 'webgpu' | 'wasm';
  readonly readyVoices: number;
  readonly warmingVoices: number;
  readonly activePoolSize: number;
  readonly warmPoolSize: number;
  readonly standbyReadyVoices: number;
  readonly standbyTargetVoices: number;
  readonly totalVoices: number;
  readonly readyVoicesAll: number;
  readonly cachedClauses: number;
  readonly targetClauses: number;
  readonly clausesPerVoice: number;
  readonly useAllVoices: boolean;
  readonly staffCount: number;
}

export interface RadioVoiceDebugStatus {
  readonly id: string;
  readonly role: string;
  readonly inActivePool: boolean;
  readonly inWarmPool: boolean;
  readonly cachedClauses: number;
  readonly totalClauses: number;
  readonly ready: boolean;
}

export interface PauseRangeMs {
  readonly min: number;
  readonly max: number;
}

export interface RadioTuningConfig {
  readonly introToLocationPauseMs: number;
  readonly locationToFaultPauseMs: number;
  readonly turn1To2PauseMs: PauseRangeMs;
  readonly turn2To3PauseMs: PauseRangeMs;
  readonly turn3To4PauseMs: PauseRangeMs;
  readonly introSpeedMultiplier: number;
  readonly introTrailingTrimDb: number;
  readonly rogerDelayMinSec: number;
  readonly rogerDelayMaxSec: number;
  readonly speedScale: number;
  readonly pitchCents: number;
  readonly highpassHzOffset: number;
  readonly lowpassHzOffset: number;
  readonly hissLevel: number;
}

export type RadioTuningInput = Omit<
  Partial<RadioTuningConfig>,
  'turn1To2PauseMs' | 'turn2To3PauseMs' | 'turn3To4PauseMs'
> & {
  readonly turn1To2PauseMs?: Partial<PauseRangeMs>;
  readonly turn2To3PauseMs?: Partial<PauseRangeMs>;
  readonly turn3To4PauseMs?: Partial<PauseRangeMs>;
  readonly introPauseSec?: number;
  readonly clausePauseSec?: number;
  readonly clausePauseMs?: number;
};

export const RADIO_STANDBY_WARM_VOICES = 2;

export const DEFAULT_RADIO_TUNING: RadioTuningConfig = {
  introToLocationPauseMs: 160,
  locationToFaultPauseMs: 280,
  turn1To2PauseMs: { min: 450, max: 1100 },
  turn2To3PauseMs: { min: 250, max: 600 },
  turn3To4PauseMs: { min: 300, max: 800 },
  introSpeedMultiplier: 1.08,
  introTrailingTrimDb: -26,
  rogerDelayMinSec: 0.6,
  rogerDelayMaxSec: 2.0,
  speedScale: 1.0,
  pitchCents: 0,
  highpassHzOffset: 0,
  lowpassHzOffset: 0,
  hissLevel: 0.025,
};

function clampNum(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function sanitizePauseRange(
  raw: Partial<PauseRangeMs> | undefined,
  fallback: PauseRangeMs,
  maxLimit: number,
): PauseRangeMs {
  const min = Math.round(clampNum(raw?.min, fallback.min, 0, maxLimit));
  const rawMax = Math.round(clampNum(raw?.max, fallback.max, 0, maxLimit));
  return {
    min,
    max: Math.max(min, rawMax),
  };
}

export function sanitizeRadioTuning(raw?: RadioTuningInput): RadioTuningConfig {
  const src = raw ?? {};
  const introToLocationPauseMs =
    typeof src.introToLocationPauseMs === 'number' && Number.isFinite(src.introToLocationPauseMs)
      ? Math.round(clampNum(src.introToLocationPauseMs, DEFAULT_RADIO_TUNING.introToLocationPauseMs, 0, 500))
      : typeof src.introPauseSec === 'number' && Number.isFinite(src.introPauseSec)
        ? Math.round(clampNum(src.introPauseSec * 1000, DEFAULT_RADIO_TUNING.introToLocationPauseMs, 0, 500))
        : DEFAULT_RADIO_TUNING.introToLocationPauseMs;
  const locationToFaultPauseMs =
    typeof src.locationToFaultPauseMs === 'number' && Number.isFinite(src.locationToFaultPauseMs)
      ? Math.round(clampNum(src.locationToFaultPauseMs, DEFAULT_RADIO_TUNING.locationToFaultPauseMs, 0, 600))
      : typeof src.clausePauseSec === 'number' && Number.isFinite(src.clausePauseSec)
        ? Math.round(clampNum(src.clausePauseSec * 1000, DEFAULT_RADIO_TUNING.locationToFaultPauseMs, 0, 600))
        : typeof src.clausePauseMs === 'number' && Number.isFinite(src.clausePauseMs)
          ? Math.round(clampNum(src.clausePauseMs, DEFAULT_RADIO_TUNING.locationToFaultPauseMs, 0, 600))
          : DEFAULT_RADIO_TUNING.locationToFaultPauseMs;
  const rogerDelayMinSec = clampNum(src.rogerDelayMinSec, DEFAULT_RADIO_TUNING.rogerDelayMinSec, 0, 5.0);
  const rogerDelayMaxSec = Math.max(
    rogerDelayMinSec,
    clampNum(src.rogerDelayMaxSec, DEFAULT_RADIO_TUNING.rogerDelayMaxSec, 0, 8.0),
  );
  return {
    introToLocationPauseMs,
    locationToFaultPauseMs,
    turn1To2PauseMs: sanitizePauseRange(src.turn1To2PauseMs, DEFAULT_RADIO_TUNING.turn1To2PauseMs, 5000),
    turn2To3PauseMs: sanitizePauseRange(src.turn2To3PauseMs, DEFAULT_RADIO_TUNING.turn2To3PauseMs, 3000),
    turn3To4PauseMs: sanitizePauseRange(src.turn3To4PauseMs, DEFAULT_RADIO_TUNING.turn3To4PauseMs, 4000),
    introSpeedMultiplier: clampNum(
      src.introSpeedMultiplier,
      DEFAULT_RADIO_TUNING.introSpeedMultiplier,
      0.95,
      1.25,
    ),
    introTrailingTrimDb: Math.round(
      clampNum(src.introTrailingTrimDb, DEFAULT_RADIO_TUNING.introTrailingTrimDb, -45, -15),
    ),
    rogerDelayMinSec,
    rogerDelayMaxSec,
    speedScale: clampNum(src.speedScale, DEFAULT_RADIO_TUNING.speedScale, 0.7, 1.4),
    pitchCents: Math.round(clampNum(src.pitchCents, DEFAULT_RADIO_TUNING.pitchCents, -600, 600)),
    highpassHzOffset: Math.round(clampNum(src.highpassHzOffset, DEFAULT_RADIO_TUNING.highpassHzOffset, -150, 300)),
    lowpassHzOffset: Math.round(clampNum(src.lowpassHzOffset, DEFAULT_RADIO_TUNING.lowpassHzOffset, -1000, 1500)),
    hissLevel: clampNum(src.hissLevel, DEFAULT_RADIO_TUNING.hissLevel, 0, 0.08),
  };
}

export function samplePauseRangeMs(
  range: PauseRangeMs,
  rng: () => number = Math.random,
): number {
  const minMs = Math.max(0, Math.round(range.min));
  const maxMs = Math.max(minMs, Math.round(range.max));
  const raw = rng();
  const r = Math.max(0, Math.min(1, Number.isFinite(raw) ? raw : 0));
  return Math.round(minMs + r * (maxMs - minMs));
}

export function sampleRogerDelayMs(
  tuning: Pick<RadioTuningConfig, 'rogerDelayMinSec' | 'rogerDelayMaxSec'> = DEFAULT_RADIO_TUNING,
  rng: () => number = Math.random,
): number {
  const minSec = Math.max(0, tuning.rogerDelayMinSec);
  const maxSec = Math.max(minSec, tuning.rogerDelayMaxSec);
  const r = Math.max(0, Math.min(1, Number.isFinite(rng()) ? rng() : 0));
  return Math.round((minSec + r * (maxSec - minSec)) * 1000);
}

export interface ActiveRadioCaption {
  readonly text: string;
  readonly engine: 'neural' | 'webspeech';
  readonly voiceLabel?: string;
  readonly voiceRole?: string;
  readonly speakerName?: string;
}

export interface RadioCallOptions {
  readonly voiceId?: string | null;
  readonly speakerName?: string;
  readonly themeName?: string;
  readonly spokenName?: string;
  readonly faultId?: FaultId | null;
  readonly symptomLabel?: string;
  readonly force?: boolean;
  readonly bypassPoolCap?: boolean;
  readonly delayBeforeMs?: number;
  readonly tuning?: RadioTuningInput;
  readonly isStillRelevant?: () => boolean;
  readonly onStart?: () => void;
  readonly onError?: (reason: string) => void;
}

const NEURAL_LIVE_TIMEOUT_MS = 2500;
const NEURAL_FORCE_TIMEOUT_MS = 20000;
const NEURAL_WASM_TIMEOUT_MS = 60000;
const NEURAL_EXCHANGE_WAIT_TIMEOUT_MS = 12000;
const RADIO_BACKEND_STORAGE_KEY = 'slot_sim_radio_backend_v1';
const WEB_SPEECH_WATCHDOG_MIN_MS = 4500;
const WEB_SPEECH_WATCHDOG_MAX_MS = 12000;
const BAKED_RADIO_MANIFEST_URL = './assets/radio/manifest.json';
const BAKED_RADIO_BASE_URL = './assets/radio/';

export function splitRadioCallClauses(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const parts = trimmed
    .split(/\s*(?:—|–|\.{3,}|…)\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  return parts.length > 0 ? parts : [trimmed];
}

export type RadioClauseKind = 'intro' | 'roger_opener' | 'location' | 'fault' | 'roger' | 'other';

interface MatchableClause {
  readonly raw: string;
  readonly matchText: string;
  readonly matchLower: string;
}

const INTROS_LONGEST_FIRST: readonly MatchableClause[] = (() => {
  const entries: MatchableClause[] = [];
  const seen = new Set<string>();
  for (const intro of ALL_RADIO_INTRO_CLAUSES) {
    for (const candidate of [intro.text, stripTtsMarkup(intro.text)]) {
      const lower = candidate.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      entries.push({ raw: intro.text, matchText: candidate, matchLower: lower });
    }
  }
  return entries.sort((a, b) => b.matchText.length - a.matchText.length);
})();

const ROGER_OPENERS_LONGEST_FIRST: readonly MatchableClause[] = [...ALL_RADIO_ROGER_OPENERS]
  .map((o) => ({ raw: o.text, matchText: o.text, matchLower: o.text.toLowerCase() }))
  .sort((a, b) => b.matchText.length - a.matchText.length);

const SINGLE_ROGER_SET = new Set(ALL_RADIO_ROGER_CLAUSES.map((r) => r.text.toLowerCase()));

export function computeClauseSynthesisSpeed(
  baseSpeed: number,
  clauseKind: RadioClauseKind,
  tuning: Pick<RadioTuningConfig, 'speedScale' | 'pitchCents' | 'introSpeedMultiplier'>,
): number {
  const pitchRatio = Math.pow(2, tuning.pitchCents / 1200);
  const mult = clauseKind === 'intro' ? tuning.introSpeedMultiplier : 1;
  if (tuning.pitchCents === 0 && tuning.speedScale === 1 && mult === 1) {
    return baseSpeed;
  }
  return Math.max(0.5, Math.min(2.0, (baseSpeed * tuning.speedScale * mult) / pitchRatio));
}

export function analyzeRadioClauses(clauses: readonly string[]): {
  clauses: string[];
  hasIntroSplit: boolean;
  clauseKinds: RadioClauseKind[];
} {
  if (clauses.length === 3) {
    const firstLower = clauses[0].trim().toLowerCase();
    const matchedIntro = INTROS_LONGEST_FIRST.find((i) => i.matchLower === firstLower);
    if (matchedIntro) {
      return {
        clauses: [matchedIntro.raw, clauses[1], clauses[2]],
        hasIntroSplit: true,
        clauseKinds: ['intro', 'location', 'fault'],
      };
    }
  }
  if (clauses.length === 2) {
    const first = clauses[0].trim();
    const firstLower = first.toLowerCase();
    for (const intro of INTROS_LONGEST_FIRST) {
      const prefix = `${intro.matchLower} `;
      if (firstLower.startsWith(prefix) && first.length > prefix.length) {
        const rest = first.slice(intro.matchText.length).trim();
        if (rest.length > 0) {
          return {
            clauses: [intro.raw, rest, clauses[1]],
            hasIntroSplit: true,
            clauseKinds: ['intro', 'location', 'fault'],
          };
        }
      }
    }
    const matchedOpener = ROGER_OPENERS_LONGEST_FIRST.find((o) => o.matchLower === firstLower);
    if (matchedOpener) {
      return {
        clauses: [matchedOpener.raw, clauses[1]],
        hasIntroSplit: true,
        clauseKinds: ['roger_opener', 'location'],
      };
    }
  }
  if (clauses.length === 1) {
    const only = clauses[0].trim();
    const onlyLower = only.toLowerCase();
    for (const opener of ROGER_OPENERS_LONGEST_FIRST) {
      const prefix = `${opener.matchLower} `;
      if (onlyLower.startsWith(prefix) && only.length > prefix.length) {
        const rest = only.slice(opener.matchText.length).trim();
        if (rest.length > 0) {
          return {
            clauses: [opener.raw, rest],
            hasIntroSplit: true,
            clauseKinds: ['roger_opener', 'location'],
          };
        }
      }
    }
    if (SINGLE_ROGER_SET.has(onlyLower)) {
      return {
        clauses: [only],
        hasIntroSplit: false,
        clauseKinds: ['roger'],
      };
    }
  }
  return {
    clauses: [...clauses],
    hasIntroSplit: false,
    clauseKinds: clauses.map(() => 'other'),
  };
}

export function expandIntroLocationClauses(clauses: readonly string[]): {
  clauses: string[];
  hasIntroSplit: boolean;
} {
  const analyzed = analyzeRadioClauses(clauses);
  return { clauses: analyzed.clauses, hasIntroSplit: analyzed.hasIntroSplit };
}

export function buildClausePauseArray(
  clauseCount: number,
  hasIntroSplit: boolean,
  tuning: Pick<RadioTuningConfig, 'introToLocationPauseMs' | 'locationToFaultPauseMs'>,
): number[] {
  const gapCount = Math.max(0, clauseCount - 1);
  if (gapCount === 0) return [];
  const introPauseSec = tuning.introToLocationPauseMs / 1000;
  const locFaultPauseSec = tuning.locationToFaultPauseMs / 1000;
  if (hasIntroSplit) {
    const gaps = [introPauseSec];
    for (let i = 1; i < gapCount; i += 1) gaps.push(locFaultPauseSec);
    return gaps;
  }
  return Array.from({ length: gapCount }, () => locFaultPauseSec);
}

export interface RadioServiceCallBuild {
  readonly text: string;
  readonly clauses: readonly [string, string, string];
  readonly introId: string;
  readonly locationId: string;
  readonly faultId: string;
}

export function buildRadioServiceCall(opts: {
  themeName?: string;
  spokenName?: string;
  faultId?: FaultId | null;
  symptomLabel?: string;
  introId?: string;
  rng?: () => number;
}): RadioServiceCallBuild {
  const theme = normalizeRadioThemeName(opts.themeName, opts.spokenName);
  const faultLabel = formatRadioFaultLabel(opts.faultId, opts.symptomLabel);
  const faultText = /[.!?]$/.test(faultLabel) ? faultLabel : `${faultLabel}.`;
  const locationText = theme === 'the floor' ? 'on the floor' : `at ${theme}`;

  let chosenIntro = opts.introId
    ? ALL_RADIO_INTRO_CLAUSES.find((i) => i.id === opts.introId)
    : undefined;
  if (!chosenIntro) {
    const raw = opts.rng ? opts.rng() : Math.random();
    const idx = Math.max(
      0,
      Math.min(ALL_RADIO_INTRO_CLAUSES.length - 1, Math.floor(raw * ALL_RADIO_INTRO_CLAUSES.length)),
    );
    chosenIntro = ALL_RADIO_INTRO_CLAUSES[idx];
  }

  return {
    text: `${stripTtsMarkup(chosenIntro.text)} — ${locationText} — ${faultText}`,
    clauses: [chosenIntro.text, locationText, faultText],
    introId: chosenIntro.id,
    locationId: resolveLocationClauseId(opts.themeName, opts.spokenName),
    faultId: resolveFaultClauseId(opts.faultId),
  };
}

export function buildRadioServiceCallText(opts: {
  themeName?: string;
  spokenName?: string;
  faultId?: FaultId | null;
  symptomLabel?: string;
  introId?: string;
  rng?: () => number;
}): string {
  return buildRadioServiceCall(opts).text;
}

export interface RadioRogerCallOptions {
  readonly themeName?: string;
  readonly spokenName?: string;
  readonly locationFreeChance?: number;
  readonly rng?: () => number;
}

export interface RadioRogerCallBuild {
  readonly text: string;
  readonly clauses: readonly [string] | readonly [string, string];
  readonly locationFree: boolean;
  readonly rogerId: string;
  readonly locationId?: string;
}

export function buildRadioRogerCall(opts: RadioRogerCallOptions = {}): RadioRogerCallBuild {
  const rng = opts.rng ?? Math.random;
  const chance = clampNum(opts.locationFreeChance, ROGER_LOCATION_FREE_CHANCE, 0, 1);
  const roll = clampNum(rng(), 0, 0, 0.999999);
  if (roll < chance) {
    const idxRaw = clampNum(rng(), 0, 0, 0.999999);
    const idx = Math.max(
      0,
      Math.min(ALL_RADIO_ROGER_CLAUSES.length - 1, Math.floor(idxRaw * ALL_RADIO_ROGER_CLAUSES.length)),
    );
    const chosen = ALL_RADIO_ROGER_CLAUSES[idx];
    return {
      text: stripTtsMarkup(chosen.text),
      clauses: [chosen.text],
      locationFree: true,
      rogerId: chosen.id,
    };
  }
  const idxRaw = clampNum(rng(), 0, 0, 0.999999);
  const idx = Math.max(
    0,
    Math.min(ALL_RADIO_ROGER_OPENERS.length - 1, Math.floor(idxRaw * ALL_RADIO_ROGER_OPENERS.length)),
  );
  const opener = ALL_RADIO_ROGER_OPENERS[idx];
  const theme = normalizeRadioThemeName(opts.themeName, opts.spokenName);
  const locationText = theme === 'the floor' ? 'on the floor' : `at ${theme}`;
  return {
    text: `${stripTtsMarkup(opener.text)} — ${locationText}`,
    clauses: [opener.text, locationText],
    locationFree: false,
    rogerId: opener.id,
    locationId: resolveLocationClauseId(opts.themeName, opts.spokenName),
  };
}

export function buildRadioRogerCallText(
  optsOrRng?: RadioRogerCallOptions | (() => number),
): string {
  if (typeof optsOrRng === 'function') {
    return buildRadioRogerCall({ rng: optsOrRng }).text;
  }
  return buildRadioRogerCall(optsOrRng).text;
}

export function resolveStaffVoiceId(
  staffId: string,
  activePool: readonly NeuralRadioVoice[],
  bindings: Map<string, string>,
  avoidVoiceId?: string | null,
): string | null {
  if (activePool.length === 0) return null;
  const existing = bindings.get(staffId);
  if (
    existing &&
    isValidRadioVoiceId(existing) &&
    (existing !== avoidVoiceId || activePool.length === 1)
  ) {
    return existing;
  }

  const poolIds = new Set(activePool.map((v) => v.id));
  const used = new Set<string>();
  const assignedVoices: string[] = [];
  for (const [id, vId] of bindings.entries()) {
    if (id !== staffId) {
      assignedVoices.push(vId);
      if (poolIds.has(vId)) used.add(vId);
    }
  }

  const sortedPool = [...activePool].sort(
    (a, b) => getRadioVoicePriorityIndex(a.id) - getRadioVoicePriorityIndex(b.id),
  );
  const candidateUnused = sortedPool.find((v) => !used.has(v.id) && v.id !== avoidVoiceId);
  if (candidateUnused) {
    bindings.set(staffId, candidateUnused.id);
    return candidateUnused.id;
  }

  if (activePool.length < RADIO_VOICE_PRIORITY.length) {
    const candidateAvoid = sortedPool.find((v) => v.id !== avoidVoiceId) ?? sortedPool[0];
    bindings.set(staffId, candidateAvoid.id);
    return candidateAvoid.id;
  }

  const chosen = pickNextRadioVoice({
    assignedVoices,
    reservedVoices: avoidVoiceId ? [avoidVoiceId] : undefined,
    useAllVoices: false,
  });
  bindings.set(staffId, chosen);
  return chosen;
}

const RECENCY_WEIGHTS: readonly number[] = [0, 0.12, 0.3, 0.55, 0.8];
const MAX_RECENT_VOICES = RECENCY_WEIGHTS.length;

function recordRecentVoice(history: string[], key: string): void {
  history.push(key);
  if (history.length > MAX_RECENT_VOICES) {
    history.splice(0, history.length - MAX_RECENT_VOICES);
  }
}

export function pickWeightedVoice<T>(
  voices: readonly T[],
  recentKeys: readonly string[],
  getKey: (voice: T) => string,
  rng: () => number = Math.random,
): T | null {
  if (voices.length === 0) return null;
  if (voices.length === 1) return voices[0];

  const weights = voices.map((v) => {
    const key = getKey(v);
    for (let i = recentKeys.length - 1, dist = 0; i >= 0 && dist < RECENCY_WEIGHTS.length; i -= 1, dist += 1) {
      if (recentKeys[i] === key) {
        return RECENCY_WEIGHTS[dist];
      }
    }
    return 1;
  });

  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  if (totalWeight <= 0) {
    const fallbackIdx = Math.max(0, Math.min(voices.length - 1, Math.floor(rng() * voices.length)));
    return voices[fallbackIdx];
  }

  let threshold = Math.max(0, Math.min(0.999999, rng())) * totalWeight;
  for (let i = 0; i < voices.length; i += 1) {
    if (weights[i] <= 0) continue;
    if (threshold < weights[i]) return voices[i];
    threshold -= weights[i];
  }
  for (let i = voices.length - 1; i >= 0; i -= 1) {
    if (weights[i] > 0) return voices[i];
  }
  return voices[0];
}

export function pickNonRepeatingVoice<T>(
  voices: readonly T[],
  lastKey: string | null,
  getKey: (voice: T) => string,
  rng: () => number = Math.random,
): T | null {
  return pickWeightedVoice(voices, lastKey !== null ? [lastKey] : [], getKey, rng);
}

export function selectBestNeuralVoice(
  voices: readonly NeuralRadioVoice[],
  recentVoiceIds: string | readonly string[] | null,
  readyVoiceIds: ReadonlySet<string>,
  explicitVoiceId?: string | null,
  rng: () => number = Math.random,
): NeuralRadioVoice | null {
  if (voices.length === 0) return null;
  if (explicitVoiceId) {
    const exact = voices.find((v) => v.id === explicitVoiceId);
    if (exact) return exact;
  }
  const recent =
    recentVoiceIds === null
      ? []
      : typeof recentVoiceIds === 'string'
        ? [recentVoiceIds]
        : recentVoiceIds;
  const lastVoiceId = recent.length > 0 ? recent[recent.length - 1] : null;
  const warmVoices = voices.filter((v) => readyVoiceIds.has(v.id));
  if (warmVoices.length >= 2 || (warmVoices.length === 1 && warmVoices[0].id !== lastVoiceId)) {
    return pickWeightedVoice(warmVoices, recent, (v) => v.id, rng);
  }
  return pickWeightedVoice(voices, recent, (v) => v.id, rng);
}

function sortByVoicePriority(voices: readonly NeuralRadioVoice[]): NeuralRadioVoice[] {
  return [...voices].sort(
    (a, b) => getRadioVoicePriorityIndex(a.id) - getRadioVoicePriorityIndex(b.id),
  );
}

export function getEffectiveNeuralVoicePool(
  voices: readonly NeuralRadioVoice[],
  staffCount: number,
  useAllVoices: boolean,
): readonly NeuralRadioVoice[] {
  if (voices.length === 0) return [];
  if (useAllVoices) return voices;
  const clamped = Math.max(1, Math.min(voices.length, Math.floor(staffCount || 1)));
  return sortByVoicePriority(voices).slice(0, clamped);
}

export function getWarmupNeuralVoicePool(
  voices: readonly NeuralRadioVoice[],
  staffCount: number,
  useAllVoices: boolean,
  standbyExtra: number = RADIO_STANDBY_WARM_VOICES,
): readonly NeuralRadioVoice[] {
  if (voices.length === 0) return [];
  if (useAllVoices) return voices;
  const active = Math.max(1, Math.floor(staffCount || 1));
  const extra = Math.max(0, Math.floor(standbyExtra));
  const clamped = Math.min(voices.length, active + extra);
  return sortByVoicePriority(voices).slice(0, clamped);
}

export function computeRadioVoiceReadiness(params: {
  voices: readonly NeuralRadioVoice[];
  activePool: readonly NeuralRadioVoice[];
  warmPool?: readonly NeuralRadioVoice[];
  targetClauses: readonly { readonly id: string; readonly text: string }[];
  cachedClausesByVoice: ReadonlyMap<string, ReadonlySet<string>>;
  bakedClipsByVoice?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  status: NeuralVoiceStatus;
  device?: 'webgpu' | 'wasm';
  useAllVoices: boolean;
  staffCount: number;
}): RadioReadinessSnapshot {
  const {
    voices,
    activePool,
    warmPool = activePool,
    targetClauses,
    cachedClausesByVoice,
    bakedClipsByVoice,
    status,
    device,
    useAllVoices,
    staffCount,
  } = params;
  const clausesPerVoice = targetClauses.length;
  const countMatched = (voiceId: string): number => {
    const cached = cachedClausesByVoice.get(voiceId);
    const baked = bakedClipsByVoice?.[voiceId];
    let count = 0;
    for (const c of targetClauses) {
      if (baked?.[c.id] || cached?.has(c.text.trim())) {
        count += 1;
      }
    }
    return count;
  };

  let readyVoices = 0;
  let warmingVoices = 0;
  for (const v of activePool) {
    const matched = countMatched(v.id);
    if (clausesPerVoice > 0 && matched >= clausesPerVoice) {
      readyVoices += 1;
    } else if (matched > 0) {
      warmingVoices += 1;
    }
  }

  let cachedClauses = 0;
  for (const v of warmPool) {
    cachedClauses += countMatched(v.id);
  }

  const activeIds = new Set(activePool.map((v) => v.id));
  const standbyVoices = warmPool.filter((v) => !activeIds.has(v.id));
  let standbyReadyVoices = 0;
  for (const v of standbyVoices) {
    const matched = countMatched(v.id);
    if (clausesPerVoice > 0 && matched >= clausesPerVoice) {
      standbyReadyVoices += 1;
    }
  }

  let readyVoicesAll = 0;
  for (const v of voices) {
    const matched = countMatched(v.id);
    if (clausesPerVoice > 0 && matched >= clausesPerVoice) {
      readyVoicesAll += 1;
    }
  }

  return {
    status,
    ...(device ? { device } : {}),
    readyVoices,
    warmingVoices,
    activePoolSize: activePool.length,
    warmPoolSize: warmPool.length,
    standbyReadyVoices,
    standbyTargetVoices: standbyVoices.length,
    totalVoices: voices.length,
    readyVoicesAll,
    cachedClauses,
    targetClauses: warmPool.length * clausesPerVoice,
    clausesPerVoice,
    useAllVoices,
    staffCount: Math.max(1, Math.floor(staffCount || 1)),
  };
}

interface PendingSynthesis {
  readonly resolve: (data: {
    samples: Float32Array;
    sampleRate: number;
    device?: 'webgpu' | 'wasm';
    waveformHealth?: WaveformHealthResult;
  }) => void;
  readonly reject: (err: Error) => void;
}

interface RadioBusNodes {
  readonly input: GainNode;
  readonly highpass: BiquadFilterNode;
  readonly lowpass: BiquadFilterNode;
  readonly compressor: DynamicsCompressorNode;
  readonly disconnect: () => void;
}

interface BakedRadioVoice {
  readonly id: string;
  readonly low: number;
  readonly high: number;
}

interface BakedRadioManifest {
  readonly voices: readonly BakedRadioVoice[];
  readonly clips: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

let initialized = false;
let worker: Worker | null = null;
let neuralStatus: NeuralVoiceStatus = 'off';
let neuralDevice: 'webgpu' | 'wasm' | undefined;
let neuralError: string | undefined;
let activeCaption: ActiveRadioCaption | null = null;
let requestCounter = 0;
const recentNeuralVoiceIds: string[] = [];
const recentOsVoiceURIs: string[] = [];
let noiseBuffer: AudioBuffer | null = null;
let cancelToken = 0;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeVoiceSource: AudioBufferSourceNode | null = null;
let activeHissSource: AudioBufferSourceNode | null = null;
let activeBus: RadioBusNodes | null = null;
let activeTimer: number | null = null;
let activeClauseTimer: number | null = null;
let activeDelayTimer: number | null = null;
let activeDelayResolve: (() => void) | null = null;
let activePlaybackResolve: (() => void) | null = null;
let bakedManifest: BakedRadioManifest | null = null;
let bakedManifestStarted = false;

const pending = new Map<number, PendingSynthesis>();
const cachedClausesByVoice = new Map<string, Set<string>>();
const bakedBufferCache = new Map<string, AudioBuffer>();
const statusListeners = new Set<(snapshot: RadioStatusSnapshot) => void>();
const captionListeners = new Set<(caption: ActiveRadioCaption | null) => void>();
const readinessListeners = new Set<(snapshot: RadioReadinessSnapshot) => void>();
const tuningListeners = new Set<(tuning: RadioTuningConfig) => void>();
const backendListeners = new Set<(pref: NeuralBackendPreference) => void>();
const probeListeners = new Set<(probe: WebGpuProbeSnapshot | null) => void>();

export interface WebGpuProbeSnapshot {
  readonly health: WaveformHealthResult;
  readonly fellBackToWasm: boolean;
}

export type VoiceCompareVersion = 'webspeech' | 'wasm' | 'webgpu';

export interface VoiceCompareResult {
  readonly version: VoiceCompareVersion;
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly device?: 'webgpu' | 'wasm';
  readonly health?: WaveformHealthResult;
  readonly error?: string;
}

function loadSavedBackendPreference(): NeuralBackendPreference {
  try {
    const raw = globalThis.localStorage?.getItem(RADIO_BACKEND_STORAGE_KEY);
    if (raw === 'auto' || raw === 'wasm' || raw === 'webgpu') return raw;
  } catch {
    // Ignore storage read errors in restricted/headless contexts.
  }
  return 'auto';
}

function persistBackendPreference(pref: NeuralBackendPreference): void {
  try {
    globalThis.localStorage?.setItem(RADIO_BACKEND_STORAGE_KEY, pref);
  } catch {
    // Ignore storage write errors in restricted/headless contexts.
  }
}

let neuralBackendPref: NeuralBackendPreference = loadSavedBackendPreference();
let auditionInProgress = false;
let lastWebGpuProbe: WebGpuProbeSnapshot | null = null;

export function getNeuralBackendPreference(): NeuralBackendPreference {
  return neuralBackendPref;
}

export function onNeuralBackendChange(cb: (pref: NeuralBackendPreference) => void): () => void {
  backendListeners.add(cb);
  return () => {
    backendListeners.delete(cb);
  };
}

export function getWebGpuProbeSnapshot(): WebGpuProbeSnapshot | null {
  return lastWebGpuProbe ? { ...lastWebGpuProbe } : null;
}

export function onWebGpuProbeChange(cb: (probe: WebGpuProbeSnapshot | null) => void): () => void {
  probeListeners.add(cb);
  return () => {
    probeListeners.delete(cb);
  };
}

function notifyProbe(probe: WebGpuProbeSnapshot | null): void {
  lastWebGpuProbe = probe;
  const snap = probe ? { ...probe } : null;
  for (const cb of probeListeners) {
    try {
      cb(snap);
    } catch {
      // Ignore listener errors.
    }
  }
}

export function setNeuralBackendPreference(pref: NeuralBackendPreference): void {
  if (pref !== 'auto' && pref !== 'wasm' && pref !== 'webgpu') return;
  const changed = neuralBackendPref !== pref;
  neuralBackendPref = pref;
  persistBackendPreference(pref);
  for (const cb of backendListeners) {
    try {
      cb(neuralBackendPref);
    } catch {
      // Ignore listener errors.
    }
  }
  if (changed && worker) {
    disableNeuralVoices();
    enableNeuralVoices();
  }
}

let radioStaffCount = 1;
let radioUseAllVoices = false;
let radioTuning: RadioTuningConfig = { ...DEFAULT_RADIO_TUNING };
let lastFloorThemes: string[] = [];
let trackedFloorClauses: { id: string; text: string }[] = [];
const staffVoiceBindings = new Map<string, string>();

export function syncRadioStaffRoster(staff: readonly StaffVoiceRecord[]): void {
  const prevActiveSig = getActiveNeuralVoices()
    .map((v) => v.id)
    .join(',');
  const prevWarmSig = getWarmupNeuralVoices()
    .map((v) => v.id)
    .join(',');

  const synced = syncStaffRadioVoices(staff, { useAllVoices: radioUseAllVoices });
  staffVoiceBindings.clear();
  for (const [staffId, voiceId] of synced.entries()) {
    staffVoiceBindings.set(staffId, voiceId);
  }
  radioStaffCount = Math.max(1, staff.length);

  const nextActiveSig = getActiveNeuralVoices()
    .map((v) => v.id)
    .join(',');
  const nextWarmSig = getWarmupNeuralVoices()
    .map((v) => v.id)
    .join(',');
  if (nextActiveSig !== prevActiveSig || nextWarmSig !== prevWarmSig) {
    notifyReadiness();
    if (!radioUseAllVoices && worker && neuralStatus === 'ready') {
      prewarmRadioFloor(lastFloorThemes, { replace: true });
    }
  }
}

export function resolveVoiceForStaff(staffId?: string, avoidStaffId?: string): string | null {
  if (!staffId || radioUseAllVoices) return null;
  const avoidVoiceId = avoidStaffId ? staffVoiceBindings.get(avoidStaffId) ?? null : null;
  return resolveStaffVoiceId(staffId, getActiveNeuralVoices(), staffVoiceBindings, avoidVoiceId);
}

export function clearStaffVoiceBindings(): void {
  staffVoiceBindings.clear();
}

function getActiveNeuralVoices(): readonly NeuralRadioVoice[] {
  if (radioUseAllVoices) return NEURAL_RADIO_VOICES;
  const byId = new Map(NEURAL_RADIO_VOICES.map((v) => [v.id, v]));
  const selectedIds = new Set<string>();
  for (const voiceId of staffVoiceBindings.values()) {
    if (byId.has(voiceId)) selectedIds.add(voiceId);
  }
  const targetCount = Math.max(1, Math.min(NEURAL_RADIO_VOICES.length, Math.floor(radioStaffCount || 1)));
  for (const id of RADIO_VOICE_PRIORITY) {
    if (selectedIds.size >= targetCount) break;
    if (byId.has(id)) selectedIds.add(id);
  }
  const pool: NeuralRadioVoice[] = [];
  for (const id of RADIO_VOICE_PRIORITY) {
    if (selectedIds.has(id)) {
      const v = byId.get(id);
      if (v) pool.push(v);
    }
  }
  return pool;
}

function getWarmupNeuralVoices(): readonly NeuralRadioVoice[] {
  if (radioUseAllVoices) return NEURAL_RADIO_VOICES;
  const active = getActiveNeuralVoices();
  const byId = new Map(NEURAL_RADIO_VOICES.map((v) => [v.id, v]));
  const standbyIds = pickStandbyRadioVoices(
    active.map((v) => v.id),
    RADIO_STANDBY_WARM_VOICES,
    false,
  );
  const out = [...active];
  for (const id of standbyIds) {
    const v = byId.get(id);
    if (v) out.push(v);
  }
  return out;
}

function cloneRadioTuning(t: RadioTuningConfig): RadioTuningConfig {
  return {
    ...t,
    turn1To2PauseMs: { ...t.turn1To2PauseMs },
    turn2To3PauseMs: { ...t.turn2To3PauseMs },
    turn3To4PauseMs: { ...t.turn3To4PauseMs },
  };
}

function mergeRadioTuning(base: RadioTuningConfig, patch?: RadioTuningInput): RadioTuningConfig {
  if (!patch) return cloneRadioTuning(base);
  const loweredMin =
    patch.rogerDelayMaxSec !== undefined &&
    patch.rogerDelayMinSec === undefined &&
    patch.rogerDelayMaxSec < base.rogerDelayMinSec
      ? Math.max(0, patch.rogerDelayMaxSec)
      : undefined;
  const useLegacyIntro =
    patch.introToLocationPauseMs === undefined && patch.introPauseSec !== undefined;
  const useLegacyLocFault =
    patch.locationToFaultPauseMs === undefined &&
    (patch.clausePauseSec !== undefined || patch.clausePauseMs !== undefined);
  const merged: RadioTuningInput = {
    ...base,
    ...patch,
    turn1To2PauseMs: patch.turn1To2PauseMs
      ? { ...base.turn1To2PauseMs, ...patch.turn1To2PauseMs }
      : { ...base.turn1To2PauseMs },
    turn2To3PauseMs: patch.turn2To3PauseMs
      ? { ...base.turn2To3PauseMs, ...patch.turn2To3PauseMs }
      : { ...base.turn2To3PauseMs },
    turn3To4PauseMs: patch.turn3To4PauseMs
      ? { ...base.turn3To4PauseMs, ...patch.turn3To4PauseMs }
      : { ...base.turn3To4PauseMs },
    ...(useLegacyIntro ? { introToLocationPauseMs: undefined } : {}),
    ...(useLegacyLocFault ? { locationToFaultPauseMs: undefined } : {}),
    ...(loweredMin !== undefined ? { rogerDelayMinSec: loweredMin } : {}),
  };
  return sanitizeRadioTuning(merged);
}

export function getRadioTuning(): RadioTuningConfig {
  return cloneRadioTuning(radioTuning);
}

function notifyTuning(): void {
  const snap = getRadioTuning();
  for (const cb of tuningListeners) {
    try {
      cb(snap);
    } catch {
      // Ignore listener errors.
    }
  }
}

export function setRadioTuning(patch: RadioTuningInput): RadioTuningConfig {
  radioTuning = mergeRadioTuning(radioTuning, patch);
  notifyTuning();
  return getRadioTuning();
}

export function resetRadioTuning(): RadioTuningConfig {
  radioTuning = cloneRadioTuning(DEFAULT_RADIO_TUNING);
  notifyTuning();
  return getRadioTuning();
}

export function onRadioTuningChange(cb: (tuning: RadioTuningConfig) => void): () => void {
  tuningListeners.add(cb);
  return () => {
    tuningListeners.delete(cb);
  };
}

export function getRadioVoiceStatuses(): RadioVoiceDebugStatus[] {
  const activeIds = new Set(getActiveNeuralVoices().map((v) => v.id));
  const warmIds = new Set(getWarmupNeuralVoices().map((v) => v.id));
  const totalClauses = trackedFloorClauses.length;
  return NEURAL_RADIO_VOICES.map((v) => {
    const cached = cachedClausesByVoice.get(v.id);
    const baked = bakedManifest?.clips[v.id];
    let matched = 0;
    for (const c of trackedFloorClauses) {
      if (baked?.[c.id] || cached?.has(c.text.trim())) {
        matched += 1;
      }
    }
    return {
      id: v.id,
      role: v.role,
      inActivePool: activeIds.has(v.id),
      inWarmPool: warmIds.has(v.id),
      cachedClauses: matched,
      totalClauses,
      ready: totalClauses > 0 && matched >= totalClauses,
    };
  });
}

export function getRadioUseAllVoices(): boolean {
  return radioUseAllVoices;
}

export function getRadioReadinessSnapshot(): RadioReadinessSnapshot {
  return computeRadioVoiceReadiness({
    voices: NEURAL_RADIO_VOICES,
    activePool: getActiveNeuralVoices(),
    warmPool: getWarmupNeuralVoices(),
    targetClauses: trackedFloorClauses,
    cachedClausesByVoice,
    bakedClipsByVoice: bakedManifest?.clips,
    status: neuralStatus,
    device: neuralDevice,
    useAllVoices: radioUseAllVoices,
    staffCount: radioStaffCount,
  });
}

function notifyReadiness(): void {
  const snap = getRadioReadinessSnapshot();
  for (const cb of readinessListeners) {
    try {
      cb(snap);
    } catch {
      // Ignore listener errors.
    }
  }
}

export function onRadioReadinessChange(cb: (snapshot: RadioReadinessSnapshot) => void): () => void {
  readinessListeners.add(cb);
  return () => {
    readinessListeners.delete(cb);
  };
}

export function setRadioUseAllVoices(enabled: boolean): void {
  const next = Boolean(enabled);
  if (radioUseAllVoices === next) return;
  const prevActive = getActiveNeuralVoices().length;
  const prevWarm = getWarmupNeuralVoices().length;
  radioUseAllVoices = next;
  const nextActive = getActiveNeuralVoices().length;
  const nextWarm = getWarmupNeuralVoices().length;
  notifyReadiness();
  if ((nextActive !== prevActive || nextWarm !== prevWarm) && worker && neuralStatus === 'ready') {
    prewarmRadioFloor(lastFloorThemes, { replace: true });
  }
}

export function setRadioStaffCount(count: number): void {
  const clamped = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
  if (radioStaffCount === clamped) return;
  const prevActive = getActiveNeuralVoices().length;
  const prevWarm = getWarmupNeuralVoices().length;
  radioStaffCount = clamped;
  const nextActive = getActiveNeuralVoices().length;
  const nextWarm = getWarmupNeuralVoices().length;
  if (nextActive !== prevActive || nextWarm !== prevWarm) {
    notifyReadiness();
    if (!radioUseAllVoices && worker && neuralStatus === 'ready') {
      prewarmRadioFloor(lastFloorThemes, { replace: true });
    }
  }
}

function notifyStatus(status: NeuralVoiceStatus, error?: string, device?: 'webgpu' | 'wasm'): void {
  neuralStatus = status;
  neuralError = error;
  neuralDevice = status === 'ready' ? device ?? neuralDevice : undefined;
  const snap: RadioStatusSnapshot = {
    status,
    ...(neuralDevice ? { device: neuralDevice } : {}),
    ...(error ? { error } : {}),
  };
  for (const cb of statusListeners) {
    try {
      cb(snap);
    } catch {
      // Ignore listener errors.
    }
  }
  notifyReadiness();
}

function notifyCaption(caption: ActiveRadioCaption | null): void {
  activeCaption = caption ? { ...caption, text: stripTtsMarkup(caption.text) } : null;
  for (const cb of captionListeners) {
    try {
      cb(activeCaption);
    } catch {
      // Ignore listener errors.
    }
  }
}

export function getNeuralVoiceStatus(): RadioStatusSnapshot {
  return {
    status: neuralStatus,
    ...(neuralDevice ? { device: neuralDevice } : {}),
    ...(neuralError ? { error: neuralError } : {}),
  };
}

function markClauseCached(voiceId: string, clause: string): void {
  let set = cachedClausesByVoice.get(voiceId);
  if (!set) {
    set = new Set<string>();
    cachedClausesByVoice.set(voiceId, set);
  }
  const normalized = clause.trim();
  if (!set.has(normalized)) {
    set.add(normalized);
    notifyReadiness();
  }
}

function loadBakedRadioManifest(): void {
  if (bakedManifestStarted || typeof fetch !== 'function') return;
  bakedManifestStarted = true;
  fetch(BAKED_RADIO_MANIFEST_URL)
    .then(async (res) => {
      if (!res.ok) return;
      const data: unknown = await res.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const rawVoices = (data as { voices?: unknown }).voices;
      const rawClips = (data as { clips?: unknown }).clips;
      if (!Array.isArray(rawVoices) || !rawClips || typeof rawClips !== 'object' || Array.isArray(rawClips)) {
        return;
      }
      const voices: BakedRadioVoice[] = [];
      for (const v of rawVoices) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
        const obj = v as Record<string, unknown>;
        if (typeof obj.id === 'string' && obj.id.trim().length > 0) {
          voices.push({
            id: obj.id.trim(),
            low: typeof obj.low === 'number' && Number.isFinite(obj.low) ? obj.low : 340,
            high: typeof obj.high === 'number' && Number.isFinite(obj.high) ? obj.high : 2900,
          });
        }
      }
      const clips: Record<string, Record<string, string>> = {};
      for (const [voiceId, map] of Object.entries(rawClips as Record<string, unknown>)) {
        if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
        const sanitized: Record<string, string> = {};
        for (const [clauseId, file] of Object.entries(map as Record<string, unknown>)) {
          if (typeof file === 'string' && file.trim().length > 0 && !file.includes('..') && !file.startsWith('/')) {
            sanitized[clauseId] = file.trim();
          }
        }
        if (Object.keys(sanitized).length > 0) {
          clips[voiceId] = sanitized;
        }
      }
      bakedManifest = { voices, clips };
      notifyReadiness();
    })
    .catch(() => {
      bakedManifest = null;
    });
}

function getBakedVoicesForClauses(locId: string, fltId: string): BakedRadioVoice[] {
  if (!bakedManifest) return [];
  return bakedManifest.voices.filter(
    (v) => Boolean(bakedManifest?.clips[v.id]?.[locId] && bakedManifest?.clips[v.id]?.[fltId]),
  );
}

async function fetchBakedClauseBuffer(ctx: AudioContext, file: string): Promise<AudioBuffer | null> {
  const cached = bakedBufferCache.get(file);
  if (cached) return cached;
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`${BAKED_RADIO_BASE_URL}${file}`);
    if (!res.ok) return null;
    const raw = await res.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    bakedBufferCache.set(file, decoded);
    return decoded;
  } catch {
    return null;
  }
}

function spliceAudioBuffers(
  ctx: AudioContext,
  a: AudioBuffer,
  b: AudioBuffer,
  pauseSec: number,
): AudioBuffer {
  const sampleRate = a.sampleRate || ctx.sampleRate || 24000;
  const trimmedA = trimPcmSilence(a.getChannelData(0), sampleRate);
  const trimmedB = trimPcmSilence(b.getChannelData(0), b.sampleRate || sampleRate);
  const gapLen = Math.max(0, Math.round(sampleRate * Math.max(0, pauseSec)));
  const totalLen = trimmedA.length + gapLen + trimmedB.length;
  const out = ctx.createBuffer(1, Math.max(1, totalLen), sampleRate);
  const dest = out.getChannelData(0);
  dest.set(trimmedA, 0);
  dest.set(trimmedB.subarray(0, Math.min(trimmedB.length, Math.max(0, totalLen - trimmedA.length - gapLen))), trimmedA.length + gapLen);
  return out;
}

async function playBakedCall(
  text: string,
  voice: BakedRadioVoice,
  locId: string,
  fltId: string,
  token: number,
  force: boolean,
  tuning: RadioTuningConfig,
  speakerName?: string,
  isStillRelevant?: () => boolean,
  onStart?: () => void,
): Promise<boolean> {
  const locFile = bakedManifest?.clips[voice.id]?.[locId];
  const fltFile = bakedManifest?.clips[voice.id]?.[fltId];
  if (!locFile || !fltFile) return false;

  const ctx = await ensureUnlockedAudioContext(force);
  if (!ctx || token !== cancelToken || !canSpeakRadio(force)) return false;
  if (isStillRelevant && !isStillRelevant()) return true;

  const [locBuf, fltBuf] = await Promise.all([
    fetchBakedClauseBuffer(ctx, locFile),
    fetchBakedClauseBuffer(ctx, fltFile),
  ]);
  if (!locBuf || !fltBuf) return false;
  if (token !== cancelToken || !canSpeakRadio(force)) return true;
  if (isStillRelevant && !isStillRelevant()) return true;

  const combined = spliceAudioBuffers(ctx, locBuf, fltBuf, tuning.locationToFaultPauseMs / 1000);
  const lowFreq = clampNum(voice.low + tuning.highpassHzOffset, 340, 80, 1200);
  const highFreq = clampNum(voice.high + tuning.lowpassHzOffset, 2900, Math.max(lowFreq + 300, 1000), 8000);
  const bus = createRadioBus(ctx, lowFreq, highFreq);
  activeBus = bus;

  const bakedRole = NEURAL_RADIO_VOICES.find((v) => v.id === voice.id)?.role;
  onStart?.();
  notifyCaption({
    text,
    engine: 'neural',
    voiceLabel: voice.id,
    ...(bakedRole ? { voiceRole: bakedRole } : {}),
    ...(speakerName ? { speakerName } : {}),
  });

  let cursor = ctx.currentTime + 0.03;
  const startAt = cursor;
  cursor += playSquelch(ctx, bus.input, cursor, false) + 0.04;

  const pitchRatio = Math.pow(2, tuning.pitchCents / 1200);
  const playbackRate = Math.max(0.5, Math.min(2.0, tuning.speedScale));
  const voiceSrc = ctx.createBufferSource();
  voiceSrc.buffer = combined;
  if (playbackRate !== 1) voiceSrc.playbackRate.setValueAtTime(playbackRate, cursor);
  if (tuning.pitchCents !== 0 && 'detune' in voiceSrc) {
    voiceSrc.detune.setValueAtTime(tuning.pitchCents, cursor);
  }
  voiceSrc.connect(bus.input);
  voiceSrc.start(cursor);
  activeVoiceSource = voiceSrc;
  cursor += combined.duration / (playbackRate * pitchRatio) + 0.05;

  const closeDur = playRogerBeep(ctx, bus.input, cursor, getAudioPrefs().radioRogerBeep);
  const finishAt = cursor + closeDur;

  const hiss = startHiss(ctx, bus.input, startAt, tuning.hissLevel, finishAt + 0.02);
  activeHissSource = hiss;

  const waitMs = Math.max(0, (finishAt - ctx.currentTime) * 1000) + 150;
  await new Promise<void>((resolve) => {
    const done = (): void => {
      if (activePlaybackResolve === done) activePlaybackResolve = null;
      if (activeTimer !== null) {
        clearTimeout(activeTimer);
        activeTimer = null;
      }
      resolve();
    };
    activePlaybackResolve = done;
    activeTimer = setTimeout(() => {
      activeTimer = null;
      if (activePlaybackResolve === done) activePlaybackResolve = null;
      if (token === cancelToken) {
        clearActiveNodes();
        notifyCaption(null);
      }
      resolve();
    }, waitMs) as unknown as number;
  });
  return true;
}

export function prewarmRadioFloor(themes: readonly string[], opts?: { replace?: boolean }): void {
  lastFloorThemes = [...themes];
  const allClauses: { id: string; text: string }[] = [];
  for (const flt of ALL_RADIO_FAULT_CLAUSES) {
    allClauses.push({ id: flt.id, text: flt.text });
  }
  for (const goAhead of GENERIC_TURN2_GO_AHEAD_CLAUSES) {
    allClauses.push({ id: goAhead.id, text: goAhead.text });
  }
  trackedFloorClauses = allClauses;
  notifyReadiness();

  if (!worker || neuralStatus !== 'ready' || auditionInProgress) return;

  // Warm active staff voices first, then +2 standby reserve voices, voice-by-voice.
  const warmPool = getWarmupNeuralVoices();
  const items: { voice: string; speed: number; clause: string }[] = [];
  for (const voice of warmPool) {
    const bakedForVoice = bakedManifest?.clips[voice.id];
    const cachedForVoice = cachedClausesByVoice.get(voice.id);
    for (const c of allClauses) {
      if (bakedForVoice?.[c.id]) continue;
      if (cachedForVoice?.has(c.text)) continue;
      const cacheKey = makeRadioClipCacheKey(voice.id, voice.speed, c.text, {
        modelId: getRadioBackendCacheTag(neuralDevice),
      });
      if (radioClipCache.hasCached(cacheKey)) {
        markClauseCached(voice.id, c.text);
        continue;
      }
      items.push({
        voice: voice.id,
        speed: voice.speed,
        clause: c.text,
      });
    }
  }
  if (items.length > 0) {
    worker.postMessage({ type: 'prewarm', items, replace: Boolean(opts?.replace) });
  } else if (opts?.replace) {
    worker.postMessage({ type: 'clearPrewarm' });
  }
}

export function getActiveRadioCaption(): ActiveRadioCaption | null {
  return activeCaption;
}

export function onRadioStatusChange(cb: (snapshot: RadioStatusSnapshot) => void): () => void {
  statusListeners.add(cb);
  return () => {
    statusListeners.delete(cb);
  };
}

export function onRadioCaptionChange(cb: (caption: ActiveRadioCaption | null) => void): () => void {
  captionListeners.add(cb);
  return () => {
    captionListeners.delete(cb);
  };
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    const length = Math.max(1, Math.floor((ctx.sampleRate || 44100) * 2));
    noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate || 44100);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
  }
  return noiseBuffer;
}

function createRadioBus(ctx: AudioContext, lowFreq = 340, highFreq = 2900): RadioBusNodes {
  const input = ctx.createGain();
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(lowFreq, ctx.currentTime);

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.setValueAtTime(highFreq, ctx.currentTime);

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-24, ctx.currentTime);
  compressor.knee.setValueAtTime(12, ctx.currentTime);
  compressor.ratio.setValueAtTime(8, ctx.currentTime);
  compressor.attack.setValueAtTime(0.003, ctx.currentTime);
  compressor.release.setValueAtTime(0.12, ctx.currentTime);

  input.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(compressor);
  compressor.connect(getRadioMasterGain(ctx));

  return {
    input,
    highpass,
    lowpass,
    compressor,
    disconnect: () => {
      try {
        input.disconnect();
        highpass.disconnect();
        lowpass.disconnect();
        compressor.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
    },
  };
}

function scheduleTone(
  ctx: AudioContext,
  dest: AudioNode,
  when: number,
  freq: number,
  dur: number,
  peakGain: number,
  type: OscillatorType = 'sine',
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, when);
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(peakGain, when + 0.003);
  gain.gain.setValueAtTime(peakGain, Math.max(when + 0.003, when + dur - 0.006));
  gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(when);
  osc.stop(when + dur + 0.01);
}

function playSquelch(
  ctx: AudioContext,
  dest: AudioNode,
  when: number,
  isClosing: boolean,
  durationOverride?: number,
): number {
  const duration = durationOverride ?? (isClosing ? 0.065 : 0.045);
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(isClosing ? 1900 : 1400, when);
  filter.frequency.exponentialRampToValueAtTime(isClosing ? 850 : 2200, when + duration);
  filter.Q.setValueAtTime(2.2, when);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(0.18, when + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  src.start(when);
  src.stop(when + duration + 0.01);
  return duration;
}

function playRogerBeep(
  ctx: AudioContext,
  dest: AudioNode,
  when: number,
  style: RadioRogerBeep,
): number {
  switch (style) {
    case 'off':
      return 0;
    case 'analog_click':
      return playSquelch(ctx, dest, when, true, 0.065);
    case 'motorola_tpt': {
      // Three-tone crisp Motorola talk-permit chirp (910 / 1360 / 1820 Hz)
      const tones = [910, 1360, 1820];
      let t = when;
      for (const freq of tones) {
        scheduleTone(ctx, dest, t, freq, 0.028, 0.14, 'square');
        t += 0.038;
      }
      const tail = playSquelch(ctx, dest, t, true, 0.04);
      return t + tail - when;
    }
    case 'motorola_mdc': {
      // Classic Motorola MDC-1200 digital data-burst squawk (1200 / 1800 Hz FSK)
      const bitDur = 0.0085;
      const pattern = [1200, 1800, 1200, 1800, 1800, 1200, 1800, 1200, 1200, 1800, 1200, 1800, 1800];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      let t = when;
      osc.frequency.setValueAtTime(pattern[0], t);
      for (let i = 1; i < pattern.length; i += 1) {
        t += bitDur;
        osc.frequency.setValueAtTime(pattern[i], t);
      }
      const burstDur = pattern.length * bitDur;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.linearRampToValueAtTime(0.11, when + 0.004);
      gain.gain.setValueAtTime(0.11, when + burstDur - 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + burstDur);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(when);
      osc.stop(when + burstDur + 0.01);
      const tail = playSquelch(ctx, dest, when + burstDur + 0.008, true, 0.04);
      return burstDur + 0.008 + tail;
    }
    case 'classic_k': {
      scheduleTone(ctx, dest, when, 1050, 0.075, 0.14, 'sine');
      const tail = playSquelch(ctx, dest, when + 0.08, true, 0.04);
      return 0.08 + tail;
    }
    case 'dual_pip': {
      scheduleTone(ctx, dest, when, 1480, 0.045, 0.12, 'triangle');
      scheduleTone(ctx, dest, when + 0.055, 1046, 0.045, 0.12, 'triangle');
      const tail = playSquelch(ctx, dest, when + 0.105, true, 0.04);
      return 0.105 + tail;
    }
  }
}

function startHiss(
  ctx: AudioContext,
  dest: AudioNode,
  when: number,
  level = 0.025,
  stopAt?: number,
): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  src.loop = true;

  const safeLevel = Math.max(0, level);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, when);
  const fadeInEnd = when + 0.005;
  gain.gain.linearRampToValueAtTime(safeLevel, fadeInEnd);
  src.connect(gain);
  gain.connect(dest);
  src.start(when);
  if (stopAt !== undefined) {
    const safeStop = Math.max(fadeInEnd + 0.005, stopAt);
    const fadeOutStart = Math.max(fadeInEnd, safeStop - 0.01);
    gain.gain.setValueAtTime(safeLevel, fadeOutStart);
    gain.gain.linearRampToValueAtTime(0, safeStop);
    src.stop(safeStop);
  }
  return src;
}

function clearActiveNodes(): void {
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (activeClauseTimer !== null) {
    clearTimeout(activeClauseTimer);
    activeClauseTimer = null;
  }
  if (activeDelayTimer !== null) {
    clearTimeout(activeDelayTimer);
    activeDelayTimer = null;
  }
  if (activeDelayResolve) {
    const done = activeDelayResolve;
    activeDelayResolve = null;
    done();
  }
  if (activePlaybackResolve) {
    const done = activePlaybackResolve;
    activePlaybackResolve = null;
    done();
  }
  if (activeVoiceSource) {
    try {
      activeVoiceSource.stop();
      activeVoiceSource.disconnect();
    } catch {
      // Ignore already-stopped source.
    }
    activeVoiceSource = null;
  }
  if (activeHissSource) {
    try {
      activeHissSource.stop();
      activeHissSource.disconnect();
    } catch {
      // Ignore already-stopped hiss.
    }
    activeHissSource = null;
  }
  if (activeBus) {
    activeBus.disconnect();
    activeBus = null;
  }
  if (activeUtterance) {
    activeUtterance.onend = null;
    activeUtterance.onerror = null;
    activeUtterance = null;
  }
}

function canSpeakRadio(force: boolean): boolean {
  const prefs = getAudioPrefs();
  if (isAudioSuppressed() || prefs.muted || !prefs.radioEnabled || prefs.radioVolume <= 0) {
    return false;
  }
  if (!force && typeof document !== 'undefined' && document.hidden) {
    return false;
  }
  return true;
}

let workerVoiceMemory: KokoroVoiceMemorySnapshot = {
  loadedCount: 0,
  loadedBytes: 0,
  estimated: true,
};
const voiceMemoryListeners = new Set<(snap: KokoroVoiceMemorySnapshot) => void>();
const inFlightClipPromises = new Map<string, Promise<{ samples: Float32Array; sampleRate: number }>>();

function notifyVoiceMemory(snap: KokoroVoiceMemorySnapshot): void {
  workerVoiceMemory = snap;
  for (const cb of voiceMemoryListeners) {
    try {
      cb(snap);
    } catch {
      // Ignore listener errors.
    }
  }
}

export function getKokoroVoiceMemorySnapshot(): KokoroVoiceMemorySnapshot {
  return { ...workerVoiceMemory };
}

export function onRadioVoiceMemoryChange(
  cb: (snap: KokoroVoiceMemorySnapshot) => void,
): () => void {
  voiceMemoryListeners.add(cb);
  return () => {
    voiceMemoryListeners.delete(cb);
  };
}

export async function clearRadioClipCache(): Promise<void> {
  inFlightClipPromises.clear();
  cachedClausesByVoice.clear();
  await radioClipCache.clear();
  if (worker) {
    worker.postMessage({ type: 'clearCache' });
  }
  notifyReadiness();
}

function splicePcmChunks(
  chunks: readonly Float32Array[],
  sampleRate: number,
  pauseSecs: readonly number[],
  fallbackPauseSec = 0,
): Float32Array {
  const gapCount = Math.max(0, chunks.length - 1);
  const gapLens: number[] = [];
  let totalGapLen = 0;
  for (let i = 0; i < gapCount; i += 1) {
    const candidatePause = pauseSecs[i];
    const rawPause =
      typeof candidatePause === 'number' && Number.isFinite(candidatePause)
        ? candidatePause
        : fallbackPauseSec;
    const clampedPause = Math.max(0, Math.min(1.5, Number.isFinite(rawPause) ? rawPause : 0));
    const len = Math.max(0, Math.round(sampleRate * clampedPause));
    gapLens.push(len);
    totalGapLen += len;
  }
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0) + totalGapLen;
  const output = new Float32Array(Math.max(1, totalLen));
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    output.set(chunks[i], offset);
    offset += chunks[i].length + (gapLens[i] ?? 0);
  }
  return output;
}

function withPromiseTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(message));
    }, timeoutMs) as unknown as number;
    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function synthesizeInWorker(
  clauses: readonly string[],
  voice: NeuralRadioVoice,
  timeoutMs: number,
  effectiveSpeed: number,
  clauseSpeeds: readonly number[],
  clauseTrailingTrimDbs: readonly (number | null)[],
  pauseSec: number,
  pauseSecs: readonly number[],
  markReadyOnComplete: boolean,
): Promise<{ samples: Float32Array; sampleRate: number }> {
  return new Promise((resolve, reject) => {
    if (!worker || neuralStatus !== 'ready') {
      reject(new Error('Neural TTS worker is not ready.'));
      return;
    }
    const id = ++requestCounter;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      pending.delete(id);
      reject(new Error('Neural synthesis timed out (falling back to standard voice)'));
    }, timeoutMs) as unknown as number;

    pending.set(id, {
      resolve: (data) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (markReadyOnComplete) {
          for (const c of clauses) markClauseCached(voice.id, c);
        }
        resolve(data);
      },
      reject: (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      },
    });
    worker.postMessage({
      type: 'speak',
      id,
      text: clauses.join(' '),
      clauses: [...clauses],
      clauseSpeeds: [...clauseSpeeds],
      clauseTrailingTrimDbs: [...clauseTrailingTrimDbs],
      pauseSec,
      pauseSecs: [...pauseSecs],
      voice: voice.id,
      speed: effectiveSpeed,
    });
  });
}

async function getOrSynthesizeRadioClip(
  voice: NeuralRadioVoice,
  clauseText: string,
  speed: number,
  timeoutMs: number,
  markReadyOnComplete = false,
): Promise<{ samples: Float32Array; sampleRate: number }> {
  const normalizedClause = clauseText.trim();
  const key = makeRadioClipCacheKey(voice.id, speed, normalizedClause, {
    modelId: getRadioBackendCacheTag(neuralDevice),
  });
  const cached = await radioClipCache.get(key);
  if (cached) {
    if (markReadyOnComplete) markClauseCached(voice.id, normalizedClause);
    return cached;
  }

  const existing = inFlightClipPromises.get(key);
  if (existing) {
    return withPromiseTimeout(existing, timeoutMs, 'Neural synthesis timed out');
  }

  const synthPromise = synthesizeInWorker(
    [normalizedClause],
    voice,
    timeoutMs,
    speed,
    [speed],
    [null],
    0,
    [],
    markReadyOnComplete,
  )
    .then(async (result) => {
      await radioClipCache.set(key, result);
      return result;
    })
    .finally(() => {
      inFlightClipPromises.delete(key);
    });

  inFlightClipPromises.set(key, synthPromise);
  return withPromiseTimeout(synthPromise, timeoutMs, 'Neural synthesis timed out');
}

function prefetchRadioClip(voice: NeuralRadioVoice, clauseText: string, speed: number): void {
  if (!worker || neuralStatus !== 'ready' || !clauseText.trim()) return;
  void getOrSynthesizeRadioClip(voice, clauseText, speed, NEURAL_FORCE_TIMEOUT_MS, false).catch(() => {
    // Ignore background lookahead errors cleanly.
  });
}

async function playNeuralPcmTransmission(
  samples: Float32Array,
  sampleRate: number,
  captionText: string,
  voice: NeuralRadioVoice,
  token: number,
  force: boolean,
  tuning: RadioTuningConfig,
  speakerName?: string,
  onStart?: () => void,
  isStillValid?: () => boolean,
): Promise<void> {
  if (token !== cancelToken || !canSpeakRadio(force)) return;
  if (isStillValid && !isStillValid()) return;

  const ctx = await ensureUnlockedAudioContext(force);
  if (!ctx || token !== cancelToken || !canSpeakRadio(force)) return;
  if (isStillValid && !isStillValid()) return;

  const pitchRatio = Math.pow(2, tuning.pitchCents / 1200);
  const lowFreq = clampNum(voice.low + tuning.highpassHzOffset, 340, 80, 1200);
  const highFreq = clampNum(voice.high + tuning.lowpassHzOffset, 2900, Math.max(lowFreq + 300, 1000), 8000);
  const bus = createRadioBus(ctx, lowFreq, highFreq);
  activeBus = bus;

  const buffer = ctx.createBuffer(1, Math.max(1, samples.length), sampleRate);
  const copy = new Float32Array(samples.length);
  copy.set(samples);
  buffer.copyToChannel(copy, 0);

  onStart?.();
  notifyCaption({
    text: captionText,
    engine: 'neural',
    voiceLabel: voice.id,
    voiceRole: voice.role,
    ...(speakerName ? { speakerName } : {}),
  });

  let cursor = ctx.currentTime + 0.03;
  const startAt = cursor;
  cursor += playSquelch(ctx, bus.input, cursor, false) + 0.04;

  const voiceSrc = ctx.createBufferSource();
  voiceSrc.buffer = buffer;
  if (tuning.pitchCents !== 0 && 'detune' in voiceSrc) {
    voiceSrc.detune.setValueAtTime(tuning.pitchCents, cursor);
  }
  voiceSrc.connect(bus.input);
  voiceSrc.start(cursor);
  activeVoiceSource = voiceSrc;
  cursor += buffer.duration / pitchRatio + 0.05;

  const closeDur = playRogerBeep(ctx, bus.input, cursor, getAudioPrefs().radioRogerBeep);
  const finishAt = cursor + closeDur;

  const hiss = startHiss(ctx, bus.input, startAt, tuning.hissLevel, finishAt + 0.02);
  activeHissSource = hiss;

  const waitMs = Math.max(0, (finishAt - ctx.currentTime) * 1000) + 150;
  await new Promise<void>((resolve) => {
    const done = (): void => {
      if (activePlaybackResolve === done) activePlaybackResolve = null;
      if (activeTimer !== null) {
        clearTimeout(activeTimer);
        activeTimer = null;
      }
      resolve();
    };
    activePlaybackResolve = done;
    activeTimer = setTimeout(() => {
      activeTimer = null;
      if (activePlaybackResolve === done) activePlaybackResolve = null;
      if (token === cancelToken) {
        clearActiveNodes();
        notifyCaption(null);
      }
      resolve();
    }, waitMs) as unknown as number;
  });
}

async function playNeuralCall(
  text: string,
  voiceId: string | null,
  token: number,
  force: boolean,
  tuning: RadioTuningConfig,
  bypassPoolCap: boolean,
  speakerName?: string,
  isStillRelevant?: () => boolean,
  onStart?: () => void,
): Promise<void> {
  const analyzed = analyzeRadioClauses(splitRadioCallClauses(text));
  const clauses = analyzed.clauses;
  const pauseSecs = buildClausePauseArray(clauses.length, analyzed.hasIntroSplit, tuning);
  const candidatePool = bypassPoolCap && voiceId ? NEURAL_RADIO_VOICES : getActiveNeuralVoices();
  const readyVoiceIds = new Set<string>();
  for (const v of candidatePool) {
    const cachedSet = cachedClausesByVoice.get(v.id);
    if (cachedSet && clauses.every((c) => cachedSet.has(c))) {
      readyVoiceIds.add(v.id);
    }
  }
  const voice =
    selectBestNeuralVoice(candidatePool, recentNeuralVoiceIds, readyVoiceIds, voiceId) ??
    candidatePool[0];
  recordRecentVoice(recentNeuralVoiceIds, voice.id);

  const normalSpeed = computeClauseSynthesisSpeed(voice.speed, 'other', tuning);
  const isDefaultTuning = tuning.pitchCents === 0 && tuning.speedScale === 1;
  const timeoutMs =
    neuralDevice === 'wasm'
      ? NEURAL_WASM_TIMEOUT_MS
      : force || getAudioPrefs().radioEnhancedVoices
        ? NEURAL_FORCE_TIMEOUT_MS
        : NEURAL_LIVE_TIMEOUT_MS;

  const chunks: Float32Array[] = [];
  let sampleRate = 24000;
  for (const clause of clauses) {
    const clip = await getOrSynthesizeRadioClip(
      voice,
      clause,
      normalSpeed,
      timeoutMs,
      isDefaultTuning,
    );
    sampleRate = clip.sampleRate;
    chunks.push(clip.samples);
    if (token !== cancelToken || !canSpeakRadio(force)) return;
  }

  const combined = splicePcmChunks(
    chunks,
    sampleRate,
    pauseSecs,
    tuning.locationToFaultPauseMs / 1000,
  );
  await playNeuralPcmTransmission(
    combined,
    sampleRate,
    text,
    voice,
    token,
    force,
    tuning,
    speakerName,
    onStart,
    isStillRelevant,
  );
}

export interface RadioAbortRecord {
  readonly exchangeId: string;
  readonly ticketId?: string | null;
  readonly machineId?: string | null;
  readonly turnIndex: number;
  readonly reason: string;
  readonly caller: string;
  readonly timestampMs: number;
}

export interface CancelRadioExchangeOptions {
  readonly mode?: 'soft' | 'hard';
  readonly reason?: string;
  readonly caller?: string;
}

export interface RadioExchangeTechInfo {
  readonly staffId?: string;
  readonly name?: string;
  readonly voiceId?: string | null;
}

export interface RadioExchangeOptions {
  readonly exchangeId: string;
  readonly ticketId?: string | null;
  readonly machineId?: string | null;
  readonly callerStaffId?: string;
  readonly callerName?: string | null;
  readonly callerVoiceId?: string | null;
  readonly tech?: RadioExchangeTechInfo | null;
  readonly resolveTech?: () => RadioExchangeTechInfo | null;
  readonly hasAvailableTech?: () => boolean;
  readonly themeName?: string;
  readonly spokenName?: string;
  readonly faultId?: FaultId | null;
  readonly symptomLabel?: string;
  readonly startAtTurn?: 1 | 3;
  readonly force?: boolean;
  readonly bypassPoolCap?: boolean;
  readonly tuning?: RadioTuningInput;
  readonly rng?: () => number;
  readonly isStillRelevant?: () => boolean;
  readonly onTurnStart?: (turn: RadioExchangeTurnNumber) => void;
  readonly onConfirmed?: () => void;
  readonly onComplete?: () => void;
  readonly onError?: (reason: string) => void;
}

interface ActiveExchangeHandle {
  readonly ticketId: string | null;
  readonly machineId: string | null;
  readonly attachTech: (tech: RadioExchangeTechInfo) => void;
  readonly recordAbort: (reason: string, caller: string) => void;
  techAssigned: boolean;
  confirmed: boolean;
  passedTurn2: boolean;
  completed: boolean;
  currentTurnIndex: number;
  softCancelled: boolean;
  hardCancelled: boolean;
  abortRecorded: boolean;
  wakePause: (() => void) | null;
}

let lastRadioAbort: RadioAbortRecord | null = null;
const abortListeners = new Set<(record: RadioAbortRecord | null) => void>();

function notifyAbortListeners(): void {
  const snap = lastRadioAbort ? { ...lastRadioAbort } : null;
  for (const cb of abortListeners) {
    try {
      cb(snap);
    } catch {
      // Ignore listener errors.
    }
  }
}

export function formatLastRadioAbort(record: RadioAbortRecord | null): string {
  if (!record) return 'none';
  return `${record.reason} via ${record.caller} @ T${record.turnIndex}`;
}

export function getLastRadioAbort(): RadioAbortRecord | null {
  return lastRadioAbort ? { ...lastRadioAbort } : null;
}

export function clearLastRadioAbort(): void {
  lastRadioAbort = null;
  notifyAbortListeners();
}

export function onRadioAbortChange(
  cb: (record: RadioAbortRecord | null) => void,
): () => void {
  abortListeners.add(cb);
  return () => {
    abortListeners.delete(cb);
  };
}

export function recordRadioAbort(
  record: Omit<RadioAbortRecord, 'timestampMs'>,
): RadioAbortRecord {
  const full: RadioAbortRecord = {
    exchangeId: record.exchangeId,
    ...(record.ticketId !== undefined ? { ticketId: record.ticketId } : {}),
    ...(record.machineId !== undefined ? { machineId: record.machineId } : {}),
    turnIndex: record.turnIndex,
    reason: record.reason,
    caller: record.caller,
    timestampMs: Date.now(),
  };
  lastRadioAbort = full;
  if (typeof console !== 'undefined' && typeof console.debug === 'function') {
    console.debug('[radio-abort]', {
      exchangeId: full.exchangeId,
      ticketId: full.ticketId ?? null,
      machineId: full.machineId ?? null,
      turnIndex: full.turnIndex,
      reason: full.reason,
      caller: full.caller,
    });
  }
  notifyAbortListeners();
  return full;
}

const activeExchanges = new Map<string, ActiveExchangeHandle>();

export function isRadioExchangeActive(exchangeId: string): boolean {
  const handle = activeExchanges.get(exchangeId);
  return Boolean(handle && !handle.completed && !handle.hardCancelled);
}

export function attachTechToRadioExchange(
  exchangeId: string,
  tech: RadioExchangeTechInfo,
): boolean {
  const handle = activeExchanges.get(exchangeId);
  if (!handle) return false;
  if (handle.confirmed) return true;
  if (handle.completed) return false;
  if (handle.passedTurn2) {
    return handle.techAssigned;
  }
  handle.attachTech(tech);
  return true;
}

export function cancelRadioExchange(
  exchangeId: string,
  opts: CancelRadioExchangeOptions = {},
): void {
  const mode = opts.mode ?? 'soft';
  const reason = opts.reason ?? 'cancelled';
  const caller = opts.caller ?? 'cancelRadioExchange';
  const handle = activeExchanges.get(exchangeId);

  if (mode === 'hard') {
    if (handle) {
      handle.hardCancelled = true;
      handle.recordAbort(reason, caller);
      handle.wakePause?.();
    } else {
      recordRadioAbort({ exchangeId, turnIndex: 0, reason, caller });
    }
    activeExchanges.delete(exchangeId);
    cancelVoiceExchange(exchangeId);
    return;
  }

  // Soft cancellation: never stop an actively speaking turn; only drop unplayed future turns.
  if (!handle) return;
  handle.softCancelled = true;
  handle.recordAbort(reason, caller);
  handle.wakePause?.();
}

function resolveExchangeVoice(
  candidatePool: readonly NeuralRadioVoice[],
  explicitVoiceId: string | null | undefined,
  avoidVoiceId: string | null,
  rng: () => number,
): NeuralRadioVoice {
  if (explicitVoiceId) {
    const exact = NEURAL_RADIO_VOICES.find((v) => v.id === explicitVoiceId);
    if (exact && (exact.id !== avoidVoiceId || candidatePool.length === 1)) {
      return exact;
    }
  }
  const filtered =
    avoidVoiceId && candidatePool.length > 1
      ? candidatePool.filter((v) => v.id !== avoidVoiceId)
      : candidatePool;
  const pickPool = filtered.length > 0 ? filtered : NEURAL_RADIO_VOICES;
  return (
    selectBestNeuralVoice(pickPool, recentNeuralVoiceIds, new Set(), explicitVoiceId ?? null, rng) ??
    pickPool[0]
  );
}

function sleepCancelable(
  ms: number,
  token: number,
  isCancelled: () => boolean,
  onRegisterWake?: (wake: (() => void) | null) => void,
): Promise<void> {
  const safeMs = Math.max(0, Math.round(ms));
  if (safeMs <= 0 || token !== cancelToken || isCancelled()) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const done = (): void => {
      onRegisterWake?.(null);
      if (activeDelayResolve === done) activeDelayResolve = null;
      if (activeDelayTimer !== null) {
        clearTimeout(activeDelayTimer);
        activeDelayTimer = null;
      }
      resolve();
    };
    onRegisterWake?.(done);
    activeDelayResolve = done;
    activeDelayTimer = setTimeout(done, safeMs) as unknown as number;
  });
}

export function speakRadioExchange(opts: RadioExchangeOptions): Promise<void> {
  const force = Boolean(opts.force);
  if (!opts.exchangeId || !canSpeakRadio(force)) {
    return Promise.resolve();
  }

  const rng = opts.rng ?? Math.random;
  const tuning = mergeRadioTuning(radioTuning, opts.tuning);
  const bypassPoolCap = Boolean(opts.bypassPoolCap);
  const startAtTurn = opts.startAtTurn ?? 1;
  const candidatePool = bypassPoolCap ? NEURAL_RADIO_VOICES : getActiveNeuralVoices();
  const callerVoice = resolveExchangeVoice(candidatePool, opts.callerVoiceId, null, rng);
  recordRecentVoice(recentNeuralVoiceIds, callerVoice.id);

  let currentTech: RadioExchangeTechInfo | null = opts.tech ?? null;
  let techVoice: NeuralRadioVoice | null = currentTech
    ? resolveExchangeVoice(candidatePool, currentTech.voiceId, callerVoice.id, rng)
    : null;
  if (techVoice) {
    recordRecentVoice(recentNeuralVoiceIds, techVoice.id);
  }

  const exchange = buildFourPartRadioExchange({
    callerName: opts.callerName,
    techName: currentTech?.name,
    themeName: opts.themeName,
    spokenName: opts.spokenName,
    faultId: opts.faultId,
    symptomLabel: opts.symptomLabel,
    rng,
  });
  let turn2Spec: RadioExchangeTurnSpec = exchange.turns[1];
  let turn4Spec: RadioExchangeTurnSpec = exchange.turns[3];

  const callerSpeed = computeClauseSynthesisSpeed(callerVoice.speed, 'other', tuning);
  const prefetchTechTurns = (): void => {
    if (!techVoice || neuralStatus !== 'ready' || !worker) return;
    const techSpeed = computeClauseSynthesisSpeed(techVoice.speed, 'other', tuning);
    if (startAtTurn === 1) {
      for (const c of turn2Spec.clauses) prefetchRadioClip(techVoice, c, techSpeed);
    }
    for (const c of turn4Spec.clauses) prefetchRadioClip(techVoice, c, techSpeed);
  };

  // Immediate pipelined lookahead synthesis for all known turns before Turn 1 finishes.
  if (neuralStatus === 'ready' && worker) {
    if (startAtTurn === 1) {
      for (const c of exchange.turns[0].clauses) prefetchRadioClip(callerVoice, c, callerSpeed);
    }
    for (const c of exchange.turns[2].clauses) prefetchRadioClip(callerVoice, c, callerSpeed);
    prefetchTechTurns();
  }

  const handle: ActiveExchangeHandle = {
    ticketId: opts.ticketId ?? null,
    machineId: opts.machineId ?? null,
    techAssigned: Boolean(currentTech),
    confirmed: false,
    passedTurn2: false,
    completed: false,
    currentTurnIndex: 0,
    softCancelled: false,
    hardCancelled: false,
    abortRecorded: false,
    wakePause: null,
    recordAbort: (reason: string, caller: string) => {
      if (handle.abortRecorded) return;
      handle.abortRecorded = true;
      recordRadioAbort({
        exchangeId: opts.exchangeId,
        ticketId: handle.ticketId,
        machineId: handle.machineId,
        turnIndex: handle.currentTurnIndex,
        reason,
        caller,
      });
    },
    attachTech: (tech: RadioExchangeTechInfo) => {
      currentTech = tech;
      handle.techAssigned = true;
      techVoice = resolveExchangeVoice(candidatePool, tech.voiceId, callerVoice.id, rng);
      const rebuilt = rebuildExchangeTechTurns(exchange, tech.name);
      turn2Spec = rebuilt.turn2;
      turn4Spec = rebuilt.turn4;
      prefetchTechTurns();
    },
  };
  activeExchanges.set(opts.exchangeId, handle);

  const finishHandle = (): void => {
    if (handle.completed) return;
    handle.completed = true;
    handle.wakePause = null;
    if (activeExchanges.get(opts.exchangeId) === handle) {
      activeExchanges.delete(opts.exchangeId);
    }
    opts.onComplete?.();
  };

  const isStillRelevantBeforeStart = (): boolean => {
    if (handle.hardCancelled || handle.softCancelled) {
      finishHandle();
      return false;
    }
    if (!canSpeakRadio(force)) {
      handle.recordAbort('muted_or_disabled', 'speakRadioExchange.beforeStart');
      finishHandle();
      return false;
    }
    if (opts.isStillRelevant && !opts.isStillRelevant()) {
      handle.recordAbort('sim_terminal_state', 'speakRadioExchange.beforeStart');
      finishHandle();
      return false;
    }
    return true;
  };

  return enqueueVoiceTurn({
    channel: 'radio',
    priority: 'low',
    exchangeId: opts.exchangeId,
    force,
    isStillRelevant: isStillRelevantBeforeStart,
    onCancel: () => {
      handle.hardCancelled = true;
      handle.recordAbort('hard_cancelled', 'voiceQueue.onCancel');
      handle.wakePause?.();
      finishHandle();
      stopActiveRadioPlayback();
    },
    run: async (signal) => {
      const token = cancelToken;
      const isHardCancelled = (): boolean =>
        signal.cancelled || token !== cancelToken || handle.hardCancelled || !canSpeakRadio(force);
      const isTurnLoopCancelled = (): boolean => {
        if (isHardCancelled()) {
          if (!canSpeakRadio(force)) {
            handle.recordAbort('muted_or_disabled', 'speakRadioExchange.betweenTurns');
          } else {
            handle.recordAbort('hard_cancelled', 'speakRadioExchange.betweenTurns');
          }
          return true;
        }
        if (handle.softCancelled) {
          return true;
        }
        if (opts.isStillRelevant && !opts.isStillRelevant()) {
          handle.softCancelled = true;
          handle.recordAbort('sim_terminal_state', 'speakRadioExchange.betweenTurns');
          return true;
        }
        return false;
      };

      try {
        const playTurn = async (turnNum: RadioExchangeTurnNumber): Promise<void> => {
          if (isTurnLoopCancelled()) return;
          handle.currentTurnIndex = turnNum;
          if (turnNum === 2) {
            handle.passedTurn2 = true;
            prefetchTechTurns();
          }
          const spec =
            turnNum === 1
              ? exchange.turns[0]
              : turnNum === 2
                ? turn2Spec
                : turnNum === 3
                  ? exchange.turns[2]
                  : turn4Spec;
          const voice = spec.speaker === 'caller' ? callerVoice : techVoice ?? callerVoice;
          const enhancedOnly = getAudioPrefs().radioEnhancedVoices;

          opts.onTurnStart?.(turnNum);

          if (neuralStatus === 'ready' && worker) {
            try {
              const turnSpeed = computeClauseSynthesisSpeed(voice.speed, 'other', tuning);
              const isDefaultTuning = tuning.pitchCents === 0 && tuning.speedScale === 1;
              const chunks: Float32Array[] = [];
              let sampleRate = 24000;
              const exchangeTimeoutMs =
                neuralDevice === 'wasm'
                  ? Math.max(NEURAL_EXCHANGE_WAIT_TIMEOUT_MS, NEURAL_WASM_TIMEOUT_MS)
                  : NEURAL_EXCHANGE_WAIT_TIMEOUT_MS;
              for (const clause of spec.clauses) {
                const clip = await getOrSynthesizeRadioClip(
                  voice,
                  clause,
                  turnSpeed,
                  exchangeTimeoutMs,
                  isDefaultTuning,
                );
                sampleRate = clip.sampleRate;
                chunks.push(clip.samples);
                if (isHardCancelled()) return;
              }
              const pauseSecs =
                spec.clauses.length > 1
                  ? Array.from({ length: spec.clauses.length - 1 }, () => tuning.locationToFaultPauseMs / 1000)
                  : [];
              const combined = splicePcmChunks(
                chunks,
                sampleRate,
                pauseSecs,
                tuning.locationToFaultPauseMs / 1000,
              );
              await playNeuralPcmTransmission(
                combined,
                sampleRate,
                spec.text,
                voice,
                token,
                force,
                tuning,
                spec.speakerLabel,
                undefined,
                () => !isHardCancelled(),
              );
              return;
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              opts.onError?.(msg);
              if (enhancedOnly) return;
            }
          } else if (enhancedOnly) {
            opts.onError?.(
              neuralStatus === 'loading'
                ? 'Enhanced voices still loading'
                : 'Enhanced voices unavailable',
            );
            return;
          }

          if (isHardCancelled()) return;
          await playWebSpeechCall(spec.text, token, force, tuning, spec.speakerLabel);
        };

        await runRadioExchangeScript({
          startAtTurn,
          isCancelled: isTurnLoopCancelled,
          hasTech: () => {
            if (handle.passedTurn2 && handle.techAssigned) {
              return true;
            }
            if (!currentTech) {
              const resolved = opts.resolveTech?.() ?? null;
              if (resolved) {
                handle.attachTech(resolved);
              }
            }
            const available = opts.hasAvailableTech ? opts.hasAvailableTech() : true;
            if (!currentTech || !available) {
              handle.recordAbort('no_tech_on_shift', 'speakRadioExchange.hasTech');
              return false;
            }
            return true;
          },
          sleep: (ms) =>
            sleepCancelable(ms, token, isTurnLoopCancelled, (wake) => {
              handle.wakePause = wake;
            }),
          getTurn1To2PauseMs: () => samplePauseRangeMs(tuning.turn1To2PauseMs, rng),
          getTurn2To3PauseMs: () => samplePauseRangeMs(tuning.turn2To3PauseMs, rng),
          getTurn3To4PauseMs: () => samplePauseRangeMs(tuning.turn3To4PauseMs, rng),
          playTurn,
          onConfirmed: () => {
            handle.confirmed = true;
            opts.onConfirmed?.();
          },
        });
      } finally {
        finishHandle();
      }
    },
  }).then(() => undefined);
}

function playWebSpeechCall(
  text: string,
  token: number,
  force: boolean,
  tuning: RadioTuningConfig,
  speakerName?: string,
  onStart?: () => void,
): Promise<void> {
  return new Promise((resolve) => {
    if (
      token !== cancelToken ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      resolve();
      return;
    }

    const analyzed = analyzeRadioClauses(splitRadioCallClauses(text));
    const clauses = analyzed.clauses;
    const pauseSecs = buildClausePauseArray(clauses.length, analyzed.hasIntroSplit, tuning);
    const clausePauseMs = tuning.locationToFaultPauseMs;
    void ensureUnlockedAudioContext(force).then((ctx) => {
      if (token !== cancelToken || !canSpeakRadio(force)) {
        resolve();
        return;
      }

      let openDur = 0.045;
      let hiss: AudioBufferSourceNode | null = null;
      let bus: RadioBusNodes | null = null;
      if (ctx && ctx.state === 'running') {
        const lowFreq = clampNum(350 + tuning.highpassHzOffset, 350, 80, 1200);
        const highFreq = clampNum(2900 + tuning.lowpassHzOffset, 2900, Math.max(lowFreq + 300, 1000), 8000);
        bus = createRadioBus(ctx, lowFreq, highFreq);
        activeBus = bus;
        const now = ctx.currentTime + 0.02;
        openDur = playSquelch(ctx, bus.input, now, false);
        hiss = startHiss(ctx, bus.input, now, Math.min(0.08, tuning.hissLevel * 0.72));
        activeHissSource = hiss;
      }

      const synth = window.speechSynthesis;
      try {
        if (synth.paused) synth.resume();
      } catch {
        // Ignore resume errors.
      }

      const englishVoices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
      const chosenVoice =
        englishVoices.length > 0
          ? pickWeightedVoice(englishVoices, recentOsVoiceURIs, (v) => v.voiceURI)
          : null;
      if (chosenVoice) {
        recordRecentVoice(recentOsVoiceURIs, chosenVoice.voiceURI);
      }

      onStart?.();
      notifyCaption({
        text,
        engine: 'webspeech',
        ...(chosenVoice ? { voiceLabel: chosenVoice.name } : {}),
        ...(speakerName ? { speakerName } : {}),
      });

      let finished = false;
      const cancelResolve = (): void => {
        if (finished) return;
        finished = true;
        resolve();
      };
      activePlaybackResolve = cancelResolve;
      const finish = (): void => {
        if (activePlaybackResolve === cancelResolve) activePlaybackResolve = null;
        if (finished) return;
        finished = true;
        if (activeTimer !== null) {
          clearTimeout(activeTimer);
          activeTimer = null;
        }
        if (activeClauseTimer !== null) {
          clearTimeout(activeClauseTimer);
          activeClauseTimer = null;
        }
        if (activeUtterance) {
          activeUtterance.onend = null;
          activeUtterance.onerror = null;
          activeUtterance = null;
        }
        if (token === cancelToken && ctx && ctx.state === 'running' && bus) {
          const endAt = ctx.currentTime + 0.02;
          const closeDur = playRogerBeep(ctx, bus.input, endAt, getAudioPrefs().radioRogerBeep);
          if (hiss) {
            try {
              hiss.stop(endAt + closeDur + 0.02);
            } catch {
              // Ignore already-stopped hiss.
            }
          }
          setTimeout(() => {
            if (activeBus === bus) {
              clearActiveNodes();
            } else {
              bus?.disconnect();
            }
            if (token === cancelToken) notifyCaption(null);
            resolve();
          }, Math.max(160, Math.round(closeDur * 1000) + 120));
          return;
        }
        clearActiveNodes();
        if (token === cancelToken) notifyCaption(null);
        resolve();
      };

      const speakClause = (index: number): void => {
        if (finished || token !== cancelToken || !canSpeakRadio(force)) {
          finish();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(stripTtsMarkup(clauses[index]));
        if (chosenVoice) {
          utterance.voice = chosenVoice;
          utterance.lang = chosenVoice.lang;
        } else {
          utterance.lang = 'en-US';
        }
        utterance.rate = Math.max(0.5, Math.min(2.0, 1.04 * tuning.speedScale));
        utterance.pitch = Math.max(0.5, Math.min(2.0, 1.0 + tuning.pitchCents / 600));
        utterance.volume = Math.max(0, Math.min(1, getAudioPrefs().radioVolume));

        utterance.onend = () => {
          if (finished || token !== cancelToken) return;
          if (activeUtterance === utterance) {
            utterance.onend = null;
            utterance.onerror = null;
            activeUtterance = null;
          }
          const nextIdx = index + 1;
          if (nextIdx >= clauses.length) {
            finish();
            return;
          }
          activeClauseTimer = setTimeout(() => {
            activeClauseTimer = null;
            speakClause(nextIdx);
          }, Math.round((pauseSecs[index] ?? tuning.locationToFaultPauseMs / 1000) * 1000)) as unknown as number;
        };
        utterance.onerror = finish;
        activeUtterance = utterance;

        try {
          synth.speak(utterance);
        } catch {
          finish();
        }
      };

      const watchdogMs = Math.round(
        Math.max(
          WEB_SPEECH_WATCHDOG_MIN_MS,
          Math.min(
            WEB_SPEECH_WATCHDOG_MAX_MS,
            text.length * 80 + 2500 + Math.max(0, clauses.length - 1) * clausePauseMs,
          ),
        ),
      );
      activeTimer = setTimeout(finish, watchdogMs) as unknown as number;

      activeClauseTimer = setTimeout(() => {
        activeClauseTimer = null;
        speakClause(0);
      }, Math.round((openDur + 0.04) * 1000)) as unknown as number;
    });
  });
}

export async function previewRogerBeep(style?: RadioRogerBeep): Promise<void> {
  const chosen = style ?? getAudioPrefs().radioRogerBeep;
  if (chosen === 'off' || isAudioSuppressed() || getAudioPrefs().muted) return;
  const ctx = await ensureUnlockedAudioContext(true);
  if (!ctx) return;
  const bus = createRadioBus(ctx, 340, 3000);
  const dur = playRogerBeep(ctx, bus.input, ctx.currentTime + 0.02, chosen);
  setTimeout(() => bus.disconnect(), Math.max(200, Math.round(dur * 1000) + 150));
}

export function enableNeuralVoices(
  onStatus?: (status: NeuralVoiceStatus, error?: string) => void,
): void {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    notifyStatus('error', 'Web Workers unavailable');
    onStatus?.('error', 'Web Workers unavailable');
    return;
  }
  if (worker) {
    onStatus?.(neuralStatus, neuralError);
    return;
  }

  try {
    worker = new Worker(new URL('./radioWorker.ts', import.meta.url), {
      type: 'module',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    notifyStatus('error', msg);
    onStatus?.('error', msg);
    return;
  }

  worker.addEventListener('message', (event: MessageEvent) => {
    const data = (event.data ?? {}) as {
      type?: string;
      id?: number;
      samples?: Float32Array;
      sampleRate?: number;
      status?: NeuralVoiceStatus;
      device?: 'webgpu' | 'wasm';
      webgpuProbe?: WaveformHealthResult | null;
      health?: WaveformHealthResult;
      fellBackToWasm?: boolean;
      waveformHealth?: WaveformHealthResult;
      voice?: string;
      speed?: number;
      clause?: string;
      trailingThresholdDb?: number;
      loadedCount?: number;
      loadedBytes?: number;
      estimated?: boolean;
      error?: string;
    };

    if (data.type === 'webgpuProbe' && data.health) {
      notifyProbe({
        health: data.health,
        fellBackToWasm: Boolean(data.fellBackToWasm),
      });
      return;
    }

    if (data.type === 'voiceMemory' && typeof data.loadedCount === 'number' && typeof data.loadedBytes === 'number') {
      notifyVoiceMemory({
        loadedCount: data.loadedCount,
        loadedBytes: data.loadedBytes,
        estimated: Boolean(data.estimated),
      });
      return;
    }

    if (data.type === 'cached' && data.voice && data.clause) {
      markClauseCached(data.voice, data.clause);
      if (data.samples && typeof data.sampleRate === 'number') {
        const key = makeRadioClipCacheKey(
          data.voice,
          typeof data.speed === 'number' ? data.speed : 1.0,
          data.clause,
          {
            modelId: getRadioBackendCacheTag(data.device ?? neuralDevice),
            ...(data.trailingThresholdDb !== undefined
              ? { trailingThresholdDb: data.trailingThresholdDb }
              : {}),
          },
        );
        void radioClipCache.set(key, {
          samples: data.samples,
          sampleRate: data.sampleRate,
        });
      }
      return;
    }

    if (data.type === 'status' && data.status) {
      if (data.status === 'ready' && data.webgpuProbe) {
        notifyProbe({
          health: data.webgpuProbe,
          fellBackToWasm: data.device === 'wasm' && !data.webgpuProbe.ok,
        });
      }
      notifyStatus(data.status, data.error, data.device);
      onStatus?.(data.status, data.error);
      return;
    }

    if (typeof data.id !== 'number') return;
    const job = pending.get(data.id);
    if (!job) return;
    pending.delete(data.id);

    if (data.type === 'audio' && data.samples && typeof data.sampleRate === 'number') {
      job.resolve({
        samples: data.samples,
        sampleRate: data.sampleRate,
        ...(data.device ? { device: data.device } : {}),
        ...(data.waveformHealth ? { waveformHealth: data.waveformHealth } : {}),
      });
    } else if (data.type === 'error') {
      job.reject(new Error(data.error ?? 'Synthesis error'));
    }
  });

  worker.addEventListener('error', (err) => {
    const msg = err.message || 'Worker error';
    for (const job of pending.values()) {
      job.reject(new Error(msg));
    }
    pending.clear();
    notifyStatus('error', msg);
    onStatus?.('error', msg);
  });

  notifyStatus('loading');
  onStatus?.('loading');
  worker.postMessage({ type: 'init', backend: neuralBackendPref });
}

export function disableNeuralVoices(): void {
  if (!worker) {
    if (neuralStatus !== 'off') notifyStatus('off');
    return;
  }
  worker.terminate();
  worker = null;
  cachedClausesByVoice.clear();
  inFlightClipPromises.clear();
  notifyVoiceMemory({ loadedCount: 0, loadedBytes: 0, estimated: true });
  for (const job of pending.values()) {
    job.reject(new Error('Neural TTS disabled.'));
  }
  pending.clear();
  notifyStatus('off');
}

function stopActiveRadioPlayback(): void {
  cancelToken += 1;
  clearActiveNodes();
  notifyCaption(null);
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending) {
        synth.cancel();
      }
    } catch {
      // Ignore cancel errors.
    }
  }
}

export function stopRadioCalls(
  reason = 'manual_stop',
  caller = 'stopRadioCalls',
): void {
  for (const [, handle] of activeExchanges) {
    handle.hardCancelled = true;
    handle.recordAbort(reason, caller);
    handle.wakePause?.();
  }
  cancelVoiceChannel('radio');
  stopActiveRadioPlayback();
}

export function initRadioAudio(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  onAudioInterrupt(() => {
    stopRadioCalls('audio_muted_or_interrupted', 'sfx.onAudioInterrupt');
  });
  const handleExit = (): void => {
    stopRadioCalls();
  };
  window.addEventListener('pagehide', handleExit);
  window.addEventListener('beforeunload', handleExit);
  loadBakedRadioManifest();
  void radioClipCache.syncIdbStats();
  if (getAudioPrefs().radioEnhancedVoices) {
    enableNeuralVoices();
  }
}

export function speakRadioCall(text: string, opts: RadioCallOptions = {}): Promise<void> {
  const trimmed = text.trim();
  const force = Boolean(opts.force);
  if (!trimmed || !canSpeakRadio(force)) {
    return Promise.resolve();
  }

  return enqueueVoiceTurn({
    channel: 'radio',
    priority: 'low',
    force,
    isStillRelevant: () => canSpeakRadio(force) && (!opts.isStillRelevant || opts.isStillRelevant()),
    onCancel: () => {
      stopActiveRadioPlayback();
    },
    run: async (signal) => {
      const token = cancelToken;
      if (signal.cancelled || !canSpeakRadio(force)) return;

      const delayMs = opts.delayBeforeMs && Number.isFinite(opts.delayBeforeMs)
        ? Math.max(0, Math.round(opts.delayBeforeMs))
        : 0;
      if (delayMs > 0) {
        await new Promise<void>((resolve) => {
          activeDelayResolve = resolve;
          activeDelayTimer = setTimeout(() => {
            activeDelayTimer = null;
            if (activeDelayResolve === resolve) activeDelayResolve = null;
            resolve();
          }, delayMs) as unknown as number;
        });
        if (
          signal.cancelled ||
          token !== cancelToken ||
          !canSpeakRadio(force) ||
          (opts.isStillRelevant && !opts.isStillRelevant())
        ) {
          return;
        }
      }

      const tuning = mergeRadioTuning(radioTuning, opts.tuning);
      const bypassPoolCap = Boolean(opts.bypassPoolCap);
      const locId = resolveLocationClauseId(opts.themeName, opts.spokenName);
      const fltId = resolveFaultClauseId(opts.faultId);
      const bakedVoices =
        opts.themeName !== undefined || opts.faultId !== undefined
          ? getBakedVoicesForClauses(locId, fltId)
          : [];

      // Unified speaker pool: instant baked clips + warm cached Kokoro voices (within active staff/debug pool).
      const clauses = analyzeRadioClauses(splitRadioCallClauses(trimmed)).clauses;
      const activePool = getActiveNeuralVoices();
      const warmNeuralVoices =
        neuralStatus === 'ready' && worker && !(bypassPoolCap && opts.voiceId)
          ? activePool.filter((v) => {
              const set = cachedClausesByVoice.get(v.id);
              return Boolean(set && clauses.every((c) => set.has(c)));
            })
          : [];

      type SpeakerCandidate =
        | { readonly kind: 'baked'; readonly id: string; readonly baked: BakedRadioVoice }
        | { readonly kind: 'neural'; readonly id: string };

      const candidates: SpeakerCandidate[] = [];
      const seenIds = new Set<string>();
      for (const b of bakedVoices) {
        if (!opts.voiceId || b.id === opts.voiceId) {
          candidates.push({ kind: 'baked', id: b.id, baked: b });
          seenIds.add(b.id);
        }
      }
      for (const n of warmNeuralVoices) {
        if ((!opts.voiceId || n.id === opts.voiceId) && !seenIds.has(n.id)) {
          candidates.push({ kind: 'neural', id: n.id });
          seenIds.add(n.id);
        }
      }

      const enhancedOnly = getAudioPrefs().radioEnhancedVoices;
      const lastVoiceId =
        recentNeuralVoiceIds.length > 0
          ? recentNeuralVoiceIds[recentNeuralVoiceIds.length - 1]
          : null;
      const canUseShortcut =
        !(bypassPoolCap && opts.voiceId) &&
        (candidates.length >= 2 || (candidates.length === 1 && candidates[0].id !== lastVoiceId));
      if (canUseShortcut) {
        const chosen = pickWeightedVoice(candidates, recentNeuralVoiceIds, (c) => c.id);
        if (chosen) {
          recordRecentVoice(recentNeuralVoiceIds, chosen.id);
          if (chosen.kind === 'baked') {
            const ok = await playBakedCall(
              trimmed,
              chosen.baked,
              locId,
              fltId,
              token,
              force,
              tuning,
              opts.speakerName,
              () => !signal.cancelled && (!opts.isStillRelevant || opts.isStillRelevant()),
              opts.onStart,
            );
            if (ok) return;
          } else {
            try {
              await playNeuralCall(
                trimmed,
                chosen.id,
                token,
                force,
                tuning,
                false,
                opts.speakerName,
                () => !signal.cancelled && (!opts.isStillRelevant || opts.isStillRelevant()),
                opts.onStart,
              );
              return;
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              opts.onError?.(msg);
              if (enhancedOnly) {
                return;
              }
            }
          }
        }
      }

      if (signal.cancelled || token !== cancelToken || !canSpeakRadio(force)) return;
      if (neuralStatus === 'ready' && worker) {
        try {
          await playNeuralCall(
            trimmed,
            opts.voiceId ?? null,
            token,
            force,
            tuning,
            bypassPoolCap,
            opts.speakerName,
            () => !signal.cancelled && (!opts.isStillRelevant || opts.isStillRelevant()),
            opts.onStart,
          );
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          opts.onError?.(msg);
          if (enhancedOnly) {
            return;
          }
          console.warn('Neural TTS failed, falling back to Web Speech:', err);
        }
      } else if (enhancedOnly) {
        opts.onError?.(
          neuralStatus === 'loading'
            ? 'Enhanced voices still loading'
            : 'Enhanced voices unavailable',
        );
        return;
      }
      if (signal.cancelled || token !== cancelToken || !canSpeakRadio(force)) return;
      await playWebSpeechCall(trimmed, token, force, tuning, opts.speakerName, opts.onStart);
    },
  }).then(() => undefined);
}

function waitForNeuralBackendReady(timeoutMs = 60000): Promise<RadioStatusSnapshot> {
  if (neuralStatus === 'ready' || neuralStatus === 'error') {
    return Promise.resolve(getNeuralVoiceStatus());
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (snap: RadioStatusSnapshot): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsub();
      resolve(snap);
    };
    const unsub = onRadioStatusChange((snap) => {
      if (snap.status === 'ready' || snap.status === 'error') {
        finish(snap);
      }
    });
    const timer = setTimeout(() => {
      finish({ status: 'error', error: 'Timed out loading neural voice backend' });
    }, timeoutMs) as unknown as number;
  });
}

/**
 * Debug A/B audition helper to compare all 3 voice pipelines side-by-side:
 * Browser Web Speech, Kokoro WASM (q8), and Kokoro WebGPU (fp32).
 */
export async function auditionVoiceVersion(
  version: VoiceCompareVersion,
  opts: {
    readonly text: string;
    readonly voiceId?: string | null;
    readonly speakerName?: string;
    readonly onPhase?: (phase: 'loading' | 'synth' | 'playing') => void;
  },
): Promise<VoiceCompareResult> {
  const trimmed = opts.text.trim();
  if (!trimmed) {
    return { version, ok: false, latencyMs: 0, error: 'Empty phrase' };
  }
  const tuning = getRadioTuning();

  if (version === 'webspeech') {
    const startMs = Date.now();
    opts.onPhase?.('playing');
    await enqueueVoiceTurn({
      channel: 'radio',
      priority: 'low',
      force: true,
      run: async () => {
        await playWebSpeechCall(trimmed, cancelToken, true, tuning, opts.speakerName ?? 'Browser');
      },
    });
    return { version, ok: true, latencyMs: Date.now() - startMs };
  }

  // Temporarily load the requested backend ('wasm' or 'webgpu') without overwriting
  // the player's persisted backend preference unless they explicitly click a backend button.
  auditionInProgress = true;
  const prevBackendPref = neuralBackendPref;
  const needsSwitch = !worker || neuralStatus !== 'ready' || neuralDevice !== version;
  try {
    if (needsSwitch) {
      opts.onPhase?.('loading');
      neuralBackendPref = version;
      for (const cb of backendListeners) {
        try {
          cb(neuralBackendPref);
        } catch {
          // Ignore listener errors.
        }
      }
      disableNeuralVoices();
      enableNeuralVoices();
      const statusSnap = await waitForNeuralBackendReady(60000);
      if (statusSnap.status !== 'ready') {
        return {
          version,
          ok: false,
          latencyMs: 0,
          error: statusSnap.error ?? `Failed to load ${version}`,
        };
      }
      if (statusSnap.device !== version) {
        return {
          version,
          ok: false,
          latencyMs: 0,
          device: statusSnap.device,
          error: `${version.toUpperCase()} unavailable (active: ${(statusSnap.device ?? 'unknown').toUpperCase()})`,
        };
      }
    }

    worker?.postMessage({ type: 'clearPrewarm' });

    const voice =
      (opts.voiceId ? NEURAL_RADIO_VOICES.find((v) => v.id === opts.voiceId) : undefined) ??
      NEURAL_RADIO_VOICES[0];
    const speed = computeClauseSynthesisSpeed(voice.speed, 'other', tuning);
    const clauses = analyzeRadioClauses(splitRadioCallClauses(trimmed)).clauses;
    const pauseSecs = buildClausePauseArray(clauses.length, false, tuning);
    const timeoutMs = version === 'wasm' ? NEURAL_WASM_TIMEOUT_MS : NEURAL_FORCE_TIMEOUT_MS;

    opts.onPhase?.('synth');
    const synthStart = Date.now();
    try {
      const chunks: Float32Array[] = [];
      let sampleRate = 24000;
      for (const clause of clauses) {
        const clip = await getOrSynthesizeRadioClip(
          voice,
          clause,
          speed,
          timeoutMs,
          false,
        );
        sampleRate = clip.sampleRate;
        chunks.push(clip.samples);
      }
      const combined = splicePcmChunks(
        chunks,
        sampleRate,
        pauseSecs,
        tuning.locationToFaultPauseMs / 1000,
      );
      const latencyMs = Date.now() - synthStart;
      const health = validateSynthesisWaveform(combined);

      opts.onPhase?.('playing');
      await enqueueVoiceTurn({
        channel: 'radio',
        priority: 'low',
        force: true,
        run: async () => {
          await playNeuralPcmTransmission(
            combined,
            sampleRate,
            trimmed,
            voice,
            cancelToken,
            true,
            tuning,
            opts.speakerName ?? version.toUpperCase(),
          );
        },
      });
      return {
        version,
        ok: health.ok,
        latencyMs,
        device: neuralDevice,
        health,
        ...(!health.ok ? { error: health.reason } : {}),
      };
    } catch (err) {
      return {
        version,
        ok: false,
        latencyMs: Date.now() - synthStart,
        device: neuralDevice,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  } finally {
    auditionInProgress = false;
    neuralBackendPref = prevBackendPref;
    for (const cb of backendListeners) {
      try {
        cb(neuralBackendPref);
      } catch {
        // Ignore listener errors.
      }
    }
  }
}
