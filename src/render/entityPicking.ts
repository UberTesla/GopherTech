import type { SimState } from '../sim/types';
import { gridToIso } from './iso';
import type { IsoLayout } from './iso';

export type MovingEntityRef =
  | { readonly kind: 'tech'; readonly id: string }
  | { readonly kind: 'inspector' }
  | { readonly kind: 'patron'; readonly id: string };

export const PICKING_CONFIG = {
  minZoomFloor: 0.25,
  tech: {
    minScreenPxMouse: 26,
    minScreenPxTouch: 36,
    baseHalfWRatio: 0.72,
    maxHalfWRatio: 1.25,
    isoTopOffset: 34,
    isoBottomOffset: 5,
    topDownTopOffset: 16,
    topDownBottomOffset: 5,
  },
  inspector: {
    minScreenPxMouse: 28,
    minScreenPxTouch: 38,
    baseHalfWRatio: 0.76,
    maxHalfWRatio: 1.3,
    isoTopOffset: 36,
    isoBottomOffset: 5,
    topDownTopOffset: 16,
    topDownBottomOffset: 5,
  },
  patron: {
    minScreenPxMouse: 22,
    minScreenPxTouch: 32,
    baseHalfWRatio: 0.62,
    maxHalfWRatio: 1.15,
    isoTopOffset: 20,
    isoBottomOffset: 4,
    topDownTopOffset: 3,
    topDownBottomOffset: 3,
  },
} as const;

export function computeWorldHitRadius(
  halfW: number,
  zoom: number,
  minScreenPx: number,
  baseRatio: number,
  maxRatio: number,
): number {
  const safeZoom = Math.max(PICKING_CONFIG.minZoomFloor, zoom);
  return Math.max(halfW * baseRatio, Math.min(halfW * maxRatio, minScreenPx / safeZoom));
}

export function distanceToVerticalSegment(
  px: number,
  py: number,
  sx: number,
  topY: number,
  bottomY: number,
): number {
  const clampedY = Math.max(topY, Math.min(bottomY, py));
  return Math.hypot(px - sx, py - clampedY);
}

export function pickMovingEntityAtWorld(
  state: Pick<SimState, 'techs' | 'patrons' | 'inspector'>,
  layout: IsoLayout,
  worldX: number,
  worldY: number,
  zoom = 1,
  isTouch = false,
): MovingEntityRef | null {
  const { halfW, scale, projection } = layout;
  const isTopDown = projection === 'topdown';

  // 1. Techs / Staff (covers feet through head & initials badge)
  const techCfg = PICKING_CONFIG.tech;
  const techRadius = computeWorldHitRadius(
    halfW,
    zoom,
    isTouch ? techCfg.minScreenPxTouch : techCfg.minScreenPxMouse,
    techCfg.baseHalfWRatio,
    techCfg.maxHalfWRatio,
  );
  const techTop = (isTopDown ? techCfg.topDownTopOffset : techCfg.isoTopOffset) * scale;
  const techBot = (isTopDown ? techCfg.topDownBottomOffset : techCfg.isoBottomOffset) * scale;

  let hitTechId: string | null = null;
  let bestTechDist = techRadius;
  for (const tech of state.techs) {
    const pt = gridToIso(tech.pos.x, tech.pos.y, layout);
    const d = distanceToVerticalSegment(worldX, worldY, pt.sx, pt.sy - techTop, pt.sy + techBot);
    if (d <= bestTechDist) {
      bestTechDist = d;
      hitTechId = tech.id;
    }
  }
  if (hitTechId !== null) return { kind: 'tech', id: hitTechId };

  // 2. Gaming Inspector (on-site)
  const insp = state.inspector;
  if (insp.status === 'ON_SITE' && insp.x !== undefined && insp.y !== undefined) {
    const inspCfg = PICKING_CONFIG.inspector;
    const inspRadius = computeWorldHitRadius(
      halfW,
      zoom,
      isTouch ? inspCfg.minScreenPxTouch : inspCfg.minScreenPxMouse,
      inspCfg.baseHalfWRatio,
      inspCfg.maxHalfWRatio,
    );
    const inspTop = (isTopDown ? inspCfg.topDownTopOffset : inspCfg.isoTopOffset) * scale;
    const inspBot = (isTopDown ? inspCfg.topDownBottomOffset : inspCfg.isoBottomOffset) * scale;
    const pt = gridToIso(insp.x, insp.y, layout);
    const d = distanceToVerticalSegment(worldX, worldY, pt.sx, pt.sy - inspTop, pt.sy + inspBot);
    if (d <= inspRadius) return { kind: 'inspector' };
  }

  // 3. Guests / Patrons
  const patCfg = PICKING_CONFIG.patron;
  const patRadius = computeWorldHitRadius(
    halfW,
    zoom,
    isTouch ? patCfg.minScreenPxTouch : patCfg.minScreenPxMouse,
    patCfg.baseHalfWRatio,
    patCfg.maxHalfWRatio,
  );
  const patTop = (isTopDown ? patCfg.topDownTopOffset : patCfg.isoTopOffset) * scale;
  const patBot = (isTopDown ? patCfg.topDownBottomOffset : patCfg.isoBottomOffset) * scale;

  let hitPatronId: string | null = null;
  let bestPatronDist = patRadius;
  for (const patron of state.patrons) {
    const pt = gridToIso(patron.x, patron.y, layout);
    const d = distanceToVerticalSegment(worldX, worldY, pt.sx, pt.sy - patTop, pt.sy + patBot);
    if (d <= bestPatronDist) {
      bestPatronDist = d;
      hitPatronId = patron.id;
    }
  }
  if (hitPatronId !== null) return { kind: 'patron', id: hitPatronId };

  return null;
}
