export type GameVariant = 'base' | 'arcade' | 'terrarium' | 'hybrid';

export const DEFAULT_VARIANT: GameVariant = 'terrarium';

export const AVAILABLE_VARIANTS: readonly GameVariant[] = ['base', 'terrarium'];

export const VARIANT_BADGE_LABELS: Readonly<Record<GameVariant, string>> = {
  base: 'BASE',
  arcade: 'ARCADE',
  terrarium: 'TERRARIUM',
  hybrid: 'HYBRID',
};

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '));
  } catch {
    return raw;
  }
}

export function resolveVariantFromUrl(
  search: string,
  pathname: string,
  available: readonly GameVariant[] = AVAILABLE_VARIANTS,
  fallback: GameVariant = DEFAULT_VARIANT,
): GameVariant {
  const allowed = new Set<string>(available);

  // 1. Query string ?mode=<variant> takes priority (case-insensitive)
  const trimmedSearch = search.startsWith('?') ? search.slice(1) : search;
  if (trimmedSearch.length > 0) {
    const pairs = trimmedSearch.split('&');
    for (const pair of pairs) {
      if (!pair) continue;
      const eqIdx = pair.indexOf('=');
      const rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
      const key = safeDecode(rawKey).trim().toLowerCase();
      if (key === 'mode') {
        const rawVal = eqIdx >= 0 ? pair.slice(eqIdx + 1) : '';
        const mode = safeDecode(rawVal).trim().toLowerCase();
        return allowed.has(mode) ? (mode as GameVariant) : fallback;
      }
    }
  }

  // 2. Fall back to final path segment after stripping trailing slashes and optional index.html
  let cleanPath = pathname.split('?')[0].split('#')[0].trim();
  cleanPath = cleanPath.replace(/\/+$/, '');
  if (/\/index\.html$/i.test(cleanPath)) {
    cleanPath = cleanPath.slice(0, -'/index.html'.length);
  } else if (/^index\.html$/i.test(cleanPath)) {
    cleanPath = '';
  }
  cleanPath = cleanPath.replace(/\/+$/, '');

  const segments = cleanPath.split('/').filter((seg) => seg.length > 0);
  if (segments.length > 0) {
    const last = safeDecode(segments[segments.length - 1]).trim().toLowerCase();
    if (allowed.has(last)) {
      return last as GameVariant;
    }
  }

  return fallback;
}

export function isArcadeEnabled(variant: GameVariant): boolean {
  return variant === 'arcade' || variant === 'hybrid';
}

export function isTerrariumEnabled(variant: GameVariant): boolean {
  return variant === 'terrarium' || variant === 'hybrid';
}

export function getVariantSaveKey(baseKey: string, variant: GameVariant): string {
  return variant === 'base' ? baseKey : `${baseKey}__${variant}`;
}
