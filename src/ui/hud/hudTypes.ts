import type { AudioPrefs, RadioRogerBeep } from '../../audio/sfx';
import type { EntityInspectionSnapshot } from '../../render/GameScene';
import type { GraphicsConfig, NamedGraphicsPreset, RenderDiagnostics } from '../../render/graphicsSettings';
import type { ProjectionMode } from '../../render/iso';
import type { ViewMode } from '../../render/isoDraw';
import type { DebugSnapshot } from '../../sim/debug';
import type { DeepActionResult, DeepCompleteResult } from '../../sim/deepDiagnostics';
import type { DiagnosticActionResult, DiagnosticRepairResult } from '../../sim/diagnostics';
import type { OpsKpiSummary } from '../../sim/metrics';
import type { PolicyBandwidthSnapshot } from '../../sim/policyConfig';
import type {
  ActivityLogEntry,
  AuditReportEntry,
  CabinetFacing,
  CabinetModelId,
  CabinetType,
  CasinoRoomId,
  CompKind,
  DenomValue,
  DiagnosticSession,
  DisciplineEntry,
  FaultId,
  FloorPolicies,
  GameVariant,
  GridPos,
  InspectorVisitType,
  MachineAuditMode,
  MetricsSnapshot,
  OosReason,
  PartOrder,
  PartStock,
  PartType,
  PolicyKey,
  ShiftRecapEntry,
  SimSpeed,
  SimState,
  StaffRole,
  StaffShiftAssignment,
  SupervisorFlagTag,
  TaskCategory,
  Ticket,
} from '../../sim/types';
import type { FireStaffResult, MachineAnalyticsSnapshot, RoomSnapshot, StaffSnapshot, WorldStatsSnapshot } from '../../sim/world';
import type { DebugPanelCallbacks } from '../debugPanel';
import type { CabinetInspectorData } from '../inspector';
import type { PartsRestockSnapshot } from '../partsPanel';
import type { CanvasHoverInfo } from '../tooltip';

export type PlacementMode =
  | 'cabinet'
  | 'parts_cage'
  | 'deploy_stored'
  | 'move_machine'
  | 'move_cage'
  | 'place_stored_cage'
  | 'place_room'
  | 'move_room'
  | 'set_room_door'
  | null;

export interface HudCallbacks {
  onSetSpeed: (speed: SimSpeed) => void;
  onPlacementModeChange: (mode: PlacementMode) => void;
  onPlacementModelChange?: (modelId: CabinetModelId) => void;
  onPlacementCabinetTypeChange?: (cabinetType: CabinetType) => void;
  onPlacementDenomChange?: (denom: DenomValue) => void;
  onPlacementFacingChange?: (facing: CabinetFacing) => void;
  onRotateCabinet?: (machineId: string) => void;
  onRotateSelectedCabinet?: () => void;
  onSetParHold?: (machineId: string, pct: number) => boolean;
  onSetDenom?: (machineId: string, denom: DenomValue) => boolean;
  onConvertTheme?: (
    machineId: string,
    targetThemeId: string,
  ) => { ok: boolean; reason?: string; costPaid?: number; usedOwnedLicense?: boolean };
  onHireTech: (name: string, role: StaffRole) => boolean;
  onFireTech?: (techId: string) => boolean | FireStaffResult;
  onSendToRest?: (techId: string) => boolean;
  onCancelOverride?: (techId: string) => boolean;
  onRecallTech?: (techId: string) => boolean;
  onPromoteStaff?: (techId: string, targetRole?: 'lead' | 'bench') => boolean;
  onSuspendStaff?: (techId: string) => boolean;
  onReinstateStaff?: (techId: string) => boolean;
  onPairTechs?: (traineeId: string, mentorId: string) => boolean;
  onUnpairTech?: (techId: string) => void;
  onClearDiscipline?: (techId: string) => boolean;
  onMoveTaskPriority?: (techId: string, category: TaskCategory, direction: 'up' | 'down') => void;
  onToggleTaskPriority?: (techId: string, category: TaskCategory) => void;
  onSetStaffShift?: (techId: string, shift: StaffShiftAssignment) => void;
  onToggleStaffLogTag?: (staffId: string, entryId: string, tag: SupervisorFlagTag) => void;
  onAddStaffNote?: (staffId: string, summary: string, tags: readonly SupervisorFlagTag[]) => void;
  onToggleAutoRestock?: (enabled: boolean) => void;
  onSetPartParLevel?: (partType: PartType, par: number) => void;
  onSetFloorPolicy?: <K extends PolicyKey>(key: K, value: FloorPolicies[K]) => void;
  onRunInternalAudit?: () => boolean;
  onSweepCoinTests?: () => number;
  onRunCoinTest?: (machineId: string) => boolean;
  onForceReopen?: (machineId: string) => boolean;
  onRequestMachineAudit?: (
    machineId: string,
    mode: MachineAuditMode,
    forceClearSeat?: boolean,
    deferUntilGuestLeaves?: boolean,
  ) => { ok: boolean; reason?: string; queued?: boolean; requiresSeatConfirm?: boolean; pendingOos?: boolean };
  onCancelMachineAudit?: (machineId: string) => boolean;
  onRequestMachineOos?: (
    machineId: string,
    mode: 'immediate' | 'graceful',
  ) => { outcome: 'already_oos' | 'oos_now' | 'queued' | 'not_found' | 'blocked'; forcedByBlocker?: boolean; wasGraceful?: boolean; reason?: string };
  onCancelPendingOos?: (machineId: string) => boolean;
  onSelectTech?: (techId: string) => void;
  onFocusTech?: (techId: string) => void;
  onFocusMachine?: (machineId: string) => void;
  onPrioritizeMachine?: (machineId: string) => boolean;
  onTogglePower?: (machineId: string) => boolean;
  onTagOos?: (machineId: string, reason: OosReason) => boolean;
  onClearOos?: (machineId: string) => boolean;
  onDispatchTech?: (techId: string, machineId: string) => boolean;
  onMoveMachine?: (machineId: string) => void;
  onStoreMachine?: (machineId: string) => boolean;
  onMoveCage?: (pos?: GridPos) => void;
  onStoreCage?: (pos?: GridPos) => boolean;
  onOfferPlayersClub?: (patronId: string) => { joined: boolean; reason?: string; playerName?: string };
  onIssueComp?: (patronId: string, kind: CompKind) => boolean;
  onKickGuest?: (machineId: string) => boolean;
  onCloseEntityCard?: () => void;
  onScheduleInspector?: (type: InspectorVisitType) => boolean;
  onDismissInspector?: () => boolean;
  onCompleteManualDiagnosis?: (machineId: string) => boolean;
  onStartDiagnostic?: (machineId: string, techId?: string) => DiagnosticSession | null;
  onRunDiagnosticAction?: (machineId: string, actionId: string) => DiagnosticActionResult;
  onCompleteDiagnosticRepair?: (machineId: string) => DiagnosticRepairResult;
  onRunDeepAction?: (machineId: string, actionId: string) => DeepActionResult;
  onCompleteDeepCase?: (machineId: string) => DeepCompleteResult;
  onOrderPart?: (partType: PartType, qty: number, rush: boolean) => boolean;
  onCancelPartOrder?: (orderId: string) => boolean;
  onRecyclePart?: (partType: PartType, qty: number) => boolean;
  onSwapFromDonor?: (targetMachineId: string, donorMachineId: string) => boolean;
  onRestoreDonor?: (machineId: string) => boolean;
  onSetViewMode?: (mode: ViewMode) => void;
  onCycleViewMode?: () => ViewMode;
  onToggleProjection?: () => ProjectionMode;
  onRecenterCamera?: () => void;
  onToggleAudio?: (muted: boolean) => void;
  onSave?: () => boolean;
  onReset?: () => void;
  onCloseInspector?: () => void;
  onUnlockRoom?: (roomId: CasinoRoomId) => { ok: boolean; reason?: string };
  onStartPlaceRoom?: (roomId: CasinoRoomId) => void;
  onSelectRoom?: (roomId: CasinoRoomId) => void;
  onMoveRoom?: (roomId: CasinoRoomId) => void;
  onResizeRoom?: (roomId: CasinoRoomId, newW: number, newH: number) => { ok: boolean; reason?: string };
  onRotateRoomDoor?: (roomId: CasinoRoomId) => { ok: boolean; reason?: string };
  onStartSetRoomDoor?: (roomId: CasinoRoomId) => void;
  onReturnRoomToBlueprint?: (roomId: CasinoRoomId) => { ok: boolean; refund: number; reason?: string };
  onRotateRoomPreview?: () => void;
  onApplyGraphicsPreset?: (preset: NamedGraphicsPreset) => void;
  onUpdateGraphicsSetting?: <K extends Exclude<keyof GraphicsConfig, 'preset'>>(
    key: K,
    value: GraphicsConfig[K],
  ) => void;
  onResetGraphicsAuto?: () => void;
  getRenderDiagnostics?: () => RenderDiagnostics;
  initialGraphics?: GraphicsConfig;
  initialAudio?: AudioPrefs;
  onSetMasterVolume?: (volume: number) => void;
  onSetSfxEnabled?: (enabled: boolean) => void;
  onSetAudioVolume?: (volume: number) => void;
  onSetMusicEnabled?: (enabled: boolean) => void;
  onSetMusicVolume?: (volume: number) => void;
  onSetAmbienceEnabled?: (enabled: boolean) => void;
  onSetAmbienceVolume?: (volume: number) => void;
  onSetPaEnabled?: (enabled: boolean) => void;
  onSetPaVoiceEnabled?: (enabled: boolean) => void;
  onSetPaVolume?: (volume: number) => void;
  onSetPaIntercomFx?: (enabled: boolean) => void;
  onTestPaVoice?: () => void;
  onSetRadioEnabled?: (enabled: boolean) => void;
  onSetRadioVolume?: (volume: number) => void;
  onSetRadioEnhancedVoices?: (enabled: boolean) => void;
  onSetRadioRogerBeep?: (style: RadioRogerBeep) => void;
  onTestRadio?: () => void;
  onSetAttendantFirstDispatch?: (enabled: boolean) => void;
  onSetAttendantResponsibility?: (faultId: FaultId, attendantHandles: boolean) => void;
  onResetDispatchResponsibilities?: () => void;
  variant?: GameVariant;
  debugCallbacks?: DebugPanelCallbacks;
  initialSpeed?: SimSpeed;
  initialViewMode?: ViewMode;
  initialProjection?: ProjectionMode;
}

export interface HudController {
  updateHud: (
    snapshot: WorldStatsSnapshot,
    tickets: readonly Ticket[],
    partsInventory?: Readonly<Record<PartType, PartStock>>,
    partOrders?: readonly PartOrder[],
    staff?: readonly StaffSnapshot[],
    analytics?: MachineAnalyticsSnapshot,
    debug?: DebugSnapshot,
    cageCountOnFloor?: number,
    restock?: PartsRestockSnapshot,
    activityLog?: readonly ActivityLogEntry[],
    policies?: PolicyBandwidthSnapshot,
    canDismissGaming?: { ok: boolean; reason?: string },
    shiftRecaps?: readonly ShiftRecapEntry[],
    disciplineLog?: readonly DisciplineEntry[],
    metricsHistory?: readonly MetricsSnapshot[],
    opsKpis?: OpsKpiSummary,
    auditLog?: readonly AuditReportEntry[],
    rooms?: readonly RoomSnapshot[],
    flaggedMachines?: readonly { id: string; label: string; tag: string; tone: 'warn' | 'danger' | 'accent' }[],
    simState?: SimState,
  ) => void;
  updateInspector: (data: CabinetInspectorData | null) => void;
  updateEntityCard: (entity: EntityInspectionSnapshot | null) => void;
  setSpeedDisplay: (speed: SimSpeed) => void;
  setViewModeDisplay: (mode: ViewMode) => void;
  setProjectionDisplay: (mode: ProjectionMode) => void;
  updateGraphicsConfig: (config: GraphicsConfig) => void;
  updateAudioPrefs: (prefs: AudioPrefs) => void;
  setPlacementMode: (mode: PlacementMode, message?: string, facing?: CabinetFacing) => void;
  setCanvasHover: (info: CanvasHoverInfo | null) => void;
  announce: (message: string) => void;
  destroy: () => void;
}

export const HUD_CONFIG = {
  techNames: ['Casey', 'Riley', 'Jordan', 'Taylor', 'Quinn', 'Sam', 'Drew', 'Jamie'] as readonly string[],
  statusClearDelayMs: 3500,
  radioCaptionAutoOpenInspector: true,
} as const;

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.52.3';
export const APP_COMMIT = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'dev';

export const currencyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export function createEl<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function createStatItem(
  label: string,
  icon: string,
  initialValue: string,
  tooltip: string,
): { root: HTMLDivElement; valueEl: HTMLSpanElement } {
  const root = createEl('div', 'hud-stat');
  root.dataset.tooltip = tooltip;
  const iconEl = createEl('span', 'hud-stat-icon', icon);
  iconEl.setAttribute('aria-hidden', 'true');
  const valueEl = createEl('span', 'hud-stat-value', initialValue);
  root.append(iconEl, createEl('span', 'hud-stat-label', label), valueEl);
  return { root, valueEl };
}
