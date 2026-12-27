import type { CabinetModelId, CompKind, DenomValue, GridPos, Patron, PatronTier, SimEventKind, SimState } from './types';
import { appendPatronLog, appendTechLog } from './activityLog';
import { appendStaffLog } from './staffLog';
import { getEffectiveDenom } from './cabinetConfig';
import { findCabinetInteractionTile, getCabinetDisplayName } from './cabinets';
import { getEffectiveDrinkCompBonus } from './floorEventConfig';
import { runCoinTest } from './hrCompliance';
import { isHardOosBlocker, promotePendingOosOnSeatClear } from './machineOos';
import { recordOpsMetric } from './metrics';
import { assignTechToMachine, releaseTechAssignments } from './overrides';
import { tryStartBenchRefurb } from './parts';
import { findNearestWalkableAdjacent, findPath, isInBounds, isWalkableTile, manhattanDistance } from './pathfinding';
import { sendPatronLeaving } from './patron';
import { POLICY_TUNING, getEffectiveAutoCompMode } from './policyConfig';
import { isSupportRole } from './roomConfig';
import { recordShiftMetric } from './shiftConfig';
import { findNearestTilePath, roundPos } from './techHelpers';

export const PATRON_TIER_ORDER: readonly PatronTier[] = ['bronze', 'silver', 'gold', 'platinum'];

export interface PatronTierDef {
  readonly id: PatronTier;
  readonly label: string;
  readonly shortLabel: string;
  readonly rank: number;
  readonly betMultiplier: number;
  readonly impatienceMultiplier: number;
  readonly kickHappinessDrop: number;
  readonly preferredModels: readonly CabinetModelId[];
  readonly preferredDenomRange: readonly [DenomValue, DenomValue];
}

export const PATRON_TIER_CONFIG: Readonly<Record<PatronTier, PatronTierDef>> = {
  bronze: {
    id: 'bronze',
    label: 'Bronze',
    shortLabel: 'BRZ',
    rank: 0,
    betMultiplier: 1.0,
    impatienceMultiplier: 0.9,
    kickHappinessDrop: 10,
    preferredModels: ['penny', 'video'],
    preferredDenomRange: [0.01, 0.25],
  },
  silver: {
    id: 'silver',
    label: 'Silver',
    shortLabel: 'SLV',
    rank: 1,
    betMultiplier: 1.35,
    impatienceMultiplier: 1.05,
    kickHappinessDrop: 14,
    preferredModels: ['video', 'penny'],
    preferredDenomRange: [0.25, 1],
  },
  gold: {
    id: 'gold',
    label: 'Gold',
    shortLabel: 'GLD',
    rank: 2,
    betMultiplier: 1.9,
    impatienceMultiplier: 1.25,
    kickHappinessDrop: 18,
    preferredModels: ['high_limit', 'video'],
    preferredDenomRange: [1, 5],
  },
  platinum: {
    id: 'platinum',
    label: 'Platinum',
    shortLabel: 'PLT',
    rank: 3,
    betMultiplier: 2.75,
    impatienceMultiplier: 1.5,
    kickHappinessDrop: 24,
    preferredModels: ['high_limit'],
    preferredDenomRange: [5, 25],
  },
};

export function isDenomPreferredForTier(tier: PatronTier, denom: DenomValue): boolean {
  const [min, max] = PATRON_TIER_CONFIG[tier].preferredDenomRange;
  return denom >= min && denom <= max;
}

export interface CompDef {
  readonly id: CompKind;
  readonly label: string;
  readonly cost: number;
  readonly minTier: PatronTier;
  readonly happinessGain: number;
  readonly extendSec: number;
  readonly repGain: number;
}

export const COMP_CONFIG: Readonly<Record<CompKind, CompDef>> = {
  drink: {
    id: 'drink',
    label: 'Drink',
    cost: 10,
    minTier: 'bronze',
    happinessGain: 10,
    extendSec: 20,
    repGain: 0,
  },
  free_play: {
    id: 'free_play',
    label: 'Free Play',
    cost: 35,
    minTier: 'silver',
    happinessGain: 20,
    extendSec: 25,
    repGain: 0,
  },
  meal: {
    id: 'meal',
    label: 'Meal',
    cost: 85,
    minTier: 'gold',
    happinessGain: 35,
    extendSec: 35,
    repGain: 2,
  },
};

export const COMP_KINDS: readonly CompKind[] = ['drink', 'free_play', 'meal'];

export const GUEST_TUNING = {
  defaultHappiness: 75,
  minHappiness: 0,
  maxHappiness: 100,
  leaveHappinessThreshold: 25,
  faultWaitDrainPerSec: 1.4,
  lockupWaitDrainPerSec: 0.7,
  winHappinessGain: 3,
  jackpotHappinessGain: 18,
  fastHandPayBonus: 12,
  auraHappinessGain: 6,
  auraRadiusTiles: 4,
  looseParThreshold: 6,
  tightParThreshold: 11,
  parHappinessDriftPerSec: 0.18,
  clubDeclineHappinessDrop: 6,
  clubAcceptHappinessGain: 8,
  tierUpHappinessGain: 5,
  tierAdvanceCoinIn: {
    silver: 300,
    gold: 900,
    platinum: 2000,
  },
  moveStaffHoldSec: 0,
  maxEvents: 40,
} as const;

const GUEST_FIRST_NAMES: readonly string[] = [
  'Arthur', 'Elena', 'Marcus', 'Nadia', 'Victor', 'Clara', 'Julian', 'Simone',
  'Rafael', 'Tessa', 'Owen', 'Lydia', 'Dante', 'Margo', 'Hector', 'Ruby',
];

const GUEST_LAST_NAMES: readonly string[] = [
  'Mercer', 'Vega', 'Sloan', 'Caldwell', 'Navarro', 'Kerr', 'Delgado', 'Sutton',
  'Chen', 'Bauer', 'Solis', 'Hart', 'Ortega', 'Monroe', 'Park', 'Keane',
];

function emitGuestEvent(state: SimState, x: number, y: number, text: string, kind: SimEventKind): void {
  state.events.push({
    id: `guest-${Math.round(state.elapsedSec * 100)}-${state.events.length}`,
    x, y, text, kind,
  });
  if (state.events.length > GUEST_TUNING.maxEvents) {
    state.events.splice(0, state.events.length - GUEST_TUNING.maxEvents);
  }
}

export function clampHappiness(value: number): number {
  if (!Number.isFinite(value)) return GUEST_TUNING.defaultHappiness;
  return Math.max(GUEST_TUNING.minHappiness, Math.min(GUEST_TUNING.maxHappiness, value));
}

export function getPatronTier(patron: Pick<Patron, 'tier'>): PatronTier {
  return patron.tier ?? 'bronze';
}

export function getPatronHappiness(patron: Pick<Patron, 'happiness'>): number {
  return clampHappiness(patron.happiness ?? GUEST_TUNING.defaultHappiness);
}

export function getPatronBetMultiplier(patron?: Pick<Patron, 'tier'> | null): number {
  if (!patron) return 1;
  return PATRON_TIER_CONFIG[getPatronTier(patron)].betMultiplier;
}

export function getPatronImpatienceMultiplier(patron?: Pick<Patron, 'tier'> | null): number {
  if (!patron) return 1;
  return PATRON_TIER_CONFIG[getPatronTier(patron)].impatienceMultiplier;
}

export function getPatronDisplayName(
  patron: Pick<Patron, 'tier' | 'isTracked' | 'playerName'>,
): string {
  if (patron.isTracked && patron.playerName && patron.playerName.trim().length > 0) {
    return patron.playerName;
  }
  const tier = getPatronTier(patron);
  return tier === 'bronze' ? 'Non-Member' : `${PATRON_TIER_CONFIG[tier].label} Guest`;
}

export function pickWalkInTier(_reputation: number, _rng: () => number = Math.random): PatronTier {
  return 'bronze';
}

export function checkPatronTierAdvancement(state: SimState, patron: Patron): PatronTier | null {
  if (!patron.isTracked) return null;
  const coinIn = patron.trackedCoinIn ?? 0;
  const thresholds = GUEST_TUNING.tierAdvanceCoinIn;
  const target: PatronTier =
    coinIn >= thresholds.platinum
      ? 'platinum'
      : coinIn >= thresholds.gold
        ? 'gold'
        : coinIn >= thresholds.silver
          ? 'silver'
          : 'bronze';
  const current = getPatronTier(patron);
  if (PATRON_TIER_CONFIG[target].rank <= PATRON_TIER_CONFIG[current].rank) return null;

  patron.tier = target;
  patron.happiness = clampHappiness(getPatronHappiness(patron) + GUEST_TUNING.tierUpHappinessGain);
  const label = PATRON_TIER_CONFIG[target].label;
  appendPatronLog(state, patron, 'TIER UP', `Advanced to ${label} tier`, 'ok');
  emitGuestEvent(state, patron.x, patron.y, `TIER UP: ${PATRON_TIER_CONFIG[target].shortLabel}!`, 'repair');
  return target;
}

export function generateGuestName(
  existingPatrons: readonly Patron[],
  rng: () => number = Math.random,
): string {
  const used = new Set(existingPatrons.map((p) => p.playerName).filter(Boolean));
  for (let i = 0; i < 8; i += 1) {
    const first = GUEST_FIRST_NAMES[Math.floor(Math.max(0, Math.min(0.9999, rng())) * GUEST_FIRST_NAMES.length)];
    const last = GUEST_LAST_NAMES[Math.floor(Math.max(0, Math.min(0.9999, rng())) * GUEST_LAST_NAMES.length)];
    const full = `${first} ${last}`;
    if (!used.has(full)) return full;
  }
  const idx = existingPatrons.length;
  return `${GUEST_FIRST_NAMES[idx % GUEST_FIRST_NAMES.length]} ${GUEST_LAST_NAMES[(idx * 3) % GUEST_LAST_NAMES.length]}`;
}

export function ensurePatronTask31Fields(patron: Patron): Patron {
  const tier: PatronTier = patron.tier ?? 'bronze';
  const happiness = clampHappiness(patron.happiness ?? GUEST_TUNING.defaultHappiness);
  const isTracked = Boolean(patron.isTracked);
  const trackedCoinIn = typeof patron.trackedCoinIn === 'number' ? patron.trackedCoinIn : 0;
  const trackedNetWin = typeof patron.trackedNetWin === 'number' ? patron.trackedNetWin : 0;
  if (
    patron.tier === tier &&
    patron.happiness === happiness &&
    patron.isTracked === isTracked &&
    patron.trackedCoinIn === trackedCoinIn &&
    patron.trackedNetWin === trackedNetWin
  ) {
    return patron;
  }
  return {
    ...patron,
    tier,
    happiness,
    isTracked,
    trackedCoinIn,
    trackedNetWin,
  };
}

export function getPlayersClubJoinChance(happiness: number): number {
  const h = clampHappiness(happiness);
  if (h >= 75) return 0.75 + ((h - 75) / 25) * 0.15;
  if (h >= 40) return 0.3 + ((h - 40) / 35) * 0.45;
  return Math.max(0.05, (h / 40) * 0.3);
}

export function offerPlayersClub(
  state: SimState,
  patronId: string,
  rng: () => number = Math.random,
  bonusChance = 0,
): { joined: boolean; reason?: string; playerName?: string } {
  const patron = state.patrons.find((p) => p.id === patronId);
  if (!patron) return { joined: false, reason: 'Guest not on floor' };
  if (patron.isTracked) {
    return { joined: true, reason: 'Already enrolled in Players Club', playerName: patron.playerName };
  }

  const happiness = getPatronHappiness(patron);
  const chance = Math.max(0.05, Math.min(0.98, getPlayersClubJoinChance(happiness) + bonusChance));
  recordOpsMetric(state, 'clubPitches', 1);
  if (rng() < chance) {
    const name = generateGuestName(state.patrons, rng);
    patron.isTracked = true;
    patron.playerName = name;
    patron.happiness = clampHappiness(happiness + GUEST_TUNING.clubAcceptHappinessGain);
    recordShiftMetric(state, 'clubSignUps', 1);
    recordOpsMetric(state, 'clubSignups', 1);
    appendPatronLog(state, patron, 'CLUB JOIN', `Enrolled in Players Club as ${name}`, 'ok');
    emitGuestEvent(state, patron.x, patron.y, 'CLUB JOINED!', 'repair');
    return { joined: true, playerName: name };
  }

  patron.happiness = clampHappiness(happiness - GUEST_TUNING.clubDeclineHappinessDrop);
  appendPatronLog(state, patron, 'CLUB DECLINE', `Declined Players Club (mood ${Math.round(patron.happiness)}%)`, 'warn');
  emitGuestEvent(state, patron.x, patron.y, 'DECLINED', 'warn');
  return { joined: false, reason: 'Guest declined — boost happiness first' };
}

export function enrollGuestOnHandPay(
  state: SimState,
  patronId: string | null,
  rng: () => number = Math.random,
): string | null {
  if (!patronId) return null;
  const patron = state.patrons.find((p) => p.id === patronId);
  if (!patron) return null;
  if (patron.isTracked && patron.playerName) return patron.playerName;
  const name = generateGuestName(state.patrons, rng);
  patron.isTracked = true;
  patron.playerName = name;
  recordShiftMetric(state, 'clubSignUps', 1);
  recordOpsMetric(state, 'clubSignups', 1);
  return name;
}

export function canIssueComp(
  state: Pick<SimState, 'cash'>,
  patron: Pick<Patron, 'tier'>,
  kind: CompKind,
): { ok: boolean; reason?: string } {
  const def = COMP_CONFIG[kind];
  const tierDef = PATRON_TIER_CONFIG[getPatronTier(patron)];
  const minDef = PATRON_TIER_CONFIG[def.minTier];
  if (tierDef.rank < minDef.rank) {
    return { ok: false, reason: `Requires ${minDef.label}+ tier` };
  }
  if (state.cash < def.cost) {
    return { ok: false, reason: `Needs $${def.cost} cash` };
  }
  return { ok: true };
}

export function issueComp(state: SimState, patronId: string, kind: CompKind): boolean {
  const patron = state.patrons.find((p) => p.id === patronId);
  if (!patron) return false;
  const check = canIssueComp(state, patron, kind);
  if (!check.ok) return false;

  const def = COMP_CONFIG[kind];
  const bonusHappiness = kind === 'drink' ? getEffectiveDrinkCompBonus(state) : 0;
  const totalGain = def.happinessGain + bonusHappiness;
  state.cash -= def.cost;
  recordOpsMetric(state, 'compsIssued', 1);
  recordOpsMetric(state, 'compCostTotal', def.cost);
  patron.happiness = clampHappiness(getPatronHappiness(patron) + totalGain);
  patron.sessionRemainingSec += def.extendSec;
  patron.lastPositiveEventSec = state.elapsedSec;
  if (def.repGain > 0) {
    state.reputation = Math.max(0, Math.min(100, state.reputation + def.repGain));
  }
  appendPatronLog(
    state,
    patron,
    'COMP',
    `Received ${def.label} comp (-$${def.cost}, +${totalGain} mood)`,
    'ok',
  );
  emitGuestEvent(state, patron.x, patron.y, `COMP: ${def.label.toUpperCase()}`, 'repair');
  return true;
}

export function applyJackpotHappinessAura(
  state: SimState,
  origin: GridPos,
  excludePatronId?: string | null,
): number {
  let affected = 0;
  for (const patron of state.patrons) {
    if (patron.state !== 'PLAYING') continue;
    if (excludePatronId && patron.id === excludePatronId) continue;
    if (manhattanDistance(origin, { x: patron.x, y: patron.y }) <= GUEST_TUNING.auraRadiusTiles) {
      patron.happiness = clampHappiness(getPatronHappiness(patron) + GUEST_TUNING.auraHappinessGain);
      affected += 1;
      emitGuestEvent(state, patron.x, patron.y, '+MOOD!', 'cash');
    }
  }
  return affected;
}

export function kickGuestFromMachine(
  state: SimState,
  machineId: string,
  reason: 'manual' | 'hard_tilt',
): boolean {
  const mIdx = state.machines.findIndex((m) => m.id === machineId);
  if (mIdx === -1) return false;
  const machine = state.machines[mIdx];
  const patronId = machine.patronId;
  if (patronId === null) return false;

  state.machines[mIdx] = {
    ...machine,
    patronId: null,
    state: machine.state === 'IN_USE' ? 'IDLE' : machine.state,
    frustrationSec: 0,
    faultRollElapsedSec: 0,
  };

  const patron = state.patrons.find((p) => p.id === patronId);
  if (!patron) return true;

  const tier = getPatronTier(patron);
  const tierDef = PATRON_TIER_CONFIG[tier];
  const drop = reason === 'manual' ? tierDef.kickHappinessDrop : Math.round(tierDef.kickHappinessDrop * 0.85);
  patron.happiness = clampHappiness(getPatronHappiness(patron) - drop);
  patron.targetMachineId = null;

  const autoCompMode = getEffectiveAutoCompMode(state);
  const qualifiesForAutoComp =
    autoCompMode === 'all' ||
    (autoCompMode === 'vip' && (tier === 'gold' || tier === 'platinum'));
  if (qualifiesForAutoComp && state.cash >= POLICY_TUNING.autoCompCashFloor) {
    const compKind: CompKind =
      tier === 'bronze'
        ? 'drink'
        : state.cash >= COMP_CONFIG.free_play.cost
          ? 'free_play'
          : 'drink';
    issueComp(state, patron.id, compKind);
  }

  if (getPatronHappiness(patron) >= GUEST_TUNING.leaveHappinessThreshold) {
    const targetedIds = new Set(
      state.patrons
        .filter((p) => p.id !== patron.id && p.state === 'WALKING_TO_CABINET' && p.targetMachineId !== null)
        .map((p) => p.targetMachineId!),
    );
    const patronTier = getPatronTier(patron);
    const sameTierDenom = state.machines.filter(
      (m) =>
        m.id !== machineId &&
        m.state === 'IDLE' &&
        !m.needsCoinTest &&
        !m.pendingOos &&
        !m.pendingInstall &&
        !m.pendingRemoval &&
        !targetedIds.has(m.id) &&
        isDenomPreferredForTier(patronTier, getEffectiveDenom(m)),
    );
    const candidates = sameTierDenom.length > 0
      ? sameTierDenom
      : state.machines.filter(
          (m) =>
            m.id !== machineId &&
            m.state === 'IDLE' &&
            !m.needsCoinTest &&
            !m.pendingOos &&
            !m.pendingInstall &&
            !m.pendingRemoval &&
            !targetedIds.has(m.id),
        );
    const fromTile = { x: Math.round(patron.x), y: Math.round(patron.y) };
    for (const candidate of candidates) {
      const adj = findCabinetInteractionTile(state.grid, fromTile, candidate);
      if (!adj) continue;
      const path = findPath(state.grid, fromTile, adj);
      if (path.length === 0 && (fromTile.x !== adj.x || fromTile.y !== adj.y)) continue;
      patron.state = 'WALKING_TO_CABINET';
      patron.targetMachineId = candidate.id;
      patron.path = path;
      appendPatronLog(
        state,
        patron,
        reason === 'manual' ? 'SEAT CLEARED' : 'EJECTED',
        `Moved off ${machineId.toUpperCase()} → re-seating at ${candidate.id.toUpperCase()}`,
        'warn',
        candidate.id,
      );
      emitGuestEvent(state, patron.x, patron.y, 'RE-SEATING', 'warn');
      if (reason === 'manual' && !isHardOosBlocker(state.machines[mIdx])) {
        promotePendingOosOnSeatClear(state, machineId);
      }
      return true;
    }
  }

  appendPatronLog(
    state,
    patron,
    reason === 'manual' ? 'SEAT CLEARED' : 'EJECTED',
    `Ejected from ${machineId.toUpperCase()} (${reason === 'manual' ? 'manual' : 'hard tilt'}) & leaving`,
    'warn',
    machineId,
  );
  sendPatronLeaving(patron, state.grid);
  emitGuestEvent(state, patron.x, patron.y, reason === 'manual' ? 'SEAT CLEARED' : 'TILT EJECT', 'warn');
  if (reason === 'manual' && !isHardOosBlocker(state.machines[mIdx])) {
    promotePendingOosOnSeatClear(state, machineId);
  }
  return true;
}

export function moveStaffToTile(state: SimState, techId: string, x: number, y: number): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (!isInBounds(state.grid, { x, y }) || !isWalkableTile(state.grid, { x, y })) return false;

  const tech = state.techs.find((t) => t.id === techId);
  if (!tech || tech.suspended) return false;

  const techTile = roundPos(tech.pos);
  const path = findPath(state.grid, techTile, { x, y });
  if (path.length === 0 && (techTile.x !== x || techTile.y !== y)) return false;

  releaseTechAssignments(state, tech);
  if (path.length === 0) {
    tech.override = undefined;
    tech.state = 'IDLE';
    appendTechLog(state, tech, 'STAGED', `Already at tile (${x}, ${y})`, 'info');
    emitGuestEvent(state, x, y, 'MOVING HERE', 'repair');
    return true;
  }
  tech.override = {
    kind: 'MOVE_TO_TILE',
    targetPos: { x, y },
    holdRemainingSec: GUEST_TUNING.moveStaffHoldSec,
  };
  tech.path = path;
  tech.actionRemainingSec = 0;
  tech.state = 'WALKING_TO_CABINET';
  appendTechLog(state, tech, 'STAGED', `Moving to tile (${x}, ${y})`, 'info');
  appendStaffLog(state, {
    tech,
    kind: 'action',
    summary: `Dispatched to tile (${x}, ${y})`,
    tags: ['action', 'dispatch', 'manual'],
  });
  emitGuestEvent(state, x, y, 'MOVING HERE', 'repair');
  return true;
}

export type StaffContextAction =
  | 'move'
  | 'rest'
  | 'assign_machine'
  | 'coin_test'
  | 'hand_pay'
  | 'bench_refurb';

export type StaffContextResult =
  | { readonly ok: true; readonly action: StaffContextAction; readonly message: string }
  | { readonly ok: false; readonly reason: 'not_applicable' | 'failed'; readonly message?: string };

export function commandStaffContextually(
  state: SimState,
  techId: string,
  pos: GridPos,
): StaffContextResult {
  if (!Number.isInteger(pos.x) || !Number.isInteger(pos.y) || !isInBounds(state.grid, pos)) {
    return { ok: false, reason: 'not_applicable' };
  }
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech || tech.suspended) {
    return { ok: false, reason: 'not_applicable' };
  }
  const tile = state.grid.tiles[pos.y]?.[pos.x];
  if (!tile) return { ok: false, reason: 'not_applicable' };

  if (tile.type === 'break_room') {
    if (tech.state === 'RESTING') {
      return { ok: false, reason: 'failed', message: `${tech.name} is already resting` };
    }
    const path = findNearestTilePath(state.grid, tech.pos, 'break_room', false);
    if (path === null) {
      return { ok: false, reason: 'failed', message: 'Cannot reach break room' };
    }
    releaseTechAssignments(state, tech);
    tech.override = { kind: 'FORCE_REST' };
    tech.path = path;
    tech.state = 'RESTING';
    appendTechLog(state, tech, 'BREAK', 'Directed to break room', 'info');
    emitGuestEvent(state, tech.pos.x, tech.pos.y, 'ON BREAK', 'warn');
    return { ok: true, action: 'rest', message: `Sent ${tech.name} to break room` };
  }

  if (tile.type === 'cabinet' && tile.entityId !== null) {
    const machine = state.machines.find((m) => m.id === tile.entityId);
    if (!machine) return { ok: false, reason: 'not_applicable' };
    const cabLabel = getCabinetDisplayName(machine);

    if (
      machine.state === 'JACKPOT_LOCKUP' &&
      !machine.needsPayout &&
      tech.role !== 'bench_tech' &&
      !isSupportRole(tech.role)
    ) {
      const techTile = roundPos(tech.pos);
      const adj = findCabinetInteractionTile(state.grid, techTile, machine);
      if (adj === null) {
        return { ok: false, reason: 'failed', message: `Cannot reach ${cabLabel}` };
      }
      const path = findPath(state.grid, techTile, adj);
      if (path.length === 0 && (techTile.x !== adj.x || techTile.y !== adj.y)) {
        return { ok: false, reason: 'failed', message: `Cannot reach ${cabLabel}` };
      }
      releaseTechAssignments(state, tech);
      machine.assignedTechId = tech.id;
      tech.floorJob = { machineId: machine.id, kind: 'hand_pay' };
      tech.path = path;
      tech.actionRemainingSec = 0;
      tech.state = 'WALKING_TO_CABINET';
      tech.override = { kind: 'ASSIGN_MACHINE', targetMachineId: machine.id };
      appendTechLog(state, tech, 'HAND-PAY', `Dispatched for hand-pay on ${cabLabel}`, 'info', machine.id);
      emitGuestEvent(state, machine.pos.x, machine.pos.y, 'HAND-PAY', 'repair');
      return { ok: true, action: 'hand_pay', message: `Dispatched ${tech.name} for hand-pay on ${cabLabel}` };
    }

    if (
      machine.needsCoinTest &&
      !machine.pendingInstall &&
      !machine.pendingRemoval &&
      tech.role !== 'attendant' &&
      !isSupportRole(tech.role) &&
      (machine.state === 'IDLE' || machine.state === 'OUT_OF_SERVICE')
    ) {
      if (runCoinTest(state, machine.id, tech.id)) {
        return { ok: true, action: 'coin_test', message: `Dispatched ${tech.name} for coin test on ${cabLabel}` };
      }
      return { ok: false, reason: 'failed', message: `Could not start coin test on ${cabLabel}` };
    }

    if (
      (machine.activeFaultId !== null || machine.state === 'PARTS_DONOR') &&
      machine.state !== 'REBOOTING' &&
      !machine.pendingInstall &&
      !machine.pendingRemoval
    ) {
      if (assignTechToMachine(state, tech.id, machine.id)) {
        return { ok: true, action: 'assign_machine', message: `Assigned ${tech.name} to ${cabLabel}` };
      }
      return { ok: false, reason: 'failed', message: `${tech.name} cannot be assigned to ${cabLabel}` };
    }

    return { ok: false, reason: 'not_applicable' };
  }

  if (tile.type === 'parts_cage' && tech.role === 'bench_tech') {
    if (tryStartBenchRefurb(tech, state)) {
      return { ok: true, action: 'bench_refurb', message: `Sent ${tech.name} to refurbish cores` };
    }
    const adj = findNearestWalkableAdjacent(state.grid, roundPos(tech.pos), pos);
    if (adj && moveStaffToTile(state, tech.id, adj.x, adj.y)) {
      return { ok: true, action: 'bench_refurb', message: `Sent ${tech.name} to Parts Cage` };
    }
    return { ok: false, reason: 'failed', message: 'Cannot reach Parts Cage' };
  }

  if (tile.type === 'floor' || tile.type === 'entrance') {
    if (moveStaffToTile(state, tech.id, pos.x, pos.y)) {
      return { ok: true, action: 'move', message: `Moving ${tech.name} to (${pos.x}, ${pos.y})` };
    }
    return { ok: false, reason: 'failed', message: 'Cannot reach that tile' };
  }

  return { ok: false, reason: 'not_applicable' };
}
