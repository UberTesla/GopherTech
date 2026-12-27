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
  // Ambient (25 recorded clips)
  {
    id: 'amb-01',
    category: 'ambient',
    text: 'Slot tech to the floor. A patron insists the machine owed them a bonus.',
  },
  {
    id: 'amb-02',
    category: 'ambient',
    text: 'Reminder: slapping the bill validator is not an approved diagnostic step.',
  },
  {
    id: 'pa-001',
    category: 'ambient',
    text: 'Technicians are reminded not to flirt with the cocktail servers.',
  },
  {
    id: 'pa-005',
    category: 'ambient',
    text: 'Staff are reminded that the parts cage is not a personal vending machine.',
  },
  {
    id: 'pa-006',
    category: 'ambient',
    text: 'Will the technician who borrowed the good multimeter please return it today?',
  },
  {
    id: 'pa-009',
    category: 'ambient',
    text: 'Please refrain from telling guests that the machine is simply tired.',
  },
  {
    id: 'pa-016',
    category: 'ambient',
    text: 'Would the guest rubbing the glass with a lucky troll doll please remember: the RNG cannot see it.',
  },
  {
    id: 'pa-017',
    category: 'ambient',
    text: 'Patrons are reminded that threatening the cabinet will not trigger the bonus.',
  },
  {
    id: 'pa-018',
    category: 'ambient',
    text: 'Guests are kindly asked not to spit on the touchscreen for good luck.',
  },
  {
    id: 'pa-019',
    category: 'ambient',
    text: 'Will the patron blowing on the spin button please step back from the glass.',
  },
  {
    id: 'pa-021',
    category: 'ambient',
    text: 'Patrons are reminded that hammering the spin button harder does not increase the payout.',
  },
  {
    id: 'pa-026',
    category: 'ambient',
    text: 'Will the gentleman arguing with a reel machine please remember: it cannot hear you.',
  },
  {
    id: 'pa-028',
    category: 'ambient',
    text: "Would the guest waving a rabbit's foot at the ceiling camera please stop.",
  },
  {
    id: 'pa-030',
    category: 'ambient',
    text: 'Patrons are reminded that the house edge is not a personal insult.',
  },
  {
    id: 'pa-032',
    category: 'ambient',
    text: 'The casino is not responsible for lost wallets, lost tempers, or lost dignity.',
  },
  {
    id: 'pa-033',
    category: 'ambient',
    text: 'Attention guests. The complimentary coffee is hot, bitter, and best avoided.',
  },
  {
    id: 'pa-034',
    category: 'ambient',
    text: 'Please note that the carpet pattern was carefully chosen to induce mild disorientation.',
  },
  {
    id: 'pa-035',
    category: 'ambient',
    text: 'There are no clocks on the casino floor. Simply enjoy the void.',
  },
  {
    id: 'pa-036',
    category: 'ambient',
    text: 'Reminder. The restrooms are located past the machines you are currently avoiding.',
  },
  {
    id: 'pa-037',
    category: 'ambient',
    text: 'Will the owner of a damp, unlabeled casino ticket please let it go.',
  },
  {
    id: 'pa-038',
    category: 'ambient',
    text: 'Management thanks you for choosing us over a much wiser financial decision.',
  },
  {
    id: 'pa-039',
    category: 'ambient',
    text: 'Guests are reminded that the ATM charges a fee, and also judges you.',
  },
  {
    id: 'pa-040',
    category: 'ambient',
    text: 'Attention floor staff. Someone has left a half-eaten sandwich on bank nine.',
  },
  {
    id: 'pa-041',
    category: 'ambient',
    text: 'Please enjoy our relaxing ambient noise of 400 simultaneous chimes.',
  },
  {
    id: 'pa-046',
    category: 'ambient',
    text: 'Reminder: blowing dust out of a cabinet only moves it onto the carpet.',
  },

  // Chaos (15 recorded clips)
  {
    id: 'pa-008',
    category: 'chaos',
    text: 'Hiding in the break room will not make the candle stop flashing.',
  },
  {
    id: 'pa-010',
    category: 'chaos',
    text: 'Attention staff: smelling ozone is not a valid reason for an early lunch.',
  },
  {
    id: 'pa-011',
    category: 'chaos',
    text: 'Technicians are reminded not to swap working boards just to see what happens.',
  },
  {
    id: 'pa-012',
    category: 'chaos',
    text: 'Will the trainee pairing on bank four please stop guessing and ask someone.',
  },
  {
    id: 'pa-014',
    category: 'chaos',
    text: 'Please do not leave loose screws on top of the cabinets... again.',
  },
  {
    id: 'pa-023',
    category: 'chaos',
    text: 'Please do not unplug a neighboring cabinet to charge your telephone.',
  },
  {
    id: 'pa-024',
    category: 'chaos',
    text: 'Guests are reminded that the machine is not warm. It is merely overheating.',
  },
  {
    id: 'pa-025',
    category: 'chaos',
    text: 'Patrons are asked not to pour their complimentary drinks into the bill validator.',
  },
  {
    id: 'pa-043',
    category: 'chaos',
    text: 'Cage update: we are officially out of spares and running purely on hope.',
  },
  {
    id: 'pa-044',
    category: 'chaos',
    text: 'Technicians are reminded that the core bin is not a spare parts library.',
  },
  {
    id: 'pa-045',
    category: 'chaos',
    text: 'We are currently out of thermal printer paper. Again.',
  },
  {
    id: 'pa-047',
    category: 'chaos',
    text: 'The bench queue is currently full. Please break fewer things.',
  },
  {
    id: 'pa-048',
    category: 'chaos',
    text: 'Will whoever ordered 40 of the wrong power supplies please report to the cage.',
  },
  {
    id: 'pa-049',
    category: 'chaos',
    text: 'Attention staff: yes, the new parts shipment is still delayed.',
  },
  {
    id: 'pa-050',
    category: 'chaos',
    text: 'Technicians are reminded to label broken boards before returning them to the shelf.',
  },

  // Shady (5 recorded clips)
  {
    id: 'pa-003',
    category: 'shady',
    text: 'Technicians are asked to stop hiding dead bills inside the dropbox.',
  },
  {
    id: 'pa-004',
    category: 'shady',
    text: 'Please remember that electrical tape is not a structural repair.',
  },
  {
    id: 'pa-007',
    category: 'shady',
    text: 'Technicians are advised to close the logic door before walking away.',
  },
  {
    id: 'pa-015',
    category: 'shady',
    text: 'Staff are kindly asked to stop rolling their eyes in view of surveillance.',
  },
  {
    id: 'pa-042',
    category: 'shady',
    text: 'Reminder: all complaints should be written neatly and placed directly into the shredder.',
  },

  // Win (1 recorded clip + 3 TTS fallback)
  {
    id: 'pa-027',
    category: 'win',
    text: 'Guests are advised that watching someone else win does not entitle them to a turn.',
  },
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

  // Rush (1 recorded clip + 3 TTS fallback)
  {
    id: 'pa-022',
    category: 'rush',
    text: 'Would the guest holding three machines with empty cups please choose.',
  },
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

  // Shift (2 recorded clips + 3 TTS fallback)
  {
    id: 'pa-013',
    category: 'shift',
    text: 'Bench technicians are reminded that they are occasionally allowed to see daylight.',
  },
  {
    id: 'pa-031',
    category: 'shift',
    text: 'Management would like to remind everyone that morale is currently mandatory.',
  },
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

  // Fortress (3 TTS fallback)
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
