import type { GridPos } from '../sim/types';

export const TILE_W = 64;
export const TILE_H = 32;
export const TOP_TILE_SIZE = 44;

export type IsoRotation = 0 | 1 | 2 | 3;
export type ProjectionMode = 'iso' | 'topdown';

export interface IsoCameraState {
  zoom: number;
  panX: number;
  panY: number;
  tilt: number;
  rotation: IsoRotation;
}

export const DEFAULT_CAMERA: Readonly<IsoCameraState> = {
  zoom: 1,
  panX: 0,
  panY: 0,
  tilt: 0.5,
  rotation: 0,
};

export const MIN_ZOOM = 0.65;
export const MAX_ZOOM = 2.6;

export const CAMERA_LIMITS = {
  minZoom: MIN_ZOOM,
  maxZoom: MAX_ZOOM,
  zoomStep: 0.25,
  minTilt: 0.35,
  maxTilt: 0.85,
  tiltStep: 0.1,
  panSpeedPxPerSec: 360,
  dragThresholdPx: 11,
} as const;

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
  readonly halfW: number;
  readonly halfH: number;
  readonly verticalScale: number;
  readonly tilt: number;
  readonly rotation: IsoRotation;
  readonly projection: ProjectionMode;
  readonly gridW: number;
  readonly gridH: number;
}

export function rotateGrid(
  x: number,
  y: number,
  gridW: number,
  gridH: number,
  rotation: IsoRotation,
): { rx: number; ry: number } {
  switch (rotation) {
    case 0:
      return { rx: x, ry: y };
    case 1:
      return { rx: gridH - 1 - y, ry: x };
    case 2:
      return { rx: gridW - 1 - x, ry: gridH - 1 - y };
    case 3:
      return { rx: y, ry: gridW - 1 - x };
  }
}

export function unrotateGrid(
  rx: number,
  ry: number,
  gridW: number,
  gridH: number,
  rotation: IsoRotation,
): GridPos {
  switch (rotation) {
    case 0:
      return { x: rx, y: ry };
    case 1:
      return { x: ry, y: gridH - 1 - rx };
    case 2:
      return { x: gridW - 1 - rx, y: gridH - 1 - ry };
    case 3:
      return { x: gridW - 1 - ry, y: rx };
  }
}

export function getIsoDepth(x: number, y: number, layout: IsoLayout): { depth: number; rx: number } {
  const { rx, ry } = rotateGrid(x, y, layout.gridW, layout.gridH, layout.rotation);
  return { depth: rx + ry, rx };
}

/** Projects grid coordinates (x, y) to screen/world center for isometric or top-down mode. */
export function gridToIso(x: number, y: number, layout: IsoLayout): IsoPoint {
  const { rx, ry } = rotateGrid(x, y, layout.gridW, layout.gridH, layout.rotation);
  if (layout.projection === 'topdown') {
    return {
      sx: layout.originX + rx * (layout.halfW * 2),
      sy: layout.originY + ry * (layout.halfH * 2),
    };
  }
  return {
    sx: layout.originX + (rx - ry) * layout.halfW,
    sy: layout.originY + (rx + ry) * layout.halfH,
  };
}

/** Maps screen/world coordinates back to the integer grid tile containing (sx, sy). */
export function isoToGrid(sx: number, sy: number, layout: IsoLayout): GridPos {
  if (layout.projection === 'topdown') {
    const rx = Math.floor((sx - layout.originX) / (layout.halfW * 2) + 0.5);
    const ry = Math.floor((sy - layout.originY) / (layout.halfH * 2) + 0.5);
    return unrotateGrid(rx, ry, layout.gridW, layout.gridH, layout.rotation);
  }
  const dx = (sx - layout.originX) / layout.halfW;
  const dy = (sy - layout.originY) / layout.halfH;
  const rx = Math.floor((dx + dy) / 2 + 0.5);
  const ry = Math.floor((dy - dx) / 2 + 0.5);
  return unrotateGrid(rx, ry, layout.gridW, layout.gridH, layout.rotation);
}

export interface IsoWorldBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
  readonly centerX: number;
  readonly centerY: number;
}

/** Computes a stable world-space layout (scale=1, origin=0,0) for native Phaser camera pan/zoom. */
export function computeIsoWorldLayout(
  gridW: number,
  gridH: number,
  projection: ProjectionMode = 'iso',
  rotation: IsoRotation = DEFAULT_CAMERA.rotation,
): IsoLayout {
  if (projection === 'topdown') {
    const half = TOP_TILE_SIZE / 2;
    return {
      originX: 0,
      originY: 0,
      scale: 1,
      halfW: half,
      halfH: half,
      verticalScale: 0,
      tilt: 1,
      rotation,
      projection: 'topdown',
      gridW,
      gridH,
    };
  }
  return {
    originX: 0,
    originY: 0,
    scale: 1,
    halfW: TILE_W / 2,
    halfH: TILE_H / 2,
    verticalScale: 1,
    tilt: 0.5,
    rotation,
    projection: 'iso',
    gridW,
    gridH,
  };
}

/** Computes the world-space bounding box of the isometric diamond including cabinet headroom. */
export function computeIsoBounds(layout: IsoLayout): IsoWorldBounds {
  const corners = [
    gridToIso(0, 0, layout),
    gridToIso(layout.gridW - 1, 0, layout),
    gridToIso(layout.gridW - 1, layout.gridH - 1, layout),
    gridToIso(0, layout.gridH - 1, layout),
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.sx < minX) minX = c.sx;
    if (c.sx > maxX) maxX = c.sx;
    if (c.sy < minY) minY = c.sy;
    if (c.sy > maxY) maxY = c.sy;
  }
  const headroom = TILE_H * ISO_LAYOUT_CONFIG.cabinetHeadroomRatio * layout.verticalScale;
  minX -= layout.halfW;
  maxX += layout.halfW;
  minY -= layout.halfH + headroom;
  maxY += layout.halfH;
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

/** Computes the fit-to-viewport camera zoom clamped to [MIN_ZOOM, MAX_ZOOM]. */
export function computeFitZoom(bounds: IsoWorldBounds, viewW: number, viewH: number): number {
  const availW = Math.max(120, viewW - ISO_LAYOUT_CONFIG.padX * 2);
  const availH = Math.max(120, viewH - ISO_LAYOUT_CONFIG.padTop - ISO_LAYOUT_CONFIG.padBottom);
  const fit = Math.min(availW / Math.max(1, bounds.width), availH / Math.max(1, bounds.height));
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, fit));
}

/** Computes a centered, clamped isometric layout for any viewport size and camera state. */
export function computeIsoLayout(
  gridW: number,
  gridH: number,
  viewW: number,
  viewH: number,
  camera: IsoCameraState = DEFAULT_CAMERA,
): IsoLayout {
  const tilt = Math.max(CAMERA_LIMITS.minTilt, Math.min(CAMERA_LIMITS.maxTilt, camera.tilt));
  const zoom = Math.max(CAMERA_LIMITS.minZoom, Math.min(CAMERA_LIMITS.maxZoom, camera.zoom));
  const verticalScale = Math.sqrt(Math.max(0.15, 1 - tilt * tilt)) / Math.sqrt(0.75);

  const rotW = camera.rotation % 2 === 0 ? gridW : gridH;
  const rotH = camera.rotation % 2 === 0 ? gridH : gridW;

  const baseHalfW = TILE_W / 2;
  const baseHalfH = (TILE_W * tilt) / 2;
  const baseHeadroom = TILE_H * ISO_LAYOUT_CONFIG.cabinetHeadroomRatio * verticalScale;
  const baseMapW = (rotW + rotH) * baseHalfW;
  const baseMapH = (rotW + rotH) * baseHalfH + baseHeadroom;

  const availW = Math.max(120, viewW - ISO_LAYOUT_CONFIG.padX * 2);
  const availH = Math.max(120, viewH - ISO_LAYOUT_CONFIG.padTop - ISO_LAYOUT_CONFIG.padBottom);
  const rawFit = Math.min(availW / baseMapW, availH / baseMapH);
  const fitScale = Math.max(ISO_LAYOUT_CONFIG.minScale, Math.min(ISO_LAYOUT_CONFIG.maxScale, rawFit));

  const scale = fitScale * zoom;
  const halfW = baseHalfW * scale;
  const halfH = baseHalfH * scale;
  const headroom = baseHeadroom * scale;

  const maxPanX = Math.max(viewW * 0.5, (rotW + rotH) * halfW * 0.55);
  const maxPanY = Math.max(viewH * 0.5, (rotW + rotH) * halfH * 0.55);
  const panX = Math.max(-maxPanX, Math.min(maxPanX, camera.panX));
  const panY = Math.max(-maxPanY, Math.min(maxPanY, camera.panY));

  const centerX = viewW / 2 - ((rotW - rotH) / 2) * halfW;
  const usableCenterY =
    ISO_LAYOUT_CONFIG.padTop + (viewH - ISO_LAYOUT_CONFIG.padTop - ISO_LAYOUT_CONFIG.padBottom) / 2;
  const centerY = usableCenterY - ((rotW + rotH - 2) * halfH - headroom) / 2;

  return {
    originX: Math.round(centerX + panX),
    originY: Math.round(centerY + panY),
    scale,
    halfW,
    halfH,
    verticalScale,
    tilt,
    rotation: camera.rotation,
    projection: 'iso',
    gridW,
    gridH,
  };
}
