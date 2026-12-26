import Phaser from 'phaser';
import { getAudioPrefs, playEventSfx, playSfx } from '../audio/sfx';
import { createFridayNightState, getQuickCycleAvailability, isArcadeState } from '../sim/arcadeLoop';
import { getCabinetBadgeText } from '../sim/cabinetConfig';
import { getCabinetDisplayName } from '../sim/cabinets';
import { COMPLIANCE_TUNING, canDismissInspectorEarly } from '../sim/compliance';
import { pickMicroBark } from '../sim/flavor';
import { getSymptomTextForMachine } from '../sim/symptomMatrix';
import { FAULTS_BY_ID } from '../sim/faults';
import {
  COMP_CONFIG,
  PATRON_TIER_CONFIG,
  canIssueComp,
  getPatronDisplayName,
  getPatronHappiness,
  getPatronTier,
} from '../sim/guests';
import type { StaffContextResult } from '../sim/guests';
import { DISCIPLINE_LABELS, isMentorEligible } from '../sim/hrCompliance';
import { hasEligibleAuditorOnShift } from '../sim/machineAudit';
import { getStaffInitials } from '../sim/meal';
import { PART_TYPES } from '../sim/parts';
import { countWaitingForGaming, getGamingMood, getMaxPrioritySlots, isPolicyEffective } from '../sim/policyConfig';
import { getEffectiveTaskPriorities } from '../sim/priorities';
import {
  CASINO_ROOM_DEFS,
  ROOM_BLUEPRINT_REFUND_RATIO,
  countRoomStaff,
  getRoom,
  getRoomDoorTile,
  getRoomExpansionCost,
  getRoomFacing,
  getRoomTileCost,
  isRoomStaffed,
  isSupportRole,
} from '../sim/roomConfig';
import { findRoomAtTile } from '../sim/roomLayout';
import { getStaffAssignedShift } from '../sim/shiftConfig';
import {
  getPromotionEligibility,
  getStaffFullName,
  getStaffRoleBadge,
  getStaffRoleLabel,
} from '../sim/progression';
import type { PromotionEligibility } from '../sim/progression';
import { clearSave, loadWorld, saveWorld } from '../sim/storage';
import { DEFAULT_VARIANT } from '../sim/variant';
import type {
  ActivityLogEntry,
  CabinetFacing,
  CasinoRoomId,
  CompKind,
  DisciplineLevel,
  FaultDef,
  FaultId,
  GameVariant,
  GridPos,
  InspectorState,
  InspectorVisitType,
  Machine,
  PartStock,
  PartType,
  PatronState,
  PatronTier,
  SimState,
  StaffRole,
  StaffRoleBadge,
  StaffShiftAssignment,
  TaskCategory,
  TechOverride,
  TechState,
  Ticket,
} from '../sim/types';
import {
  cancelPartOrder,
  countPartsCages,
  createDefaultWorld,
  fireStaff as simFireStaff,
  getEligibleDonorMachines,
  getMachineAnalyticsSnapshot,
  getStaffSnapshot,
  getStatsSnapshot,
  sendTechToRest,
  tickWorld,
} from '../sim/world';
import type { FireStaffResult, MachineAnalyticsSnapshot, StaffSnapshot, WorldStatsSnapshot } from '../sim/world';
import { ATLAS_DATA_PATH, ATLAS_IMAGE_PATH, ATLAS_KEY } from './assetManifest';
import { IsoCameraInput } from './cameraInput';
import { pickMovingEntityAtWorld } from './entityPicking';
import { FloorReactionsManager } from './floorReactions';
import type { FloorBurstKind } from './floorReactions';
import {
  computeEffectiveDpr,
  loadGraphicsConfig,
  readBrowserGraphicsEnv,
  saveGraphicsConfig,
  updateGraphicsSetting,
} from './graphicsSettings';
import type { GraphicsConfig, RenderDiagnostics } from './graphicsSettings';
import { ensureFloorSprites } from './proceduralSprites';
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
import type { PlacementPreview, ViewMode } from './isoDraw';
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
  readonly strictCoinTestActive?: boolean;
  readonly gamingMood?: number;
  readonly waitingForGaming?: number;
  readonly canDismissGaming?: boolean;
  readonly dismissGamingReason?: string;
  readonly hasEligibleAuditorOnShift?: boolean;
  readonly debugRevealHiddenCause?: boolean;
}

export interface CanvasHoverSnapshot {
  readonly title: string;
  readonly detail: string;
  readonly clientX: number;
  readonly clientY: number;
}

export interface QuickChipSnapshot {
  readonly machineId: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly canCycle: boolean;
  readonly cycleReason?: string;
}

export type StatsUpdateHandler = (
  snapshot: WorldStatsSnapshot,
  staff: readonly StaffSnapshot[],
  analytics: MachineAnalyticsSnapshot,
) => void;
export type TileClickHandler = (pos: GridPos) => void;
export type StaffContextCommandHandler = (techId: string, pos: GridPos) => StaffContextResult;
export type SelectMachineHandler = (inspection: MachineInspectionSnapshot | null) => void;
export type HoverChangeHandler = (hover: CanvasHoverSnapshot | null) => void;

export type SelectedEntityRef =
  | { readonly kind: 'tech'; readonly id: string }
  | { readonly kind: 'patron'; readonly id: string }
  | { readonly kind: 'inspector' }
  | { readonly kind: 'cage'; readonly x: number; readonly y: number }
  | { readonly kind: 'room'; readonly id: CasinoRoomId };

export type EntityInspectionSnapshot =
  | {
      readonly kind: 'tech';
      readonly id: string;
      readonly name: string;
      readonly fullName: string;
      readonly initials: string;
      readonly role: StaffRole;
      readonly roleBadge: StaffRoleBadge;
      readonly roleLabel: string;
      readonly promotedFromWithin: boolean;
      readonly promotion: PromotionEligibility;
      readonly pairedWithTechId?: string;
      readonly pairedWithName?: string;
      readonly shadowRequiredRemaining: number;
      readonly disciplineLevel: DisciplineLevel;
      readonly disciplineLabel: string;
      readonly disciplineCount: number;
      readonly suspended: boolean;
      readonly suspendedReason?: string;
      readonly assignedShift: StaffShiftAssignment;
      readonly clockedOut: boolean;
      readonly eligibleMentors: readonly { id: string; fullName: string; roleBadge: StaffRoleBadge }[];
      readonly taskPriorities: Readonly<Record<TaskCategory, number>>;
      readonly maxPrioritySlots: number;
      readonly state: TechState;
      readonly stamina: number;
      readonly carriedPart: PartType | null;
      readonly override?: TechOverride;
      readonly currentMachineId: string | null;
      readonly floorJobKind?: string | null;
      readonly actionRemainingSec: number;
      readonly actionTotalSec: number;
      readonly tipBoostTimer: number;
      readonly knownFaults: Readonly<Partial<Record<FaultId, number>>>;
      readonly activityLog: readonly ActivityLogEntry[];
    }
  | {
      readonly kind: 'patron';
      readonly id: string;
      readonly state: PatronState;
      readonly tier: PatronTier;
      readonly tierLabel: string;
      readonly tierShort: string;
      readonly happiness: number;
      readonly isTracked: boolean;
      readonly displayName: string;
      readonly trackedCoinIn: number;
      readonly trackedNetWin: number;
      readonly compEligibility: Readonly<Record<CompKind, { ok: boolean; cost: number; reason?: string }>>;
      readonly patience: number;
      readonly seatedMachineId: string | null;
      readonly sessionRemainingSec: number;
      readonly activityLog: readonly ActivityLogEntry[];
    }
  | {
      readonly kind: 'inspector';
      readonly status: InspectorState['status'];
      readonly etaSec: number;
      readonly totalEtaSec: number;
      readonly onSiteRemainingSec: number;
      readonly onSiteTotalSec: number;
      readonly visitType: InspectorVisitType | null;
      readonly currentMachineId: string | null;
      readonly canDismissEarly: boolean;
      readonly dismissBlockedReason?: string;
    }
  | {
      readonly kind: 'cage';
      readonly x: number;
      readonly y: number;
      readonly totalGood: number;
      readonly totalBroken: number;
      readonly outCount: number;
      readonly activeOrderCount: number;
      readonly cageCountOnFloor: number;
    }
  | {
      readonly kind: 'room';
      readonly id: CasinoRoomId;
      readonly label: string;
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
      readonly minWidth: number;
      readonly minHeight: number;
      readonly tileCost: number;
      readonly facing: CabinetFacing;
      readonly doorTile: GridPos;
      readonly staffed: boolean;
      readonly staffCount: number;
      readonly requiresStaff: boolean;
      readonly staffRoleLabel: string | null;
      readonly summary: string;
      readonly expandWCost: number;
      readonly expandHCost: number;
      readonly canShrinkW: boolean;
      readonly canShrinkH: boolean;
      readonly refundAmount: number;
    };

export type SelectEntityHandler = (entity: EntityInspectionSnapshot | null) => void;

export interface GameSceneOptions {
  onStatsUpdate?: StatsUpdateHandler;
  onTileClick?: TileClickHandler;
  onSelectMachine?: SelectMachineHandler;
  onSelectEntity?: SelectEntityHandler;
  initialGraphics?: GraphicsConfig;
  variant?: GameVariant;
}

export class GameScene extends Phaser.Scene {
  public static readonly SCENE_KEY = 'GameScene';

  private simState: SimState;
  private onStatsUpdate?: StatsUpdateHandler;
  private onTileClick?: TileClickHandler;
  private onStaffContextCommand?: StaffContextCommandHandler;
  private onSelectMachine?: SelectMachineHandler;
  private onSelectEntity?: SelectEntityHandler;
  private onHoverChange?: HoverChangeHandler;
  private selectedMachineId: string | null = null;
  private selectedEntity: SelectedEntityRef | null = null;
  private pendingDownEntity: SelectedEntityRef | null = null;
  private hoveredTile: GridPos | null = null;
  private placementPreview: PlacementPreview | null = null;
  private focusedTechId: string | null = null;
  private focusedTechTimerMs = 0;
  private isPlacementActive = false;
  private worldRenderer?: WorldRenderer;
  private floorReactions?: FloorReactionsManager;
  private cameraInput?: IsoCameraInput;
  private cameraTween?: Phaser.Tweens.Tween;
  private hasManualCameraControl = false;
  private lastViewportLandscape = typeof window !== 'undefined' ? window.innerWidth >= window.innerHeight : true;
  private lastViewportWidth = typeof window !== 'undefined' ? window.innerWidth : 0;
  private lastViewportHeight = typeof window !== 'undefined' ? window.innerHeight : 0;
  private projection: ProjectionMode = loadSavedProjection();
  private rotation: IsoRotation = DEFAULT_CAMERA.rotation;
  private viewMode: ViewMode = loadSavedViewMode();
  private graphicsConfig: GraphicsConfig;
  private readonly variant: GameVariant;
  private renderMode: 'sprites' | 'placeholder' = 'sprites';
  private showDepthGrid = false;
  private effectiveDpr = 1;
  private visualBurstTimerMs = 0;
  private lastSeenPaKey: string | null = null;
  private prevFaultedIds = new Set<string>();
  private onProjectionChange?: (mode: ProjectionMode) => void;
  private onGraphicsConfigChange?: (config: GraphicsConfig) => void;
  private onApplyResolutionCap?: (dpr: number) => void;
  private onQuickFixMachine?: (machineId: string) => void;
  private onQuickChipChange?: (chip: QuickChipSnapshot | null) => void;
  private lastCabTapId: string | null = null;
  private lastCabTapMs = 0;
  private layout: IsoLayout;
  private worldBounds: IsoWorldBounds;
  private statsAccumulatorMs = 0;
  private autoSaveAccumulatorMs = 0;
  private flashElapsedMs = 0;
  private readonly handleBeforeUnload = (): void => { saveWorld(this.simState, undefined, this.variant); };
  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') saveWorld(this.simState, undefined, this.variant);
  };

  constructor(options: GameSceneOptions = {}) {
    super({ key: GameScene.SCENE_KEY });
    this.variant = options.variant ?? DEFAULT_VARIANT;
    this.simState = loadWorld(undefined, this.variant) ?? createDefaultWorld();
    this.simState.variant = this.variant;
    this.graphicsConfig = options.initialGraphics ?? loadGraphicsConfig(readBrowserGraphicsEnv());
    this.renderMode = this.graphicsConfig.spriteMode === 'minimal' ? 'placeholder' : 'sprites';
    this.effectiveDpr = computeEffectiveDpr(
      this.graphicsConfig,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    );
    this.onStatsUpdate = options.onStatsUpdate;
    this.onTileClick = options.onTileClick;
    this.onSelectMachine = options.onSelectMachine;
    this.onSelectEntity = options.onSelectEntity;
    this.layout = computeIsoWorldLayout(this.simState.grid.width, this.simState.grid.height, this.projection, this.rotation);
    this.worldBounds = computeIsoBounds(this.layout);
  }

  public getSimState(): SimState { return this.simState; }
  public getSelectedMachineId(): string | null { return this.selectedMachineId; }
  public getSelectedPatronId(): string | null {
    return this.selectedEntity?.kind === 'patron' ? this.selectedEntity.id : null;
  }
  public getSelectedTechId(): string | null {
    return this.selectedEntity?.kind === 'tech' ? this.selectedEntity.id : null;
  }
  public setTileClickHandler(handler?: TileClickHandler): void { this.onTileClick = handler; }
  public setStaffContextCommandHandler(handler?: StaffContextCommandHandler): void { this.onStaffContextCommand = handler; }
  public notifyHud(): void { this.emitStatsSnapshot(); }

  public getVariant(): GameVariant { return this.variant; }
  public setQuickFixMachineHandler(handler?: (machineId: string) => void): void {
    this.onQuickFixMachine = handler;
  }
  public setQuickChipChangeHandler(handler?: (chip: QuickChipSnapshot | null) => void): void {
    this.onQuickChipChange = handler;
  }

  public startFridayNightRun(): void {
    this.simState = createFridayNightState();
    this.simState.variant = this.variant;
    this.afterRunReset();
  }

  public startSandboxRun(): void {
    this.simState = createDefaultWorld();
    this.simState.variant = this.variant;
    this.afterRunReset();
  }

  private afterRunReset(): void {
    this.selectedMachineId = null;
    this.selectedEntity = null;
    this.pendingDownEntity = null;
    this.focusedTechId = null;
    this.focusedTechTimerMs = 0;
    this.statsAccumulatorMs = 0;
    this.autoSaveAccumulatorMs = 0;
    this.lastSeenPaKey = null;
    this.prevFaultedIds.clear();
    this.floorReactions?.clear();
    this.worldRenderer?.clearPooledLabels();
    this.rebuildWorldLayout();
    this.recenterCamera(false);
    saveWorld(this.simState, undefined, this.variant);
    this.renderFrame();
    this.emitSelectedMachine();
    this.emitSelectedEntity();
    this.emitStatsSnapshot();
  }

  public getQuickChipAnchor(): QuickChipSnapshot | null {
    if (!isArcadeState(this.simState) || !this.selectedMachineId || !this.cameras?.main || !this.game?.canvas) {
      return null;
    }
    const machine = this.simState.machines.find((m) => m.id === this.selectedMachineId);
    if (
      !machine ||
      machine.activeFaultId === null ||
      (machine.state !== 'FAULTED' &&
        machine.state !== 'DIAGNOSING' &&
        machine.state !== 'AWAITING_PART' &&
        machine.state !== 'AWAITING_INSPECTOR')
    ) {
      return null;
    }
    const pt = gridToIso(machine.pos.x, machine.pos.y, this.layout);
    const cam = this.cameras.main;
    const rect = this.game.canvas.getBoundingClientRect();
    const scaleX = rect.width / Math.max(1, this.scale.width);
    const scaleY = rect.height / Math.max(1, this.scale.height);
    const screenX = (pt.sx - cam.scrollX) * cam.zoom;
    const screenY = (pt.sy - 72 - cam.scrollY) * cam.zoom;
    const cycleAvail = getQuickCycleAvailability(this.simState, machine);
    return {
      machineId: machine.id,
      clientX: rect.left + screenX * scaleX,
      clientY: rect.top + screenY * scaleY,
      canCycle: cycleAvail.allowed,
      ...(cycleAvail.reason ? { cycleReason: cycleAvail.reason } : {}),
    };
  }

  public manualSave(): boolean {
    const saved = saveWorld(this.simState, undefined, this.variant);
    if (saved) {
      this.simState.events.push({
        id: `save-${Date.now()}`,
        x: Math.floor(this.simState.grid.width / 2),
        y: Math.floor(this.simState.grid.height / 2),
        text: 'SAVED',
        kind: 'repair',
      });
      this.playPendingEventSfx();
      this.worldRenderer?.drainEvents(this.simState, this.layout, this.graphicsConfig);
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
    clearSave(undefined, this.variant);
    this.simState = createDefaultWorld();
    this.simState.variant = this.variant;
    this.selectedMachineId = null;
    this.selectedEntity = null;
    this.pendingDownEntity = null;
    this.focusedTechId = null;
    this.focusedTechTimerMs = 0;
    this.statsAccumulatorMs = 0;
    this.autoSaveAccumulatorMs = 0;
    this.lastSeenPaKey = null;
    this.prevFaultedIds.clear();
    this.floorReactions?.clear();
    this.worldRenderer?.clearPooledLabels();
    this.rebuildWorldLayout();
    this.recenterCamera(false);
    this.renderFrame();
    this.emitSelectedMachine();
    this.emitSelectedEntity();
    this.emitStatsSnapshot();
  }

  public fireStaff(techId: string): FireStaffResult {
    const result = simFireStaff(this.simState, techId);
    if (result.fired) {
      if (this.focusedTechId === techId) { this.focusedTechId = null; this.focusedTechTimerMs = 0; }
      this.renderFrame();
      this.emitStatsSnapshot();
    }
    return result;
  }

  public fireTech(techId: string): boolean {
    return this.fireStaff(techId).fired;
  }

  public sendTechToRest(techId: string): boolean {
    const ok = sendTechToRest(this.simState, techId);
    if (ok) { this.renderFrame(); this.emitStatsSnapshot(); }
    return ok;
  }

  public selectTech(techId: string): void {
    const tech = this.simState.techs.find((t) => t.id === techId);
    if (!tech) return;
    this.selectEntity({ kind: 'tech', id: tech.id });
  }

  public selectRoom(roomId: CasinoRoomId): void {
    const room = getRoom(this.simState, roomId);
    if (!room) return;
    this.selectEntity({ kind: 'room', id: room.id });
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
    this.selectedEntity = null;
    this.emitSelectedEntity();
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
  public setSelectEntityHandler(handler?: SelectEntityHandler): void {
    this.onSelectEntity = handler;
    if (handler) this.emitSelectedEntity();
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
    if (!active) this.placementPreview = null;
    if (active && (this.selectedMachineId !== null || this.selectedEntity !== null)) this.clearSelection();
    else this.renderFrame();
  }
  public setPlacementPreview(preview: PlacementPreview | null): void {
    this.placementPreview = preview;
    this.isPlacementActive = preview !== null;
    if (preview !== null && (this.selectedMachineId !== null || this.selectedEntity !== null)) {
      this.clearSelection();
    } else {
      this.renderFrame();
    }
  }
  public clearSelection(): void {
    this.selectedMachineId = null;
    this.selectedEntity = null;
    this.emitSelectedMachine();
    this.emitSelectedEntity();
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
    const minZ = MIN_ZOOM * this.effectiveDpr;
    const maxZ = MAX_ZOOM * this.effectiveDpr;
    const nextZoom = Math.max(minZ, Math.min(maxZ, cam.zoom * zoomFactor));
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
    const cssW = Math.max(1, this.scale.width / Math.max(0.5, this.effectiveDpr));
    const cssH = Math.max(1, this.scale.height / Math.max(0.5, this.effectiveDpr));
    const cssFitZoom = computeFitZoom(this.worldBounds, cssW, cssH);
    const fitZoom = cssFitZoom * this.effectiveDpr;
    const barOffsetY = (ISO_LAYOUT_CONFIG.padBottom - ISO_LAYOUT_CONFIG.padTop) / (2 * cssFitZoom);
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

  public getGraphicsConfig(): GraphicsConfig { return this.graphicsConfig; }
  public setGraphicsConfigChangeHandler(handler?: (config: GraphicsConfig) => void): void {
    this.onGraphicsConfigChange = handler;
  }
  public setResolutionCapHandler(handler?: (dpr: number) => void): void {
    this.onApplyResolutionCap = handler;
  }

  public applyGraphicsConfig(
    config: GraphicsConfig,
    opts?: { persist?: boolean; notify?: boolean },
  ): void {
    const prevDpr = this.effectiveDpr;
    const prevFpsCap = this.graphicsConfig.fpsCap;
    this.graphicsConfig = config;
    this.renderMode = config.spriteMode === 'minimal' ? 'placeholder' : 'sprites';

    if (opts?.persist !== false) {
      saveGraphicsConfig(config);
    }
    if (config.floatingPopups === 'off') {
      this.worldRenderer?.clearActivePopups();
    }
    if (prevFpsCap !== config.fpsCap) {
      this.applyFpsCap(config.fpsCap);
    }

    const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const nextDpr = computeEffectiveDpr(config, deviceDpr);
    this.effectiveDpr = nextDpr;
    this.worldRenderer?.setTextResolution(nextDpr);
    this.floorReactions?.setTextResolution(nextDpr);
    if (Math.abs(nextDpr - prevDpr) > 1e-3) {
      const cam = this.cameras?.main;
      const savedCenterX = cam ? cam.scrollX + cam.width / 2 : 0;
      const savedCenterY = cam ? cam.scrollY + cam.height / 2 : 0;
      const savedCssZoom = cam ? cam.zoom / Math.max(0.5, prevDpr) : 1;
      this.onApplyResolutionCap?.(nextDpr);
      if (cam && this.hasManualCameraControl) {
        cam.setZoom(savedCssZoom * nextDpr);
        cam.setScroll(savedCenterX - cam.width / 2, savedCenterY - cam.height / 2);
        this.clampCameraScroll();
      } else if (cam) {
        this.recenterCamera(false);
      }
    }

    this.renderFrame();
    if (opts?.notify !== false) {
      this.onGraphicsConfigChange?.(config);
    }
  }

  private applyFpsCap(fpsCap: GraphicsConfig['fpsCap']): void {
    const loop = this.game?.loop as
      | (Phaser.Core.TimeStep & { _limitRate?: number; start?: (cb: Phaser.Types.Core.TimeStepCallback) => void; callback?: Phaser.Types.Core.TimeStepCallback })
      | undefined;
    if (!loop) return;
    const limit = fpsCap === 'auto' ? 0 : fpsCap;
    const wasLimited = Boolean(loop.hasFpsLimit);
    const prevLimit = loop.fpsLimit;
    const nextLimited = limit > 0;
    loop.fpsLimit = limit;
    loop.hasFpsLimit = nextLimited;
    loop._limitRate = nextLimited ? 1000 / limit : 0;
    if (loop.running && (wasLimited !== nextLimited || prevLimit !== limit)) {
      try {
        if (typeof loop.raf?.stop === 'function' && typeof loop.start === 'function' && typeof loop.callback === 'function') {
          loop.raf.stop();
          loop.start(loop.callback);
        }
      } catch {
        // Ignore loop restart failures on unsupported environments.
      }
    }
  }

  public getRenderDiagnostics(): RenderDiagnostics {
    return {
      fps: Math.round(this.game?.loop?.actualFps ?? 0),
      displayObjects: this.children?.length ?? 0,
      activeTweens: this.tweens ? this.tweens.tweens.length : 0,
      effectiveDpr: this.effectiveDpr,
    };
  }

  public triggerVisualLoadBurst(): { spawned: number; culled: number } {
    this.visualBurstTimerMs = 3500;
    if (!this.worldRenderer) return { spawned: 0, culled: 0 };
    const machines = this.simState.machines;
    const fallbackPos = {
      x: Math.floor(this.simState.grid.width / 2),
      y: Math.floor(this.simState.grid.height / 2),
    };
    const samples: readonly { text: string; kind: 'cash' | 'repair' | 'warn' | 'error' }[] = [
      { text: '+$40', kind: 'cash' },
      { text: '+15 XP', kind: 'repair' },
      { text: 'COMP: DRINK', kind: 'repair' },
      { text: 'COIN TEST OK', kind: 'repair' },
      { text: 'COIN TEST FAIL!', kind: 'error' },
      { text: 'JACKPOT! $1,250', kind: 'cash' },
      { text: 'GAMING FINE -$500', kind: 'error' },
    ];
    let spawned = 0;
    let culled = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const m = machines.length > 0 ? machines[i % machines.length] : null;
      const pos = m ? m.pos : fallbackPos;
      const sample = samples[i];
      const ok = this.worldRenderer.spawnDebugPopup(
        pos.x + ((i % 3) - 1) * 0.15,
        pos.y + (Math.floor(i / 3) - 1) * 0.15,
        sample.text,
        sample.kind,
        this.layout,
        this.graphicsConfig,
      );
      if (ok) spawned += 1;
      else culled += 1;
    }
    this.renderFrame();
    return { spawned, culled };
  }

  public spawnFloorBurst(gridX: number, gridY: number, kind: FloorBurstKind): void {
    this.floorReactions?.spawnFloorBurst(gridX, gridY, kind, this.layout, this.graphicsConfig);
  }

  public spawnMicroBark(entityId: string, text: string): void {
    const cssZoom = (this.cameras?.main?.zoom ?? this.effectiveDpr) / Math.max(0.5, this.effectiveDpr);
    this.floorReactions?.spawnMicroBark(entityId, text, this.simState, this.layout, this.graphicsConfig, cssZoom);
  }

  public triggerCabinetWobble(machineId: string): void {
    this.floorReactions?.triggerCabinetWobble(machineId, this.graphicsConfig);
  }

  public triggerStaffDispatchReaction(techId: string, targetPos: GridPos): void {
    this.floorReactions?.triggerStaffDispatch(techId, targetPos, this.graphicsConfig);
  }

  public getRenderMode(): 'sprites' | 'placeholder' { return this.renderMode; }
  public toggleRenderMode(): 'sprites' | 'placeholder' {
    const nextSpriteMode = this.graphicsConfig.spriteMode === 'sprites' ? 'minimal' : 'sprites';
    this.applyGraphicsConfig(updateGraphicsSetting(this.graphicsConfig, 'spriteMode', nextSpriteMode));
    return this.renderMode;
  }
  public getShowDepthGrid(): boolean { return this.showDepthGrid; }
  public toggleDepthGridOverlay(): boolean {
    this.showDepthGrid = !this.showDepthGrid;
    this.renderFrame();
    return this.showDepthGrid;
  }

  public preload(): void {
    this.load.on('loaderror', () => {
      // Optional drop-in atlas missing — procedural canvas fallback takes over seamlessly.
    });
    this.load.atlas(ATLAS_KEY, ATLAS_IMAGE_PATH, ATLAS_DATA_PATH);
  }

  public create(): void {
    const sprites = ensureFloorSprites(this);
    this.worldRenderer = new WorldRenderer(this, sprites);
    this.worldRenderer.setTextResolution(this.effectiveDpr);
    this.floorReactions = new FloorReactionsManager(this, this.effectiveDpr);
    this.prevFaultedIds = new Set(
      this.simState.machines.filter((m) => m.state === 'FAULTED').map((m) => m.id),
    );
    this.applyFpsCap(this.graphicsConfig.fpsCap);
    this.rebuildWorldLayout();
    this.recenterCamera(false);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize, this);

    this.cameraInput = new IsoCameraInput(this, {
      onTapStart: (sx, sy, isTouch) => this.handleTapStart(sx, sy, isTouch),
      onTap: (sx, sy, isTouch) => this.handleTap(sx, sy, isTouch),
      onRightClick: () => {
        if (this.isPlacementActive) {
          this.onTileClick?.({ x: -1, y: -1 });
          return;
        }
        if (this.selectedEntity !== null || this.selectedMachineId !== null) {
          this.clearSelection();
        }
      },
      onEscape: () => {
        if (this.isPlacementActive) {
          this.onTileClick?.({ x: -1, y: -1 });
        } else if (this.selectedMachineId !== null || this.selectedEntity !== null) {
          this.clearSelection();
        }
      },
      onPan: (dx, dy) => {
        this.pendingDownEntity = null;
        this.panByScreen(dx, dy);
      },
      onZoomAt: (factor, sx, sy) => {
        this.pendingDownEntity = null;
        this.zoomAtScreen(factor, sx, sy);
      },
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
    if (this.visualBurstTimerMs > 0) {
      this.visualBurstTimerMs = Math.max(0, this.visualBurstTimerMs - delta);
    }
    if (this.focusedTechTimerMs > 0) {
      this.focusedTechTimerMs = Math.max(0, this.focusedTechTimerMs - delta);
      if (this.focusedTechTimerMs === 0) this.focusedTechId = null;
    }
    this.playPendingEventSfx();
    this.detectFloorReactions();
    const cssZoom = (this.cameras?.main?.zoom ?? this.effectiveDpr) / Math.max(0.5, this.effectiveDpr);
    this.floorReactions?.update(delta, this.simState, this.layout, this.graphicsConfig, cssZoom);
    this.worldRenderer?.drainEvents(this.simState, this.layout, this.graphicsConfig);
    this.worldRenderer?.updatePopups(delta, this.graphicsConfig.reducedMotion);
    this.renderFrame();

    if (this.simState.speed > 0) {
      this.autoSaveAccumulatorMs += delta;
      if (this.autoSaveAccumulatorMs >= RENDER_CONFIG.autoSaveIntervalMs) {
        this.autoSaveAccumulatorMs %= RENDER_CONFIG.autoSaveIntervalMs;
        saveWorld(this.simState, undefined, this.variant);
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
    if (this.cameras?.main) {
      this.cameras.main.setViewport(0, 0, this.scale.width, this.scale.height);
    }
    const cssW = this.scale.width / Math.max(0.5, this.effectiveDpr);
    const cssH = this.scale.height / Math.max(0.5, this.effectiveDpr);
    const isLandscape = cssW >= cssH;
    const flipped = isLandscape !== this.lastViewportLandscape;
    const majorResize =
      Math.abs(cssW - this.lastViewportWidth) > 120 ||
      Math.abs(cssH - this.lastViewportHeight) > 120;
    this.lastViewportLandscape = isLandscape;
    this.lastViewportWidth = cssW;
    this.lastViewportHeight = cssH;
    if (flipped || majorResize || !this.hasManualCameraControl) this.recenterCamera(false);
    else this.clampCameraScroll();
    this.renderFrame();
  }

  private clearHover(): void {
    if (this.game?.canvas) this.game.canvas.style.cursor = '';
    if (this.hoveredTile !== null) {
      this.hoveredTile = null;
      this.renderFrame();
    }
    this.onHoverChange?.(null);
  }

  private setCanvasCursor(pointer: boolean): void {
    if (this.game?.canvas) this.game.canvas.style.cursor = pointer ? 'pointer' : '';
  }

  private handleHover(screenX: number, screenY: number, clientX: number, clientY: number): void {
    const worldPt = this.screenToWorld(screenX, screenY);
    const zoom = (this.cameras?.main?.zoom ?? this.effectiveDpr) / Math.max(0.5, this.effectiveDpr);
    const { width, height } = this.simState.grid;
    const rawTile = isoToGrid(worldPt.x, worldPt.y, this.layout);
    const validTile =
      rawTile.x >= 0 && rawTile.x < width && rawTile.y >= 0 && rawTile.y < height ? rawTile : null;

    if (this.isPlacementActive) {
      let snapTile = validTile;
      if (this.placementPreview?.mode === 'move_machine' && this.placementPreview.sourceMachineId) {
        const hitCab = this.pickCabinetAtWorld(worldPt.x, worldPt.y);
        if (hitCab && hitCab.id === this.placementPreview.sourceMachineId) {
          snapTile = { x: hitCab.pos.x, y: hitCab.pos.y };
        }
      }
      this.hoveredTile = snapTile;
      this.setCanvasCursor(snapTile !== null);
      this.onHoverChange?.(null);
      this.renderFrame();
      return;
    }

    // 1–3. Moving entities (Tech -> Gaming Inspector -> Guest)
    const movingHit = pickMovingEntityAtWorld(this.simState, this.layout, worldPt.x, worldPt.y, zoom, false);
    if (movingHit?.kind === 'tech') {
      const hitTech = this.simState.techs.find((t) => t.id === movingHit.id);
      if (hitTech) {
        this.hoveredTile = { x: Math.round(hitTech.pos.x), y: Math.round(hitTech.pos.y) };
        this.setCanvasCursor(true);
        this.onHoverChange?.({
          title: `${getStaffFullName(hitTech)} (${getStaffRoleBadge(hitTech)})`,
          detail: `${hitTech.state.replaceAll('_', ' ')} · ${Math.round(hitTech.stamina)}% stamina`,
          clientX,
          clientY,
        });
        return;
      }
    }
    if (movingHit?.kind === 'inspector') {
      const insp = this.simState.inspector;
      if (insp.status === 'ON_SITE' && insp.x !== undefined && insp.y !== undefined) {
        this.hoveredTile = { x: Math.round(insp.x), y: Math.round(insp.y) };
        this.setCanvasCursor(true);
        this.onHoverChange?.({
          title: 'Gaming Inspector',
          detail: `ON-SITE · ${Math.ceil(insp.onSiteRemainingSec)}s left`,
          clientX,
          clientY,
        });
        return;
      }
    }
    if (movingHit?.kind === 'patron') {
      const hitPatron = this.simState.patrons.find((p) => p.id === movingHit.id);
      if (hitPatron) {
        this.hoveredTile = { x: Math.round(hitPatron.x), y: Math.round(hitPatron.y) };
        const stateLabel = hitPatron.state.replaceAll('_', ' ');
        const tierLabel = PATRON_TIER_CONFIG[getPatronTier(hitPatron)].label;
        const mood = Math.round(getPatronHappiness(hitPatron));
        this.setCanvasCursor(true);
        this.onHoverChange?.({
          title: hitPatron.isTracked
            ? `${getPatronDisplayName(hitPatron)} (${tierLabel} Member)`
            : getPatronTier(hitPatron) === 'bronze'
              ? getPatronDisplayName(hitPatron)
              : `${getPatronDisplayName(hitPatron)} (Non-Member)`,
          detail: hitPatron.targetMachineId
            ? `Mood ${mood}% · ${stateLabel} · ${hitPatron.targetMachineId.toUpperCase()}`
            : `Mood ${mood}% · ${stateLabel}`,
          clientX,
          clientY,
        });
        return;
      }
    }

    // Contextual hint when a staff member is selected
    const selTechId = !this.isPlacementActive && this.selectedEntity?.kind === 'tech'
      ? this.selectedEntity.id
      : null;
    const selectedTech = selTechId !== null
      ? this.simState.techs.find((t) => t.id === selTechId && !t.suspended)
      : undefined;
    if (selectedTech && validTile) {
      const tile = this.simState.grid.tiles[validTile.y]?.[validTile.x];
      const cabAtHover = this.pickCabinetAtWorld(worldPt.x, worldPt.y);
      if (cabAtHover) {
        const isActionable =
          !isSupportRole(selectedTech.role) &&
          ((cabAtHover.state === 'JACKPOT_LOCKUP' && !cabAtHover.needsPayout && selectedTech.role !== 'bench_tech') ||
            (Boolean(cabAtHover.needsCoinTest) && selectedTech.role !== 'attendant') ||
            ((cabAtHover.activeFaultId !== null || cabAtHover.state === 'PARTS_DONOR') && cabAtHover.state !== 'REBOOTING'));
        if (isActionable) {
          this.hoveredTile = { x: cabAtHover.pos.x, y: cabAtHover.pos.y };
          this.setCanvasCursor(true);
          this.onHoverChange?.({
            title: `Click: Assign ${selectedTech.name} → ${getCabinetDisplayName(cabAtHover)}`,
            detail: `${cabAtHover.id.toUpperCase()} · ${cabAtHover.state.replaceAll('_', ' ')}`,
            clientX,
            clientY,
          });
          return;
        }
      } else if (tile?.type === 'break_room') {
        this.hoveredTile = validTile;
        this.setCanvasCursor(true);
        this.onHoverChange?.({
          title: `Click: Send ${selectedTech.name} on break`,
          detail: 'Break room',
          clientX,
          clientY,
        });
        return;
      } else if (tile?.type === 'parts_cage' && selectedTech.role === 'bench_tech') {
        this.hoveredTile = validTile;
        this.setCanvasCursor(true);
        this.onHoverChange?.({
          title: `Click: Send ${selectedTech.name} to Parts Cage`,
          detail: 'Core Bin refurbishment',
          clientX,
          clientY,
        });
        return;
      } else if (tile?.type === 'floor' || tile?.type === 'entrance') {
        this.hoveredTile = validTile;
        this.setCanvasCursor(true);
        this.onHoverChange?.({
          title: `Click: Move ${selectedTech.name} here`,
          detail: `Tile (${validTile.x}, ${validTile.y})`,
          clientX,
          clientY,
        });
        return;
      }
    }

    // 4. Cabinet (respects symptom-first tilt masking)
    const cab = this.pickCabinetAtWorld(worldPt.x, worldPt.y);
    if (cab) {
      this.hoveredTile = { x: cab.pos.x, y: cab.pos.y };
      this.setCanvasCursor(true);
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
          : `Unidentified Tilt — ${getSymptomTextForMachine(cab)}`;
      } else if (cab.state === 'OUT_OF_SERVICE') {
        const reason = cab.oosReason ?? 'MANUAL';
        detail = cab.oosDetail ? `OOS (${reason}): ${cab.oosDetail}` : `OOS (${reason})`;
      }
      this.onHoverChange?.({
        title: `${getCabinetDisplayName(cab)} (${cab.id.toUpperCase()}) · ${cab.state.replaceAll('_', ' ')}`,
        detail: `${getCabinetBadgeText(cab)} · Facing ${cab.facing ?? 'S'} · ${detail}`,
        clientX,
        clientY,
      });
      return;
    }

    // 5. Parts Cage & Casino Room hover tooltips
    const hitCage = this.pickPartsCageAtWorld(worldPt.x, worldPt.y);
    if (hitCage) {
      let totalGood = 0;
      let totalBroken = 0;
      for (const p of PART_TYPES) {
        const s = this.simState.partsInventory[p];
        totalGood += s.good;
        totalBroken += s.broken;
      }
      this.hoveredTile = hitCage;
      this.setCanvasCursor(true);
      this.onHoverChange?.({
        title: `Parts Cage (${hitCage.x}, ${hitCage.y})`,
        detail: `${totalGood} good · ${totalBroken} cores · Click to move or stash`,
        clientX,
        clientY,
      });
      return;
    }

    if (validTile) {
      const hitRoom = findRoomAtTile(this.simState, validTile);
      if (hitRoom) {
        const def = CASINO_ROOM_DEFS[hitRoom.id];
        const facing = getRoomFacing(hitRoom, this.simState.grid.width, this.simState.grid.height);
        const statusText = def.staffRole === null
          ? 'Open'
          : isRoomStaffed(this.simState, hitRoom.id)
            ? `Staffed (${countRoomStaff(this.simState, hitRoom.id)})`
            : 'Unstaffed';
        this.hoveredTile = validTile;
        this.setCanvasCursor(true);
        this.onHoverChange?.({
          title: `${def.label} (${hitRoom.width}×${hitRoom.height})`,
          detail: `${statusText} · Door ${facing} · Click to move, resize, or edit`,
          clientX,
          clientY,
        });
        return;
      }
    }

    this.setCanvasCursor(false);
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

  private pickPartsCageAtWorld(worldX: number, worldY: number): GridPos | null {
    const { halfW, halfH, scale, verticalScale, projection } = this.layout;
    const isTopDown = projection === 'topdown';
    const cageH = TILE_W * scale * RENDER_CONFIG.partsCageHeightRatio * verticalScale;
    let best: { x: number; y: number; depth: number } | null = null;
    for (let y = 0; y < this.simState.grid.height; y += 1) {
      for (let x = 0; x < this.simState.grid.width; x += 1) {
        if (this.simState.grid.tiles[y][x].type !== 'parts_cage') continue;
        const { sx, sy } = gridToIso(x, y, this.layout);
        const hit = isTopDown
          ? Math.abs(worldX - sx) <= halfW * 0.9 && Math.abs(worldY - sy) <= halfH * 0.9
          : Math.abs(worldX - sx) <= halfW * 0.85 && worldY >= sy - cageH - halfH * 0.82 && worldY <= sy + halfH * 0.82;
        if (!hit) continue;
        const depth = getIsoDepth(x, y, this.layout).depth;
        if (!best || depth >= best.depth) best = { x, y, depth };
      }
    }
    return best ? { x: best.x, y: best.y } : null;
  }

  private selectEntity(ref: SelectedEntityRef): void {
    this.selectedMachineId = null;
    this.selectedEntity = ref;
    this.emitSelectedMachine();
    this.emitSelectedEntity();
    this.renderFrame();
  }

  private handleTapStart(screenX: number, screenY: number, isTouch: boolean): void {
    if (this.isPlacementActive) {
      this.pendingDownEntity = null;
      return;
    }
    const worldPt = this.screenToWorld(screenX, screenY);
    const zoom = (this.cameras?.main?.zoom ?? this.effectiveDpr) / Math.max(0.5, this.effectiveDpr);
    this.pendingDownEntity = pickMovingEntityAtWorld(this.simState, this.layout, worldPt.x, worldPt.y, zoom, isTouch);
  }

  private isEntityStillPresent(ref: SelectedEntityRef): boolean {
    if (ref.kind === 'tech') return this.simState.techs.some((t) => t.id === ref.id);
    if (ref.kind === 'patron') return this.simState.patrons.some((p) => p.id === ref.id);
    if (ref.kind === 'inspector') return this.simState.inspector.status === 'ON_SITE';
    return false;
  }

  private handleTap(screenX: number, screenY: number, isTouch = false): void {
    const downCandidate = this.pendingDownEntity;
    this.pendingDownEntity = null;
    const worldPt = this.screenToWorld(screenX, screenY);
    if (this.isPlacementActive) {
      if (this.placementPreview?.mode === 'move_machine' && this.placementPreview.sourceMachineId) {
        const hitCab = this.pickCabinetAtWorld(worldPt.x, worldPt.y);
        if (hitCab && hitCab.id === this.placementPreview.sourceMachineId) {
          this.onTileClick?.({ x: hitCab.pos.x, y: hitCab.pos.y });
          return;
        }
      }
      const gridPos = isoToGrid(worldPt.x, worldPt.y, this.layout);
      const { width, height } = this.simState.grid;
      if (gridPos.x >= 0 && gridPos.x < width && gridPos.y >= 0 && gridPos.y < height) this.onTileClick?.(gridPos);
      return;
    }

    // 0. Thought-bubble quick-pick
    const bubbleHit = this.floorReactions?.pickBubbleAtWorld(worldPt.x, worldPt.y);
    if (bubbleHit) {
      this.selectEntity(bubbleHit);
      return;
    }

    // 1–3. Moving entities (Tech -> Gaming Inspector -> Guest), with pointerdown capture fallback
    const zoom = (this.cameras?.main?.zoom ?? this.effectiveDpr) / Math.max(0.5, this.effectiveDpr);
    const movingHit = pickMovingEntityAtWorld(this.simState, this.layout, worldPt.x, worldPt.y, zoom, isTouch);
    if (movingHit) {
      this.selectEntity(movingHit);
      return;
    }
    if (downCandidate && this.isEntityStillPresent(downCandidate)) {
      this.selectEntity(downCandidate);
      return;
    }

    // 4. Contextual command when a staff member is already selected
    const hitCage = this.pickPartsCageAtWorld(worldPt.x, worldPt.y);
    const hitCabinet = this.pickCabinetAtWorld(worldPt.x, worldPt.y);
    if (this.selectedEntity?.kind === 'tech' && this.onStaffContextCommand) {
      const gridPos = isoToGrid(worldPt.x, worldPt.y, this.layout);
      const { width, height } = this.simState.grid;
      const inBounds = gridPos.x >= 0 && gridPos.x < width && gridPos.y >= 0 && gridPos.y < height;
      const targetPos = hitCabinet ? hitCabinet.pos : hitCage ? hitCage : inBounds ? gridPos : null;
      if (targetPos) {
        const res = this.onStaffContextCommand(this.selectedEntity.id, targetPos);
        if (res.ok || res.reason === 'failed') {
          this.renderFrame();
          return;
        }
      }
    }

    // 5. Parts Cages & Slot Cabinets (prefer closer depth when overlapping)
    if (hitCage && hitCabinet) {
      const cageDepth = getIsoDepth(hitCage.x, hitCage.y, this.layout).depth;
      const cabDepth = getIsoDepth(hitCabinet.pos.x, hitCabinet.pos.y, this.layout).depth;
      if (cageDepth > cabDepth) {
        this.selectEntity({ kind: 'cage', x: hitCage.x, y: hitCage.y });
      } else {
        this.selectedEntity = null;
        this.emitSelectedEntity();
        this.selectedMachineId = hitCabinet.id;
        this.emitSelectedMachine();
        this.renderFrame();
      }
      return;
    }
    if (hitCage) {
      this.selectEntity({ kind: 'cage', x: hitCage.x, y: hitCage.y });
      return;
    }
    if (hitCabinet !== null) {
      const isTilted =
        hitCabinet.activeFaultId !== null &&
        (hitCabinet.state === 'FAULTED' ||
          hitCabinet.state === 'DIAGNOSING' ||
          hitCabinet.state === 'AWAITING_PART' ||
          hitCabinet.state === 'AWAITING_INSPECTOR');
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (
        isArcadeState(this.simState) &&
        isTilted &&
        this.lastCabTapId === hitCabinet.id &&
        nowMs - this.lastCabTapMs <= 340
      ) {
        this.lastCabTapId = null;
        this.lastCabTapMs = 0;
        this.onQuickFixMachine?.(hitCabinet.id);
      } else {
        this.lastCabTapId = hitCabinet.id;
        this.lastCabTapMs = nowMs;
      }
      this.selectedEntity = null;
      this.emitSelectedEntity();
      this.selectedMachineId = hitCabinet.id;
      this.emitSelectedMachine();
      this.renderFrame();
      return;
    }

    const gridPos = isoToGrid(worldPt.x, worldPt.y, this.layout);
    const { width, height } = this.simState.grid;
    if (gridPos.x < 0 || gridPos.x >= width || gridPos.y < 0 || gridPos.y >= height) {
      if (this.selectedMachineId !== null || this.selectedEntity !== null) this.clearSelection();
      return;
    }
    const tile = this.simState.grid.tiles[gridPos.y]?.[gridPos.x];
    if (tile?.type === 'parts_cage') {
      this.selectEntity({ kind: 'cage', x: gridPos.x, y: gridPos.y });
      return;
    }
    if (tile?.type === 'cabinet' && tile.entityId !== null) {
      this.selectedEntity = null;
      this.emitSelectedEntity();
      this.selectedMachineId = tile.entityId;
      this.emitSelectedMachine();
      this.renderFrame();
    } else {
      const hitRoom = findRoomAtTile(this.simState, gridPos);
      if (hitRoom) {
        this.selectEntity({ kind: 'room', id: hitRoom.id });
        return;
      }
      if (this.selectedMachineId !== null || this.selectedEntity !== null) {
        this.clearSelection();
      }
    }
    this.onTileClick?.(gridPos);
  }

  private handleShutdown(): void {
    this.stopCameraTween();
    this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.cameraInput?.destroy();
    this.floorReactions?.destroy();
    this.floorReactions = undefined;
    this.worldRenderer?.clearPooledLabels();
  }

  private detectFloorReactions(): void {
    // Play PA chime on newly arrived high-priority announcement
    const pa = this.simState.paState?.current;
    if (pa) {
      const paKey = `${pa.id}@${pa.expiresAt}`;
      if (paKey !== this.lastSeenPaKey) {
        this.lastSeenPaKey = paKey;
        if (pa.priority === 'high' && getAudioPrefs().paEnabled) {
          playSfx('pa_chime');
        }
      }
    }

    // Wobble newly faulted cabinets
    const curFaulted = new Set<string>();
    for (const m of this.simState.machines) {
      if (m.state === 'FAULTED') {
        curFaulted.add(m.id);
        if (!this.prevFaultedIds.has(m.id)) {
          this.triggerCabinetWobble(m.id);
          if (m.patronId && Math.random() < 0.35) {
            this.spawnMicroBark(m.patronId, pickMicroBark('tilt'));
          }
        }
      }
    }
    this.prevFaultedIds = curFaulted;

    // Trigger particle bursts & occasional barks from newly emitted events
    for (const ev of this.simState.events) {
      const upper = ev.text.toUpperCase();
      if (upper.includes('PART FRIED') || upper.includes('FLEX DAMAGED') || upper.includes('POWER FLICKER')) {
        this.spawnFloorBurst(ev.x, ev.y, 'spark_zap');
        const nearCab = this.simState.machines.find((m) => m.pos.x === Math.round(ev.x) && m.pos.y === Math.round(ev.y));
        if (nearCab) this.triggerCabinetWobble(nearCab.id);
      } else if (upper === 'FIXED' || upper === 'COIN TEST OK') {
        this.spawnFloorBurst(ev.x, ev.y, 'fix_pop');
        if (upper === 'FIXED' && Math.random() < 0.25) {
          const nearCab = this.simState.machines.find((m) => m.pos.x === Math.round(ev.x) && m.pos.y === Math.round(ev.y));
          if (nearCab) this.spawnMicroBark(nearCab.id, pickMicroBark('clutch'));
        }
      } else if (ev.kind === 'cash' && /^\+\$[\d,]+!$/.test(upper)) {
        const amount = Number(upper.replace(/[^0-9]/g, ''));
        if (amount >= 1200) {
          this.spawnFloorBurst(ev.x, ev.y, 'jackpot_fanfare');
          const nearCab = this.simState.machines.find((m) => m.pos.x === Math.round(ev.x) && m.pos.y === Math.round(ev.y));
          if (nearCab?.patronId) this.spawnMicroBark(nearCab.patronId, pickMicroBark('jackpot'));
        }
      } else if (upper.includes('CLUTCH SAVE')) {
        playSfx('clutch_save');
        this.spawnFloorBurst(ev.x, ev.y, 'fix_pop');
        const nearCab = this.simState.machines.find((m) => m.pos.x === Math.round(ev.x) && m.pos.y === Math.round(ev.y));
        if (nearCab) this.spawnMicroBark(nearCab.id, pickMicroBark('clutch'));
      } else if (upper.includes('QUICK CYCLE OK')) {
        const nearCab = this.simState.machines.find((m) => m.pos.x === Math.round(ev.x) && m.pos.y === Math.round(ev.y));
        if (nearCab) this.spawnMicroBark(nearCab.id, pickMicroBark('shady'));
      } else if (upper.includes('QUICK CYCLE BACKFIRE')) {
        playSfx('spark_zap');
        this.spawnFloorBurst(ev.x, ev.y, 'spark_zap');
        const nearCab = this.simState.machines.find((m) => m.pos.x === Math.round(ev.x) && m.pos.y === Math.round(ev.y));
        if (nearCab) this.triggerCabinetWobble(nearCab.id);
      } else if (upper.includes('COIN TEST FAIL')) {
        this.spawnFloorBurst(ev.x, ev.y, 'spark_zap');
      }
    }
  }

  private playPendingEventSfx(): void {
    const events = this.simState.events;
    const limit = Math.min(events.length, 2);
    for (let i = 0; i < limit; i += 1) {
      playEventSfx(events[i].kind, events[i].text);
    }
  }

  private renderFrame(): void {
    const cssZoom = (this.cameras?.main?.zoom ?? this.effectiveDpr) / Math.max(0.5, this.effectiveDpr);
    this.worldRenderer?.render(this.simState, {
      layout: this.layout,
      viewMode: this.viewMode,
      renderMode: this.renderMode,
      graphics: this.graphicsConfig,
      visualBurstActive: this.visualBurstTimerMs > 0,
      showDepthGrid: this.showDepthGrid,
      cameraZoom: cssZoom,
      selectedMachineId: this.selectedMachineId,
      selectedEntity: this.selectedEntity,
      hoveredTile: this.hoveredTile,
      placementPreview: this.placementPreview,
      focusedTechId: this.focusedTechId,
      elapsedMs: this.flashElapsedMs,
      wobbleOffsets: this.floorReactions?.getCabinetWobbleOffsets(),
      staffHops: this.floorReactions?.getStaffHopOffsets(),
    });
  }

  private emitSelectedMachine(): void {
    if (!this.onSelectMachine) return;
    const machine = this.selectedMachineId !== null ? this.simState.machines.find((m) => m.id === this.selectedMachineId) : undefined;
    if (!machine) { this.selectedMachineId = null; this.onSelectMachine(null); this.onQuickChipChange?.(null); return; }
    const fault = machine.activeFaultId !== null ? FAULTS_BY_ID[machine.activeFaultId] : null;
    const ticket = this.simState.tickets.find((t) => t.machineId === machine.id && t.status !== 'RESOLVED') ?? null;
    const rawTechId =
      machine.diagnosticSession?.techId ??
      ticket?.escalatedByTechId ??
      ticket?.assignedTechId ??
      machine.assignedTechId;
    const resolvedTech =
      (rawTechId !== null ? this.simState.techs.find((t) => t.id === rawTechId) : undefined) ??
      this.simState.techs.find((t) => t.role !== 'bench_tech' && !isSupportRole(t.role)) ??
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
      .filter((t) => t.role !== 'bench_tech' && !isSupportRole(t.role))
      .map((t) => ({ id: t.id, name: t.name, role: t.role, state: t.state }));
    const dismissCheck = canDismissInspectorEarly(this.simState);
    this.onSelectMachine({
      machine, fault, ticket, inspector: this.simState.inspector,
      assignedTechId, assignedTechName, assignedTechMasteryPct,
      partsInventory: this.simState.partsInventory, eligibleDonorIds, dispatchableStaff,
      strictCoinTestActive: isPolicyEffective(this.simState, 'strictCoinTest'),
      gamingMood: getGamingMood(this.simState),
      waitingForGaming: countWaitingForGaming(this.simState),
      canDismissGaming: dismissCheck.ok,
      ...(dismissCheck.reason ? { dismissGamingReason: dismissCheck.reason } : {}),
      hasEligibleAuditorOnShift: hasEligibleAuditorOnShift(this.simState),
      debugRevealHiddenCause: Boolean(this.simState.debugRevealHiddenCause),
    });
    this.onQuickChipChange?.(this.getQuickChipAnchor());
  }

  private emitSelectedEntity(): void {
    if (!this.onSelectEntity) return;
    const ref = this.selectedEntity;
    if (ref === null) {
      this.onSelectEntity(null);
      return;
    }

    if (ref.kind === 'tech') {
      const tech = this.simState.techs.find((t) => t.id === ref.id);
      if (!tech) { this.selectedEntity = null; this.onSelectEntity(null); return; }
      const partner = tech.pairedWithTechId
        ? this.simState.techs.find((t) => t.id === tech.pairedWithTechId)
        : undefined;
      const discLevel: DisciplineLevel = tech.disciplineLevel ?? 0;
      const eligibleMentors = this.simState.techs
        .filter((t) => t.id !== tech.id && isMentorEligible(t))
        .map((t) => ({ id: t.id, fullName: getStaffFullName(t), roleBadge: getStaffRoleBadge(t) }));
      const ticket = tech.assignedTicketId !== null
        ? this.simState.tickets.find((t) => t.id === tech.assignedTicketId)
        : undefined;
      this.onSelectEntity({
        kind: 'tech',
        id: tech.id,
        name: tech.name,
        fullName: getStaffFullName(tech),
        initials: getStaffInitials(tech),
        role: tech.role,
        roleBadge: getStaffRoleBadge(tech),
        roleLabel: getStaffRoleLabel(tech),
        promotedFromWithin: Boolean(tech.promotedFromWithin),
        promotion: getPromotionEligibility(tech),
        ...(partner ? { pairedWithTechId: partner.id, pairedWithName: getStaffFullName(partner) } : {}),
        shadowRequiredRemaining: tech.shadowRequiredRemaining ?? 0,
        disciplineLevel: discLevel,
        disciplineLabel: DISCIPLINE_LABELS[discLevel],
        disciplineCount: tech.disciplineHistory?.length ?? 0,
        suspended: Boolean(tech.suspended),
        ...(tech.suspendedReason ? { suspendedReason: tech.suspendedReason } : {}),
        assignedShift: getStaffAssignedShift(tech),
        clockedOut: Boolean(tech.clockedOut),
        eligibleMentors,
        taskPriorities: getEffectiveTaskPriorities(tech),
        maxPrioritySlots: getMaxPrioritySlots(this.simState),
        state: tech.state,
        stamina: tech.stamina,
        carriedPart: tech.carriedPart,
        ...(tech.override ? { override: { ...tech.override } } : {}),
        currentMachineId: ticket?.machineId ?? (tech.floorJob?.machineId || null),
        floorJobKind: tech.floorJob?.kind ?? null,
        actionRemainingSec: tech.actionRemainingSec,
        actionTotalSec: tech.actionTotalSec ?? 0,
        tipBoostTimer: tech.tipBoostTimer ?? 0,
        knownFaults: { ...tech.knownFaults },
        activityLog: tech.activityLog ?? [],
      });
      return;
    }

    if (ref.kind === 'patron') {
      const patron = this.simState.patrons.find((p) => p.id === ref.id);
      if (!patron) { this.selectedEntity = null; this.onSelectEntity(null); return; }
      const tier = getPatronTier(patron);
      const tierDef = PATRON_TIER_CONFIG[tier];
      const drinkChk = canIssueComp(this.simState, patron, 'drink');
      const freePlayChk = canIssueComp(this.simState, patron, 'free_play');
      const mealChk = canIssueComp(this.simState, patron, 'meal');
      this.onSelectEntity({
        kind: 'patron',
        id: patron.id,
        state: patron.state,
        tier,
        tierLabel: tierDef.label,
        tierShort: tierDef.shortLabel,
        happiness: getPatronHappiness(patron),
        isTracked: Boolean(patron.isTracked),
        displayName: getPatronDisplayName(patron),
        trackedCoinIn: patron.trackedCoinIn ?? 0,
        trackedNetWin: patron.trackedNetWin ?? 0,
        compEligibility: {
          drink: { ok: drinkChk.ok, cost: COMP_CONFIG.drink.cost, ...(drinkChk.reason ? { reason: drinkChk.reason } : {}) },
          free_play: { ok: freePlayChk.ok, cost: COMP_CONFIG.free_play.cost, ...(freePlayChk.reason ? { reason: freePlayChk.reason } : {}) },
          meal: { ok: mealChk.ok, cost: COMP_CONFIG.meal.cost, ...(mealChk.reason ? { reason: mealChk.reason } : {}) },
        },
        patience: patron.patience,
        seatedMachineId: patron.targetMachineId,
        sessionRemainingSec: patron.sessionRemainingSec,
        activityLog: patron.activityLog ?? [],
      });
      return;
    }

    if (ref.kind === 'inspector') {
      const insp = this.simState.inspector;
      if (insp.status === 'IDLE') { this.selectedEntity = null; this.onSelectEntity(null); return; }
      const currentMachine = this.simState.machines.find(
        (m) =>
          (m.state === 'REPAIRING' && m.activeFaultId !== null && Boolean(FAULTS_BY_ID[m.activeFaultId].requiresGamingBoard)) ||
          m.state === 'AWAITING_INSPECTOR',
      );
      const dismissCheck = canDismissInspectorEarly(this.simState);
      this.onSelectEntity({
        kind: 'inspector',
        status: insp.status,
        etaSec: insp.etaSec,
        totalEtaSec: insp.totalEtaSec ?? (insp.visitType === 'EMERGENCY' ? COMPLIANCE_TUNING.emergencyEtaSec : COMPLIANCE_TUNING.standardEtaSec),
        onSiteRemainingSec: insp.onSiteRemainingSec,
        onSiteTotalSec: insp.onSiteTotalSec ?? COMPLIANCE_TUNING.onSiteVisitSec,
        visitType: insp.visitType,
        currentMachineId: currentMachine?.id ?? null,
        canDismissEarly: dismissCheck.ok,
        ...(dismissCheck.reason ? { dismissBlockedReason: dismissCheck.reason } : {}),
      });
      return;
    }

    if (ref.kind === 'room') {
      const room = getRoom(this.simState, ref.id);
      if (!room) {
        this.selectedEntity = null;
        this.onSelectEntity(null);
        return;
      }
      const def = CASINO_ROOM_DEFS[room.id];
      const staffCount = countRoomStaff(this.simState, room.id);
      const freeEdits = Boolean(this.simState.debugFreeRoomEdits);
      const roleLabels: Partial<Record<StaffRole, string>> = {
        cage_cashier: 'Cage Cashier',
        cocktail_server: 'Cocktail Server',
        club_host: 'Club Host',
      };
      this.onSelectEntity({
        kind: 'room',
        id: room.id,
        label: def.label,
        x: room.x,
        y: room.y,
        width: room.width,
        height: room.height,
        minWidth: def.minWidth,
        minHeight: def.minHeight,
        tileCost: def.tileCost,
        facing: getRoomFacing(room, this.simState.grid.width, this.simState.grid.height),
        doorTile: getRoomDoorTile(room, this.simState.grid.width, this.simState.grid.height),
        staffed: isRoomStaffed(this.simState, room.id),
        staffCount,
        requiresStaff: def.staffRole !== null,
        staffRoleLabel: def.staffRole ? (roleLabels[def.staffRole] ?? def.staffRole) : null,
        summary: def.summary,
        expandWCost: freeEdits ? 0 : getRoomExpansionCost(room, room.width + 1, room.height),
        expandHCost: freeEdits ? 0 : getRoomExpansionCost(room, room.width, room.height + 1),
        canShrinkW:
          (room.width - 1 >= def.minWidth && room.height >= def.minHeight) ||
          (room.width - 1 >= def.minHeight && room.height >= def.minWidth),
        canShrinkH:
          (room.width >= def.minWidth && room.height - 1 >= def.minHeight) ||
          (room.width >= def.minHeight && room.height - 1 >= def.minWidth),
        refundAmount: Math.round(getRoomTileCost(room.id, room.width, room.height) * ROOM_BLUEPRINT_REFUND_RATIO),
      });
      return;
    }

    // Parts Cage
    const tile = this.simState.grid.tiles[ref.y]?.[ref.x];
    if (!tile || tile.type !== 'parts_cage') {
      this.selectedEntity = null;
      this.onSelectEntity(null);
      return;
    }
    let totalGood = 0;
    let totalBroken = 0;
    let outCount = 0;
    for (const p of PART_TYPES) {
      const s = this.simState.partsInventory[p];
      totalGood += s.good;
      totalBroken += s.broken;
      if (s.good <= 0) outCount += 1;
    }
    this.onSelectEntity({
      kind: 'cage',
      x: ref.x,
      y: ref.y,
      totalGood,
      totalBroken,
      outCount,
      activeOrderCount: this.simState.partOrders.length,
      cageCountOnFloor: countPartsCages(this.simState.grid),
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
    if (this.selectedEntity !== null) this.emitSelectedEntity();
    this.onQuickChipChange?.(this.getQuickChipAnchor());
  }
}
