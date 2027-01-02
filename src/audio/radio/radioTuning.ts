import {
  RADIO_VOICE_PRIORITY,
  getRadioVoicePriorityIndex,
  isValidRadioVoiceId,
  pickNextRadioVoice,
} from '../../sim/radioVoices';
import type { FaultId } from '../../sim/types';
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

export function clampNum(v: unknown, fallback: number, min: number, max: number): number {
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
  readonly machineId?: string | null;
  readonly locationTag?: string | null;
}

export interface RadioCallOptions {
  readonly voiceId?: string | null;
  readonly speakerName?: string;
  readonly machineId?: string | null;
  readonly locationTag?: string | null;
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

export function recordRecentVoice(history: string[], key: string): void {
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
