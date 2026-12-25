import type { FaultId, Grid, GridPos, PartType, SimState, SlotTech, StaffRole } from './types';
import { findNearestWalkableAdjacent, findPath, manhattanDistance } from './pathfinding';

export const TECH_TUNING = {
  minStat: 0, maxStat: 100,
  defaultSkill: 50, defaultSpeed: 50, defaultStamina: 100, defaultPatience: 50, defaultWagePerHour: 25,
  baseWalkTilesPerSec: 1.5, maxSpeedWalkBonus: 2.0, tiredSpeedMultiplier: 0.65,
  lowStaminaThreshold: 20, restExitStamina: 90,
  walkStaminaDrainPerSec: 1.2, workStaminaDrainPerSec: 0.8, staminaRecoverPerSec: 12,
  tipBoostMultiplier: 1.8, tipBoostDurationSec: 8, tipQuickResolveSec: 18, tipRadarRangeTiles: 6,
  leadTeachXp: 50, manualDiagXp: 100, maxMastery: 100,
  baseInstallSec: 5, baseRemovalSec: 4, timerEpsilonSec: 1e-9,
} as const;

export const ROLE_DEFAULTS: Readonly<
  Record<StaffRole, { skill: number; speed: number; stamina: number; patience: number; wagePerHour: number }>
> = {
  attendant: { skill: 40, speed: 82, stamina: 100, patience: 70, wagePerHour: 15 },
  green_tech: { skill: 42, speed: 55, stamina: 100, patience: 50, wagePerHour: 24 },
  lead_tech: { skill: 88, speed: 65, stamina: 100, patience: 75, wagePerHour: 45 },
  bench_tech: { skill: 72, speed: 50, stamina: 100, patience: 65, wagePerHour: 52 },
  cage_cashier: { skill: 60, speed: 55, stamina: 100, patience: 80, wagePerHour: 22 },
  cocktail_server: { skill: 45, speed: 78, stamina: 100, patience: 75, wagePerHour: 16 },
  club_host: { skill: 65, speed: 62, stamina: 100, patience: 85, wagePerHour: 20 },
};

export const DEFAULT_KNOWN_FAULTS: Readonly<Record<StaffRole, Partial<Record<FaultId, number>>>> = {
  attendant: { TITO_PAPER_OUT: 100, TITO_JAM: 100, BILL_VAL_JAM: 100 },
  green_tech: { DOOR_OPEN_TILT: 100, TITO_JAM: 100, BUTTON_STUCK: 20, TOUCH_DRIFT: 15 },
  lead_tech: {},
  bench_tech: {},
  cage_cashier: {},
  cocktail_server: {},
  club_host: {},
};

export const PART_COSTS: Readonly<Record<PartType, number>> = {
  PRINTER_PAPER: 15, BUTTON_PACK: 60, BILL_VALIDATOR: 250, TOUCHSCREEN: 320, POWER_SUPPLY: 280,
};

export type TechStatsInput = Partial<
  Pick<
    SlotTech,
    | 'skill'
    | 'speed'
    | 'stamina'
    | 'patience'
    | 'wagePerHour'
    | 'knownFaults'
    | 'techTier'
    | 'firstName'
    | 'lastName'
    | 'serviceCallsCompleted'
    | 'partBreakCount'
    | 'promotedFromWithin'
  >
>;

export function grantFaultMastery(tech: SlotTech, faultId: FaultId, xp: number): number {
  const next = Math.max(0, Math.min(TECH_TUNING.maxMastery, (tech.knownFaults[faultId] ?? 0) + xp));
  tech.knownFaults[faultId] = next;
  return next;
}

const CARDINAL_OFFSETS: readonly GridPos[] = [
  { x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 },
];

export const clampStat = (v: number): number =>
  Math.max(TECH_TUNING.minStat, Math.min(TECH_TUNING.maxStat, v));

export const roundPos = (pos: GridPos): GridPos => ({ x: Math.round(pos.x), y: Math.round(pos.y) });

export function getWalkSpeed(tech: SlotTech): number {
  const base =
    TECH_TUNING.baseWalkTilesPerSec +
    (clampStat(tech.speed) / TECH_TUNING.maxStat) * TECH_TUNING.maxSpeedWalkBonus;
  const fatigued = tech.stamina < TECH_TUNING.lowStaminaThreshold
    ? base * TECH_TUNING.tiredSpeedMultiplier
    : base;
  return tech.role === 'attendant' && (tech.tipBoostTimer ?? 0) > 0
    ? fatigued * TECH_TUNING.tipBoostMultiplier
    : fatigued;
}

export function grantTipBoost(tech: SlotTech, state: SimState): boolean {
  if (tech.role !== 'attendant') return false;
  const alreadyBoosted = (tech.tipBoostTimer ?? 0) > 0;
  tech.tipBoostTimer = TECH_TUNING.tipBoostDurationSec;
  if (!alreadyBoosted) {
    state.events.push({
      id: `tip-${Math.round(state.elapsedSec * 100)}-${tech.id}`,
      x: tech.pos.x, y: tech.pos.y, text: 'TIP!', kind: 'cash',
    });
  }
  return true;
}

export function advanceAlongPath(tech: SlotTech, dtSec: number): boolean {
  let remaining = getWalkSpeed(tech) * dtSec;
  while (tech.path.length > 0 && remaining > 0) {
    const next = tech.path[0];
    const dx = next.x - tech.pos.x;
    const dy = next.y - tech.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= remaining || dist === 0) {
      tech.pos = { x: next.x, y: next.y };
      tech.path.shift();
      remaining -= dist;
    } else {
      const ratio = remaining / dist;
      tech.pos = { x: tech.pos.x + dx * ratio, y: tech.pos.y + dy * ratio };
      remaining = 0;
    }
  }
  return tech.path.length === 0;
}

export function drainStamina(tech: SlotTech, ratePerSec: number, dtSec: number): void {
  tech.stamina = Math.max(TECH_TUNING.minStat, tech.stamina - ratePerSec * dtSec);
}

export const isOnBreakRoom = (grid: Grid, pos: GridPos): boolean => {
  const tile = roundPos(pos);
  return grid.tiles[tile.y]?.[tile.x]?.type === 'break_room';
};

export const isAdjacentToPartsCage = (grid: Grid, pos: GridPos): boolean => {
  const tile = roundPos(pos);
  return CARDINAL_OFFSETS.some(
    (d) => grid.tiles[tile.y + d.y]?.[tile.x + d.x]?.type === 'parts_cage',
  );
};

export function findNearestTilePath(
  grid: Grid,
  from: GridPos,
  tileType: 'break_room' | 'parts_cage',
  adjacent: boolean,
): GridPos[] | null {
  const fromTile = roundPos(from);
  let bestPath: GridPos[] | null = null;
  let bestManhattan = Infinity;

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      if (grid.tiles[y]?.[x]?.type !== tileType) continue;
      const target = adjacent ? findNearestWalkableAdjacent(grid, fromTile, { x, y }) : { x, y };
      if (target === null) continue;
      if (target.x === fromTile.x && target.y === fromTile.y) return [];

      const path = findPath(grid, fromTile, target);
      if (path.length === 0) continue;
      const dist = manhattanDistance(fromTile, target);
      if (
        bestPath === null ||
        path.length < bestPath.length ||
        (path.length === bestPath.length && dist < bestManhattan)
      ) {
        bestPath = path;
        bestManhattan = dist;
      }
    }
  }
  return bestPath;
}

export function createTech(
  id: string,
  name: string,
  x: number,
  y: number,
  role: StaffRole = 'green_tech',
  stats: TechStatsInput = {},
): SlotTech {
  const defaults = ROLE_DEFAULTS[role];
  return {
    id,
    name,
    ...(stats.firstName !== undefined ? { firstName: stats.firstName } : {}),
    ...(stats.lastName !== undefined ? { lastName: stats.lastName } : {}),
    role,
    ...(role === 'green_tech' ? { techTier: stats.techTier ?? '0' } : stats.techTier ? { techTier: stats.techTier } : {}),
    pos: { x, y },
    state: 'IDLE',
    skill: clampStat(stats.skill ?? defaults.skill),
    speed: clampStat(stats.speed ?? defaults.speed),
    stamina: clampStat(stats.stamina ?? defaults.stamina),
    patience: clampStat(stats.patience ?? defaults.patience),
    assignedTicketId: null,
    carriedPart: null,
    path: [],
    actionRemainingSec: 0,
    wagePerHour: stats.wagePerHour ?? defaults.wagePerHour,
    tipBoostTimer: 0,
    refurbPart: null,
    ...(stats.serviceCallsCompleted !== undefined ? { serviceCallsCompleted: stats.serviceCallsCompleted } : {}),
    ...(stats.partBreakCount !== undefined ? { partBreakCount: stats.partBreakCount } : {}),
    ...(stats.promotedFromWithin !== undefined ? { promotedFromWithin: stats.promotedFromWithin } : {}),
    knownFaults: { ...DEFAULT_KNOWN_FAULTS[role], ...(stats.knownFaults ?? {}) },
  };
}
