import type Phaser from 'phaser';
import type { InspectorState, Machine, MachineState, Patron, PatronState, SimEventKind, SlotTech, StaffRole, TechState, TileType } from '../sim/types';
import { TILE_W, gridToIso } from './iso';
import type { IsoLayout } from './iso';

export const RENDER_CONFIG = {
  backgroundHex: '#0f172a',
  faultFlashPeriodMs: 500,
  statsEmitIntervalMs: 250,
  autoSaveIntervalMs: 15000,
  popupDurationMs: 1000,
  popupRisePx: 34,
  partsCageHeightRatio: 0.5,
  partsCageInset: 0.84,
  cabinetHeightRatio: 1.05,
  cabinetInset: 0.78,
  techHeightRatio: 0.65,
  techRadiusRatio: 0.19,
  patronRadiusRatio: 0.145,
  tileColors: {
    floor: 0x1e293b,
    floorAlt: 0x243146,
    border: 0x334155,
    break_room: 0x1e4d5c,
    break_room_rug: 0x286778,
    parts_cage: 0xb45309,
    entrance: 0x3b4a2b,
    entranceAccent: 0xfbbf24,
    entranceBorder: 0x4ade80,
  },
  machineColors: {
    IDLE: 0x64748b, IN_USE: 0x22c55e, FAULTED: 0xef4444, DIAGNOSING: 0xfacc15,
    AWAITING_PART: 0xf97316, AWAITING_INSPECTOR: 0x475569, REPAIRING: 0xeab308, REBOOTING: 0x38bdf8,
    PARTS_DONOR: 0x7c2d12, POWERED_OFF: 0x334155,
  } as Readonly<Record<MachineState, number>>,
  beaconColors: {
    IDLE: 0x94a3b8, IN_USE: 0x4ade80, FAULTED: 0xff3b30, DIAGNOSING: 0xfde047,
    AWAITING_PART: 0xfb923c, AWAITING_INSPECTOR: 0xf59e0b, REPAIRING: 0xfacc15, REBOOTING: 0x38bdf8,
    PARTS_DONOR: 0xf97316, POWERED_OFF: 0x1e293b,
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
  } as Readonly<Record<StaffRole, number>>,
  roleLabelColors: {
    attendant: '#f9a8d4',
    green_tech: '#bef264',
    lead_tech: '#fde68a',
    bench_tech: '#67e8f9',
  } as Readonly<Record<StaffRole, string>>,
  patronColors: {
    WALKING_TO_CABINET: 0xd946ef,
    PLAYING: 0xfef3c7,
    LEAVING: 0xf87171,
  } as Readonly<Record<PatronState, number>>,
  eventColors: {
    cash: '#4ade80',
    repair: '#38bdf8',
    warn: '#fbbf24',
    error: '#f87171',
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
  g.beginPath();
  g.moveTo(cx, cy - hh);
  g.lineTo(cx + hw, cy);
  g.lineTo(cx, cy + hh);
  g.lineTo(cx - hw, cy);
  g.closePath();
}

export function drawIsoBox(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  h: number,
  color: number,
): void {
  const stroke = shadeHex(color, 0.35);
  g.fillStyle(shadeHex(color, 0.82), 1);
  g.beginPath();
  g.moveTo(cx - hw, cy); g.lineTo(cx, cy + hh); g.lineTo(cx, cy + hh - h); g.lineTo(cx - hw, cy - h);
  g.closePath(); g.fillPath(); g.lineStyle(1, stroke, 0.75); g.strokePath();

  g.fillStyle(shadeHex(color, 0.58), 1);
  g.beginPath();
  g.moveTo(cx, cy + hh); g.lineTo(cx + hw, cy); g.lineTo(cx + hw, cy - h); g.lineTo(cx, cy + hh - h);
  g.closePath(); g.fillPath(); g.strokePath();

  g.fillStyle(shadeHex(color, 1.15), 1);
  diamondPath(g, cx, cy - h, hw, hh);
  g.fillPath(); g.strokePath();
}

export function drawFloorTile(
  g: Phaser.GameObjects.Graphics,
  type: TileType,
  x: number,
  y: number,
  sx: number,
  sy: number,
  hw: number,
  hh: number,
): void {
  const colors = RENDER_CONFIG.tileColors;
  const fill = type === 'break_room'
    ? colors.break_room
    : type === 'entrance'
      ? colors.entrance
      : (x + y) % 2 === 0 ? colors.floor : colors.floorAlt;

  g.fillStyle(fill, 1);
  g.lineStyle(1, type === 'entrance' ? colors.entranceBorder : colors.border, type === 'entrance' ? 0.95 : 0.85);
  diamondPath(g, sx, sy, hw, hh);
  g.fillPath();
  g.strokePath();

  if (type === 'break_room') {
    g.fillStyle(colors.break_room_rug, 0.9);
    g.lineStyle(1, 0x38bdf8, 0.45);
    diamondPath(g, sx, sy, hw * 0.72, hh * 0.72);
    g.fillPath();
    g.strokePath();
  } else if (type === 'entrance') {
    g.fillStyle(colors.entranceAccent, 0.3);
    g.lineStyle(1.5, colors.entranceAccent, 0.95);
    diamondPath(g, sx, sy, hw * 0.68, hh * 0.68);
    g.fillPath();
    g.strokePath();
    // Subtle entry chevron pointing into the casino floor
    g.lineStyle(2, colors.entranceBorder, 1);
    g.beginPath();
    g.moveTo(sx - hw * 0.22, sy + hh * 0.14);
    g.lineTo(sx, sy - hh * 0.18);
    g.lineTo(sx + hw * 0.22, sy + hh * 0.14);
    g.strokePath();
  }
}

export function drawPartsCage(g: Phaser.GameObjects.Graphics, sx: number, sy: number, layout: IsoLayout): void {
  const h = TILE_W * layout.scale * RENDER_CONFIG.partsCageHeightRatio * layout.verticalScale;
  const k = RENDER_CONFIG.partsCageInset;
  drawIsoBox(g, sx, sy, layout.halfW * k, layout.halfH * k, h, RENDER_CONFIG.tileColors.parts_cage);
  g.fillStyle(0x78350f, 0.75);
  diamondPath(g, sx, sy - h, layout.halfW * k * 0.52, layout.halfH * k * 0.52);
  g.fillPath();
}

export function drawCabinet(
  g: Phaser.GameObjects.Graphics,
  machine: Machine,
  layout: IsoLayout,
  flashBright: boolean,
  isSelected: boolean,
  slowPulseAlpha = 1,
  isEscalated = false,
): { sx: number; badgeY: number | null; badgeText: '?' | 'DONOR' | null } {
  const { scale, halfW: hw, halfH: hh, verticalScale } = layout;
  const { sx, sy } = gridToIso(machine.pos.x, machine.pos.y, layout);
  const isFaulted = machine.state === 'FAULTED';
  const isDonor = machine.state === 'PARTS_DONOR';
  const isAwaitingInspector = machine.state === 'AWAITING_INSPECTOR';
  const color = isFaulted && !flashBright ? RENDER_CONFIG.faultFlashDimColor : RENDER_CONFIG.machineColors[machine.state];
  const h = TILE_W * scale * RENDER_CONFIG.cabinetHeightRatio * verticalScale;
  const k = RENDER_CONFIG.cabinetInset;

  if (machine.pendingRemoval || machine.pendingInstall) {
    const ringColor = machine.pendingRemoval
      ? (flashBright ? 0xf59e0b : 0x78350f)
      : (flashBright ? 0x38bdf8 : 0x0369a1);
    g.lineStyle(2.5, ringColor, 1);
    diamondPath(g, sx, sy, hw * 0.96, hh * 0.96);
    g.strokePath();
  } else if (isAwaitingInspector) {
    g.lineStyle(2.5, 0xfbbf24, 0.45 + 0.55 * slowPulseAlpha);
    diamondPath(g, sx, sy, hw * 0.96, hh * 0.96);
    g.strokePath();
  } else if (isDonor) {
    g.lineStyle(2, 0xf97316, 0.88);
    diamondPath(g, sx, sy, hw * 0.96, hh * 0.96);
    g.strokePath();
  } else if (isEscalated) {
    g.lineStyle(2.5, flashBright ? 0xc084fc : 0xfbbf24, 0.55 + 0.45 * slowPulseAlpha);
    diamondPath(g, sx, sy, hw * 0.96, hh * 0.96);
    g.strokePath();
  }

  if (isSelected) {
    g.lineStyle(3, RENDER_CONFIG.selectionAccentColor, 1);
    diamondPath(g, sx, sy, hw * 0.98, hh * 0.98);
    g.strokePath();
    g.lineStyle(1, RENDER_CONFIG.selectionStrokeColor, 1);
    diamondPath(g, sx, sy, hw * 1.04, hh * 1.04);
    g.strokePath();
  }
  drawIsoBox(g, sx, sy, hw * k, hh * k, h, color);

  // Front screen inset (open striped bay on PARTS_DONOR cabinets)
  g.fillStyle(machine.state === 'POWERED_OFF' || isDonor ? 0x0f172a : shadeHex(color, 1.35), 0.78);
  g.beginPath();
  g.moveTo(sx + hw * k * 0.16, sy + hh * k * 0.84 - h * 0.68);
  g.lineTo(sx + hw * k * 0.84, sy + hh * k * 0.16 - h * 0.68);
  g.lineTo(sx + hw * k * 0.84, sy + hh * k * 0.16 - h * 0.34);
  g.lineTo(sx + hw * k * 0.16, sy + hh * k * 0.84 - h * 0.34);
  g.closePath();
  g.fillPath();
  if (isDonor) {
    g.lineStyle(1.4, 0xf97316, 0.92);
    g.beginPath();
    g.moveTo(sx + hw * k * 0.22, sy + hh * k * 0.78 - h * 0.65);
    g.lineTo(sx + hw * k * 0.78, sy + hh * k * 0.22 - h * 0.37);
    g.moveTo(sx + hw * k * 0.22, sy + hh * k * 0.78 - h * 0.37);
    g.lineTo(sx + hw * k * 0.78, sy + hh * k * 0.22 - h * 0.65);
    g.strokePath();
  }

  // Light tower beacon
  const by = sy - h - Math.max(2, 4 * scale);
  const br = Math.max(2.5, 4.5 * scale);
  const hasFloorJob = Boolean(machine.pendingRemoval || machine.pendingInstall);
  const lit = hasFloorJob || isAwaitingInspector || isEscalated || isDonor || (machine.state !== 'POWERED_OFF' && (!isFaulted || flashBright));
  const bColor = machine.pendingRemoval
    ? (flashBright ? 0xf59e0b : 0x78350f)
    : machine.pendingInstall
      ? (flashBright ? 0x38bdf8 : 0x0369a1)
      : isEscalated
        ? (flashBright ? 0xc084fc : 0xfbbf24)
        : (lit ? RENDER_CONFIG.beaconColors[machine.state] : 0x1e293b);
  if (lit && (machine.state !== 'IDLE' || hasFloorJob)) {
    const haloAlpha = isAwaitingInspector || isEscalated
      ? 0.2 + 0.45 * slowPulseAlpha
      : isFaulted
        ? 0.42
        : 0.28;
    g.fillStyle(bColor, haloAlpha);
    g.fillCircle(sx, by, br * 1.9);
  }
  g.fillStyle(bColor, 1);
  g.lineStyle(1, 0x0f172a, 0.9);
  g.fillCircle(sx, by, br);
  g.strokeCircle(sx, by, br);

  // Gold/black Gaming Board seal padlock badge above sealed cabinets
  if (isAwaitingInspector) {
    const bw = Math.max(8, 12 * scale);
    const bh = Math.max(7, 10 * scale);
    const badgeY = by - br - bh * 0.9 - Math.max(2, 3 * scale);
    g.lineStyle(Math.max(1.2, 1.8 * scale), 0xfbbf24, 1);
    g.strokeCircle(sx, badgeY - bh * 0.3, bw * 0.24);
    g.fillStyle(0x0f172a, 0.96);
    g.lineStyle(Math.max(1.2, 1.6 * scale), 0xfbbf24, 1);
    g.fillRect(sx - bw * 0.5, badgeY - bh * 0.25, bw, bh * 0.85);
    g.strokeRect(sx - bw * 0.5, badgeY - bh * 0.25, bw, bh * 0.85);
    g.fillStyle(0xfbbf24, 0.7 + 0.3 * slowPulseAlpha);
    g.fillCircle(sx, badgeY + bh * 0.17, Math.max(1.2, 1.8 * scale));
  }

  let badgeY: number | null = null;
  let badgeText: '?' | 'DONOR' | null = null;
  if (isEscalated && !isAwaitingInspector) {
    badgeY = by - br - Math.max(5, 7 * scale);
    badgeText = '?';
    g.fillStyle(0x581c87, 0.94);
    g.lineStyle(1.6, 0xfbbf24, 0.65 + 0.35 * slowPulseAlpha);
    const badgeR = Math.max(6, 8.5 * scale);
    g.fillCircle(sx, badgeY - badgeR * 0.45, badgeR);
    g.strokeCircle(sx, badgeY - badgeR * 0.45, badgeR);
  } else if (isDonor) {
    badgeY = by - br - Math.max(4, 6 * scale);
    badgeText = 'DONOR';
  }
  return { sx, badgeY, badgeText };
}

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
  const bodyH = Math.max(8, TILE_W * scale * RENDER_CONFIG.techHeightRatio * 0.6 * verticalScale);
  const roleColor = RENDER_CONFIG.roleColors[tech.role];
  const stateColor = RENDER_CONFIG.techColors[tech.state];
  const tipBoosted = tech.role === 'attendant' && (tech.tipBoostTimer ?? 0) > 0;

  if (isFocused) {
    const focusColor = flashBright ? 0x38bdf8 : 0xe0f2fe;
    g.lineStyle(2.5, focusColor, 0.95);
    g.fillStyle(0x38bdf8, 0.22);
    g.fillEllipse(sx, sy + 1.5 * scale, r * 3.6, r * 1.9);
    g.strokeEllipse(sx, sy + 1.5 * scale, r * 3.6, r * 1.9);
  }

  if (tipBoosted) {
    const auraColor = flashBright ? 0xfbbf24 : 0xf472b6;
    g.lineStyle(2, auraColor, 0.9);
    g.fillStyle(auraColor, 0.28);
    g.fillEllipse(sx, sy + 1.5 * scale, r * 3.1, r * 1.65);
    g.strokeEllipse(sx, sy + 1.5 * scale, r * 3.1, r * 1.65);
  }

  g.fillStyle(0x020617, 0.42); g.fillEllipse(sx, sy + 2 * scale, r * 2.1, r * 1.1);
  g.fillStyle(shadeHex(roleColor, 0.78), 1); g.fillRect(sx - r, sy - bodyH, r * 2, bodyH); g.fillEllipse(sx, sy, r * 2, r * 0.95);
  g.fillStyle(shadeHex(roleColor, 1.1), 1); g.lineStyle(1.5, RENDER_CONFIG.techStrokeColor, 1);
  g.fillEllipse(sx, sy - bodyH, r * 2, r * 0.95); g.strokeEllipse(sx, sy - bodyH, r * 2, r * 0.95);
  // Small state indicator dot on top cap
  g.fillStyle(stateColor, 1);
  g.fillCircle(sx, sy - bodyH, Math.max(2, r * 0.34));

  return { sx, labelY: sy - bodyH - r * 0.65 };
}

export function drawPatronBody(
  g: Phaser.GameObjects.Graphics,
  patron: Patron,
  layout: IsoLayout,
): void {
  const { scale, verticalScale } = layout;
  const { sx, sy } = gridToIso(patron.x, patron.y, layout);
  const r = Math.max(3, TILE_W * scale * RENDER_CONFIG.patronRadiusRatio);
  const bodyH = Math.max(6, r * 1.45 * verticalScale);
  const color = RENDER_CONFIG.patronColors[patron.state];

  g.fillStyle(0x020617, 0.36);
  g.fillEllipse(sx, sy + 1.5 * scale, r * 1.9, r);

  // Compact rounded pawn silhouette distinct from taller cylindrical techs
  g.fillStyle(shadeHex(color, 0.76), 1);
  g.lineStyle(1, 0x0f172a, 0.9);
  g.fillEllipse(sx, sy - bodyH * 0.42, r * 1.65, bodyH);
  g.strokeEllipse(sx, sy - bodyH * 0.42, r * 1.65, bodyH);

  g.fillStyle(shadeHex(color, 1.12), 1);
  g.fillCircle(sx, sy - bodyH - r * 0.12, r * 0.58);
  g.strokeCircle(sx, sy - bodyH - r * 0.12, r * 0.58);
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
  const bodyH = Math.max(9, TILE_W * scale * RENDER_CONFIG.techHeightRatio * 0.68 * verticalScale);

  // Subtle gold authority halo on the tile
  g.lineStyle(2, 0xfbbf24, 0.45 + 0.55 * slowPulseAlpha);
  g.fillStyle(0xfbbf24, 0.18);
  g.fillEllipse(sx, sy + 1.5 * scale, r * 3.0, r * 1.6);
  g.strokeEllipse(sx, sy + 1.5 * scale, r * 3.0, r * 1.6);

  // Shadow + navy/gold inspector cylinder
  g.fillStyle(0x020617, 0.48);
  g.fillEllipse(sx, sy + 2 * scale, r * 2.2, r * 1.15);
  g.fillStyle(0x1e3a8a, 1);
  g.fillRect(sx - r, sy - bodyH, r * 2, bodyH);
  g.fillEllipse(sx, sy, r * 2, r * 0.95);
  // Gold collar band
  g.fillStyle(0xfbbf24, 1);
  g.fillRect(sx - r, sy - bodyH * 0.72, r * 2, Math.max(2, bodyH * 0.18));
  // Top cap with gold trim
  g.fillStyle(0x172554, 1);
  g.lineStyle(1.6, 0xfbbf24, 1);
  g.fillEllipse(sx, sy - bodyH, r * 2, r * 0.95);
  g.strokeEllipse(sx, sy - bodyH, r * 2, r * 0.95);
  g.fillStyle(0xfbbf24, 1);
  g.fillCircle(sx, sy - bodyH, Math.max(2, r * 0.34));

  return { sx, labelY: sy - bodyH - r * 0.7 };
}
