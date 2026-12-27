import { describe, expect, it } from 'vitest';
import {
  computePaWatchdogMs,
  hasPaClip,
  initPaVoice,
  isPaSpeaking,
  resolvePaSpeechAction,
  speakPaLine,
  stopPaSpeech,
} from './paVoice';

describe('recorded PA voice player & headless safety', () => {
  it('resolves speech contention rules without queuing stale backlogs', () => {
    expect(resolvePaSpeechAction(null, 'low')).toBe('play');
    expect(resolvePaSpeechAction(null, 'high')).toBe('play');
    expect(resolvePaSpeechAction('low', 'high')).toBe('interrupt');
    expect(resolvePaSpeechAction('low', 'low')).toBe('skip');
    expect(resolvePaSpeechAction('high', 'low')).toBe('skip');
    expect(resolvePaSpeechAction('high', 'high')).toBe('skip');
  });

  it('computes watchdog durations scaled by length/rate and clamped to [4500, 14000]', () => {
    expect(computePaWatchdogMs('Hi')).toBe(4500);
    expect(computePaWatchdogMs('x'.repeat(500), 0.75)).toBe(14000);
    const slow = computePaWatchdogMs('Please keep coffee cups off the drop buckets.', 0.8);
    const fast = computePaWatchdogMs('Please keep coffee cups off the drop buckets.', 1.2);
    expect(slow).toBeGreaterThan(fast);
    expect(slow).toBeGreaterThanOrEqual(4500);
    expect(slow).toBeLessThanOrEqual(14000);
  });

  it('no-ops cleanly in headless Node/Vitest when no recorded clip manifest is loaded', () => {
    expect(() => initPaVoice()).not.toThrow();
    expect(hasPaClip('amb-01')).toBe(false);
    expect(
      speakPaLine({ id: 'amb-01', text: 'Test line.', priority: 'high' }, { force: true }),
    ).toBe(false);
    expect(isPaSpeaking()).toBe(false);
    expect(() => stopPaSpeech()).not.toThrow();
  });
});
