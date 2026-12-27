import type { FaultId } from '../sim/types';
import {
  formatRadioFaultLabel,
  normalizeRadioThemeName,
  resolveFaultClauseId,
  resolveLocationClauseId,
  stripTtsMarkup,
} from './radioClauses';

export const FALLBACK_CALLER_LABELS = ['Floor', 'Dispatch'] as const;

export interface ExchangeVariationHistory {
  turn1: number | null;
  turn2: number | null;
  turn3a: number | null;
  turn4: number | null;
}

export type RadioExchangeTurnNumber = 1 | 2 | 3 | 4;
export type RadioExchangeRole = 'caller' | 'tech';

export interface RadioExchangeTurnSpec {
  readonly turn: RadioExchangeTurnNumber;
  readonly speaker: RadioExchangeRole;
  readonly speakerLabel: string;
  /** Raw clauses sent to Kokoro synthesis (1 clip for Turns 1, 2, 4; 2 clips for Turn 3). */
  readonly clauses: readonly string[];
  /** Sanitized display text shown in captions and logs. */
  readonly text: string;
  readonly variationIndex: number;
}

export interface FourPartRadioExchange {
  readonly callerLabel: string;
  readonly techLabel: string;
  readonly locationLabel: string;
  readonly locationId: string;
  readonly faultId: string;
  readonly faultText: string;
  readonly isFloor: boolean;
  readonly turn2Index: number;
  readonly turn4Index: number;
  readonly turns: readonly [
    RadioExchangeTurnSpec,
    RadioExchangeTurnSpec,
    RadioExchangeTurnSpec,
    RadioExchangeTurnSpec,
  ];
}

export interface BuildFourPartExchangeOptions {
  readonly callerName?: string | null;
  readonly fallbackCaller?: string;
  readonly techName?: string | null;
  readonly themeName?: string;
  readonly spokenName?: string;
  readonly faultId?: FaultId | null;
  readonly symptomLabel?: string;
  readonly rng?: () => number;
  readonly history?: ExchangeVariationHistory;
}

export const EXCHANGE_TURN1_TEMPLATES: readonly ((caller: string) => string)[] = [
  (caller) => `${caller} to available tech.`,
  (caller) => `Hey, ${caller} to any available tech.`,
  (caller) => `${caller} to slot tech.`,
  (caller) => `Calling available tech, this is ${caller}.`,
  (caller) => `${caller} to available tech, copy?`,
  (caller) => `Available tech, this is ${caller}.`,
];

export const EXCHANGE_TURN2_TEMPLATES: readonly ((caller: string, tech: string) => string)[] = [
  (caller) => `Go ahead, ${caller}.`,
  () => 'Go ahead.',
  () => 'Yeah, go ahead.',
  (_caller, tech) => `Go for ${tech}.`,
  () => "I'm open, go ahead.",
  () => 'Go ahead, send it.',
];

export const EXCHANGE_TURN3A_TEMPLATES: readonly ((loc: string, isFloor: boolean) => string)[] = [
  (loc, isFloor) => (isFloor ? 'Can I get you out on the floor?' : `Can I get you to ${loc}?`),
  (loc, isFloor) => (isFloor ? 'Need a hand out on the floor.' : `Need a hand at ${loc}.`),
  (loc, isFloor) => (isFloor ? 'Got one down on the floor.' : `Got one down at ${loc}.`),
  (loc, isFloor) => (isFloor ? 'Can you check out the floor?' : `Can you check out ${loc}?`),
  (loc, isFloor) =>
    isFloor ? 'Head out to the floor when you can.' : `Head over to ${loc} when you can.`,
];

export const EXCHANGE_TURN4_TEMPLATES: readonly ((loc: string, isFloor: boolean) => string)[] = [
  (loc, isFloor) => (isFloor ? 'Copy, heading to the floor.' : `Copy, ${loc}.`),
  (loc, isFloor) => (isFloor ? 'Copy that, heading out.' : `Copy that, ${loc}.`),
  (loc, isFloor) => (isFloor ? 'Roger, on my way.' : `Roger, ${loc}.`),
  (loc, isFloor) => (isFloor ? 'Ten-four, heading over.' : `Ten-four, ${loc}.`),
  (loc, isFloor) => (isFloor ? 'Got it, on my way.' : `Got it, ${loc}.`),
  (loc, isFloor) => (isFloor ? 'Copy, on my way now.' : `Copy ${loc}, on my way.`),
];

const defaultVariationHistory: ExchangeVariationHistory = {
  turn1: null,
  turn2: null,
  turn3a: null,
  turn4: null,
};

export function resetExchangeVariationHistory(): void {
  defaultVariationHistory.turn1 = null;
  defaultVariationHistory.turn2 = null;
  defaultVariationHistory.turn3a = null;
  defaultVariationHistory.turn4 = null;
}

export function extractFirstName(fullName?: string | null, fallback = 'Floor'): string {
  const trimmed = (fullName ?? '').trim();
  if (!trimmed) return fallback;
  const firstToken = trimmed.split(/\s+/)[0] ?? '';
  const cleaned = firstToken.replace(/[.,!?;:]+$/g, '').trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

function clampUnitRng(rng: () => number): number {
  const raw = rng();
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(0.999999, raw));
}

/**
 * Picks a variation index uniformly at random from `rng` before checking any
 * cache (zero cache bias), avoiding an immediate back-to-back repeat when
 * two or more variations exist.
 */
export function pickUnbiasedVariationIndex(
  count: number,
  lastIndex?: number | null,
  rng: () => number = Math.random,
): number {
  if (count <= 1) return 0;
  const r = clampUnitRng(rng);
  if (
    typeof lastIndex === 'number' &&
    Number.isInteger(lastIndex) &&
    lastIndex >= 0 &&
    lastIndex < count
  ) {
    const offset = Math.floor(r * (count - 1));
    return offset >= lastIndex ? offset + 1 : offset;
  }
  return Math.floor(r * count);
}

export function buildFourPartRadioExchange(
  opts: BuildFourPartExchangeOptions = {},
): FourPartRadioExchange {
  const rng = opts.rng ?? Math.random;
  const history = opts.history ?? defaultVariationHistory;

  const rawCaller = (opts.callerName ?? '').trim();
  let callerLabel: string;
  if (rawCaller.length > 0) {
    callerLabel = extractFirstName(rawCaller, FALLBACK_CALLER_LABELS[0]);
  } else if (opts.fallbackCaller && opts.fallbackCaller.trim().length > 0) {
    callerLabel = extractFirstName(opts.fallbackCaller, FALLBACK_CALLER_LABELS[0]);
  } else {
    const fbIdx = Math.floor(clampUnitRng(rng) * FALLBACK_CALLER_LABELS.length);
    callerLabel = FALLBACK_CALLER_LABELS[fbIdx];
  }

  const techLabel = extractFirstName(opts.techName, 'Tech');
  const locationLabel = normalizeRadioThemeName(opts.themeName, opts.spokenName);
  const isFloor = locationLabel === 'the floor';
  const faultLabel = formatRadioFaultLabel(opts.faultId, opts.symptomLabel);
  const faultText = /[.!?]$/.test(faultLabel) ? faultLabel : `${faultLabel}.`;

  const turn1Index = pickUnbiasedVariationIndex(EXCHANGE_TURN1_TEMPLATES.length, history.turn1, rng);
  const turn2Index = pickUnbiasedVariationIndex(EXCHANGE_TURN2_TEMPLATES.length, history.turn2, rng);
  const turn3aIndex = pickUnbiasedVariationIndex(
    EXCHANGE_TURN3A_TEMPLATES.length,
    history.turn3a,
    rng,
  );
  const turn4Index = pickUnbiasedVariationIndex(EXCHANGE_TURN4_TEMPLATES.length, history.turn4, rng);

  history.turn1 = turn1Index;
  history.turn2 = turn2Index;
  history.turn3a = turn3aIndex;
  history.turn4 = turn4Index;

  const t1Raw = EXCHANGE_TURN1_TEMPLATES[turn1Index](callerLabel);
  const t2Raw = EXCHANGE_TURN2_TEMPLATES[turn2Index](callerLabel, techLabel);
  const t3aRaw = EXCHANGE_TURN3A_TEMPLATES[turn3aIndex](locationLabel, isFloor);
  const t4Raw = EXCHANGE_TURN4_TEMPLATES[turn4Index](locationLabel, isFloor);

  const turn1: RadioExchangeTurnSpec = {
    turn: 1,
    speaker: 'caller',
    speakerLabel: callerLabel,
    clauses: [t1Raw],
    text: stripTtsMarkup(t1Raw),
    variationIndex: turn1Index,
  };
  const turn2: RadioExchangeTurnSpec = {
    turn: 2,
    speaker: 'tech',
    speakerLabel: techLabel,
    clauses: [t2Raw],
    text: stripTtsMarkup(t2Raw),
    variationIndex: turn2Index,
  };
  const turn3: RadioExchangeTurnSpec = {
    turn: 3,
    speaker: 'caller',
    speakerLabel: callerLabel,
    clauses: [t3aRaw, faultText],
    text: `${stripTtsMarkup(t3aRaw)} — ${stripTtsMarkup(faultText)}`,
    variationIndex: turn3aIndex,
  };
  const turn4: RadioExchangeTurnSpec = {
    turn: 4,
    speaker: 'tech',
    speakerLabel: techLabel,
    clauses: [t4Raw],
    text: stripTtsMarkup(t4Raw),
    variationIndex: turn4Index,
  };

  return {
    callerLabel,
    techLabel,
    locationLabel,
    locationId: resolveLocationClauseId(opts.themeName, opts.spokenName),
    faultId: resolveFaultClauseId(opts.faultId),
    faultText,
    isFloor,
    turn2Index,
    turn4Index,
    turns: [turn1, turn2, turn3, turn4],
  };
}

export function rebuildExchangeTechTurns(
  exchange: FourPartRadioExchange,
  techName?: string | null,
): {
  readonly techLabel: string;
  readonly turn2: RadioExchangeTurnSpec;
  readonly turn4: RadioExchangeTurnSpec;
} {
  const techLabel = extractFirstName(techName, 'Tech');
  const t2Raw = EXCHANGE_TURN2_TEMPLATES[exchange.turn2Index](exchange.callerLabel, techLabel);
  const t4Raw = EXCHANGE_TURN4_TEMPLATES[exchange.turn4Index](
    exchange.locationLabel,
    exchange.isFloor,
  );
  return {
    techLabel,
    turn2: {
      turn: 2,
      speaker: 'tech',
      speakerLabel: techLabel,
      clauses: [t2Raw],
      text: stripTtsMarkup(t2Raw),
      variationIndex: exchange.turn2Index,
    },
    turn4: {
      turn: 4,
      speaker: 'tech',
      speakerLabel: techLabel,
      clauses: [t4Raw],
      text: stripTtsMarkup(t4Raw),
      variationIndex: exchange.turn4Index,
    },
  };
}

export interface ExchangeScriptRunnerDeps {
  readonly startAtTurn?: 1 | 3;
  readonly isCancelled: () => boolean;
  readonly hasTech: () => boolean;
  readonly sleep: (ms: number) => Promise<void>;
  readonly getTurn1To2PauseMs: () => number;
  readonly getTurn2To3PauseMs: () => number;
  readonly getTurn3To4PauseMs: () => number;
  readonly playTurn: (turn: 1 | 2 | 3 | 4) => Promise<void>;
  readonly onConfirmed?: () => void;
}

/**
 * Pure state-machine runner for 4-part two-way exchanges (or 2-turn manual
 * dispatch starting at Turn 3), cleanly skipping Turn 2/4 when no tech is
 * available and dropping remaining turns immediately on cancellation.
 */
export async function runRadioExchangeScript(
  deps: ExchangeScriptRunnerDeps,
): Promise<{ readonly playedTurns: readonly (1 | 2 | 3 | 4)[]; readonly confirmed: boolean }> {
  const played: (1 | 2 | 3 | 4)[] = [];
  let confirmed = false;
  const startAtTurn = deps.startAtTurn ?? 1;

  if (startAtTurn === 3) {
    if (deps.isCancelled()) return { playedTurns: played, confirmed };
    await deps.playTurn(3);
    played.push(3);
    if (deps.isCancelled() || !deps.hasTech()) {
      return { playedTurns: played, confirmed };
    }
    await deps.sleep(deps.getTurn3To4PauseMs());
    if (deps.isCancelled() || !deps.hasTech()) {
      return { playedTurns: played, confirmed };
    }
    confirmed = true;
    deps.onConfirmed?.();
    await deps.playTurn(4);
    played.push(4);
    return { playedTurns: played, confirmed };
  }

  // Turn 1 — Hail (Caller)
  if (deps.isCancelled()) return { playedTurns: played, confirmed };
  await deps.playTurn(1);
  played.push(1);

  await deps.sleep(deps.getTurn1To2PauseMs());
  if (deps.isCancelled()) return { playedTurns: played, confirmed };

  // Zero-tech fallback: do not hang waiting for Turn 2; send unacknowledged Turn 3 only.
  if (!deps.hasTech()) {
    await deps.playTurn(3);
    played.push(3);
    return { playedTurns: played, confirmed };
  }

  // Turn 2 — Go Ahead (Tech)
  await deps.playTurn(2);
  played.push(2);

  await deps.sleep(deps.getTurn2To3PauseMs());
  if (deps.isCancelled()) return { playedTurns: played, confirmed };

  // Turn 3 — Dispatch Location + Fault (Caller)
  await deps.playTurn(3);
  played.push(3);

  await deps.sleep(deps.getTurn3To4PauseMs());
  if (deps.isCancelled() || !deps.hasTech()) {
    return { playedTurns: played, confirmed };
  }

  // Turn 4 — Confirm (Tech)
  confirmed = true;
  deps.onConfirmed?.();
  await deps.playTurn(4);
  played.push(4);
  return { playedTurns: played, confirmed };
}
