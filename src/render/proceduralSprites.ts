import type Phaser from 'phaser';
import type { CabinetFacing, CabinetType } from '../sim/types';
import { ASSET_MANIFEST, ATLAS_KEY } from './assetManifest';
import type { SpriteFrameSpec } from './assetManifest';

export interface ResolvedSpriteRef {
  readonly textureKey: string;
  readonly frame?: string;
  readonly originX: number;
  readonly originY: number;
}

export type SpriteRegistry = ReadonlyMap<string, ResolvedSpriteRef>;

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  return { canvas, ctx };
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  fill: string,
  stroke?: string,
  lineWidth = 1,
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx - hw, cy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  hw: number,
  hh: number,
  h: number,
  top: string,
  left: string,
  right: string,
  outline = '#0b1120',
): void {
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = outline;

  // Left face
  ctx.beginPath();
  ctx.moveTo(cx - hw, baseY);
  ctx.lineTo(cx, baseY + hh);
  ctx.lineTo(cx, baseY + hh - h);
  ctx.lineTo(cx - hw, baseY - h);
  ctx.closePath();
  ctx.fillStyle = left;
  ctx.fill();
  ctx.stroke();

  // Right face
  ctx.beginPath();
  ctx.moveTo(cx, baseY + hh);
  ctx.lineTo(cx + hw, baseY);
  ctx.lineTo(cx + hw, baseY - h);
  ctx.lineTo(cx, baseY + hh - h);
  ctx.closePath();
  ctx.fillStyle = right;
  ctx.fill();
  ctx.stroke();

  // Top face (warm top-left key light)
  drawDiamond(ctx, cx, baseY - h, hw, hh, top, outline, 1.3);
}

function bakeTile(key: string, w: number, h: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(w, h);
  const cx = w / 2;
  const cy = h / 2;
  const hw = 31;
  const hh = 15.5;

  if (key === 'tile_carpet') {
    drawDiamond(ctx, cx, cy, hw, hh, '#3c1623', '#271019', 1);
    drawDiamond(ctx, cx, cy, 20, 10, '#4a1d2c', '#8a6830', 0.85);
    drawDiamond(ctx, cx, cy, 9, 4.5, '#592335', '#a67f38', 0.7);
    ctx.fillStyle = 'rgba(245, 185, 66, 0.28)';
    ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
    ctx.fillRect(cx - 13, cy - 1, 2, 2);
    ctx.fillRect(cx + 11, cy - 1, 2, 2);
    return canvas;
  }

  const palette: Record<string, [string, string, string]> = {
    tile_main_cage: ['#0d3b31', '#145346', '#2dd4bf'],
    tile_parts_cage: ['#2b3440', '#394657', '#94a3b8'],
    tile_service_bar: ['#3a1829', '#52223a', '#f472b6'],
    tile_players_club_desk: ['#2a1a42', '#3c265e', '#c084fc'],
    tile_break_room: ['#113542', '#1a4c5e', '#38bdf8'],
    tile_restrooms: ['#1e3242', '#2b475c', '#93c5fd'],
  };
  const [base, inner, accent] = palette[key] ?? ['#1e293b', '#334155', '#64748b'];
  drawDiamond(ctx, cx, cy, hw, hh, base, '#0b1120', 1);
  drawDiamond(ctx, cx, cy, 23, 11.5, inner, accent, 0.75);
  return canvas;
}

function bakeCabinet(cabType: CabinetType, facing: CabinetFacing, w: number, h: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(w, h);
  const cx = w / 2;
  const baseY = 79;
  const bodyH = cabType === 'poker' ? 30 : cabType === 'video' ? 46 : 42;
  const hw = cabType === 'poker' ? 21 : 18;
  const hh = cabType === 'poker' ? 10.5 : 9;

  // Palette per hardware class
  const colors =
    cabType === 'reel'
      ? { top: '#475569', left: '#2c384a', right: '#1e2736', trim: '#f5b942', scr: '#fef3c7' }
      : cabType === 'video'
        ? { top: '#334d63', left: '#1e3547', right: '#132433', trim: '#2dd4bf', scr: '#38bdf8' }
        : { top: '#24473d', left: '#17332c', right: '#10241f', trim: '#34d399', scr: '#6ee7b7' };

  drawIsoBox(ctx, cx, baseY, hw, hh, bodyH, colors.top, colors.left, colors.right);

  const frontVisible = facing === 'S' || facing === 'E';
  const sign = facing === 'E' ? 1 : -1;

  if (frontVisible) {
    // Draw illuminated front screen + button deck
    ctx.beginPath();
    ctx.moveTo(cx + sign * 2, baseY + hh - bodyH * 0.84);
    ctx.lineTo(cx + sign * (hw - 2), baseY - bodyH * 0.84 + 2);
    ctx.lineTo(cx + sign * (hw - 2), baseY - bodyH * 0.34 + 2);
    ctx.lineTo(cx + sign * 2, baseY + hh - bodyH * 0.34);
    ctx.closePath();
    ctx.fillStyle = '#0b1120';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx + sign * 3.5, baseY + hh - bodyH * 0.8);
    ctx.lineTo(cx + sign * (hw - 3.5), baseY - bodyH * 0.8 + 2.5);
    ctx.lineTo(cx + sign * (hw - 3.5), baseY - bodyH * 0.4 + 2.5);
    ctx.lineTo(cx + sign * 3.5, baseY + hh - bodyH * 0.4);
    ctx.closePath();
    ctx.fillStyle = colors.scr;
    ctx.fill();

    if (cabType === 'reel') {
      // 3-reel vertical dividers & payline bar
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      for (const frac of [0.38, 0.65]) {
        const px = cx + sign * (3.5 + (hw - 7) * frac);
        const py = baseY + hh * (1 - frac);
        ctx.beginPath();
        ctx.moveTo(px, py - bodyH * 0.8);
        ctx.lineTo(px, py - bodyH * 0.4);
        ctx.stroke();
      }
      ctx.strokeStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(cx + sign * 3.5, baseY + hh - bodyH * 0.6);
      ctx.lineTo(cx + sign * (hw - 3.5), baseY - bodyH * 0.6 + 2.5);
      ctx.stroke();
    } else if (cabType === 'video') {
      // Upper bonus dual-screen panel
      drawIsoBox(ctx, cx, baseY - bodyH - 1, hw * 0.82, hh * 0.72, 13, '#334d63', '#0ea5e9', '#1e3a5f');
    } else {
      // Poker card row accents
      ctx.fillStyle = '#0f172a';
      for (let i = 0; i < 4; i += 1) {
        const f = 0.16 + i * 0.2;
        ctx.fillRect(cx + sign * (hw * f) - 1, baseY - bodyH * 0.58 + (1 - f) * 4, 2.5, 4);
      }
    }

    // Glowing button deck ledge
    ctx.beginPath();
    ctx.moveTo(cx + sign * 1, baseY + hh - bodyH * 0.26);
    ctx.lineTo(cx + sign * (hw + 1), baseY - bodyH * 0.26 + 2);
    ctx.lineTo(cx + sign * (hw + 1), baseY - bodyH * 0.15 + 2);
    ctx.lineTo(cx + sign * 1, baseY + hh - bodyH * 0.15);
    ctx.closePath();
    ctx.fillStyle = colors.trim;
    ctx.fill();
    ctx.strokeStyle = '#0b1120';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    // Back service plate seam
    ctx.strokeStyle = '#0b1120';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 10, baseY - bodyH * 0.65, 7, 14);
    ctx.strokeRect(cx + 3, baseY - bodyH * 0.65, 7, 14);
  }

  // Stepped chrome/gold topper for Reel
  if (cabType === 'reel') {
    drawIsoBox(ctx, cx, baseY - bodyH, hw * 0.7, hh * 0.7, 9, colors.trim, '#b47f1c', '#7c5310');
  }

  // Top candle stem base
  const topStemY = cabType === 'reel' ? baseY - bodyH - 9 : cabType === 'video' ? baseY - bodyH - 14 : baseY - bodyH;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(cx - 1.5, topStemY - 7, 3, 7);
  ctx.beginPath();
  ctx.arc(cx, topStemY - 9, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = colors.trim;
  ctx.fill();
  ctx.strokeStyle = '#0b1120';
  ctx.lineWidth = 1;
  ctx.stroke();

  return canvas;
}

function bakeOverlay(key: string, w: number, h: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(w, h);
  const cx = w / 2;

  if (key === 'cab_stool') {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.32)';
    ctx.beginPath();
    ctx.ellipse(cx, 28, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.fillRect(cx - 2, 16, 4, 12);
    drawIsoBox(ctx, cx, 18, 9, 4.5, 4, '#9f1239', '#881337', '#4c0519');
    return canvas;
  }

  if (key === 'ov_occupied_glow') {
    const grad = ctx.createRadialGradient(cx, 52, 2, cx, 52, 24);
    grad.addColorStop(0, 'rgba(74, 222, 128, 0.42)');
    grad.addColorStop(1, 'rgba(74, 222, 128, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 20, w, 60);
    return canvas;
  }

  if (key === 'ov_open_door') {
    ctx.fillStyle = '#14532d';
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 1.2;
    ctx.fillRect(cx - 10, 52, 12, 18);
    ctx.strokeRect(cx - 10, 52, 12, 18);
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#0b1120';
    ctx.fillRect(cx + 6, 52, 10, 20);
    ctx.strokeRect(cx + 6, 52, 10, 20);
    return canvas;
  }

  if (key === 'ov_oos_tag') {
    ctx.fillStyle = '#991b1b';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.4;
    ctx.fillRect(cx - 16, 36, 32, 15);
    ctx.strokeRect(cx - 16, 36, 32, 15);
    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OOS', cx, 43.5);
    return canvas;
  }

  if (key === 'ov_candle_fault' || key === 'ov_candle_jackpot' || key === 'ov_candle_gaming') {
    const col = key === 'ov_candle_fault' ? '#ef4444' : key === 'ov_candle_jackpot' ? '#fbbf24' : '#a855f7';
    const grad = ctx.createRadialGradient(cx, h / 2, 2, cx, h / 2, 15);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.35, col);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return canvas;
  }

  // ov_velvet_rope
  const drawPost = (px: number, py: number): void => {
    ctx.fillStyle = '#f5b942';
    ctx.strokeStyle = '#0b1120';
    ctx.lineWidth = 1;
    ctx.fillRect(px - 2, py - 18, 4, 18);
    ctx.strokeRect(px - 2, py - 18, 4, 18);
    ctx.beginPath();
    ctx.arc(px, py - 19, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  ctx.strokeStyle = '#9f1239';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(8, 22);
  ctx.quadraticCurveTo(cx, 33, w - 8, 22);
  ctx.stroke();
  drawPost(8, 36);
  drawPost(w - 8, 36);
  return canvas;
}

function bakeProp(key: string, w: number, h: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(w, h);
  const cx = w / 2;
  const baseY = 42;

  if (key === 'prop_main_cage') {
    drawIsoBox(ctx, cx, baseY, 16, 8, 20, '#145346', '#0d3b31', '#07241e');
    ctx.strokeStyle = '#f5b942';
    ctx.lineWidth = 1.4;
    for (let dx = -9; dx <= 9; dx += 6) {
      ctx.beginPath();
      ctx.moveTo(cx + dx, baseY - 22);
      ctx.lineTo(cx + dx, baseY - 4);
      ctx.stroke();
    }
  } else if (key === 'prop_parts_cage') {
    drawIsoBox(ctx, cx, baseY, 16, 8, 22, '#64748b', '#475569', '#334155');
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(cx - 10, baseY - 14, 7, 5);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx + 3, baseY - 14, 7, 5);
  } else if (key === 'prop_service_bar') {
    drawIsoBox(ctx, cx, baseY, 17, 8.5, 16, '#881337', '#581c36', '#3b1022');
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(cx - 7, baseY - 22, 3, 7);
    ctx.fillStyle = '#f5b942';
    ctx.fillRect(cx - 1, baseY - 24, 3, 9);
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(cx + 5, baseY - 21, 3, 6);
  } else if (key === 'prop_players_club_desk') {
    drawIsoBox(ctx, cx, baseY, 16, 8, 16, '#a855f7', '#581c87', '#3b0764');
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(cx - 6, baseY - 22, 12, 6);
  } else if (key === 'prop_break_room') {
    drawIsoBox(ctx, cx, baseY, 15, 7.5, 11, '#38bdf8', '#0284c7', '#0369a1');
    drawIsoBox(ctx, cx - 2, baseY - 10, 12, 5, 9, '#7dd3fc', '#0369a1', '#0c4a6e');
  } else {
    drawIsoBox(ctx, cx, baseY, 14, 7, 15, '#e2e8f0', '#94a3b8', '#64748b');
  }
  return canvas;
}

function bakeCharacter(key: string, w: number, h: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(w, h);
  const cx = w / 2;

  if (key === 'char_shadow') {
    const grad = ctx.createRadialGradient(cx, h / 2, 1, cx, h / 2, 14);
    grad.addColorStop(0, 'rgba(2, 6, 23, 0.55)');
    grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return canvas;
  }

  const uniforms: Record<string, { body: string; accent: string; hat?: string; prop?: 'belt' | 'tablet' | 'clipboard' | 'tray' }> = {
    char_tech_0: { body: '#0ea5e9', accent: '#bae6fd', prop: 'belt' },
    char_tech_1: { body: '#0284c7', accent: '#38bdf8', prop: 'belt' },
    char_tech_2: { body: '#0d9488', accent: '#5eead4', prop: 'belt' },
    char_lead_tech: { body: '#7c3aed', accent: '#f5b942', prop: 'belt' },
    char_bench_tech: { body: '#0f766e', accent: '#fbbf24', prop: 'belt' },
    char_attendant: { body: '#db2777', accent: '#fbcfe8', prop: 'tablet' },
    char_gaming_inspector: { body: '#1e293b', accent: '#f5b942', prop: 'clipboard' },
    char_cage_cashier: { body: '#047857', accent: '#fde68a', prop: 'tablet' },
    char_cocktail_server: { body: '#9f1239', accent: '#fef3c7', prop: 'tray' },
    char_club_host: { body: '#6d28d9', accent: '#e9d5ff', prop: 'tablet' },
    guest_bronze: { body: '#9a5b32', accent: '#fdba74' },
    guest_silver: { body: '#64748b', accent: '#e2e8f0' },
    guest_gold: { body: '#b47f1c', accent: '#fef08a' },
    guest_platinum: { body: '#334155', accent: '#67e8f9' },
  };
  const u = uniforms[key] ?? { body: '#475569', accent: '#cbd5e1' };

  // Legs
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(cx - 6, 37, 5, 11);
  ctx.fillRect(cx + 1, 37, 5, 11);

  // Torso
  ctx.fillStyle = u.body;
  ctx.strokeStyle = '#0b1120';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(cx - 8, 20, 16, 19, 5);
  ctx.fill();
  ctx.stroke();

  // Collar / accent stripe
  ctx.fillStyle = u.accent;
  ctx.fillRect(cx - 6, 22, 12, 3.5);

  // Role prop detail
  if (u.prop === 'belt') {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(cx - 8, 34, 16, 3);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - 2, 34, 4, 3);
  } else if (u.prop === 'clipboard') {
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(cx + 7, 25, 6, 8);
    ctx.strokeRect(cx + 7, 25, 6, 8);
  } else if (u.prop === 'tablet') {
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(cx + 7, 27, 5, 7);
    ctx.strokeRect(cx + 7, 27, 5, 7);
  } else if (u.prop === 'tray') {
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.ellipse(cx + 10, 26, 6, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Head
  ctx.fillStyle = '#fde2c4';
  ctx.beginPath();
  ctx.arc(cx, 13, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hair / cap crown
  ctx.fillStyle = u.accent;
  ctx.beginPath();
  ctx.arc(cx, 11, 7, Math.PI, 0);
  ctx.fill();
  ctx.stroke();

  return canvas;
}

function bakeSpec(spec: SpriteFrameSpec): HTMLCanvasElement {
  if (spec.category === 'tile') return bakeTile(spec.key, spec.width, spec.height);
  if (spec.category === 'overlay') return bakeOverlay(spec.key, spec.width, spec.height);
  if (spec.category === 'prop') return bakeProp(spec.key, spec.width, spec.height);
  if (spec.category === 'character' || spec.category === 'shadow') {
    return bakeCharacter(spec.key, spec.width, spec.height);
  }
  const [, type, facing] = spec.key.split('_') as [string, CabinetType, CabinetFacing];
  return bakeCabinet(type, facing, spec.width, spec.height);
}

/**
 * Resolves every frame in ASSET_MANIFEST from the optional drop-in atlas first,
 * procedurally baking crisp canvas fallback textures for any missing frame.
 */
export function ensureFloorSprites(scene: Phaser.Scene): SpriteRegistry {
  const registry = new Map<string, ResolvedSpriteRef>();
  const hasAtlas = scene.textures.exists(ATLAS_KEY);
  const atlasTex = hasAtlas ? scene.textures.get(ATLAS_KEY) : null;

  for (const spec of ASSET_MANIFEST) {
    if (atlasTex && atlasTex.has(spec.key)) {
      registry.set(spec.key, {
        textureKey: ATLAS_KEY,
        frame: spec.key,
        originX: spec.originX,
        originY: spec.originY,
      });
      continue;
    }
    if (!scene.textures.exists(spec.key)) {
      scene.textures.addCanvas(spec.key, bakeSpec(spec));
    }
    registry.set(spec.key, {
      textureKey: spec.key,
      originX: spec.originX,
      originY: spec.originY,
    });
  }
  return registry;
}
