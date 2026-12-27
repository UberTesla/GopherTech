export const SAVE_BACKUP_FORMAT = 'slot-tech-sim-save';
export const SAVE_BACKUP_SCHEMA_VERSION = 1;
export const MAX_SAVE_IMPORT_BYTES = 5 * 1024 * 1024;

export interface SaveBackupMeta {
  readonly variant: string;
  readonly saveKey: string;
  readonly exportedAt?: string;
}

export type ParseSaveBackupResult =
  | {
      readonly ok: true;
      readonly state: Record<string, unknown>;
      readonly variantMismatch?: { readonly from: string; readonly to: string };
      readonly wasLegacyRaw: boolean;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasCoreWorldMarkers(obj: Record<string, unknown>): boolean {
  const hasCash = typeof obj.cash === 'number' && Number.isFinite(obj.cash);
  const hasMachines = Array.isArray(obj.machines);
  const hasRoster = Array.isArray(obj.techs) || Array.isArray(obj.staff);
  return hasCash && hasMachines && hasRoster;
}

function hasValidSaveMarkers(obj: Record<string, unknown>): boolean {
  if (hasCoreWorldMarkers(obj)) return true;
  if (typeof obj.version === 'number' && isPlainObject(obj.state)) {
    return hasCoreWorldMarkers(obj.state);
  }
  return false;
}

function sanitizeVariantSlug(variant: string): string {
  const cleaned = variant.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'base';
}

export function buildSaveFilename(variant: string, now: Date = new Date()): string {
  const slug = sanitizeVariantSlug(variant);
  const yyyy = String(now.getUTCFullYear()).padStart(4, '0');
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  return `slot-tech-sim-${slug}-${yyyy}-${mm}-${dd}.json`;
}

export function serializeSaveBackup(state: unknown, meta: SaveBackupMeta): string {
  const envelope = {
    format: SAVE_BACKUP_FORMAT,
    schemaVersion: SAVE_BACKUP_SCHEMA_VERSION,
    variant: sanitizeVariantSlug(meta.variant),
    saveKey: meta.saveKey,
    exportedAt: meta.exportedAt ?? new Date().toISOString(),
    state,
  };
  return JSON.stringify(envelope);
}

export function parseSaveBackup(
  rawJson: string,
  expectedVariant: string,
): ParseSaveBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Invalid JSON file — could not parse save backup.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Save file must contain a JSON object.' };
  }

  if ('format' in parsed && parsed.format !== SAVE_BACKUP_FORMAT) {
    return {
      ok: false,
      error: `Unrecognized save format "${String(parsed.format)}".`,
    };
  }

  const isWrapped = parsed.format === SAVE_BACKUP_FORMAT;
  if (isWrapped) {
    const inner = parsed.state;
    if (!isPlainObject(inner)) {
      return { ok: false, error: 'Backup envelope is missing a valid save state object.' };
    }
    if (!hasValidSaveMarkers(inner)) {
      return {
        ok: false,
        error: 'Backup state is missing required save data (cash, machines, staff).',
      };
    }

    const fromVariant =
      typeof parsed.variant === 'string' && parsed.variant.trim().length > 0
        ? sanitizeVariantSlug(parsed.variant)
        : undefined;
    const toVariant = sanitizeVariantSlug(expectedVariant);
    const variantMismatch =
      fromVariant !== undefined && fromVariant !== toVariant
        ? { from: fromVariant, to: toVariant }
        : undefined;

    return {
      ok: true,
      state: inner,
      ...(variantMismatch ? { variantMismatch } : {}),
      wasLegacyRaw: false,
    };
  }

  if (!hasValidSaveMarkers(parsed)) {
    return {
      ok: false,
      error: 'File does not look like a GopherTech save (missing cash, machines, or staff).',
    };
  }

  return {
    ok: true,
    state: parsed,
    wasLegacyRaw: true,
  };
}

export function prepareStoragePayloadForVariant(
  parsedState: Record<string, unknown>,
  targetVariant: string,
  saveVersion: number,
  savedAtMs: number = Date.now(),
): Record<string, unknown> {
  const normalizedVariant = sanitizeVariantSlug(targetVariant);
  if (typeof parsedState.version === 'number' && isPlainObject(parsedState.state)) {
    return {
      ...parsedState,
      version: saveVersion,
      savedAt: savedAtMs,
      state: {
        ...parsedState.state,
        variant: normalizedVariant,
      },
    };
  }
  return {
    version: saveVersion,
    savedAt: savedAtMs,
    state: {
      ...parsedState,
      variant: normalizedVariant,
    },
  };
}
