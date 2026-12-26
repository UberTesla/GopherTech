import { describe, expect, it } from 'vitest';
import {
  computePaWatchdogMs,
  getAvailablePaVoices,
  initPaVoice,
  isPaSpeaking,
  isPaVoiceSupported,
  normalizePaSpeechText,
  pickBestPaVoice,
  pickFallbackLocalVoice,
  resolvePaSpeechAction,
  speakPaLine,
  splitPaDeadpanBeats,
  stopPaSpeech,
} from './paVoice';
import type { PaVoiceCandidate } from './paVoice';

describe('paVoice pure helpers & headless safety', () => {
  it('expands casino/tech acronyms with word boundaries without corrupting normal words', () => {
    expect(
      normalizePaSpeechText('MEAL OOS RNG PSU BV CMOS VIP SAS ICB RAM NVRAM check'),
    ).toBe('meal out of service R N G P S U bill validator C-moss V I P S A S I C B ram N V ram check');

    // Word-boundary safety: substrings like VRAM, basis, ramp, mealtime stay intact
    expect(normalizePaSpeechText('VRAM basis ramp mealtime')).toBe('VRAM basis ramp mealtime');

    // Cleans slashes, dashes, brackets, ellipses, and collapses whitespace
    expect(normalizePaSpeechText('Door/BV —  (check [now])...   please')).toBe(
      'Door, bill validator, check now, please',
    );
  });

  it('splits deadpan beats on ellipses and sentences with downward rate/pitch offsets', () => {
    expect(splitPaDeadpanBeats('   ')).toEqual([]);

    // Single short sentence stays 1 beat
    expect(splitPaDeadpanBeats('Kindly check the BV.')).toEqual([
      { text: 'Kindly check the bill validator.', pauseBeforeMs: 0, rateOffset: 0, pitchOffset: 0 },
    ]);

    // Ellipsis split yields 2-3 timed comic beats with flatter punchline/coda
    const ellipsisBeats = splitPaDeadpanBeats(
      'Patrons are reminded not to kick the cabinets... it voids the warranty... Thank you.',
    );
    expect(ellipsisBeats).toHaveLength(3);
    expect(ellipsisBeats[0]).toEqual({
      text: 'Patrons are reminded not to kick the cabinets',
      pauseBeforeMs: 0,
      rateOffset: 0,
      pitchOffset: 0,
    });
    expect(ellipsisBeats[1].pauseBeforeMs).toBeGreaterThanOrEqual(400);
    expect(ellipsisBeats[1].rateOffset).toBeLessThan(0);
    expect(ellipsisBeats[1].pitchOffset).toBeLessThan(0);
    expect(ellipsisBeats[2].text).toBe('Thank you.');
    expect(ellipsisBeats[2].pitchOffset).toBeLessThan(ellipsisBeats[1].pitchOffset);

    // Multi-sentence fallback splits cleanly and caps at 3 beats
    const sentenceBeats = splitPaDeadpanBeats('First line. Second line. Third line. Fourth line.');
    expect(sentenceBeats).toHaveLength(3);
    expect(sentenceBeats[2].text).toBe('Third line. Fourth line.');
  });

  it('picks preferredUri exactly, scores quality English voices on auto, and returns null on empty', () => {
    const voices: readonly PaVoiceCandidate[] = [
      { voiceURI: 'espeak-en', name: 'eSpeak English', lang: 'en-US', localService: true },
      { voiceURI: 'ms-george', name: 'Microsoft George - English (United Kingdom)', lang: 'en-GB', localService: true },
      { voiceURI: 'google-uk-f', name: 'Google UK English Female', lang: 'en-GB', localService: false },
      { voiceURI: 'ms-aria-nat', name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', localService: false },
      { voiceURI: 'fr-amelie', name: 'Amelie', lang: 'fr-FR', localService: true },
    ];

    expect(pickBestPaVoice([], '')).toBeNull();
    expect(pickBestPaVoice(voices, 'espeak-en')?.voiceURI).toBe('espeak-en');
    // Missing preferredUri falls back to highest-scored English voice
    const autoPick = pickBestPaVoice(voices, 'missing-uri');
    expect(autoPick).not.toBeNull();
    expect(['ms-aria-nat', 'google-uk-f']).toContain(autoPick!.voiceURI);
    // Explicit comparison: crisp en-GB deadpan beats equivalent en-US voice on auto
    expect(
      pickBestPaVoice(
        [
          { voiceURI: 'us-nat', name: 'Microsoft Aria Online (Natural)', lang: 'en-US', localService: false },
          { voiceURI: 'gb-nat', name: 'Microsoft Sonia Online (Natural)', lang: 'en-GB', localService: false },
        ],
        '',
      )?.voiceURI,
    ).toBe('gb-nat');
    // Explicit comparison: natural en-US beats robotic eSpeak
    expect(
      pickBestPaVoice(
        [
          { voiceURI: 'espeak', name: 'eSpeak EN', lang: 'en-US', localService: true },
          { voiceURI: 'sam', name: 'Samantha', lang: 'en-US', localService: true },
        ],
        '',
      )?.voiceURI,
    ).toBe('sam');
  });

  it('picks local fallback voice skipping excluded failed URI and returns null when none are local', () => {
    const voices: readonly PaVoiceCandidate[] = [
      { voiceURI: 'remote-google', name: 'Google UK English Female', lang: 'en-GB', localService: false },
      { voiceURI: 'local-dan', name: 'Daniel', lang: 'en-GB', localService: true },
      { voiceURI: 'local-sam', name: 'Samantha', lang: 'en-US', localService: true },
    ];
    expect(pickFallbackLocalVoice(voices, 'remote-google')?.voiceURI).toBe('local-dan');
    expect(pickFallbackLocalVoice(voices, 'local-dan')?.voiceURI).toBe('local-sam');
    expect(pickFallbackLocalVoice([voices[0]], 'other')).toBeNull();
  });

  it('resolves speech contention rules without queuing stale backlogs', () => {
    expect(resolvePaSpeechAction(null, 'low')).toBe('play');
    expect(resolvePaSpeechAction(null, 'high')).toBe('play');
    expect(resolvePaSpeechAction('low', 'high')).toBe('interrupt');
    expect(resolvePaSpeechAction('low', 'low')).toBe('skip');
    expect(resolvePaSpeechAction('high', 'low')).toBe('skip');
    expect(resolvePaSpeechAction('high', 'high')).toBe('skip');
  });

  it('computes watchdog durations scaled by length/rate and clamped to [4500, 14000]', () => {
    expect(computePaWatchdogMs('Hi', 1.0)).toBe(4500);
    expect(computePaWatchdogMs('x'.repeat(500), 0.75)).toBe(14000);
    const slow = computePaWatchdogMs('Please keep coffee cups off the drop buckets.', 0.8);
    const fast = computePaWatchdogMs('Please keep coffee cups off the drop buckets.', 1.2);
    expect(slow).toBeGreaterThan(fast);
    expect(slow).toBeGreaterThanOrEqual(4500);
    expect(slow).toBeLessThanOrEqual(14000);
  });

  it('no-ops cleanly in headless Node/Vitest without window.speechSynthesis', () => {
    expect(isPaVoiceSupported()).toBe(false);
    expect(getAvailablePaVoices()).toEqual([]);
    expect(() => initPaVoice()).not.toThrow();
    expect(
      speakPaLine({ id: 'amb-01', text: 'Test line.', priority: 'high' }, { force: true }),
    ).toBe(false);
    expect(isPaSpeaking()).toBe(false);
    expect(() => stopPaSpeech()).not.toThrow();
  });
});
