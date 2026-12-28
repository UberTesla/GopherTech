/// <reference lib="es2022" />
import { makeRadioClauseCacheKey, trimPcmSilence, validateSynthesisWaveform } from './radioPcm';
import type { NeuralBackendPreference, WaveformHealthResult } from './radioPcm';

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const KOKORO_ESM_URLS = [
  'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm',
  'https://esm.sh/kokoro-js@1.2.1',
] as const;
const MAX_CLAUSE_CACHE_ENTRIES = 64;
const ESTIMATED_VOICE_EMBEDDING_BYTES = 510 * 1024;
const PREWARM_YIELD_WEBGPU_MS = 45;
const PREWARM_YIELD_WASM_MS = 160;
const PREWARM_START_DELAY_MS = 350;
const WEBGPU_PROBE_PHRASE = 'Slot tech check, testing six crisp tickets.';
const WEBGPU_MIN_HF_RATIO = 0.14;

type WorkerDevice = 'webgpu' | 'wasm';

interface KokoroAudioOutput {
  readonly audio: Float32Array;
  readonly sampling_rate: number;
}

interface KokoroModelInstance {
  generate: (text: string, options: { voice: string; speed: number }) => Promise<KokoroAudioOutput>;
}

interface KokoroModule {
  KokoroTTS: {
    from_pretrained: (
      modelId: string,
      options: { dtype: 'fp32' | 'q8'; device: WorkerDevice },
    ) => Promise<KokoroModelInstance>;
  };
}

interface PrewarmItem {
  readonly voice: string;
  readonly speed: number;
  readonly clause: string;
  readonly trailingThresholdDb?: number;
}

interface WorkerRequestMessage {
  readonly type: 'init' | 'speak' | 'prewarm' | 'clearPrewarm' | 'clearCache';
  readonly backend?: NeuralBackendPreference;
  readonly id?: number;
  readonly text?: string;
  readonly clauses?: string[];
  readonly clauseSpeeds?: number[];
  readonly clauseTrailingTrimDbs?: (number | null)[];
  readonly pauseSec?: number;
  readonly pauseSecs?: number[];
  readonly voice?: string;
  readonly speed?: number;
  readonly items?: PrewarmItem[];
  readonly replace?: boolean;
}

interface WorkerGlobalLike {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<WorkerRequestMessage>) => void,
  ) => void;
}

interface CachedClauseAudio {
  readonly samples: Float32Array;
  readonly sampleRate: number;
}

const workerScope = self as unknown as WorkerGlobalLike;

let tts: KokoroModelInstance | null = null;
let activeDevice: WorkerDevice = 'wasm';
let preferredBackend: NeuralBackendPreference = 'auto';
let lastWebGpuProbe: WaveformHealthResult | null = null;
let loadingPromise: Promise<KokoroModelInstance> | null = null;
let liveQueue: Array<() => Promise<void>> = [];
let prewarmQueue: PrewarmItem[] = [];
let draining = false;

const clauseCache = new Map<string, CachedClauseAudio>();
const prewarmQueued = new Set<string>();
const loadedVoices = new Set<string>();

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getCachedClause(key: string): CachedClauseAudio | undefined {
  const hit = clauseCache.get(key);
  if (!hit) return undefined;
  // Refresh insertion order for simple LRU/FIFO eviction.
  clauseCache.delete(key);
  clauseCache.set(key, hit);
  return hit;
}

function setCachedClause(key: string, value: CachedClauseAudio): void {
  if (clauseCache.has(key)) clauseCache.delete(key);
  clauseCache.set(key, value);
  if (clauseCache.size > MAX_CLAUSE_CACHE_ENTRIES) {
    const oldest = clauseCache.keys().next().value;
    if (oldest !== undefined) clauseCache.delete(oldest);
  }
}

async function hasWebGpuAdapter(): Promise<boolean> {
  try {
    const nav = (globalThis as { navigator?: { gpu?: { requestAdapter: () => Promise<unknown> } } }).navigator;
    if (!nav?.gpu || typeof nav.gpu.requestAdapter !== 'function') return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function importKokoro(): Promise<KokoroModule> {
  let lastError: unknown = null;
  for (const url of KOKORO_ESM_URLS) {
    try {
      const mod = (await import(/* @vite-ignore */ url)) as unknown as KokoroModule;
      if (typeof mod?.KokoroTTS?.from_pretrained === 'function') {
        return mod;
      }
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to load kokoro-js from CDN.');
}

async function ensureModel(): Promise<KokoroModelInstance> {
  if (tts) return tts;
  if (!loadingPromise) {
    workerScope.postMessage({ type: 'status', status: 'loading' });
    loadingPromise = (async () => {
      const { KokoroTTS } = await importKokoro();
      const canWebGpu = preferredBackend !== 'wasm' && (await hasWebGpuAdapter());
      if (canWebGpu) {
        try {
          const gpuModel = await KokoroTTS.from_pretrained(MODEL_ID, {
            dtype: 'fp32',
            device: 'webgpu',
          });
          // Self-test probe catches silent Windows WebGPU ConvTranspose vocoder corruption.
          let health: WaveformHealthResult;
          try {
            const probeOut = await gpuModel.generate(WEBGPU_PROBE_PHRASE, {
              voice: 'af_heart',
              speed: 1.0,
            });
            health = validateSynthesisWaveform(probeOut.audio, {
              minHfRatio: WEBGPU_MIN_HF_RATIO,
            });
          } catch {
            health = {
              ok: false,
              peakAbs: 0,
              rms: 0,
              clippedRatio: 0,
              hfRatio: 0,
              hasNonFinite: false,
              reason: 'probe_failed',
            };
          }
          lastWebGpuProbe = health;
          const fellBackToWasm = !health.ok && preferredBackend === 'auto';
          workerScope.postMessage({
            type: 'webgpuProbe',
            health,
            fellBackToWasm,
          });
          if (health.ok || preferredBackend === 'webgpu') {
            activeDevice = 'webgpu';
            return gpuModel;
          }
        } catch {
          // Fall back cleanly to quantized WASM if WebGPU fails on this driver/browser.
        }
      }
      const wasmModel = await KokoroTTS.from_pretrained(MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
      });
      activeDevice = 'wasm';
      return wasmModel;
    })()
      .then((instance) => {
        tts = instance;
        workerScope.postMessage({
          type: 'status',
          status: 'ready',
          device: activeDevice,
          webgpuProbe: lastWebGpuProbe,
        });
        return instance;
      })
      .catch((err: unknown) => {
        loadingPromise = null;
        workerScope.postMessage({
          type: 'status',
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      });
  }
  return loadingPromise;
}

async function synthesizeClause(
  model: KokoroModelInstance,
  voice: string,
  speed: number,
  clause: string,
  trailingThresholdDb?: number,
  transferCachedPcm = false,
): Promise<CachedClauseAudio> {
  const key = `${activeDevice}|${makeRadioClauseCacheKey(voice, speed, clause, trailingThresholdDb)}`;
  const cached = getCachedClause(key);
  if (cached) return cached;

  const audio = await model.generate(clause, { voice, speed });
  if (!loadedVoices.has(voice)) {
    loadedVoices.add(voice);
    workerScope.postMessage({
      type: 'voiceMemory',
      loadedCount: loadedVoices.size,
      loadedBytes: loadedVoices.size * ESTIMATED_VOICE_EMBEDDING_BYTES,
      estimated: true,
    });
  }
  // Trim Kokoro's leading/trailing silence into a fresh owned buffer so splices stay tight and click-free.
  const owned = trimPcmSilence(
    audio.audio,
    audio.sampling_rate,
    trailingThresholdDb !== undefined
      ? { trailingThresholdDb, trailingFadeSec: 0.012 }
      : undefined,
  );
  const entry: CachedClauseAudio = {
    samples: owned,
    sampleRate: audio.sampling_rate,
  };
  setCachedClause(key, entry);
  if (transferCachedPcm) {
    const copy = new Float32Array(owned.length);
    copy.set(owned);
    workerScope.postMessage(
      {
        type: 'cached',
        device: activeDevice,
        voice,
        speed,
        clause: clause.trim(),
        ...(trailingThresholdDb !== undefined ? { trailingThresholdDb } : {}),
        samples: copy,
        sampleRate: audio.sampling_rate,
      },
      [copy.buffer],
    );
  } else {
    workerScope.postMessage({
      type: 'cached',
      device: activeDevice,
      voice,
      speed,
      clause: clause.trim(),
      ...(trailingThresholdDb !== undefined ? { trailingThresholdDb } : {}),
    });
  }
  return entry;
}

async function drainQueues(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (liveQueue.length > 0 || prewarmQueue.length > 0) {
      // Live speak requests always jump ahead of background prewarm items.
      if (liveQueue.length > 0) {
        const task = liveQueue.shift()!;
        await task();
        continue;
      }
      // Give just-became-ready callers a brief window to enqueue live speak/audition requests
      // before tying up single-threaded WASM CPU with a background prewarm synthesis.
      await sleepMs(PREWARM_START_DELAY_MS);
      if (liveQueue.length > 0) continue;
      const item = prewarmQueue.shift();
      if (!item) continue;
      prewarmQueued.delete(
        makeRadioClauseCacheKey(item.voice, item.speed, item.clause, item.trailingThresholdDb),
      );
      try {
        const model = await ensureModel();
        await synthesizeClause(
          model,
          item.voice,
          item.speed,
          item.clause,
          item.trailingThresholdDb,
          true,
        );
      } catch {
        // Ignore individual prewarm failures cleanly.
      }
      if (liveQueue.length === 0 && prewarmQueue.length > 0) {
        await sleepMs(activeDevice === 'webgpu' ? PREWARM_YIELD_WEBGPU_MS : PREWARM_YIELD_WASM_MS);
      }
    }
  } finally {
    draining = false;
  }
}

workerScope.addEventListener('message', (event: MessageEvent<WorkerRequestMessage>) => {
  const {
    type,
    id,
    text,
    clauses,
    clauseSpeeds,
    clauseTrailingTrimDbs,
    pauseSec = 0.22,
    pauseSecs,
    voice,
    speed = 1.0,
    items,
  } = event.data ?? {};

  if (type === 'init') {
    if (event.data?.backend === 'auto' || event.data?.backend === 'wasm' || event.data?.backend === 'webgpu') {
      preferredBackend = event.data.backend;
    }
    liveQueue.push(async () => {
      try {
        await ensureModel();
      } catch {
        // Status error already posted by ensureModel.
      }
    });
    void drainQueues();
    return;
  }

  if (type === 'clearPrewarm') {
    prewarmQueue.length = 0;
    prewarmQueued.clear();
    return;
  }

  if (type === 'clearCache') {
    clauseCache.clear();
    prewarmQueue.length = 0;
    prewarmQueued.clear();
    return;
  }

  if (type === 'prewarm' && Array.isArray(items)) {
    if (event.data?.replace === true) {
      prewarmQueue.length = 0;
      prewarmQueued.clear();
    }
    for (const item of items) {
      if (!item?.voice || !item?.clause?.trim()) continue;
      const itemSpeed = item.speed ?? 1.0;
      const itemTrimDb =
        typeof item.trailingThresholdDb === 'number' && Number.isFinite(item.trailingThresholdDb)
          ? item.trailingThresholdDb
          : undefined;
      const key = `${activeDevice}|${makeRadioClauseCacheKey(item.voice, itemSpeed, item.clause, itemTrimDb)}`;
      if (clauseCache.has(key) || prewarmQueued.has(key)) continue;
      prewarmQueued.add(key);
      prewarmQueue.push({
        voice: item.voice,
        speed: itemSpeed,
        clause: item.clause.trim(),
        ...(itemTrimDb !== undefined ? { trailingThresholdDb: itemTrimDb } : {}),
      });
    }
    void drainQueues();
    return;
  }

  if (type === 'speak' && typeof id === 'number' && typeof voice === 'string') {
    liveQueue.push(async () => {
      try {
        const parts =
          Array.isArray(clauses) && clauses.length > 0
            ? clauses.filter((c) => typeof c === 'string' && c.trim().length > 0)
            : typeof text === 'string' && text.trim().length > 0
              ? [text]
              : [];
        if (parts.length === 0) {
          throw new Error('Empty radio call text.');
        }

        const model = await ensureModel();
        let sampleRate = 24000;
        const chunks: Float32Array[] = [];
        for (let i = 0; i < parts.length; i += 1) {
          const part = parts[i];
          const candidateSpeed = Array.isArray(clauseSpeeds) ? clauseSpeeds[i] : undefined;
          const partSpeed =
            typeof candidateSpeed === 'number' && Number.isFinite(candidateSpeed)
              ? candidateSpeed
              : speed;
          const candidateTrim = Array.isArray(clauseTrailingTrimDbs)
            ? clauseTrailingTrimDbs[i]
            : undefined;
          const rawTrim =
            typeof candidateTrim === 'number' && Number.isFinite(candidateTrim)
              ? candidateTrim
              : undefined;
          const entry = await synthesizeClause(model, voice, partSpeed, part, rawTrim);
          sampleRate = entry.sampleRate;
          chunks.push(entry.samples);
        }

        // Always construct a fresh transferable buffer so cached arrays remain intact.
        const gapCount = Math.max(0, chunks.length - 1);
        const gapLens: number[] = [];
        let totalGapLen = 0;
        for (let i = 0; i < gapCount; i += 1) {
          const rawPause = Array.isArray(pauseSecs) && typeof pauseSecs[i] === 'number'
            ? pauseSecs[i]
            : pauseSec;
          const clampedPause = Math.max(0, Math.min(1.5, Number.isFinite(rawPause) ? rawPause : pauseSec));
          const len = Math.max(0, Math.round(sampleRate * clampedPause));
          gapLens.push(len);
          totalGapLen += len;
        }
        const totalLen = chunks.reduce((sum, c) => sum + c.length, 0) + totalGapLen;
        const output = new Float32Array(totalLen);
        let offset = 0;
        for (let i = 0; i < chunks.length; i += 1) {
          output.set(chunks[i], offset);
          offset += chunks[i].length + (gapLens[i] ?? 0);
        }

        const waveformHealth = validateSynthesisWaveform(output);
        workerScope.postMessage(
          {
            type: 'audio',
            id,
            samples: output,
            sampleRate,
            device: activeDevice,
            waveformHealth,
          },
          [output.buffer],
        );
      } catch (err: unknown) {
        workerScope.postMessage({
          type: 'error',
          id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
    void drainQueues();
  }
});
