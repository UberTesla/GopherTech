import { describe, expect, it } from 'vitest';
import type { FaultId } from '../sim/types';
import { ALL_RADIO_FAULT_CLAUSES, stripTtsMarkup } from './radioClauses';
import {
  EXCHANGE_TURN1_TEMPLATES,
  EXCHANGE_TURN2_TEMPLATES,
  EXCHANGE_TURN3A_TEMPLATES,
  EXCHANGE_TURN4_TEMPLATES,
  FALLBACK_CALLER_LABELS,
  buildFourPartRadioExchange,
  extractFirstName,
  pickUnbiasedVariationIndex,
  resetExchangeVariationHistory,
  runRadioExchangeScript,
} from './radioExchange';
import type { ExchangeVariationHistory } from './radioExchange';

const ALL_FAULT_IDS: readonly FaultId[] = [
  'TITO_PAPER_OUT',
  'TITO_JAM',
  'BILL_VAL_JAM',
  'BILL_VAL_FAIL',
  'DOOR_OPEN_TILT',
  'BUTTON_STUCK',
  'TOUCH_DRIFT',
  'TOUCH_DEAD',
  'PSU_FAULT',
  'RAM_CLEAR_TILT',
];

function makeSeqRng(values: readonly number[]): () => number {
  let idx = 0;
  return () => {
    const val = values[Math.min(idx, values.length - 1)];
    idx += 1;
    return val;
  };
}

function makeFreshHistory(): ExchangeVariationHistory {
  return { turn1: null, turn2: null, turn3a: null, turn4: null };
}

describe('radioExchange 4-part two-way exchange builder & runner', () => {
  it('extracts first names only and uses caller fallback labels cleanly', () => {
    expect(extractFirstName('Sarah Jenkins')).toBe('Sarah');
    expect(extractFirstName('  Mike,  Rivera ')).toBe('Mike');
    expect(extractFirstName('', 'Floor')).toBe('Floor');
    expect(extractFirstName(null, 'Dispatch')).toBe('Dispatch');
    expect(extractFirstName('   ')).toBe('Floor');

    resetExchangeVariationHistory();
    const named = buildFourPartRadioExchange({
      callerName: 'Sarah Jenkins',
      techName: 'Mike Rivera',
      themeName: 'Dragon Link™',
      faultId: 'BILL_VAL_JAM',
      rng: makeSeqRng([0, 0, 0, 0]),
      history: makeFreshHistory(),
    });
    expect(named.callerLabel).toBe('Sarah');
    expect(named.techLabel).toBe('Mike');
    expect(named.turns.length).toBe(4);
    expect(named.turns[0].speaker).toBe('caller');
    expect(named.turns[1].speaker).toBe('tech');
    expect(named.turns[2].speaker).toBe('caller');
    expect(named.turns[3].speaker).toBe('tech');
    expect(named.turns[2].clauses.length).toBe(2);
    expect(named.turns[2].clauses[0]).toContain('Dragon Link');
    expect(named.turns[2].clauses[1]).toBe('bill acceptor is jammed.');
    for (const t of named.turns) {
      expect(t.text).not.toContain('Jenkins');
      expect(t.text).not.toContain('Rivera');
      expect(t.text).not.toMatch(/\[[^\]]+\]\([^)]+\)/);
    }

    const fallbackFloor = buildFourPartRadioExchange({
      callerName: null,
      techName: 'Casey Stone',
      themeName: undefined,
      faultId: 'PSU_FAULT',
      rng: makeSeqRng([0.1, 0, 0, 0, 0]),
      history: makeFreshHistory(),
    });
    expect(FALLBACK_CALLER_LABELS).toContain(fallbackFloor.callerLabel);
    expect(fallbackFloor.callerLabel).toBe('Floor');
    expect(fallbackFloor.isFloor).toBe(true);
    expect(fallbackFloor.techLabel).toBe('Casey');

    const fallbackDispatch = buildFourPartRadioExchange({
      callerName: '   ',
      rng: makeSeqRng([0.9, 0, 0, 0, 0]),
      history: makeFreshHistory(),
    });
    expect(fallbackDispatch.callerLabel).toBe('Dispatch');
  });

  it('never ends any standalone turn, Turn 3a prompt, or Turn 3b fault with a dangling preposition', () => {
    const dangling = /\b(to|at|on|for|in|by)$/i;
    const check = (raw: string): void => {
      const cleaned = stripTtsMarkup(raw).replace(/[.!?,;:\s]+$/g, '');
      expect(cleaned).not.toMatch(dangling);
    };

    for (const tpl of EXCHANGE_TURN1_TEMPLATES) {
      check(tpl('Sarah'));
      check(tpl('Floor'));
      check(tpl('Dispatch'));
    }
    for (const tpl of EXCHANGE_TURN2_TEMPLATES) {
      check(tpl('Sarah', 'Mike'));
    }
    for (const tpl of EXCHANGE_TURN3A_TEMPLATES) {
      check(tpl('Dragon Link', false));
      check(tpl('the floor', true));
    }
    for (const tpl of EXCHANGE_TURN4_TEMPLATES) {
      check(tpl('Dragon Link', false));
      check(tpl('the floor', true));
    }
    for (const fault of ALL_RADIO_FAULT_CLAUSES) {
      check(fault.text);
    }
    for (const faultId of ALL_FAULT_IDS) {
      const ex = buildFourPartRadioExchange({
        callerName: 'Sarah',
        techName: 'Mike',
        themeName: 'Dragon Link',
        faultId,
        rng: () => 0,
        history: makeFreshHistory(),
      });
      check(ex.turns[2].clauses[0]);
      check(ex.turns[2].clauses[1]);
    }
  });

  it('picks variation indices uniformly from rng without cache bias and avoids back-to-back repeats', () => {
    expect(pickUnbiasedVariationIndex(1, 0, () => 0.99)).toBe(0);
    expect(pickUnbiasedVariationIndex(0, null, () => 0.5)).toBe(0);

    // Uniform spread across all slots when no previous index exists
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60; i += 1) {
      const r = (i + 0.5) / 60;
      const idx = pickUnbiasedVariationIndex(6, null, () => r);
      counts[idx] += 1;
    }
    expect(counts).toEqual([10, 10, 10, 10, 10, 10]);

    // Never repeats immediately when count >= 2
    let last: number | null = 2;
    for (let i = 0; i < 30; i += 1) {
      const r = (i % 5) / 5;
      const next = pickUnbiasedVariationIndex(6, last, () => r);
      expect(next).not.toBe(last);
      last = next;
    }

    // Two-call builder sequence with identical rng avoids repeating any turn index back-to-back
    const history = makeFreshHistory();
    const first = buildFourPartRadioExchange({
      callerName: 'Sarah',
      techName: 'Mike',
      rng: () => 0.2,
      history,
    });
    const second = buildFourPartRadioExchange({
      callerName: 'Sarah',
      techName: 'Mike',
      rng: () => 0.2,
      history,
    });
    expect(second.turns[0].variationIndex).not.toBe(first.turns[0].variationIndex);
    expect(second.turns[1].variationIndex).not.toBe(first.turns[1].variationIndex);
    expect(second.turns[2].variationIndex).not.toBe(first.turns[2].variationIndex);
    expect(second.turns[3].variationIndex).not.toBe(first.turns[3].variationIndex);
  });

  it('runs full 4-part, zero-tech fallback, manual 2-turn, and mid-exchange cancel paths cleanly', async () => {
    // 1. Full 4-part call confirms strictly once
    const fullSleeps: number[] = [];
    let fullConfirms = 0;
    const fullRes = await runRadioExchangeScript({
      isCancelled: () => false,
      hasTech: () => true,
      sleep: async (ms) => {
        fullSleeps.push(ms);
      },
      getTurn1To2PauseMs: () => 600,
      getTurn2To3PauseMs: () => 350,
      getTurn3To4PauseMs: () => 500,
      playTurn: async () => undefined,
      onConfirmed: () => {
        fullConfirms += 1;
      },
    });
    expect(fullRes).toEqual({ playedTurns: [1, 2, 3, 4], confirmed: true });
    expect(fullSleeps).toEqual([600, 350, 500]);
    expect(fullConfirms).toBe(1);

    // 2. Zero-tech fallback skips Turn 2 and Turn 4 (plays Turn 1 + Turn 3 only)
    let noTechConfirms = 0;
    const noTechRes = await runRadioExchangeScript({
      isCancelled: () => false,
      hasTech: () => false,
      sleep: async () => undefined,
      getTurn1To2PauseMs: () => 500,
      getTurn2To3PauseMs: () => 300,
      getTurn3To4PauseMs: () => 400,
      playTurn: async () => undefined,
      onConfirmed: () => {
        noTechConfirms += 1;
      },
    });
    expect(noTechRes).toEqual({ playedTurns: [1, 3], confirmed: false });
    expect(noTechConfirms).toBe(0);

    // 3. Mid-exchange cancellation after Turn 2 drops Turn 3 & Turn 4 and never confirms
    let cancelled = false;
    let cancelConfirms = 0;
    const cancelRes = await runRadioExchangeScript({
      isCancelled: () => cancelled,
      hasTech: () => true,
      sleep: async () => undefined,
      getTurn1To2PauseMs: () => 10,
      getTurn2To3PauseMs: () => 10,
      getTurn3To4PauseMs: () => 10,
      playTurn: async (turn) => {
        if (turn === 2) cancelled = true;
      },
      onConfirmed: () => {
        cancelConfirms += 1;
      },
    });
    expect(cancelRes).toEqual({ playedTurns: [1, 2], confirmed: false });
    expect(cancelConfirms).toBe(0);

    // 4. Manual 2-turn dispatch starts at Turn 3 and confirms strictly once
    let manualConfirms = 0;
    const manualRes = await runRadioExchangeScript({
      startAtTurn: 3,
      isCancelled: () => false,
      hasTech: () => true,
      sleep: async () => undefined,
      getTurn1To2PauseMs: () => 500,
      getTurn2To3PauseMs: () => 300,
      getTurn3To4PauseMs: () => 450,
      playTurn: async () => undefined,
      onConfirmed: () => {
        manualConfirms += 1;
      },
    });
    expect(manualRes).toEqual({ playedTurns: [3, 4], confirmed: true });
    expect(manualConfirms).toBe(1);

    // 5. Manual 2-turn dispatch cancelled after Turn 3 drops Turn 4
    let manualCancelled = false;
    const manualCancelRes = await runRadioExchangeScript({
      startAtTurn: 3,
      isCancelled: () => manualCancelled,
      hasTech: () => true,
      sleep: async () => undefined,
      getTurn1To2PauseMs: () => 500,
      getTurn2To3PauseMs: () => 300,
      getTurn3To4PauseMs: () => 450,
      playTurn: async (turn) => {
        if (turn === 3) manualCancelled = true;
      },
    });
    expect(manualCancelRes).toEqual({ playedTurns: [3], confirmed: false });
  });
});
