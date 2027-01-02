import type { CabinetType, SimState, ThemeLicense } from '../types';
import { appendFloorLog } from '../activityLog';
import { CABINET_TYPE_DEFS, getEffectiveCabinetType } from '../cabinetConfig';
import { pushEvent } from '../worldSetup';
import { SLOT_THEME_CATALOG } from './slotThemes';
import type { SlotThemeCategory } from './slotThemes';

export const THEME_LICENSE_CONFIG = {
  standardPrice: 150,
  highLimitPrice: 220,
  pokerPrice: 175,
  movieTieInPrice: 350,
} as const;

export interface LicensableThemeDef {
  readonly id: string;
  readonly name: string;
  readonly cabinetTypes: readonly CabinetType[];
  readonly licensePrice: number;
  readonly category?: SlotThemeCategory;
  readonly movieTieIn?: string;
}

export interface ThemeConversionQuote {
  readonly ok: boolean;
  readonly compatible: boolean;
  readonly alreadyEquipped: boolean;
  readonly usesOwnedLicense: boolean;
  readonly ownedCount: number;
  readonly cost: number;
  readonly targetTheme: LicensableThemeDef | null;
  readonly reason?: string;
}

export interface ThemeConversionResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly machineId: string;
  readonly fromThemeId?: string;
  readonly toThemeId?: string;
  readonly costPaid: number;
  readonly usedOwnedLicense: boolean;
  readonly returnedLicenseId?: string;
  readonly activatedLicenseId?: string;
}

export interface LicenseStorageGroup {
  readonly themeId: string;
  readonly themeName: string;
  readonly count: number;
  readonly compatibleCabinetTypes: readonly CabinetType[];
}

function slugifyThemeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function buildLicensableThemes(): readonly LicensableThemeDef[] {
  const list: LicensableThemeDef[] = [];
  const seenNames = new Set<string>();

  for (const entry of SLOT_THEME_CATALOG) {
    seenNames.add(entry.name);
    const licensePrice =
      entry.category === 'movie_tie_in'
        ? THEME_LICENSE_CONFIG.movieTieInPrice
        : entry.category === 'high_limit_lounge'
          ? THEME_LICENSE_CONFIG.highLimitPrice
          : THEME_LICENSE_CONFIG.standardPrice;
    list.push({
      id: entry.id,
      name: entry.name,
      cabinetTypes: [...entry.cabinetTypes],
      licensePrice,
      category: entry.category,
      ...(entry.movieTieIn ? { movieTieIn: entry.movieTieIn } : {}),
    });
  }

  for (const cabinetType of ['reel', 'video', 'poker'] as const) {
    for (const name of CABINET_TYPE_DEFS[cabinetType].themes) {
      if (seenNames.has(name)) continue;
      seenNames.add(name);
      const compatibleTypes: readonly CabinetType[] =
        name === 'Royal Crown' ? ['reel', 'poker'] : [cabinetType];
      const licensePrice =
        cabinetType === 'poker'
          ? THEME_LICENSE_CONFIG.pokerPrice
          : THEME_LICENSE_CONFIG.standardPrice;
      list.push({
        id: slugifyThemeName(name),
        name,
        cabinetTypes: compatibleTypes,
        licensePrice,
      });
    }
  }

  return list;
}

export const LICENSABLE_THEMES: readonly LicensableThemeDef[] = buildLicensableThemes();
const THEME_BY_ID = new Map<string, LicensableThemeDef>(LICENSABLE_THEMES.map((t) => [t.id, t]));
const THEME_BY_NAME = new Map<string, LicensableThemeDef>(LICENSABLE_THEMES.map((t) => [t.name, t]));

export function getLicensableThemeById(themeId: string): LicensableThemeDef | undefined {
  return THEME_BY_ID.get(themeId);
}

export function getLicensableThemeByName(name: string): LicensableThemeDef | undefined {
  return THEME_BY_NAME.get(name);
}

export function getCompatibleThemesForCabinet(
  cabinetType: CabinetType,
): readonly LicensableThemeDef[] {
  return LICENSABLE_THEMES.filter((t) => t.cabinetTypes.includes(cabinetType));
}

export function isThemeCompatibleWithCabinet(
  themeId: string,
  cabinetType: CabinetType,
): boolean {
  const def = THEME_BY_ID.get(themeId);
  return Boolean(def && def.cabinetTypes.includes(cabinetType));
}

export function getThemeLicensePrice(themeId: string): number {
  return THEME_BY_ID.get(themeId)?.licensePrice ?? THEME_LICENSE_CONFIG.standardPrice;
}

export function pickRandomCompatibleTheme(
  cabinetType: CabinetType,
  rng: () => number = Math.random,
  allowedNames?: readonly string[],
): LicensableThemeDef {
  const pool = getCompatibleThemesForCabinet(cabinetType);
  const filtered =
    allowedNames && allowedNames.length > 0
      ? pool.filter((t) => allowedNames.includes(t.name))
      : pool;
  const activePool = filtered.length > 0 ? filtered : pool;
  const clamped = Math.max(0, Math.min(0.999999, rng()));
  return activePool[Math.floor(clamped * activePool.length)];
}

function parseLicenseNumber(licenseId?: string): number {
  if (!licenseId) return 0;
  const match = /^LIC-(\d+)$/.exec(licenseId);
  if (!match) return 0;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function syncNextLicenseCounter(state: SimState): void {
  let maxSeen = Math.max(0, Math.floor(state.nextLicenseNumber ?? 0));
  for (const m of state.machines) {
    maxSeen = Math.max(maxSeen, parseLicenseNumber(m.licenseId));
  }
  for (const m of state.storedMachines) {
    maxSeen = Math.max(maxSeen, parseLicenseNumber(m.licenseId));
  }
  for (const lic of state.licenseInventory ?? []) {
    maxSeen = Math.max(maxSeen, parseLicenseNumber(lic.licenseId));
  }
  state.nextLicenseNumber = maxSeen;
}

export function allocateLicenseId(state: SimState): string {
  syncNextLicenseCounter(state);
  const next = (state.nextLicenseNumber ?? 0) + 1;
  state.nextLicenseNumber = next;
  return `LIC-${String(next).padStart(4, '0')}`;
}

export function createThemeLicense(state: SimState, themeId: string): ThemeLicense {
  const def = THEME_BY_ID.get(themeId) ?? LICENSABLE_THEMES[0];
  return {
    licenseId: allocateLicenseId(state),
    themeId: def.id,
    themeName: def.name,
    compatibleCabinetTypes: [...def.cabinetTypes],
    purchasedAtSec: state.elapsedSec,
  };
}

export function ensureMachineLicenses(state: SimState): void {
  if (!Array.isArray(state.licenseInventory)) {
    state.licenseInventory = [];
  }
  syncNextLicenseCounter(state);

  const normalizeList = (machines: SimState['machines']): void => {
    for (const m of machines) {
      const cabType = getEffectiveCabinetType(m);
      const byId = m.themeId ? THEME_BY_ID.get(m.themeId) : undefined;
      const byName = m.themeName ? THEME_BY_NAME.get(m.themeName) : undefined;
      const resolved =
        (byId && byId.cabinetTypes.includes(cabType) ? byId : undefined) ??
        (byName && byName.cabinetTypes.includes(cabType) ? byName : undefined) ??
        getCompatibleThemesForCabinet(cabType)[0];
      m.themeId = resolved.id;
      m.themeName = resolved.name;
      if (!m.licenseId) {
        m.licenseId = allocateLicenseId(state);
      }
    }
  };

  normalizeList(state.machines);
  normalizeList(state.storedMachines);
}

export function getThemeConversionQuote(
  state: SimState,
  machineId: string,
  targetThemeId: string,
): ThemeConversionQuote {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) {
    return {
      ok: false,
      compatible: false,
      alreadyEquipped: false,
      usesOwnedLicense: false,
      ownedCount: 0,
      cost: 0,
      targetTheme: null,
      reason: 'Cabinet not found',
    };
  }
  const targetTheme = THEME_BY_ID.get(targetThemeId) ?? null;
  if (!targetTheme) {
    return {
      ok: false,
      compatible: false,
      alreadyEquipped: false,
      usesOwnedLicense: false,
      ownedCount: 0,
      cost: 0,
      targetTheme: null,
      reason: 'Unknown theme',
    };
  }
  const cabType = getEffectiveCabinetType(machine);
  const compatible = targetTheme.cabinetTypes.includes(cabType);
  if (!compatible) {
    return {
      ok: false,
      compatible: false,
      alreadyEquipped: false,
      usesOwnedLicense: false,
      ownedCount: 0,
      cost: targetTheme.licensePrice,
      targetTheme,
      reason: `${targetTheme.name} is not compatible with ${cabType} cabinets`,
    };
  }
  if (machine.pendingInstall || machine.pendingRemoval) {
    return {
      ok: false,
      compatible: true,
      alreadyEquipped: false,
      usesOwnedLicense: false,
      ownedCount: 0,
      cost: 0,
      targetTheme,
      reason: 'Finish queued install/removal before converting theme',
    };
  }
  const ownedCount = (state.licenseInventory ?? []).filter(
    (lic) => lic.themeId === targetTheme.id && lic.compatibleCabinetTypes.includes(cabType),
  ).length;
  const alreadyEquipped = machine.themeId === targetTheme.id;
  if (alreadyEquipped) {
    return {
      ok: false,
      compatible: true,
      alreadyEquipped: true,
      usesOwnedLicense: ownedCount > 0,
      ownedCount,
      cost: 0,
      targetTheme,
      reason: `${targetTheme.name} is already active on this cabinet`,
    };
  }
  const usesOwnedLicense = ownedCount > 0;
  return {
    ok: true,
    compatible: true,
    alreadyEquipped: false,
    usesOwnedLicense,
    ownedCount,
    cost: usesOwnedLicense ? 0 : targetTheme.licensePrice,
    targetTheme,
  };
}

export function convertMachineTheme(
  state: SimState,
  machineId: string,
  targetThemeId: string,
): ThemeConversionResult {
  ensureMachineLicenses(state);
  const quote = getThemeConversionQuote(state, machineId, targetThemeId);
  if (!quote.ok || !quote.targetTheme) {
    return {
      ok: false,
      reason: quote.reason,
      machineId,
      costPaid: 0,
      usedOwnedLicense: false,
    };
  }
  if (!quote.usesOwnedLicense && state.cash < quote.cost) {
    return {
      ok: false,
      reason: `Insufficient cash (need $${quote.cost})`,
      machineId,
      costPaid: 0,
      usedOwnedLicense: false,
    };
  }

  const machine = state.machines.find((m) => m.id === machineId)!;
  const cabType = getEffectiveCabinetType(machine);
  const inventory = state.licenseInventory!;
  const prevThemeDef =
    (machine.themeId ? THEME_BY_ID.get(machine.themeId) : undefined) ??
    (machine.themeName ? THEME_BY_NAME.get(machine.themeName) : undefined);

  let nextLicense: ThemeLicense;
  if (quote.usesOwnedLicense) {
    const ownedIdx = inventory.findIndex(
      (lic) =>
        lic.themeId === quote.targetTheme!.id &&
        lic.compatibleCabinetTypes.includes(cabType),
    );
    nextLicense = inventory.splice(ownedIdx, 1)[0];
  } else {
    state.cash -= quote.cost;
    nextLicense = createThemeLicense(state, quote.targetTheme.id);
  }

  const returnedLicenseId = machine.licenseId ?? allocateLicenseId(state);
  const prevThemeId = prevThemeDef?.id ?? machine.themeId ?? slugifyThemeName(machine.themeName ?? 'unknown');
  const prevThemeName = prevThemeDef?.name ?? machine.themeName ?? prevThemeId;
  inventory.push({
    licenseId: returnedLicenseId,
    themeId: prevThemeId,
    themeName: prevThemeName,
    compatibleCabinetTypes: prevThemeDef ? [...prevThemeDef.cabinetTypes] : [cabType],
    purchasedAtSec: state.elapsedSec,
  });

  machine.themeId = nextLicense.themeId;
  machine.themeName = nextLicense.themeName;
  machine.spokenName = undefined;
  machine.licenseId = nextLicense.licenseId;

  appendFloorLog(state, {
    category: 'cabinet',
    tone: 'info',
    action: 'CONVERT',
    detail: quote.usesOwnedLicense
      ? `Converted ${machine.id.toUpperCase()} to ${nextLicense.themeName} using owned license ${nextLicense.licenseId} (Free); returned ${returnedLicenseId} to storage`
      : `Bought ${nextLicense.themeName} license ${nextLicense.licenseId} (-$${quote.cost}) for ${machine.id.toUpperCase()}; returned ${returnedLicenseId} to storage`,
    machineId: machine.id,
  });
  pushEvent(
    state,
    machine.pos.x,
    machine.pos.y,
    quote.usesOwnedLicense ? 'THEME SWAPPED' : 'LICENSE BOUGHT',
    'repair',
  );

  return {
    ok: true,
    machineId: machine.id,
    fromThemeId: prevThemeId,
    toThemeId: nextLicense.themeId,
    costPaid: quote.cost,
    usedOwnedLicense: quote.usesOwnedLicense,
    returnedLicenseId,
    activatedLicenseId: nextLicense.licenseId,
  };
}

export function getLicenseInventorySummary(
  stateOrInventory: Pick<SimState, 'licenseInventory'> | readonly ThemeLicense[],
): readonly LicenseStorageGroup[] {
  const list = Array.isArray(stateOrInventory)
    ? stateOrInventory
    : ((stateOrInventory as Pick<SimState, 'licenseInventory'>).licenseInventory ?? []);
  const byTheme = new Map<string, { themeId: string; themeName: string; count: number; compatibleCabinetTypes: readonly CabinetType[] }>();
  for (const lic of list) {
    const existing = byTheme.get(lic.themeId);
    if (existing) {
      existing.count += 1;
    } else {
      byTheme.set(lic.themeId, {
        themeId: lic.themeId,
        themeName: lic.themeName,
        count: 1,
        compatibleCabinetTypes: [...lic.compatibleCabinetTypes],
      });
    }
  }
  return [...byTheme.values()].sort((a, b) => a.themeName.localeCompare(b.themeName));
}
