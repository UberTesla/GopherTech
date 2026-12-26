import type Phaser from 'phaser';
import { getEffectiveCabinetType, isHighLimitMachine } from '../sim/cabinetConfig';
import { getStaffInitials } from '../sim/meal';
import { getRoomDoorTile, isRoomStaffed, CASINO_ROOM_DEFS } from '../sim/roomConfig';
import { getTechTier } from '../sim/progression';
import type { CasinoRoom, FloorBottleneck, SimState } from '../sim/types';
import {
  getCabinetFrameKey,
  getChairTileOffset,
  getGuestFrameKey,
  getRoomPropFrameKey,
  getRoomTileFrameKey,
  getStaffFrameKey,
} from './assetManifest';
import { ISO_DEPTH_LAYERS, computeFloorDepth, computeIsoDepth, computeShadowDepth } from './depthSort';
import type { StaffHopOffset } from './floorReactions';
import type { GlowsAndBeaconsMode, GraphicsConfig } from './graphicsSettings';
import { gridToIso, rotateGrid } from './iso';
import type { IsoLayout } from './iso';
import { RENDER_CONFIG, diamondPath } from './isoDraw';
import type { ViewMode } from './isoDraw';
import type { SpriteRegistry } from './proceduralSprites';
import { buildRoomWallSegments, getRoomPropTiles } from './roomGeometry';
import type { SpritePool } from './spritePool';

export interface SpritePassOptions {
  readonly layout: IsoLayout;
  readonly viewMode: ViewMode;
  readonly graphics: GraphicsConfig;
  readonly visualBurstActive?: boolean;
  readonly elapsedMs: number;
  readonly flashBright: boolean;
  readonly slowPulseAlpha: number;
  readonly selectedMachineId: string | null;
  readonly cameraZoom: number;
  readonly showDepthGrid: boolean;
  readonly escalatedIds: ReadonlySet<string>;
  readonly wobbleOffsets?: ReadonlyMap<string, number>;
  readonly staffHops?: ReadonlyMap<string, StaffHopOffset>;
  readonly topBottleneck?: FloorBottleneck | null;
}

const ROOM_WALL_COLORS: Readonly<Record<string, { back: number; front: number; border: number }>> = {
  main_cage: { back: 0x065f46, front: 0x047857, border: 0x2dd4bf },
  service_bar: { back: 0x881337, front: 0x9f1239, border: 0xf472b6 },
  players_club_desk: { back: 0x581c87, front: 0x6d28d9, border: 0xc084fc },
  break_room: { back: 0x155e75, front: 0x0e7490, border: 0x38bdf8 },
  restrooms: { back: 0x1e40af, front: 0x1d4ed8, border: 0x93c5fd },
};

function drawWallSegment(
  g: Phaser.GameObjects.Graphics,
  sx: number,
  sy: number,
  halfW: number,
  halfH: number,
  side: 'N' | 'S' | 'E' | 'W',
  wallH: number,
  fill: number,
  border: number,
  fillAlpha = 0.88,
  borderAlpha = 0.72,
): void {
  g.fillStyle(fill, fillAlpha);
  g.lineStyle(1, border, borderAlpha);
  g.beginPath();
  if (side === 'N') {
    g.moveTo(sx, sy - halfH);
    g.lineTo(sx + halfW, sy);
    g.lineTo(sx + halfW, sy - wallH);
    g.lineTo(sx, sy - halfH - wallH);
  } else if (side === 'W') {
    g.moveTo(sx - halfW, sy);
    g.lineTo(sx, sy - halfH);
    g.lineTo(sx, sy - halfH - wallH);
    g.lineTo(sx - halfW, sy - wallH);
  } else if (side === 'S') {
    g.moveTo(sx - halfW, sy);
    g.lineTo(sx, sy + halfH);
    g.lineTo(sx, sy + halfH - wallH);
    g.lineTo(sx - halfW, sy - wallH);
  } else {
    g.moveTo(sx, sy + halfH);
    g.lineTo(sx + halfW, sy);
    g.lineTo(sx + halfW, sy - wallH);
    g.lineTo(sx, sy + halfH - wallH);
  }
  g.closePath();
  g.fillPath();
  g.strokePath();
}

function getRotDepth(x: number, y: number, layer: number, layout: IsoLayout): number {
  const { rx, ry } = rotateGrid(x, y, layout.gridW, layout.gridH, layout.rotation);
  return computeIsoDepth(rx, ry, layer);
}

function getRotFloorDepth(x: number, y: number, layout: IsoLayout): number {
  const { rx, ry } = rotateGrid(x, y, layout.gridW, layout.gridH, layout.rotation);
  return computeFloorDepth(rx, ry);
}

function getRotShadowDepth(x: number, y: number, layout: IsoLayout): number {
  const { rx, ry } = rotateGrid(x, y, layout.gridW, layout.gridH, layout.rotation);
  return computeShadowDepth(rx, ry);
}

function drawOutlineCabinetWireframe(
  g: Phaser.GameObjects.Graphics,
  sx: number,
  sy: number,
  halfW: number,
  halfH: number,
  boxH: number,
): void {
  const bw = halfW * 0.62;
  const bh = halfH * 0.62;
  g.lineStyle(1.4, 0x38bdf8, 0.85);
  diamondPath(g, sx, sy, bw, bh);
  g.strokePath();
  diamondPath(g, sx, sy - boxH, bw, bh);
  g.strokePath();
  g.beginPath();
  g.moveTo(sx - bw, sy);
  g.lineTo(sx - bw, sy - boxH);
  g.moveTo(sx + bw, sy);
  g.lineTo(sx + bw, sy - boxH);
  g.moveTo(sx, sy - bh);
  g.lineTo(sx, sy - bh - boxH);
  g.moveTo(sx, sy + bh);
  g.lineTo(sx, sy + bh - boxH);
  g.strokePath();
}

export function renderSpritePass(
  state: SimState,
  pool: SpritePool,
  registry: SpriteRegistry,
  gFloor: Phaser.GameObjects.Graphics,
  gBackWalls: Phaser.GameObjects.Graphics,
  gFrontWalls: Phaser.GameObjects.Graphics,
  gOverlay: Phaser.GameObjects.Graphics,
  opts: SpritePassOptions,
): { roomLabels: Map<string, { sx: number; y: number; text: string; color: string }> } {
  const {
    layout,
    viewMode,
    graphics,
    visualBurstActive = false,
    elapsedMs,
    flashBright,
    slowPulseAlpha,
    selectedMachineId,
    showDepthGrid,
    escalatedIds,
    wobbleOffsets,
    staffHops,
    topBottleneck,
  } = opts;
  const { halfW, halfH, scale } = layout;
  const roomLabels = new Map<string, { sx: number; y: number; text: string; color: string }>();
  const effectiveGlow: GlowsAndBeaconsMode =
    graphics.reducedMotion && graphics.glowsAndBeacons === 'animated'
      ? 'static'
      : graphics.glowsAndBeacons;

  const tileAlpha = viewMode === 'solid' ? 1 : viewMode === 'xray' ? 0.78 : 0.35;
  const backFillAlpha = viewMode === 'solid' ? 0.88 : viewMode === 'xray' ? 0.28 : 0.08;
  const backBorderAlpha = viewMode === 'solid' ? 0.72 : viewMode === 'xray' ? 0.6 : 0.85;
  const frontFillAlpha = viewMode === 'solid' ? 0.88 : viewMode === 'xray' ? 0.22 : 0.06;
  const frontBorderAlpha = viewMode === 'solid' ? 0.72 : viewMode === 'xray' ? 0.55 : 0.85;
  const propAlpha = viewMode === 'solid' ? 1 : viewMode === 'xray' ? 0.38 : 0.18;
  const stoolAlpha = viewMode === 'solid' ? 1 : viewMode === 'xray' ? 0.55 : 0.35;
  const cabTint = viewMode === 'xray' ? 0xbae6fd : viewMode === 'outline' ? 0x7dd3fc : undefined;

  pool.beginFrame();
  pool.beginDebug();
  gFloor.clear();
  gFloor.setDepth(-1400);
  gBackWalls.clear();
  gBackWalls.setDepth(-400);
  gFrontWalls.clear();
  gFrontWalls.setDepth(3200);
  gOverlay.clear();
  gOverlay.setDepth(3300);

  const roomByTile = new Map<string, CasinoRoom>();
  for (const room of state.rooms ?? []) {
    for (let dy = 0; dy < room.height; dy += 1) {
      for (let dx = 0; dx < room.width; dx += 1) {
        roomByTile.set(`${room.x + dx},${room.y + dy}`, room);
      }
    }
  }

  // 1. Floor carpet & room interior tiles
  const carpetRef = graphics.carpetPattern ? registry.get('tile_carpet') : undefined;
  for (let y = 0; y < state.grid.height; y += 1) {
    for (let x = 0; x < state.grid.width; x += 1) {
      const tile = state.grid.tiles[y][x];
      const { sx, sy } = gridToIso(x, y, layout);
      const room = roomByTile.get(`${x},${y}`);
      if (room || tile.type === 'parts_cage' || graphics.carpetPattern) {
        const tileKey = room
          ? getRoomTileFrameKey(room.id)
          : tile.type === 'parts_cage'
            ? getRoomTileFrameKey('parts_cage')
            : 'tile_carpet';
        const ref = registry.get(tileKey) ?? carpetRef;
        if (ref) {
          pool.place(ref, sx, sy, getRotFloorDepth(x, y, layout), { alpha: tileAlpha });
        } else {
          const flatFill = (x + y) % 2 === 0 ? RENDER_CONFIG.tileColors.floor : RENDER_CONFIG.tileColors.floorAlt;
          gFloor.fillStyle(flatFill, tileAlpha);
          diamondPath(gFloor, sx, sy, halfW * 0.99, halfH * 0.99);
          gFloor.fillPath();
        }
      } else {
        const flatFill = (x + y) % 2 === 0 ? RENDER_CONFIG.tileColors.floor : RENDER_CONFIG.tileColors.floorAlt;
        gFloor.fillStyle(flatFill, tileAlpha);
        gFloor.lineStyle(0.6, RENDER_CONFIG.tileColors.border, 0.35);
        diamondPath(gFloor, sx, sy, halfW * 0.99, halfH * 0.99);
        gFloor.fillPath();
        gFloor.strokePath();
      }
      if (tile.type === 'entrance') {
        gFloor.lineStyle(2, 0xf5b942, 0.85);
        diamondPath(gFloor, sx, sy, halfW * 0.72, halfH * 0.72);
        gFloor.strokePath();
      }
      if (viewMode === 'outline') {
        gFloor.lineStyle(1, 0x38bdf8, 0.35);
        diamondPath(gFloor, sx, sy, halfW * 0.98, halfH * 0.98);
        gFloor.strokePath();
      } else if (showDepthGrid) {
        gFloor.lineStyle(0.8, 0x38bdf8, 0.28);
        diamondPath(gFloor, sx, sy, halfW * 0.98, halfH * 0.98);
        gFloor.strokePath();
      }
      if (tile.type === 'parts_cage') {
        if (viewMode === 'outline') {
          gFloor.lineStyle(1.2, 0x38bdf8, 0.75);
          diamondPath(gFloor, sx, sy, halfW * 0.78, halfH * 0.78);
          gFloor.strokePath();
        }
        if (graphics.roomProps) {
          const propRef = registry.get(getRoomPropFrameKey('parts_cage'));
          if (propRef) {
            pool.place(propRef, sx, sy, getRotDepth(x, y, ISO_DEPTH_LAYERS.cabinet, layout), { alpha: propAlpha });
          }
        } else {
          gFloor.fillStyle(0xb45309, 0.55);
          gFloor.lineStyle(1.6, 0xf59e0b, 0.9);
          diamondPath(gFloor, sx, sy, halfW * 0.74, halfH * 0.74);
          gFloor.fillPath();
          gFloor.strokePath();
        }
      }
    }
  }

  // 2. Dynamic cutaway room walls & safe interior props
  for (const room of state.rooms ?? []) {
    const colors = ROOM_WALL_COLORS[room.id] ?? { back: 0x334155, front: 0x475569, border: 0x94a3b8 };
    const door = getRoomDoorTile(room, state.grid.width, state.grid.height);
    if (room.id !== 'break_room') {
      const segs = buildRoomWallSegments(room, state.grid.width, state.grid.height);
      for (const seg of segs) {
        const { sx, sy } = gridToIso(seg.x, seg.y, layout);
        if (seg.kind === 'back') {
          drawWallSegment(
            gBackWalls, sx, sy, halfW, halfH, seg.side, 18 * scale,
            colors.back, colors.border, backFillAlpha, backBorderAlpha,
          );
        } else {
          drawWallSegment(
            gFrontWalls, sx, sy, halfW, halfH, seg.side, 7 * scale,
            colors.front, colors.border, frontFillAlpha, frontBorderAlpha,
          );
        }
      }
    }
    const dPt = gridToIso(door.x, door.y, layout);
    gFloor.lineStyle(2, showDepthGrid ? 0x22c55e : 0xf5b942, 0.95);
    diamondPath(gFloor, dPt.sx, dPt.sy, halfW * 0.56, halfH * 0.56);
    gFloor.strokePath();

    if (graphics.roomProps) {
      const propRef = registry.get(getRoomPropFrameKey(room.id));
      if (propRef) {
        for (const pTile of getRoomPropTiles(room, state.grid.width, state.grid.height)) {
          const { sx, sy } = gridToIso(pTile.x, pTile.y, layout);
          if (viewMode === 'outline') {
            gFloor.lineStyle(1.1, 0x38bdf8, 0.7);
            diamondPath(gFloor, sx, sy, halfW * 0.72, halfH * 0.72);
            gFloor.strokePath();
          }
          pool.place(propRef, sx, sy, getRotDepth(pTile.x, pTile.y, ISO_DEPTH_LAYERS.room_prop, layout), {
            scale: 0.9,
            alpha: propAlpha,
          });
        }
      }
    }
    const center = gridToIso(room.x + (room.width - 1) / 2, room.y + (room.height - 1) / 2, layout);
    if (topBottleneck?.targetRoomId === room.id && effectiveGlow !== 'off') {
      const bnAlpha = effectiveGlow === 'static' ? 0.8 : 0.4 + 0.5 * slowPulseAlpha;
      gFloor.lineStyle(2.5, 0xf59e0b, bnAlpha);
      diamondPath(gFloor, center.sx, center.sy, halfW * room.width * 0.52, halfH * room.height * 0.52);
      gFloor.strokePath();
    }
    const staffed = isRoomStaffed(state, room.id);
    const def = CASINO_ROOM_DEFS[room.id];
    roomLabels.set(room.id, {
      sx: center.sx,
      y: center.sy - (room.id === 'break_room' ? 8 : 24),
      text: `${staffed ? '● ' : '○ '}${def.shortLabel}`,
      color: staffed ? '#86efac' : '#fde68a',
    });
  }

  // 3. Cabinets, stools & overlays
  const stoolRef = registry.get('cab_stool');
  const ropeRef = registry.get('ov_velvet_rope');
  const occRef = registry.get('ov_occupied_glow');
  const doorRef = registry.get('ov_open_door');
  const oosRef = registry.get('ov_oos_tag');
  const faultCandleRef = registry.get('ov_candle_fault');
  const jpCandleRef = registry.get('ov_candle_jackpot');
  const gamCandleRef = registry.get('ov_candle_gaming');

  for (const m of state.machines) {
    const facing = m.facing ?? 'S';
    const cabType = getEffectiveCabinetType(m);
    const { sx: baseSx, sy } = gridToIso(m.pos.x, m.pos.y, layout);
    const sx = baseSx + (wobbleOffsets?.get(m.id) ?? 0);
    const cabDepth = getRotDepth(m.pos.x, m.pos.y, ISO_DEPTH_LAYERS.cabinet, layout);

    if (m.id === selectedMachineId) {
      gFloor.lineStyle(2.8, RENDER_CONFIG.selectionAccentColor, 1);
      diamondPath(gFloor, sx, sy, halfW * 0.98, halfH * 0.98);
      gFloor.strokePath();
    } else if (topBottleneck?.targetMachineId === m.id && effectiveGlow !== 'off') {
      const bnAlpha = effectiveGlow === 'static' ? 0.85 : 0.45 + 0.5 * slowPulseAlpha;
      gFloor.lineStyle(2.6, 0xf59e0b, bnAlpha);
      diamondPath(gFloor, sx, sy, halfW * 1.02, halfH * 1.02);
      gFloor.strokePath();
    }

    if (graphics.roomProps && isHighLimitMachine(m) && ropeRef) {
      pool.place(ropeRef, sx, sy + 2, getRotDepth(m.pos.x, m.pos.y, ISO_DEPTH_LAYERS.rope, layout));
    }

    const cabRef = registry.get(getCabinetFrameKey(cabType, facing));
    if (cabRef) {
      const cabAlpha =
        viewMode === 'xray'
          ? 0.36
          : viewMode === 'outline'
            ? 0.16
            : m.state === 'POWERED_OFF'
              ? 0.65
              : 1;
      pool.place(cabRef, sx, sy, cabDepth, { alpha: cabAlpha, tint: cabTint });
    }
    if (viewMode === 'outline') {
      const boxH = (cabType === 'poker' ? 38 : cabType === 'video' ? 54 : 52) * scale;
      drawOutlineCabinetWireframe(gOverlay, sx, sy, halfW, halfH, boxH);
    }

    const off = getChairTileOffset(facing);
    if (stoolRef) {
      const chairX = m.pos.x + off.x * 0.56;
      const chairY = m.pos.y + off.y * 0.56;
      const cPt = gridToIso(chairX, chairY, layout);
      pool.place(stoolRef, cPt.sx, cPt.sy, getRotDepth(chairX, chairY, ISO_DEPTH_LAYERS.stool, layout), {
        scale: 0.85,
        alpha: stoolAlpha,
      });
    }

    const ovDepth = getRotDepth(m.pos.x, m.pos.y, ISO_DEPTH_LAYERS.overlay, layout);
    if (effectiveGlow !== 'off' && m.state === 'IN_USE' && occRef) {
      const occAlpha = effectiveGlow === 'static' ? 0.65 : 0.55 + 0.3 * slowPulseAlpha;
      pool.place(occRef, sx, sy, ovDepth, { alpha: occAlpha });
    }
    if ((m.state === 'DIAGNOSING' || m.state === 'REPAIRING') && doorRef) {
      pool.place(doorRef, sx, sy, ovDepth);
    }
    if (m.state === 'OUT_OF_SERVICE' && m.oosReason !== 'coin_test' && oosRef) {
      pool.place(oosRef, sx, sy, ovDepth);
    }
    if (effectiveGlow !== 'off') {
      const candleY = sy - (cabType === 'poker' ? 50 : cabType === 'video' ? 68 : 66);
      const isBurstCab = visualBurstActive && state.machines.indexOf(m) < 4;
      if ((m.state === 'JACKPOT_LOCKUP' || (isBurstCab && state.machines.indexOf(m) % 2 === 0)) && jpCandleRef) {
        const s = effectiveGlow === 'static' ? 1 : flashBright ? 1.15 : 0.8;
        const a = effectiveGlow === 'static' ? 0.92 : flashBright ? 1 : 0.55;
        pool.place(jpCandleRef, sx, candleY, ovDepth + 0.5, { scale: s, alpha: a });
      } else if ((m.state === 'FAULTED' || m.diagnosticCase?.isRepeatCall || isBurstCab) && faultCandleRef) {
        const s = effectiveGlow === 'static' ? 1 : flashBright ? 1.1 : 0.75;
        const a = effectiveGlow === 'static' ? 0.9 : flashBright ? 0.95 : 0.4;
        pool.place(faultCandleRef, sx, candleY, ovDepth + 0.5, { scale: s, alpha: a });
      } else if ((m.state === 'AWAITING_INSPECTOR' || escalatedIds.has(m.id) || m.diagnosticCase?.disputedJackpot) && gamCandleRef) {
        const s = effectiveGlow === 'static' ? 1 : 0.85 + 0.25 * slowPulseAlpha;
        const a = effectiveGlow === 'static' ? 0.88 : 0.55 + 0.45 * slowPulseAlpha;
        pool.place(gamCandleRef, sx, candleY, ovDepth + 0.5, { scale: s, alpha: a });
      }
    }
    if (showDepthGrid) {
      pool.placeDebugText(sx, sy + 6, `${Math.round(cabDepth)}`);
    }
  }

  // 4. Characters (Staff, Patrons, Gaming Inspector)
  const shadowRef = graphics.shadows ? registry.get('char_shadow') : undefined;
  const bob = graphics.characterBob && !graphics.reducedMotion ? Math.abs(Math.sin(elapsedMs / 130)) * 3.2 : 0;

  for (const p of state.patrons) {
    const { sx, sy } = gridToIso(p.x, p.y, layout);
    const moving = p.path.length > 0;
    const seatShift = p.state === 'PLAYING' ? -4 : 0;
    const flipX = moving && p.path[0] ? p.path[0].x < p.x : false;
    if (shadowRef) pool.place(shadowRef, sx, sy + 1, getRotShadowDepth(p.x, p.y, layout));
    const pRef = registry.get(getGuestFrameKey(p.tier ?? 'bronze'));
    if (pRef) {
      pool.place(pRef, sx, sy + seatShift - (moving ? bob : 0), getRotDepth(p.x, p.y, ISO_DEPTH_LAYERS.entity, layout), { flipX, scale: 0.86 });
    }
    if (showDepthGrid) {
      pool.placeDebugText(sx, sy + 10, `P:${Math.round(getRotDepth(p.x, p.y, ISO_DEPTH_LAYERS.entity, layout))}`, '#fde68a');
    }
  }

  for (const t of state.techs) {
    const { sx, sy } = gridToIso(t.pos.x, t.pos.y, layout);
    const moving = t.path.length > 0;
    const flipX = moving && t.path[0] ? t.path[0].x < t.pos.x : false;
    const d = getRotDepth(t.pos.x, t.pos.y, ISO_DEPTH_LAYERS.entity, layout);
    if (shadowRef) pool.place(shadowRef, sx, sy + 1, getRotShadowDepth(t.pos.x, t.pos.y, layout));
    const tRef = registry.get(getStaffFrameKey(t.role, getTechTier(t)));
    if (tRef) {
      const hop = staffHops?.get(t.id);
      const baseScale = 0.92;
      pool.place(
        tRef,
        sx,
        sy - (moving ? bob : 0) + (hop?.dy ?? 0),
        d,
        {
          flipX,
          scale: baseScale,
          scaleX: baseScale * (hop?.scaleX ?? 1),
          scaleY: baseScale * (hop?.scaleY ?? 1),
          alpha: t.suspended ? 0.5 : 1,
        },
      );
    }
    if (showDepthGrid) {
      pool.placeDebugText(sx, sy + 10, `${getStaffInitials(t)}:${Math.round(d)}`, '#86efac');
    }
  }

  if (state.inspector.status === 'ON_SITE' && state.inspector.x !== undefined && state.inspector.y !== undefined) {
    const { sx, sy } = gridToIso(state.inspector.x, state.inspector.y, layout);
    const d = getRotDepth(state.inspector.x, state.inspector.y, ISO_DEPTH_LAYERS.entity, layout);
    if (shadowRef) pool.place(shadowRef, sx, sy + 1, getRotShadowDepth(state.inspector.x, state.inspector.y, layout));
    const iRef = registry.get('char_gaming_inspector');
    if (iRef) pool.place(iRef, sx, sy, d, { scale: 0.96 });
  }

  pool.endFrame();
  pool.endDebug();
  return { roomLabels };
}
