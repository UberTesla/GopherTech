import {
  getAudioPrefs,
  isAudioSuppressed,
  isAudioUnlocked,
  onAudioInterrupt,
  playPaClipBuffer,
  playSfx,
  setSfxDucked,
  startPaIntercomBed,
  stopPaIntercomBed,
  unlockAudioNow,
} from './sfx';
import { cancelVoiceChannel, enqueueVoiceTurn } from './voiceQueue';
import type { PaPriority } from '../sim/flavor';

export interface PaVoiceLine {
  readonly id: string;
  readonly text: string;
  readonly priority: PaPriority;
}

export interface SpeakPaOptions {
  readonly force?: boolean;
  readonly onStart?: () => void;
  readonly onEnd?: () => void;
  readonly onError?: (reason: string) => void;
}

export type PaSpeechAction = 'play' | 'interrupt' | 'skip';

const PA_PRE_SPEECH_DELAY_MS = 320;
const PA_WATCHDOG_MIN_MS = 4500;
const PA_WATCHDOG_MAX_MS = 14000;
const PA_WATCHDOG_EXTRA_MS = 400;
const PA_MANIFEST_URL = './assets/pa/manifest.json';
const PA_CLIPS_BASE_URL = './assets/pa/';

export function resolvePaSpeechAction(
  activePriority: PaPriority | null,
  incomingPriority: PaPriority,
): PaSpeechAction {
  if (activePriority === null) return 'play';
  if (activePriority === 'low' && incomingPriority === 'high') return 'interrupt';
  return 'skip';
}

export function computePaWatchdogMs(text: string, rate = 1.0): number {
  const safeRate = Number.isFinite(rate) ? Math.max(0.75, Math.min(1.25, rate)) : 1.0;
  const raw = (text.length * 75) / safeRate + 3000;
  return Math.round(Math.max(PA_WATCHDOG_MIN_MS, Math.min(PA_WATCHDOG_MAX_MS, raw)));
}

let initialized = false;
let playbackToken = 0;
let activeLineId: string | null = null;
let activeOnEnd: (() => void) | null = null;
let activeTurnDone: (() => void) | null = null;
let activeOnError: ((reason: string) => void) | null = null;
let lastErrorReason: string | null = null;
let delayTimer: number | null = null;
let watchdogTimer: number | null = null;
let activeClipStop: (() => void) | null = null;
let clipManifest: Record<string, string> = {};
let manifestFetchStarted = false;
let unsubscribeInterrupt: (() => void) | null = null;

const clipBufferCache = new Map<string, ArrayBuffer>();
const speakingListeners = new Set<(speaking: boolean, lineId: string | null) => void>();

function notifySpeakingChanged(): void {
  const speaking = activeLineId !== null;
  for (const cb of speakingListeners) {
    try {
      cb(speaking, activeLineId);
    } catch {
      // Ignore listener errors.
    }
  }
}

function clearTimers(): void {
  if (delayTimer !== null) {
    clearTimeout(delayTimer);
    delayTimer = null;
  }
  if (watchdogTimer !== null) {
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
}

export function getLastPaVoiceError(): string | null {
  return lastErrorReason;
}

export function hasPaClip(lineId: string): boolean {
  return Boolean(clipManifest[lineId]);
}

export function onPaSpeakingChange(
  cb: (speaking: boolean, lineId: string | null) => void,
): () => void {
  speakingListeners.add(cb);
  return () => {
    speakingListeners.delete(cb);
  };
}

export function isPaSpeaking(): boolean {
  return activeLineId !== null;
}

export function getActivePaSpeechId(): string | null {
  return activeLineId;
}

function loadClipManifest(): void {
  if (manifestFetchStarted || typeof fetch !== 'function') return;
  manifestFetchStarted = true;
  fetch(PA_MANIFEST_URL)
    .then(async (res) => {
      if (!res.ok) return;
      const data: unknown = await res.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const clips = (data as { clips?: unknown }).clips;
      if (!clips || typeof clips !== 'object' || Array.isArray(clips)) return;
      const sanitized: Record<string, string> = {};
      for (const [key, val] of Object.entries(clips as Record<string, unknown>)) {
        if (
          typeof val === 'string' &&
          val.trim().length > 0 &&
          !val.includes('..') &&
          !val.startsWith('/')
        ) {
          sanitized[key] = val.trim();
        }
      }
      clipManifest = sanitized;
    })
    .catch(() => {
      clipManifest = {};
    });
}

function finalizePlayback(token: number, normalEnd: boolean, errorReason?: string): void {
  if (token !== playbackToken) return;
  clearTimers();
  const onEnd = activeOnEnd;
  const onError = activeOnError;
  const turnDone = activeTurnDone;
  activeOnEnd = null;
  activeOnError = null;
  activeTurnDone = null;
  activeLineId = null;
  if (errorReason) {
    lastErrorReason = errorReason;
  }
  const clipStop = activeClipStop;
  activeClipStop = null;
  if (clipStop) {
    try {
      clipStop();
    } catch {
      // Ignore clip stop errors.
    }
  }
  stopPaIntercomBed();
  const prefs = getAudioPrefs();
  if (normalEnd && prefs.paIntercomFx && !prefs.muted && !isAudioSuppressed()) {
    playSfx('pa_key_close');
  }
  setSfxDucked(false);
  notifySpeakingChanged();
  if (errorReason && onError) {
    try {
      onError(errorReason);
    } catch {
      // Ignore callback errors.
    }
  }
  if (onEnd) {
    try {
      onEnd();
    } catch {
      // Ignore callback errors.
    }
  }
  if (turnDone) {
    try {
      turnDone();
    } catch {
      // Ignore queue errors.
    }
  }
}

function stopActivePaPlayback(): void {
  playbackToken += 1;
  clearTimers();
  const clipStop = activeClipStop;
  activeClipStop = null;
  if (clipStop) {
    try {
      clipStop();
    } catch {
      // Ignore clip stop errors.
    }
  }
  stopPaIntercomBed();
  setSfxDucked(false);
  const onEnd = activeOnEnd;
  const turnDone = activeTurnDone;
  const hadActive = activeLineId !== null;
  activeOnEnd = null;
  activeOnError = null;
  activeTurnDone = null;
  activeLineId = null;
  if (hadActive) notifySpeakingChanged();
  if (onEnd) {
    try {
      onEnd();
    } catch {
      // Ignore callback errors.
    }
  }
  if (turnDone) {
    try {
      turnDone();
    } catch {
      // Ignore queue errors.
    }
  }
}

export function stopPaSpeech(): void {
  cancelVoiceChannel('pa');
  stopActivePaPlayback();
}

export function initPaVoice(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  if (!unsubscribeInterrupt) {
    unsubscribeInterrupt = onAudioInterrupt(() => {
      stopPaSpeech();
    });
  }
  const handleExit = (): void => {
    stopPaSpeech();
  };
  window.addEventListener('pagehide', handleExit);
  window.addEventListener('beforeunload', handleExit);
  loadClipManifest();
}

async function fetchClipArrayBuffer(clipFile: string): Promise<ArrayBuffer | null> {
  const cached = clipBufferCache.get(clipFile);
  if (cached) return cached;
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`${PA_CLIPS_BASE_URL}${clipFile}`);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    clipBufferCache.set(clipFile, buf);
    return buf;
  } catch {
    return null;
  }
}

function playRecordedClip(clipFile: string, token: number): void {
  void fetchClipArrayBuffer(clipFile)
    .then(async (buf) => {
      if (token !== playbackToken) return;
      if (!buf) {
        finalizePlayback(token, false, `PA clip missing: ${clipFile}`);
        return;
      }
      const handle = await playPaClipBuffer(buf);
      if (!handle) {
        finalizePlayback(token, false, 'Audio context unavailable');
        return;
      }
      if (token !== playbackToken) {
        handle.stop();
        return;
      }
      activeClipStop = handle.stop;
      handle.ended.then(
        () => finalizePlayback(token, true),
        () => finalizePlayback(token, false, 'PA clip playback failed'),
      );
    })
    .catch(() => {
      finalizePlayback(token, false, 'PA clip load failed');
    });
}

export function speakPaLine(line: PaVoiceLine, opts?: SpeakPaOptions): boolean {
  const force = Boolean(opts?.force);
  const prefs = getAudioPrefs();
  if (
    isAudioSuppressed() ||
    prefs.muted ||
    !prefs.paEnabled ||
    !prefs.paVoiceEnabled ||
    prefs.paVolume <= 0
  ) {
    return false;
  }
  if (!force) {
    if (!isAudioUnlocked()) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
  } else {
    unlockAudioNow();
  }

  const clipFile = clipManifest[line.id];
  if (!clipFile) {
    return false;
  }

  void enqueueVoiceTurn({
    channel: 'pa',
    priority: line.priority,
    force,
    isStillRelevant: () => {
      const latestPrefs = getAudioPrefs();
      return (
        !isAudioSuppressed() &&
        !latestPrefs.muted &&
        latestPrefs.paEnabled &&
        latestPrefs.paVoiceEnabled &&
        latestPrefs.paVolume > 0 &&
        (force || typeof document === 'undefined' || !document.hidden)
      );
    },
    onCancel: () => {
      stopActivePaPlayback();
    },
    run: (signal) =>
      new Promise<void>((resolve) => {
        if (signal.cancelled) {
          resolve();
          return;
        }
        const latestPrefs = getAudioPrefs();
        const latestClip = clipManifest[line.id];
        if (!latestClip) {
          resolve();
          return;
        }

        const token = ++playbackToken;
        activeLineId = line.id;
        activeOnEnd = opts?.onEnd ?? null;
        activeOnError = opts?.onError ?? null;
        activeTurnDone = resolve;
        lastErrorReason = null;
        notifySpeakingChanged();

        if (latestPrefs.paIntercomFx) {
          playSfx('pa_chime', { subtle: line.priority === 'low' });
        }
        setSfxDucked(true);

        const watchdogMs = computePaWatchdogMs(line.text) + PA_WATCHDOG_EXTRA_MS;
        watchdogTimer = setTimeout(() => {
          finalizePlayback(token, false);
        }, watchdogMs) as unknown as number;

        delayTimer = setTimeout(() => {
          delayTimer = null;
          if (token !== playbackToken || signal.cancelled) return;
          const runPrefs = getAudioPrefs();
          if (
            isAudioSuppressed() ||
            runPrefs.muted ||
            !runPrefs.paEnabled ||
            !runPrefs.paVoiceEnabled
          ) {
            finalizePlayback(token, false);
            return;
          }
          if (runPrefs.paIntercomFx) {
            playSfx('pa_key_open');
            startPaIntercomBed();
          }
          if (opts?.onStart) {
            try {
              opts.onStart();
            } catch {
              // Ignore callback errors.
            }
          }
          playRecordedClip(latestClip, token);
        }, PA_PRE_SPEECH_DELAY_MS) as unknown as number;
      }),
  });

  return true;
}
