import type { CabinetModelId, CabinetType, DenomValue, Machine } from './types';
import { SLOT_THEME_CATALOG } from './world/slotThemes';

const EXPANDED_REEL_THEMES = SLOT_THEME_CATALOG.filter((t) =>
  t.cabinetTypes.includes('reel'),
).map((t) => t.name);
const EXPANDED_VIDEO_THEMES = SLOT_THEME_CATALOG.filter((t) =>
  t.cabinetTypes.includes('video'),
).map((t) => t.name);

export const CABINET_TYPES: readonly CabinetType[] = ['reel', 'video', 'poker'];

export const DENOM_VALUES: readonly DenomValue[] = [0.01, 0.02, 0.05, 0.25, 1, 5, 25];

export const HIGH_LIMIT_DENOM_THRESHOLD: DenomValue = 5;

export interface CabinetTypeDef {
  readonly id: CabinetType;
  readonly label: string;
  readonly shortLabel: string;
  readonly cost: number;
  readonly defaultMaxBet: number;
  readonly defaultParHoldPct: number;
  readonly trimColor: number;
  readonly summary: string;
  readonly themes: readonly string[];
}

export const CABINET_TYPE_DEFS: Readonly<Record<CabinetType, CabinetTypeDef>> = {
  reel: {
    id: 'reel',
    label: 'Reel',
    shortLabel: 'REEL',
    cost: 450,
    defaultMaxBet: 3,
    defaultParHoldPct: 9.5,
    trimColor: 0xf59e0b,
    summary: 'Classic 3-reel cabinet · max 3 cr/spin',
    themes: ['Lucky 7s', 'Triple Cherry', 'Bell Ringer', 'Diamond Reserve', 'Royal Crown', 'Golden Horseshoe', ...EXPANDED_REEL_THEMES],
  },
  video: {
    id: 'video',
    label: 'Video',
    shortLabel: 'VID',
    cost: 550,
    defaultMaxBet: 5,
    defaultParHoldPct: 8.0,
    trimColor: 0x38bdf8,
    summary: 'Widescreen video slot · max 5 cr/spin',
    themes: ["Pharaoh's Fortune", 'Neon Nights', "Dragon's Pearl", 'Wild Frontier', 'Midnight Express', 'Velvet Vault', ...EXPANDED_VIDEO_THEMES],
  },
  poker: {
    id: 'poker',
    label: 'Poker',
    shortLabel: 'PKR',
    cost: 600,
    defaultMaxBet: 5,
    defaultParHoldPct: 5.5,
    trimColor: 0x34d399,
    summary: 'Video poker cabinet · lower hold, loyal players',
    themes: ['Jacks or Better', 'Deuces Wild', 'Double Bonus', 'Royal Flush', 'Aces & Faces', 'Black Tie Poker'],
  },
};

export interface DenomDef {
  readonly value: DenomValue;
  readonly label: string;
  readonly badge: string;
  readonly defaultParHoldPct: number;
  readonly surcharge: number;
}

export const DENOM_DEFS: Readonly<Record<DenomValue, DenomDef>> = {
  0.01: { value: 0.01, label: '1¢', badge: '1¢', defaultParHoldPct: 11, surcharge: 0 },
  0.02: { value: 0.02, label: '2¢', badge: '2¢', defaultParHoldPct: 10, surcharge: 0 },
  0.05: { value: 0.05, label: '5¢', badge: '5¢', defaultParHoldPct: 9.5, surcharge: 0 },
  0.25: { value: 0.25, label: '25¢', badge: '25¢', defaultParHoldPct: 8, surcharge: 50 },
  1: { value: 1, label: '$1', badge: '$1.00', defaultParHoldPct: 6.5, surcharge: 200 },
  5: { value: 5, label: '$5', badge: '$5.00', defaultParHoldPct: 4.5, surcharge: 600 },
  25: { value: 25, label: '$25', badge: '$25.00', defaultParHoldPct: 3.5, surcharge: 1100 },
};

export function isValidDenom(val: number): val is DenomValue {
  return (DENOM_VALUES as readonly number[]).includes(val);
}

export function mapLegacyModelToCabinetType(modelId?: CabinetModelId): CabinetType {
  if (modelId === 'high_limit') return 'reel';
  return 'video';
}

export function mapLegacyModelToDenom(modelId?: CabinetModelId): DenomValue {
  if (modelId === 'penny') return 0.01;
  if (modelId === 'high_limit') return 5;
  return 0.25;
}

export function deriveLegacyModelId(denom: DenomValue): CabinetModelId {
  if (denom >= HIGH_LIMIT_DENOM_THRESHOLD) return 'high_limit';
  if (denom <= 0.05) return 'penny';
  return 'video';
}

export function getEffectiveCabinetType(
  machine: Pick<Machine, 'cabinetType' | 'modelId'>,
): CabinetType {
  return machine.cabinetType ?? mapLegacyModelToCabinetType(machine.modelId);
}

export function getEffectiveDenom(
  machine: Pick<Machine, 'denom' | 'modelId'>,
): DenomValue {
  if (machine.denom !== undefined && isValidDenom(machine.denom)) {
    return machine.denom;
  }
  return mapLegacyModelToDenom(machine.modelId);
}

export function getEffectiveMaxBet(
  machine: Pick<Machine, 'maxBet' | 'cabinetType' | 'modelId'>,
): number {
  if (typeof machine.maxBet === 'number' && Number.isFinite(machine.maxBet) && machine.maxBet >= 1) {
    return Math.round(machine.maxBet);
  }
  return CABINET_TYPE_DEFS[getEffectiveCabinetType(machine)].defaultMaxBet;
}

export function isHighLimitMachine(
  machine: Pick<Machine, 'denom' | 'modelId'>,
): boolean {
  return getEffectiveDenom(machine) >= HIGH_LIMIT_DENOM_THRESHOLD;
}

export function formatDenom(denom: DenomValue): string {
  return DENOM_DEFS[denom].label;
}

export function formatDenomBadge(denom: DenomValue): string {
  return DENOM_DEFS[denom].badge;
}

export function getCabinetBadgeText(
  machine: Pick<Machine, 'cabinetType' | 'denom' | 'modelId'>,
): string {
  const typeLabel = CABINET_TYPE_DEFS[getEffectiveCabinetType(machine)].label;
  const denomLabel = formatDenomBadge(getEffectiveDenom(machine));
  return `${typeLabel} • ${denomLabel}`;
}

export function getCabinetPlacementCost(cabinetType: CabinetType, denom: DenomValue): number {
  return CABINET_TYPE_DEFS[cabinetType].cost + DENOM_DEFS[denom].surcharge;
}

export function pickThemeNameByType(cabinetType: CabinetType, index: number): string {
  const themes = CABINET_TYPE_DEFS[cabinetType].themes;
  const safe = Math.abs(Math.floor(index)) % themes.length;
  return themes[safe];
}

export function getMachineBaseWager(
  machine: Pick<Machine, 'denom' | 'maxBet' | 'cabinetType' | 'modelId'>,
): number {
  return getEffectiveDenom(machine) * getEffectiveMaxBet(machine);
}

export function getMachineCoinInPerSec(
  machine: Pick<Machine, 'denom' | 'maxBet' | 'cabinetType' | 'modelId'>,
): number {
  const wager = Math.max(0.01, getMachineBaseWager(machine));
  return 8 + 15 * Math.pow(wager, 0.52);
}

export interface MachineJackpotProfile {
  readonly threshold: number;
  readonly min: number;
  readonly max: number;
  readonly chancePerSpin: number;
}

export function getMachineJackpotProfile(
  machine: Pick<Machine, 'denom' | 'maxBet' | 'cabinetType' | 'modelId'>,
): MachineJackpotProfile {
  const wager = getMachineBaseWager(machine);
  const threshold = wager <= 5
    ? 1200
    : Math.min(10000, Math.round((1200 + (wager - 5) * 130) / 100) * 100);
  const min = threshold;
  const max = Math.round((threshold * 1.9) / 50) * 50;
  const chancePerSpin = Math.min(
    0.0014,
    0.0004 + Math.min(1, Math.log10(Math.max(1, wager * 20)) / 3.4) * 0.0008,
  );
  return { threshold, min, max, chancePerSpin };
}

export function getDefaultParHoldForMachine(
  machine: Pick<Machine, 'denom' | 'cabinetType' | 'modelId'>,
): number {
  const denom = getEffectiveDenom(machine);
  const cabType = getEffectiveCabinetType(machine);
  const basePar = DENOM_DEFS[denom].defaultParHoldPct;
  const adjusted = cabType === 'poker' && denom <= 1 ? basePar - 1.5 : basePar;
  return Math.max(3, Math.min(14, Math.round(adjusted * 2) / 2));
}
