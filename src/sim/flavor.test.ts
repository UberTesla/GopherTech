import { describe, expect, it } from 'vitest';
import {
  MICRO_BARKS,
  PA_CATEGORIES,
  PA_LINES,
  PA_TUNING,
  emitPaLine,
  pickPaLine,
} from './flavor';
import { createDefaultWorld } from './worldSetup';

describe('flavor PA catalog & queue', () => {
  it('contains 20-24+ unique IDs covering all 7 categories and all micro-bark groups', () => {
    expect(PA_LINES.length).toBeGreaterThanOrEqual(20);
    expect(PA_LINES.length).toBeLessThanOrEqual(26);
    const ids = PA_LINES.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const cat of PA_CATEGORIES) {
      expect(PA_LINES.some((l) => l.category === cat)).toBe(true);
    }
    for (const barkCat of ['tilt', 'jackpot', 'clutch', 'shady', 'hot', 'calm'] as const) {
      expect(MICRO_BARKS[barkCat].length).toBeGreaterThan(0);
    }
  });

  it('avoids repeating the last 6 emitted IDs and falls back gracefully when exhausted', () => {
    const winLines = PA_LINES.filter((l) => l.category === 'win');
    const recent = winLines.slice(0, winLines.length - 1).map((l) => l.id);
    const picked = pickPaLine('win', recent, () => 0);
    expect(recent).not.toContain(picked.id);

    const exhausted = pickPaLine(
      'win',
      winLines.map((l) => l.id),
      () => 0,
    );
    expect(winLines.some((l) => l.id === exhausted.id)).toBe(true);
  });

  it('enforces global and per-category cooldowns unless forced', () => {
    const state = createDefaultWorld();
    const first = emitPaLine(state, 'ambient', { priority: 'low', nowSec: 100, rng: () => 0 });
    expect(first).not.toBeNull();

    // Blocked by low global cooldown (18s)
    expect(emitPaLine(state, 'shift', { priority: 'low', nowSec: 110, rng: () => 0 })).toBeNull();

    // High priority allowed after high cooldown (6s) on a different category
    const high = emitPaLine(state, 'chaos', { priority: 'high', nowSec: 107, rng: () => 0 });
    expect(high).not.toBeNull();
    expect(high?.category).toBe('chaos');

    // Same category blocked by per-category cooldown (40s) even for high priority
    expect(
      emitPaLine(state, 'chaos', {
        priority: 'high',
        nowSec: 107 + PA_TUNING.categoryCooldownSec - 5,
        rng: () => 0,
      }),
    ).toBeNull();

    // Allowed after category cooldown expires
    expect(
      emitPaLine(state, 'chaos', {
        priority: 'high',
        nowSec: 107 + PA_TUNING.categoryCooldownSec + 1,
        rng: () => 0,
      }),
    ).not.toBeNull();

    // Force bypasses cooldowns
    expect(
      emitPaLine(state, 'chaos', {
        priority: 'high',
        nowSec: 107 + PA_TUNING.categoryCooldownSec + 2,
        force: true,
        rng: () => 0,
      }),
    ).not.toBeNull();
  });
});
