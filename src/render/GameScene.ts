import Phaser from 'phaser';
import { playEventSfx } from '../audio/sfx';
import { getDiagnosticScript } from '../sim/diagnosticCatalog';
import { FAULTS_BY_ID } from '../sim/faults';
import { clearSave, loadWorld, saveWorld } from '../sim/storage';
import type { FaultDef, GridPos, InspectorState, Machine, PartStock, PartType, SimState, StaffRole, TechState, Ticket } from '../sim/types';
import {
  cancelPartOrder,
  createDefaultWorld,
  fireTech,
  getEligibleDonorMachines,
  getMachineAnalyticsSnapshot,
  getStaffSnapshot,
  getStatsSnapshot,
  sendTechToRest,
  tickWorld,
} from '../sim/world';
import type { MachineAnalyticsSnapshot, StaffSnapshot, WorldStatsSnapshot } from '../sim/world';
import { IsoCameraInput } from './cameraInput';
import {
  DEFAULT_CAMERA,
  ISO_LAYOUT_CONFIG,
  MAX_ZOOM,
  MIN_ZOOM,
  TILE_W,
  computeFitZoom,
  computeIsoBounds,
  computeIsoWorldLayout,
  getIsoDepth,
  gridToIso,
  isoToGrid,
} from './iso';
import type { IsoLayout, IsoRotation, IsoWorldBounds, ProjectionMode } from './iso';
import { PROJECTION_STORAGE_KEY, RENDER_CONFIG, VIEW_MODE_STORAGE_KEY } from './isoDraw';
import type { ViewMode } from './isoDraw';
import { WorldRenderer } from './worldRenderer';

export { RENDER_CONFIG } from './isoDraw';
export type { ViewMode } from './isoDraw';
export type { ProjectionMode } from './iso';

const VIEW_MODES: readonly ViewMode[] = ['solid', 'xray', 'outline'];

function loadSavedViewMode(): ViewMode {
  try {
    const raw = globalThis.localStorage?.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === 'solid' || raw === 'xray' || raw === 'outline') return raw;
  } catch { /* ignore */ }
  return 'solid';
}

function persistViewMode(mode: ViewMode): void {
  try { globalThis.localStorage?.setItem(VIEW_MODE_STORAGE_KEY, mode); } catch { /* ignore */ }
}

function loadSavedProjection(): ProjectionMode {
  try {
    const raw = globalThis.localStorage?.getItem(PROJECTION_STORAGE_KEY);
    if (raw === 'iso' || raw === 'topdown') return raw;
  } catch { /* ignore */ }
  return 'iso';
}

function persistProjection(mode: ProjectionMode): void {
  try { globalThis.localStorage?.setItem(PROJECTION_STORAGE_KEY, mode); } catch { /* ignore */ }
}

export interface MachineInspectionSnapshot {
  readonly machine: Machine;
  readonly fault: FaultDef | null;
  readonly ticket: Ticket | null;
  readonly inspector: InspectorState;
  readonly assignedTechId: string | null;
  readonly assignedTechName: string | null;
  readonly assignedTechMasteryPct: number;
  readonly partsInventory: Readonly<Record<PartType, PartStock>>;
  readonly eligibleDonorIds: readonly string[];
  readonly dispatchableStaff: readonly { id: string; name: string; role: StaffRole; state: TechState }[];
}

export interface CanvasHoverSnapshot {
  readonly title: string;
  readonly detail: string;
  readonly clientX: number;
  readonly clientY: number;
}

export type StatsUpdateHandler = (
  snapshot: WorldStatsSnapshot,
  staff: readonly StaffSnapshot[],
  analytics: MachineAnalyticsSnapshot,
) => void;
export type TileClickHandler = (pos: GridPos) => void;
export type SelectMachineHandler = (inspection: MachineInspectionSnapshot | null) => void;
export type HoverChangeHandler = (hover: CanvasHoverSnapshot | null) => void;

const HOVER_ROLE_LABELS: Readonly<Record<StaffRole, string>> = {
  attendant: 'Attendant',
  green_tech: 'Green Tech',
  lead_tech: 'Lead Tech',
  bench_tech: 'Bench Tech',
};

export interface GameSceneOptions {
  onStatsUpdate?: StatsUpdateHandler;
  onTileClick?: TileClickHandler;
  onSelectMachine?: SelectMachineHandler;
}

export class GameScene extends Phaser.Scene {
  public static readonly SCENE_KEY = 'GameScene';

  private simState: SimState;
  private onStatsUpdate?: StatsUpdateHandler;
  private onTileClick?: TileClickHandler;
  private onSelectMachine?: SelectMachineHandler;
  private onHoverChange?: HoverChangeHandler;
  private selectedMachineId: string | null = null;
  private hoveredTile: GridPos | null = null;
  private focusedTechId: string | null = null;
  private focusedTechTimerMs = 0;
  private isPlacementActive = false;
  private worldRenderer?: WorldRenderer;
  private cameraInput?: IsoCameraInput;
  private cameraTween?: Phaser.Tweens.Tween;
  private hasManualCameraControl = false;
  private lastViewportLandscape = typeof window !== 'undefined' ? window.innerWidth >= window.innerHeight : true;
  private projection: ProjectionMode = loadSavedProjection();
  private rotation: IsoRotation = DEFAULT_CAMERA.rotation;
  private viewMode: ViewMode = loadSavedViewMode();
  private onProjectionChange?: (mode: ProjectionMode) => void;
  private layout: IsoLayout;
  private worldBounds: IsoWorldBounds;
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
    this.layout = computeIsoWorldLayout(this.simState.grid.width, this.simState.grid.height, this.projection, this.rotation);
    this.worldBounds = computeIsoBounds(this.layout);
  }

  public getSimState(): SimState { return this.simState; }
  public setTileClickHandler(handler?: TileClickHandler): void { this.onTileClick = handler; }
  public notifyHud(): void { this.emitStatsSnapshot(); }

  public manualSave(): boolean {
    const saved = saveWorld(this.simState);
    if (saved) {
      this.simState.events.push({
        id: `save-${Date.now()}`,
        x: Math.floor(this.simState.grid.width / 2),
        y: Math.floor(this.simState.grid.height / 2),
        text: 'SAVED',
        kind: 'repair',
      });
      this.playPendingEventSfx();
      this.worldRenderer?.drainEvents(this.simState, this.layout);
    }
    return saved;
  }

  public cancelPartOrder(orderId: string): boolean {
    const ok = cancelPartOrder(this.simState, orderId);
    if (ok) {
      this.renderFrame();
      this.emitStatsSnapshot();
    }
    return ok;
  }

  public resetFloor(): void {
    clearSave();
    this.simState = createDefaultWorld();
    this.selectedMachineId = null;
    this.focusedTechId = null;
    this.focusedTechTimerMs = 0;
    this.statsAccumulatorMs = 0;
    this.autoSaveAccumulatorMs = 0;
    this.worldRenderer?.clearPooledLabels();
    this.rebuildWorldLayout();
    this.recenterCamera(false);
    this.renderFrame();
    this.emitSelectedMachine();
    this.emitStatsSnapshot();
  }

  public fireTech(techId: string): boolean {
    const ok = fireTech(this.simState, techId);
    if (ok) {
      if (this.focusedTechId === techId) { this.focusedTechId = null; this.focusedTechTimerMs = 0; }
      this.renderFrame();
      this.emitStatsSnapshot();
    }
    return ok;
  }

  public sendTechToRest(techId: string): boolean {
    const ok = sendTechToRest(this.simState, techId);
    if (ok) { this.renderFrame(); this.emitStatsSnapshot(); }
    return ok;
  }

  public focusTech(techId: string): void {
    const tech = this.simState.techs.find((t) => t.id === techId);
    if (!tech) return;
    this.focusedTechId = techId;
    this.focusedTechTimerMs = 2400;
    this.renderFrame();
    this.panToGridPos(tech.pos);
  }

  public focusMachine(machineId: string): void {
    const machine = this.simState.machines.find((m) => m.id === machineId);
    if (!machine) return;
    this.selectedMachineId = machine.id;
    this.emitSelectedMachine();
    this.renderFrame();
    this.panToGridPos(machine.pos);
  }

  private panToGridPos(pos: GridPos): void {
    if (!this.cameras?.main) return;
    const cam = this.cameras.main;
    const pt = gridToIso(pos.x, pos.y, this.layout);
    const target = this.getClampedScroll(pt.sx - cam.width / 2, pt.sy - cam.height / 2);
    this.stopCameraTween();
    this.hasManualCameraControl = true;
    this.cameraTween = this.tweens.add({
      targets: cam, scrollX: target.x, scrollY: target.y, duration: 280, ease: 'Quad.easeOut',
      onComplete: () => { this.cameraTween = undefined; },
    });
  }

  public getViewMode(): ViewMode { return this.viewMode; }
  public setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    persistViewMode(mode);
    this.renderFrame();
  }
  public cycleViewMode(): ViewMode {
    const next = VIEW_MODES[(VIEW_MODES.indexOf(this.viewMode) + 1) % VIEW_MODES.length];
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
  public setHoverHandler(handler?: HoverChangeHandler): void {
    this.onHoverChange = handler;
  }
  public setProjectionChangeHandler(handler?: (mode: ProjectionMode) => void): void {
    this.onProjectionChange = handler;
  }
  public getProjection(): ProjectionMode { return this.projection; }
  public setProjection(mode: ProjectionMode): void {
    if (this.projection === mode) return;
    this.projection = mode;
    persistProjection(mode);
    this.rebuildWorldLayout();
    this.recenterCamera(true);
    this.renderFrame();
    this.onProjectionChange?.(mode);
  }
  public toggleProjection(): ProjectionMode {
    const next: ProjectionMode = this.projection === 'iso' ? 'topdown' : 'iso';
    this.setProjection(next);
    return next;
  }
  public setPlacementActive(active: boolean): void {
    this.isPlacementActive = active;
    if (active && this.selectedMachineId !== null) this.clearSelection();
  }
  public clearSelection(): void {
    this.selectedMachineId = null;
    this.emitSelectedMachine();
    this.renderFrame();
  }

  public zoomBy(delta: number): void {
    if (!this.cameras?.main) return;
    const cam = this.cameras.main;
    const factor = Math.max(0.5, (cam.zoom + delta) / Math.max(0.01, cam.zoom));
    this.zoomAtScreen(factor, cam.width / 2, cam.height / 2);
  }

  public zoomAtScreen(zoomFactor: number, screenX: number, screenY: number): void {
    if (!this.cameras?.main) return;
    this.stopCameraTween();
    const cam = this.cameras.main;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * zoomFactor));
    if (Math.abs(nextZoom - cam.zoom) < 1e-4) return;
    const before = cam.getWorldPoint(screenX, screenY);
    cam.setZoom(nextZoom);
    const after = cam.getWorldPoint(screenX, screenY);
    cam.scrollX += before.x - after.x;
    cam.scrollY += before.y - after.y;
    this.clampCameraScroll();
    this.hasManualCameraControl = true;
  }

  public panByScreen(dx: number, dy: number): void {
    if (!this.cameras?.main) return;
    this.stopCameraTween();
    const cam = this.cameras.main;
    cam.scrollX -= dx / cam.zoom;
    cam.scrollY -= dy / cam.zoom;
    this.clampCameraScroll();
    this.hasManualCameraControl = true;
  }

  public rotateBy(step: -1 | 1): void {
    this.rotation = (((this.rotation + step) % 4) + 4) % 4 as IsoRotation;
    this.rebuildWorldLayout();
    this.recenterCamera(true);
    this.renderFrame();
  }

  public recenterCamera(animate = true): void {
    if (!this.cameras?.main) return;
    this.stopCameraTween();
    const cam = this.cameras.main;
    const fitZoom = computeFitZoom(this.worldBounds, this.scale.width, this.scale.height);
    const barOffsetY = (ISO_LAYOUT_CONFIG.padBottom - ISO_LAYOUT_CONFIG.padTop) / (2 * fitZoom);
    const targetScrollX = this.worldBounds.centerX - cam.width / 2;
    const targetScrollY = this.worldBounds.centerY + barOffsetY - cam.height / 2;
    this.hasManualCameraControl = false;

    if (!animate) {
      cam.setZoom(fitZoom);
      cam.setScroll(targetScrollX, targetScrollY);
      return;
    }
    this.cameraTween = this.tweens.add({
      targets: cam, zoom: fitZoom, scrollX: targetScrollX, scrollY: targetScrollY,
      duration: 260, ease: 'Quad.easeOut',
      onComplete: () => { this.cameraTween = undefined; },
    });
  }

  public resetCamera(): void {
    this.rotation = DEFAULT_CAMERA.rotation;
    this.rebuildWorldLayout();
    this.recenterCamera(true);
    this.renderFrame();
  }

  public screenToGrid(screenX: number, screenY: number): GridPos | null {
    const worldPt = this.screenToWorld(screenX, screenY);
    const pos = isoToGrid(worldPt.x, worldPt.y, this.layout);
    const { width, height } = this.simState.grid;
    return pos.x >= 0 && pos.x < width && pos.y >= 0 && pos.y < height ? pos : null;
  }

  public create(): void {
    this.worldRenderer = new WorldRenderer(this);
    this.rebuildWorldLayout();
    this.recenterCamera(false);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize, this);

    this.cameraInput = new IsoCameraInput(this, {
      onTap: (sx, sy) => this.handleTap(sx, sy),
      onEscape: () => {
        if (this.selectedMachineId !== null || this.isPlacementActive) {
          this.clearSelection();
          this.onTileClick?.({ x: -1, y: -1 });
        }
      },
      onPan: (dx, dy) => this.panByScreen(dx, dy),
      onZoomAt: (factor, sx, sy) => this.zoomAtScreen(factor, sx, sy),
      onRotate: (step) => this.rotateBy(step),
      onToggleProjection: () => this.toggleProjection(),
      onReset: () => this.resetCamera(),
      onHover: (sx, sy, cx, cy) => this.handleHover(sx, sy, cx, cy),
      onHoverLeave: () => this.clearHover(),
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
    window.addEventListener('beforeunload', this.handleBeforeUnload);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderFrame();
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
    this.playPendingEventSfx();
    this.worldRenderer?.drainEvents(this.simState, this.layout);
    this.worldRenderer?.updatePopups(delta);
    this.renderFrame();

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

  private screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    return this.cameras?.main ? this.cameras.main.getWorldPoint(screenX, screenY) : { x: screenX, y: screenY };
  }

  private stopCameraTween(): void {
    this.cameraTween?.stop();
    this.cameraTween = undefined;
  }

  private getClampedScroll(scrollX: number, scrollY: number): { x: number; y: number } {
    const cam = this.cameras.main;
    const b = this.worldBounds;
    const marginX = b.width * 0.28;
    const marginY = b.height * 0.28;
    const minX = b.minX - marginX - cam.width / 2;
    const maxX = b.maxX + marginX - cam.width / 2;
    const minY = b.minY - marginY - cam.height / 2;
    const maxY = b.maxY + marginY - cam.height / 2;
    return {
      x: Math.max(minX, Math.min(maxX, scrollX)),
      y: Math.max(minY, Math.min(maxY, scrollY)),
    };
  }

  private clampCameraScroll(): void {
    const cam = this.cameras.main;
    const clamped = this.getClampedScroll(cam.scrollX, cam.scrollY);
    cam.setScroll(clamped.x, clamped.y);
  }

  private rebuildWorldLayout(): void {
    this.layout = computeIsoWorldLayout(this.simState.grid.width, this.simState.grid.height, this.projection, this.rotation);
    this.worldBounds = computeIsoBounds(this.layout);
  }

  private handleResize(): void {
    const isLandscape = this.scale.width >= this.scale.height;
    const flipped = isLandscape !== this.lastViewportLandscape;
    this.lastViewportLandscape = isLandscape;
    if (flipped || !this.hasManualCameraControl) this.recenterCamera(false);
    else this.clampCameraScroll();
    this.renderFrame();
  }

  private clearHover(): void {
    if (this.hoveredTile !== null) {
      this.hoveredTile = null;
      this.renderFrame();
    }
    this.onHoverChange?.(null);
  }

  private handleHover(screenX: number, screenY: number, clientX: number, clientY: number): void {
    const worldPt = this.screenToWorld(screenX, screenY);
    const { halfW } = this.layout;
    const { width, height } = this.simState.grid;
    const rawTile = isoToGrid(worldPt.x, worldPt.y, this.layout);
    const validTile =
      rawTile.x >= 0 && rawTile.x < width && rawTile.y >= 0 && rawTile.y < height ? rawTile : null;

    // 1. Gaming Inspector
    const insp = this.simState.inspector;
    if (insp.status === 'ON_SITE' && insp.x !== undefined && insp.y !== undefined) {
      const pt = gridToIso(insp.x, insp.y, this.layout);
      if (Math.hypot(worldPt.x - pt.sx, worldPt.y - pt.sy) <= halfW * 0.6) {
        this.hoveredTile = { x: Math.round(insp.x), y: Math.round(insp.y) };
        this.onHoverChange?.({
          title: 'Gaming Inspector',
          detail: `ON-SITE · ${Math.ceil(insp.onSiteRemainingSec)}s left`,
          clientX,
          clientY,
        });
        return;
      }
    }

    // 2. Tech
    let hitTech = null as (typeof this.simState.techs)[number] | null;
    let bestTechDist = halfW * 0.55;
    for (const tech of this.simState.techs) {
      const pt = gridToIso(tech.pos.x, tech.pos.y, this.layout);
      const d = Math.hypot(worldPt.x - pt.sx, worldPt.y - (pt.sy - 10));
      if (d <= bestTechDist) {
        bestTechDist = d;
        hitTech = tech;
      }
    }
    if (hitTech) {
      this.hoveredTile = { x: Math.round(hitTech.pos.x), y: Math.round(hitTech.pos.y) };
      this.onHoverChange?.({
        title: `${hitTech.name} (${HOVER_ROLE_LABELS[hitTech.role]})`,
        detail: `${hitTech.state.replaceAll('_', ' ')} · ${Math.round(hitTech.stamina)}% stamina`,
        clientX,
        clientY,
      });
      return;
    }

    // 3. Guest (Patron)
    let hitPatron = null as (typeof this.simState.patrons)[number] | null;
    let bestPatronDist = halfW * 0.45;
    for (const patron of this.simState.patrons) {
      const pt = gridToIso(patron.x, patron.y, this.layout);
      const d = Math.hypot(worldPt.x - pt.sx, worldPt.y - (pt.sy - 6));
      if (d <= bestPatronDist) {
        bestPatronDist = d;
        hitPatron = patron;
      }
    }
    if (hitPatron) {
      this.hoveredTile = { x: Math.round(hitPatron.x), y: Math.round(hitPatron.y) };
      const stateLabel = hitPatron.state.replaceAll('_', ' ');
      this.onHoverChange?.({
        title: 'Guest',
        detail: hitPatron.targetMachineId
          ? `${stateLabel} · ${hitPatron.targetMachineId.toUpperCase()}`
          : stateLabel,
        clientX,
        clientY,
      });
      return;
    }

    // 4. Cabinet (respects symptom-first tilt masking)
    const cab = this.pickCabinetAtWorld(worldPt.x, worldPt.y);
    if (cab) {
      this.hoveredTile = { x: cab.pos.x, y: cab.pos.y };
      let detail = `Wear ${Math.round(cab.wear)}%`;
      if (cab.activeFaultId !== null) {
        const isIdentified =
          Boolean(cab.faultIdentified) ||
          Boolean(cab.diagnosticSession?.rootCauseConfirmed) ||
          cab.state === 'AWAITING_PART' ||
          cab.state === 'AWAITING_INSPECTOR' ||
          cab.state === 'REPAIRING';
        detail = isIdentified
          ? `${cab.activeFaultId.replaceAll('_', ' ')} · Wear ${Math.round(cab.wear)}%`
          : `Unidentified Tilt — ${getDiagnosticScript(cab.activeFaultId).symptom}`;
      }
      this.onHoverChange?.({
        title: `${cab.id.toUpperCase()} · ${cab.state.replaceAll('_', ' ')}`,
        detail,
        clientX,
        clientY,
      });
      return;
    }

    this.hoveredTile = validTile;
    this.onHoverChange?.(null);
  }

  private pickCabinetAtWorld(worldX: number, worldY: number): Machine | null {
    const { halfW, halfH, verticalScale, projection } = this.layout;
    const isTopDown = projection === 'topdown';
    const cabH = TILE_W * RENDER_CONFIG.cabinetHeightRatio * verticalScale;
    const ordered = [...this.simState.machines].sort(
      (a, b) => getIsoDepth(b.pos.x, b.pos.y, this.layout).depth - getIsoDepth(a.pos.x, a.pos.y, this.layout).depth,
    );
    for (const machine of ordered) {
      const { sx, sy } = gridToIso(machine.pos.x, machine.pos.y, this.layout);
      if (isTopDown) {
        if (Math.abs(worldX - sx) <= halfW * 0.9 && Math.abs(worldY - sy) <= halfH * 0.9) return machine;
      } else if (Math.abs(worldX - sx) <= halfW * 0.82 && worldY >= sy - cabH - halfH * 0.82 && worldY <= sy + halfH * 0.82) {
        return machine;
      }
    }
    return null;
  }

  private handleTap(screenX: number, screenY: number): void {
    const worldPt = this.screenToWorld(screenX, screenY);
    if (this.isPlacementActive) {
      const gridPos = isoToGrid(worldPt.x, worldPt.y, this.layout);
      const { width, height } = this.simState.grid;
      if (gridPos.x >= 0 && gridPos.x < width && gridPos.y >= 0 && gridPos.y < height) this.onTileClick?.(gridPos);
      return;
    }
    const hitCabinet = this.pickCabinetAtWorld(worldPt.x, worldPt.y);
    if (hitCabinet !== null) {
      this.selectedMachineId = hitCabinet.id;
      this.emitSelectedMachine();
      this.renderFrame();
      return;
    }
    const gridPos = isoToGrid(worldPt.x, worldPt.y, this.layout);
    const { width, height } = this.simState.grid;
    if (gridPos.x < 0 || gridPos.x >= width || gridPos.y < 0 || gridPos.y >= height) {
      if (this.selectedMachineId !== null) this.clearSelection();
      return;
    }
    const tile = this.simState.grid.tiles[gridPos.y]?.[gridPos.x];
    if (tile?.type === 'cabinet' && tile.entityId !== null) {
      this.selectedMachineId = tile.entityId;
      this.emitSelectedMachine();
      this.renderFrame();
    } else if (this.selectedMachineId !== null) {
      this.clearSelection();
    }
    this.onTileClick?.(gridPos);
  }

  private handleShutdown(): void {
    this.stopCameraTween();
    this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.cameraInput?.destroy();
    this.worldRenderer?.clearPooledLabels();
  }

  private playPendingEventSfx(): void {
    const events = this.simState.events;
    const limit = Math.min(events.length, 2);
    for (let i = 0; i < limit; i += 1) {
      playEventSfx(events[i].kind, events[i].text);
    }
  }

  private renderFrame(): void {
    this.worldRenderer?.render(this.simState, {
      layout: this.layout,
      viewMode: this.viewMode,
      selectedMachineId: this.selectedMachineId,
      hoveredTile: this.hoveredTile,
      focusedTechId: this.focusedTechId,
      elapsedMs: this.flashElapsedMs,
    });
  }

  private emitSelectedMachine(): void {
    if (!this.onSelectMachine) return;
    const machine = this.selectedMachineId !== null ? this.simState.machines.find((m) => m.id === this.selectedMachineId) : undefined;
    if (!machine) { this.selectedMachineId = null; this.onSelectMachine(null); return; }
    const fault = machine.activeFaultId !== null ? FAULTS_BY_ID[machine.activeFaultId] : null;
    const ticket = this.simState.tickets.find((t) => t.machineId === machine.id && t.status !== 'RESOLVED') ?? null;
    const rawTechId =
      machine.diagnosticSession?.techId ??
      ticket?.escalatedByTechId ??
      ticket?.assignedTechId ??
      machine.assignedTechId;
    const resolvedTech =
      (rawTechId !== null ? this.simState.techs.find((t) => t.id === rawTechId) : undefined) ??
      this.simState.techs.find((t) => t.role !== 'bench_tech') ??
      this.simState.techs[0];
    const assignedTechId = resolvedTech?.id ?? null;
    const assignedTechName = resolvedTech?.name ?? null;
    const assignedTechMasteryPct =
      resolvedTech && fault
        ? resolvedTech.role === 'lead_tech'
          ? 100
          : Math.round(resolvedTech.knownFaults[fault.id] ?? 0)
        : 0;
    const eligibleDonorIds = getEligibleDonorMachines(this.simState, machine.id).map((m) => m.id);
    const dispatchableStaff = this.simState.techs
      .filter((t) => t.role !== 'bench_tech')
      .map((t) => ({ id: t.id, name: t.name, role: t.role, state: t.state }));
    this.onSelectMachine({
      machine, fault, ticket, inspector: this.simState.inspector,
      assignedTechId, assignedTechName, assignedTechMasteryPct,
      partsInventory: this.simState.partsInventory, eligibleDonorIds, dispatchableStaff,
    });
  }

  private emitStatsSnapshot(): void {
    if (this.onStatsUpdate) {
      this.onStatsUpdate(
        getStatsSnapshot(this.simState),
        getStaffSnapshot(this.simState),
        getMachineAnalyticsSnapshot(this.simState),
      );
    }
    if (this.selectedMachineId !== null) this.emitSelectedMachine();
  }
}
