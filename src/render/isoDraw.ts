import type Phaser from 'phaser';
import type { CabinetFacing, CabinetModelId, CabinetType, CasinoRoom, CasinoRoomId, DenomValue, GridPos, Machine, MachineState, PatronState, SimEventKind, StaffRole, TechState, TileType } from '../sim/types';
import { CABINET_TYPE_DEFS, getEffectiveCabinetType, isHighLimitMachine } from '../sim/cabinetConfig';
import { getCabinetFrontTile } from '../sim/cabinets';
import { getRoomDoorTile, getRoomFacing, getRoomPerimeterDoorCandidates } from '../sim/roomConfig';
import type { RoomFootprintValidation } from '../sim/roomLayout';
import type { GlowsAndBeaconsMode } from './graphicsSettings';
import { TILE_W, gridToIso } from './iso';
import type { IsoLayout } from './iso';

export interface PlacementPreview {
  readonly mode:
    | 'cabinet'
    | 'deploy_stored'
    | 'move_machine'
    | 'parts_cage'
    | 'move_cage'
    | 'place_stored_cage'
    | 'place_room'
    | 'move_room'
    | 'set_room_door';
  readonly facing: CabinetFacing;
  readonly modelId: CabinetModelId;
  readonly cabinetType?: CabinetType;
  readonly denom?: DenomValue;
  readonly sourceMachineId?: string;
  readonly anchorPos?: GridPos;
  readonly roomId?: CasinoRoomId;
  readonly roomWidth?: number;
  readonly roomHeight?: number;
}

export type ViewMode = 'solid' | 'xray' | 'outline';

export const VIEW_MODE_STORAGE_KEY = 'slot-tech-sim-viewmode';
export const PROJECTION_STORAGE_KEY = 'slot-tech-sim-projection';

export const RENDER_CONFIG = {
  backgroundHex: '#0f172a',
  faultFlashPeriodMs: 500,
  statsEmitIntervalMs: 100,
  autoSaveIntervalMs: 15000,
  popupDurationMs: 1000,
  popupRisePx: 34,
  partsCageHeightRatio: 0.52,
  partsCageInset: 0.84,
  cabinetHeightRatio: 1.08,
  cabinetInset: 0.78,
  techHeightRatio: 0.65,
  techRadiusRatio: 0.19,
  patronRadiusRatio: 0.145,
  tileColors: {
    floor: 0x1e293b,
    floorAlt: 0x26354d,
    bevelLight: 0x334155,
    border: 0x0f172a,
    break_room: 0x1b4553,
    break_room_rug: 0x256577,
    parts_cage: 0xb45309,
    entrance: 0x3b4a2b,
    entranceAccent: 0xfbbf24,
    entranceBorder: 0x4ade80,
  },
  machineColors: {
    IDLE: 0x64748b, IN_USE: 0x22c55e, FAULTED: 0xef4444, DIAGNOSING: 0xfacc15,
    AWAITING_PART: 0xf97316, AWAITING_INSPECTOR: 0x475569, REPAIRING: 0xeab308, REBOOTING: 0x38bdf8,
    JACKPOT_LOCKUP: 0xf59e0b, PARTS_DONOR: 0x7c2d12, OUT_OF_SERVICE: 0x451a1a, POWERED_OFF: 0x334155,
  } as Readonly<Record<MachineState, number>>,
  beaconColors: {
    IDLE: 0x94a3b8, IN_USE: 0x4ade80, FAULTED: 0xff3b30, DIAGNOSING: 0xfde047,
    AWAITING_PART: 0xfb923c, AWAITING_INSPECTOR: 0xf59e0b, REPAIRING: 0xfacc15, REBOOTING: 0x38bdf8,
    JACKPOT_LOCKUP: 0xfde047, PARTS_DONOR: 0xf97316, OUT_OF_SERVICE: 0xf59e0b, POWERED_OFF: 0x1e293b,
  } as Readonly<Record<MachineState, number>>,
  techColors: {
    IDLE: 0xf8fafc, WALKING_TO_CABINET: 0x84cc16, DIAGNOSING: 0xfacc15,
    WALKING_TO_PARTS: 0xf59e0b, REPAIRING: 0xfde047, RESTING: 0x7dd3fc,
  } as Readonly<Record<TechState, number>>,
  roleColors: {
    attendant: 0xec4899,
    green_tech: 0x84cc16,
    lead_tech: 0xf59e0b,
    bench_tech: 0x06b6d4,
    cage_cashier: 0x10b981,
    cocktail_server: 0xf43f5e,
    club_host: 0xa855f7,
  } as Readonly<Record<StaffRole, number>>,
  roleLabelColors: {
    attendant: '#f9a8d4',
    green_tech: '#bef264',
    lead_tech: '#fde68a',
    bench_tech: '#67e8f9',
    cage_cashier: '#6ee7b7',
    cocktail_server: '#fda4af',
    club_host: '#d8b4fe',
  } as Readonly<Record<StaffRole, string>>,
  patronColors: {
    WALKING_TO_CABINET: 0xd946ef, PLAYING: 0xfef3c7, LEAVING: 0xf87171,
  } as Readonly<Record<PatronState, number>>,
  eventColors: {
    cash: '#4ade80', repair: '#38bdf8', warn: '#fbbf24', error: '#f87171',
  } as Readonly<Record<SimEventKind, string>>,
  faultFlashDimColor: 0x7f1d1d,
  selectionAccentColor: 0x38bdf8,
  selectionStrokeColor: 0xe0f2fe,
  techStrokeColor: 0x0f172a,
  techLabelColor: '#f8fafc',
} as const;

export function shadeHex(color: number, factor: number): number {
  const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return (c(((color >> 16) & 0xff) * factor) << 16)
    | (c(((color >> 8) & 0xff) * factor) << 8)
    | c((color & 0xff) * factor);
}

export function diamondPath(g: Phaser.GameObjects.Graphics, cx: number, cy: number, hw: number, hh: number): void {
  g.beginPath(); g.moveTo(cx, cy - hh); g.lineTo(cx + hw, cy); g.lineTo(cx, cy + hh); g.lineTo(cx - hw, cy); g.closePath();
}

function tilePath(g: Phaser.GameObjects.Graphics, cx: number, cy: number, hw: number, hh: number, isTopDown: boolean): void {
  if (!isTopDown) { diamondPath(g, cx, cy, hw, hh); return; }
  g.beginPath(); g.moveTo(cx - hw, cy - hh); g.lineTo(cx + hw, cy - hh); g.lineTo(cx + hw, cy + hh); g.lineTo(cx - hw, cy + hh); g.closePath();
}

export function drawIsoBox(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  h: number,
  color: number,
  fillAlpha = 1,
  strokeAlpha = 0.78,
  strokeOverride?: number,
): void {
  const stroke = strokeOverride ?? shadeHex(color, 0.35);
  g.lineStyle(fillAlpha < 0.5 ? 1.4 : 1, stroke, strokeAlpha);

  g.fillStyle(shadeHex(color, 0.82), fillAlpha);
  g.beginPath();
  g.moveTo(cx - hw, cy); g.lineTo(cx, cy + hh); g.lineTo(cx, cy + hh - h); g.lineTo(cx - hw, cy - h);
  g.closePath(); g.fillPath(); g.strokePath();

  g.fillStyle(shadeHex(color, 0.58), fillAlpha);
  g.beginPath();
  g.moveTo(cx, cy + hh); g.lineTo(cx + hw, cy); g.lineTo(cx + hw, cy - h); g.lineTo(cx, cy + hh - h);
  g.closePath(); g.fillPath(); g.strokePath();

  g.fillStyle(shadeHex(color, 1.15), fillAlpha);
  diamondPath(g, cx, cy - h, hw, hh);
  g.fillPath(); g.strokePath();
}

export function drawFloorTile(
  g: Phaser.GameObjects.Graphics, type: TileType, x: number, y: number,
  sx: number, sy: number, hw: number, hh: number, isTopDown = false,
): void {
  const colors = RENDER_CONFIG.tileColors;
  const fill = type === 'break_room' ? colors.break_room : type === 'entrance' ? colors.entrance
    : (x + y) % 2 === 0 ? colors.floor : colors.floorAlt;

  g.fillStyle(fill, 1);
  g.lineStyle(1, type === 'entrance' ? colors.entranceBorder : colors.border, type === 'entrance' ? 0.95 : 0.75);
  tilePath(g, sx, sy, hw, hh, isTopDown); g.fillPath(); g.strokePath();

  if (type === 'floor') {
    g.lineStyle(0.8, colors.bevelLight, 0.45);
    tilePath(g, sx, sy, hw * 0.9, hh * 0.9, isTopDown); g.strokePath();
  } else if (type === 'break_room') {
    g.fillStyle(colors.break_room_rug, 0.92); g.lineStyle(1.1, 0x38bdf8, 0.48);
    tilePath(g, sx, sy, hw * 0.76, hh * 0.76, isTopDown); g.fillPath(); g.strokePath();
    g.lineStyle(0.8, 0x7dd3fc, 0.25);
    tilePath(g, sx, sy, hw * 0.52, hh * 0.52, isTopDown); g.strokePath();
  } else if (type === 'entrance') {
    g.fillStyle(colors.entranceAccent, 0.34); g.lineStyle(1.5, colors.entranceAccent, 0.95);
    tilePath(g, sx, sy, hw * 0.72, hh * 0.72, isTopDown); g.fillPath(); g.strokePath();
    g.lineStyle(2, colors.entranceBorder, 1);
    g.beginPath(); g.moveTo(sx - hw * 0.22, sy + hh * 0.14); g.lineTo(sx, sy - hh * 0.18); g.lineTo(sx + hw * 0.22, sy + hh * 0.14); g.strokePath();
  }
}

export function drawPartsCage(
  g: Phaser.GameObjects.Graphics,
  sx: number,
  sy: number,
  layout: IsoLayout,
  viewMode: ViewMode = 'solid',
): void {
  const { scale, halfW, halfH, verticalScale } = layout;
  const h = TILE_W * scale * RENDER_CONFIG.partsCageHeightRatio * verticalScale;
  const k = RENDER_CONFIG.partsCageInset;
  const fillAlpha = viewMode === 'outline' ? 0.06 : viewMode === 'xray' ? 0.32 : 1;
  const strokeAlpha = viewMode === 'solid' ? 0.8 : 0.95;
  const strokeColor = viewMode === 'solid' ? undefined : 0xfbbf24;

  if (layout.projection === 'topdown') {
    const ch = halfH * k;
    const cw = halfW * k;
    g.fillStyle(0x020617, viewMode === 'outline' ? 0.18 : 0.32);
    tilePath(g, sx + 1.5 * scale, sy + 1.5 * scale, halfW * 0.9, halfH * 0.9, true); g.fillPath();
    g.fillStyle(RENDER_CONFIG.tileColors.parts_cage, fillAlpha);
    g.lineStyle(viewMode === 'solid' ? 1.2 : 1.5, strokeColor ?? 0x451a03, strokeAlpha);
    tilePath(g, sx, sy, cw, ch, true); g.fillPath(); g.strokePath();
    g.lineStyle(1, viewMode === 'outline' ? 0xfbbf24 : 0x451a03, viewMode === 'solid' ? 0.65 : 0.85);
    for (const f of [-0.45, 0, 0.45]) {
      g.beginPath(); g.moveTo(sx + cw * f, sy - ch); g.lineTo(sx + cw * f, sy + ch); g.strokePath();
      g.beginPath(); g.moveTo(sx - cw, sy + ch * f); g.lineTo(sx + cw, sy + ch * f); g.strokePath();
    }
    if (viewMode === 'solid') {
      g.fillStyle(0x78350f, 0.68);
      tilePath(g, sx, sy, cw * 0.46, ch * 0.46, true); g.fillPath();
    }
    return;
  }

  // Ambient contact shadow
  g.fillStyle(0x020617, viewMode === 'outline' ? 0.18 : 0.34);
  diamondPath(g, sx, sy + 2 * scale, halfW * 0.92, halfH * 0.92);
  g.fillPath();

  drawIsoBox(g, sx, sy, halfW * k, halfH * k, h, RENDER_CONFIG.tileColors.parts_cage, fillAlpha, strokeAlpha, strokeColor);

  // Wireframe / security cage bars on front faces
  g.lineStyle(1, viewMode === 'outline' ? 0xfbbf24 : 0x451a03, viewMode === 'solid' ? 0.65 : 0.85);
  for (const t of [0.28, 0.56, 0.8]) {
    const lx = sx - halfW * k * (1 - t);
    const ly = sy + halfH * k * t;
    g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx, ly - h); g.strokePath();
    const rx = sx + halfW * k * t;
    const ry = sy + halfH * k * (1 - t);
    g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx, ry - h); g.strokePath();
  }
  if (viewMode === 'solid') {
    g.fillStyle(0x78350f, 0.72);
    diamondPath(g, sx, sy - h, halfW * k * 0.52, halfH * k * 0.52);
    g.fillPath();
  }
}

export function drawCabinet(
  g: Phaser.GameObjects.Graphics,
  machine: Machine,
  layout: IsoLayout,
  flashBright: boolean,
  isSelected: boolean,
  slowPulseAlpha = 1,
  isEscalated = false,
  viewMode: ViewMode = 'solid',
  elapsedMs = 0,
  glowMode: GlowsAndBeaconsMode = 'animated',
): {
  sx: number;
  badgeY: number | null;
  badgeText: '?' | 'DONOR' | 'OOS' | 'OOS…' | 'COIN TEST' | 'JACKPOT!' | 'PAYOUT!' | 'REPEAT CALL' | 'STUMPED' | 'AUDIT!' | 'AUDITING' | null;
} {
  const { scale, halfW: hw, halfH: hh, verticalScale } = layout;
  const { sx, sy } = gridToIso(machine.pos.x, machine.pos.y, layout);
  const frontTile = getCabinetFrontTile(machine.pos, machine.facing ?? 'S');
  const frontPt = gridToIso(frontTile.x, frontTile.y, layout);
  const fdx = frontPt.sx - sx;
  const fdy = frontPt.sy - sy;
  const fLen = Math.max(1e-4, Math.hypot(fdx, fdy));
  const fux = fdx / fLen;
  const fuy = fdy / fLen;
  const cabType = getEffectiveCabinetType(machine);
  const trimColor = isHighLimitMachine(machine)
    ? 0xfbbf24
    : CABINET_TYPE_DEFS[cabType].trimColor;
  const isJackpot = machine.state === 'JACKPOT_LOCKUP';
  const isFaulted = machine.state === 'FAULTED';
  const isDonor = machine.state === 'PARTS_DONOR';
  const isOos = machine.state === 'OUT_OF_SERVICE';
  const isAwaitingInspector = machine.state === 'AWAITING_INSPECTOR';
  const color = isFaulted && !flashBright
    ? RENDER_CONFIG.faultFlashDimColor
    : isJackpot && !flashBright
      ? 0xb45309
      : RENDER_CONFIG.machineColors[machine.state];
  const h = TILE_W * scale * RENDER_CONFIG.cabinetHeightRatio * verticalScale;
  const k = RENDER_CONFIG.cabinetInset;
  const isTranslucent = viewMode !== 'solid';
  const fillAlpha = viewMode === 'outline' ? 0.06 : viewMode === 'xray' ? 0.34 : 1;
  const strokeColor = isTranslucent ? shadeHex(color, 1.38) : undefined;

  const isTopDown = layout.projection === 'topdown';
  const screenColor = machine.state === 'POWERED_OFF' || isDonor || isOos ? 0x0f172a
    : isJackpot ? (flashBright ? 0xfef08a : 0xf59e0b)
      : machine.state === 'IN_USE' ? (Math.floor(elapsedMs / 320) % 2 === 0 ? 0x4ade80 : 0x38bdf8)
        : isFaulted ? (flashBright ? 0xff453a : 0x450a0a) : shadeHex(color, 1.35);

  // Ambient contact shadow
  g.fillStyle(0x020617, viewMode === 'outline' ? 0.16 : 0.36);
  tilePath(g, sx, sy + 2 * scale, hw * 0.9, hh * 0.9, isTopDown); g.fillPath();

  // Status / selection floor rings (always full opacity across view modes)
  if (machine.pendingRemoval || machine.pendingInstall) {
    g.lineStyle(2.5, machine.pendingRemoval ? (flashBright ? 0xf59e0b : 0x78350f) : (flashBright ? 0x38bdf8 : 0x0369a1), 1);
    tilePath(g, sx, sy, hw * 0.96, hh * 0.96, isTopDown); g.strokePath();
  } else if (isJackpot) {
    g.lineStyle(2.6, machine.needsPayout ? (flashBright ? 0xf87171 : 0xfbbf24) : (flashBright ? 0xfef08a : 0xf59e0b), 1);
    tilePath(g, sx, sy, hw * 0.96, hh * 0.96, isTopDown); g.strokePath();
  } else if (isAwaitingInspector) {
    g.lineStyle(2.5, 0xfbbf24, 0.45 + 0.55 * slowPulseAlpha);
    tilePath(g, sx, sy, hw * 0.96, hh * 0.96, isTopDown); g.strokePath();
  } else if (isDonor) {
    g.lineStyle(2, 0xf97316, 0.9);
    tilePath(g, sx, sy, hw * 0.96, hh * 0.96, isTopDown); g.strokePath();
  } else if (isOos) {
    g.lineStyle(2, 0xdc2626, 0.85);
    tilePath(g, sx, sy, hw * 0.96, hh * 0.96, isTopDown); g.strokePath();
  } else if (machine.pendingOos && !isOos) {
    const pAlpha = glowMode === 'animated' ? 0.55 + 0.35 * slowPulseAlpha : 0.85;
    g.lineStyle(2, 0xf59e0b, pAlpha);
    tilePath(g, sx, sy, hw * 0.96, hh * 0.96, isTopDown); g.strokePath();
  } else if (isEscalated) {
    g.lineStyle(2.5, flashBright ? 0xc084fc : 0xfbbf24, 0.55 + 0.45 * slowPulseAlpha);
    tilePath(g, sx, sy, hw * 0.96, hh * 0.96, isTopDown); g.strokePath();
  }

  if (isSelected) {
    g.lineStyle(3, RENDER_CONFIG.selectionAccentColor, 1);
    tilePath(g, sx, sy, hw * 0.98, hh * 0.98, isTopDown); g.strokePath();
    g.lineStyle(1, RENDER_CONFIG.selectionStrokeColor, 1);
    tilePath(g, sx, sy, hw * 1.04, hh * 1.04, isTopDown); g.strokePath();
  }

  if (isTopDown) {
    const bw = hw * k;
    const bh = hh * k * 0.88;
    g.fillStyle(color, fillAlpha);
    g.lineStyle(isTranslucent ? 1.5 : 1.1, strokeColor ?? shadeHex(color, 0.35), isTranslucent ? 0.96 : 0.82);
    tilePath(g, sx, sy, bw, bh, true); g.fillPath(); g.strokePath();
    if (viewMode !== 'outline') {
      // Oriented front screen strip + model trim bar
      const scrX = sx + fux * bw * 0.42;
      const scrY = sy + fuy * bh * 0.42;
      const isHoriz = Math.abs(fux) > Math.abs(fuy);
      g.fillStyle(0x0b1120, isTranslucent ? 0.35 : 0.92);
      tilePath(g, scrX, scrY, isHoriz ? bw * 0.32 : bw * 0.78, isHoriz ? bh * 0.78 : bh * 0.32, true); g.fillPath();
      g.fillStyle(screenColor, isTranslucent ? 0.38 : 0.9);
      tilePath(g, scrX, scrY, isHoriz ? bw * 0.2 : bw * 0.62, isHoriz ? bh * 0.62 : bh * 0.2, true); g.fillPath();
      g.fillStyle(trimColor, isTranslucent ? 0.5 : 0.95);
      g.fillRect(sx - bw * 0.16, sy - bh * 0.16, bw * 0.32, bh * 0.32);
    }
    // Front edge chevron marker
    const chX = sx + fux * bw * 0.96;
    const chY = sy + fuy * bh * 0.96;
    const px = -fuy * 4 * scale;
    const py = fux * 4 * scale;
    g.fillStyle(trimColor, 0.95);
    g.beginPath();
    g.moveTo(chX + fux * 4 * scale, chY + fuy * 4 * scale);
    g.lineTo(chX + px, chY + py);
    g.lineTo(chX - px, chY - py);
    g.closePath(); g.fillPath();
    if (isDonor) {
      g.lineStyle(1.4, 0xf97316, 0.95);
      g.beginPath(); g.moveTo(sx - bw * 0.6, sy - bh * 0.6); g.lineTo(sx + bw * 0.6, sy + bh * 0.6);
      g.moveTo(sx - bw * 0.6, sy + bh * 0.6); g.lineTo(sx + bw * 0.6, sy - bh * 0.6); g.strokePath();
    } else if (isOos) {
      g.lineStyle(2.2, 0xf59e0b, 0.9);
      g.beginPath(); g.moveTo(sx - bw * 0.68, sy + bh * 0.45); g.lineTo(sx + bw * 0.68, sy - bh * 0.45); g.strokePath();
    }
  } else {
    drawIsoBox(g, sx, sy, hw * k, hh * k, h, color, fillAlpha, isTranslucent ? 0.96 : 0.78, strokeColor);
    if (viewMode !== 'outline') {
      // Model trim stripe along top diamond front edge
      g.lineStyle(Math.max(1.4, 2 * scale), trimColor, isTranslucent ? 0.5 : 0.92);
      g.beginPath();
      g.moveTo(sx - hw * k * 0.55, sy - h);
      g.lineTo(sx, sy + hh * k * 0.55 - h);
      g.lineTo(sx + hw * k * 0.55, sy - h);
      g.strokePath();

      if (fdy >= 0) {
        // Front faces camera: draw glowing screen + button deck on left or right visible face
        const faceSign = fdx >= 0 ? 1 : -1;
        g.fillStyle(0x0b1120, isTranslucent ? 0.35 : 0.9);
        g.beginPath();
        g.moveTo(sx + faceSign * hw * k * 0.12, sy + hh * k * 0.88 - h * 0.74);
        g.lineTo(sx + faceSign * hw * k * 0.88, sy + hh * k * 0.12 - h * 0.74);
        g.lineTo(sx + faceSign * hw * k * 0.88, sy + hh * k * 0.12 - h * 0.32);
        g.lineTo(sx + faceSign * hw * k * 0.12, sy + hh * k * 0.88 - h * 0.32);
        g.closePath(); g.fillPath();
        g.fillStyle(screenColor, isTranslucent ? 0.38 : 0.85);
        g.beginPath();
        g.moveTo(sx + faceSign * hw * k * 0.19, sy + hh * k * 0.81 - h * 0.69);
        g.lineTo(sx + faceSign * hw * k * 0.81, sy + hh * k * 0.19 - h * 0.69);
        g.lineTo(sx + faceSign * hw * k * 0.81, sy + hh * k * 0.19 - h * 0.37);
        g.lineTo(sx + faceSign * hw * k * 0.19, sy + hh * k * 0.81 - h * 0.37);
        g.closePath(); g.fillPath();
        if (cabType === 'reel') {
          g.lineStyle(1, 0x0f172a, isTranslucent ? 0.35 : 0.72);
          for (const frac of [0.4, 0.6]) {
            const rx = sx + faceSign * hw * k * frac;
            const ry = sy + hh * k * (1 - frac);
            g.beginPath();
            g.moveTo(rx, ry - h * 0.69);
            g.lineTo(rx, ry - h * 0.37);
            g.strokePath();
          }
        } else if (cabType === 'poker') {
          g.lineStyle(1.4, 0x34d399, isTranslucent ? 0.35 : 0.85);
          g.beginPath();
          g.moveTo(sx + faceSign * hw * k * 0.22, sy + hh * k * 0.78 - h * 0.39);
          g.lineTo(sx + faceSign * hw * k * 0.78, sy + hh * k * 0.22 - h * 0.39);
          g.strokePath();
        }
        g.fillStyle(shadeHex(color, 0.42), isTranslucent ? 0.32 : 0.95);
        g.beginPath();
        g.moveTo(sx + faceSign * hw * k * 0.08, sy + hh * k * 0.92 - h * 0.24);
        g.lineTo(sx + faceSign * hw * k * 0.92, sy + hh * k * 0.08 - h * 0.24);
        g.lineTo(sx + faceSign * hw * k * 0.92, sy + hh * k * 0.08 - h * 0.14);
        g.lineTo(sx + faceSign * hw * k * 0.08, sy + hh * k * 0.92 - h * 0.14);
        g.closePath(); g.fillPath();
      } else {
        // Back faces camera: subtle service plate seam on both visible faces
        g.lineStyle(1, 0x0f172a, isTranslucent ? 0.25 : 0.55);
        g.strokeRect(sx - hw * k * 0.52, sy - h * 0.46, hw * k * 0.24, h * 0.26);
        g.strokeRect(sx + hw * k * 0.28, sy - h * 0.46, hw * k * 0.24, h * 0.26);
      }
    }
    // Front-direction floor chevron so back-to-back banks stay readable from every angle
    const tipX = sx + fux * hw * 0.94;
    const tipY = sy + fuy * hh * 1.15;
    g.fillStyle(trimColor, 0.95);
    g.beginPath();
    g.moveTo(tipX, tipY);
    g.lineTo(tipX - fux * 5 * scale - fuy * 4 * scale, tipY - fuy * 3 * scale + fux * 2.5 * scale);
    g.lineTo(tipX - fux * 5 * scale + fuy * 4 * scale, tipY - fuy * 3 * scale - fux * 2.5 * scale);
    g.closePath(); g.fillPath();
    if (isDonor) {
      g.lineStyle(1.4, 0xf97316, 0.94);
      g.beginPath();
      g.moveTo(sx + hw * k * 0.2, sy + hh * k * 0.8 - h * 0.68); g.lineTo(sx + hw * k * 0.8, sy + hh * k * 0.2 - h * 0.36);
      g.moveTo(sx + hw * k * 0.2, sy + hh * k * 0.8 - h * 0.36); g.lineTo(sx + hw * k * 0.8, sy + hh * k * 0.2 - h * 0.68);
      g.strokePath();
    } else if (isOos) {
      g.lineStyle(2.4, 0xf59e0b, 0.9);
      g.beginPath();
      g.moveTo(sx + hw * k * 0.14, sy + hh * k * 0.86 - h * 0.26);
      g.lineTo(sx + hw * k * 0.86, sy + hh * k * 0.14 - h * 0.7);
      g.strokePath();
    }
  }

  // Light tower stem + glowing cap (always full opacity)
  const stemTopY = isTopDown ? sy + hh * k * 0.32 : sy - h - Math.max(4, 6.5 * scale);
  if (!isTopDown) {
    g.lineStyle(Math.max(1.5, 2 * scale), 0x0f172a, 0.95);
    g.beginPath(); g.moveTo(sx, sy - h + 1); g.lineTo(sx, stemTopY); g.strokePath();
  }

  const br = Math.max(2.6, 4.4 * scale);
  const hasFloorJob = Boolean(machine.pendingRemoval || machine.pendingInstall);
  const lit = hasFloorJob || isAwaitingInspector || isEscalated || isDonor || (machine.state !== 'POWERED_OFF' && (!isFaulted || flashBright));
  const bColor = machine.pendingRemoval ? (flashBright ? 0xf59e0b : 0x78350f)
    : machine.pendingInstall ? (flashBright ? 0x38bdf8 : 0x0369a1)
    : isEscalated ? (flashBright ? 0xc084fc : 0xfbbf24)
    : (lit ? RENDER_CONFIG.beaconColors[machine.state] : 0x1e293b);
  if (glowMode !== 'off' && lit && (machine.state !== 'IDLE' || hasFloorJob)) {
    const haloAlpha =
      glowMode === 'static'
        ? 0.28
        : isAwaitingInspector || isEscalated
          ? 0.2 + 0.45 * slowPulseAlpha
          : isFaulted
            ? 0.44
            : 0.28;
    g.fillStyle(bColor, haloAlpha);
    g.fillCircle(sx, stemTopY, br * 1.9);
  }
  g.fillStyle(bColor, 1); g.lineStyle(1, 0x0f172a, 0.9);
  g.fillCircle(sx, stemTopY, br); g.strokeCircle(sx, stemTopY, br);

  if (isAwaitingInspector) {
    const bw = Math.max(8, 12 * scale);
    const bh = Math.max(7, 10 * scale);
    const badgeY = stemTopY - br - bh * 0.9 - Math.max(2, 3 * scale);
    g.lineStyle(Math.max(1.2, 1.8 * scale), 0xfbbf24, 1);
    g.strokeCircle(sx, badgeY - bh * 0.3, bw * 0.24);
    g.fillStyle(0x0f172a, 0.96);
    g.fillRect(sx - bw * 0.5, badgeY - bh * 0.25, bw, bh * 0.85);
    g.strokeRect(sx - bw * 0.5, badgeY - bh * 0.25, bw, bh * 0.85);
    g.fillStyle(0xfbbf24, glowMode === 'static' ? 0.9 : 0.7 + 0.3 * slowPulseAlpha);
    g.fillCircle(sx, badgeY + bh * 0.17, Math.max(1.2, 1.8 * scale));
  }

  let badgeY: number | null = null;
  let badgeText: '?' | 'DONOR' | 'OOS' | 'OOS…' | 'COIN TEST' | 'JACKPOT!' | 'PAYOUT!' | 'REPEAT CALL' | 'STUMPED' | 'AUDIT!' | 'AUDITING' | null = null;
  if (isJackpot) {
    badgeY = stemTopY - br - Math.max(4, 6 * scale);
    badgeText = machine.needsPayout ? 'PAYOUT!' : 'JACKPOT!';
  } else if (machine.diagnosticCase?.isRepeatCall) {
    badgeY = stemTopY - br - Math.max(4, 6 * scale);
    badgeText = 'REPEAT CALL';
  } else if (machine.diagnosticCase?.stumpedByTechId || (isEscalated && !isAwaitingInspector)) {
    badgeY = stemTopY - br - Math.max(5, 7 * scale);
    badgeText = isEscalated && !isAwaitingInspector ? '?' : 'STUMPED';
    if (badgeText === '?') {
      g.fillStyle(0x581c87, 0.94);
      g.lineStyle(1.6, 0xfbbf24, glowMode === 'static' ? 0.9 : 0.65 + 0.35 * slowPulseAlpha);
      const badgeR = Math.max(6, 8.5 * scale);
      g.fillCircle(sx, badgeY - badgeR * 0.45, badgeR);
      g.strokeCircle(sx, badgeY - badgeR * 0.45, badgeR);
    }
  } else if (isDonor) {
    badgeY = stemTopY - br - Math.max(4, 6 * scale);
    badgeText = 'DONOR';
  } else if (
    machine.needsCoinTest &&
    (machine.state === 'IDLE' || (machine.state === 'OUT_OF_SERVICE' && machine.oosReason === 'coin_test'))
  ) {
    badgeY = stemTopY - br - Math.max(4, 6 * scale);
    badgeText = 'COIN TEST';
  } else if (isOos) {
    badgeY = stemTopY - br - Math.max(4, 6 * scale);
    badgeText = 'OOS';
  } else if (machine.pendingAudit) {
    badgeY = stemTopY - br - Math.max(4, 6 * scale);
    badgeText = 'AUDITING';
  } else if (machine.lastAudited?.status === 'flagged') {
    badgeY = stemTopY - br - Math.max(4, 6 * scale);
    badgeText = 'AUDIT!';
  } else if (machine.pendingOos && !isOos) {
    badgeY = stemTopY - br - Math.max(4, 6 * scale);
    badgeText = 'OOS…';
  }
  return { sx, badgeY, badgeText };
}

export function drawPlacementPreview(
  g: Phaser.GameObjects.Graphics,
  pos: GridPos,
  preview: PlacementPreview,
  validTile: boolean,
  frontClear: boolean,
  layout: IsoLayout,
): void {
  const { scale, halfW: hw, halfH: hh, verticalScale, projection } = layout;
  const isTopDown = projection === 'topdown';
  const { sx, sy } = gridToIso(pos.x, pos.y, layout);
  const isCabinetMode =
    preview.mode === 'cabinet' || preview.mode === 'deploy_stored' || preview.mode === 'move_machine';

  if (!isCabinetMode) {
    const cageColor = validTile ? 0xf59e0b : 0xef4444;
    const h = TILE_W * scale * RENDER_CONFIG.partsCageHeightRatio * verticalScale;
    const k = RENDER_CONFIG.partsCageInset;
    g.fillStyle(cageColor, 0.22);
    g.lineStyle(2, cageColor, 0.92);
    tilePath(g, sx, sy, hw * 0.95, hh * 0.95, isTopDown);
    g.fillPath();
    g.strokePath();
    if (isTopDown) {
      g.fillStyle(cageColor, 0.35);
      tilePath(g, sx, sy, hw * k, hh * k, true);
      g.fillPath();
      g.strokePath();
    } else {
      drawIsoBox(g, sx, sy, hw * k, hh * k, h, cageColor, 0.36, 0.92, cageColor);
    }
    return;
  }

  const frontTile = getCabinetFrontTile(pos, preview.facing);
  const frontPt = gridToIso(frontTile.x, frontTile.y, layout);
  const fdx = frontPt.sx - sx;
  const fdy = frontPt.sy - sy;
  const fLen = Math.max(1e-4, Math.hypot(fdx, fdy));
  const fux = fdx / fLen;
  const fuy = fdy / fLen;
  const baseColor = validTile ? 0x38bdf8 : 0xef4444;
  const frontColor = frontClear ? 0x22c55e : 0xef4444;
  const h = TILE_W * scale * RENDER_CONFIG.cabinetHeightRatio * verticalScale;
  const k = RENDER_CONFIG.cabinetInset;

  // Front interaction tile indicator (green if clear, red if blocked/OOB)
  g.fillStyle(frontColor, frontClear ? 0.22 : 0.32);
  g.lineStyle(2, frontColor, 0.95);
  tilePath(g, frontPt.sx, frontPt.sy, hw * 0.9, hh * 0.9, isTopDown);
  g.fillPath();
  g.strokePath();

  // Ghost footprint
  g.fillStyle(baseColor, 0.2);
  g.lineStyle(2, baseColor, 0.95);
  tilePath(g, sx, sy, hw * 0.96, hh * 0.96, isTopDown);
  g.fillPath();
  g.strokePath();

  if (isTopDown) {
    const bw = hw * k;
    const bh = hh * k * 0.88;
    g.fillStyle(baseColor, 0.36);
    g.lineStyle(1.8, baseColor, 0.95);
    tilePath(g, sx, sy, bw, bh, true);
    g.fillPath();
    g.strokePath();
    const scrX = sx + fux * bw * 0.42;
    const scrY = sy + fuy * bh * 0.42;
    const isHoriz = Math.abs(fux) > Math.abs(fuy);
    g.fillStyle(frontColor, 0.85);
    tilePath(g, scrX, scrY, isHoriz ? bw * 0.26 : bw * 0.72, isHoriz ? bh * 0.72 : bh * 0.26, true);
    g.fillPath();
  } else {
    drawIsoBox(g, sx, sy, hw * k, hh * k, h, baseColor, 0.34, 0.92, baseColor);
    if (fdy >= 0) {
      const faceSign = fdx >= 0 ? 1 : -1;
      g.fillStyle(frontColor, 0.75);
      g.beginPath();
      g.moveTo(sx + faceSign * hw * k * 0.16, sy + hh * k * 0.84 - h * 0.72);
      g.lineTo(sx + faceSign * hw * k * 0.84, sy + hh * k * 0.16 - h * 0.72);
      g.lineTo(sx + faceSign * hw * k * 0.84, sy + hh * k * 0.16 - h * 0.34);
      g.lineTo(sx + faceSign * hw * k * 0.16, sy + hh * k * 0.84 - h * 0.34);
      g.closePath();
      g.fillPath();
    }
  }

  // Prominent directional arrow from cabinet center into its front tile
  const arrowStartX = sx + fux * hw * 0.18;
  const arrowStartY = sy + fuy * hh * 0.18;
  const arrowTipX = frontPt.sx - fux * hw * 0.12;
  const arrowTipY = frontPt.sy - fuy * hh * 0.12;
  const px = -fuy * 6 * scale;
  const py = fux * 6 * scale;
  g.lineStyle(Math.max(2.4, 3.2 * scale), frontColor, 0.98);
  g.beginPath();
  g.moveTo(arrowStartX, arrowStartY);
  g.lineTo(arrowTipX, arrowTipY);
  g.strokePath();
  g.fillStyle(frontColor, 0.98);
  g.beginPath();
  g.moveTo(arrowTipX + fux * 4 * scale, arrowTipY + fuy * 4 * scale);
  g.lineTo(arrowTipX - fux * 6 * scale + px, arrowTipY - fuy * 6 * scale + py);
  g.lineTo(arrowTipX - fux * 6 * scale - px, arrowTipY - fuy * 6 * scale - py);
  g.closePath();
  g.fillPath();
}

const ROOM_STYLE: Readonly<Record<CasinoRoomId, { floor: number; border: number; wall: number }>> = {
  main_cage: { floor: 0x064e3b, border: 0x34d399, wall: 0x065f46 },
  service_bar: { floor: 0x4c0519, border: 0xfb7185, wall: 0x881337 },
  players_club_desk: { floor: 0x3b0764, border: 0xc084fc, wall: 0x581c87 },
  break_room: { floor: 0x164e63, border: 0x38bdf8, wall: 0x155e75 },
  restrooms: { floor: 0x1e3a5f, border: 0x93c5fd, wall: 0x1e40af },
};

export function drawCasinoRoom(
  g: Phaser.GameObjects.Graphics,
  room: CasinoRoom,
  layout: IsoLayout,
  viewMode: ViewMode = 'solid',
  isSelected = false,
  gridWidth = 16,
  gridHeight = 12,
): { sx: number; labelY: number } {
  const { halfW, halfH, scale, verticalScale, projection } = layout;
  const style = ROOM_STYLE[room.id];
  const isTopDown = projection === 'topdown';
  const fillAlpha = viewMode === 'outline' ? 0.14 : viewMode === 'xray' ? 0.42 : 0.72;
  const wallH = isTopDown || room.id === 'break_room' ? 0 : Math.max(8, 16 * scale * verticalScale);
  const door = getRoomDoorTile(room, gridWidth, gridHeight);
  const facing = getRoomFacing(room, gridWidth, gridHeight);

  for (let dy = 0; dy < room.height; dy += 1) {
    for (let dx = 0; dx < room.width; dx += 1) {
      const tx = room.x + dx;
      const ty = room.y + dy;
      const isDoor = tx === door.x && ty === door.y;
      const { sx, sy } = gridToIso(tx, ty, layout);
      g.fillStyle(isDoor ? 0xfbbf24 : style.floor, isDoor ? 0.28 : fillAlpha);
      g.lineStyle(1, isDoor ? 0xfbbf24 : style.border, isDoor ? 0.9 : 0.48);
      tilePath(g, sx, sy, halfW * 0.96, halfH * 0.96, isTopDown);
      g.fillPath();
      g.strokePath();

      // Dynamic cutaway walls around all edges except the doorway opening
      if (!isTopDown && wallH > 0) {
        if (dy === 0 && !(isDoor && facing === 'N')) {
          g.fillStyle(style.wall, viewMode === 'solid' ? 0.85 : 0.36);
          g.lineStyle(1, style.border, 0.7);
          g.beginPath();
          g.moveTo(sx, sy - halfH);
          g.lineTo(sx + halfW, sy);
          g.lineTo(sx + halfW, sy - wallH);
          g.lineTo(sx, sy - halfH - wallH);
          g.closePath();
          g.fillPath();
          g.strokePath();
        }
        if (dx === 0 && !(isDoor && facing === 'W')) {
          g.fillStyle(shadeHex(style.wall, 0.82), viewMode === 'solid' ? 0.85 : 0.36);
          g.lineStyle(1, style.border, 0.7);
          g.beginPath();
          g.moveTo(sx - halfW, sy);
          g.lineTo(sx, sy - halfH);
          g.lineTo(sx, sy - halfH - wallH);
          g.lineTo(sx - halfW, sy - wallH);
          g.closePath();
          g.fillPath();
          g.strokePath();
        }
        // Subtle low sill along south/east outer edges so center-floor islands read crisply
        const lowH = wallH * 0.32;
        if (dy === room.height - 1 && !(isDoor && facing === 'S')) {
          g.fillStyle(shadeHex(style.wall, 0.72), viewMode === 'solid' ? 0.78 : 0.3);
          g.lineStyle(1, style.border, 0.65);
          g.beginPath();
          g.moveTo(sx - halfW, sy);
          g.lineTo(sx, sy + halfH);
          g.lineTo(sx, sy + halfH - lowH);
          g.lineTo(sx - halfW, sy - lowH);
          g.closePath();
          g.fillPath();
          g.strokePath();
        }
        if (dx === room.width - 1 && !(isDoor && facing === 'E')) {
          g.fillStyle(shadeHex(style.wall, 0.66), viewMode === 'solid' ? 0.78 : 0.3);
          g.lineStyle(1, style.border, 0.65);
          g.beginPath();
          g.moveTo(sx, sy + halfH);
          g.lineTo(sx + halfW, sy);
          g.lineTo(sx + halfW, sy - lowH);
          g.lineTo(sx, sy + halfH - lowH);
          g.closePath();
          g.fillPath();
          g.strokePath();
        }
      }
    }
  }

  // Doorway threshold accent marker
  const dPt = gridToIso(door.x, door.y, layout);
  g.lineStyle(2, 0xfbbf24, 0.95);
  tilePath(g, dPt.sx, dPt.sy, halfW * 0.56, halfH * 0.56, isTopDown);
  g.strokePath();

  // Outer perimeter highlight when selected or in top-down
  if (isTopDown || isSelected) {
    const borderColor = isSelected ? RENDER_CONFIG.selectionAccentColor : style.border;
    const widthPx = isSelected ? 2.6 : 2;
    if (isTopDown) {
      const tl = gridToIso(room.x, room.y, layout);
      g.lineStyle(widthPx, borderColor, 0.95);
      g.strokeRect(
        tl.sx - halfW * 0.98,
        tl.sy - halfH * 0.98,
        halfW * 2 * room.width,
        halfH * 2 * room.height,
      );
    } else if (isSelected) {
      const n = gridToIso(room.x, room.y, layout);
      const e = gridToIso(room.x + room.width - 1, room.y, layout);
      const s = gridToIso(room.x + room.width - 1, room.y + room.height - 1, layout);
      const w = gridToIso(room.x, room.y + room.height - 1, layout);
      g.lineStyle(widthPx, borderColor, 0.95);
      g.beginPath();
      g.moveTo(n.sx, n.sy - halfH);
      g.lineTo(e.sx + halfW, e.sy);
      g.lineTo(s.sx, s.sy + halfH);
      g.lineTo(w.sx - halfW, w.sy);
      g.closePath();
      g.strokePath();
    }
  }

  const center = gridToIso(
    room.x + (room.width - 1) / 2,
    room.y + (room.height - 1) / 2,
    layout,
  );
  return {
    sx: center.sx,
    labelY: center.sy - (isTopDown ? halfH * 0.25 : wallH + halfH * 0.5),
  };
}

export function drawRoomPlacementPreview(
  g: Phaser.GameObjects.Graphics,
  originPos: GridPos,
  width: number,
  height: number,
  validation: RoomFootprintValidation,
  layout: IsoLayout,
): void {
  const { halfW, halfH, projection } = layout;
  const isTopDown = projection === 'topdown';
  const blockedSet = new Set(validation.blockedTiles.map((p) => `${p.x},${p.y}`));

  for (let dy = 0; dy < height; dy += 1) {
    for (let dx = 0; dx < width; dx += 1) {
      const tx = originPos.x + dx;
      const ty = originPos.y + dy;
      const isBlocked = !validation.valid && (blockedSet.has(`${tx},${ty}`) || blockedSet.size === 0);
      const isDoor = validation.valid && tx === validation.doorTile.x && ty === validation.doorTile.y;
      const { sx, sy } = gridToIso(tx, ty, layout);
      const fill = isBlocked ? 0xef4444 : isDoor ? 0xfbbf24 : 0x22c55e;
      g.fillStyle(fill, isBlocked ? 0.36 : 0.26);
      g.lineStyle(2, fill, 0.95);
      tilePath(g, sx, sy, halfW * 0.94, halfH * 0.94, isTopDown);
      g.fillPath();
      g.strokePath();
    }
  }
}

export function drawRoomDoorCandidates(
  g: Phaser.GameObjects.Graphics,
  room: CasinoRoom,
  layout: IsoLayout,
  hoveredTile: GridPos | null,
): void {
  const { halfW, halfH, projection } = layout;
  const isTopDown = projection === 'topdown';
  const candidates = getRoomPerimeterDoorCandidates(room);
  for (const c of candidates) {
    const { sx, sy } = gridToIso(c.pos.x, c.pos.y, layout);
    const isHovered = hoveredTile !== null && hoveredTile.x === c.pos.x && hoveredTile.y === c.pos.y;
    const color = isHovered ? 0x38bdf8 : 0xfbbf24;
    g.fillStyle(color, isHovered ? 0.45 : 0.25);
    g.lineStyle(2, color, 0.95);
    tilePath(g, sx, sy, halfW * 0.72, halfH * 0.72, isTopDown);
    g.fillPath();
    g.strokePath();
  }
}
