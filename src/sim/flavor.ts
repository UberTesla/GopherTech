import type { SimState } from './types';

export type PaCategory = 'ambient' | 'chaos' | 'win' | 'shady' | 'rush' | 'shift' | 'fortress';
export type PaPriority = 'low' | 'high';
export type MicroBarkCategory = 'tilt' | 'jackpot' | 'clutch' | 'shady' | 'hot' | 'calm';

export interface PaLineDef {
  readonly id: string;
  readonly category: PaCategory;
  readonly text: string;
}

export interface ActivePaMessage {
  readonly id: string;
  readonly text: string;
  readonly category: PaCategory;
  readonly priority: PaPriority;
  readonly expiresAt: number;
}

export interface PaState {
  current?: ActivePaMessage;
  recentIds: string[];
  lastEmittedAt: number;
  lastByCategory: Partial<Record<PaCategory, number>>;
  nextAmbientAt?: number;
}

export const PA_CATEGORIES: readonly PaCategory[] = [
  'ambient',
  'chaos',
  'win',
  'shady',
  'rush',
  'shift',
  'fortress',
];

export const PA_TUNING = {
  lowCooldownSec: 18,
  highCooldownSec: 6,
  categoryCooldownSec: 40,
  recentWindow: 6,
  displayDurationSec: 6.5,
  ambientMinIntervalSec: 65,
  ambientMaxIntervalSec: 90,
} as const;

export const PA_LINES: readonly PaLineDef[] = [
  // Ambient (4)
  {
    id: 'amb-01',
    category: 'ambient',
    text: 'Slot technician required on the floor. A guest insists the machine owes them a bonus... it does not.',
  },
  {
    id: 'amb-02',
    category: 'ambient',
    text: 'Patrons are kindly reminded that slapping the bill validator is not an approved diagnostic step... Thank you.',
  },
  {
    id: 'amb-03',
    category: 'ambient',
    text: 'Would staff please stop leaving coffee cups on the drop buckets... Management would prefer dry currency.',
  },
  {
    id: 'amb-04',
    category: 'ambient',
    text: 'For your comfort, the carpet pattern was carefully selected to conceal spills... and hope.',
  },

  // Chaos (4)
  {
    id: 'cha-01',
    category: 'chaos',
    text: 'Repeat call logged. Apparently, it booted fine for ten seconds was not a permanent solution.',
  },
  {
    id: 'cha-02',
    category: 'chaos',
    text: 'Attention guests: please disregard the flickering lights. The cabinets have always communicated like that.',
  },
  {
    id: 'cha-03',
    category: 'chaos',
    text: 'A replacement board has been promoted to paperweight... Please update the core bin accordingly.',
  },
  {
    id: 'cha-04',
    category: 'chaos',
    text: 'A cabinet has entered interpretive error mode. Technicians, please bring a multimeter... and patience.',
  },

  // Win (3)
  {
    id: 'win-01',
    category: 'win',
    text: 'Congratulations to our latest hand-pay winner... Somebody has temporarily defeated mathematics.',
  },
  {
    id: 'win-02',
    category: 'win',
    text: 'Jackpot lockup on the floor. Attendants, please approach quickly... and smile as if this was budgeted.',
  },
  {
    id: 'win-03',
    category: 'win',
    text: 'High-limit bell ringing. The main cage is presently checking behind the filing cabinets... Thank you.',
  },

  // Shady (4)
  {
    id: 'sha-01',
    category: 'shady',
    text: 'Coin test failed. Somewhere upstairs, a compliance binder has burst into polite flames.',
  },
  {
    id: 'sha-02',
    category: 'shady',
    text: 'Gaming Control would like a brief word on the floor... Kindly stop hiding the red pen.',
  },
  {
    id: 'sha-03',
    category: 'shady',
    text: 'Another regulatory fine has been recorded. Please consider it continuing education... at full price.',
  },
  {
    id: 'sha-04',
    category: 'shady',
    text: 'Gentle reminder to engineering: looks close enough is not admissible during an audit... Thank you.',
  },

  // Rush (3)
  {
    id: 'rus-01',
    category: 'rush',
    text: 'V I P guests are entering the floor. Please conceal the squeaky stools... and look expensive.',
  },
  {
    id: 'rus-02',
    category: 'rush',
    text: 'A high-roller coach has just arrived. Staff are kindly asked to appear busy... and moderately competent.',
  },
  {
    id: 'rus-03',
    category: 'rush',
    text: 'Floor traffic is spiking. Cocktail servers have been temporarily upgraded... to miracle workers.',
  },

  // Shift (3)
  {
    id: 'shf-01',
    category: 'shift',
    text: 'Shift change approaching. Passing the exact same intermittent cabinet to the next crew... is tradition.',
  },
  {
    id: 'shf-02',
    category: 'shift',
    text: 'Notice to the incoming shift: yes, the break room fridge still contains... unidentified biology.',
  },
  {
    id: 'shf-03',
    category: 'shift',
    text: 'Watch handoff complete. Please brief your relief before sprint-walking to the car park... Thank you.',
  },

  // Fortress (3)
  {
    id: 'for-01',
    category: 'fortress',
    text: 'Another shift survived with zero manual intervention... Management accepts full responsibility.',
  },
  {
    id: 'for-02',
    category: 'fortress',
    text: 'Every cabinet is humming nicely. Technicians may resume staring thoughtfully... at schematics.',
  },
  {
    id: 'for-03',
    category: 'fortress',
    text: 'Floor uptime is suspiciously high. Nobody touch a single harness... Please.',
  },
];

export const MICRO_BARKS: Readonly<Record<MicroBarkCategory, readonly string[]>> = {
  tilt: ['It was warm!', 'Rigged!', 'Eat my bill!', 'Come on!'],
  jackpot: ['One more!', 'Finally!', 'Drinks on me!', 'Boom!'],
  clutch: ['Still good!', 'Clean save!', 'Fixed it!', 'Nailed it.'],
  shady: ["Don't tell Gaming.", 'Red pen time.', 'Oops.', 'Just sign it.'],
  hot: ['Heating up!', 'Keep spinning!', 'Nice streak!', 'So close!'],
  calm: ['Runs smooth.', 'All quiet.', 'Steady floor.', 'Easy shift.'],
};

export function ensurePaState(state: SimState): PaState {
  if (!state.paState) {
    state.paState = {
      recentIds: [],
      lastEmittedAt: -Infinity,
      lastByCategory: {},
    };
  }
  return state.paState;
}

export function pickPaLine(
  category: PaCategory,
  recentIds: readonly string[],
  rng: () => number = Math.random,
): PaLineDef {
  const categoryPool = PA_LINES.filter((line) => line.category === category);
  const blocked = new Set(recentIds.slice(-PA_TUNING.recentWindow));
  const fresh = categoryPool.filter((line) => !blocked.has(line.id));
  const pool = fresh.length > 0 ? fresh : categoryPool;
  const idx = Math.max(0, Math.min(pool.length - 1, Math.floor(rng() * pool.length)));
  return pool[idx];
}

export function pickMicroBark(
  category: MicroBarkCategory,
  rng: () => number = Math.random,
): string {
  const pool = MICRO_BARKS[category];
  const idx = Math.max(0, Math.min(pool.length - 1, Math.floor(rng() * pool.length)));
  return pool[idx];
}

export function emitPaLine(
  state: SimState,
  category: PaCategory,
  opts?: { priority?: PaPriority; nowSec?: number; force?: boolean; rng?: () => number },
): ActivePaMessage | null {
  const priority: PaPriority = opts?.priority ?? 'low';
  const nowSec = opts?.nowSec ?? state.elapsedSec;
  const pa = ensurePaState(state);

  if (!opts?.force) {
    if (pa.current && pa.current.priority === 'high' && nowSec < pa.current.expiresAt && priority === 'low') {
      return null;
    }
    const minGap = priority === 'high' ? PA_TUNING.highCooldownSec : PA_TUNING.lowCooldownSec;
    if (nowSec - pa.lastEmittedAt < minGap) {
      return null;
    }
    const lastCat = pa.lastByCategory[category];
    if (lastCat !== undefined && nowSec - lastCat < PA_TUNING.categoryCooldownSec) {
      return null;
    }
  }

  const line = pickPaLine(category, pa.recentIds, opts?.rng ?? Math.random);
  const message: ActivePaMessage = {
    id: line.id,
    text: line.text,
    category,
    priority,
    expiresAt: nowSec + PA_TUNING.displayDurationSec,
  };
  pa.current = message;
  pa.recentIds = [...pa.recentIds, line.id].slice(-PA_TUNING.recentWindow);
  pa.lastEmittedAt = nowSec;
  pa.lastByCategory[category] = nowSec;
  return message;
}

export function tickPaQueue(state: SimState, rng: () => number = Math.random): void {
  const pa = ensurePaState(state);
  const nowSec = state.elapsedSec;
  if (pa.current && nowSec >= pa.current.expiresAt) {
    pa.current = undefined;
  }
  if (pa.nextAmbientAt === undefined) {
    pa.nextAmbientAt =
      nowSec +
      PA_TUNING.ambientMinIntervalSec +
      rng() * (PA_TUNING.ambientMaxIntervalSec - PA_TUNING.ambientMinIntervalSec);
    return;
  }
  if (!pa.current && nowSec >= pa.nextAmbientAt) {
    emitPaLine(state, 'ambient', { priority: 'low', nowSec, rng });
    pa.nextAmbientAt =
      nowSec +
      PA_TUNING.ambientMinIntervalSec +
      rng() * (PA_TUNING.ambientMaxIntervalSec - PA_TUNING.ambientMinIntervalSec);
  }
}
