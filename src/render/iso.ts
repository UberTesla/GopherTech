import type { GridPos } from '../sim/types';

export const TILE_W = 64;
export const TILE_H = 32;

export type IsoRotation = 0 | 1 | 2 | 3;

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

export const CAMERA_LIMITS = {
  minZoom: 0.5,
  maxZoom: 2.5,
  zoomStep: 0.2,
  minTilt: 0.35,
  maxTilt: 0.85,
  tiltStep: 0.1,
  panSpeedPxPerSec: 360,
  dragThresholdPx: 8,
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

/** Projects grid coordinates (x, y) to screen center using current zoom, pan, tilt, and rotation. */
export function gridToIso(x: number, y: number, layout: IsoLayout): IsoPoint {
  const { rx, ry } = rotateGrid(x, y, layout.gridW, layout.gridH, layout.rotation);
  return {
    sx: layout.originX + (rx - ry) * layout.halfW,
    sy: layout.originY + (rx + ry) * layout.halfH,
  };
}

/** Maps screen coordinates back to the integer grid tile containing (sx, sy). */
export function isoToGrid(sx: number, sy: number, layout: IsoLayout): GridPos {
  const dx = (sx - layout.originX) / layout.halfW;
  const dy = (sy - layout.originY) / layout.halfH;
  const rx = Math.floor((dx + dy) / 2 + 0.5);
  const ry = Math.floor((dy - dx) / 2 + 0.5);
  return unrotateGrid(rx, ry, layout.gridW, layout.gridH, layout.rotation);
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
    gridW,
    gridH,
  };
}
