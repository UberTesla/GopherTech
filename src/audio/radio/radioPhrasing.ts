import {
  ALL_RADIO_INTRO_CLAUSES,
  ALL_RADIO_ROGER_CLAUSES,
  ALL_RADIO_ROGER_OPENERS,
  ROGER_LOCATION_FREE_CHANCE,
  formatRadioFaultLabel,
  normalizeRadioThemeName,
  resolveFaultClauseId,
  resolveLocationClauseId,
  stripTtsMarkup,
} from '../radioClauses';
import type { FaultId } from '../../sim/types';
import { clampNum } from './radioTuning';
import type { RadioTuningConfig } from './radioTuning';
export function splitRadioCallClauses(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const parts = trimmed
    .split(/\s*(?:—|–|\.{3,}|…)\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  return parts.length > 0 ? parts : [trimmed];
}

export type RadioClauseKind = 'intro' | 'roger_opener' | 'location' | 'fault' | 'roger' | 'other';

interface MatchableClause {
  readonly raw: string;
  readonly matchText: string;
  readonly matchLower: string;
}

const INTROS_LONGEST_FIRST: readonly MatchableClause[] = (() => {
  const entries: MatchableClause[] = [];
  const seen = new Set<string>();
  for (const intro of ALL_RADIO_INTRO_CLAUSES) {
    for (const candidate of [intro.text, stripTtsMarkup(intro.text)]) {
      const lower = candidate.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      entries.push({ raw: intro.text, matchText: candidate, matchLower: lower });
    }
  }
  return entries.sort((a, b) => b.matchText.length - a.matchText.length);
})();

const ROGER_OPENERS_LONGEST_FIRST: readonly MatchableClause[] = [...ALL_RADIO_ROGER_OPENERS]
  .map((o) => ({ raw: o.text, matchText: o.text, matchLower: o.text.toLowerCase() }))
  .sort((a, b) => b.matchText.length - a.matchText.length);

const SINGLE_ROGER_SET = new Set(ALL_RADIO_ROGER_CLAUSES.map((r) => r.text.toLowerCase()));

export function computeClauseSynthesisSpeed(
  baseSpeed: number,
  clauseKind: RadioClauseKind,
  tuning: Pick<RadioTuningConfig, 'speedScale' | 'pitchCents' | 'introSpeedMultiplier'>,
): number {
  const pitchRatio = Math.pow(2, tuning.pitchCents / 1200);
  const mult = clauseKind === 'intro' ? tuning.introSpeedMultiplier : 1;
  if (tuning.pitchCents === 0 && tuning.speedScale === 1 && mult === 1) {
    return baseSpeed;
  }
  return Math.max(0.5, Math.min(2.0, (baseSpeed * tuning.speedScale * mult) / pitchRatio));
}

export function analyzeRadioClauses(clauses: readonly string[]): {
  clauses: string[];
  hasIntroSplit: boolean;
  clauseKinds: RadioClauseKind[];
} {
  if (clauses.length === 3) {
    const firstLower = clauses[0].trim().toLowerCase();
    const matchedIntro = INTROS_LONGEST_FIRST.find((i) => i.matchLower === firstLower);
    if (matchedIntro) {
      return {
        clauses: [matchedIntro.raw, clauses[1], clauses[2]],
        hasIntroSplit: true,
        clauseKinds: ['intro', 'location', 'fault'],
      };
    }
  }
  if (clauses.length === 2) {
    const first = clauses[0].trim();
    const firstLower = first.toLowerCase();
    for (const intro of INTROS_LONGEST_FIRST) {
      const prefix = `${intro.matchLower} `;
      if (firstLower.startsWith(prefix) && first.length > prefix.length) {
        const rest = first.slice(intro.matchText.length).trim();
        if (rest.length > 0) {
          return {
            clauses: [intro.raw, rest, clauses[1]],
            hasIntroSplit: true,
            clauseKinds: ['intro', 'location', 'fault'],
          };
        }
      }
    }
    const matchedOpener = ROGER_OPENERS_LONGEST_FIRST.find((o) => o.matchLower === firstLower);
    if (matchedOpener) {
      return {
        clauses: [matchedOpener.raw, clauses[1]],
        hasIntroSplit: true,
        clauseKinds: ['roger_opener', 'location'],
      };
    }
  }
  if (clauses.length === 1) {
    const only = clauses[0].trim();
    const onlyLower = only.toLowerCase();
    for (const opener of ROGER_OPENERS_LONGEST_FIRST) {
      const prefix = `${opener.matchLower} `;
      if (onlyLower.startsWith(prefix) && only.length > prefix.length) {
        const rest = only.slice(opener.matchText.length).trim();
        if (rest.length > 0) {
          return {
            clauses: [opener.raw, rest],
            hasIntroSplit: true,
            clauseKinds: ['roger_opener', 'location'],
          };
        }
      }
    }
    if (SINGLE_ROGER_SET.has(onlyLower)) {
      return {
        clauses: [only],
        hasIntroSplit: false,
        clauseKinds: ['roger'],
      };
    }
  }
  return {
    clauses: [...clauses],
    hasIntroSplit: false,
    clauseKinds: clauses.map(() => 'other'),
  };
}

export function expandIntroLocationClauses(clauses: readonly string[]): {
  clauses: string[];
  hasIntroSplit: boolean;
} {
  const analyzed = analyzeRadioClauses(clauses);
  return { clauses: analyzed.clauses, hasIntroSplit: analyzed.hasIntroSplit };
}

export function buildClausePauseArray(
  clauseCount: number,
  hasIntroSplit: boolean,
  tuning: Pick<RadioTuningConfig, 'introToLocationPauseMs' | 'locationToFaultPauseMs'>,
): number[] {
  const gapCount = Math.max(0, clauseCount - 1);
  if (gapCount === 0) return [];
  const introPauseSec = tuning.introToLocationPauseMs / 1000;
  const locFaultPauseSec = tuning.locationToFaultPauseMs / 1000;
  if (hasIntroSplit) {
    const gaps = [introPauseSec];
    for (let i = 1; i < gapCount; i += 1) gaps.push(locFaultPauseSec);
    return gaps;
  }
  return Array.from({ length: gapCount }, () => locFaultPauseSec);
}

export interface RadioServiceCallBuild {
  readonly text: string;
  readonly clauses: readonly [string, string, string];
  readonly introId: string;
  readonly locationId: string;
  readonly faultId: string;
}

export function buildRadioServiceCall(opts: {
  themeName?: string;
  spokenName?: string;
  faultId?: FaultId | null;
  symptomLabel?: string;
  introId?: string;
  rng?: () => number;
}): RadioServiceCallBuild {
  const theme = normalizeRadioThemeName(opts.themeName, opts.spokenName);
  const faultLabel = formatRadioFaultLabel(opts.faultId, opts.symptomLabel);
  const faultText = /[.!?]$/.test(faultLabel) ? faultLabel : `${faultLabel}.`;
  const locationText = theme === 'the floor' ? 'on the floor' : `at ${theme}`;

  let chosenIntro = opts.introId
    ? ALL_RADIO_INTRO_CLAUSES.find((i) => i.id === opts.introId)
    : undefined;
  if (!chosenIntro) {
    const raw = opts.rng ? opts.rng() : Math.random();
    const idx = Math.max(
      0,
      Math.min(ALL_RADIO_INTRO_CLAUSES.length - 1, Math.floor(raw * ALL_RADIO_INTRO_CLAUSES.length)),
    );
    chosenIntro = ALL_RADIO_INTRO_CLAUSES[idx];
  }

  return {
    text: `${stripTtsMarkup(chosenIntro.text)} — ${locationText} — ${faultText}`,
    clauses: [chosenIntro.text, locationText, faultText],
    introId: chosenIntro.id,
    locationId: resolveLocationClauseId(opts.themeName, opts.spokenName),
    faultId: resolveFaultClauseId(opts.faultId),
  };
}

export function buildRadioServiceCallText(opts: {
  themeName?: string;
  spokenName?: string;
  faultId?: FaultId | null;
  symptomLabel?: string;
  introId?: string;
  rng?: () => number;
}): string {
  return buildRadioServiceCall(opts).text;
}

export interface RadioRogerCallOptions {
  readonly themeName?: string;
  readonly spokenName?: string;
  readonly locationFreeChance?: number;
  readonly rng?: () => number;
}

export interface RadioRogerCallBuild {
  readonly text: string;
  readonly clauses: readonly [string] | readonly [string, string];
  readonly locationFree: boolean;
  readonly rogerId: string;
  readonly locationId?: string;
}

export function buildRadioRogerCall(opts: RadioRogerCallOptions = {}): RadioRogerCallBuild {
  const rng = opts.rng ?? Math.random;
  const chance = clampNum(opts.locationFreeChance, ROGER_LOCATION_FREE_CHANCE, 0, 1);
  const roll = clampNum(rng(), 0, 0, 0.999999);
  if (roll < chance) {
    const idxRaw = clampNum(rng(), 0, 0, 0.999999);
    const idx = Math.max(
      0,
      Math.min(ALL_RADIO_ROGER_CLAUSES.length - 1, Math.floor(idxRaw * ALL_RADIO_ROGER_CLAUSES.length)),
    );
    const chosen = ALL_RADIO_ROGER_CLAUSES[idx];
    return {
      text: stripTtsMarkup(chosen.text),
      clauses: [chosen.text],
      locationFree: true,
      rogerId: chosen.id,
    };
  }
  const idxRaw = clampNum(rng(), 0, 0, 0.999999);
  const idx = Math.max(
    0,
    Math.min(ALL_RADIO_ROGER_OPENERS.length - 1, Math.floor(idxRaw * ALL_RADIO_ROGER_OPENERS.length)),
  );
  const opener = ALL_RADIO_ROGER_OPENERS[idx];
  const theme = normalizeRadioThemeName(opts.themeName, opts.spokenName);
  const locationText = theme === 'the floor' ? 'on the floor' : `at ${theme}`;
  return {
    text: `${stripTtsMarkup(opener.text)} — ${locationText}`,
    clauses: [opener.text, locationText],
    locationFree: false,
    rogerId: opener.id,
    locationId: resolveLocationClauseId(opts.themeName, opts.spokenName),
  };
}

export function buildRadioRogerCallText(
  optsOrRng?: RadioRogerCallOptions | (() => number),
): string {
  if (typeof optsOrRng === 'function') {
    return buildRadioRogerCall({ rng: optsOrRng }).text;
  }
  return buildRadioRogerCall(optsOrRng).text;
}

