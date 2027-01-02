import { getActivePaSpeechId, isPaSpeaking, onPaSpeakingChange, stopPaSpeech } from '../audio/paVoice';
import {
  getActiveRadioCaption,
  getRadioReadinessSnapshot,
  onRadioCaptionChange,
  onRadioReadinessChange,
  stopRadioCalls,
  stripTtsMarkup,
} from '../audio/radioAudio';
import { DEFAULT_AUDIO_PREFS } from '../audio/sfx';
import type { AudioPrefs, RadioRogerBeep } from '../audio/sfx';
import type { EntityInspectionSnapshot } from '../render/GameScene';
import { applyGraphicsPreset } from '../render/graphicsSettings';
import type { GraphicsConfig, NamedGraphicsPreset, RenderDiagnostics } from '../render/graphicsSettings';
import type { ProjectionMode } from '../render/iso';
import type { ViewMode } from '../render/isoDraw';
import type { DebugSnapshot } from '../sim/debug';
import type { DeepActionResult, DeepCompleteResult } from '../sim/deepDiagnostics';
import type { DiagnosticActionResult, DiagnosticRepairResult } from '../sim/diagnostics';
import { FLOOR_EVENT_DEFS } from '../sim/floorEventConfig';
import type { OpsKpiSummary } from '../sim/metrics';
import type { PolicyBandwidthSnapshot } from '../sim/policyConfig';
import {
  MAX_SAVE_IMPORT_BYTES,
  buildSaveFilename,
  parseSaveBackup,
  prepareStoragePayloadForVariant,
  serializeSaveBackup,
} from '../sim/saveTransfer';
import { SAVE_KEY, SAVE_VERSION } from '../sim/storage';
import { ROLE_DEFAULTS } from '../sim/tech';
import type { ActivityLogEntry, AuditReportEntry, CabinetFacing, CabinetModelId, CabinetType, CasinoRoomId, CompKind, DenomValue, DiagnosticSession, DisciplineEntry, FaultId, FloorEventId, FloorPolicies, GameVariant, GridPos, InspectorVisitType, MachineAuditMode, MetricsSnapshot, OosReason, PartOrder, PartStock, PartType, PolicyKey, ShiftRecapEntry, SimSpeed, SimState, StaffRole, StaffShiftAssignment, SupervisorFlagTag, TaskCategory, Ticket } from '../sim/types';
import { AVAILABLE_VARIANTS, BUILD_COSTS, CABINET_TYPES, CABINET_TYPE_DEFS, DEFAULT_VARIANT, DENOM_VALUES, HIRE_COSTS, SHIFT_LABELS, SHIFT_MODIFIERS, VARIANT_BADGE_LABELS, WORLD_TUNING, formatDenom, getCabinetPlacementCost, getGamingFineMultiplier, getVariantSaveKey, rotateFacing } from '../sim/world';
import type { FireStaffResult, MachineAnalyticsSnapshot, RoomSnapshot, StaffSnapshot, WorldStatsSnapshot } from '../sim/world';
import { createActivityLogView } from './activityLogView';
import { createAnalyticsPanel } from './analyticsPanel';
import type { AudioDebugPanelController } from './audioDebugPanel';
import { createAuditLogView } from './auditLogView';
import { createAuditReportModal } from './auditReportModal';
import { createControlStrip } from './controlStrip';
import type { DebugPanelCallbacks, DebugPanelController } from './debugPanel';
import { createDiagnosticModal } from './diagnosticModal';
import { createDisciplineLogView } from './disciplineLogView';
import { createDispatchPanel } from './dispatchPanel';
import { createEntityCard } from './entityCard';
import { DrawerManager } from './hudMenus';
import { createCabinetInspector } from './inspector';
import type { CabinetInspectorData } from './inspector';
import { createPartsPanel } from './partsPanel';
import type { PartsRestockSnapshot } from './partsPanel';
import { createPoliciesPanel } from './policiesPanel';
import { createRoomsPanel } from './roomsPanel';
import { createSettingsPanel } from './settingsPanel';
import { createStaffLogView } from './staffLogView';
import { createStaffPanel } from './staffPanel';
import { createTicketQueue } from './ticketQueue';
import { createTimerRing } from './timerRing';
import { createTooltipController } from './tooltip';
import type { CanvasHoverInfo } from './tooltip';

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
  onSetAudioVolume?: (volume: number) => void;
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

const HUD_CONFIG = {
  techNames: ['Casey', 'Riley', 'Jordan', 'Taylor', 'Quinn', 'Sam', 'Drew', 'Jamie'] as readonly string[],
  statusClearDelayMs: 3500,
} as const;

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.52.3';
const APP_COMMIT = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'dev';

const currencyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

function createEl<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function createStatItem(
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

export function initHud(callbacks: HudCallbacks, mountTarget: HTMLElement = document.body): HudController {
  let currentPlacementMode: PlacementMode = null;
  let currentPlacementCabinetType: CabinetType = 'video';
  let currentPlacementDenom: DenomValue = 0.25;
  let currentPlacementFacing: CabinetFacing = 'S';
  let storedCount = 0;
  let storedCageCount = 0;
  let hireCounter = 0;
  let statusTimer: number | undefined;
  let auditInitialized = false;
  let lastSeenAuditId: string | null = null;
  let latestSweepContext = { batchEnabled: false, pendingCoinTests: 0 };
  let currentGraphics: GraphicsConfig = callbacks.initialGraphics ?? applyGraphicsPreset('medium');
  let currentAudio: AudioPrefs = callbacks.initialAudio ?? DEFAULT_AUDIO_PREFS;
  let dismissedPaKey: string | null = null;
  let activePaKey: string | null = null;
  let heldPa: { id: string; key: string; text: string; priority: 'low' | 'high' } | null = null;
  const activeVariant: GameVariant = callbacks.variant ?? DEFAULT_VARIANT;

  const overlay = createEl('div', 'hud-overlay');
  const drawers = new DrawerManager();
  const tooltip = createTooltipController(mountTarget);

  // Top Bar: compact floor status strip + single-row unified control bar
  const topRow = createEl('div', 'hud-top-row');
  const topBar = createEl('header', 'hud-top-bar');
  topBar.setAttribute('aria-label', 'Floor status');

  const cashStat = createStatItem('Cash', '$', currencyFmt.format(WORLD_TUNING.startingCash), 'Available casino cash');
  const repStat = createStatItem('Rep', '★', String(WORLD_TUNING.startingReputation), 'Floor reputation (0–100)');
  const moodStat = createStatItem('Mood', '☺', '75%', 'Average guest happiness across the floor');
  const activeStat = createStatItem('Active', '●', '0', 'Cabinets currently in use by guests');
  const faultedStat = createStatItem('Faulted', '!', '0', 'Faulted or stalled cabinets needing attention');
  const statsWrap = createEl('div', 'hud-stats');
  statsWrap.append(cashStat.root, repStat.root, moodStat.root, activeStat.root, faultedStat.root);

  const boardRing = createTimerRing({ size: 16, showText: false, tone: 'warn', ariaLabel: 'Gaming inspector timer' });
  boardRing.element.hidden = true;
  const gamingChipText = createEl('span', 'hud-gaming-mood-chip-text', 'G:75');
  const gamingMoodChip = createEl('span', 'hud-gaming-mood-chip');
  gamingMoodChip.append(boardRing.element, gamingChipText);
  gamingMoodChip.dataset.tier = 'cooperative';
  gamingMoodChip.dataset.status = 'IDLE';
  gamingMoodChip.dataset.tooltipTitle = 'Gaming';
  gamingMoodChip.dataset.tooltip = 'Gaming Rep: 75 (Cooperative · 1× fines) · 0 waiting';

  const shiftChip = createEl('span', 'hud-shift-chip');
  shiftChip.dataset.shift = 'day';
  const shiftRing = createTimerRing({ size: 16, showText: false, tone: 'accent', ariaLabel: 'Shift progress' });
  const shiftChipText = createEl('span', 'hud-shift-chip-text', 'D1 • DAY');
  shiftChip.append(shiftRing.element, shiftChipText);
  shiftChip.dataset.tooltip = 'Day Shift';

  const eventChipsWrap = createEl('div', 'hud-event-chips');
  eventChipsWrap.hidden = true;
  const eventChipRefs = new Map<
    FloorEventId,
    { chip: HTMLSpanElement; ring: ReturnType<typeof createTimerRing>; text: HTMLSpanElement }
  >();

  const versionPill = createEl('span', 'hud-version-pill');
  versionPill.dataset.tooltip = `GopherTech v${APP_VERSION} (${APP_COMMIT})`;
  versionPill.setAttribute('aria-label', `Version ${APP_VERSION}, commit ${APP_COMMIT}`);
  versionPill.append(
    createEl('span', 'hud-version-ver', `v${APP_VERSION}`),
    createEl('span', 'hud-version-commit', `· ${APP_COMMIT}`),
  );

  topBar.append(statsWrap, shiftChip, eventChipsWrap, gamingMoodChip, versionPill);
  if (activeVariant !== 'base') {
    const saveKeyLabel = getVariantSaveKey(SAVE_KEY, activeVariant);
    const canCycle = AVAILABLE_VARIANTS.length > 1;
    const modeBadge = createEl(
      canCycle ? 'button' : 'span',
      'hud-mode-badge',
      VARIANT_BADGE_LABELS[activeVariant],
    );
    modeBadge.dataset.variant = activeVariant;
    modeBadge.dataset.tooltip = canCycle
      ? `Variant: ${VARIANT_BADGE_LABELS[activeVariant]} · Isolated save key: ${saveKeyLabel} (Click to switch)`
      : `Variant: ${VARIANT_BADGE_LABELS[activeVariant]} · Isolated save key: ${saveKeyLabel}`;
    if (canCycle) {
      (modeBadge as HTMLButtonElement).type = 'button';
      modeBadge.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = AVAILABLE_VARIANTS.indexOf(activeVariant);
        const nextVariant = AVAILABLE_VARIANTS[(idx + 1) % AVAILABLE_VARIANTS.length];
        const params = new URLSearchParams(window.location.search);
        params.set('mode', nextVariant);
        window.location.search = params.toString();
      });
    }
    topBar.append(modeBadge);
  }

  const paTickerEl = createEl('div', 'hud-pa-ticker');
  paTickerEl.setAttribute('role', 'status');
  paTickerEl.setAttribute('aria-live', 'polite');
  paTickerEl.hidden = true;
  const paIconEl = createEl('span', 'hud-pa-icon', '📢');
  paIconEl.setAttribute('aria-hidden', 'true');
  const paSpeakingDot = createEl('span', 'hud-pa-speaking-dot');
  paSpeakingDot.setAttribute('aria-hidden', 'true');
  const paTextEl = createEl('span', 'hud-pa-text', '');
  paTickerEl.append(paIconEl, paSpeakingDot, paTextEl);
  paTickerEl.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissedPaKey = activePaKey;
    heldPa = null;
    paTickerEl.dataset.speaking = 'false';
    paTickerEl.hidden = true;
    stopPaSpeech();
  });

  const syncPaTickerSpeaking = (): void => {
    const speakingNow =
      heldPa !== null && isPaSpeaking() && getActivePaSpeechId() === heldPa.id;
    paTickerEl.dataset.speaking = String(speakingNow);
    if (!speakingNow && heldPa !== null && activePaKey === null) {
      heldPa = null;
      paTickerEl.hidden = true;
    }
  };
  const unsubscribePaSpeaking = onPaSpeakingChange(() => {
    syncPaTickerSpeaking();
  });

  const radioTickerEl = createEl('div', 'hud-radio-ticker');
  radioTickerEl.setAttribute('role', 'status');
  radioTickerEl.setAttribute('aria-live', 'polite');
  radioTickerEl.hidden = true;
  const radioIconWrap = createEl('span', 'hud-radio-icon');
  radioIconWrap.setAttribute('aria-hidden', 'true');
  const svgNs = 'http://www.w3.org/2000/svg';
  const radioSvg = document.createElementNS(svgNs, 'svg');
  radioSvg.setAttribute('viewBox', '0 0 24 24');
  radioSvg.setAttribute('width', '15');
  radioSvg.setAttribute('height', '15');
  radioSvg.setAttribute('fill', 'none');
  radioSvg.setAttribute('stroke', 'currentColor');
  radioSvg.setAttribute('stroke-width', '2');
  radioSvg.setAttribute('stroke-linecap', 'round');
  radioSvg.setAttribute('stroke-linejoin', 'round');
  const antLine = document.createElementNS(svgNs, 'line');
  antLine.setAttribute('x1', '9');
  antLine.setAttribute('y1', '2');
  antLine.setAttribute('x2', '9');
  antLine.setAttribute('y2', '7');
  const bodyRect = document.createElementNS(svgNs, 'rect');
  bodyRect.setAttribute('x', '6');
  bodyRect.setAttribute('y', '7');
  bodyRect.setAttribute('width', '12');
  bodyRect.setAttribute('height', '15');
  bodyRect.setAttribute('rx', '2');
  const screenRect = document.createElementNS(svgNs, 'rect');
  screenRect.setAttribute('x', '9');
  screenRect.setAttribute('y', '10');
  screenRect.setAttribute('width', '6');
  screenRect.setAttribute('height', '3.5');
  screenRect.setAttribute('rx', '0.5');
  const grill1 = document.createElementNS(svgNs, 'line');
  grill1.setAttribute('x1', '9');
  grill1.setAttribute('y1', '16.5');
  grill1.setAttribute('x2', '15');
  grill1.setAttribute('y2', '16.5');
  const grill2 = document.createElementNS(svgNs, 'line');
  grill2.setAttribute('x1', '9');
  grill2.setAttribute('y1', '19');
  grill2.setAttribute('x2', '15');
  grill2.setAttribute('y2', '19');
  radioSvg.append(antLine, bodyRect, screenRect, grill1, grill2);
  radioIconWrap.append(radioSvg);

  const radioTxDot = createEl('span', 'hud-radio-tx-dot');
  radioTxDot.setAttribute('aria-hidden', 'true');
  const radioVoiceBadge = createEl('span', 'hud-radio-voice-badge', '');
  radioVoiceBadge.hidden = true;
  const radioTextEl = createEl('span', 'hud-pa-text', '');
  radioTickerEl.append(radioIconWrap, radioTxDot, radioVoiceBadge, radioTextEl);
  radioTickerEl.addEventListener('click', (e) => {
    e.stopPropagation();
    radioTickerEl.hidden = true;
    stopRadioCalls();
  });

  const applyRadioCaption = (cap: ReturnType<typeof getActiveRadioCaption>): void => {
    if (!cap || !currentAudio.radioEnabled) {
      radioTickerEl.hidden = true;
      radioTickerEl.dataset.speaking = 'false';
      radioVoiceBadge.hidden = true;
      radioVoiceBadge.textContent = '';
      delete radioTickerEl.dataset.tooltip;
      delete radioTickerEl.dataset.tooltipTitle;
      return;
    }
    radioTextEl.textContent = stripTtsMarkup(cap.text);
    const badgeParts: string[] = [];
    if (cap.speakerName) badgeParts.push(cap.speakerName);
    if (cap.voiceLabel) badgeParts.push(cap.voiceLabel);
    if (badgeParts.length > 0) {
      radioVoiceBadge.textContent = badgeParts.join(' · ');
      radioVoiceBadge.hidden = false;
      radioTickerEl.dataset.tooltipTitle = badgeParts.join(' · ');
      radioTickerEl.dataset.tooltip = cap.voiceRole
        ? `${cap.voiceRole} · Click to silence radio`
        : `${cap.engine === 'neural' ? 'Enhanced voice' : 'Browser voice'} · Click to silence radio`;
    } else {
      radioVoiceBadge.textContent = '';
      radioVoiceBadge.hidden = true;
      delete radioTickerEl.dataset.tooltipTitle;
      radioTickerEl.dataset.tooltip = 'Click to silence radio';
    }
    radioTickerEl.dataset.engine = cap.engine;
    radioTickerEl.dataset.speaking = 'true';
    radioTickerEl.hidden = false;
  };
  applyRadioCaption(getActiveRadioCaption());
  const unsubscribeRadioCaption = onRadioCaptionChange(applyRadioCaption);

  const tickerStack = createEl('div', 'hud-ticker-stack');
  tickerStack.append(paTickerEl, radioTickerEl);

  const diagnosticModal = createDiagnosticModal({
    onStartSession: (machineId, techId) => callbacks.onStartDiagnostic?.(machineId, techId) ?? null,
    onRunAction: (machineId, actionId) =>
      callbacks.onRunDiagnosticAction?.(machineId, actionId) ?? { ok: false, session: null },
    onCompleteRepair: (machineId) =>
      callbacks.onCompleteDiagnosticRepair?.(machineId) ?? { ok: false, rootCauseConfirmed: false, xpGranted: 0 },
    onRunDeepAction: (machineId, actionId) =>
      callbacks.onRunDeepAction?.(machineId, actionId) ?? {
        ok: false,
        status: 'ok',
        message: 'Deep diagnostics unavailable',
        diagnosticCase: null,
      },
    onCompleteDeepCase: (machineId) =>
      callbacks.onCompleteDeepCase?.(machineId) ?? {
        ok: false,
        confirmed: false,
        scheduledRepeat: false,
        xpGranted: 0,
      },
    onOrderPart: (partType, qty, rush) => callbacks.onOrderPart?.(partType, qty, rush) ?? false,
    onScheduleInspector: (type) => callbacks.onScheduleInspector?.(type) ?? false,
    onJumpToPartsCage: () => {
      selectOpsTab('parts');
      opsDrawer.open();
    },
    onAnnounce: (msg) => announce(msg),
  });

  const settingsDrawer = drawers.createDrawer('hud-drawer-settings', 'Settings');
  const settingsPanel = createSettingsPanel(currentGraphics, {
    onApplyPreset: (preset) => callbacks.onApplyGraphicsPreset?.(preset),
    onUpdateSetting: (key, value) => callbacks.onUpdateGraphicsSetting?.(key, value),
    onResetAuto: () => callbacks.onResetGraphicsAuto?.(),
    onSetAudioMuted: (muted) => callbacks.onToggleAudio?.(muted),
    onSetAudioVolume: (volume) => callbacks.onSetAudioVolume?.(volume),
    onSetPaEnabled: (enabled) => callbacks.onSetPaEnabled?.(enabled),
    onSetPaVoiceEnabled: (enabled) => callbacks.onSetPaVoiceEnabled?.(enabled),
    onSetPaVolume: (volume) => callbacks.onSetPaVolume?.(volume),
    onSetPaIntercomFx: (enabled) => callbacks.onSetPaIntercomFx?.(enabled),
    onTestPaVoice: () => callbacks.onTestPaVoice?.(),
    onSetRadioEnabled: (enabled) => callbacks.onSetRadioEnabled?.(enabled),
    onSetRadioVolume: (volume) => callbacks.onSetRadioVolume?.(volume),
    onSetRadioEnhancedVoices: (enabled) => callbacks.onSetRadioEnhancedVoices?.(enabled),
    onSetRadioRogerBeep: (style) => callbacks.onSetRadioRogerBeep?.(style),
    onTestRadio: () => callbacks.onTestRadio?.(),
  }, currentAudio);
  settingsDrawer.body.append(settingsPanel.element);

  // Save Backup (Export / Import JSON) section inside Settings drawer
  const backupSection = createEl('section', 'hud-settings-section');
  backupSection.dataset.section = 'backup';
  backupSection.setAttribute('aria-label', 'Save backup export and import');
  const backupHead = createEl('div', 'hud-settings-head');
  backupHead.append(createEl('h3', 'hud-settings-heading', 'Save Backup'));
  const backupActions = createEl('div', 'hud-drawer-grid');
  const exportBtn = createEl('button', 'hud-btn hud-settings-reset-btn', 'Export JSON');
  const importBtn = createEl('button', 'hud-btn hud-settings-reset-btn', 'Import JSON');
  exportBtn.type = importBtn.type = 'button';
  exportBtn.dataset.tooltip = 'Download a JSON backup of the active variant save';
  importBtn.dataset.tooltip = 'Restore a JSON save backup into the active variant slot';
  const importInput = document.createElement('input');
  importInput.type = 'file';
  importInput.accept = '.json,application/json';
  importInput.hidden = true;
  const backupStatus = createEl(
    'p',
    'hud-settings-summary',
    `Slot: ${getVariantSaveKey(SAVE_KEY, activeVariant)}`,
  );

  exportBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    try {
      callbacks.onSave?.();
      const saveKey = getVariantSaveKey(SAVE_KEY, activeVariant);
      const raw = window.localStorage.getItem(saveKey);
      if (!raw) {
        backupStatus.textContent = 'No save data found to export yet.';
        return;
      }
      const parsed: unknown = JSON.parse(raw);
      const json = serializeSaveBackup(parsed, { variant: activeVariant, saveKey });
      const filename = buildSaveFilename(activeVariant);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      backupStatus.textContent = `Exported ${filename}`;
      announce(`Exported ${filename}`);
    } catch {
      backupStatus.textContent = 'Export failed — could not read save data.';
      announce('Save export failed');
    }
  });

  importBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    importInput.click();
  });

  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    try {
      if (!file) return;
      if (file.size > MAX_SAVE_IMPORT_BYTES) {
        backupStatus.textContent = 'Import rejected: file exceeds 5 MB limit.';
        return;
      }
      const text = await file.text();
      const result = parseSaveBackup(text, activeVariant);
      if (!result.ok) {
        backupStatus.textContent = result.error;
        return;
      }
      const mismatchNote = result.variantMismatch
        ? `\n\nWARNING: This backup is from "${result.variantMismatch.from}", which differs from active mode "${result.variantMismatch.to}".`
        : '';
      const legacyNote = result.wasLegacyRaw ? '\n(Detected legacy raw save format.)' : '';
      const confirmed = window.confirm(
        `Overwrite your current "${activeVariant}" save with "${file.name}"?${mismatchNote}${legacyNote}\n\nThe page will reload after importing.`,
      );
      if (!confirmed) {
        backupStatus.textContent = 'Import cancelled.';
        return;
      }
      const saveKey = getVariantSaveKey(SAVE_KEY, activeVariant);
      const payload = prepareStoragePayloadForVariant(result.state, activeVariant, SAVE_VERSION);
      window.localStorage.setItem(saveKey, JSON.stringify(payload));
      backupStatus.textContent = `Imported ${file.name} — reloading...`;
      window.location.reload();
    } catch {
      backupStatus.textContent = 'Import failed — could not read file.';
    } finally {
      importInput.value = '';
    }
  });

  backupActions.append(exportBtn, importBtn);
  backupSection.append(backupHead, backupActions, backupStatus, importInput);
  settingsPanel.element.append(backupSection);

  const fpsPill = createEl('div', 'hud-fps-pill', 'FPS --');
  fpsPill.setAttribute('aria-live', 'off');
  fpsPill.hidden = !currentGraphics.showFps;
  const refreshFpsPill = (): void => {
    if (!currentGraphics.showFps) return;
    const diag = callbacks.getRenderDiagnostics?.();
    if (!diag) return;
    fpsPill.textContent = `${diag.fps} FPS`;
  };
  const fpsTimer = window.setInterval(refreshFpsPill, 500);

  let hudDestroyed = false;
  const audioDebugDrawer = callbacks.debugCallbacks
    ? drawers.createDrawer('hud-drawer-audio-lab', 'Deep Audio Lab (Temp)')
    : null;
  let audioDebugPanel: AudioDebugPanelController | null = null;
  let audioDebugPanelPromise: Promise<AudioDebugPanelController | null> | null = null;
  const ensureAudioDebugPanel = (): Promise<AudioDebugPanelController | null> => {
    if (audioDebugPanel) return Promise.resolve(audioDebugPanel);
    if (!audioDebugDrawer) return Promise.resolve(null);
    if (!audioDebugPanelPromise) {
      audioDebugPanelPromise = import('./audioDebugPanel').then(({ createAudioDebugPanel }) => {
        if (hudDestroyed || !audioDebugDrawer) return null;
        const panel = createAudioDebugPanel({
          onAnnounce: (msg) => announce(msg),
          onSetRadioEnhancedVoices: (enabled) => callbacks.onSetRadioEnhancedVoices?.(enabled),
          onSetRadioRogerBeep: (style) => callbacks.onSetRadioRogerBeep?.(style),
          onClearRadioCache: () => callbacks.debugCallbacks?.onClearRadioCache?.(),
        });
        audioDebugDrawer.body.append(panel.element);
        audioDebugPanel = panel;
        return panel;
      });
    }
    return audioDebugPanelPromise;
  };
  const unsubscribeAudioDebugOpen = audioDebugDrawer?.onOpenChange?.((open) => {
    if (open) {
      void ensureAudioDebugPanel().then((panel) => {
        if (!hudDestroyed) panel?.setVisible?.(true);
      });
    } else {
      audioDebugPanel?.setVisible?.(false);
    }
  });

  const debugDrawer = callbacks.debugCallbacks
    ? drawers.createDrawer('hud-drawer-debug', 'Debug Tools')
    : null;
  let debugPanel: DebugPanelController | null = null;
  let debugPanelPromise: Promise<DebugPanelController | null> | null = null;
  let latestDebugSnapshot: DebugSnapshot | undefined;
  const ensureDebugPanel = (): Promise<DebugPanelController | null> => {
    if (debugPanel) return Promise.resolve(debugPanel);
    if (!callbacks.debugCallbacks || !debugDrawer) return Promise.resolve(null);
    if (!debugPanelPromise) {
      const debugCallbacks = callbacks.debugCallbacks;
      debugPanelPromise = import('./debugPanel').then(({ createDebugPanel }) => {
        if (hudDestroyed || !debugDrawer) return null;
        const panel = createDebugPanel({
          ...debugCallbacks,
          onOpenAudioDebug: () => {
            audioDebugDrawer?.open();
            debugCallbacks.onOpenAudioDebug?.();
          },
        });
        debugDrawer.body.append(panel.element);
        panel.updateRadioReadiness(getRadioReadinessSnapshot());
        if (latestDebugSnapshot) {
          panel.update(latestDebugSnapshot, callbacks.getRenderDiagnostics?.(), currentGraphics.preset);
        }
        debugPanel = panel;
        return panel;
      });
    }
    return debugPanelPromise;
  };
  const unsubscribeDebugOpen = debugDrawer?.onOpenChange?.((open) => {
    if (open) {
      void ensureDebugPanel().then((panel) => {
        if (!hudDestroyed) panel?.setVisible?.(true);
      });
    } else {
      debugPanel?.setVisible?.(false);
    }
  });
  const unsubscribeRadioReadiness = onRadioReadinessChange((snap) => {
    debugPanel?.updateRadioReadiness(snap);
  });

  const auditReportModal = createAuditReportModal({
    onSweepCoinTests: () => {
      const queued = callbacks.onSweepCoinTests?.() ?? 0;
      announce(
        queued > 0
          ? `Queued coin test sweep on ${queued} cabinet(s)`
          : 'No eligible cabinets queued for coin test sweep',
      );
    },
  });

  const controlStrip = createControlStrip({
    onSetSpeed: callbacks.onSetSpeed,
    onSetViewMode: callbacks.onSetViewMode,
    onCycleViewMode: callbacks.onCycleViewMode,
    onToggleProjection: callbacks.onToggleProjection,
    onRecenterCamera: callbacks.onRecenterCamera,
    onToggleAudio: callbacks.onToggleAudio,
    onSave: callbacks.onSave,
    onReset: callbacks.onReset,
    onBeforeReset: () => {
      diagnosticModal.close();
      auditReportModal.close();
      auditInitialized = false;
      lastSeenAuditId = null;
      drawers.closeAll();
    },
    onToggleSettings: () => {
      if (settingsDrawer.isOpen()) settingsDrawer.close();
      else settingsDrawer.open();
    },
    onToggleDebug: debugDrawer
      ? () => {
          if (debugDrawer.isOpen()) debugDrawer.close();
          else debugDrawer.open();
        }
      : undefined,
    onAnnounce: (msg) => announce(msg),
    initialSpeed: callbacks.initialSpeed ?? 1,
    initialViewMode: callbacks.initialViewMode ?? 'solid',
    initialProjection: callbacks.initialProjection ?? 'iso',
    initialAudioMuted: currentAudio.muted,
  });

  topRow.append(topBar, controlStrip.element);

  // Embedded panels reused inside the 3 management drawers
  const partsPanel = createPartsPanel({
    onOrderPart: (partType, qty, rush) => {
      if (callbacks.onOrderPart?.(partType, qty, rush)) announce(rush ? 'Rush parts order submitted' : 'Standard parts order submitted');
      else announce('Insufficient cash to order part');
    },
    onCancelOrder: (orderId) => {
      if (callbacks.onCancelPartOrder?.(orderId)) announce('Part order cancelled & refunded');
    },
    onRecyclePart: (partType, qty) => {
      if (callbacks.onRecyclePart?.(partType, qty)) announce('Recycled broken core for salvage credit');
    },
    onMoveCage: () => {
      opsDrawer.close();
      callbacks.onMoveCage?.();
    },
    onStoreCage: () => {
      if (callbacks.onStoreCage?.()) announce('Stashed Parts Cage in backroom');
      else announce('No Parts Cage on floor to stash');
    },
    onToggleAutoRestock: (enabled) => {
      callbacks.onToggleAutoRestock?.(enabled);
      announce(enabled ? 'Auto-Restock enabled (Standard orders)' : 'Auto-Restock disabled');
    },
    onSetPartParLevel: (partType, par) => callbacks.onSetPartParLevel?.(partType, par),
  }, { embedded: true });

  const staffPanel = createStaffPanel({
    onFireTech: (id) => {
      const res = callbacks.onFireTech?.(id);
      if (res && typeof res === 'object') {
        if (!res.fired) announce('Cannot dismiss the last staff member');
        else if (res.disputed) announce(`Wrongful termination dispute! Settlement -$${res.settlementCash.toLocaleString()}, Rep -${res.repHit}`);
        else announce('Staff member dismissed cleanly');
      } else {
        announce(res ? 'Staff member dismissed' : 'Cannot dismiss the last staff member');
      }
    },
    onSendToRest: (id) => { if (callbacks.onSendToRest?.(id)) announce('Sent staff member to break room'); },
    onSelectTech: (id) => {
      if (window.innerWidth < 600) drawers.closeAll();
      callbacks.onSelectTech?.(id);
    },
    onCancelOverride: (id) => { if (callbacks.onCancelOverride?.(id)) announce('Returned staff member to autonomous mode'); },
    onRecallTech: (id) => { if (callbacks.onRecallTech?.(id)) announce('Recalled staff member back to the floor'); },
    onPromoteStaff: (id, branch) => {
      if (callbacks.onPromoteStaff?.(id, branch)) announce('Staff member promoted from within!');
      else announce('Promotion requirements not met yet');
    },
    onSuspendStaff: (id) => { if (callbacks.onSuspendStaff?.(id)) announce('Staff member suspended'); },
    onReinstateStaff: (id) => { if (callbacks.onReinstateStaff?.(id)) announce('Staff member reinstated'); },
    onPairTechs: (traineeId, mentorId) => announce(callbacks.onPairTechs?.(traineeId, mentorId) ? 'Techs paired for shadowing' : 'Cannot pair those techs'),
    onUnpairTech: (id) => { callbacks.onUnpairTech?.(id); announce('Tech unpaired'); },
    onClearDiscipline: (id) => { if (callbacks.onClearDiscipline?.(id)) announce('Cleared 1 discipline step'); },
    onMoveTaskPriority: (id, cat, dir) => callbacks.onMoveTaskPriority?.(id, cat, dir),
    onToggleTaskPriority: (id, cat) => callbacks.onToggleTaskPriority?.(id, cat),
    onSetStaffShift: (id, shift) => {
      callbacks.onSetStaffShift?.(id, shift);
      announce(`Updated shift assignment to ${shift.toUpperCase()}`);
    },
    onOpenStaffLog: (id) => {
      staffLogView.selectStaff(id);
      selectStaffTab('logs');
    },
  }, { embedded: true });

  const focusMachineFromDrawer = (id: string): void => {
    if (window.innerWidth < 600) drawers.closeAll();
    callbacks.onFocusMachine?.(id);
  };
  const ticketQueue = createTicketQueue({
    embedded: true,
    onFocusMachine: focusMachineFromDrawer,
  });
  const analyticsPanel = createAnalyticsPanel({
    onFocusMachine: focusMachineFromDrawer,
  });
  const floorLogView = createActivityLogView({
    showFilters: true,
    emptyText: 'No floor events recorded yet.',
    onFocusMachine: focusMachineFromDrawer,
  });

  // Drawer 1: Build (Floor | Rooms)
  const buildDrawer = drawers.createDrawer('hud-drawer-build', 'Build');
  const buildTabs = createEl('div', 'hud-drawer-tabs hud-drawer-tabs-2');
  const buildFloorTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Floor');
  const buildRoomsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Rooms (0/5)');
  buildFloorTabBtn.type = buildRoomsTabBtn.type = 'button';
  buildFloorTabBtn.dataset.tooltip = 'Place cabinets, Parts Cages, and stored equipment';
  buildRoomsTabBtn.dataset.tooltip = 'Unlock, place, move, and edit Casino Rooms';
  const roomsPanel = createRoomsPanel({
    onUnlockRoom: (roomId) => {
      const res = callbacks.onUnlockRoom?.(roomId);
      if (res?.ok) announce(`Unlocked ${roomId.replaceAll('_', ' ')}`);
      else announce(res?.reason ?? 'Cannot unlock room right now');
    },
    onStartPlaceRoom: (roomId) => {
      buildDrawer.close();
      callbacks.onStartPlaceRoom?.(roomId);
    },
    onMoveRoom: (roomId) => {
      buildDrawer.close();
      callbacks.onMoveRoom?.(roomId);
    },
    onSelectRoom: (roomId) => {
      if (window.innerWidth < 600) drawers.closeAll();
      callbacks.onSelectRoom?.(roomId);
    },
  });
  const buildFloorWrap = createEl('div', 'hud-build-floor-wrap');
  const denomGroup = createEl('div', 'hud-build-group');
  denomGroup.append(createEl('span', 'hud-build-group-lbl', 'Denom'));
  const denomStrip = createEl('div', 'hud-denom-strip');
  const buildDenomBtns = new Map<DenomValue, HTMLButtonElement>();
  const syncBuildTypeLabels = (): void => {
    for (const ct of CABINET_TYPES) {
      const btn = buildTypeBtns.get(ct);
      if (!btn) continue;
      const cost = getCabinetPlacementCost(ct, currentPlacementDenom);
      btn.textContent = `${CABINET_TYPE_DEFS[ct].label} (${currencyFmt.format(cost)})`;
      btn.dataset.tooltip = `${CABINET_TYPE_DEFS[ct].summary} · ${formatDenom(currentPlacementDenom)} denom`;
    }
  };
  for (const d of DENOM_VALUES) {
    const btn = createEl('button', 'hud-btn hud-denom-btn', formatDenom(d));
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(d === currentPlacementDenom));
    btn.dataset.tooltip = `Select ${formatDenom(d)} denomination for new cabinets`;
    btn.addEventListener('click', () => {
      currentPlacementDenom = d;
      for (const other of DENOM_VALUES) {
        buildDenomBtns.get(other)?.setAttribute('aria-pressed', String(other === d));
      }
      callbacks.onPlacementDenomChange?.(d);
      syncBuildTypeLabels();
      if (currentPlacementMode === 'cabinet') {
        announce(`Placing ${CABINET_TYPE_DEFS[currentPlacementCabinetType].label} • ${formatDenom(currentPlacementDenom)} (Facing ${currentPlacementFacing})`);
      }
    });
    buildDenomBtns.set(d, btn);
    denomStrip.append(btn);
  }
  denomGroup.append(denomStrip);

  const typeGroup = createEl('div', 'hud-build-group');
  typeGroup.append(createEl('span', 'hud-build-group-lbl', 'Cabinet Type'));
  const typeGrid = createEl('div', 'hud-drawer-grid');
  const buildTypeBtns = new Map<CabinetType, HTMLButtonElement>();
  const toggleCabinetType = (cabType: CabinetType): void => {
    const isSame = currentPlacementMode === 'cabinet' && currentPlacementCabinetType === cabType;
    currentPlacementCabinetType = cabType;
    callbacks.onPlacementCabinetTypeChange?.(cabType);
    const next: PlacementMode = isSame ? null : 'cabinet';
    setPlacementMode(next);
    callbacks.onPlacementModeChange(next);
    if (next !== null) buildDrawer.close();
  };
  for (const ct of CABINET_TYPES) {
    const btn = createEl('button', 'hud-btn hud-drawer-btn', CABINET_TYPE_DEFS[ct].label);
    btn.type = 'button';
    btn.addEventListener('click', () => toggleCabinetType(ct));
    buildTypeBtns.set(ct, btn);
    typeGrid.append(btn);
  }
  syncBuildTypeLabels();
  typeGroup.append(typeGrid);

  const buildGrid = createEl('div', 'hud-drawer-grid');
  const partsBtn = createEl('button', 'hud-btn hud-drawer-btn', `Parts Cage (${currencyFmt.format(BUILD_COSTS.parts_cage)})`);
  const storageBtn = createEl('button', 'hud-btn hud-drawer-btn hud-storage-btn', 'Storage (0)');
  const placeCageBtn = createEl('button', 'hud-btn hud-drawer-btn hud-storage-btn', 'Place Cage (0)');
  const cancelPlaceBtn = createEl('button', 'hud-btn hud-drawer-btn', 'Cancel Placement');
  partsBtn.type = storageBtn.type = placeCageBtn.type = cancelPlaceBtn.type = 'button';
  partsBtn.dataset.tooltip = 'Place a Parts Cage for tech part pickups & Bench Tech core repairs';
  storageBtn.dataset.tooltip = 'Deploy a stored cabinet back onto the floor';
  placeCageBtn.dataset.tooltip = 'Place a backroom Parts Cage back onto the floor';
  cancelPlaceBtn.dataset.tooltip = 'Exit placement mode (Esc / Right-click)';
  placeCageBtn.hidden = true;
  cancelPlaceBtn.hidden = true;
  const togglePlacement = (target: 'parts_cage' | 'deploy_stored' | 'place_stored_cage'): void => {
    if (target === 'deploy_stored' && storedCount === 0) { announce('No cabinets in storage'); return; }
    if (target === 'place_stored_cage' && storedCageCount === 0) { announce('No cages in backroom'); return; }
    const next: PlacementMode = currentPlacementMode === target ? null : target;
    setPlacementMode(next);
    callbacks.onPlacementModeChange(next);
    if (next !== null) buildDrawer.close();
  };
  partsBtn.addEventListener('click', () => togglePlacement('parts_cage'));
  storageBtn.addEventListener('click', () => togglePlacement('deploy_stored'));
  placeCageBtn.addEventListener('click', () => togglePlacement('place_stored_cage'));
  cancelPlaceBtn.addEventListener('click', () => cancelPlacement());
  buildGrid.append(partsBtn, storageBtn, placeCageBtn, cancelPlaceBtn);
  buildFloorWrap.append(typeGroup, denomGroup, buildGrid);
  const selectBuildTab = (tab: 'floor' | 'rooms'): void => {
    buildFloorTabBtn.setAttribute('aria-pressed', String(tab === 'floor'));
    buildRoomsTabBtn.setAttribute('aria-pressed', String(tab === 'rooms'));
    buildFloorWrap.hidden = tab !== 'floor';
    roomsPanel.element.hidden = tab !== 'rooms';
  };
  buildFloorTabBtn.addEventListener('click', () => selectBuildTab('floor'));
  buildRoomsTabBtn.addEventListener('click', () => selectBuildTab('rooms'));
  buildTabs.append(buildFloorTabBtn, buildRoomsTabBtn);
  buildDrawer.body.append(buildTabs, buildFloorWrap, roomsPanel.element);
  selectBuildTab('floor');

  // Drawer 2: Staff (Roster | + Hire | Discipline | Logs)
  const staffDrawer = drawers.createDrawer('hud-drawer-staff', 'Staff');
  const staffTabs = createEl('div', 'hud-drawer-tabs hud-drawer-tabs-4');
  const staffRosterTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Roster (0)');
  const staffHireTabBtn = createEl('button', 'hud-btn hud-drawer-tab', '+ Hire');
  const staffDiscTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Discipline (0)');
  const staffLogsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Logs');
  staffRosterTabBtn.type = staffHireTabBtn.type = staffDiscTabBtn.type = staffLogsTabBtn.type = 'button';
  staffRosterTabBtn.dataset.tooltip = 'Active staff, shift assignments, priorities, and status filters';
  staffHireTabBtn.dataset.tooltip = 'Hire slot floor techs and casino support staff';
  staffDiscTabBtn.dataset.tooltip = 'View coaching, write-ups, suspensions, and disputes';
  staffLogsTabBtn.dataset.tooltip = 'Per-staff tagged action & discipline logs (including former staff)';
  const staffLogView = createStaffLogView({
    onToggleTag: (staffId, entryId, tag) => callbacks.onToggleStaffLogTag?.(staffId, entryId, tag),
    onAddNote: (staffId, summary, tags) => callbacks.onAddStaffNote?.(staffId, summary, tags),
    onFocusMachine: focusMachineFromDrawer,
  });
  const disciplineLogView = createDisciplineLogView({
    onOpenStaffLog: (staffId) => {
      staffLogView.selectStaff(staffId);
      selectStaffTab('logs');
    },
  });
  const hirePanel = createEl('div', 'hud-hire-panel');
  const hireGroups: readonly {
    title: string;
    roles: readonly { role: StaffRole; label: string; summary: string }[];
  }[] = [
    {
      title: 'Slot Floor & Techs',
      roles: [
        { role: 'attendant', label: '+ Attendant', summary: 'Hand-pays, paper/jams & club pitches' },
        { role: 'green_tech', label: '+ Tech 0', summary: 'Entry slot tech (learns faults on floor)' },
        { role: 'lead_tech', label: '+ Lead Tech', summary: 'All faults, escalations & +2 BW' },
        { role: 'bench_tech', label: '+ Bench Tech', summary: 'Core refurb, auto-restock & +2 BW' },
      ],
    },
    {
      title: 'Casino Support',
      roles: [
        { role: 'cage_cashier', label: '+ Cashier', summary: 'Main Cage buffer & faster hand-pays' },
        { role: 'cocktail_server', label: '+ Server', summary: 'Service Bar passive drinks & mood lift' },
        { role: 'club_host', label: '+ Club Host', summary: 'Club Desk passive & boosted enrollment' },
      ],
    },
  ];
  for (const group of hireGroups) {
    const groupEl = createEl('div', 'hud-hire-group');
    groupEl.append(createEl('span', 'hud-hire-group-label', group.title));
    const gridEl = createEl('div', 'hud-drawer-grid');
    for (const { role, label, summary } of group.roles) {
      const btn = createEl('button', 'hud-btn hud-drawer-hire-btn hud-hire-btn', `${label} (${currencyFmt.format(HIRE_COSTS[role])})`);
      btn.type = 'button';
      btn.dataset.role = role;
      btn.dataset.tooltip = `${summary} · Wage $${ROLE_DEFAULTS[role].wagePerHour}/cyc`;
      btn.addEventListener('click', () => {
        const name = hireCounter < HUD_CONFIG.techNames.length ? HUD_CONFIG.techNames[hireCounter] : `Staff ${hireCounter + 1}`;
        if (callbacks.onHireTech(name, role)) { hireCounter += 1; announce(`Hired ${name} (${label.slice(2)})`); }
        else announce(`Insufficient cash to hire ${label.slice(2)}`);
      });
      gridEl.append(btn);
    }
    groupEl.append(gridEl);
    hirePanel.append(groupEl);
  }
  const selectStaffTab = (tab: 'roster' | 'hire' | 'discipline' | 'logs'): void => {
    staffRosterTabBtn.setAttribute('aria-pressed', String(tab === 'roster'));
    staffHireTabBtn.setAttribute('aria-pressed', String(tab === 'hire'));
    staffDiscTabBtn.setAttribute('aria-pressed', String(tab === 'discipline'));
    staffLogsTabBtn.setAttribute('aria-pressed', String(tab === 'logs'));
    staffPanel.element.hidden = tab !== 'roster';
    hirePanel.hidden = tab !== 'hire';
    disciplineLogView.element.hidden = tab !== 'discipline';
    staffLogView.element.hidden = tab !== 'logs';
  };
  staffRosterTabBtn.addEventListener('click', () => selectStaffTab('roster'));
  staffHireTabBtn.addEventListener('click', () => selectStaffTab('hire'));
  staffDiscTabBtn.addEventListener('click', () => selectStaffTab('discipline'));
  staffLogsTabBtn.addEventListener('click', () => selectStaffTab('logs'));
  staffTabs.append(staffRosterTabBtn, staffHireTabBtn, staffDiscTabBtn, staffLogsTabBtn);
  staffDrawer.body.append(staffTabs, staffPanel.element, hirePanel, disciplineLogView.element, staffLogView.element);
  selectStaffTab('roster');

  // Drawer 3: Ops (Tickets / Parts / Analytics / Log)
  const opsDrawer = drawers.createDrawer('hud-drawer-ops', 'Operations');
  const opsTabs = createEl('div', 'hud-drawer-tabs hud-drawer-tabs-4');
  const ticketsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Tickets (0)');
  const partsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Parts');
  const analyticsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Analytics');
  const logTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Log');
  ticketsTabBtn.type = partsTabBtn.type = analyticsTabBtn.type = logTabBtn.type = 'button';
  ticketsTabBtn.dataset.tooltip = 'Open faults, escalations, and priority queue';
  partsTabBtn.dataset.tooltip = 'Part stock, Core Bin refurbishing, orders, and auto-restock';
  analyticsTabBtn.dataset.tooltip = 'Floor KPIs, Actual vs. Theo charts, and cabinet leaderboard';
  logTabBtn.dataset.tooltip = 'Chronological floor events, payouts, and compliance log';
  const selectOpsTab = (tab: 'tickets' | 'parts' | 'analytics' | 'log'): void => {
    ticketsTabBtn.setAttribute('aria-pressed', String(tab === 'tickets'));
    partsTabBtn.setAttribute('aria-pressed', String(tab === 'parts'));
    analyticsTabBtn.setAttribute('aria-pressed', String(tab === 'analytics'));
    logTabBtn.setAttribute('aria-pressed', String(tab === 'log'));
    ticketQueue.element.hidden = tab !== 'tickets';
    partsPanel.element.hidden = tab !== 'parts';
    analyticsPanel.element.hidden = tab !== 'analytics';
    floorLogView.element.hidden = tab !== 'log';
  };
  ticketsTabBtn.addEventListener('click', () => selectOpsTab('tickets'));
  partsTabBtn.addEventListener('click', () => selectOpsTab('parts'));
  analyticsTabBtn.addEventListener('click', () => selectOpsTab('analytics'));
  logTabBtn.addEventListener('click', () => selectOpsTab('log'));
  opsTabs.append(ticketsTabBtn, partsTabBtn, analyticsTabBtn, logTabBtn);
  opsDrawer.body.append(opsTabs, ticketQueue.element, partsPanel.element, analyticsPanel.element, floorLogView.element);
  selectOpsTab('tickets');

  // Drawer 4: Policies & Compliance (Policies | Dispatch | Audits)
  const policiesDrawer = drawers.createDrawer('hud-drawer-policies', 'Policies');
  const policiesTabs = createEl('div', 'hud-drawer-tabs hud-drawer-tabs-3');
  const policiesMainTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Policies');
  const dispatchTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Dispatch');
  const auditsTabBtn = createEl('button', 'hud-btn hud-drawer-tab', 'Audits (0)');
  policiesMainTabBtn.type = dispatchTabBtn.type = auditsTabBtn.type = 'button';
  policiesMainTabBtn.dataset.tooltip = 'Toggle floor automation & compliance policies using Management Bandwidth';
  dispatchTabBtn.dataset.tooltip = 'Assign which tilts attendants handle silently vs. radio a slot tech';
  auditsTabBtn.dataset.tooltip = 'Review past internal and Gaming audit reports';
  const dispatchPanel = createDispatchPanel({
    onSetAttendantFirstDispatch: (enabled) => {
      callbacks.onSetAttendantFirstDispatch?.(enabled);
      announce(enabled ? 'Attendant-first triage enabled' : 'Attendant-first triage disabled');
    },
    onSetAttendantResponsibility: (faultId, att) => {
      callbacks.onSetAttendantResponsibility?.(faultId, att);
      announce(`Updated ${faultId.replaceAll('_', ' ')} -> ${att ? 'Attendant' : 'Tech'}`);
    },
    onResetDefaults: () => {
      callbacks.onResetDispatchResponsibilities?.();
      announce('Reset dispatch responsibilities to defaults');
    },
  });
  const auditLogView = createAuditLogView({
    onOpenReport: (report) => auditReportModal.open(report, latestSweepContext),
  });
  const policiesPanel = createPoliciesPanel({
    onSetPolicy: (key, value) => callbacks.onSetFloorPolicy?.(key, value),
    onRunInternalAudit: () => {
      announce(
        callbacks.onRunInternalAudit?.()
          ? 'Internal compliance audit started'
          : 'No eligible Lead/Tech II available for audit',
      );
    },
    onSweepCoinTests: () => {
      const queued = callbacks.onSweepCoinTests?.() ?? 0;
      announce(
        queued > 0
          ? `Queued coin test sweep on ${queued} cabinet(s)`
          : 'No eligible cabinets queued for coin test sweep',
      );
    },
    onScheduleInspector: (t) => {
      announce(
        callbacks.onScheduleInspector?.(t)
          ? 'Gaming inspector scheduled'
          : 'Cannot schedule Gaming inspector right now',
      );
    },
    onDismissInspector: () => {
      announce(
        callbacks.onDismissInspector?.()
          ? 'Dismissed Gaming inspector early (+Gaming Rep)'
          : 'Cannot dismiss Gaming inspector right now',
      );
    },
    onFocusMachine: focusMachineFromDrawer,
  });
  const selectPoliciesTab = (tab: 'policies' | 'dispatch' | 'audits'): void => {
    policiesMainTabBtn.setAttribute('aria-pressed', String(tab === 'policies'));
    dispatchTabBtn.setAttribute('aria-pressed', String(tab === 'dispatch'));
    auditsTabBtn.setAttribute('aria-pressed', String(tab === 'audits'));
    policiesPanel.element.hidden = tab !== 'policies';
    dispatchPanel.element.hidden = tab !== 'dispatch';
    auditLogView.element.hidden = tab !== 'audits';
  };
  policiesMainTabBtn.addEventListener('click', () => selectPoliciesTab('policies'));
  dispatchTabBtn.addEventListener('click', () => selectPoliciesTab('dispatch'));
  auditsTabBtn.addEventListener('click', () => selectPoliciesTab('audits'));
  policiesTabs.append(policiesMainTabBtn, dispatchTabBtn, auditsTabBtn);
  policiesDrawer.body.append(policiesTabs, policiesPanel.element, dispatchPanel.element, auditLogView.element);
  selectPoliciesTab('policies');

  // Cabinet Inspector & live status banner
  const statusEl = createEl('div', 'hud-status');
  statusEl.setAttribute('role', 'status');
  statusEl.hidden = true;
  const statusTextEl = createEl('span', 'hud-status-text');
  const statusRotateBtn = createEl('button', 'hud-btn hud-status-rotate', `↻ Rotate (${currentPlacementFacing})`);
  statusRotateBtn.type = 'button';
  statusRotateBtn.hidden = true;
  statusRotateBtn.dataset.tooltip = 'Rotate cabinet front facing (Hotkey: R)';
  const statusCancelBtn = createEl('button', 'hud-btn hud-status-cancel', '✕ Cancel');
  statusCancelBtn.type = 'button';
  statusCancelBtn.hidden = true;
  statusCancelBtn.dataset.tooltip = 'Cancel build or move (Esc / Right-click)';
  statusCancelBtn.setAttribute('aria-label', 'Cancel build or move');
  statusEl.append(statusTextEl, statusRotateBtn, statusCancelBtn);

  const rotatePlacementFacing = (): void => {
    currentPlacementFacing = rotateFacing(currentPlacementFacing);
    callbacks.onPlacementFacingChange?.(currentPlacementFacing);
    statusRotateBtn.textContent = `↻ Rotate (${currentPlacementFacing})`;
    if (currentPlacementMode === 'cabinet') {
      announce(`Placing ${CABINET_TYPE_DEFS[currentPlacementCabinetType].label} • ${formatDenom(currentPlacementDenom)} (Facing ${currentPlacementFacing})`);
    } else if (currentPlacementMode === 'deploy_stored' || currentPlacementMode === 'move_machine') {
      announce(`Tap an empty tile to place cabinet (Facing ${currentPlacementFacing})`);
    } else if (currentPlacementMode === 'place_room' || currentPlacementMode === 'move_room') {
      callbacks.onRotateRoomPreview?.();
      announce(`Rotated room footprint (Door ${currentPlacementFacing})`);
    }
  };
  statusRotateBtn.addEventListener('click', rotatePlacementFacing);

  const cancelPlacement = (): void => {
    if (currentPlacementMode === null) return;
    setPlacementMode(null);
    callbacks.onPlacementModeChange(null);
    buildDrawer.close();
  };
  statusCancelBtn.addEventListener('click', cancelPlacement);

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (document.querySelector('dialog[open]')) return;
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (event.key === 'Escape' && currentPlacementMode !== null) {
      event.preventDefault();
      cancelPlacement();
    } else if ((event.key === 'r' || event.key === 'R') && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (
        currentPlacementMode === 'cabinet' ||
        currentPlacementMode === 'deploy_stored' ||
        currentPlacementMode === 'move_machine' ||
        currentPlacementMode === 'place_room' ||
        currentPlacementMode === 'move_room'
      ) {
        event.preventDefault();
        rotatePlacementFacing();
      } else {
        callbacks.onRotateSelectedCabinet?.();
      }
    }
  };
  window.addEventListener('keydown', handleKeyDown);
  const inspector = createCabinetInspector({
    onPrioritize: (id) => { if (callbacks.onPrioritizeMachine?.(id)) announce(`Priority dispatch queued for ${id}`); },
    onTogglePower: (id) => announce(callbacks.onTogglePower?.(id) ? `Toggled power on ${id}` : `Cannot toggle power on ${id} right now`),
    onMove: (id) => callbacks.onMoveMachine?.(id),
    onStore: (id) => announce(callbacks.onStoreMachine?.(id) ? `Queued ${id.toUpperCase()} for removal` : `Cannot remove ${id.toUpperCase()} right now`),
    onScheduleInspector: (t) => announce(callbacks.onScheduleInspector?.(t) ? (t === 'EMERGENCY' ? 'Emergency Gaming call-in submitted' : 'Gaming inspector scheduled') : 'Cannot schedule inspector right now'),
    onDismissInspector: () => announce(callbacks.onDismissInspector?.() ? 'Dismissed Gaming inspector early (+Gaming Rep)' : 'Cannot dismiss Gaming inspector right now'),
    onStartManualDiagnosis: (d) => diagnosticModal.open(d),
    onSwapFromDonor: (t, d) => announce(callbacks.onSwapFromDonor?.(t, d) ? `Swaptronics: ${d.toUpperCase()} → ${t.toUpperCase()}` : 'Swaptronics failed'),
    onRestoreDonor: (id) => announce(callbacks.onRestoreDonor?.(id) ? `Restored ${id.toUpperCase()}` : 'Missing stock'),
    onTagOos: (id, reason) => announce(callbacks.onTagOos?.(id, reason) ? `Tagged ${id.toUpperCase()} Out of Service` : `Cannot tag ${id.toUpperCase()} OOS`),
    onClearOos: (id) => announce(callbacks.onClearOos?.(id) ? `Returned ${id.toUpperCase()} to service` : `Cannot clear OOS on ${id.toUpperCase()}`),
    onRequestMachineOos: (id, mode) => {
      const res = callbacks.onRequestMachineOos?.(id, mode);
      if (!res) return;
      if (res.outcome === 'queued') {
        announce(`${id.toUpperCase()} queued for OOS after current guest leaves`);
      } else if (res.outcome === 'oos_now') {
        announce(
          res.forcedByBlocker
            ? `${id.toUpperCase()} placed OOS immediately (blocker/compliance hold)`
            : `Placed ${id.toUpperCase()} Out of Service`,
        );
      } else if (res.outcome === 'already_oos') {
        announce(`${id.toUpperCase()} is already Out of Service`);
      } else {
        announce(res.reason ?? `Cannot place ${id.toUpperCase()} OOS`);
      }
    },
    onCancelPendingOos: (id) => announce(
      callbacks.onCancelPendingOos?.(id)
        ? `Cancelled pending OOS on ${id.toUpperCase()}`
        : `No pending OOS on ${id.toUpperCase()}`,
    ),
    onDispatchTech: (techId, machineId) => announce(callbacks.onDispatchTech?.(techId, machineId) ? `Dispatched staff to ${machineId.toUpperCase()}` : `Cannot dispatch to ${machineId.toUpperCase()}`),
    onRunCoinTest: (id) => announce(callbacks.onRunCoinTest?.(id) ? `Queued coin test on ${id.toUpperCase()}` : 'Coin test already queued or unavailable'),
    onForceReopen: (id) => announce(callbacks.onForceReopen?.(id) ? `Gaming violation! ${id.toUpperCase()} reopened without coin test` : 'Cannot reopen right now'),
    onRequestMachineAudit: (id, mode, forceClearSeat, deferUntilGuestLeaves) => {
      const res = callbacks.onRequestMachineAudit?.(id, mode, forceClearSeat, deferUntilGuestLeaves);
      if (!res) return;
      if (!res.ok) announce(res.reason ?? 'Cannot audit cabinet right now');
      else if (res.pendingOos) {
        announce(`${mode === 'audit_only' ? 'Spot audit' : 'Audit & remediate'} queued after guest leaves ${id.toUpperCase()}`);
      } else announce(`${mode === 'audit_only' ? 'Spot audit' : 'Audit & remediate'} ${res.queued ? 'queued' : 'dispatched'} for ${id.toUpperCase()}`);
    },
    onCancelMachineAudit: (id) => announce(callbacks.onCancelMachineAudit?.(id) ? `Cancelled audit on ${id.toUpperCase()}` : 'No pending audit'),
    onRotate: (id) => callbacks.onRotateCabinet?.(id),
    onSetParHold: (id, pct) => {
      if (callbacks.onSetParHold?.(id, pct)) {
        announce(`Updated Par/Hold on ${id.toUpperCase()} — Coin Test required`);
      }
    },
    onSetDenom: (id, denom) => {
      if (callbacks.onSetDenom?.(id, denom)) {
        announce(`Updated denom on ${id.toUpperCase()} to ${formatDenom(denom)} — Coin Test required`);
      }
    },
    onKickGuest: (id) => {
      if (callbacks.onKickGuest?.(id)) announce(`Cleared seat on ${id.toUpperCase()}`);
    },
    onClose: () => callbacks.onCloseInspector?.(),
  });

  // Bottom bar: lean 3-button management navigation
  const bottomWrap = createEl('div', 'hud-bottom-wrap');
  const bottomBar = createEl('nav', 'hud-bottom-bar');
  bottomBar.setAttribute('aria-label', 'Management controls');

  const buildNavBtn = createEl('button', 'hud-btn hud-nav-btn', 'Build');
  const staffNavBtn = createEl('button', 'hud-btn hud-nav-btn');
  const staffNavBadge = createEl('span', 'hud-nav-badge', '(0)');
  staffNavBtn.append(createEl('span', undefined, 'Staff'), staffNavBadge);
  const opsNavBtn = createEl('button', 'hud-btn hud-nav-btn');
  const opsNavBadge = createEl('span', 'hud-nav-badge', '(0)');
  opsNavBtn.append(createEl('span', undefined, 'Ops'), opsNavBadge);
  const policiesNavBtn = createEl('button', 'hud-btn hud-nav-btn');
  const policiesNavBadge = createEl('span', 'hud-nav-badge', '(0/0)');
  policiesNavBtn.append(createEl('span', undefined, 'Policies'), policiesNavBadge);
  buildNavBtn.type = staffNavBtn.type = opsNavBtn.type = policiesNavBtn.type = 'button';
  buildNavBtn.dataset.tooltip = 'Build cabinets, Parts Cages, and Casino Rooms';
  staffNavBtn.dataset.tooltip = 'Manage staff roster, hiring, shifts, priorities, and discipline';
  opsNavBtn.dataset.tooltip = 'View open tickets, Parts Cage stock, Floor Analytics, and Activity Log';
  policiesNavBtn.dataset.tooltip = 'Configure Floor Policies, Management Bandwidth, and Compliance Audits';

  buildDrawer.bindTrigger(buildNavBtn);
  staffDrawer.bindTrigger(staffNavBtn);
  opsDrawer.bindTrigger(opsNavBtn);
  policiesDrawer.bindTrigger(policiesNavBtn);
  bottomBar.append(buildNavBtn, staffNavBtn, opsNavBtn, policiesNavBtn);

  const entityCard = createEntityCard({
    onSendToRest: (id) => { if (callbacks.onSendToRest?.(id)) announce('Sent staff member to break room'); },
    onRecallTech: (id) => { if (callbacks.onRecallTech?.(id)) announce('Recalled staff member back to the floor'); },
    onCancelOverride: (id) => { if (callbacks.onCancelOverride?.(id)) announce('Returned staff member to autonomous mode'); },
    onPromoteStaff: (id, branch) => {
      if (callbacks.onPromoteStaff?.(id, branch)) announce('Staff member promoted from within!');
      else announce('Promotion requirements not met yet');
    },
    onSuspendStaff: (id) => { if (callbacks.onSuspendStaff?.(id)) announce('Staff member suspended'); },
    onReinstateStaff: (id) => { if (callbacks.onReinstateStaff?.(id)) announce('Staff member reinstated'); },
    onPairTechs: (traineeId, mentorId) => announce(callbacks.onPairTechs?.(traineeId, mentorId) ? 'Techs paired for shadowing' : 'Cannot pair those techs'),
    onUnpairTech: (id) => { callbacks.onUnpairTech?.(id); announce('Tech unpaired'); },
    onClearDiscipline: (id) => { if (callbacks.onClearDiscipline?.(id)) announce('Cleared 1 discipline step'); },
    onMoveTaskPriority: (id, cat, dir) => callbacks.onMoveTaskPriority?.(id, cat, dir),
    onToggleTaskPriority: (id, cat) => callbacks.onToggleTaskPriority?.(id, cat),
    onLocateTech: (id) => callbacks.onFocusTech?.(id),
    onOfferPlayersClub: (id) => {
      const res = callbacks.onOfferPlayersClub?.(id);
      if (res) announce(res.joined ? `Players Club enrolled: ${res.playerName ?? 'Member'}!` : (res.reason ?? 'Guest declined'));
    },
    onIssueComp: (id, kind) => {
      if (callbacks.onIssueComp?.(id, kind)) announce(`Issued ${kind.replace('_', ' ')} comp`);
      else announce('Cannot issue comp (tier or cash)');
    },
    onKickGuest: (id) => {
      if (callbacks.onKickGuest?.(id)) announce(`Cleared seat on ${id.toUpperCase()}`);
    },
    onOpenStaffRoster: () => staffDrawer.open(),
    onFocusMachine: (id) => callbacks.onFocusMachine?.(id),
    onScheduleInspector: (t) => announce(callbacks.onScheduleInspector?.(t) ? 'Gaming inspector visit extended' : 'Cannot extend Gaming visit'),
    onDismissInspector: () => announce(callbacks.onDismissInspector?.() ? 'Dismissed Gaming inspector early (+Gaming Rep)' : 'Cannot dismiss Gaming inspector right now'),
    onOpenPartsPanel: () => { selectOpsTab('parts'); opsDrawer.open(); },
    onMoveCage: (pos) => callbacks.onMoveCage?.(pos),
    onStoreCage: (pos) => {
      if (callbacks.onStoreCage?.(pos)) announce('Stashed Parts Cage in backroom');
      else announce('Cannot stash Parts Cage');
    },
    onMoveRoom: (roomId) => callbacks.onMoveRoom?.(roomId),
    onResizeRoom: (roomId, w, h) => {
      const res = callbacks.onResizeRoom?.(roomId, w, h);
      if (res?.ok) announce(`Resized ${roomId.replaceAll('_', ' ')} to ${w}×${h}`);
      else announce(res?.reason ?? 'Cannot resize room');
    },
    onRotateRoomDoor: (roomId) => {
      const res = callbacks.onRotateRoomDoor?.(roomId);
      if (res?.ok) announce(`Rotated doorway on ${roomId.replaceAll('_', ' ')}`);
      else announce(res?.reason ?? 'Cannot rotate doorway');
    },
    onStartSetRoomDoor: (roomId) => callbacks.onStartSetRoomDoor?.(roomId),
    onReturnRoomToBlueprint: (roomId) => {
      const res = callbacks.onReturnRoomToBlueprint?.(roomId);
      if (res?.ok) announce(`Returned room to blueprint (+$${res.refund.toLocaleString()})`);
      else announce(res?.reason ?? 'Cannot return room to blueprint');
    },
    onClose: () => callbacks.onCloseEntityCard?.(),
  });

  bottomWrap.append(inspector.element, entityCard.element, statusEl, bottomBar);
  overlay.append(topRow, tickerStack, bottomWrap);
  mountTarget.append(overlay, fpsPill, buildDrawer.element, staffDrawer.element, opsDrawer.element, policiesDrawer.element, settingsDrawer.element, diagnosticModal.element, auditReportModal.element);
  if (debugDrawer) mountTarget.append(debugDrawer.element);
  if (audioDebugDrawer) mountTarget.append(audioDebugDrawer.element);

  function setPlacementMode(mode: PlacementMode, message?: string, facing?: CabinetFacing): void {
    currentPlacementMode = mode;
    if (facing !== undefined) currentPlacementFacing = facing;
    for (const ct of CABINET_TYPES) {
      buildTypeBtns.get(ct)?.setAttribute('aria-pressed', String(mode === 'cabinet' && currentPlacementCabinetType === ct));
    }
    partsBtn.setAttribute('aria-pressed', String(mode === 'parts_cage'));
    storageBtn.setAttribute('aria-pressed', String(mode === 'deploy_stored'));
    placeCageBtn.setAttribute('aria-pressed', String(mode === 'place_stored_cage'));
    cancelPlaceBtn.hidden = mode === null;
    statusEl.dataset.placement = String(mode !== null);
    statusCancelBtn.hidden = mode === null;
    const isRotateMode =
      mode === 'cabinet' ||
      mode === 'deploy_stored' ||
      mode === 'move_machine' ||
      mode === 'place_room' ||
      mode === 'move_room';
    statusRotateBtn.hidden = !isRotateMode;
    statusRotateBtn.dataset.tooltip =
      mode === 'place_room' || mode === 'move_room'
        ? 'Rotate room footprint & doorway (Hotkey: R)'
        : 'Rotate cabinet front facing (Hotkey: R)';
    statusRotateBtn.textContent = `↻ Rotate (${currentPlacementFacing})`;
    if (message) announce(message);
    else if (mode === 'cabinet') announce(`Tap an empty tile to place ${CABINET_TYPE_DEFS[currentPlacementCabinetType].label} • ${formatDenom(currentPlacementDenom)} (Facing ${currentPlacementFacing})`);
    else if (mode === 'parts_cage') announce('Tap an empty floor tile to place a parts cage');
    else if (mode === 'deploy_stored') announce(`Tap an empty tile to deploy cabinet (Facing ${currentPlacementFacing})`);
    else if (mode === 'place_stored_cage') announce('Tap an empty floor tile to place a stored Parts Cage');
    else if (mode === 'move_machine') announce(`Tap an empty tile to move cabinet (Facing ${currentPlacementFacing})`);
    else if (mode === 'move_cage') announce('Tap an empty floor tile to move Parts Cage');
    else if (mode === 'place_room') announce(`Tap an open area to place room (Door ${currentPlacementFacing} · R to rotate)`);
    else if (mode === 'move_room') announce(`Tap an open area to move room (Door ${currentPlacementFacing} · R to rotate)`);
    else if (mode === 'set_room_door') announce('Tap a highlighted edge tile to place doorway');
    else {
      if (statusTimer !== undefined) { window.clearTimeout(statusTimer); statusTimer = undefined; }
      statusEl.hidden = true;
      statusTextEl.textContent = '';
    }
  }

  function announce(message: string): void {
    if (statusTimer !== undefined) { window.clearTimeout(statusTimer); statusTimer = undefined; }
    statusTextEl.textContent = message; statusEl.hidden = false;
    if (currentPlacementMode === null) {
      statusTimer = window.setTimeout(() => { statusEl.hidden = true; statusTextEl.textContent = ''; statusTimer = undefined; }, HUD_CONFIG.statusClearDelayMs);
    }
  }

  function updateHud(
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
  ): void {
    cashStat.valueEl.textContent = currencyFmt.format(snapshot.cash);
    repStat.valueEl.textContent = String(Math.round(snapshot.reputation));
    if (analytics) {
      moodStat.valueEl.textContent = `${Math.round(analytics.summary.floorAvgHappiness)}%`;
    }
    activeStat.valueEl.textContent = String(snapshot.activeMachines);
    faultedStat.valueEl.textContent = String(snapshot.faultedMachines);
    faultedStat.root.dataset.alert = String(snapshot.faultedMachines > 0);
    storedCount = snapshot.storedMachines;
    storedCageCount = snapshot.storedCages;
    storageBtn.textContent = `Storage (${storedCount})`;
    placeCageBtn.textContent = `Place Cage (${storedCageCount})`;
    placeCageBtn.hidden = storedCageCount <= 0;

    const shiftMod = SHIFT_MODIFIERS[snapshot.shiftName];
    shiftChip.dataset.shift = snapshot.shiftName;
    shiftChipText.textContent = `D${snapshot.shiftDay} • ${SHIFT_LABELS[snapshot.shiftName]}`;
    const shiftRemaining = Math.max(0, snapshot.shiftDurationSec - snapshot.shiftElapsedSec);
    shiftRing.update(
      shiftRemaining,
      Math.max(1, snapshot.shiftDurationSec),
      snapshot.shiftName === 'swing' ? 'warn' : snapshot.shiftName === 'graveyard' ? 'gold' : 'accent',
    );
    shiftChip.dataset.tooltip = `${shiftMod.label} · ${Math.ceil(shiftRemaining)}s remaining`;

    const activeEvents =
      snapshot.activeEvents.length > 0
        ? snapshot.activeEvents
        : snapshot.activeEvent
          ? [snapshot.activeEvent]
          : [];
    const seenEventIds = new Set<FloorEventId>();
    for (const ev of activeEvents) {
      seenEventIds.add(ev.id);
      const def = FLOOR_EVENT_DEFS[ev.id];
      const rem = Math.max(0, Math.ceil(ev.remainingSec));
      const mm = String(Math.floor(rem / 60)).padStart(2, '0');
      const ss = String(rem % 60).padStart(2, '0');
      const ringTone = ev.id === 'POWER_FLICKER' || ev.id === 'AUDIT_WAVE' ? 'purple' : ev.id === 'VIP_SURGE' ? 'gold' : 'warn';
      let ref = eventChipRefs.get(ev.id);
      if (!ref) {
        const chip = createEl('span', 'hud-event-chip');
        const ring = createTimerRing({ size: 16, showText: false, tone: 'warn', ariaLabel: 'Active floor event timer' });
        const text = createEl('span', 'hud-event-chip-text', '');
        chip.append(ring.element, text);
        eventChipsWrap.append(chip);
        ref = { chip, ring, text };
        eventChipRefs.set(ev.id, ref);
      }
      ref.chip.dataset.event = ev.id;
      ref.ring.update(ev.remainingSec, Math.max(1, ev.durationSec), ringTone);
      ref.text.textContent = `${def.icon} ${ev.name.toUpperCase()} • ${mm}:${ss}`;
      ref.chip.dataset.tooltipTitle = `${def.icon} ${ev.name}`;
      ref.chip.dataset.tooltip = `${ev.summary} (${mm}:${ss} remaining)`;
    }
    for (const [id, ref] of eventChipRefs.entries()) {
      if (!seenEventIds.has(id)) {
        ref.chip.remove();
        eventChipRefs.delete(id);
      }
    }
    eventChipsWrap.hidden = seenEventIds.size === 0;

    const moodVal = Math.round(snapshot.gamingMood);
    const fineMult = getGamingFineMultiplier({ gamingMood: snapshot.gamingMood });
    const tierTitle =
      snapshot.gamingMoodTier === 'cooperative'
        ? 'Cooperative'
        : snapshot.gamingMoodTier === 'cautious'
          ? 'Cautious'
          : 'Annoyed';
    const baseLabel = snapshot.waitingForGaming > 0 && !snapshot.suppressGamingAlert
      ? `G:${moodVal} (${snapshot.waitingForGaming})`
      : `G:${moodVal}`;
    gamingMoodChip.dataset.tier = snapshot.gamingMoodTier;
    gamingMoodChip.dataset.status = snapshot.inspectorStatus;
    gamingMoodChip.dataset.tooltipTitle = 'Gaming';
    if (snapshot.inspectorStatus === 'IDLE') {
      boardRing.element.hidden = true;
      gamingChipText.textContent = baseLabel;
      gamingMoodChip.dataset.tooltip = `Gaming Rep: ${moodVal} (${tierTitle} · ${fineMult}× fines) · ${snapshot.waitingForGaming} waiting to batch`;
    } else {
      boardRing.element.hidden = false;
      boardRing.update(
        snapshot.inspectorTimerSec,
        snapshot.inspectorTotalSec,
        snapshot.inspectorStatus === 'ON_SITE' ? 'gold' : 'warn',
      );
      const timerSec = Math.ceil(snapshot.inspectorTimerSec);
      const statusTag = snapshot.inspectorStatus === 'SCHEDULED' ? `ETA ${timerSec}s` : `ON-SITE ${timerSec}s`;
      gamingChipText.textContent = `${baseLabel} · ${statusTag}`;
      const inspDetail = snapshot.inspectorStatus === 'SCHEDULED'
        ? `Inspector ETA ${timerSec}s`
        : `Inspector ON-SITE (${timerSec}s left)`;
      gamingMoodChip.dataset.tooltip = `${inspDetail} · Gaming Rep: ${moodVal} (${tierTitle} · ${fineMult}× fines) · ${snapshot.waitingForGaming} waiting`;
    }

    const tSummary = ticketQueue.update(tickets);
    const pSummary = partsInventory
      ? partsPanel.update(partsInventory, partOrders ?? [], cageCountOnFloor ?? 1, restock, snapshot.partPriceMultiplier)
      : { outCount: 0, orderCount: 0, coreCount: 0 };
    const sSummary = staff ? staffPanel.update(staff, snapshot.maxPrioritySlots) : { count: snapshot.techCount, tiredCount: 0 };
    const discEntries = disciplineLog ?? [];
    disciplineLogView.update(discEntries, staff ?? []);
    if (simState) staffLogView.update(simState);
    staffRosterTabBtn.textContent = `Roster (${sSummary.count})`;
    staffDiscTabBtn.textContent = `Discipline (${discEntries.length})`;
    const aSummary = analytics
      ? analyticsPanel.update(analytics, shiftRecaps, metricsHistory ?? [], opsKpis)
      : { flaggedCount: 0, donorCount: 0 };
    floorLogView.update(activityLog ?? []);
    const auditEntries = auditLog ?? [];
    auditLogView.update(auditEntries);
    auditsTabBtn.textContent = `Audits (${auditEntries.length})`;
    const latestAudit = auditEntries.length > 0 ? auditEntries[auditEntries.length - 1] : null;
    const latestInternalAudit =
      [...auditEntries].reverse().find((e) => e.kind === 'internal') ?? null;
    const sweepContext = {
      batchEnabled: Boolean(policies?.effective.batchCoinTest),
      pendingCoinTests: snapshot.pendingCoinTests,
    };
    latestSweepContext = sweepContext;
    if (!auditInitialized) {
      auditInitialized = true;
      lastSeenAuditId = latestAudit?.id ?? null;
    } else if (latestAudit && latestAudit.id !== lastSeenAuditId) {
      lastSeenAuditId = latestAudit.id;
      if (latestAudit.kind === 'internal' && (latestAudit.escalatedToCoinTest ?? 0) > 0) {
        const finePart = (latestAudit.fineOosEscalated ?? 0) > 0
          ? ` (${latestAudit.fineOosEscalated} from fine-OOS)`
          : '';
        announce(`Internal audit escalated ${latestAudit.escalatedToCoinTest} cab(s) to Coin Test${finePart}`);
      }
      auditReportModal.open(latestAudit, sweepContext);
    }
    if (rooms) {
      roomsPanel.update(rooms, snapshot.cash);
      const unlockedCount = rooms.filter((r) => r.unlocked).length;
      buildRoomsTabBtn.textContent = `Rooms (${unlockedCount}/${rooms.length})`;
    }
    if (simState) dispatchPanel.update(simState);
    if (policies) {
      policiesPanel.update(
        policies,
        snapshot.gamingMood,
        snapshot.waitingForGaming,
        snapshot.internalAuditActive,
        snapshot.inspectorStatus,
        canDismissGaming,
        snapshot.pendingCoinTests,
        latestInternalAudit,
        flaggedMachines ?? [],
      );
    }

    ticketsTabBtn.textContent = `Tickets (${tSummary.openCount})`;
    partsTabBtn.textContent = pSummary.outCount > 0
      ? `Parts (${pSummary.outCount}!)`
      : pSummary.orderCount > 0
        ? `Parts (${pSummary.orderCount})`
        : 'Parts';
    analyticsTabBtn.textContent = aSummary.flaggedCount > 0 ? `Analytics (${aSummary.flaggedCount}!)` : 'Analytics';
    staffNavBadge.textContent = `(${sSummary.count})`;
    staffNavBtn.dataset.alert = String(sSummary.tiredCount > 0);
    opsNavBadge.textContent = `(${tSummary.openCount})`;
    opsNavBtn.dataset.alert = String(tSummary.hasAlert || pSummary.outCount > 0 || aSummary.flaggedCount > 0);
    policiesNavBadge.textContent = `(${snapshot.policyUsed}/${snapshot.policyCapacity})`;
    policiesNavBtn.dataset.alert = String(snapshot.policyOverBandwidth);
    if (debug) latestDebugSnapshot = debug;
    if (debug && debugPanel) {
      debugPanel.update(debug, callbacks.getRenderDiagnostics?.(), currentGraphics.preset);
    }

    const pa = snapshot.paCurrent ?? null;
    if (!currentAudio.paEnabled) {
      activePaKey = null;
      heldPa = null;
      paTickerEl.dataset.speaking = 'false';
      paTickerEl.hidden = true;
    } else if (!pa) {
      activePaKey = null;
      if (heldPa !== null && isPaSpeaking() && getActivePaSpeechId() === heldPa.id && heldPa.key !== dismissedPaKey) {
        paTickerEl.dataset.priority = heldPa.priority;
        paTextEl.textContent = heldPa.text;
        paTickerEl.dataset.speaking = 'true';
        paTickerEl.hidden = false;
      } else {
        heldPa = null;
        paTickerEl.dataset.speaking = 'false';
        paTickerEl.hidden = true;
      }
    } else {
      const nextKey = `${pa.id}@${pa.expiresAt}`;
      activePaKey = nextKey;
      heldPa = { id: pa.id, key: nextKey, text: pa.text, priority: pa.priority };
      if (nextKey !== dismissedPaKey) {
        paTickerEl.dataset.priority = pa.priority;
        paTextEl.textContent = pa.text;
        paTickerEl.dataset.speaking = String(isPaSpeaking() && getActivePaSpeechId() === pa.id);
        paTickerEl.hidden = false;
      } else {
        paTickerEl.dataset.speaking = 'false';
        paTickerEl.hidden = true;
      }
    }
  }

  function updateAudioPrefs(prefs: AudioPrefs): void {
    currentAudio = prefs;
    settingsPanel.updateAudio(prefs);
    controlStrip.setAudioMutedDisplay(prefs.muted);
    if (!prefs.paEnabled) {
      heldPa = null;
      paTickerEl.dataset.speaking = 'false';
      paTickerEl.hidden = true;
    }
    if (!prefs.radioEnabled) {
      radioTickerEl.dataset.speaking = 'false';
      radioTickerEl.hidden = true;
    }
  }

  function updateGraphicsConfig(config: GraphicsConfig): void {
    currentGraphics = config;
    settingsPanel.update(config);
    fpsPill.hidden = !config.showFps;
    if (config.showFps) refreshFpsPill();
  }

  function destroy(): void {
    hudDestroyed = true;
    unsubscribePaSpeaking();
    unsubscribeRadioCaption();
    unsubscribeRadioReadiness();
    unsubscribeAudioDebugOpen?.();
    unsubscribeDebugOpen?.();
    debugPanel?.destroy?.();
    audioDebugPanel?.destroy();
    settingsPanel.destroy();
    window.clearInterval(fpsTimer);
    if (statusTimer !== undefined) window.clearTimeout(statusTimer);
    window.removeEventListener('keydown', handleKeyDown);
    controlStrip.destroy();
    staffPanel.destroy();
    drawers.destroy();
    tooltip.destroy();
    diagnosticModal.close();
    diagnosticModal.element.remove();
    auditReportModal.close();
    auditReportModal.element.remove();
    fpsPill.remove();
    overlay.remove();
  }

  return {
    updateHud,
    updateInspector: (data) => {
      inspector.update(data);
      diagnosticModal.refresh(data);
    },
    updateEntityCard: entityCard.update,
    setSpeedDisplay: controlStrip.setSpeedDisplay,
    setViewModeDisplay: controlStrip.setViewModeDisplay,
    setProjectionDisplay: controlStrip.setProjectionDisplay,
    updateGraphicsConfig,
    updateAudioPrefs,
    setPlacementMode,
    setCanvasHover: (info) => {
      if (info) tooltip.showCanvasHover(info);
      else tooltip.hideCanvasHover();
    },
    announce,
    destroy,
  };
}
