import { computeBusGain, computeSpatialSfxAttenuation } from './audioBuses';
import type { SpatialSfxInput } from './audioBuses';
import {
  getAudioContext,
  getAudioPrefs,
  getSfxBusNode,
  isAudioSuppressed,
  isAudioUnlocked,
} from './sfx';

export type StepperSfxCue =
  | 'stepper_reel_spin'
  | 'stepper_reel_stop'
  | 'stepper_coin_bell'
  | 'stepper_attract_chime';

export interface StepperSfxOptions extends SpatialSfxInput {
  readonly reels?: number;
  readonly nowMs?: number;
}

export const STEPPER_SFX_CONFIG = {
  minPlayableGain: 0.01,
  cooldownsMs: {
    stepper_reel_spin: 1200,
    stepper_reel_stop: 120,
    stepper_coin_bell: 420,
    stepper_attract_chime: 4500,
  } as Readonly<Record<StepperSfxCue, number>>,
  reelTickCount: 5,
  reelTickIntervalSec: 0.065,
  reelStopSpacingSec: 0.14,
  reelDetentFreqHz: 185,
  reelClickFreqHz: 1120,
  bellPartialsHz: [1980, 3960, 5280] as readonly number[],
  bellStrikeCount: 3,
  bellStrikeSpacingSec: 0.11,
  attractNotesHz: [659.25, 880.0, 1046.5] as readonly number[],
} as const;

const lastPlayedMs = new Map<StepperSfxCue, number>();

function scheduleReelStopClick(
  ctx: AudioContext,
  destination: AudioNode,
  atTime: number,
  scale: number,
): void {
  // IGT S2000-style low mechanical detent thump + crisp solenoid clack
  const thump = ctx.createOscillator();
  const thumpGain = ctx.createGain();
  thump.type = 'triangle';
  thump.frequency.setValueAtTime(STEPPER_SFX_CONFIG.reelDetentFreqHz, atTime);
  thump.frequency.exponentialRampToValueAtTime(62, atTime + 0.045);
  thumpGain.gain.setValueAtTime(Math.max(0.0002, 0.075 * scale), atTime);
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.055);
  thump.connect(thumpGain);
  thumpGain.connect(destination);
  thump.start(atTime);
  thump.stop(atTime + 0.065);

  const click = ctx.createOscillator();
  const clickGain = ctx.createGain();
  click.type = 'square';
  click.frequency.setValueAtTime(STEPPER_SFX_CONFIG.reelClickFreqHz, atTime);
  click.frequency.exponentialRampToValueAtTime(420, atTime + 0.018);
  clickGain.gain.setValueAtTime(Math.max(0.0002, 0.024 * scale), atTime);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.024);
  click.connect(clickGain);
  clickGain.connect(destination);
  click.start(atTime);
  click.stop(atTime + 0.03);
}

function scheduleCoinBellStrike(
  ctx: AudioContext,
  destination: AudioNode,
  atTime: number,
  scale: number,
): void {
  const weights = [0.04, 0.022, 0.012];
  for (let i = 0; i < STEPPER_SFX_CONFIG.bellPartialsHz.length; i += 1) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(STEPPER_SFX_CONFIG.bellPartialsHz[i], atTime);
    gain.gain.setValueAtTime(Math.max(0.0002, weights[i] * scale), atTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.22 - i * 0.04);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(atTime);
    osc.stop(atTime + 0.24);
  }
}

export function playStepperSfx(cue: StepperSfxCue, opts?: StepperSfxOptions): boolean {
  if (isAudioSuppressed()) return false;
  const prefs = getAudioPrefs();
  const gainScale = computeBusGain('sfx', prefs) * computeSpatialSfxAttenuation(opts);
  if (gainScale <= STEPPER_SFX_CONFIG.minPlayableGain) return false;

  const nowMs = opts?.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const prev = lastPlayedMs.get(cue);
  const cooldown = STEPPER_SFX_CONFIG.cooldownsMs[cue];
  if (prev !== undefined && nowMs - prev < cooldown) return false;

  if (!isAudioUnlocked()) return false;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return false;

  lastPlayedMs.set(cue, nowMs);
  const destination = getSfxBusNode(ctx);
  const base = ctx.currentTime;

  try {
    switch (cue) {
      case 'stepper_reel_spin': {
        for (let i = 0; i < STEPPER_SFX_CONFIG.reelTickCount; i += 1) {
          const t = base + i * STEPPER_SFX_CONFIG.reelTickIntervalSec;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(640 + i * 35, t);
          osc.frequency.exponentialRampToValueAtTime(280, t + 0.02);
          gain.gain.setValueAtTime(Math.max(0.0002, 0.02 * gainScale), t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);
          osc.connect(gain);
          gain.connect(destination);
          osc.start(t);
          osc.stop(t + 0.032);
        }
        const reels = Math.max(1, Math.min(5, Math.floor(opts?.reels ?? 3)));
        const stopStart = base + STEPPER_SFX_CONFIG.reelTickCount * STEPPER_SFX_CONFIG.reelTickIntervalSec + 0.03;
        for (let r = 0; r < reels; r += 1) {
          scheduleReelStopClick(ctx, destination, stopStart + r * STEPPER_SFX_CONFIG.reelStopSpacingSec, gainScale * 0.85);
        }
        break;
      }
      case 'stepper_reel_stop':
        scheduleReelStopClick(ctx, destination, base, gainScale);
        break;
      case 'stepper_coin_bell':
        for (let i = 0; i < STEPPER_SFX_CONFIG.bellStrikeCount; i += 1) {
          scheduleCoinBellStrike(ctx, destination, base + i * STEPPER_SFX_CONFIG.bellStrikeSpacingSec, gainScale);
        }
        break;
      case 'stepper_attract_chime': {
        for (let i = 0; i < STEPPER_SFX_CONFIG.attractNotesHz.length; i += 1) {
          const t = base + i * 0.14;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(STEPPER_SFX_CONFIG.attractNotesHz[i], t);
          gain.gain.setValueAtTime(Math.max(0.0002, 0.022 * gainScale), t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
          osc.connect(gain);
          gain.connect(destination);
          osc.start(t);
          osc.stop(t + 0.38);
        }
        break;
      }
    }
    return true;
  } catch {
    return false;
  }
}
