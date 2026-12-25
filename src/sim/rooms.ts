import type { CabinetFacing, CasinoRoom, CasinoRoomId, GridPos, Patron, SimState, SlotTech } from './types';
import { appendPatronLog, appendTechLog } from './activityLog';
import { appendStaffLog } from './staffLog';
import { findCabinetInteractionTile } from './cabinets';
import { emitFloorEvent } from './floorActions';
import { clampHappiness, getPatronHappiness, getPatronTier, offerPlayersClub } from './guests';
import { recordOpsMetric } from './metrics';
import { findPath, manhattanDistance } from './pathfinding';
import {
  CASINO_ROOM_DEFS,
  CASINO_ROOM_IDS,
  ROOM_TUNING,
  countRoomStaff,
  getOnDutyRoomStaff,
  getRoom,
  getRoomDoorTile,
  getRoomFacing,
  hasRoom,
  isRoomStaffed,
} from './roomConfig';
import { placeRoom } from './roomLayout';
import { isTechOnDuty } from './shiftConfig';
import {
  TECH_TUNING,
  advanceAlongPath,
  drainStamina,
  findNearestTilePath,
  roundPos,
} from './techHelpers';

export interface RoomSnapshot {
  readonly id: CasinoRoomId;
  readonly label: string;
  readonly cost: number;
  readonly tileCost: number;
  readonly width: number;
  readonly height: number;
  readonly minWidth: number;
  readonly minHeight: number;
  readonly facing: CabinetFacing;
  readonly doorTile: GridPos;
  readonly unlocked: boolean;
  readonly staffed: boolean;
  readonly staffCount: number;
  readonly requiresStaff: boolean;
  readonly staffRoleLabel: string | null;
  readonly summary: string;
  readonly footprintText: string;
}

const SUPPORT_ROLE_LABELS: Readonly<Record<string, string>> = {
  cage_cashier: 'Cage Cashier',
  cocktail_server: 'Cocktail Server',
  club_host: 'Club Host',
};

function getRoomAnchor(room: CasinoRoom): GridPos {
  return getRoomDoorTile(room);
}

function isPointInsideRoom(room: CasinoRoom, pos: GridPos): boolean {
  const rx = Math.round(pos.x);
  const ry = Math.round(pos.y);
  return rx >= room.x && rx < room.x + room.width && ry >= room.y && ry < room.y + room.height;
}

export function getRoomsSnapshot(
  state: Pick<SimState, 'rooms' | 'techs' | 'shiftState' | 'grid'>,
): RoomSnapshot[] {
  return CASINO_ROOM_IDS.map((id) => {
    const def = CASINO_ROOM_DEFS[id];
    const room = getRoom(state, id);
    const staffCount = countRoomStaff(state, id);
    const requiresStaff = def.staffRole !== null;
    const staffed = room !== undefined ? isRoomStaffed(state, id) : false;
    const geom = room ?? { x: def.defaultX, y: def.defaultY, width: def.width, height: def.height };
    const doorTile = getRoomDoorTile(geom, state.grid.width, state.grid.height);
    const facing = getRoomFacing(geom, state.grid.width, state.grid.height);
    return {
      id,
      label: def.label,
      cost: def.cost,
      tileCost: def.tileCost,
      width: geom.width,
      height: geom.height,
      minWidth: def.minWidth,
      minHeight: def.minHeight,
      facing,
      doorTile,
      unlocked: room !== undefined,
      staffed,
      staffCount,
      requiresStaff,
      staffRoleLabel: def.staffRole ? (SUPPORT_ROLE_LABELS[def.staffRole] ?? def.staffRole) : null,
      summary: def.summary,
      footprintText: `${geom.width}×${geom.height} (${geom.x},${geom.y})`,
    };
  });
}

export function unlockRoom(
  state: SimState,
  roomId: CasinoRoomId,
  options?: { free?: boolean; x?: number; y?: number; width?: number; height?: number; facing?: CabinetFacing },
): { ok: boolean; reason?: string } {
  const def = CASINO_ROOM_DEFS[roomId];
  return placeRoom(
    state,
    roomId,
    options?.x ?? def.defaultX,
    options?.y ?? def.defaultY,
    options?.width ?? def.width,
    options?.height ?? def.height,
    { free: options?.free, facing: options?.facing },
  );
}

export function unlockAllRooms(state: SimState, free = true): number {
  let count = 0;
  for (const id of CASINO_ROOM_IDS) {
    if (unlockRoom(state, id, { free }).ok) {
      count += 1;
    }
  }
  return count;
}

function tryDeliverPassiveDrink(state: SimState, patron: Patron, server?: SlotTech): boolean {
  if (state.cash < ROOM_TUNING.serviceBarCashFloor + ROOM_TUNING.serviceBarDrinkCost) {
    return false;
  }
  state.cash -= ROOM_TUNING.serviceBarDrinkCost;
  recordOpsMetric(state, 'compsIssued', 1);
  recordOpsMetric(state, 'compCostTotal', ROOM_TUNING.serviceBarDrinkCost);
  patron.happiness = clampHappiness(getPatronHappiness(patron) + ROOM_TUNING.serviceBarDrinkHappiness);
  patron.sessionRemainingSec += ROOM_TUNING.serviceBarDrinkExtendSec;
  patron.lastServiceDrinkSec = state.elapsedSec;
  patron.lastPositiveEventSec = state.elapsedSec;

  const byText = server ? ` by ${server.name}` : ' from Service Bar';
  appendPatronLog(
    state,
    patron,
    'DRINK SVC',
    `Passive drink service${byText} (-$${ROOM_TUNING.serviceBarDrinkCost})`,
    'ok',
    patron.targetMachineId ?? undefined,
  );
  if (server) {
    appendTechLog(
      state,
      server,
      'SERVED DRINK',
      `Delivered drink to guest (-$${ROOM_TUNING.serviceBarDrinkCost})`,
      'ok',
      patron.targetMachineId ?? undefined,
    );
    appendStaffLog(state, {
      tech: server,
      kind: 'action',
      summary: `Served drink comp (-$${ROOM_TUNING.serviceBarDrinkCost})`,
      machineId: patron.targetMachineId ?? undefined,
      tags: ['action', 'drink_service', 'comp'],
    });
  }
  emitFloorEvent(state, patron.x, patron.y, 'DRINK!', 'cash');
  return true;
}

function pickDrinkCandidate(state: SimState, from: GridPos): Patron | null {
  if (state.cash < ROOM_TUNING.serviceBarCashFloor + ROOM_TUNING.serviceBarDrinkCost) {
    return null;
  }
  const tierScore = (tier: string): number =>
    tier === 'platinum' ? 3 : tier === 'gold' ? 2 : tier === 'silver' ? 1 : 0;

  let best: Patron | null = null;
  let bestScore = -Infinity;
  for (const p of state.patrons) {
    if (p.state !== 'PLAYING' || !p.targetMachineId) continue;
    if (p.lastServiceDrinkSec !== undefined && state.elapsedSec - p.lastServiceDrinkSec < ROOM_TUNING.serviceBarDrinkCooldownSec) {
      continue;
    }
    const alreadyTargeted = state.techs.some(
      (t) => t.floorJob?.kind === 'serve_drink' && t.floorJob.patronId === p.id,
    );
    if (alreadyTargeted) continue;

    const happiness = getPatronHappiness(p);
    const tier = getPatronTier(p);
    const distress = Math.max(0, 85 - happiness);
    const dist = manhattanDistance(from, { x: p.x, y: p.y });
    const score = tierScore(tier) * 25 + distress - dist * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

function pickClubDeskCandidate(state: SimState, from: GridPos): Patron | null {
  const tierScore = (tier: string): number =>
    tier === 'platinum' ? 3 : tier === 'gold' ? 2 : tier === 'silver' ? 1 : 0;

  let best: Patron | null = null;
  let bestScore = -Infinity;
  for (const p of state.patrons) {
    if (p.state !== 'PLAYING' || p.isTracked || !p.targetMachineId) continue;
    if (getPatronHappiness(p) < ROOM_TUNING.clubDeskPassiveHappinessMin) continue;
    if (p.clubPitchCooldownUntilSec !== undefined && state.elapsedSec < p.clubPitchCooldownUntilSec) {
      continue;
    }
    const alreadyTargeted = state.techs.some(
      (t) =>
        (t.floorJob?.kind === 'host_pitch' || t.floorJob?.kind === 'convert_player') &&
        t.floorJob.patronId === p.id,
    );
    if (alreadyTargeted) continue;

    const recentWin = p.lastPositiveEventSec !== undefined && state.elapsedSec - p.lastPositiveEventSec <= 25 ? 20 : 0;
    const score = tierScore(getPatronTier(p)) * 18 + recentWin + getPatronHappiness(p) * 0.25 - manhattanDistance(from, { x: p.x, y: p.y }) * 0.4;
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

export function tickRoomEffects(state: SimState, dtSec: number, rng: () => number = Math.random): void {
  if (dtSec <= 0) return;

  // Track session duration and apply restroom comfort decay if unbuilt or overcrowded
  const hasRestrooms = hasRoom(state, 'restrooms');
  const playingPatrons = state.patrons.filter((p) => p.state === 'PLAYING');
  const overcrowded = hasRestrooms && playingPatrons.length > ROOM_TUNING.restroomComfortCapacity;

  for (const patron of playingPatrons) {
    patron.sessionElapsedSec = (patron.sessionElapsedSec ?? 0) + dtSec;
    if (patron.sessionElapsedSec >= ROOM_TUNING.restroomComfortThresholdSec) {
      const decay = !hasRestrooms
        ? ROOM_TUNING.restroomDecayPerSecNoRoom
        : overcrowded
          ? ROOM_TUNING.restroomDecayPerSecOvercrowded
          : 0;
      if (decay > 0) {
        patron.happiness = clampHappiness(getPatronHappiness(patron) - decay * dtSec);
      }
    }
  }

  // Service Bar gentle floor-wide comfort lift when unlocked
  if (hasRoom(state, 'service_bar')) {
    const lift = ROOM_TUNING.serviceBarFloorMoodLiftPerSec * dtSec;
    for (const patron of playingPatrons) {
      patron.happiness = clampHappiness(getPatronHappiness(patron) + lift);
    }
  }

  // Players Club Desk passive enrollment (works even without Club Host, stronger with host)
  const clubDesk = getRoom(state, 'players_club_desk');
  if (clubDesk) {
    const hosts = getOnDutyRoomStaff(state, 'players_club_desk');
    const hostCount = hosts.length;
    const chance = (hostCount > 0
      ? ROOM_TUNING.clubDeskPassiveChancePerSec * 2.2
      : ROOM_TUNING.clubDeskPassiveChancePerSec) * dtSec;
    if (rng() < chance) {
      const candidate = pickClubDeskCandidate(state, getRoomAnchor(clubDesk));
      if (candidate) {
        candidate.clubPitchCooldownUntilSec = state.elapsedSec + ROOM_TUNING.clubDeskPitchCooldownSec;
        const res = offerPlayersClub(state, candidate.id, rng, hostCount > 0 ? ROOM_TUNING.clubHostBonusChance : 0);
        if (hosts[0]) {
          appendTechLog(
            state,
            hosts[0],
            res.joined ? 'DESK ENROLL' : 'DESK PITCH',
            res.joined
              ? `Enrolled ${res.playerName ?? candidate.id} at Club Desk`
              : `Guest declined Club Desk pitch (${candidate.id})`,
            res.joined ? 'ok' : 'info',
            candidate.targetMachineId ?? undefined,
          );
          if (res.joined) {
            appendStaffLog(state, {
              tech: hosts[0],
              kind: 'action',
              summary: `Enrolled ${res.playerName ?? candidate.id} at Club Desk`,
              machineId: candidate.targetMachineId ?? undefined,
              tags: ['action', 'players_club', 'clean'],
            });
          }
        }
      }
    }
  }
}

function sendSupportToRoom(tech: SlotTech, state: SimState, room: CasinoRoom): void {
  const anchor = getRoomAnchor(room);
  const fromTile = roundPos(tech.pos);
  if (isPointInsideRoom(room, fromTile)) {
    tech.path = [];
    tech.state = 'IDLE';
    return;
  }
  const path = findPath(state.grid, fromTile, anchor);
  if (path.length > 0) {
    tech.path = path;
    tech.state = 'WALKING_TO_CABINET';
  }
}

function tickSupportRest(tech: SlotTech, dtSec: number, state: SimState): boolean {
  if (tech.state !== 'RESTING') return false;
  if (tech.path.length > 0) {
    advanceAlongPath(tech, dtSec);
    return true;
  }
  const regenMult = hasRoom(state, 'break_room') ? ROOM_TUNING.breakRoomRecoveryMult : 1;
  tech.stamina = Math.min(TECH_TUNING.maxStat, tech.stamina + TECH_TUNING.staminaRecoverPerSec * regenMult * dtSec);
  if (tech.stamina >= ROOM_TUNING.supportRestExitStamina) {
    tech.state = 'IDLE';
    if (tech.override?.kind === 'FORCE_REST') {
      tech.override = undefined;
    }
    appendTechLog(state, tech, 'RETURN', 'Rested and back on duty', 'info');
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: 'Break complete — returned to duty',
      tags: ['action', 'break'],
    });
  }
  return true;
}

export function tickSupportStaff(
  tech: SlotTech,
  dtSec: number,
  state: SimState,
  rng: () => number = Math.random,
): void {
  if (tech.suspended || !isTechOnDuty(state, tech)) return;
  if (tickSupportRest(tech, dtSec, state)) return;

  if (tech.override?.kind === 'FORCE_REST') {
    const breakPath = findNearestTilePath(state.grid, tech.pos, 'break_room', false);
    if (breakPath) {
      tech.floorJob = null;
      tech.path = breakPath;
      tech.state = 'RESTING';
      return;
    }
  }

  if (tech.override?.kind === 'MOVE_TO_TILE') {
    if (tech.path.length > 0) {
      const arrived = advanceAlongPath(tech, dtSec);
      drainStamina(tech, TECH_TUNING.walkStaminaDrainPerSec * 0.5, dtSec);
      if (arrived) {
        tech.override = undefined;
        tech.state = 'IDLE';
      }
      return;
    }
    tech.override = undefined;
    tech.state = 'IDLE';
  }

  if (tech.stamina < ROOM_TUNING.supportRestEnterStamina && !tech.floorJob) {
    const breakPath = findNearestTilePath(state.grid, tech.pos, 'break_room', false);
    if (breakPath) {
      tech.path = breakPath;
      tech.state = 'RESTING';
      return;
    }
  }

  // Handle active support floor jobs
  if (tech.floorJob?.kind === 'serve_drink' || tech.floorJob?.kind === 'host_pitch') {
    const patron = state.patrons.find((p) => p.id === tech.floorJob?.patronId && p.state === 'PLAYING');
    if (!patron) {
      tech.floorJob = null;
      tech.path = [];
      tech.actionRemainingSec = 0;
      tech.state = 'IDLE';
      return;
    }
    if (tech.state === 'WALKING_TO_CABINET') {
      const arrived = advanceAlongPath(tech, dtSec);
      drainStamina(tech, TECH_TUNING.walkStaminaDrainPerSec * 0.5, dtSec);
      if (arrived) {
        tech.state = 'REPAIRING';
        const dur = tech.floorJob.kind === 'serve_drink'
          ? ROOM_TUNING.cocktailServeDurationSec
          : ROOM_TUNING.clubHostPitchDurationSec;
        tech.actionRemainingSec = dur;
        tech.actionTotalSec = dur;
      }
      return;
    }
    if (tech.state === 'REPAIRING') {
      tech.actionRemainingSec = Math.max(0, tech.actionRemainingSec - dtSec);
      drainStamina(tech, TECH_TUNING.workStaminaDrainPerSec * 0.4, dtSec);
      if (tech.actionRemainingSec <= TECH_TUNING.timerEpsilonSec) {
        const jobKind = tech.floorJob.kind;
        tech.floorJob = null;
        tech.actionRemainingSec = 0;
        tech.actionTotalSec = undefined;
        tech.state = 'IDLE';
        if (jobKind === 'serve_drink') {
          tryDeliverPassiveDrink(state, patron, tech);
        } else {
          patron.clubPitchCooldownUntilSec = state.elapsedSec + ROOM_TUNING.clubDeskPitchCooldownSec;
          const res = offerPlayersClub(
            state,
            patron.id,
            rng,
            hasRoom(state, 'players_club_desk') ? ROOM_TUNING.clubHostBonusChance : 0,
          );
          appendTechLog(
            state,
            tech,
            'CLUB PITCH',
            res.joined
              ? `Enrolled ${res.playerName ?? patron.id} in Players Club`
              : `Guest declined Players Club (${patron.id})`,
            res.joined ? 'ok' : 'info',
            patron.targetMachineId ?? undefined,
          );
          if (res.joined) {
            appendStaffLog(state, {
              tech,
              kind: 'action',
              summary: `Enrolled ${res.playerName ?? patron.id} in Players Club`,
              machineId: patron.targetMachineId ?? undefined,
              tags: ['action', 'players_club', 'clean'],
            });
          }
        }
      }
      return;
    }
  }

  // Idle / returning-to-station behavior per support role
  if (tech.path.length > 0) {
    const arrived = advanceAlongPath(tech, dtSec);
    if (arrived) {
      tech.state = 'IDLE';
      const stationId: CasinoRoomId | null =
        tech.role === 'cage_cashier'
          ? 'main_cage'
          : tech.role === 'cocktail_server'
            ? 'service_bar'
            : tech.role === 'club_host'
              ? 'players_club_desk'
              : null;
      if (stationId && hasRoom(state, stationId)) {
        appendTechLog(state, tech, 'ON POST', `Stationed at ${CASINO_ROOM_DEFS[stationId].label}`, 'info');
        if (stationId === 'main_cage') {
          appendStaffLog(state, {
            tech,
            kind: 'action',
            summary: `Stationed at ${CASINO_ROOM_DEFS[stationId].label}`,
            tags: ['action', 'cage'],
          });
        }
      }
    }
    return;
  }

  if (tech.role === 'cage_cashier') {
    const cage = getRoom(state, 'main_cage');
    if (cage) {
      sendSupportToRoom(tech, state, cage);
    }
    return;
  }

  if (tech.role === 'cocktail_server') {
    const bar = getRoom(state, 'service_bar');
    if (!bar) return;
    const candidate = pickDrinkCandidate(state, tech.pos);
    if (candidate && candidate.targetMachineId) {
      const machine = state.machines.find((m) => m.id === candidate.targetMachineId);
      const target = machine
        ? (findCabinetInteractionTile(state.grid, roundPos(tech.pos), machine) ?? { x: Math.round(candidate.x), y: Math.round(candidate.y) })
        : { x: Math.round(candidate.x), y: Math.round(candidate.y) };
      const path = findPath(state.grid, roundPos(tech.pos), target);
      tech.floorJob = { machineId: candidate.targetMachineId, kind: 'serve_drink', patronId: candidate.id };
      tech.path = path;
      tech.state = path.length === 0 ? 'REPAIRING' : 'WALKING_TO_CABINET';
      if (path.length === 0) {
        tech.actionRemainingSec = ROOM_TUNING.cocktailServeDurationSec;
        tech.actionTotalSec = ROOM_TUNING.cocktailServeDurationSec;
      }
      return;
    }
    sendSupportToRoom(tech, state, bar);
    return;
  }

  if (tech.role === 'club_host') {
    const desk = getRoom(state, 'players_club_desk');
    const candidate = pickClubDeskCandidate(state, tech.pos);
    if (candidate && candidate.targetMachineId) {
      const machine = state.machines.find((m) => m.id === candidate.targetMachineId);
      const target = machine
        ? (findCabinetInteractionTile(state.grid, roundPos(tech.pos), machine) ?? { x: Math.round(candidate.x), y: Math.round(candidate.y) })
        : { x: Math.round(candidate.x), y: Math.round(candidate.y) };
      const path = findPath(state.grid, roundPos(tech.pos), target);
      tech.floorJob = { machineId: candidate.targetMachineId, kind: 'host_pitch', patronId: candidate.id };
      tech.path = path;
      tech.state = path.length === 0 ? 'REPAIRING' : 'WALKING_TO_CABINET';
      if (path.length === 0) {
        tech.actionRemainingSec = ROOM_TUNING.clubHostPitchDurationSec;
        tech.actionTotalSec = ROOM_TUNING.clubHostPitchDurationSec;
      }
      return;
    }
    if (desk) {
      sendSupportToRoom(tech, state, desk);
    }
  }
}
