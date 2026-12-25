export const ISO_DEPTH_LAYERS = {
  floor: 0,
  carpet: 0.05,
  shadow: 0.12,
  rope: 0.18,
  back_wall: 0.25,
  room_prop: 0.35,
  stool: 0.42,
  entity: 0.5,
  cabinet: 0.55,
  overlay: 0.65,
  front_wall: 0.78,
  overhead_icon: 0.92,
} as const;

export type IsoDepthLayer = keyof typeof ISO_DEPTH_LAYERS;

/**
 * Pure, headless-safe isometric depth calculator.
 * Enforces strict front-over-back ordering by tile (x + y) and
 * deterministic layer precedence at identical coordinates.
 */
export function computeIsoDepth(
  gridX: number,
  gridY: number,
  layerOffset = 0,
  stride = 100,
): number {
  const depth = (gridX + gridY) * stride + gridX * 0.01 + layerOffset * 10;
  return Math.round(depth * 1000) / 1000;
}

/**
 * Dedicated ground depth band strictly below shadows and all standing objects.
 * Prevents character feet from clipping under adjacent front floor tiles.
 */
export function computeFloorDepth(gridX: number, gridY: number): number {
  return -2000 + Math.round(((gridX + gridY) + gridX * 0.01) * 1000) / 1000;
}

/**
 * Dedicated contact-shadow depth band strictly above floor tiles and below standing entities.
 */
export function computeShadowDepth(gridX: number, gridY: number): number {
  return -1000 + Math.round(((gridX + gridY) + gridX * 0.01) * 1000) / 1000;
}
