import type { Grid, GridPos, TileType } from './types';

export type Coord = GridPos;

const WALKABLE_TILE_TYPES: readonly TileType[] = ['floor', 'break_room', 'entrance'];

const CARDINAL_DIRS: readonly Coord[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

function toTileCoord(pos: Coord): Coord {
  return { x: Math.round(pos.x), y: Math.round(pos.y) };
}

function coordKey(pos: Coord): string {
  return `${pos.x},${pos.y}`;
}

export function manhattanDistance(a: Coord, b: Coord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function isInBounds(grid: Grid, pos: Coord): boolean {
  return (
    pos.x >= 0 &&
    pos.x < grid.width &&
    pos.y >= 0 &&
    pos.y < grid.height &&
    grid.tiles[pos.y]?.[pos.x] !== undefined
  );
}

export function isWalkableTile(grid: Grid, pos: Coord): boolean {
  const tilePos = toTileCoord(pos);
  if (!isInBounds(grid, tilePos)) {
    return false;
  }
  const tile = grid.tiles[tilePos.y][tilePos.x];
  return tile.walkable && WALKABLE_TILE_TYPES.includes(tile.type);
}

function reconstructPath(
  cameFrom: Map<string, Coord>,
  start: Coord,
  goal: Coord,
): Coord[] {
  const path: Coord[] = [];
  let current: Coord | undefined = goal;
  const startKey = coordKey(start);

  while (current !== undefined && coordKey(current) !== startKey) {
    path.push(current);
    current = cameFrom.get(coordKey(current));
  }

  path.reverse();
  return path;
}

export function findPath(grid: Grid, start: Coord, goal: Coord): Coord[] {
  const startTile = toTileCoord(start);
  const goalTile = toTileCoord(goal);

  if (!isInBounds(grid, startTile) || !isWalkableTile(grid, goalTile)) {
    return [];
  }

  if (startTile.x === goalTile.x && startTile.y === goalTile.y) {
    return [];
  }

  const startKey = coordKey(startTile);
  const goalKey = coordKey(goalTile);

  const openList: Coord[] = [startTile];
  const openSet = new Set<string>([startKey]);
  const closedSet = new Set<string>();
  const cameFrom = new Map<string, Coord>();
  const gScore = new Map<string, number>([[startKey, 0]]);
  const fScore = new Map<string, number>([
    [startKey, manhattanDistance(startTile, goalTile)],
  ]);

  while (openList.length > 0) {
    let bestIndex = 0;
    let bestKey = coordKey(openList[0]);
    let bestF = fScore.get(bestKey) ?? Infinity;
    let bestG = gScore.get(bestKey) ?? Infinity;

    for (let i = 1; i < openList.length; i += 1) {
      const candidateKey = coordKey(openList[i]);
      const candidateF = fScore.get(candidateKey) ?? Infinity;
      const candidateG = gScore.get(candidateKey) ?? Infinity;
      if (candidateF < bestF || (candidateF === bestF && candidateG < bestG)) {
        bestIndex = i;
        bestKey = candidateKey;
        bestF = candidateF;
        bestG = candidateG;
      }
    }

    const current = openList.splice(bestIndex, 1)[0];
    openSet.delete(bestKey);

    if (bestKey === goalKey) {
      return reconstructPath(cameFrom, startTile, goalTile);
    }

    closedSet.add(bestKey);

    for (const dir of CARDINAL_DIRS) {
      const neighbor: Coord = { x: current.x + dir.x, y: current.y + dir.y };
      const neighborKey = coordKey(neighbor);

      if (closedSet.has(neighborKey) || !isWalkableTile(grid, neighbor)) {
        continue;
      }

      const tentativeG = bestG + 1;
      if (tentativeG < (gScore.get(neighborKey) ?? Infinity)) {
        cameFrom.set(neighborKey, current);
        gScore.set(neighborKey, tentativeG);
        fScore.set(
          neighborKey,
          tentativeG + manhattanDistance(neighbor, goalTile),
        );

        if (!openSet.has(neighborKey)) {
          openList.push(neighbor);
          openSet.add(neighborKey);
        }
      }
    }
  }

  return [];
}

export function findNearestWalkableAdjacent(
  grid: Grid,
  from: Coord,
  target: Coord,
): Coord | null {
  const fromTile = toTileCoord(from);
  const targetTile = toTileCoord(target);

  const candidates = CARDINAL_DIRS.map((dir) => ({
    x: targetTile.x + dir.x,
    y: targetTile.y + dir.y,
  })).filter((pos) => isWalkableTile(grid, pos));

  if (candidates.length === 0) {
    return null;
  }

  for (const candidate of candidates) {
    if (candidate.x === fromTile.x && candidate.y === fromTile.y) {
      return candidate;
    }
  }

  let bestCandidate: Coord | null = null;
  let bestPathLength = Infinity;
  let bestManhattan = Infinity;

  for (const candidate of candidates) {
    const path = findPath(grid, fromTile, candidate);
    if (path.length === 0) {
      continue;
    }

    const dist = manhattanDistance(fromTile, candidate);
    if (
      path.length < bestPathLength ||
      (path.length === bestPathLength && dist < bestManhattan)
    ) {
      bestCandidate = candidate;
      bestPathLength = path.length;
      bestManhattan = dist;
    }
  }

  return bestCandidate;
}
