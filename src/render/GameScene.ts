import Phaser from 'phaser';
import { FAULTS_BY_ID } from '../sim/faults';
import { clearSave, loadWorld, saveWorld } from '../sim/storage';
import type { FaultDef, GridPos, InspectorState, Machine, PartStock, PartType, Patron, SimEvent, SimState, SlotTech, Ticket } from '../sim/types';
import {
  createDefaultWorld,
  fireTech,
  getEligibleDonorMachines,
  getStaffSnapshot,
  getStatsSnapshot,
  sendTechToRest,
  tickWorld,
} from '../sim/world';
import type { StaffSnapshot, WorldStatsSnapshot } from '../sim/world';
import { IsoCameraInput } from './cameraInput';
import { CAMERA_LIMITS, DEFAULT_CAMERA, TILE_W, computeIsoLayout, getIsoDepth, gridToIso, isoToGrid } from './iso';
import type { IsoCameraState, IsoLayout, IsoRotation } from './iso';
import { RENDER_CONFIG, VIEW_MODE_STORAGE_KEY, drawCabinet, drawFloorTile, drawPartsCage } from './isoDraw';
import type { ViewMode } from './isoDraw';
import { drawComplianceInspector, drawPatronBody, drawTechBody } from './isoEntities';

export { RENDER_CONFIG } from './isoDraw';
export type { ViewMode } from './isoDraw';

const VIEW_MODES: readonly ViewMode[] = ['solid', 'xray', 'outline'];

function loadSavedViewMode(): ViewMode {
  try {
    const raw = globalThis.localStorage?.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === 'solid' || raw === 'xray' || raw === 'outline') return raw;
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return 'solid';
}

function persistViewMode(mode: ViewMode): void {
  try {
    globalThis.localStorage?.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage write errors in restricted contexts.
  }
}

export interface MachineInspectionSnapshot {
  readonly machine: Machine;
  readonly fault: FaultDef | null;
  readonly ticket: Ticket | null;
  readonly inspector: InspectorState;
  readonly assignedTechName: string | null;
  readonly partsInventory: Readonly<Record<PartType, PartStock>>;
  readonly eligibleDonorIds: readonly string[];
}

export type StatsUpdateHandler = (snapshot: WorldStatsSnapshot, staff: readonly StaffSnapshot[]) => void;
export type TileClickHandler = (pos: GridPos) => void;
export type SelectMachineHandler = (inspection: MachineInspectionSnapshot | null) => void;

export interface GameSceneOptions {
  onStatsUpdate?: StatsUpdateHandler;
  onTileClick?: TileClickHandler;
  onSelectMachine?: SelectMachineHandler;
}

type Renderable =
  | { kind: 'parts_cage'; depth: number; rx: number; x: number; y: number }
  | { kind: 'cabinet'; depth: number; rx: number; machine: Machine }
  | { kind: 'patron'; depth: number; rx: number; patron: Patron }
  | { kind: 'tech'; depth: number; rx: number; tech: SlotTech }
  | { kind: 'inspector'; depth: number; rx: number };

interface FloatingPopup { text: Phaser.GameObjects.Text; elapsedMs: number; startY: number; }

export class GameScene extends Phaser.Scene {
  public static readonly SCENE_KEY = 'GameScene';

  private simState: SimState;
  private onStatsUpdate?: StatsUpdateHandler;
  private onTileClick?: TileClickHandler;
  private onSelectMachine?: SelectMachineHandler;
  private selectedMachineId: string | null = null;
  private focusedTechId: string | null = null;
  private focusedTechTimerMs = 0;
  private isPlacementActive = false;
  private gridGraphics!: Phaser.GameObjects.Graphics;
  private dynamicGraphics!: Phaser.GameObjects.Graphics;
  private cameraInput?: IsoCameraInput;
  private readonly techLabels = new Map<string, Phaser.GameObjects.Text>();
  private readonly cabinetBadges = new Map<string, Phaser.GameObjects.Text>();
  private inspectorLabel?: Phaser.GameObjects.Text;
  private activePopups: FloatingPopup[] = [];
  private cameraState: IsoCameraState = { ...DEFAULT_CAMERA };
  private viewMode: ViewMode = loadSavedViewMode();
  private layout: IsoLayout;
  private statsAccumulatorMs = 0;
  private autoSaveAccumulatorMs = 0;
  private flashElapsedMs = 0;
  private readonly handleBeforeUnload = (): void => { saveWorld(this.simState); };
  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') saveWorld(this.simState);
  };

  constructor(options: GameSceneOptions = {}) {
    super({ key: GameScene.SCENE_KEY });
    this.simState = loadWorld() ?? createDefaultWorld();
    this.onStatsUpdate = options.onStatsUpdate;
    this.onTileClick = options.onTileClick;
    this.onSelectMachine = options.onSelectMachine;
    this.layout = computeIsoLayout(this.simState.grid.width, this.simState.grid.height, 800, 600, this.cameraState);
  }

  public getSimState(): SimState { return this.simState; }
  public setTileClickHandler(handler?: TileClickHandler): void { this.onTileClick = handler; }
  public notifyHud(): void { this.emitStatsSnapshot(); }

  public manualSave(): boolean {
    const saved = saveWorld(this.simState);
    if (saved) {
      const cx = Math.floor(this.simState.grid.width / 2);
      const cy = Math.floor(this.simState.grid.height / 2);
      this.simState.events.push({
        id: `save-${Date.now()}`,
        x: cx,
        y: cy,
        text: 'SAVED',
        kind: 'repair',
      });
      this.drainEvents();
    }
    return saved;
  }

  public resetFloor(): void {
    clearSave();
    this.simState = createDefaultWorld();
    this.selectedMachineId = null;
    this.focusedTechId = null;
    this.focusedTechTimerMs = 0;
    this.statsAccumulatorMs = 0;
    this.autoSaveAccumulatorMs = 0;
    this.destroyPooledVisuals();
    this.updateLayout(this.scale.width, this.scale.height);
    this.renderWorld();
    this.emitSelectedMachine();
    this.emitStatsSnapshot();
  }

  public fireTech(techId: string): boolean {
    const ok = fireTech(this.simState, techId);
    if (ok) {
      if (this.focusedTechId === techId) {
        this.focusedTechId = null;
        this.focusedTechTimerMs = 0;
      }
      this.renderWorld();
      this.emitStatsSnapshot();
    }
    return ok;
  }

  public sendTechToRest(techId: string): boolean {
    const ok = sendTechToRest(this.simState, techId);
    if (ok) {
      this.renderWorld();
      this.emitStatsSnapshot();
    }
    return ok;
  }

  public focusTech(techId: string): void {
    if (!this.simState.techs.some((t) => t.id === techId)) return;
    this.focusedTechId = techId;
    this.focusedTechTimerMs = 2400;
    this.renderWorld();
  }

  public getViewMode(): ViewMode { return this.viewMode; }

  public setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    persistViewMode(mode);
    if (this.gridGraphics && this.dynamicGraphics) this.renderWorld();
  }

  public cycleViewMode(): ViewMode {
    const idx = VIEW_MODES.indexOf(this.viewMode);
    const next = VIEW_MODES[(idx + 1) % VIEW_MODES.length];
    this.setViewMode(next);
    return next;
  }

  public setStatsUpdateHandler(handler?: StatsUpdateHandler): void {
    this.onStatsUpdate = handler;
    if (handler) this.emitStatsSnapshot();
  }

  public setSelectMachineHandler(handler?: SelectMachineHandler): void {
    this.onSelectMachine = handler;
    if (handler) this.emitSelectedMachine();
  }

  public setPlacementActive(active: boolean): void {
    this.isPlacementActive = active;
    if (active && this.selectedMachineId !== null) this.clearSelection();
  }

  public clearSelection(): void {
    this.selectedMachineId = null;
    this.emitSelectedMachine();
    if (this.gridGraphics && this.dynamicGraphics) this.renderWorld();
  }

  public zoomBy(delta: number): void {
    this.cameraState.zoom = Math.max(CAMERA_LIMITS.minZoom, Math.min(CAMERA_LIMITS.maxZoom, this.cameraState.zoom + delta));
    this.updateLayout(this.scale.width, this.scale.height);
    this.renderWorld();
  }

  public rotateBy(step: -1 | 1): void {
    this.cameraState.rotation = (((this.cameraState.rotation + step) % 4) + 4) % 4 as IsoRotation;
    this.updateLayout(this.scale.width, this.scale.height);
    this.renderWorld();
  }

  public tiltBy(delta: number): void {
    this.cameraState.tilt = Math.max(CAMERA_LIMITS.minTilt, Math.min(CAMERA_LIMITS.maxTilt, this.cameraState.tilt + delta));
    this.updateLayout(this.scale.width, this.scale.height);
    this.renderWorld();
  }

  public resetCamera(): void {
    this.cameraState = { ...DEFAULT_CAMERA };
    this.updateLayout(this.scale.width, this.scale.height);
    this.renderWorld();
  }

  public screenToGrid(screenX: number, screenY: number): GridPos | null {
    const pos = isoToGrid(screenX, screenY, this.layout);
    const { width, height } = this.simState.grid;
    return pos.x >= 0 && pos.x < width && pos.y >= 0 && pos.y < height ? pos : null;
  }

  public create(): void {
    this.gridGraphics = this.add.graphics();
    this.dynamicGraphics = this.add.graphics();
    this.updateLayout(this.scale.width, this.scale.height);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize, this);

    this.cameraInput = new IsoCameraInput(this, {
      onTap: (sx, sy) => this.handleTap(sx, sy),
      onEscape: () => {
        if (this.selectedMachineId !== null || this.isPlacementActive) {
          this.clearSelection();
          this.onTileClick?.({ x: -1, y: -1 });
        }
      },
      onPan: (dx, dy) => {
        this.cameraState.panX += dx;
        this.cameraState.panY += dy;
        this.updateLayout(this.scale.width, this.scale.height);
      },
      onZoom: (delta) => this.zoomBy(delta),
      onRotate: (step) => this.rotateBy(step),
      onTilt: (delta) => this.tiltBy(delta),
      onReset: () => this.resetCamera(),
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
    window.addEventListener('beforeunload', this.handleBeforeUnload);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderWorld();
    this.emitStatsSnapshot();
  }

  public update(_time: number, delta: number): void {
    const dtSec = delta / 1000;
    this.cameraInput?.update(dtSec);
    tickWorld(this.simState, dtSec);
    this.flashElapsedMs += delta;
    if (this.focusedTechTimerMs > 0) {
      this.focusedTechTimerMs = Math.max(0, this.focusedTechTimerMs - delta);
      if (this.focusedTechTimerMs === 0) this.focusedTechId = null;
    }
    this.drainEvents();
    this.updatePopups(delta);
    this.renderWorld();

    if (this.simState.speed > 0) {
      this.autoSaveAccumulatorMs += delta;
      if (this.autoSaveAccumulatorMs >= RENDER_CONFIG.autoSaveIntervalMs) {
        this.autoSaveAccumulatorMs %= RENDER_CONFIG.autoSaveIntervalMs;
        saveWorld(this.simState);
      }
    }

    this.statsAccumulatorMs += delta;
    if (this.statsAccumulatorMs >= RENDER_CONFIG.statsEmitIntervalMs) {
      this.statsAccumulatorMs %= RENDER_CONFIG.statsEmitIntervalMs;
      this.emitStatsSnapshot();
    }
  }

  private handleResize(gameSize: Phaser.Structs.Size): void {
    this.updateLayout(gameSize.width, gameSize.height);
    this.renderWorld();
  }

  private pickCabinetAtScreen(screenX: number, screenY: number): Machine | null {
    const { scale, halfW, halfH, verticalScale } = this.layout;
    const cabH = TILE_W * scale * RENDER_CONFIG.cabinetHeightRatio * verticalScale;
    const ordered = [...this.simState.machines].sort(
      (a, b) => getIsoDepth(b.pos.x, b.pos.y, this.layout).depth - getIsoDepth(a.pos.x, a.pos.y, this.layout).depth,
    );
    for (const machine of ordered) {
      const { sx, sy } = gridToIso(machine.pos.x, machine.pos.y, this.layout);
      if (Math.abs(screenX - sx) <= halfW * 0.82 && screenY >= sy - cabH - halfH * 0.82 && screenY <= sy + halfH * 0.82) {
        return machine;
      }
    }
    return null;
  }

  private handleTap(screenX: number, screenY: number): void {
    if (this.isPlacementActive) {
      const gridPos = this.screenToGrid(screenX, screenY);
      if (gridPos !== null) this.onTileClick?.(gridPos);
      return;
    }
    const hitCabinet = this.pickCabinetAtScreen(screenX, screenY);
    if (hitCabinet !== null) {
      this.selectedMachineId = hitCabinet.id;
      this.emitSelectedMachine();
      this.renderWorld();
      return;
    }
    const gridPos = this.screenToGrid(screenX, screenY);
    if (gridPos === null) {
      if (this.selectedMachineId !== null) this.clearSelection();
      return;
    }
    const tile = this.simState.grid.tiles[gridPos.y]?.[gridPos.x];
    if (tile?.type === 'cabinet' && tile.entityId !== null) {
      this.selectedMachineId = tile.entityId;
      this.emitSelectedMachine();
      this.renderWorld();
    } else if (this.selectedMachineId !== null) {
      this.clearSelection();
    }
    this.onTileClick?.(gridPos);
  }

  private destroyPooledVisuals(): void {
    for (const label of this.techLabels.values()) label.destroy();
    this.techLabels.clear();
    for (const label of this.cabinetBadges.values()) label.destroy();
    this.cabinetBadges.clear();
    this.inspectorLabel?.destroy();
    this.inspectorLabel = undefined;
    for (const popup of this.activePopups) popup.text.destroy();
    this.activePopups = [];
  }

  private handleShutdown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.cameraInput?.destroy();
    this.destroyPooledVisuals();
  }

  private updateLayout(width: number, height: number): void {
    this.layout = computeIsoLayout(this.simState.grid.width, this.simState.grid.height, width, height, this.cameraState);
  }

  private drainEvents(): void {
    if (this.simState.events.length === 0) return;
    for (const ev of this.simState.events.splice(0)) this.spawnEventPopup(ev);
  }

  private spawnEventPopup(ev: SimEvent): void {
    const { sx, sy } = gridToIso(ev.x, ev.y, this.layout);
    const startY = sy - TILE_W * this.layout.scale * RENDER_CONFIG.cabinetHeightRatio * this.layout.verticalScale - 10 * this.layout.scale;
    const fontSize = Math.max(10, Math.min(14, Math.floor(12 * this.layout.scale)));
    const text = this.add.text(sx, startY, ev.text, {
      fontFamily: 'system-ui, sans-serif', fontSize: `${fontSize}px`, fontStyle: 'bold',
      color: RENDER_CONFIG.eventColors[ev.kind], stroke: '#020617', strokeThickness: 3,
    }).setOrigin(0.5, 1).setDepth(1000);
    this.activePopups.push({ text, elapsedMs: 0, startY });
  }

  private updatePopups(delta: number): void {
    if (this.activePopups.length === 0) return;
    this.activePopups = this.activePopups.filter((p) => {
      p.elapsedMs += delta;
      const t = p.elapsedMs / RENDER_CONFIG.popupDurationMs;
      if (t >= 1) { p.text.destroy(); return false; }
      p.text.setY(p.startY - RENDER_CONFIG.popupRisePx * t).setAlpha(1 - t);
      return true;
    });
  }

  private renderWorld(): void {
    const { halfW, halfH, scale } = this.layout;
    const gGrid = this.gridGraphics;
    gGrid.clear();
    for (let y = 0; y < this.simState.grid.height; y += 1) {
      for (let x = 0; x < this.simState.grid.width; x += 1) {
        const { sx, sy } = gridToIso(x, y, this.layout);
        drawFloorTile(gGrid, this.simState.grid.tiles[y][x].type, x, y, sx, sy, halfW, halfH);
      }
    }

    const g = this.dynamicGraphics;
    const flashBright = Math.floor(this.flashElapsedMs / (RENDER_CONFIG.faultFlashPeriodMs / 2)) % 2 === 0;
    const slowPulseAlpha = 0.5 + 0.5 * Math.sin(this.flashElapsedMs / 450);
    g.clear();

    const items: Renderable[] = [];
    for (let y = 0; y < this.simState.grid.height; y += 1) {
      for (let x = 0; x < this.simState.grid.width; x += 1) {
        if (this.simState.grid.tiles[y][x].type === 'parts_cage') {
          const d = getIsoDepth(x, y, this.layout);
          items.push({ kind: 'parts_cage', depth: d.depth, rx: d.rx, x, y });
        }
      }
    }
    for (const m of this.simState.machines) {
      const d = getIsoDepth(m.pos.x, m.pos.y, this.layout);
      items.push({ kind: 'cabinet', depth: d.depth, rx: d.rx, machine: m });
    }
    for (const p of this.simState.patrons) {
      const d = getIsoDepth(p.x, p.y, this.layout);
      items.push({ kind: 'patron', depth: d.depth + 0.04, rx: d.rx, patron: p });
    }
    for (const t of this.simState.techs) {
      const d = getIsoDepth(t.pos.x, t.pos.y, this.layout);
      items.push({ kind: 'tech', depth: d.depth + 0.06, rx: d.rx, tech: t });
    }
    const inspector = this.simState.inspector;
    if (inspector.status === 'ON_SITE' && inspector.x !== undefined && inspector.y !== undefined) {
      const d = getIsoDepth(inspector.x, inspector.y, this.layout);
      items.push({ kind: 'inspector', depth: d.depth + 0.07, rx: d.rx });
    }
    items.sort((a, b) => (a.depth !== b.depth ? a.depth - b.depth : a.rx - b.rx));

    const escalatedIds = new Set(
      this.simState.tickets
        .filter((t) => t.status !== 'RESOLVED' && t.needsEscalation === true)
        .map((t) => t.machineId),
    );
    const activeTechIds = new Set<string>();
    const activeBadgeIds = new Set<string>();
    let sawInspector = false;
    const fontSize = Math.max(9, Math.min(13, Math.floor(12 * scale)));
    for (const item of items) {
      if (item.kind === 'parts_cage') {
        const { sx, sy } = gridToIso(item.x, item.y, this.layout);
        drawPartsCage(g, sx, sy, this.layout, this.viewMode);
      } else if (item.kind === 'cabinet') {
        const isEscalated = escalatedIds.has(item.machine.id);
        const marker = drawCabinet(
          g, item.machine, this.layout, flashBright,
          item.machine.id === this.selectedMachineId, slowPulseAlpha, isEscalated,
          this.viewMode, this.flashElapsedMs,
        );
        if (marker.badgeY !== null && marker.badgeText !== null) {
          activeBadgeIds.add(item.machine.id);
          const isDonorBadge = marker.badgeText === 'DONOR';
          const bSize = isDonorBadge
            ? Math.max(8, Math.min(11, Math.floor(9.5 * scale)))
            : Math.max(10, Math.min(15, Math.floor(13 * scale)));
          let badge = this.cabinetBadges.get(item.machine.id);
          if (!badge) {
            badge = this.add.text(marker.sx, marker.badgeY, marker.badgeText, {
              fontFamily: 'system-ui, sans-serif', fontSize: `${bSize}px`, fontStyle: 'bold',
              color: isDonorBadge ? '#fed7aa' : '#fde68a',
            }).setOrigin(0.5, isDonorBadge ? 1 : 0.72).setDepth(50);
            this.cabinetBadges.set(item.machine.id, badge);
          } else {
            badge
              .setText(marker.badgeText)
              .setFontSize(`${bSize}px`)
              .setColor(isDonorBadge ? '#fed7aa' : '#fde68a')
              .setBackgroundColor(isDonorBadge ? 'rgba(124, 45, 18, 0.92)' : 'transparent')
              .setPadding(isDonorBadge ? { x: 3, y: 1 } : { x: 0, y: 0 })
              .setOrigin(0.5, isDonorBadge ? 1 : 0.72)
              .setPosition(marker.sx, marker.badgeY);
          }
          if (isDonorBadge) {
            badge.setBackgroundColor('rgba(124, 45, 18, 0.92)').setPadding({ x: 3, y: 1 });
          }
        }
      } else if (item.kind === 'patron') {
        drawPatronBody(g, item.patron, this.layout);
      } else if (item.kind === 'inspector') {
        const anchor = drawComplianceInspector(g, inspector, this.layout, slowPulseAlpha);
        if (anchor) {
          sawInspector = true;
          if (!this.inspectorLabel) {
            this.inspectorLabel = this.add.text(anchor.sx, anchor.labelY, 'GB', {
              fontFamily: 'system-ui, sans-serif', fontSize: `${fontSize}px`, fontStyle: 'bold',
              color: '#fde68a', backgroundColor: 'rgba(30, 58, 138, 0.92)', padding: { x: 3, y: 1 },
            }).setOrigin(0.5, 1);
          } else {
            this.inspectorLabel.setFontSize(`${fontSize}px`).setPosition(anchor.sx, anchor.labelY);
          }
        }
      } else {
        activeTechIds.add(item.tech.id);
        const { sx, labelY } = drawTechBody(
          g, item.tech, this.layout, flashBright, item.tech.id === this.focusedTechId,
        );
        const initial = item.tech.name.charAt(0).toUpperCase();
        const color = RENDER_CONFIG.roleLabelColors[item.tech.role];
        let label = this.techLabels.get(item.tech.id);
        if (!label) {
          label = this.add.text(sx, labelY, initial, {
            fontFamily: 'system-ui, sans-serif', fontSize: `${fontSize}px`, fontStyle: 'bold',
            color, backgroundColor: 'rgba(15, 23, 42, 0.85)', padding: { x: 3, y: 1 },
          }).setOrigin(0.5, 1);
          this.techLabels.set(item.tech.id, label);
        } else {
          label.setText(initial).setFontSize(`${fontSize}px`).setColor(color).setPosition(sx, labelY);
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
  }

  private emitSelectedMachine(): void {
    if (!this.onSelectMachine) return;
    const machine = this.selectedMachineId !== null ? this.simState.machines.find((m) => m.id === this.selectedMachineId) : undefined;
    if (!machine) { this.selectedMachineId = null; this.onSelectMachine(null); return; }
    const fault = machine.activeFaultId !== null ? FAULTS_BY_ID[machine.activeFaultId] : null;
    const ticket = this.simState.tickets.find((t) => t.machineId === machine.id && t.status !== 'RESOLVED') ?? null;
    const techId = ticket?.escalatedByTechId ?? ticket?.assignedTechId ?? machine.assignedTechId;
    const assignedTechName = techId !== null ? this.simState.techs.find((t) => t.id === techId)?.name ?? null : null;
    const eligibleDonorIds = getEligibleDonorMachines(this.simState, machine.id).map((m) => m.id);
    this.onSelectMachine({
      machine,
      fault,
      ticket,
      inspector: this.simState.inspector,
      assignedTechName,
      partsInventory: this.simState.partsInventory,
      eligibleDonorIds,
    });
  }

  private emitStatsSnapshot(): void {
    if (this.onStatsUpdate) {
      this.onStatsUpdate(getStatsSnapshot(this.simState), getStaffSnapshot(this.simState));
    }
    if (this.selectedMachineId !== null) this.emitSelectedMachine();
  }
}
