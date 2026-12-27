/// <reference lib="es2022" />

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const KOKORO_ESM_URLS = [
  'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm',
  'https://esm.sh/kokoro-js@1.2.1',
] as const;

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
      options: { dtype: 'q8'; device: 'wasm' },
    ) => Promise<KokoroModelInstance>;
  };
}

interface WorkerRequestMessage {
  readonly type: 'init' | 'speak';
  readonly id?: number;
  readonly text?: string;
  readonly voice?: string;
  readonly speed?: number;
}

interface WorkerGlobalLike {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<WorkerRequestMessage>) => void,
  ) => void;
}

const workerScope = self as unknown as WorkerGlobalLike;

let tts: KokoroModelInstance | null = null;
let loadingPromise: Promise<KokoroModelInstance> | null = null;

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
    loadingPromise = importKokoro()
      .then(({ KokoroTTS }) =>
        KokoroTTS.from_pretrained(MODEL_ID, {
          dtype: 'q8',
          device: 'wasm',
        }),
      )
      .then((instance) => {
        tts = instance;
        workerScope.postMessage({ type: 'status', status: 'ready' });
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

workerScope.addEventListener('message', (event: MessageEvent<WorkerRequestMessage>) => {
  const { type, id, text, voice, speed = 1.0 } = event.data ?? {};

  void (async () => {
    try {
      if (type === 'init') {
        await ensureModel();
        return;
      }

      if (type === 'speak' && typeof id === 'number' && typeof text === 'string' && typeof voice === 'string') {
        const model = await ensureModel();
        const audio = await model.generate(text, { voice, speed });
        const samples = audio.audio;
        workerScope.postMessage(
          {
            type: 'audio',
            id,
            samples,
            sampleRate: audio.sampling_rate,
          },
          [samples.buffer],
        );
      }
    } catch (err: unknown) {
      workerScope.postMessage({
        type: 'error',
        id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
});
