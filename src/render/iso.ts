import type { GridPos } from '../sim/types';

export const TILE_W = 64;
export const TILE_H = 32;

export const ISO_LAYOUT_CONFIG = {
  minScale: 0.35,
  maxScale: 1.45,
  padX: 20,
  padTop: 72,
  padBottom: 86,
  cabinetHeadroomRatio: 1.4,
} as const;

export interface IsoPoint {
  readonly sx: number;
  readonly sy: number;
}

export interface IsoLayout {
  readonly originX: number;
  readonly originY: number;
  readonly scale: number;
}

/** Projects grid coordinates (x, y) to the screen center of that isometric tile. */
export function gridToIso(
  x: number,
  y: number,
  originX: number,
  originY: number,
  scale = 1,
): IsoPoint {
  const halfW = (TILE_W * scale) / 2;
  const halfH = (TILE_H * scale) / 2;
  return {
    sx: originX + (x - y) * halfW,
    sy: originY + (x + y) * halfH,
  };
}

/** Maps screen coordinates back to the integer grid tile containing (sx, sy). */
export function isoToGrid(
  sx: number,
  sy: number,
  originX: number,
  originY: number,
  scale = 1,
): GridPos {
  const halfW = (TILE_W * scale) / 2;
  const halfH = (TILE_H * scale) / 2;
  const dx = (sx - originX) / halfW;
  const dy = (sy - originY) / halfH;
  return {
    x: Math.floor((dx + dy) / 2 + 0.5),
    y: Math.floor((dy - dx) / 2 + 0.5),
  };
}

/** Computes a centered origin and uniform scale factor so the full map fits inside viewW x viewH. */
export function computeIsoOrigin(
  gridW: number,
  gridH: number,
  viewW: number,
  viewH: number,
): IsoLayout {
  const baseHalfW = TILE_W / 2;
  const baseHalfH = TILE_H / 2;
  const baseHeadroom = TILE_H * ISO_LAYOUT_CONFIG.cabinetHeadroomRatio;
  const baseMapW = (gridW + gridH) * baseHalfW;
  const baseMapH = (gridW + gridH) * baseHalfH + baseHeadroom;

  const availW = Math.max(120, viewW - ISO_LAYOUT_CONFIG.padX * 2);
  const availH = Math.max(120, viewH - ISO_LAYOUT_CONFIG.padTop - ISO_LAYOUT_CONFIG.padBottom);
  const rawScale = Math.min(availW / baseMapW, availH / baseMapH);
  const scale = Math.max(ISO_LAYOUT_CONFIG.minScale, Math.min(ISO_LAYOUT_CONFIG.maxScale, rawScale));

  const halfW = baseHalfW * scale;
  const halfH = baseHalfH * scale;
  const headroom = baseHeadroom * scale;

  const originX = viewW / 2 - ((gridW - gridH) / 2) * halfW;
  const usableCenterY =
    ISO_LAYOUT_CONFIG.padTop + (viewH - ISO_LAYOUT_CONFIG.padTop - ISO_LAYOUT_CONFIG.padBottom) / 2;
  const originY = usableCenterY - ((gridW + gridH - 2) * halfH - headroom) / 2;

  return {
    originX: Math.round(originX),
    originY: Math.round(originY),
    scale,
  };
}
