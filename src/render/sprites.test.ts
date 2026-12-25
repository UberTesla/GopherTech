import { describe, expect, it } from 'vitest';
import {
  ASSET_MANIFEST,
  ASSET_MANIFEST_BY_KEY,
  getCabinetFrameKey,
  getChairTileOffset,
  getGuestFrameKey,
  getStaffFrameKey,
} from './assetManifest';
import { ISO_DEPTH_LAYERS, computeFloorDepth, computeIsoDepth, computeShadowDepth } from './depthSort';
import { buildRoomWallSegments, getRoomPropTiles } from './roomGeometry';

describe('Task 40: Isometric Sprite Atlas Pipeline & Pure Render Helpers', () => {
  it('computes strict isometric depth ordering by tile and layer precedence', () => {
    const back = computeIsoDepth(4, 5, ISO_DEPTH_LAYERS.cabinet);
    const mid = computeIsoDepth(5, 5, ISO_DEPTH_LAYERS.cabinet);
    const front = computeIsoDepth(5, 6, ISO_DEPTH_LAYERS.cabinet);
    expect(front).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(back);

    // Same tile layer precedence
    const floor = computeIsoDepth(5, 5, ISO_DEPTH_LAYERS.floor);
    const shadow = computeIsoDepth(5, 5, ISO_DEPTH_LAYERS.shadow);
    const backWall = computeIsoDepth(5, 5, ISO_DEPTH_LAYERS.back_wall);
    const entity = computeIsoDepth(5, 5, ISO_DEPTH_LAYERS.entity);
    const cabinet = computeIsoDepth(5, 5, ISO_DEPTH_LAYERS.cabinet);
    const overlay = computeIsoDepth(5, 5, ISO_DEPTH_LAYERS.overlay);
    const frontWall = computeIsoDepth(5, 5, ISO_DEPTH_LAYERS.front_wall);
    const overhead = computeIsoDepth(5, 5, ISO_DEPTH_LAYERS.overhead_icon);
    expect(floor).toBeLessThan(shadow);
    expect(shadow).toBeLessThan(backWall);
    expect(backWall).toBeLessThan(entity);
    expect(entity).toBeLessThan(cabinet);
    expect(cabinet).toBeLessThan(overlay);
    expect(overlay).toBeLessThan(frontWall);
    expect(frontWall).toBeLessThan(overhead);
  });

  it('keeps floor and shadow depth bands strictly below all standing entities', () => {
    const frontmostFloor = computeFloorDepth(15, 11);
    const backmostShadow = computeShadowDepth(0, 0);
    const frontmostShadow = computeShadowDepth(15, 11);
    const backmostEntity = computeIsoDepth(0, 0, ISO_DEPTH_LAYERS.entity);

    expect(frontmostFloor).toBeLessThan(backmostShadow);
    expect(frontmostShadow).toBeLessThan(backmostEntity);
    expect(computeFloorDepth(5, 6)).toBeGreaterThan(computeFloorDepth(5, 5));
    expect(computeShadowDepth(5, 6)).toBeGreaterThan(computeShadowDepth(5, 5));
  });

  it('has unique assetManifest keys covering every cabinetType × facing, role, and guest tier', () => {
    const seen = new Set<string>();
    for (const spec of ASSET_MANIFEST) {
      expect(seen.has(spec.key)).toBe(false);
      seen.add(spec.key);
    }

    for (const type of ['reel', 'video', 'poker'] as const) {
      for (const facing of ['N', 'S', 'E', 'W'] as const) {
        const key = getCabinetFrameKey(type, facing);
        expect(ASSET_MANIFEST_BY_KEY[key]).toBeDefined();
      }
    }

    expect(ASSET_MANIFEST_BY_KEY[getStaffFrameKey('green_tech', '0')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getStaffFrameKey('green_tech', 'I')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getStaffFrameKey('green_tech', 'II')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getStaffFrameKey('lead_tech')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getStaffFrameKey('bench_tech')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getStaffFrameKey('attendant')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getStaffFrameKey('cage_cashier')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getStaffFrameKey('cocktail_server')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getStaffFrameKey('club_host')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getGuestFrameKey('bronze')]).toBeDefined();
    expect(ASSET_MANIFEST_BY_KEY[getGuestFrameKey('platinum')]).toBeDefined();
  });

  it('builds cutaway room wall segments omitting doorTile for arbitrary sizes including 2×2', () => {
    const room2x2 = { x: 4, y: 4, width: 2, height: 2, doorTile: { x: 4, y: 5 }, facing: 'S' as const };
    const segs = buildRoomWallSegments(room2x2);
    expect(segs.some((s) => s.x === 4 && s.y === 5 && s.side === 'S')).toBe(false);
    expect(segs.filter((s) => s.side === 'N' || s.side === 'W').every((s) => s.kind === 'back')).toBe(true);
    expect(segs.filter((s) => s.side === 'S' || s.side === 'E').every((s) => s.kind === 'front')).toBe(true);
    expect(segs).toHaveLength(7);

    const props = getRoomPropTiles(room2x2);
    expect(props.length).toBeGreaterThanOrEqual(1);
    expect(props.every((p) => !(p.x === 4 && p.y === 5))).toBe(true);
    expect(props.every((p) => p.x >= 4 && p.x < 6 && p.y >= 4 && p.y < 6)).toBe(true);

    const room4x3 = { x: 2, y: 2, width: 4, height: 3, doorTile: { x: 3, y: 4 }, facing: 'S' as const };
    const segs4x3 = buildRoomWallSegments(room4x3);
    expect(segs4x3).toHaveLength(13);
    expect(segs4x3.some((s) => s.x === 3 && s.y === 4 && s.side === 'S')).toBe(false);
  });

  it('computes chair front tile offsets for N, S, E, and W', () => {
    expect(getChairTileOffset('N')).toEqual({ x: 0, y: -1 });
    expect(getChairTileOffset('S')).toEqual({ x: 0, y: 1 });
    expect(getChairTileOffset('E')).toEqual({ x: 1, y: 0 });
    expect(getChairTileOffset('W')).toEqual({ x: -1, y: 0 });
  });
});
