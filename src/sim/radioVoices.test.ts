import { describe, expect, it } from 'vitest';
import {
  RADIO_VOICE_PRIORITY,
  getRadioVoiceGender,
  pickNextRadioVoice,
  pickStandbyRadioVoices,
  syncStaffRadioVoices,
} from './radioVoices';
import type { StaffVoiceRecord } from './radioVoices';

describe('radioVoices priority assignment & legacy compatibility', () => {
  it('exports the exact 27-voice Kokoro priority order with am_adam last and no am_santa', () => {
    expect(RADIO_VOICE_PRIORITY.length).toBe(27);
    expect(new Set(RADIO_VOICE_PRIORITY).size).toBe(27);
    expect(RADIO_VOICE_PRIORITY).not.toContain('am_santa');
    expect(RADIO_VOICE_PRIORITY.slice(0, 5)).toEqual([
      'af_heart',
      'am_michael',
      'af_bella',
      'am_fenrir',
      'bf_emma',
    ]);
    expect(RADIO_VOICE_PRIORITY[RADIO_VOICE_PRIORITY.length - 1]).toBe('am_adam');
  });

  it('assigns all 27 voices strictly in priority order when All-27 is disabled', () => {
    const assigned: string[] = [];
    for (let i = 0; i < 27; i += 1) {
      const next = pickNextRadioVoice({
        assignedVoices: assigned,
        useAllVoices: false,
      });
      assigned.push(next);
    }
    expect(assigned).toEqual([...RADIO_VOICE_PRIORITY]);
    expect(assigned[26]).toBe('am_adam');

    // Skips reserved voices when choosing next priority voice.
    expect(
      pickNextRadioVoice({
        assignedVoices: ['af_heart'],
        reservedVoices: ['am_michael', 'af_bella'],
        useAllVoices: false,
      }),
    ).toBe('am_fenrir');
  });

  it('respects optional gender filtering in priority order and falls back when exhausted', () => {
    const femaleOrder = RADIO_VOICE_PRIORITY.filter((v) => getRadioVoiceGender(v) === 'female');
    const maleOrder = RADIO_VOICE_PRIORITY.filter((v) => getRadioVoiceGender(v) === 'male');

    const pickedFemales: string[] = [];
    for (let i = 0; i < femaleOrder.length; i += 1) {
      pickedFemales.push(
        pickNextRadioVoice({
          assignedVoices: pickedFemales,
          gender: 'female',
          useAllVoices: false,
        }),
      );
    }
    expect(pickedFemales).toEqual(femaleOrder);

    // Female bucket exhausted -> falls back to highest-priority unassigned male voice.
    expect(
      pickNextRadioVoice({
        assignedVoices: pickedFemales,
        gender: 'female',
        useAllVoices: false,
      }),
    ).toBe(maleOrder[0]);
  });

  it('picks the next 2 highest-priority unassigned voices for standby warming', () => {
    expect(pickStandbyRadioVoices(RADIO_VOICE_PRIORITY.slice(0, 4), 2, false)).toEqual([
      'bf_emma',
      'am_puck',
    ]);
    expect(pickStandbyRadioVoices(['am_adam', 'af_heart'], 2, false)).toEqual([
      'am_michael',
      'af_bella',
    ]);
    expect(pickStandbyRadioVoices(RADIO_VOICE_PRIORITY.slice(0, 26), 2, false)).toEqual([
      'am_adam',
    ]);
    expect(pickStandbyRadioVoices(RADIO_VOICE_PRIORITY, 2, false)).toEqual([]);
    expect(pickStandbyRadioVoices(['af_heart'], 2, true)).toEqual([]);
  });

  it('handles >27 staff overflow by choosing the least-used voice with priority tie-breaking', () => {
    const allOnce = [...RADIO_VOICE_PRIORITY];
    expect(pickNextRadioVoice({ assignedVoices: allOnce, useAllVoices: false })).toBe('af_heart');
    expect(
      pickNextRadioVoice({ assignedVoices: [...allOnce, 'af_heart'], useAllVoices: false }),
    ).toBe('am_michael');

    // Every voice except bf_emma used twice; bf_emma used once -> picks bf_emma.
    const uneven = [...RADIO_VOICE_PRIORITY, ...RADIO_VOICE_PRIORITY.filter((v) => v !== 'bf_emma')];
    expect(pickNextRadioVoice({ assignedVoices: uneven, useAllVoices: false })).toBe('bf_emma');
  });

  it('preserves valid legacy saved voice bindings and replaces only missing or invalid IDs', () => {
    expect(
      pickNextRadioVoice({
        assignedVoices: [],
        existingVoiceId: 'am_adam',
        useAllVoices: false,
      }),
    ).toBe('am_adam');

    const staff: StaffVoiceRecord[] = [
      { id: 'legacy-1', radioVoiceId: 'am_adam' },
      { id: 'legacy-2', radioVoiceId: 'bf_lily' },
      { id: 'invalid-1', radioVoiceId: 'am_santa' },
      { id: 'new-1' },
      { id: 'new-2' },
    ];
    const map = syncStaffRadioVoices(staff, { useAllVoices: false });

    expect(staff[0].radioVoiceId).toBe('am_adam');
    expect(staff[1].radioVoiceId).toBe('bf_lily');
    expect(staff[2].radioVoiceId).toBe('af_heart');
    expect(staff[3].radioVoiceId).toBe('am_michael');
    expect(staff[4].radioVoiceId).toBe('af_bella');
    expect(map.get('legacy-1')).toBe('am_adam');
    expect(map.get('legacy-2')).toBe('bf_lily');
    expect(map.get('new-1')).toBe('am_michael');
  });

  it('keeps full-pool selection across all 27 voices when Debug All-27 is enabled', () => {
    expect(pickNextRadioVoice({ assignedVoices: [], useAllVoices: true, rng: () => 0 })).toBe(
      RADIO_VOICE_PRIORITY[0],
    );
    expect(pickNextRadioVoice({ assignedVoices: [], useAllVoices: true, rng: () => 0.5 })).toBe(
      RADIO_VOICE_PRIORITY[13],
    );
    expect(pickNextRadioVoice({ assignedVoices: [], useAllVoices: true, rng: () => 0.99 })).toBe(
      'am_adam',
    );
  });
});
