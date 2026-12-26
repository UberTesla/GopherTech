import { describe, expect, it } from 'vitest';
import {
  GRAPHICS_PRESETS,
  applyGraphicsPreset,
  classifySimEventPriority,
  computeEffectiveDpr,
  detectDefaultGraphicsConfig,
  sanitizeGraphicsConfig,
  shouldShowPopup,
  updateGraphicsSetting,
} from './graphicsSettings';

describe('graphicsSettings', () => {
  it('defines all 4 named presets with expected defaults', () => {
    expect(GRAPHICS_PRESETS.minimal).toEqual({
      preset: 'minimal',
      spriteMode: 'minimal',
      carpetPattern: false,
      roomProps: false,
      shadows: false,
      glowsAndBeacons: 'static',
      characterBob: false,
      floatingPopups: 'off',
      hudEffects: false,
      resolutionCap: 1,
      fpsCap: 30,
      reducedMotion: false,
      showFps: false,
    });
    expect(GRAPHICS_PRESETS.low).toEqual({
      preset: 'low',
      spriteMode: 'sprites',
      carpetPattern: false,
      roomProps: false,
      shadows: false,
      glowsAndBeacons: 'static',
      characterBob: false,
      floatingPopups: 'important',
      hudEffects: false,
      resolutionCap: 1,
      fpsCap: 60,
      reducedMotion: false,
      showFps: false,
    });
    expect(GRAPHICS_PRESETS.medium).toEqual({
      preset: 'medium',
      spriteMode: 'sprites',
      carpetPattern: true,
      roomProps: true,
      shadows: true,
      glowsAndBeacons: 'animated',
      characterBob: false,
      floatingPopups: 'important',
      hudEffects: false,
      resolutionCap: 1.5,
      fpsCap: 'auto',
      reducedMotion: false,
      showFps: false,
    });
    expect(GRAPHICS_PRESETS.high).toEqual({
      preset: 'high',
      spriteMode: 'sprites',
      carpetPattern: true,
      roomProps: true,
      shadows: true,
      glowsAndBeacons: 'animated',
      characterBob: true,
      floatingPopups: 'all',
      hudEffects: true,
      resolutionCap: 2,
      fpsCap: 'auto',
      reducedMotion: false,
      showFps: false,
    });
  });

  it('preserves showFps and reducedMotion overrides when applying a preset', () => {
    const cfg = applyGraphicsPreset('low', { showFps: true, reducedMotion: true });
    expect(cfg.preset).toBe('low');
    expect(cfg.showFps).toBe(true);
    expect(cfg.reducedMotion).toBe(true);
    expect(cfg.fpsCap).toBe(60);
  });

  it('switches to custom on divergence, snaps back on revert, and keeps showFps independent', () => {
    const base = applyGraphicsPreset('medium');
    expect(base.preset).toBe('medium');

    const withFps = updateGraphicsSetting(base, 'showFps', true);
    expect(withFps.preset).toBe('medium');
    expect(withFps.showFps).toBe(true);

    const diverged = updateGraphicsSetting(withFps, 'shadows', false);
    expect(diverged.preset).toBe('custom');
    expect(diverged.showFps).toBe(true);

    const customWithFpsOff = updateGraphicsSetting(diverged, 'showFps', false);
    expect(customWithFpsOff.preset).toBe('custom');

    const reverted = updateGraphicsSetting(customWithFpsOff, 'shadows', true);
    expect(reverted.preset).toBe('medium');

    // Stepped transition from medium -> high by matching all diverging fields
    let upgraded = updateGraphicsSetting(base, 'characterBob', true);
    upgraded = updateGraphicsSetting(upgraded, 'floatingPopups', 'all');
    upgraded = updateGraphicsSetting(upgraded, 'hudEffects', true);
    upgraded = updateGraphicsSetting(upgraded, 'resolutionCap', 2);
    expect(upgraded.preset).toBe('high');
  });

  it('detectDefaultGraphicsConfig respects prefersReducedMotion and device constraints', () => {
    const desktop = detectDefaultGraphicsConfig({ hardwareConcurrency: 8, isCoarsePointer: false });
    expect(desktop.preset).toBe('high');
    expect(desktop.reducedMotion).toBe(false);

    const reduced = detectDefaultGraphicsConfig({
      prefersReducedMotion: true,
      hardwareConcurrency: 8,
      isCoarsePointer: false,
    });
    expect(reduced.preset).toBe('high');
    expect(reduced.reducedMotion).toBe(true);

    const coarse = detectDefaultGraphicsConfig({ isCoarsePointer: true, hardwareConcurrency: 6 });
    expect(coarse.preset).toBe('medium');

    const constrainedMobile = detectDefaultGraphicsConfig({ isCoarsePointer: true, hardwareConcurrency: 4 });
    expect(constrainedMobile.preset).toBe('low');

    const weakDesktop = detectDefaultGraphicsConfig({ isCoarsePointer: false, hardwareConcurrency: 2 });
    expect(weakDesktop.preset).toBe('low');
  });

  it('sanitizeGraphicsConfig recovers safely from missing, partial, invalid, or corrupted input', () => {
    const fallback = applyGraphicsPreset('medium');

    expect(sanitizeGraphicsConfig(null, fallback)).toEqual(fallback);
    expect(sanitizeGraphicsConfig(undefined, fallback)).toEqual(fallback);
    expect(sanitizeGraphicsConfig('{not valid json', fallback)).toEqual(fallback);
    expect(sanitizeGraphicsConfig([1, 2, 3], fallback)).toEqual(fallback);

    const partial = sanitizeGraphicsConfig(
      JSON.stringify({
        preset: 'high', // stale/untrusted preset label
        resolutionCap: 0.75,
        showFps: true,
        shadows: 'invalid',
        fpsCap: 144,
      }),
      fallback,
    );
    expect(partial.resolutionCap).toBe(0.75);
    expect(partial.showFps).toBe(true);
    expect(partial.shadows).toBe(fallback.shadows);
    expect(partial.fpsCap).toBe(fallback.fpsCap);
    expect(partial.preset).toBe('custom');

    const exactHigh = sanitizeGraphicsConfig(
      { ...GRAPHICS_PRESETS.high, preset: 'custom' },
      fallback,
    );
    expect(exactHigh.preset).toBe('high');
  });

  it('computeEffectiveDpr clamps safely into [0.75, 2] including sub-scaling', () => {
    expect(computeEffectiveDpr({ resolutionCap: 0.75 }, 2)).toBe(0.75);
    expect(computeEffectiveDpr({ resolutionCap: 0.75 }, 1)).toBe(0.75);
    expect(computeEffectiveDpr({ resolutionCap: 1 }, 3)).toBe(1);
    expect(computeEffectiveDpr({ resolutionCap: 1.5 }, 2)).toBe(1.5);
    expect(computeEffectiveDpr({ resolutionCap: 2 }, 3)).toBe(2);
    expect(computeEffectiveDpr({ resolutionCap: 2 }, 0.5)).toBe(0.75);
    expect(computeEffectiveDpr({ resolutionCap: 1.5 }, Number.NaN)).toBe(1);
  });

  it('gates routine vs important popups cleanly across off, important, and all', () => {
    expect(shouldShowPopup({ floatingPopups: 'off' }, 'routine')).toBe(false);
    expect(shouldShowPopup({ floatingPopups: 'off' }, 'important')).toBe(false);

    expect(shouldShowPopup({ floatingPopups: 'important' }, 'routine')).toBe(false);
    expect(shouldShowPopup({ floatingPopups: 'important' }, 'important')).toBe(true);

    expect(shouldShowPopup({ floatingPopups: 'all' }, 'routine')).toBe(true);
    expect(shouldShowPopup({ floatingPopups: 'all' }, 'important')).toBe(true);

    expect(classifySimEventPriority('cash', '+$40')).toBe('routine');
    expect(classifySimEventPriority('repair', 'COIN TEST OK')).toBe('routine');
    expect(classifySimEventPriority('repair', 'COMP: DRINK')).toBe('routine');
    expect(classifySimEventPriority('cash', 'JACKPOT! $1,250')).toBe('important');
    expect(classifySimEventPriority('error', 'COIN TEST FAIL!')).toBe('important');
    expect(classifySimEventPriority('warn', 'GAMING ON-SITE')).toBe('important');
    expect(classifySimEventPriority('error', 'NEEDS PAYOUT')).toBe('important');
  });
});
