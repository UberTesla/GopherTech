import type Phaser from 'phaser';
import type { InspectorState, Patron, SlotTech } from '../sim/types';
import { isRunningToJackpot } from '../sim/techHelpers';
import { TILE_W, gridToIso } from './iso';
import type { IsoLayout } from './iso';
import { RENDER_CONFIG, shadeHex } from './isoDraw';

export function drawTechBody(
  g: Phaser.GameObjects.Graphics,
  tech: SlotTech,
  layout: IsoLayout,
  flashBright: boolean,
  isFocused = false,
): { sx: number; labelY: number } {
  const { scale, verticalScale } = layout;
  const { sx, sy } = gridToIso(tech.pos.x, tech.pos.y, layout);
  const r = Math.max(4, TILE_W * scale * RENDER_CONFIG.techRadiusRatio);
  const torsoH = Math.max(7, TILE_W * scale * RENDER_CONFIG.techHeightRatio * 0.56 * verticalScale);
  const headR = Math.max(2.6, r * 0.52);
  const roleColor = RENDER_CONFIG.roleColors[tech.role];
  const stateColor = RENDER_CONFIG.techColors[tech.state];
  const runningToJackpot = isRunningToJackpot(tech);

  if (layout.projection === 'topdown') {
    const tokenR = Math.max(6, r * 0.95);
    if (isFocused) {
      g.lineStyle(2.5, flashBright ? 0x38bdf8 : 0xe0f2fe, 0.95);
      g.fillStyle(0x38bdf8, 0.22);
      g.fillCircle(sx, sy, tokenR * 1.55); g.strokeCircle(sx, sy, tokenR * 1.55);
    }
    if (runningToJackpot) {
      const auraColor = flashBright ? 0xfbbf24 : 0xf472b6;
      g.lineStyle(2, auraColor, 0.9); g.fillStyle(auraColor, 0.28);
      g.fillCircle(sx, sy, tokenR * 1.38); g.strokeCircle(sx, sy, tokenR * 1.38);
    }
    if (tech.override !== undefined) {
      g.lineStyle(1.8, 0xa78bfa, 0.92);
      g.strokeCircle(sx, sy, tokenR * 1.24);
    }
    g.fillStyle(0x020617, 0.34);
    g.fillCircle(sx + 1 * scale, sy + 1.5 * scale, tokenR * 1.05);
    g.fillStyle(roleColor, 1);
    g.lineStyle(1.4, RENDER_CONFIG.techStrokeColor, 0.95);
    g.fillCircle(sx, sy, tokenR); g.strokeCircle(sx, sy, tokenR);
    g.fillStyle(stateColor, 1);
    g.fillCircle(sx, sy, tokenR * 0.44); g.strokeCircle(sx, sy, tokenR * 0.44);
    return { sx, labelY: sy - tokenR - Math.max(2, 3 * scale) };
  }

  if (isFocused) {
    const focusColor = flashBright ? 0x38bdf8 : 0xe0f2fe;
    g.lineStyle(2.5, focusColor, 0.95);
    g.fillStyle(0x38bdf8, 0.22);
    g.fillEllipse(sx, sy + 1.5 * scale, r * 3.8, r * 2.0);
    g.strokeEllipse(sx, sy + 1.5 * scale, r * 3.8, r * 2.0);
  }

  if (runningToJackpot) {
    const auraColor = flashBright ? 0xfbbf24 : 0xf472b6;
    g.lineStyle(2, auraColor, 0.9);
    g.fillStyle(auraColor, 0.28);
    g.fillEllipse(sx, sy + 1.5 * scale, r * 3.2, r * 1.7);
    g.strokeEllipse(sx, sy + 1.5 * scale, r * 3.2, r * 1.7);
  }

  if (tech.override !== undefined) {
    g.lineStyle(1.8, 0xa78bfa, 0.92);
    g.strokeEllipse(sx, sy + 1.5 * scale, r * 2.85, r * 1.5);
  }

  // Soft ambient contact shadow
  g.fillStyle(0x020617, 0.34);
  g.fillEllipse(sx, sy + 2 * scale, r * 2.5, r * 1.25);

  // Torso / shoulder capsule
  g.fillStyle(shadeHex(roleColor, 0.8), 1);
  g.lineStyle(1.3, RENDER_CONFIG.techStrokeColor, 0.95);
  g.fillEllipse(sx, sy - torsoH * 0.48, r * 1.95, torsoH * 1.05);
  g.strokeEllipse(sx, sy - torsoH * 0.48, r * 1.95, torsoH * 1.05);

  // Role-colored shoulder collar accent
  g.fillStyle(shadeHex(roleColor, 1.22), 1);
  g.fillEllipse(sx, sy - torsoH * 0.82, r * 1.65, r * 0.72);
  g.strokeEllipse(sx, sy - torsoH * 0.82, r * 1.65, r * 0.72);

  // Head + state indicator cap
  const headY = sy - torsoH - headR * 0.55;
  g.fillStyle(0xf8fafc, 1);
  g.fillCircle(sx, headY, headR);
  g.strokeCircle(sx, headY, headR);
  g.fillStyle(stateColor, 1);
  g.fillCircle(sx, headY - headR * 0.42, Math.max(1.8, headR * 0.42));

  return { sx, labelY: headY - headR - Math.max(2, 3 * scale) };
}

export function drawPatronBody(
  g: Phaser.GameObjects.Graphics,
  patron: Patron,
  layout: IsoLayout,
): void {
  const { scale, verticalScale } = layout;
  const { sx, sy } = gridToIso(patron.x, patron.y, layout);
  const r = Math.max(3, TILE_W * scale * RENDER_CONFIG.patronRadiusRatio);
  const bodyH = Math.max(6, r * 1.55 * verticalScale);
  const headR = Math.max(2.1, r * 0.55);
  const color = RENDER_CONFIG.patronColors[patron.state];

  if (layout.projection === 'topdown') {
    const tokenR = Math.max(4.5, r * 0.85);
    g.fillStyle(0x020617, 0.3);
    g.fillCircle(sx + 0.8 * scale, sy + 1 * scale, tokenR * 1.05);
    g.fillStyle(shadeHex(color, 0.9), 1); g.lineStyle(1, 0x0f172a, 0.9);
    g.fillCircle(sx, sy, tokenR); g.strokeCircle(sx, sy, tokenR);
    g.fillStyle(shadeHex(color, 1.18), 1);
    g.fillCircle(sx, sy, tokenR * 0.48);
    return;
  }

  // Soft ambient contact shadow
  g.fillStyle(0x020617, 0.3);
  g.fillEllipse(sx, sy + 1.5 * scale, r * 2.1, r * 1.08);

  // Compact torso capsule
  g.fillStyle(shadeHex(color, 0.78), 1);
  g.lineStyle(1, 0x0f172a, 0.9);
  g.fillEllipse(sx, sy - bodyH * 0.42, r * 1.6, bodyH);
  g.strokeEllipse(sx, sy - bodyH * 0.42, r * 1.6, bodyH);

  // Head sphere
  g.fillStyle(shadeHex(color, 1.15), 1);
  g.fillCircle(sx, sy - bodyH - headR * 0.35, headR);
  g.strokeCircle(sx, sy - bodyH - headR * 0.35, headR);
}

export function drawComplianceInspector(
  g: Phaser.GameObjects.Graphics,
  inspector: InspectorState,
  layout: IsoLayout,
  slowPulseAlpha: number,
): { sx: number; labelY: number } | null {
  if (inspector.status !== 'ON_SITE' || inspector.x === undefined || inspector.y === undefined) {
    return null;
  }
  const { scale, verticalScale } = layout;
  const { sx, sy } = gridToIso(inspector.x, inspector.y, layout);
  const r = Math.max(4.5, TILE_W * scale * (RENDER_CONFIG.techRadiusRatio * 1.08));
  const torsoH = Math.max(8, TILE_W * scale * RENDER_CONFIG.techHeightRatio * 0.62 * verticalScale);
  const headR = Math.max(2.8, r * 0.54);

  if (layout.projection === 'topdown') {
    const tokenR = Math.max(7, r * 1.0);
    g.lineStyle(2, 0xfbbf24, 0.45 + 0.55 * slowPulseAlpha);
    g.fillStyle(0xfbbf24, 0.16);
    g.fillCircle(sx, sy, tokenR * 1.45); g.strokeCircle(sx, sy, tokenR * 1.45);
    g.fillStyle(0x020617, 0.36);
    g.fillCircle(sx + 1 * scale, sy + 1.5 * scale, tokenR * 1.08);
    g.fillStyle(0x1e3a8a, 1); g.lineStyle(1.6, 0xfbbf24, 0.95);
    g.fillCircle(sx, sy, tokenR); g.strokeCircle(sx, sy, tokenR);
    g.fillStyle(0xfbbf24, 1);
    g.fillCircle(sx, sy, tokenR * 0.42);
    return { sx, labelY: sy - tokenR - Math.max(3, 4 * scale) };
  }

  // Gold authority halo + contact shadow
  g.lineStyle(2, 0xfbbf24, 0.45 + 0.55 * slowPulseAlpha);
  g.fillStyle(0xfbbf24, 0.16);
  g.fillEllipse(sx, sy + 1.5 * scale, r * 3.1, r * 1.65);
  g.strokeEllipse(sx, sy + 1.5 * scale, r * 3.1, r * 1.65);

  g.fillStyle(0x020617, 0.38);
  g.fillEllipse(sx, sy + 2 * scale, r * 2.5, r * 1.25);

  // Navy blazer torso + gold sash band
  g.fillStyle(0x1e3a8a, 1);
  g.lineStyle(1.4, 0xfbbf24, 0.95);
  g.fillEllipse(sx, sy - torsoH * 0.5, r * 2.0, torsoH * 1.08);
  g.strokeEllipse(sx, sy - torsoH * 0.5, r * 2.0, torsoH * 1.08);
  g.fillStyle(0xfbbf24, 1);
  g.fillRect(sx - r * 0.85, sy - torsoH * 0.62, r * 1.7, Math.max(2, torsoH * 0.16));

  // Head + gold badge cap
  const headY = sy - torsoH - headR * 0.55;
  g.fillStyle(0xf8fafc, 1);
  g.lineStyle(1.3, 0x0f172a, 0.95);
  g.fillCircle(sx, headY, headR);
  g.strokeCircle(sx, headY, headR);
  g.fillStyle(0x172554, 1);
  g.lineStyle(1.2, 0xfbbf24, 1);
  g.fillEllipse(sx, headY - headR * 0.55, headR * 2.1, headR * 0.95);
  g.strokeEllipse(sx, headY - headR * 0.55, headR * 2.1, headR * 0.95);

  return { sx, labelY: headY - headR - Math.max(3, 4 * scale) };
}
