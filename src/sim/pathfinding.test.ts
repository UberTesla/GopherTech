import { describe, expect, it } from 'vitest';
import { findNearestWalkableAdjacent, findPath, isWalkableTile, manhattanDistance } from './pathfinding';
import type { Grid, GridTile, TileType } from './types';

function makeGrid(width: number, height: number, defaultType: TileType = 'floor'): Grid {
  const walkable = defaultType === 'floor' || defaultType === 'break_room';
  const tiles: GridTile[][] = [];
  for (let y = 0; y < height; y += 1) {
    const row: GridTile[] = [];
    for (let x = 0; x < width; x += 1) {
      row.push({ x, y, type: defaultType, walkable, entityId: null });
    }
    tiles.push(row);
  }
  return { width, height, tiles };
}

function setTile(grid: Grid, x: number, y: number, type: TileType): void {
  grid.tiles[y][x] = {
    x,
    y,
    type,
    walkable: type === 'floor' || type === 'break_room',
    entityId: type === 'cabinet' ? `cab-${x}-${y}` : null,
  };
}

describe('pathfinding', () => {
  it('routes around cabinet and parts_cage obstacles with valid 4-directional steps', () => {
    const grid = makeGrid(6, 5);
    // Vertical barrier blocking direct path from (1,2) to (4,2)
    setTile(grid, 2, 1, 'cabinet');
    setTile(grid, 2, 2, 'parts_cage');
    setTile(grid, 2, 3, 'cabinet');

    const start = { x: 1, y: 2 };
    const goal = { x: 4, y: 2 };
    const path = findPath(grid, start, goal);

    expect(path.length).toBeGreaterThan(0);
    expect(path[0]).not.toEqual(start);
    expect(path[path.length - 1]).toEqual(goal);

    let prev = start;
    for (const step of path) {
      expect(manhattanDistance(prev, step)).toBe(1);
      expect(isWalkableTile(grid, step)).toBe(true);
      prev = step;
    }
  });

  it('returns [] when the goal is completely walled off / unreachable', () => {
    const grid = makeGrid(5, 5);
    setTile(grid, 2, 1, 'cabinet');
    setTile(grid, 2, 3, 'cabinet');
    setTile(grid, 1, 2, 'parts_cage');
    setTile(grid, 3, 2, 'parts_cage');

    const path = findPath(grid, { x: 0, y: 0 }, { x: 2, y: 2 });
    expect(path).toEqual([]);
  });

  it('finds a valid adjacent aisle tile for blocked targets or null when surrounded', () => {
    const grid = makeGrid(5, 5);
    setTile(grid, 2, 2, 'cabinet');
    setTile(grid, 2, 1, 'parts_cage');
    setTile(grid, 1, 2, 'cabinet');

    const from = { x: 0, y: 2 };
    const target = { x: 2, y: 2 };
    const adjacent = findNearestWalkableAdjacent(grid, from, target);

    expect(adjacent).not.toBeNull();
    expect(manhattanDistance(adjacent!, target)).toBe(1);
    expect(isWalkableTile(grid, adjacent!)).toBe(true);
    expect(findPath(grid, from, adjacent!).length).toBeGreaterThan(0);

    // Surround target on all 4 cardinal sides
    setTile(grid, 3, 2, 'cabinet');
    setTile(grid, 2, 3, 'parts_cage');
    expect(findNearestWalkableAdjacent(grid, from, target)).toBeNull();
  });
});
