import type { Grid, GridPos, SimState } from './types';
import { emitFloorEvent } from './floorActions';
import { releaseTechAssignments } from './overrides';
import { isInBounds } from './pathfinding';
import { findNearestTilePath } from './techHelpers';

export function countPartsCages(grid: Grid): number {
  let count = 0;
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      if (grid.tiles[y]?.[x]?.type === 'parts_cage') count += 1;
    }
  }
  return count;
}

export function findFirstPartsCage(grid: Grid): GridPos | null {
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      if (grid.tiles[y]?.[x]?.type === 'parts_cage') return { x, y };
    }
  }
  return null;
}

function isCageDestinationFree(state: SimState, x: number, y: number): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !isInBounds(state.grid, { x, y })) {
    return false;
  }
  const tile = state.grid.tiles[y][x];
  if (tile.type !== 'floor' || tile.entityId !== null) return false;
  if (state.techs.some((t) => Math.round(t.pos.x) === x && Math.round(t.pos.y) === y)) return false;
  return !state.patrons.some((p) => Math.round(p.x) === x && Math.round(p.y) === y);
}

function repathTechsHeadingToParts(state: SimState): void {
  for (const tech of state.techs) {
    if (tech.state !== 'WALKING_TO_PARTS') continue;
    const path = findNearestTilePath(state.grid, tech.pos, 'parts_cage', true);
    if (path !== null) {
      tech.path = path;
    } else {
      releaseTechAssignments(state, tech);
      tech.state = 'IDLE';
    }
  }
}

export function movePartsCage(
  state: SimState,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): boolean {
  if (!Number.isInteger(fromX) || !Number.isInteger(fromY) || !isInBounds(state.grid, { x: fromX, y: fromY })) {
    return false;
  }
  if (state.grid.tiles[fromY][fromX].type !== 'parts_cage') return false;
  if (fromX === toX && fromY === toY) return false;
  if (!isCageDestinationFree(state, toX, toY)) return false;

  state.grid.tiles[fromY][fromX] = {
    x: fromX,
    y: fromY,
    type: 'floor',
    walkable: true,
    entityId: null,
  };
  state.grid.tiles[toY][toX] = {
    x: toX,
    y: toY,
    type: 'parts_cage',
    walkable: false,
    entityId: null,
  };

  repathTechsHeadingToParts(state);
  emitFloorEvent(state, toX, toY, 'CAGE MOVED', 'repair');
  return true;
}

export function storePartsCage(state: SimState, x: number, y: number): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !isInBounds(state.grid, { x, y })) {
    return false;
  }
  if (state.grid.tiles[y][x].type !== 'parts_cage') return false;

  state.grid.tiles[y][x] = {
    x,
    y,
    type: 'floor',
    walkable: true,
    entityId: null,
  };
  state.storedCages = (state.storedCages ?? 0) + 1;

  const remainingCages = countPartsCages(state.grid);
  if (remainingCages > 0) {
    repathTechsHeadingToParts(state);
    emitFloorEvent(state, x, y, 'CAGE STASHED', 'warn');
  } else {
    for (const tech of state.techs) {
      if (tech.state === 'WALKING_TO_PARTS' || (tech.role === 'bench_tech' && tech.state === 'REPAIRING')) {
        releaseTechAssignments(state, tech);
        tech.state = 'IDLE';
      }
    }
    emitFloorEvent(state, x, y, 'NO CAGE ON FLOOR!', 'warn');
  }
  return true;
}

export function placeStoredCage(state: SimState, x: number, y: number): boolean {
  const stored = state.storedCages ?? 0;
  if (stored <= 0 || !isCageDestinationFree(state, x, y)) return false;

  state.storedCages = stored - 1;
  state.grid.tiles[y][x] = {
    x,
    y,
    type: 'parts_cage',
    walkable: false,
    entityId: null,
  };
  emitFloorEvent(state, x, y, 'CAGE PLACED', 'repair');
  return true;
}
