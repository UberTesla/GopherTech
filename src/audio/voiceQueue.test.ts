import { describe, expect, it } from 'vitest';
import {
  cancelVoiceChannel,
  clearVoiceQueue,
  enqueueVoiceTurn,
  getVoiceQueueState,
} from './voiceQueue';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('shared single-channel PA/Radio voiceQueue', () => {
  it('serializes PA and radio calls strictly 1 voice at a time', async () => {
    clearVoiceQueue();
    const events: string[] = [];
    let activeNow = 0;
    let maxConcurrent = 0;

    const p1 = enqueueVoiceTurn({
      channel: 'pa',
      priority: 'low',
      run: async () => {
        activeNow += 1;
        maxConcurrent = Math.max(maxConcurrent, activeNow);
        events.push('pa-start');
        await wait(20);
        events.push('pa-end');
        activeNow -= 1;
      },
    });
    const p2 = enqueueVoiceTurn({
      channel: 'radio',
      priority: 'low',
      run: async () => {
        activeNow += 1;
        maxConcurrent = Math.max(maxConcurrent, activeNow);
        events.push('radio-start');
        await wait(20);
        events.push('radio-end');
        activeNow -= 1;
      },
    });

    await Promise.all([p1, p2]);
    expect(maxConcurrent).toBe(1);
    expect(events).toEqual(['pa-start', 'pa-end', 'radio-start', 'radio-end']);
    expect(getVoiceQueueState().activeChannel).toBeNull();
  });

  it('allows high-priority PA to preempt low-priority PA, while force interrupts any active turn', async () => {
    clearVoiceQueue();
    const events: string[] = [];

    const lowPa = enqueueVoiceTurn({
      channel: 'pa',
      priority: 'low',
      onCancel: () => events.push('low-cancelled'),
      run: async (sig) => {
        events.push('low-start');
        await wait(40);
        if (!sig.cancelled) events.push('low-end');
      },
    });
    await wait(5);

    const highPa = enqueueVoiceTurn({
      channel: 'pa',
      priority: 'high',
      run: async () => {
        events.push('high-start');
        await wait(10);
        events.push('high-end');
      },
    });
    await Promise.all([lowPa, highPa]);
    expect(events).toContain('low-cancelled');
    expect(events).not.toContain('low-end');
    expect(events).toContain('high-start');

    const radioEvents: string[] = [];
    const activeRadio = enqueueVoiceTurn({
      channel: 'radio',
      priority: 'low',
      onCancel: () => radioEvents.push('radio-cancelled'),
      run: async (sig) => {
        radioEvents.push('radio-start');
        await wait(40);
        if (!sig.cancelled) radioEvents.push('radio-end');
      },
    });
    await wait(5);
    const forced = enqueueVoiceTurn({
      channel: 'pa',
      priority: 'high',
      force: true,
      run: async () => {
        radioEvents.push('forced-start');
      },
    });
    await Promise.all([activeRadio, forced]);
    expect(radioEvents).toContain('radio-cancelled');
    expect(radioEvents).toContain('forced-start');
  });

  it('skips irrelevant queued turns and supports channel cancellation', async () => {
    clearVoiceQueue();
    const events: string[] = [];

    const first = enqueueVoiceTurn({
      channel: 'pa',
      priority: 'low',
      run: async () => {
        events.push('first');
        await wait(25);
      },
    });
    const staleRadio = enqueueVoiceTurn({
      channel: 'radio',
      priority: 'low',
      isStillRelevant: () => false,
      run: async () => {
        events.push('stale');
      },
    });
    const cancelledRadio = enqueueVoiceTurn({
      channel: 'radio',
      priority: 'low',
      onCancel: () => events.push('cancelled'),
      run: async () => {
        events.push('should-not-run');
      },
    });

    cancelVoiceChannel('radio');
    await Promise.all([first, staleRadio, cancelledRadio]);
    expect(events).toContain('first');
    expect(events).not.toContain('stale');
    expect(events).not.toContain('should-not-run');
  });
});
