import type Phaser from 'phaser';
import { getCabinetFrontTile } from '../sim/cabinets';
import { COMPLIANCE_TUNING } from '../sim/compliance';
import { getRebootTime } from '../sim/faults';
import { getStaffInitials } from '../sim/meal';
import { isInBounds, isWalkableTile } from '../sim/pathfinding';
import { PARTS_TUNING } from '../sim/parts';
import { CASINO_ROOM_DEFS, getRoom, isRoomStaffed } from '../sim/roomConfig';
import { validateRoomFootprint } from '../sim/roomLayout';
import type { GridPos, Machine, Patron, SimEvent, SimEventKind, SimState, SlotTech } from '../sim/types';
import { isArcadeEnabled } from '../sim/variant';
import { isCabinetHot } from '../sim/arcadeLoop';
import type { StaffHopOffset } from './floorReactions';
import { classifySimEventPriority, shouldShowPopup } from './graphicsSettings';
import type { GlowsAndBeaconsMode, GraphicsConfig } from './graphicsSettings';
import { TILE_W, getIsoDepth, gridToIso } from './iso';
import type { IsoLayout } from './iso';
import {
  RENDER_CONFIG,
  diamondPath,
  drawCabinet,
  drawCasinoRoom,
  drawFloorTile,
  drawPartsCage,
  drawPlacementPreview,
  drawRoomDoorCandidates,
  drawRoomPlacementPreview,
} from './isoDraw';
import type { PlacementPreview, ViewMode } from './isoDraw';
import { drawComplianceInspector, drawPatronBody, drawTechBody } from './isoEntities';
import type { SpriteRegistry } from './proceduralSprites';
import { SpritePool } from './spritePool';
import { renderSpritePass } from './spriteRenderPass';
import { drawWorldTimerRing } from './timerRingDraw';

type Renderable =
  | { kind: 'parts_cage'; depth: number; rx: number; x: number; y: number }
  | { kind: 'cabinet'; depth: number; rx: number; machine: Machine }
  | { kind: 'patron'; depth: number; rx: number; patron: Patron }
  | { kind: 'tech'; depth: number; rx: number; tech: SlotTech }
  | { kind: 'inspector'; depth: number; rx: number };

interface FloatingPopup {
  text: Phaser.GameObjects.Text;
  elapsedMs: number;
  startY: number;
}

import type { SelectedEntityRef } from './GameScene';

export interface WorldRenderOptions {
  readonly layout: IsoLayout;
  readonly viewMode: ViewMode;
  readonly renderMode?: 'sprites' | 'placeholder';
  readonly graphics: GraphicsConfig;
  readonly visualBurstActive?: boolean;
  readonly showDepthGrid?: boolean;
  readonly cameraZoom?: number;
  readonly selectedMachineId: string | null;
  readonly selectedEntity?: SelectedEntityRef | null;
  readonly hoveredTile?: GridPos | null;
  readonly placementPreview?: PlacementPreview | null;
  readonly focusedTechId: string | null;
  readonly elapsedMs: number;
  readonly wobbleOffsets?: ReadonlyMap<string, number>;
  readonly staffHops?: ReadonlyMap<string, StaffHopOffset>;
}

export class WorldRenderer {
  private readonly scene: Phaser.Scene;
  private readonly gridGraphics: Phaser.GameObjects.Graphics;
  private readonly backWallGraphics: Phaser.GameObjects.Graphics;
  private readonly dynamicGraphics: Phaser.GameObjects.Graphics;
  private readonly frontWallGraphics: Phaser.GameObjects.Graphics;
  private readonly overlayGraphics: Phaser.GameObjects.Graphics;
  private readonly spritePool: SpritePool;
  private readonly sprites?: SpriteRegistry;
  private readonly techLabels = new Map<string, Phaser.GameObjects.Text>();
  private readonly cabinetBadges = new Map<string, Phaser.GameObjects.Text>();
  private readonly roomLabels = new Map<string, Phaser.GameObjects.Text>();
  private inspectorLabel?: Phaser.GameObjects.Text;
  private activePopups: FloatingPopup[] = [];
  private textRes: number;

  constructor(scene: Phaser.Scene, sprites?: SpriteRegistry) {
    this.scene = scene;
    this.sprites = sprites;
    this.gridGraphics = scene.add.graphics();
    this.backWallGraphics = scene.add.graphics();
    this.dynamicGraphics = scene.add.graphics();
    this.frontWallGraphics = scene.add.graphics();
    this.overlayGraphics = scene.add.graphics();
    this.spritePool = new SpritePool(scene);
    this.textRes = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  }

  public setTextResolution(dpr: number): void {
    const nextRes = Math.min(2, Math.max(0.75, Number.isFinite(dpr) ? dpr : 1));
    if (Math.abs(nextRes - this.textRes) < 1e-3) return;
    this.textRes = nextRes;
    for (const lbl of this.techLabels.values()) lbl.setResolution(nextRes);
    for (const badge of this.cabinetBadges.values()) badge.setResolution(nextRes);
    for (const rLabel of this.roomLabels.values()) rLabel.setResolution(nextRes);
    this.inspectorLabel?.setResolution(nextRes);
    for (const popup of this.activePopups) popup.text.setResolution(nextRes);
  }

  public clearActivePopups(): void {
    for (const popup of this.activePopups) popup.text.destroy();
    this.activePopups = [];
  }

  public drainEvents(state: SimState, layout: IsoLayout, graphics: GraphicsConfig): void {
    if (state.events.length === 0) return;
    for (const ev of state.events.splice(0)) {
      const priority = classifySimEventPriority(ev.kind, ev.text);
      if (!shouldShowPopup(graphics, priority)) continue;
      this.spawnEventPopup(ev, layout);
    }
  }

  public spawnDebugPopup(
    x: number,
    y: number,
    text: string,
    kind: SimEventKind,
    layout: IsoLayout,
    graphics: GraphicsConfig,
  ): boolean {
    const priority = classifySimEventPriority(kind, text);
    if (!shouldShowPopup(graphics, priority)) return false;
    this.spawnEventPopup({ id: `dbg-${Date.now()}-${Math.random()}`, x, y, text, kind }, layout);
    return true;
  }

  public updatePopups(delta: number, reducedMotion = false): void {
    if (this.activePopups.length === 0) return;
    this.activePopups = this.activePopups.filter((p) => {
      p.elapsedMs += delta;
      const t = p.elapsedMs / RENDER_CONFIG.popupDurationMs;
      if (t >= 1) { p.text.destroy(); return false; }
      const y = reducedMotion ? p.startY : p.startY - RENDER_CONFIG.popupRisePx * t;
      p.text.setY(y).setAlpha(1 - t);
      return true;
    });
  }

  public render(state: SimState, opts: WorldRenderOptions): void {
    const {
      layout,
      viewMode,
      renderMode = 'sprites',
      graphics,
      visualBurstActive = false,
      showDepthGrid = false,
      cameraZoom = 1,
      selectedMachineId,
      selectedEntity,
      hoveredTile,
      placementPreview,
      focusedTechId,
      elapsedMs,
      wobbleOffsets,
      staffHops,
    } = opts;
    const { halfW, halfH, scale } = layout;

    const gGrid = this.gridGraphics;
    gGrid.clear();
    const isTopDown = layout.projection === 'topdown';
    const useSprites = renderMode === 'sprites' && !isTopDown && this.sprites !== undefined;
    const effectiveGlow: GlowsAndBeaconsMode =
      graphics.reducedMotion && graphics.glowsAndBeacons === 'animated'
        ? 'static'
        : graphics.glowsAndBeacons;
    const staticIndicators = effectiveGlow !== 'animated';
    const flashBright = staticIndicators ? true : Math.floor(elapsedMs / (RENDER_CONFIG.faultFlashPeriodMs / 2)) % 2 === 0;
    const slowPulseAlpha = staticIndicators ? 0.75 : 0.5 + 0.5 * Math.sin(elapsedMs / 450);
    const escalatedIds = new Set(
      state.tickets.filter((t) => t.status !== 'RESOLVED' && t.needsEscalation === true).map((t) => t.machineId),
    );
    const condenseBadges = cameraZoom < 0.85;

    if (useSprites && this.sprites) {
      this.dynamicGraphics.clear();
      this.dynamicGraphics.setDepth(3350);
      const { roomLabels } = renderSpritePass(
        state,
        this.spritePool,
        this.sprites,
        gGrid,
        this.backWallGraphics,
        this.frontWallGraphics,
        this.overlayGraphics,
        {
          layout,
          viewMode,
          graphics,
          visualBurstActive,
          elapsedMs,
          flashBright,
          slowPulseAlpha,
          selectedMachineId,
          cameraZoom,
          showDepthGrid,
          escalatedIds,
          wobbleOffsets,
          staffHops,
        },
      );
      const activeRoomIds = new Set<string>();
      const roomLabelSize = Math.max(9, Math.min(11, Math.floor(10 * scale)));
      for (const [id, info] of roomLabels.entries()) {
        activeRoomIds.add(id);
        let rLabel = this.roomLabels.get(id);
        if (!rLabel) {
          rLabel = this.scene.add.text(info.sx, info.y, info.text, {
            fontFamily: 'system-ui, sans-serif',
            fontSize: `${roomLabelSize}px`,
            fontStyle: 'bold',
            color: info.color,
            backgroundColor: 'rgba(7, 26, 34, 0.86)',
            padding: { x: 4, y: 1 },
          }).setOrigin(0.5, 0.5).setResolution(this.textRes).setDepth(3800);
          this.roomLabels.set(id, rLabel);
        } else {
          rLabel.setText(info.text).setFontSize(`${roomLabelSize}px`).setColor(info.color).setPosition(info.sx, info.y).setVisible(!condenseBadges);
        }
      }
      for (const [id, rLabel] of this.roomLabels.entries()) {
        if (!activeRoomIds.has(id)) { rLabel.destroy(); this.roomLabels.delete(id); }
      }

      const activeTechIds = new Set<string>();
      for (const t of state.techs) {
        activeTechIds.add(t.id);
        const pt = gridToIso(t.pos.x, t.pos.y, layout);
        const initials = getStaffInitials(t);
        const color = RENDER_CONFIG.roleLabelColors[t.role];
        let lbl = this.techLabels.get(t.id);
        if (!lbl) {
          lbl = this.scene.add.text(pt.sx, pt.sy - 48, initials, {
            fontFamily: 'system-ui, sans-serif', fontSize: '9px', fontStyle: 'bold',
            color, backgroundColor: 'rgba(7, 26, 34, 0.85)', padding: { x: 3, y: 1 },
          }).setOrigin(0.5, 1).setResolution(this.textRes).setDepth(3850);
          this.techLabels.set(t.id, lbl);
        } else {
          lbl.setText(initials).setColor(color).setPosition(pt.sx, pt.sy - 48).setVisible(!condenseBadges);
        }
      }
      for (const [id, lbl] of this.techLabels.entries()) {
        if (!activeTechIds.has(id)) { lbl.destroy(); this.techLabels.delete(id); }
      }

      const activeBadgeIds = new Set<string>();
      for (const m of state.machines) {
        const txt =
          m.state === 'JACKPOT_LOCKUP' ? (m.needsPayout ? 'PAYOUT!' : 'JACKPOT!')
            : m.diagnosticCase?.isRepeatCall ? 'REPEAT CALL'
              : m.diagnosticCase?.stumpedByTechId || escalatedIds.has(m.id) ? 'STUMPED'
                : !condenseBadges &&
                    m.needsCoinTest &&
                    (m.state === 'IDLE' || (m.state === 'OUT_OF_SERVICE' && m.oosReason === 'coin_test'))
                  ? 'COIN TEST'
                  : !condenseBadges && m.state === 'OUT_OF_SERVICE'
                    ? 'OOS'
                    : !condenseBadges && m.pendingAudit
                      ? 'AUDITING'
                      : !condenseBadges && m.lastAudited?.status === 'flagged'
                        ? 'AUDIT!'
                        : null;
        if (!txt) continue;
        activeBadgeIds.add(m.id);
        const pt = gridToIso(m.pos.x, m.pos.y, layout);
        const by = pt.sy - 72;
        const bCol =
          txt === 'JACKPOT!' ? '#fef08a'
            : txt === 'PAYOUT!' || txt === 'REPEAT CALL' || txt === 'AUDIT!' ? '#fecaca'
              : txt === 'AUDITING' ? '#bae6fd'
                : '#e0f2fe';
        let b = this.cabinetBadges.get(m.id);
        if (!b) {
          b = this.scene.add.text(pt.sx, by, txt, {
            fontFamily: 'system-ui, sans-serif', fontSize: '9px', fontStyle: 'bold',
            color: bCol, backgroundColor: 'rgba(7, 26, 34, 0.9)', padding: { x: 3, y: 1 },
          }).setOrigin(0.5, 1).setResolution(this.textRes).setDepth(3900);
          this.cabinetBadges.set(m.id, b);
        } else {
          b.setText(txt).setColor(bCol).setPosition(pt.sx, by).setVisible(true);
        }
      }
      for (const [id, b] of this.cabinetBadges.entries()) {
        if (!activeBadgeIds.has(id)) { b.destroy(); this.cabinetBadges.delete(id); }
      }

      if (hoveredTile && isInBounds(state.grid, hoveredTile)) {
        const { sx, sy } = gridToIso(hoveredTile.x, hoveredTile.y, layout);
        this.dynamicGraphics.lineStyle(1.8, 0x2dd4bf, 0.8);
        diamondPath(this.dynamicGraphics, sx, sy, halfW * 0.94, halfH * 0.94);
        this.dynamicGraphics.strokePath();
      }

      if (placementPreview) {
        if ((placementPreview.mode === 'place_room' || placementPreview.mode === 'move_room') && placementPreview.roomId) {
          const def = CASINO_ROOM_DEFS[placementPreview.roomId];
          const w = placementPreview.roomWidth ?? def.width;
          const h = placementPreview.roomHeight ?? def.height;
          const existingRoom = getRoom(state, placementPreview.roomId);
          const origin = hoveredTile ?? placementPreview.anchorPos ?? (existingRoom ? { x: existingRoom.x, y: existingRoom.y } : null);
          if (origin) {
            const validation = validateRoomFootprint(state, placementPreview.roomId, origin.x, origin.y, w, h, {
              ignoreRoomId: placementPreview.mode === 'move_room' ? placementPreview.roomId : undefined,
              facing: placementPreview.facing,
            });
            drawRoomPlacementPreview(this.dynamicGraphics, origin, w, h, validation, layout);
          }
        } else if (placementPreview.mode === 'set_room_door' && placementPreview.roomId) {
          const room = getRoom(state, placementPreview.roomId);
          if (room) drawRoomDoorCandidates(this.dynamicGraphics, room, layout, hoveredTile ?? null);
        } else {
          const previewPos = hoveredTile ?? placementPreview.anchorPos ?? null;
          if (previewPos && isInBounds(state.grid, previewPos)) {
            const tile = state.grid.tiles[previewPos.y][previewPos.x];
            const validTile = tile.type === 'floor' && tile.entityId === null;
            const front = getCabinetFrontTile(previewPos, placementPreview.facing);
            const frontClear = isInBounds(state.grid, front) && isWalkableTile(state.grid, front);
            drawPlacementPreview(this.dynamicGraphics, previewPos, placementPreview, validTile, frontClear, layout);
          }
        }
      }
      return;
    }

    this.spritePool.hideAll();
    this.backWallGraphics.clear();
    this.frontWallGraphics.clear();
    this.overlayGraphics.clear();
    gGrid.setDepth(0);
    this.dynamicGraphics.setDepth(10);
    for (let y = 0; y < state.grid.height; y += 1) {
      for (let x = 0; x < state.grid.width; x += 1) {
        const { sx, sy } = gridToIso(x, y, layout);
        drawFloorTile(gGrid, state.grid.tiles[y][x].type, x, y, sx, sy, halfW, halfH, isTopDown);
      }
    }
    const activeRoomIds = new Set<string>();
    const roomLabelSize = Math.max(9, Math.min(11, Math.floor(10 * scale)));
    for (const room of state.rooms ?? []) {
      activeRoomIds.add(room.id);
      const anchor = drawCasinoRoom(
        gGrid,
        room,
        layout,
        viewMode,
        selectedEntity?.kind === 'room' && selectedEntity.id === room.id,
        state.grid.width,
        state.grid.height,
      );
      const def = CASINO_ROOM_DEFS[room.id];
      const staffed = isRoomStaffed(state, room.id);
      const dot = staffed ? '● ' : '○ ';
      const textColor = staffed ? '#86efac' : '#fde68a';
      const labelText = `${dot}${def.shortLabel}`;
      let rLabel = this.roomLabels.get(room.id);
      if (!rLabel) {
        rLabel = this.scene.add.text(anchor.sx, anchor.labelY, labelText, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: `${roomLabelSize}px`,
          fontStyle: 'bold',
          color: textColor,
          backgroundColor: 'rgba(2, 6, 23, 0.82)',
          padding: { x: 4, y: 1 },
        }).setOrigin(0.5, 0.5).setResolution(this.textRes).setDepth(35);
        this.roomLabels.set(room.id, rLabel);
      } else {
        rLabel
          .setText(labelText)
          .setFontSize(`${roomLabelSize}px`)
          .setColor(textColor)
          .setPosition(anchor.sx, anchor.labelY);
      }
    }
    for (const [id, rLabel] of this.roomLabels.entries()) {
      if (!activeRoomIds.has(id)) {
        rLabel.destroy();
        this.roomLabels.delete(id);
      }
    }
    if (
      hoveredTile &&
      hoveredTile.x >= 0 &&
      hoveredTile.x < state.grid.width &&
      hoveredTile.y >= 0 &&
      hoveredTile.y < state.grid.height
    ) {
      const { sx, sy } = gridToIso(hoveredTile.x, hoveredTile.y, layout);
      gGrid.fillStyle(0x38bdf8, 0.14);
      gGrid.lineStyle(1.8, 0x38bdf8, 0.72);
      if (isTopDown) {
        gGrid.fillRect(sx - halfW * 0.94, sy - halfH * 0.94, halfW * 1.88, halfH * 1.88);
        gGrid.strokeRect(sx - halfW * 0.94, sy - halfH * 0.94, halfW * 1.88, halfH * 1.88);
      } else {
        diamondPath(gGrid, sx, sy, halfW * 0.94, halfH * 0.94);
        gGrid.fillPath();
        gGrid.strokePath();
      }
    }

    const g = this.dynamicGraphics;
    g.clear();

    const items: Renderable[] = [];
    for (let y = 0; y < state.grid.height; y += 1) {
      for (let x = 0; x < state.grid.width; x += 1) {
        if (state.grid.tiles[y][x].type === 'parts_cage') {
          const d = getIsoDepth(x, y, layout);
          items.push({ kind: 'parts_cage', depth: d.depth, rx: d.rx, x, y });
        }
      }
    }
    for (const m of state.machines) {
      const d = getIsoDepth(m.pos.x, m.pos.y, layout);
      items.push({ kind: 'cabinet', depth: d.depth, rx: d.rx, machine: m });
    }
    for (const p of state.patrons) {
      const d = getIsoDepth(p.x, p.y, layout);
      items.push({ kind: 'patron', depth: d.depth + 0.04, rx: d.rx, patron: p });
    }
    for (const t of state.techs) {
      const d = getIsoDepth(t.pos.x, t.pos.y, layout);
      items.push({ kind: 'tech', depth: d.depth + 0.06, rx: d.rx, tech: t });
    }
    const inspector = state.inspector;
    if (inspector.status === 'ON_SITE' && inspector.x !== undefined && inspector.y !== undefined) {
      const d = getIsoDepth(inspector.x, inspector.y, layout);
      items.push({ kind: 'inspector', depth: d.depth + 0.07, rx: d.rx });
    }
    items.sort((a, b) => (a.depth !== b.depth ? a.depth - b.depth : a.rx - b.rx));

    const activeTechIds = new Set<string>();
    const activeBadgeIds = new Set<string>();
    let sawInspector = false;
    const fontSize = Math.max(9, Math.min(13, Math.floor(12 * scale)));
    let soonestOrder = state.partOrders[0] ?? null;
    for (let i = 1; i < state.partOrders.length; i += 1) {
      if (state.partOrders[i].etaSec < soonestOrder!.etaSec) soonestOrder = state.partOrders[i];
    }
    let drewCageTimer = false;

    for (const item of items) {
      if (item.kind === 'parts_cage') {
        const { sx, sy } = gridToIso(item.x, item.y, layout);
        if (selectedEntity?.kind === 'cage' && selectedEntity.x === item.x && selectedEntity.y === item.y) {
          g.lineStyle(3, RENDER_CONFIG.selectionAccentColor, 1);
          if (isTopDown) {
            g.strokeRect(sx - halfW * 0.96, sy - halfH * 0.96, halfW * 1.92, halfH * 1.92);
          } else {
            diamondPath(g, sx, sy, halfW * 0.98, halfH * 0.98);
            g.strokePath();
          }
        }
        drawPartsCage(g, sx, sy, layout, viewMode);
        if (!drewCageTimer && soonestOrder !== null) {
          drewCageTimer = true;
          const total =
            soonestOrder.totalEtaSec && soonestOrder.totalEtaSec > 0
              ? soonestOrder.totalEtaSec
              : soonestOrder.rush
                ? PARTS_TUNING.rushEtaSec
                : PARTS_TUNING.standardEtaSec;
          const cageRingY = layout.projection === 'topdown'
            ? sy - layout.halfH * 0.65
            : sy - TILE_W * scale * RENDER_CONFIG.partsCageHeightRatio * layout.verticalScale - Math.max(9, 13 * scale);
          drawWorldTimerRing(
            g, sx, cageRingY, Math.max(6, 8.5 * scale),
            soonestOrder.etaSec / total, soonestOrder.rush ? 0xf59e0b : 0x38bdf8,
          );
        }
      } else if (item.kind === 'cabinet') {
        const isEscalated = escalatedIds.has(item.machine.id);
        const marker = drawCabinet(
          g, item.machine, layout, flashBright, item.machine.id === selectedMachineId,
          slowPulseAlpha, isEscalated, viewMode, elapsedMs, effectiveGlow,
        );
        if (isArcadeEnabled(state.variant ?? 'base') && isCabinetHot(item.machine) && effectiveGlow !== 'off') {
          const hotPt = gridToIso(item.machine.pos.x, item.machine.pos.y, layout);
          const hotAlpha = effectiveGlow === 'static' ? 0.85 : 0.45 + 0.5 * slowPulseAlpha;
          g.lineStyle(2.4, 0xf5b942, hotAlpha);
          diamondPath(g, hotPt.sx, hotPt.sy, halfW * 0.98, halfH * 0.98);
          g.strokePath();
        }
        if (visualBurstActive && effectiveGlow === 'animated' && state.machines.indexOf(item.machine) < 4) {
          const bPt = gridToIso(item.machine.pos.x, item.machine.pos.y, layout);
          const ringY = isTopDown ? bPt.sy : bPt.sy - TILE_W * scale * RENDER_CONFIG.cabinetHeightRatio * layout.verticalScale - 6 * scale;
          g.lineStyle(2.2, flashBright ? 0xfef08a : 0xf87171, 0.55 + 0.4 * slowPulseAlpha);
          g.strokeCircle(bPt.sx, ringY, Math.max(9, 13 * scale) * (flashBright ? 1.15 : 0.9));
        }
        if (item.machine.state === 'REBOOTING' && item.machine.activeFaultId !== null && item.machine.rebootRemainingSec > 0) {
          const { sx: cabX, sy: cabY } = gridToIso(item.machine.pos.x, item.machine.pos.y, layout);
          const rebootTotal = getRebootTime({
            id: item.machine.activeFaultId, severity: 1, baseDiagSec: 0, baseRepairSec: 0,
            requiredPart: null, weight: 1, initialRole: 'green_tech',
          });
          const rebootRingY = layout.projection === 'topdown'
            ? cabY - layout.halfH * 0.72
            : cabY - TILE_W * scale * RENDER_CONFIG.cabinetHeightRatio * layout.verticalScale - Math.max(15, 21 * scale);
          drawWorldTimerRing(
            g, cabX, rebootRingY, Math.max(5.5, 8 * scale),
            item.machine.rebootRemainingSec / rebootTotal, 0x38bdf8,
          );
        }
        if (marker.badgeY !== null && marker.badgeText !== null) {
          activeBadgeIds.add(item.machine.id);
          const isJackpotBadge = marker.badgeText === 'JACKPOT!' || marker.badgeText === 'PAYOUT!';
          const isAuditBadge = marker.badgeText === 'AUDIT!' || marker.badgeText === 'AUDITING';
          const isDiagBadge = marker.badgeText === 'REPEAT CALL' || marker.badgeText === 'STUMPED';
          const isPill = marker.badgeText === 'DONOR' || marker.badgeText === 'OOS' || marker.badgeText === 'COIN TEST' || isJackpotBadge || isAuditBadge || isDiagBadge;
          const isOos = marker.badgeText === 'OOS';
          const isCoinTest = marker.badgeText === 'COIN TEST';
          const isPayoutLow = marker.badgeText === 'PAYOUT!';
          const bSize = isPill ? 9 : 13;
          const badgeColor = isPayoutLow || marker.badgeText === 'REPEAT CALL' || marker.badgeText === 'AUDIT!'
            ? '#fee2e2'
            : isJackpotBadge
              ? '#fef08a'
              : isOos
                ? '#fef3c7'
                : isCoinTest || marker.badgeText === 'AUDITING'
                  ? '#e0f2fe'
                  : marker.badgeText === 'DONOR'
                    ? '#fed7aa'
                    : '#fde68a';
          const badgeBg = isPayoutLow || marker.badgeText === 'REPEAT CALL' || marker.badgeText === 'AUDIT!'
            ? 'rgba(153, 27, 27, 0.96)'
            : isJackpotBadge
              ? 'rgba(146, 64, 14, 0.96)'
              : isOos
                ? 'rgba(127, 29, 29, 0.94)'
                : isCoinTest || marker.badgeText === 'AUDITING'
                  ? 'rgba(12, 74, 110, 0.94)'
                  : marker.badgeText === 'DONOR'
                    ? 'rgba(124, 45, 18, 0.92)'
                    : isDiagBadge
                      ? 'rgba(88, 28, 135, 0.94)'
                      : undefined;
          let badge = this.cabinetBadges.get(item.machine.id);
          if (!badge) {
            badge = this.scene.add.text(marker.sx, marker.badgeY, marker.badgeText, {
              fontFamily: 'system-ui, sans-serif', fontSize: `${bSize}px`, fontStyle: 'bold',
              color: badgeColor,
              backgroundColor: badgeBg,
              padding: isPill ? { x: 3, y: 1 } : undefined,
            }).setOrigin(0.5, isPill ? 1 : 0.72).setResolution(this.textRes).setDepth(50);
            this.cabinetBadges.set(item.machine.id, badge);
          } else {
            badge
              .setText(marker.badgeText)
              .setFontSize(`${bSize}px`)
              .setColor(badgeColor)
              .setBackgroundColor(badgeBg ?? 'transparent')
              .setPadding(isPill ? { x: 3, y: 1 } : { x: 0, y: 0 })
              .setOrigin(0.5, isPill ? 1 : 0.72)
              .setPosition(marker.sx, marker.badgeY);
          }
        }
      } else if (item.kind === 'patron') {
        if (selectedEntity?.kind === 'patron' && selectedEntity.id === item.patron.id) {
          const pt = gridToIso(item.patron.x, item.patron.y, layout);
          g.lineStyle(2.4, RENDER_CONFIG.selectionAccentColor, 1);
          g.fillStyle(RENDER_CONFIG.selectionAccentColor, 0.18);
          if (isTopDown) {
            g.fillCircle(pt.sx, pt.sy, Math.max(8, 12 * scale));
            g.strokeCircle(pt.sx, pt.sy, Math.max(8, 12 * scale));
          } else {
            g.fillEllipse(pt.sx, pt.sy + 1.5 * scale, Math.max(16, 22 * scale), Math.max(8, 12 * scale));
            g.strokeEllipse(pt.sx, pt.sy + 1.5 * scale, Math.max(16, 22 * scale), Math.max(8, 12 * scale));
          }
        }
        drawPatronBody(g, item.patron, layout);
      } else if (item.kind === 'inspector') {
        const anchor = drawComplianceInspector(g, inspector, layout, slowPulseAlpha);
        if (anchor && selectedEntity?.kind === 'inspector') {
          const pt = gridToIso(inspector.x!, inspector.y!, layout);
          g.lineStyle(2.6, RENDER_CONFIG.selectionAccentColor, 1);
          if (isTopDown) {
            g.strokeCircle(pt.sx, pt.sy, Math.max(11, 16 * scale));
          } else {
            g.strokeEllipse(pt.sx, pt.sy + 1.5 * scale, Math.max(22, 30 * scale), Math.max(11, 15 * scale));
          }
        }
        if (anchor) {
          sawInspector = true;
          if (!this.inspectorLabel) {
            this.inspectorLabel = this.scene.add.text(anchor.sx, anchor.labelY, 'GB', {
              fontFamily: 'system-ui, sans-serif', fontSize: `${fontSize}px`, fontStyle: 'bold',
              color: '#fde68a', backgroundColor: 'rgba(30, 58, 138, 0.92)', padding: { x: 3, y: 1 },
            }).setOrigin(0.5, 1).setResolution(this.textRes).setDepth(45);
          } else {
            this.inspectorLabel.setFontSize(`${fontSize}px`).setPosition(anchor.sx, anchor.labelY);
          }
          if (inspector.onSiteRemainingSec > 0) {
            const total =
              inspector.onSiteTotalSec && inspector.onSiteTotalSec > 0
                ? inspector.onSiteTotalSec
                : COMPLIANCE_TUNING.onSiteVisitSec;
            const inspRingR = Math.max(5, 6.8 * scale);
            drawWorldTimerRing(
              g, anchor.sx + Math.max(14, 18 * scale), anchor.labelY - inspRingR * 0.6,
              inspRingR, inspector.onSiteRemainingSec / total, 0xfbbf24,
            );
          }
        }
      } else {
        activeTechIds.add(item.tech.id);
        const isTechSelected =
          item.tech.id === focusedTechId ||
          (selectedEntity?.kind === 'tech' && selectedEntity.id === item.tech.id);
        const { sx, labelY } = drawTechBody(g, item.tech, layout, flashBright, isTechSelected);
        if ((item.tech.state === 'DIAGNOSING' || item.tech.state === 'REPAIRING') && item.tech.actionRemainingSec > 0) {
          const total =
            item.tech.actionTotalSec && item.tech.actionTotalSec > 0
              ? item.tech.actionTotalSec
              : item.tech.actionRemainingSec;
          const techRingR = Math.max(4.5, 6.2 * scale);
          const techRingColor = item.tech.state === 'DIAGNOSING' ? 0xfacc15 : 0x4ade80;
          drawWorldTimerRing(
            g, sx + Math.max(10, 14 * scale), labelY - techRingR * 0.6,
            techRingR, item.tech.actionRemainingSec / total, techRingColor,
          );
        }
        const initials = getStaffInitials(item.tech);
        const color = RENDER_CONFIG.roleLabelColors[item.tech.role];
        let label = this.techLabels.get(item.tech.id);
        if (!label) {
          label = this.scene.add.text(sx, labelY, initials, {
            fontFamily: 'system-ui, sans-serif', fontSize: `${fontSize}px`, fontStyle: 'bold',
            color, backgroundColor: 'rgba(15, 23, 42, 0.85)', padding: { x: 3, y: 1 },
          }).setOrigin(0.5, 1).setResolution(this.textRes).setDepth(40);
          this.techLabels.set(item.tech.id, label);
        } else {
          label.setText(initials).setFontSize(`${fontSize}px`).setColor(color).setPosition(sx, labelY);
        }
      }
    }

    for (const [id, label] of this.techLabels.entries()) {
      if (!activeTechIds.has(id)) { label.destroy(); this.techLabels.delete(id); }
    }
    for (const [id, label] of this.cabinetBadges.entries()) {
      if (!activeBadgeIds.has(id)) { label.destroy(); this.cabinetBadges.delete(id); }
    }
    if (!sawInspector && this.inspectorLabel) {
      this.inspectorLabel.destroy();
      this.inspectorLabel = undefined;
    }

    if (placementPreview) {
      if (
        (placementPreview.mode === 'place_room' || placementPreview.mode === 'move_room') &&
        placementPreview.roomId
      ) {
        const def = CASINO_ROOM_DEFS[placementPreview.roomId];
        const w = placementPreview.roomWidth ?? def.width;
        const h = placementPreview.roomHeight ?? def.height;
        const existingRoom = getRoom(state, placementPreview.roomId);
        const origin = hoveredTile ?? placementPreview.anchorPos ?? (existingRoom ? { x: existingRoom.x, y: existingRoom.y } : null);
        if (origin) {
          const validation = validateRoomFootprint(state, placementPreview.roomId, origin.x, origin.y, w, h, {
            ignoreRoomId: placementPreview.mode === 'move_room' ? placementPreview.roomId : undefined,
            facing: placementPreview.facing,
          });
          drawRoomPlacementPreview(g, origin, w, h, validation, layout);
        }
      } else if (placementPreview.mode === 'set_room_door' && placementPreview.roomId) {
        const room = getRoom(state, placementPreview.roomId);
        if (room) {
          drawRoomDoorCandidates(g, room, layout, hoveredTile ?? null);
        }
      } else {
        const previewPos = hoveredTile ?? placementPreview.anchorPos ?? null;
        if (previewPos && isInBounds(state.grid, previewPos)) {
          const tile = state.grid.tiles[previewPos.y][previewPos.x];
          const isMoveSelf =
            placementPreview.mode === 'move_machine' &&
            placementPreview.sourceMachineId !== undefined &&
            tile.entityId === placementPreview.sourceMachineId;
          const isMoveCageSelf =
            placementPreview.mode === 'move_cage' &&
            placementPreview.anchorPos !== undefined &&
            previewPos.x === placementPreview.anchorPos.x &&
            previewPos.y === placementPreview.anchorPos.y;
          const techOrPatronHere =
            (placementPreview.mode === 'cabinet' ||
              placementPreview.mode === 'deploy_stored' ||
              placementPreview.mode === 'move_machine' ||
              placementPreview.mode === 'parts_cage' ||
              placementPreview.mode === 'move_cage' ||
              placementPreview.mode === 'place_stored_cage') &&
            (state.techs.some((t) => Math.round(t.pos.x) === previewPos.x && Math.round(t.pos.y) === previewPos.y) ||
              (placementPreview.mode !== 'parts_cage' &&
                placementPreview.mode !== 'move_cage' &&
                placementPreview.mode !== 'place_stored_cage' &&
                state.patrons.some((p) => Math.round(p.x) === previewPos.x && Math.round(p.y) === previewPos.y)));
          const validTile =
            isMoveSelf ||
            isMoveCageSelf ||
            (tile.type === 'floor' && tile.entityId === null && !techOrPatronHere);
          const front = getCabinetFrontTile(previewPos, placementPreview.facing);
          const frontClear = isInBounds(state.grid, front) && isWalkableTile(state.grid, front);
          drawPlacementPreview(g, previewPos, placementPreview, validTile, frontClear, layout);
        }
      }
    }
  }

  public clearPooledLabels(): void {
    this.spritePool.destroy();
    for (const label of this.techLabels.values()) label.destroy();
    this.techLabels.clear();
    for (const label of this.cabinetBadges.values()) label.destroy();
    this.cabinetBadges.clear();
    for (const label of this.roomLabels.values()) label.destroy();
    this.roomLabels.clear();
    this.inspectorLabel?.destroy();
    this.inspectorLabel = undefined;
    for (const popup of this.activePopups) popup.text.destroy();
    this.activePopups = [];
  }

  private spawnEventPopup(ev: SimEvent, layout: IsoLayout): void {
    const { sx, sy } = gridToIso(ev.x, ev.y, layout);
    const startY = layout.verticalScale === 0
      ? sy - 16 * layout.scale
      : sy - TILE_W * layout.scale * RENDER_CONFIG.cabinetHeightRatio * layout.verticalScale - 10 * layout.scale;
    const text = this.scene.add.text(sx, startY, ev.text, {
      fontFamily: 'system-ui, sans-serif', fontSize: '12px', fontStyle: 'bold',
      color: RENDER_CONFIG.eventColors[ev.kind], stroke: '#020617', strokeThickness: 3,
    }).setOrigin(0.5, 1).setResolution(this.textRes).setDepth(5000);
    this.activePopups.push({ text, elapsedMs: 0, startY });
  }
}
