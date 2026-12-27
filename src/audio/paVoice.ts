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

export interface PaVoiceCandidate {
  readonly voiceURI: string;
  readonly name: string;
  readonly lang: string;
  readonly localService?: boolean;
}

export interface SpeakPaOptions {
  readonly force?: boolean;
  readonly onStart?: () => void;
  readonly onEnd?: () => void;
  readonly onError?: (reason: string) => void;
}

export interface PaSpeechBeat {
  readonly text: string;
  readonly pauseBeforeMs: number;
  readonly rateOffset: number;
  readonly pitchOffset: number;
}

export type PaSpeechAction = 'play' | 'interrupt' | 'skip';

const PA_PRE_SPEECH_DELAY_MS = 320;
const PA_START_STALL_MS = 1600;
const PA_ELLIPSIS_PAUSE_MS = 420;
const PA_SENTENCE_PAUSE_MS = 320;
const PA_CODA_PAUSE_MS = 360;
const PA_WATCHDOG_MIN_MS = 4500;
const PA_WATCHDOG_MAX_MS = 14000;
const PA_WATCHDOG_EXTRA_MS = 400;
const PA_MANIFEST_URL = './assets/pa/manifest.json';
const PA_CLIPS_BASE_URL = './assets/pa/';

const ACRONYM_REPLACEMENTS: readonly [RegExp, string][] = [
  [/\bNVRAM\b/g, 'N V ram'],
  [/\bRAM\b/g, 'ram'],
  [/\bMEAL\b/g, 'meal'],
  [/\bOOS\b/g, 'out of service'],
  [/\bRNG\b/g, 'R N G'],
  [/\bPSU\b/g, 'P S U'],
  [/\bBV\b/g, 'bill validator'],
  [/\bCMOS\b/g, 'C-moss'],
  [/\bVIP\b/g, 'V I P'],
  [/\bSAS\b/g, 'S A S'],
  [/\bICB\b/g, 'I C B'],
];

const NOVELTY_VOICE_RE =
  /espeak|festival|flite|whisper|zarvox|trinoids|boing|bubbles|cellos|deranged|hysterical|organ|bells|bad news|good news|albert|bahh|jester|superstar|wobble/i;
const PREMIUM_VOICE_RE = /natural|neural|online|enhanced|premium|studio/i;
const GOOD_VENDOR_RE =
  /google|microsoft|samantha|daniel|serena|oliver|martha|arthur|kate|karen|moira|aria|guy|sonia|ryan|libby|jenny/i;

export function normalizePaSpeechText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of ACRONYM_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  out = out
    .replace(/\.{3,}|…/g, ', ')
    .replace(/\s*\/\s*/g, ', ')
    .replace(/[—–]/g, ', ')
    .replace(/[()[\]]/g, ' ')
    .replace(/['"`]/g, '')
    .replace(/\s+,/g, ',')
    .replace(/,{2,}/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
  return out;
}

export function splitPaDeadpanBeats(text: string): PaSpeechBeat[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const hasEllipsis = /\.{3,}|…/.test(trimmed);
  let rawParts: string[];
  let defaultPauseMs: number;
  if (hasEllipsis) {
    rawParts = trimmed
      .split(/\s*(?:\.{3,}|…)\s*/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    defaultPauseMs = PA_ELLIPSIS_PAUSE_MS;
  } else {
    rawParts = trimmed
      .split(/(?<=[.!?])\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    defaultPauseMs = PA_SENTENCE_PAUSE_MS;
  }

  if (rawParts.length === 0) return [];
  if (rawParts.length > 3) {
    rawParts = [rawParts[0], rawParts[1], rawParts.slice(2).join(' ')];
  }

  const beats: PaSpeechBeat[] = [];
  for (let i = 0; i < rawParts.length; i += 1) {
    const normalized = normalizePaSpeechText(rawParts[i]);
    if (!normalized) continue;
    const idx = beats.length;
    if (idx === 0) {
      beats.push({ text: normalized, pauseBeforeMs: 0, rateOffset: 0, pitchOffset: 0 });
    } else if (idx === 1) {
      beats.push({
        text: normalized,
        pauseBeforeMs: defaultPauseMs,
        rateOffset: -0.04,
        pitchOffset: -0.05,
      });
    } else {
      beats.push({
        text: normalized,
        pauseBeforeMs: PA_CODA_PAUSE_MS,
        rateOffset: -0.06,
        pitchOffset: -0.06,
      });
    }
  }
  return beats;
}

function scorePaVoice(voice: PaVoiceCandidate): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = voice.name || '';
  let score = 0;

  if (lang === 'en-gb' || lang.startsWith('en-gb-')) score += 52;
  else if (lang === 'en-us' || lang.startsWith('en-us-')) score += 42;
  else if (lang.startsWith('en')) score += 25;
  else score -= 60;

  if (PREMIUM_VOICE_RE.test(name)) score += 30;
  if (GOOD_VENDOR_RE.test(name)) score += 22;
  if (/google uk english|uk english female|uk english male/i.test(name)) score += 12;
  else if (/us english/i.test(name)) score += 8;
  if (/google/i.test(name)) score += 8;
  if (/microsoft/i.test(name)) score += 6;
  if (NOVELTY_VOICE_RE.test(name)) score -= 50;
  if (/compact|robot/i.test(name)) score -= 20;
  if (voice.localService === true) score += 2;

  return score;
}

export function pickBestPaVoice<T extends PaVoiceCandidate>(
  voices: readonly T[],
  preferredUri?: string,
): T | null {
  if (voices.length === 0) return null;
  if (preferredUri && preferredUri.length > 0) {
    const exact = voices.find((v) => v.voiceURI === preferredUri);
    if (exact) return exact;
  }

  let best = voices[0];
  let bestScore = scorePaVoice(best);
  for (let i = 1; i < voices.length; i += 1) {
    const candidate = voices[i];
    const score = scorePaVoice(candidate);
    if (score > bestScore || (score === bestScore && candidate.name.localeCompare(best.name) < 0)) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

export function pickFallbackLocalVoice<T extends PaVoiceCandidate>(
  voices: readonly T[],
  excludeUri?: string,
): T | null {
  const localPool = voices.filter(
    (v) => v.localService === true && (!excludeUri || v.voiceURI !== excludeUri),
  );
  return pickBestPaVoice(localPool, '');
}

export function resolvePaSpeechAction(
  activePriority: PaPriority | null,
  incomingPriority: PaPriority,
): PaSpeechAction {
  if (activePriority === null) return 'play';
  if (activePriority === 'low' && incomingPriority === 'high') return 'interrupt';
  return 'skip';
}

export function computePaWatchdogMs(text: string, rate: number): number {
  const safeRate = Number.isFinite(rate) ? Math.max(0.75, Math.min(1.25, rate)) : 0.93;
  const beats = splitPaDeadpanBeats(text);
  const pauseOverheadMs = beats.length > 1 ? (beats.length - 1) * 400 : 0;
  const raw = (text.length * 75) / safeRate + 3000 + pauseOverheadMs;
  return Math.round(Math.max(PA_WATCHDOG_MIN_MS, Math.min(PA_WATCHDOG_MAX_MS, raw)));
}

let initialized = false;
let speechPrimed = false;
let playbackToken = 0;
let activeLineId: string | null = null;
let activeOnEnd: (() => void) | null = null;
let activeTurnDone: (() => void) | null = null;
let activeOnError: ((reason: string) => void) | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let lastErrorReason: string | null = null;
let delayTimer: number | null = null;
let beatTimer: number | null = null;
let startTimer: number | null = null;
let watchdogTimer: number | null = null;
let activeClipStop: (() => void) | null = null;
let clipManifest: Record<string, string> = {};
let manifestFetchStarted = false;
let unsubscribeInterrupt: (() => void) | null = null;

const voiceListeners = new Set<() => void>();
const speakingListeners = new Set<(speaking: boolean, lineId: string | null) => void>();

function notifyVoicesChanged(): void {
  for (const cb of voiceListeners) {
    try {
      cb();
    } catch {
      // Ignore listener errors.
    }
  }
}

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
  if (beatTimer !== null) {
    clearTimeout(beatTimer);
    beatTimer = null;
  }
  if (startTimer !== null) {
    clearTimeout(startTimer);
    startTimer = null;
  }
  if (watchdogTimer !== null) {
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
}

export function getLastPaVoiceError(): string | null {
  return lastErrorReason;
}

function primeSpeechSynthesis(): void {
  if (!isPaVoiceSupported()) return;
  try {
    const synth = window.speechSynthesis;
    synth.getVoices();
    if (synth.paused) {
      synth.resume();
    }
    if (!speechPrimed && !synth.speaking && !synth.pending) {
      speechPrimed = true;
      const warm = new SpeechSynthesisUtterance(' ');
      warm.volume = 0;
      warm.rate = 1;
      warm.pitch = 1;
      synth.speak(warm);
    }
  } catch {
    // Ignore priming failures in restricted contexts.
  }
}

export function isPaVoiceSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function getAvailablePaVoices(): SpeechSynthesisVoice[] {
  if (!isPaVoiceSupported()) return [];
  try {
    const all = window.speechSynthesis.getVoices();
    const english = all.filter((v) => (v.lang || '').toLowerCase().startsWith('en'));
    const pool = english.length > 0 ? english : all;
    return [...pool].sort((a, b) => {
      const diff = scorePaVoice(b) - scorePaVoice(a);
      return diff !== 0 ? diff : a.name.localeCompare(b.name);
    });
  } catch {
    return [];
  }
}

export function onVoicesChanged(cb: () => void): () => void {
  voiceListeners.add(cb);
  return () => {
    voiceListeners.delete(cb);
  };
}

export function onPaSpeakingChange(cb: (speaking: boolean, lineId: string | null) => void): () => void {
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
        if (typeof val === 'string' && val.trim().length > 0 && !val.includes('..') && !val.startsWith('/')) {
          sanitized[key] = val.trim();
        }
      }
      clipManifest = sanitized;
    })
    .catch(() => {
      clipManifest = {};
    });
}

function cancelNativeSpeech(): void {
  if (!isPaVoiceSupported()) return;
  try {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) {
      synth.cancel();
    }
  } catch {
    // Ignore cancel errors in restricted contexts.
  }
}

function clearActiveUtterance(): void {
  const utt = activeUtterance;
  activeUtterance = null;
  if (utt) {
    utt.onstart = null;
    utt.onend = null;
    utt.onerror = null;
  }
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
  clearActiveUtterance();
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
  clearActiveUtterance();
  cancelNativeSpeech();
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
  const handlePrimeGesture = (): void => {
    primeSpeechSynthesis();
  };
  window.addEventListener('pointerdown', handlePrimeGesture, { capture: true, passive: true });
  window.addEventListener('click', handlePrimeGesture, { capture: true, passive: true });
  window.addEventListener('keydown', handlePrimeGesture, { capture: true, passive: true });
  if (isPaVoiceSupported()) {
    try {
      window.speechSynthesis.addEventListener('voiceschanged', notifyVoicesChanged);
    } catch {
      // Some older browsers only expose onvoiceschanged.
      window.speechSynthesis.onvoiceschanged = notifyVoicesChanged;
    }
  }
  const handleExit = (): void => {
    stopPaSpeech();
  };
  window.addEventListener('pagehide', handleExit);
  window.addEventListener('beforeunload', handleExit);
  loadClipManifest();
}

function speakWithTts(line: PaVoiceLine, token: number, isFallback = false, excludeUri?: string): void {
  if (token !== playbackToken) return;
  if (!isPaVoiceSupported()) {
    finalizePlayback(token, false, 'Browser TTS unavailable');
    return;
  }
  const beats = splitPaDeadpanBeats(line.text);
  if (beats.length === 0) {
    finalizePlayback(token, true);
    return;
  }

  const prefs = getAudioPrefs();
  const synth = window.speechSynthesis;
  const voices = getAvailablePaVoices();
  const voice = isFallback
    ? pickFallbackLocalVoice(voices, excludeUri)
    : pickBestPaVoice(voices, prefs.paVoiceUri);

  let fallbackTriggered = false;
  const attemptFallback = (reason: string): void => {
    if (token !== playbackToken || fallbackTriggered) return;
    if (isFallback) {
      finalizePlayback(token, false, reason);
      return;
    }
    fallbackTriggered = true;
    if (beatTimer !== null) {
      clearTimeout(beatTimer);
      beatTimer = null;
    }
    if (startTimer !== null) {
      clearTimeout(startTimer);
      startTimer = null;
    }
    clearActiveUtterance();
    cancelNativeSpeech();
    speakWithTts(line, token, true, voice?.voiceURI);
  };

  const playBeat = (beatIndex: number): void => {
    if (token !== playbackToken || fallbackTriggered) return;
    const latestPrefs = getAudioPrefs();
    if (
      isAudioSuppressed() ||
      latestPrefs.muted ||
      !latestPrefs.paEnabled ||
      !latestPrefs.paVoiceEnabled
    ) {
      finalizePlayback(token, false);
      return;
    }
    const beat = beats[beatIndex];
    try {
      if (synth.paused) {
        synth.resume();
      }
      const utterance = new SpeechSynthesisUtterance(beat.text);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = 'en-US';
      }
      utterance.volume = Math.max(0, Math.min(1, latestPrefs.paVolume));
      utterance.rate = Math.max(0.75, Math.min(1.25, latestPrefs.paRate + beat.rateOffset));
      utterance.pitch = Math.max(0.75, Math.min(1.25, latestPrefs.paPitch + beat.pitchOffset));

      let speechStarted = false;
      utterance.onstart = () => {
        if (token !== playbackToken) return;
        speechStarted = true;
        lastErrorReason = null;
        if (startTimer !== null) {
          clearTimeout(startTimer);
          startTimer = null;
        }
      };
      utterance.onend = () => {
        if (token !== playbackToken || fallbackTriggered) return;
        clearActiveUtterance();
        const nextIdx = beatIndex + 1;
        if (nextIdx >= beats.length) {
          finalizePlayback(token, true);
          return;
        }
        const pauseMs = beats[nextIdx].pauseBeforeMs;
        beatTimer = setTimeout(() => {
          beatTimer = null;
          playBeat(nextIdx);
        }, pauseMs) as unknown as number;
      };
      utterance.onerror = (ev) => {
        if (token !== playbackToken || fallbackTriggered) return;
        const errName = ev?.error || 'synthesis-failed';
        if (errName === 'canceled' || errName === 'interrupted') {
          finalizePlayback(token, false);
          return;
        }
        if (beatIndex === 0) {
          attemptFallback(`TTS error: ${errName}`);
        } else {
          finalizePlayback(token, false, `TTS error: ${errName}`);
        }
      };

      activeUtterance = utterance;
      if (beatIndex === 0) {
        if (startTimer !== null) {
          clearTimeout(startTimer);
        }
        startTimer = setTimeout(() => {
          startTimer = null;
          if (token !== playbackToken || speechStarted || fallbackTriggered) return;
          attemptFallback('TTS voice timed out before starting');
        }, PA_START_STALL_MS) as unknown as number;
      }

      synth.speak(utterance);
    } catch {
      finalizePlayback(token, false, 'Speech synthesis threw an error');
    }
  };

  playBeat(0);
}

function playClipOrFallback(line: PaVoiceLine, clipFile: string, token: number): void {
  if (typeof fetch !== 'function') {
    speakWithTts(line, token);
    return;
  }
  fetch(`${PA_CLIPS_BASE_URL}${clipFile}`)
    .then(async (res) => {
      if (!res.ok) throw new Error('clip_missing');
      return res.arrayBuffer();
    })
    .then(async (buf) => {
      if (token !== playbackToken) return;
      const handle = await playPaClipBuffer(buf);
      if (!handle) {
        speakWithTts(line, token);
        return;
      }
      if (token !== playbackToken) {
        handle.stop();
        return;
      }
      activeClipStop = handle.stop;
      handle.ended.then(
        () => finalizePlayback(token, true),
        () => finalizePlayback(token, false),
      );
    })
    .catch(() => {
      if (token !== playbackToken) return;
      speakWithTts(line, token);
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
    primeSpeechSynthesis();
  }

  const clipFile = clipManifest[line.id];
  if (!clipFile && !isPaVoiceSupported()) {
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
        if (!latestClip && !isPaVoiceSupported()) {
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

        const watchdogMs = computePaWatchdogMs(line.text, latestPrefs.paRate) + PA_WATCHDOG_EXTRA_MS;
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
          if (latestClip) {
            playClipOrFallback(line, latestClip, token);
          } else {
            speakWithTts(line, token);
          }
        }, PA_PRE_SPEECH_DELAY_MS) as unknown as number;
      }),
  });

  return true;
}
