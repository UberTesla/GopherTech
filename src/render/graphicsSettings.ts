export type NamedGraphicsPreset = 'minimal' | 'low' | 'medium' | 'high';
export type GraphicsPreset = NamedGraphicsPreset | 'custom';
export type SpriteMode = 'sprites' | 'minimal';
export type GlowsAndBeaconsMode = 'off' | 'static' | 'animated';
export type FloatingPopupsMode = 'off' | 'important' | 'all';
export type ResolutionCap = 0.75 | 1 | 1.5 | 2;
export type FpsCap = 'auto' | 30 | 60;
export type PopupPriority = 'routine' | 'important';
export type PopupEventKind = 'cash' | 'repair' | 'warn' | 'error';

export interface GraphicsConfig {
  preset: GraphicsPreset;
  spriteMode: SpriteMode;
  carpetPattern: boolean;
  roomProps: boolean;
  shadows: boolean;
  glowsAndBeacons: GlowsAndBeaconsMode;
  characterBob: boolean;
  floatingPopups: FloatingPopupsMode;
  hudEffects: boolean;
  resolutionCap: ResolutionCap;
  fpsCap: FpsCap;
  reducedMotion: boolean;
  showFps: boolean;
}

export interface GraphicsDeviceEnv {
  prefersReducedMotion?: boolean;
  isCoarsePointer?: boolean;
  hardwareConcurrency?: number;
  devicePixelRatio?: number;
}

export interface RenderDiagnostics {
  readonly fps: number;
  readonly displayObjects: number;
  readonly activeTweens: number;
  readonly effectiveDpr: number;
}

export const GRAPHICS_STORAGE_KEY = 'slot_sim_graphics_v1';

export const NAMED_GRAPHICS_PRESETS: readonly NamedGraphicsPreset[] = [
  'minimal',
  'low',
  'medium',
  'high',
];

export const RESOLUTION_CAP_OPTIONS: readonly ResolutionCap[] = [0.75, 1, 1.5, 2];
export const FPS_CAP_OPTIONS: readonly FpsCap[] = ['auto', 30, 60];
export const GLOWS_MODE_OPTIONS: readonly GlowsAndBeaconsMode[] = ['off', 'static', 'animated'];
export const POPUPS_MODE_OPTIONS: readonly FloatingPopupsMode[] = ['off', 'important', 'all'];
export const SPRITE_MODE_OPTIONS: readonly SpriteMode[] = ['sprites', 'minimal'];

export const GRAPHICS_PRESETS: Readonly<Record<NamedGraphicsPreset, Readonly<GraphicsConfig>>> = {
  minimal: {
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
  },
  low: {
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
  },
  medium: {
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
  },
  high: {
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
  },
};

export const GRAPHICS_PRESET_META: Readonly<Record<GraphicsPreset, { label: string; summary: string }>> = {
  minimal: {
    label: 'Minimal',
    summary: 'Schematic floor, static indicators, popups off, 30 FPS cap.',
  },
  low: {
    label: 'Low',
    summary: 'Sprites without carpet, props, or shadows; critical popups, 60 FPS cap.',
  },
  medium: {
    label: 'Medium',
    summary: 'Full carpet, props, shadows, and beacons; critical popups, 1.5× DPR.',
  },
  high: {
    label: 'High',
    summary: 'Full polish: walk bob, all popups, HUD blur/shadows, up to 2× DPR.',
  },
  custom: {
    label: 'Custom',
    summary: 'Modified individual display and performance settings.',
  },
};

const PRESET_COMPARE_KEYS = [
  'spriteMode',
  'carpetPattern',
  'roomProps',
  'shadows',
  'glowsAndBeacons',
  'characterBob',
  'floatingPopups',
  'hudEffects',
  'resolutionCap',
  'fpsCap',
] as const;

const IMPORTANT_EVENT_RE =
  /JACKPOT|PAYOUT|HAND-?PAY|LOCKUP|GAMING|FINE|AUDIT|SEAL|DISPUTE|FAIL|STUMPED|BREAK|FRIED|DAMAGED|FLICKER/i;

export function matchGraphicsPreset(
  config: Omit<GraphicsConfig, 'preset' | 'reducedMotion' | 'showFps'>,
): GraphicsPreset {
  for (const name of NAMED_GRAPHICS_PRESETS) {
    const presetCfg = GRAPHICS_PRESETS[name];
    let matches = true;
    for (const key of PRESET_COMPARE_KEYS) {
      if (config[key] !== presetCfg[key]) {
        matches = false;
        break;
      }
    }
    if (matches) return name;
  }
  return 'custom';
}

export function applyGraphicsPreset(
  preset: NamedGraphicsPreset,
  overrides?: Partial<Pick<GraphicsConfig, 'showFps' | 'reducedMotion'>>,
): GraphicsConfig {
  const base = GRAPHICS_PRESETS[preset];
  return {
    ...base,
    reducedMotion: overrides?.reducedMotion ?? base.reducedMotion,
    showFps: overrides?.showFps ?? base.showFps,
  };
}

export function updateGraphicsSetting<K extends Exclude<keyof GraphicsConfig, 'preset'>>(
  config: GraphicsConfig,
  key: K,
  value: GraphicsConfig[K],
): GraphicsConfig {
  if (key === 'showFps') {
    return { ...config, showFps: Boolean(value) };
  }
  if (key === 'reducedMotion') {
    return { ...config, reducedMotion: Boolean(value) };
  }
  const next: GraphicsConfig = { ...config, [key]: value };
  return {
    ...next,
    preset: matchGraphicsPreset(next),
  };
}

export function detectDefaultGraphicsConfig(env: GraphicsDeviceEnv = {}): GraphicsConfig {
  const reducedMotion = Boolean(env.prefersReducedMotion);
  const cores =
    typeof env.hardwareConcurrency === 'number' &&
    Number.isFinite(env.hardwareConcurrency) &&
    env.hardwareConcurrency > 0
      ? env.hardwareConcurrency
      : undefined;
  const coarse = Boolean(env.isCoarsePointer);

  let tier: NamedGraphicsPreset;
  if ((cores !== undefined && cores <= 2) || (coarse && cores !== undefined && cores <= 4)) {
    tier = 'low';
  } else if (coarse || (cores !== undefined && cores <= 4)) {
    tier = 'medium';
  } else {
    tier = 'high';
  }
  return applyGraphicsPreset(tier, { reducedMotion });
}

export function computeEffectiveDpr(
  config: Pick<GraphicsConfig, 'resolutionCap'>,
  devicePixelRatio: number,
): number {
  const raw = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(2, Math.max(0.75, Math.min(raw, config.resolutionCap)));
}

export function shouldShowPopup(
  config: Pick<GraphicsConfig, 'floatingPopups'>,
  priority: PopupPriority,
): boolean {
  if (config.floatingPopups === 'off') return false;
  if (config.floatingPopups === 'important') return priority === 'important';
  return true;
}

export function classifySimEventPriority(kind: PopupEventKind, text: string): PopupPriority {
  if (kind === 'error') return 'important';
  if (IMPORTANT_EVENT_RE.test(text)) return 'important';
  return 'routine';
}

function pickOneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function sanitizeGraphicsConfig(raw: unknown, fallback: GraphicsConfig): GraphicsConfig {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ...fallback };
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...fallback };
  }
  const obj = parsed as Record<string, unknown>;
  const sanitized: GraphicsConfig = {
    preset: fallback.preset,
    spriteMode: pickOneOf(obj.spriteMode, SPRITE_MODE_OPTIONS, fallback.spriteMode),
    carpetPattern: pickBool(obj.carpetPattern, fallback.carpetPattern),
    roomProps: pickBool(obj.roomProps, fallback.roomProps),
    shadows: pickBool(obj.shadows, fallback.shadows),
    glowsAndBeacons: pickOneOf(obj.glowsAndBeacons, GLOWS_MODE_OPTIONS, fallback.glowsAndBeacons),
    characterBob: pickBool(obj.characterBob, fallback.characterBob),
    floatingPopups: pickOneOf(obj.floatingPopups, POPUPS_MODE_OPTIONS, fallback.floatingPopups),
    hudEffects: pickBool(obj.hudEffects, fallback.hudEffects),
    resolutionCap: pickOneOf(obj.resolutionCap, RESOLUTION_CAP_OPTIONS, fallback.resolutionCap),
    fpsCap: pickOneOf(obj.fpsCap, FPS_CAP_OPTIONS, fallback.fpsCap),
    reducedMotion: pickBool(obj.reducedMotion, fallback.reducedMotion),
    showFps: pickBool(obj.showFps, fallback.showFps),
  };
  return {
    ...sanitized,
    preset: matchGraphicsPreset(sanitized),
  };
}

export function readBrowserGraphicsEnv(): GraphicsDeviceEnv {
  const env: GraphicsDeviceEnv = {};
  if (typeof globalThis.window !== 'undefined') {
    const win = globalThis.window;
    if (typeof win.matchMedia === 'function') {
      try {
        env.prefersReducedMotion = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
        env.isCoarsePointer = win.matchMedia('(pointer: coarse)').matches;
      } catch {
        // Ignore matchMedia failures in constrained environments.
      }
    }
    if (typeof win.devicePixelRatio === 'number') {
      env.devicePixelRatio = win.devicePixelRatio;
    }
  }
  if (typeof globalThis.navigator !== 'undefined') {
    const cores = globalThis.navigator.hardwareConcurrency;
    if (typeof cores === 'number' && Number.isFinite(cores)) {
      env.hardwareConcurrency = cores;
    }
  }
  return env;
}

export function loadGraphicsConfig(env?: GraphicsDeviceEnv): GraphicsConfig {
  const fallback = detectDefaultGraphicsConfig(env ?? readBrowserGraphicsEnv());
  try {
    const storage = globalThis.localStorage;
    if (!storage) return fallback;
    const raw = storage.getItem(GRAPHICS_STORAGE_KEY);
    if (raw === null) return fallback;
    return sanitizeGraphicsConfig(raw, fallback);
  } catch {
    return fallback;
  }
}

export function saveGraphicsConfig(config: GraphicsConfig): boolean {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return false;
    storage.setItem(GRAPHICS_STORAGE_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}
