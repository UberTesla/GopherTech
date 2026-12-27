/// <reference types="vite/client" />
import Phaser from 'phaser';
import './ui/styles.css';
import { hasPaClip, initPaVoice, speakPaLine, stopPaSpeech } from './audio/paVoice';
import {
  attachTechToRadioExchange,
  buildFourPartRadioExchange,
  cancelRadioExchange,
  clearRadioClipCache,
  clearStaffVoiceBindings,
  disableNeuralVoices,
  enableNeuralVoices,
  getRadioUseAllVoices,
  initRadioAudio,
  onRadioStatusChange,
  previewRogerBeep,
  prewarmRadioFloor,
  resolveVoiceForStaff,
  setRadioUseAllVoices,
  speakRadioCall,
  speakRadioExchange,
  stopRadioCalls,
  syncRadioStaffRoster,
} from './audio/radioAudio';
import type { RadioExchangeTechInfo } from './audio/radioAudio';
import {
  getAudioPrefs,
  initAudioUnlock,
  playSfx,
  setMuted,
  setPaEnabled,
  setPaIntercomFx,
  setPaVoiceEnabled,
  setPaVolume,
  setRadioEnabled,
  setRadioEnhancedVoices,
  setRadioRogerBeep,
  setRadioVolume,
  setVolume,
} from './audio/sfx';
import { GameScene, RENDER_CONFIG } from './render/GameScene';
import {
  applyGraphicsPreset,
  computeEffectiveDpr,
  detectDefaultGraphicsConfig,
  loadGraphicsConfig,
  readBrowserGraphicsEnv,
  updateGraphicsSetting,
} from './render/graphicsSettings';
import type { GraphicsConfig } from './render/graphicsSettings';
import { isSupportRole } from './sim/roomConfig';
import type { CabinetFacing, CabinetModelId, CabinetType, CasinoRoomId, DenomValue, GridPos } from './sim/types';
import {
  CABINET_TYPE_DEFS,
  CASINO_ROOM_DEFS,
  addStaffNote,
  assignTechToMachine,
  canDismissInspectorEarly,
  cancelMachineAudit,
  cancelPendingOos,
  cancelTechOverride,
  clearDisciplineStep,
  clearMachineOos,
  commandStaffContextually,
  completeDeepDiagnosticCase,
  completeDiagnosticRepair,
  completeManualDiagnosis,
  computeOpsKpis,
  countPartsCages,
  debugAdjustCash,
  debugAdvanceShift,
  debugClearFloorEvent,
  debugClearMetricsHistory,
  debugClearStaffLog,
  debugCompleteMachineAuditNow,
  debugDeliverPartOrders,
  debugDropStaffStamina,
  debugFireWithoutFinal,
  debugFlagMachineMeal,
  debugFlagMultipleCoinTests,
  debugForceBlindSwapBreakage,
  debugForceGuestLeave,
  debugInjectUnflaggedSealIssue,
  debugIssueGamingFine,
  debugJumpToShift,
  debugLogSampleDiscipline,
  debugMarkOosFine,
  debugMasterCoreFaults,
  debugPlayersClubAction,
  debugQueueGracefulOos,
  debugRotateCabinet,
  debugSeedMetricsHistory,
  debugSeedStaffLog,
  debugSetCoinTestOutcome,
  debugSetMachineDenom,
  debugSpawnTieredCrowd,
  formatDenom,
  getEffectiveCabinetType,
  getEffectiveDenom,
  setMachineDenom,
  debugSetEconomyBalance,
  debugSetGamingInspector,
  debugSetGamingMood,
  debugSetPartsStock,
  debugSetPatronHappiness,
  debugSetPrioritySlotCap,
  debugSetReputation,
  debugSimulateVariance,
  debugSpawnAmbiguousTilt,
  debugSpawnArtShowcase,
  debugSpawnDeepCase,
  debugSpawnHappyAnonymousGuest,
  debugSpawnPatronByTier,
  debugSpawnSupportStaff,
  debugSpawnUnpairedTech0,
  debugStaffAction,
  debugTestStaffLogCap,
  debugTimeWarp,
  debugToggleCoinTest,
  debugToggleFreeRoomEdits,
  debugToggleLeadSuspend,
  debugToggleRevealHiddenCause,
  debugTriggerFault,
  debugTriggerFloorEvent,
  debugTriggerHardTilt,
  debugTriggerJackpot,
  debugTriggerJackpotAura,
  debugTriggerRepeatCallNow,
  debugTriggerStumped,
  debugTriggerSurpriseAudit,
  debugUnlockAllRooms,
  debugVerifyRoomPathing,
  deployStoredMachine,
  dismissInspectorEarly,
  emitPaLine,
  findFirstPartsCage,
  forceReopenWithoutCoinTest,
  getDebugSnapshot,
  getEffectivePartParLevels,
  getPolicyBandwidthSnapshot,
  getRoom,
  getRoomsSnapshot,
  getTaskPriority,
  hireTech,
  isAttendantFirstDispatchEnabled,
  issueComp,
  kickGuestFromMachine,
  moveMachine,
  requestMachineOos,
  movePartsCage,
  moveRoom,
  moveTechTaskPriority,
  offerPlayersClub,
  orderPart,
  pairTechs,
  placeRoom,
  placeStoredCage,
  placeTile,
  prioritizeTicket,
  promoteStaff,
  recallTechToFloor,
  recycleBrokenPart,
  reinstateStaff,
  resizeRoom,
  resolveVariantFromUrl,
  requestMachineAudit,
  resetDispatchResponsibilities,
  restoreDonorMachine,
  returnRoomToBlueprint,
  rotateCabinet,
  rotateRoomDoor,
  runCoinTest,
  runDeepDiagnosticAction,
  runDiagnosticAction,
  runInternalAudit,
  scheduleInspector,
  setAttendantFirstDispatch,
  setAttendantResponsibility,
  setAutoRestockEnabled,
  setCabinetParHold,
  setFloorPolicy,
  setMachineOos,
  setPartParLevel,
  setSpeed,
  setStaffShift,
  startDiagnosticSession,
  storeMachine,
  storePartsCage,
  suspendStaff,
  swapPartFromDonor,
  sweepCoinTests,
  toggleMachinePower,
  toggleStaffLogTag,
  toggleTechTaskPriority,
  unlockRoom,
  unpairTech,
} from './sim/world';
import { initHud } from './ui/hud';
import type { PlacementMode } from './ui/hud';

const root = document.getElementById('app');
if (root) {
  root.textContent = '';
  root.style.backgroundColor = RENDER_CONFIG.backgroundHex;
}

document.documentElement.style.margin = '0';
document.documentElement.style.padding = '0';
document.documentElement.style.backgroundColor = RENDER_CONFIG.backgroundHex;
document.body.style.margin = '0';
document.body.style.padding = '0';
document.body.style.overflow = 'hidden';
document.body.style.backgroundColor = RENDER_CONFIG.backgroundHex;

initAudioUnlock();
initPaVoice();
initRadioAudio();
let lastSpokenPaKey: string | null = null;
let lastRadioThemeSig = '';
function syncRadioFloorContext(state: ReturnType<typeof gameScene.getSimState>, forcePrewarm = false): void {
  syncRadioStaffRoster(state.techs);
  const themes = state.machines
    .map((m) => m.spokenName ?? m.themeName ?? '')
    .filter((t) => t.length > 0);
  const uniqueSorted = [...new Set(themes)].sort();
  const sig = uniqueSorted.join('\0');
  if (forcePrewarm || sig !== lastRadioThemeSig) {
    lastRadioThemeSig = sig;
    prewarmRadioFloor(uniqueSorted);
  }
}

onRadioStatusChange((snap) => {
  if (snap.status === 'ready') {
    syncRadioFloorContext(gameScene.getSimState(), true);
  }
});

function applyGraphicsDomClasses(config: GraphicsConfig): void {
  document.documentElement.classList.toggle('gfx-no-hud-fx', !config.hudEffects);
  document.documentElement.classList.toggle('gfx-reduced-motion', config.reducedMotion);
}

const initialGraphics = loadGraphicsConfig(readBrowserGraphicsEnv());
applyGraphicsDomClasses(initialGraphics);

const activeVariant = resolveVariantFromUrl(window.location.search, window.location.pathname);

export const gameScene = new GameScene({ initialGraphics, variant: activeVariant });
syncRadioFloorContext(gameScene.getSimState(), true);

let placementMode: PlacementMode = null;
let placementModelId: CabinetModelId = 'video';
let placementCabinetType: CabinetType = 'video';
let placementDenom: DenomValue = 0.25;
let placementFacing: CabinetFacing = 'S';
let movingMachineId: string | null = null;
let movingCagePos: GridPos | null = null;
let activeRoomId: CasinoRoomId | null = null;
let activeRoomWidth = 2;
let activeRoomHeight = 2;

function syncPlacementPreview(): void {
  if (placementMode === null) {
    gameScene.setPlacementPreview(null);
    return;
  }
  const movingMachine =
    placementMode === 'move_machine' && movingMachineId !== null
      ? gameScene.getSimState().machines.find((m) => m.id === movingMachineId)
      : undefined;
  const activeRoom =
    (placementMode === 'move_room' || placementMode === 'set_room_door') && activeRoomId !== null
      ? getRoom(gameScene.getSimState(), activeRoomId)
      : undefined;
  gameScene.setPlacementPreview({
    mode: placementMode,
    facing: placementFacing,
    modelId: placementModelId,
    cabinetType: placementCabinetType,
    denom: placementDenom,
    ...(placementMode === 'move_machine' && movingMachineId !== null
      ? { sourceMachineId: movingMachineId }
      : {}),
    ...(movingMachine
      ? { anchorPos: { x: movingMachine.pos.x, y: movingMachine.pos.y } }
      : placementMode === 'move_cage' && movingCagePos !== null
        ? { anchorPos: { x: movingCagePos.x, y: movingCagePos.y } }
        : activeRoom
          ? { anchorPos: { x: activeRoom.x, y: activeRoom.y } }
          : {}),
    ...(activeRoomId !== null &&
      (placementMode === 'place_room' || placementMode === 'move_room' || placementMode === 'set_room_door')
      ? { roomId: activeRoomId, roomWidth: activeRoomWidth, roomHeight: activeRoomHeight }
      : {}),
  });
}

function clearActivePlacement(): void {
  placementMode = null;
  movingMachineId = null;
  movingCagePos = null;
  activeRoomId = null;
  gameScene.setPlacementPreview(null);
  hud.setPlacementMode(null);
}

export const hud = initHud({
  initialSpeed: gameScene.getSimState().speed,
  initialViewMode: gameScene.getViewMode(),
  initialProjection: gameScene.getProjection(),
  initialGraphics,
  initialAudio: getAudioPrefs(),
  variant: activeVariant,
  getRenderDiagnostics: () => gameScene.getRenderDiagnostics(),
  onApplyGraphicsPreset: (preset) => {
    const cur = gameScene.getGraphicsConfig();
    const next = applyGraphicsPreset(preset, {
      showFps: cur.showFps,
      reducedMotion: cur.reducedMotion,
    });
    gameScene.applyGraphicsConfig(next);
  },
  onUpdateGraphicsSetting: (key, value) => {
    const next = updateGraphicsSetting(gameScene.getGraphicsConfig(), key, value);
    gameScene.applyGraphicsConfig(next);
  },
  onResetGraphicsAuto: () => {
    const next = detectDefaultGraphicsConfig(readBrowserGraphicsEnv());
    gameScene.applyGraphicsConfig(next);
    hud.announce(`Display reset to Auto (${next.preset})`);
  },
  onSetSpeed: (speed) => {
    setSpeed(gameScene.getSimState(), speed);
    gameScene.notifyHud();
  },
  onSetViewMode: (mode) => gameScene.setViewMode(mode),
  onCycleViewMode: () => gameScene.cycleViewMode(),
  onToggleProjection: () => gameScene.toggleProjection(),
  onRecenterCamera: () => gameScene.recenterCamera(),
  onToggleAudio: (muted) => {
    setMuted(muted);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetAudioVolume: (volume) => {
    setVolume(volume);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetPaEnabled: (enabled) => {
    setPaEnabled(enabled);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetPaVoiceEnabled: (enabled) => {
    setPaVoiceEnabled(enabled);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetPaVolume: (volume) => {
    setPaVolume(volume);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetPaIntercomFx: (enabled) => {
    setPaIntercomFx(enabled);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onTestPaVoice: () => {
    const state = gameScene.getSimState();
    const msg = emitPaLine(state, 'ambient', { priority: 'high', force: true });
    if (msg) {
      lastSpokenPaKey = `${msg.id}@${msg.expiresAt}`;
      const prefs = getAudioPrefs();
      const spoke = speakPaLine(
        { id: msg.id, text: msg.text, priority: msg.priority },
        {
          force: true,
          onError: (reason) => hud.announce(`PA Voice error: ${reason}`),
        },
      );
      gameScene.notifyHud();
      if (spoke) {
        hud.announce('Playing test PA announcement');
      } else {
        const why = prefs.muted
          ? 'Audio is muted'
          : !prefs.paEnabled
            ? 'PA Ticker is off'
            : !prefs.paVoiceEnabled
              ? 'PA Voice is off'
              : prefs.paVolume <= 0
                ? 'PA Volume is 0%'
                : !hasPaClip(msg.id)
                  ? `No recording mapped for ${msg.id}`
                  : 'PA playback blocked';
        hud.announce(`Test PA blocked: ${why}`);
      }
    }
  },
  onSetRadioEnabled: (enabled) => {
    setRadioEnabled(enabled);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetRadioVolume: (volume) => {
    setRadioVolume(volume);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetRadioEnhancedVoices: (enabled) => {
    setRadioEnhancedVoices(enabled);
    hud.updateAudioPrefs(getAudioPrefs());
    if (enabled) {
      enableNeuralVoices((status, err) => {
        if (status === 'ready') {
          hud.announce('Enhanced radio voices ready');
        } else if (status === 'error') {
          hud.announce(`Enhanced voices unavailable (${err ?? 'error'})`);
        }
      });
    } else {
      disableNeuralVoices();
      hud.announce('Switched to standard radio voices');
    }
  },
  onSetRadioRogerBeep: (style) => {
    setRadioRogerBeep(style);
    hud.updateAudioPrefs(getAudioPrefs());
    void previewRogerBeep(style);
  },
  onTestRadio: () => {
    const sampleMachine = gameScene.getSimState().machines[0];
    const prefs = getAudioPrefs();
    if (prefs.muted || !prefs.radioEnabled || prefs.radioVolume <= 0) {
      const why = prefs.muted
        ? 'Audio is muted'
        : !prefs.radioEnabled
          ? 'Radio calls are off'
          : 'Radio volume is 0%';
      hud.announce(`Test Radio blocked: ${why}`);
      return;
    }
    void speakRadioExchange({
      exchangeId: `settings-test-${Math.round(performance.now())}`,
      callerName: 'Sarah',
      tech: { name: 'Mike' },
      themeName: sampleMachine?.themeName ?? 'Dragon Link',
      spokenName: sampleMachine?.spokenName,
      faultId: 'BILL_VAL_JAM',
      force: true,
      onError: (reason) => hud.announce(`Radio error: ${reason}`),
    });
  },
  onPlacementModeChange: (mode) => {
    placementMode = mode;
    if (mode !== 'move_machine') movingMachineId = null;
    if (mode !== 'move_cage') movingCagePos = null;
    syncPlacementPreview();
  },
  onPlacementModelChange: (modelId) => {
    placementModelId = modelId;
    syncPlacementPreview();
  },
  onPlacementCabinetTypeChange: (cabType) => {
    placementCabinetType = cabType;
    syncPlacementPreview();
  },
  onPlacementDenomChange: (denom) => {
    placementDenom = denom;
    syncPlacementPreview();
  },
  onPlacementFacingChange: (facing) => {
    placementFacing = facing;
    syncPlacementPreview();
  },
  onRotateCabinet: (machineId) => {
    const next = rotateCabinet(gameScene.getSimState(), machineId);
    if (next !== null) {
      gameScene.notifyHud();
      hud.announce(`Rotated ${machineId.toUpperCase()} to face ${next}`);
    } else {
      hud.announce('Cabinets can only be rotated while moving or installing');
    }
  },
  onRotateSelectedCabinet: () => {
    const id = gameScene.getSelectedMachineId();
    if (!id) return;
    const next = rotateCabinet(gameScene.getSimState(), id);
    if (next !== null) {
      gameScene.notifyHud();
      hud.announce(`Rotated ${id.toUpperCase()} to face ${next}`);
    } else {
      hud.announce('Cabinets can only be rotated while moving or installing');
    }
  },
  onSetParHold: (machineId, pct) => {
    const ok = setCabinetParHold(gameScene.getSimState(), machineId, pct);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onSetDenom: (machineId, denom) => {
    const ok = setMachineDenom(gameScene.getSimState(), machineId, denom);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onHireTech: (name, role) => {
    const hired = hireTech(gameScene.getSimState(), name, role);
    gameScene.notifyHud();
    return hired !== null;
  },
  onFireTech: (techId) => gameScene.fireStaff(techId),
  onSendToRest: (techId) => gameScene.sendTechToRest(techId),
  onCancelOverride: (techId) => {
    const ok = cancelTechOverride(gameScene.getSimState(), techId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onRecallTech: (techId) => {
    const ok = recallTechToFloor(gameScene.getSimState(), techId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onPromoteStaff: (techId, targetRole) => {
    const ok = promoteStaff(gameScene.getSimState(), techId, targetRole);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onSuspendStaff: (techId) => {
    const ok = suspendStaff(gameScene.getSimState(), techId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onReinstateStaff: (techId) => {
    const ok = reinstateStaff(gameScene.getSimState(), techId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onPairTechs: (traineeId, mentorId) => {
    const ok = pairTechs(gameScene.getSimState(), traineeId, mentorId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onUnpairTech: (techId) => {
    unpairTech(gameScene.getSimState(), techId);
    gameScene.notifyHud();
  },
  onClearDiscipline: (techId) => {
    const next = clearDisciplineStep(gameScene.getSimState(), techId);
    gameScene.notifyHud();
    return next !== null;
  },
  onMoveTaskPriority: (techId, category, direction) => {
    if (moveTechTaskPriority(gameScene.getSimState(), techId, category, direction)) {
      gameScene.notifyHud();
    }
  },
  onToggleTaskPriority: (techId, category) => {
    const next = toggleTechTaskPriority(gameScene.getSimState(), techId, category);
    if (next !== null) gameScene.notifyHud();
  },
  onSetStaffShift: (techId, shift) => {
    if (setStaffShift(gameScene.getSimState(), techId, shift)) {
      gameScene.notifyHud();
    }
  },
  onToggleStaffLogTag: (staffId, entryId, tag) => {
    if (toggleStaffLogTag(gameScene.getSimState(), staffId, entryId, tag)) {
      gameScene.notifyHud();
    }
  },
  onAddStaffNote: (staffId, summary, tags) => {
    if (addStaffNote(gameScene.getSimState(), staffId, summary, tags)) {
      gameScene.notifyHud();
    }
  },
  onToggleAutoRestock: (enabled) => {
    setAutoRestockEnabled(gameScene.getSimState(), enabled);
    gameScene.notifyHud();
  },
  onSetPartParLevel: (partType, par) => {
    setPartParLevel(gameScene.getSimState(), partType, par);
    gameScene.notifyHud();
  },
  onSetFloorPolicy: (key, value) => {
    const snap = setFloorPolicy(gameScene.getSimState(), key, value);
    gameScene.notifyHud();
    if (snap.overBandwidth) {
      hud.announce(`Policy updated — over bandwidth (${snap.used}/${snap.capacity}); excess paused`);
    }
  },
  onRunInternalAudit: () => {
    const ok = runInternalAudit(gameScene.getSimState());
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onSweepCoinTests: () => {
    const queued = sweepCoinTests(gameScene.getSimState());
    if (queued > 0) gameScene.notifyHud();
    return queued;
  },
  onRunCoinTest: (machineId) => {
    const ok = runCoinTest(gameScene.getSimState(), machineId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onForceReopen: (machineId) => {
    const ok = forceReopenWithoutCoinTest(gameScene.getSimState(), machineId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onRequestMachineAudit: (machineId, mode, forceClearSeat, deferUntilGuestLeaves) => {
    const res = requestMachineAudit(gameScene.getSimState(), machineId, mode, {
      forceClearSeat,
      deferUntilGuestLeaves,
    });
    if (res.ok) gameScene.notifyHud();
    return res;
  },
  onCancelMachineAudit: (machineId) => {
    const ok = cancelMachineAudit(gameScene.getSimState(), machineId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onRequestMachineOos: (machineId, mode) => {
    const res = requestMachineOos(gameScene.getSimState(), machineId, {
      mode,
      reason: 'manual',
      requestedBy: 'player',
    });
    if (res.outcome === 'queued' || res.outcome === 'oos_now') gameScene.notifyHud();
    return res;
  },
  onCancelPendingOos: (machineId) => {
    const ok = cancelPendingOos(gameScene.getSimState(), machineId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onSelectTech: (techId) => gameScene.selectTech(techId),
  onFocusTech: (techId) => gameScene.focusTech(techId),
  onFocusMachine: (machineId) => gameScene.focusMachine(machineId),
  onPrioritizeMachine: (machineId) => {
    const prioritized = prioritizeTicket(gameScene.getSimState(), machineId);
    gameScene.notifyHud();
    return prioritized;
  },
  onTogglePower: (machineId) => {
    const toggled = toggleMachinePower(gameScene.getSimState(), machineId);
    gameScene.notifyHud();
    return toggled;
  },
  onTagOos: (machineId, reason) => {
    const ok = setMachineOos(gameScene.getSimState(), machineId, reason);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onClearOos: (machineId) => {
    const ok = clearMachineOos(gameScene.getSimState(), machineId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onDispatchTech: (techId, machineId) => {
    const state = gameScene.getSimState();
    const machineBefore = state.machines.find((m) => m.id === machineId);
    const techBefore = state.techs.find((t) => t.id === techId);
    const openTicketBefore = state.tickets.find(
      (t) => t.machineId === machineId && t.status !== 'RESOLVED',
    );
    const existingExchangeId = activeMachineExchangeIds.get(machineId);
    const isFieldRepairTech = Boolean(
      techBefore &&
        techBefore.role !== 'attendant' &&
        techBefore.role !== 'bench_tech' &&
        !isSupportRole(techBefore.role),
    );
    const ok = assignTechToMachine(state, techId, machineId);
    if (ok) {
      gameScene.notifyHud();
      if (isFieldRepairTech && techBefore && machineBefore && machineBefore.state === 'FAULTED') {
        const techInfo: RadioExchangeTechInfo = {
          staffId: techBefore.id,
          name: techBefore.name,
          voiceId: resolveVoiceForStaff(techBefore.id),
        };
        if (existingExchangeId) {
          attachTechToRadioExchange(existingExchangeId, techInfo);
        } else if (openTicketBefore && !openTicketBefore.radioCallId) {
          const exchangeId = `manual-dispatch-${++directFaultExchangeSeq}`;
          activeMachineExchangeIds.set(machineId, exchangeId);
          void speakRadioExchange({
            exchangeId,
            startAtTurn: 3,
            callerName: null,
            tech: techInfo,
            themeName: machineBefore.themeName,
            spokenName: machineBefore.spokenName,
            faultId: machineBefore.activeFaultId,
            isStillRelevant: () => isMachineStillWaitingForRadio(machineId),
          });
        }
      }
    }
    return ok;
  },
  onMoveMachine: (machineId) => {
    const machine = gameScene.getSimState().machines.find((m) => m.id === machineId);
    if (machine) {
      placementFacing = machine.facing ?? 'S';
      placementModelId = machine.modelId ?? 'video';
      placementCabinetType = getEffectiveCabinetType(machine);
      placementDenom = getEffectiveDenom(machine);
    }
    movingMachineId = machineId;
    placementMode = 'move_machine';
    syncPlacementPreview();
    hud.setPlacementMode(
      'move_machine',
      `Click a tile or current spot to place ${machineId.toUpperCase()} (R to rotate, Facing ${placementFacing})`,
      placementFacing,
    );
  },
  onStoreMachine: (machineId) => {
    const stored = storeMachine(gameScene.getSimState(), machineId);
    if (stored) {
      gameScene.notifyHud();
    }
    return stored;
  },
  onMoveCage: (pos) => {
    const source = pos ?? findFirstPartsCage(gameScene.getSimState().grid);
    if (!source) {
      hud.announce('No Parts Cage on floor to move');
      return;
    }
    movingCagePos = source;
    placementMode = 'move_cage';
    syncPlacementPreview();
    hud.setPlacementMode('move_cage', `Tap an empty floor tile to move Parts Cage (${source.x}, ${source.y})`);
  },
  onStoreCage: (pos) => {
    const state = gameScene.getSimState();
    const source = pos ?? findFirstPartsCage(state.grid);
    if (!source) return false;
    const ok = storePartsCage(state, source.x, source.y);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onOfferPlayersClub: (patronId) => {
    const res = offerPlayersClub(gameScene.getSimState(), patronId);
    gameScene.notifyHud();
    return res;
  },
  onIssueComp: (patronId, kind) => {
    const ok = issueComp(gameScene.getSimState(), patronId, kind);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onKickGuest: (machineId) => {
    const ok = kickGuestFromMachine(gameScene.getSimState(), machineId, 'manual');
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onCloseEntityCard: () => {
    gameScene.clearSelection();
  },
  onScheduleInspector: (type) => {
    const ok = scheduleInspector(gameScene.getSimState(), type);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onDismissInspector: () => {
    const ok = dismissInspectorEarly(gameScene.getSimState());
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onCompleteManualDiagnosis: (machineId) => {
    const ok = completeManualDiagnosis(gameScene.getSimState(), machineId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onStartDiagnostic: (machineId, techId) => {
    const session = startDiagnosticSession(gameScene.getSimState(), machineId, techId);
    if (session) gameScene.notifyHud();
    return session;
  },
  onRunDiagnosticAction: (machineId, actionId) => {
    const result = runDiagnosticAction(gameScene.getSimState(), machineId, actionId);
    gameScene.notifyHud();
    return result;
  },
  onCompleteDiagnosticRepair: (machineId) => {
    const result = completeDiagnosticRepair(gameScene.getSimState(), machineId);
    gameScene.notifyHud();
    return result;
  },
  onRunDeepAction: (machineId, actionId) => {
    const result = runDeepDiagnosticAction(gameScene.getSimState(), machineId, actionId);
    gameScene.notifyHud();
    return result;
  },
  onCompleteDeepCase: (machineId) => {
    const result = completeDeepDiagnosticCase(gameScene.getSimState(), machineId);
    gameScene.notifyHud();
    return result;
  },
  onOrderPart: (partType, qty, rush) => {
    const order = orderPart(gameScene.getSimState(), partType, qty, rush);
    if (order) gameScene.notifyHud();
    return order !== null;
  },
  onCancelPartOrder: (orderId) => gameScene.cancelPartOrder(orderId),
  onRecyclePart: (partType, qty) => {
    const ok = recycleBrokenPart(gameScene.getSimState(), partType, qty);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onSwapFromDonor: (targetId, donorId) => {
    const ok = swapPartFromDonor(gameScene.getSimState(), targetId, donorId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onRestoreDonor: (machineId) => {
    const ok = restoreDonorMachine(gameScene.getSimState(), machineId);
    if (ok) gameScene.notifyHud();
    return ok;
  },
  onSave: () => gameScene.manualSave(),
  onReset: () => {
    handledRadioConfirmCallIds.clear();
    for (const exId of activeMachineExchangeIds.values()) {
      cancelRadioExchange(exId);
    }
    activeMachineExchangeIds.clear();
    stopRadioCalls();
    clearStaffVoiceBindings();
    clearActivePlacement();
    gameScene.resetFloor();
    hud.setSpeedDisplay(gameScene.getSimState().speed);
  },
  onCloseInspector: () => {
    gameScene.clearSelection();
  },
  onUnlockRoom: (roomId) => {
    const res = unlockRoom(gameScene.getSimState(), roomId);
    if (res.ok) gameScene.notifyHud();
    return res;
  },
  onSetAttendantFirstDispatch: (enabled) => {
    setAttendantFirstDispatch(gameScene.getSimState(), enabled);
    gameScene.notifyHud();
  },
  onSetAttendantResponsibility: (faultId, attendantHandles) => {
    setAttendantResponsibility(gameScene.getSimState(), faultId, attendantHandles);
    gameScene.notifyHud();
  },
  onResetDispatchResponsibilities: () => {
    resetDispatchResponsibilities(gameScene.getSimState());
    gameScene.notifyHud();
  },
  onStartPlaceRoom: (roomId) => {
    const def = CASINO_ROOM_DEFS[roomId];
    activeRoomId = roomId;
    activeRoomWidth = def.width;
    activeRoomHeight = def.height;
    placementMode = 'place_room';
    syncPlacementPreview();
    hud.setPlacementMode('place_room', `Tap floor to place ${def.label} (${activeRoomWidth}×${activeRoomHeight} · R to rotate)`);
  },
  onSelectRoom: (roomId) => gameScene.selectRoom(roomId),
  onMoveRoom: (roomId) => {
    const room = getRoom(gameScene.getSimState(), roomId);
    if (!room) return;
    activeRoomId = roomId;
    activeRoomWidth = room.width;
    activeRoomHeight = room.height;
    placementFacing = room.facing ?? placementFacing;
    placementMode = 'move_room';
    syncPlacementPreview();
    hud.setPlacementMode('move_room', `Tap floor to move ${CASINO_ROOM_DEFS[roomId].label} (R to rotate)`);
  },
  onResizeRoom: (roomId, newW, newH) => {
    const res = resizeRoom(gameScene.getSimState(), roomId, newW, newH);
    if (res.ok) gameScene.notifyHud();
    return res;
  },
  onRotateRoomDoor: (roomId) => {
    const res = rotateRoomDoor(gameScene.getSimState(), roomId);
    if (res.ok) gameScene.notifyHud();
    return res;
  },
  onStartSetRoomDoor: (roomId) => {
    const room = getRoom(gameScene.getSimState(), roomId);
    if (!room) return;
    activeRoomId = roomId;
    activeRoomWidth = room.width;
    activeRoomHeight = room.height;
    placementMode = 'set_room_door';
    syncPlacementPreview();
    hud.setPlacementMode('set_room_door', `Tap a highlighted edge tile for ${CASINO_ROOM_DEFS[roomId].label} door`);
  },
  onReturnRoomToBlueprint: (roomId) => {
    const res = returnRoomToBlueprint(gameScene.getSimState(), roomId);
    if (res.ok) {
      gameScene.clearSelection();
      gameScene.notifyHud();
    }
    return res;
  },
  onRotateRoomPreview: () => {
    if (placementMode === 'place_room' || placementMode === 'move_room') {
      const prevW = activeRoomWidth;
      activeRoomWidth = activeRoomHeight;
      activeRoomHeight = prevW;
      syncPlacementPreview();
    }
  },
  debugCallbacks: {
    onTriggerFault: (faultId, machineId) => {
      const id = debugTriggerFault(gameScene.getSimState(), faultId, machineId);
      if (id) {
        gameScene.focusMachine(id);
        gameScene.notifyHud();
        hud.announce(`[DEBUG] Injected ${faultId} on ${id.toUpperCase()}`);
      }
      return id;
    },
    onTriggerStumped: (faultId, machineId) => {
      const id = debugTriggerStumped(gameScene.getSimState(), faultId, machineId);
      if (id) {
        gameScene.focusMachine(id);
        gameScene.notifyHud();
        hud.announce(`[DEBUG] Stumped tech on ${id.toUpperCase()} (${faultId})`);
      }
      return id;
    },
    onAdjustCash: (delta) => {
      const cash = debugAdjustCash(gameScene.getSimState(), delta);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Cash: $${Math.round(cash)}`);
    },
    onSetReputation: (value) => {
      const rep = debugSetReputation(gameScene.getSimState(), value);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Rep set to ${rep}`);
    },
    onSetEconomyBalance: (value) => {
      const bal = debugSetEconomyBalance(gameScene.getSimState(), value);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Economy balance -> ${bal.toFixed(2)}×`);
    },
    onTimeWarp: (seconds) => {
      debugTimeWarp(gameScene.getSimState(), seconds);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Warped +${seconds}s`);
    },
    onSetPartsStock: (mode) => {
      debugSetPartsStock(gameScene.getSimState(), mode);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Parts: ${mode}`);
    },
    onDeliverOrders: () => {
      const count = debugDeliverPartOrders(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(count > 0 ? `[DEBUG] Delivered ${count} order(s)` : '[DEBUG] No active orders');
      return count;
    },
    onSetGamingInspector: (mode) => {
      debugSetGamingInspector(gameScene.getSimState(), mode);
      gameScene.notifyHud();
      hud.announce(mode === 'arrive_now' ? '[DEBUG] Gaming inspector ON-SITE' : '[DEBUG] Gaming inspector cleared');
    },
    onStaffAction: (action) => {
      debugStaffAction(gameScene.getSimState(), action);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Staff: ${action}`);
    },
    onTriggerJackpot: (machineId) => {
      const targetId = machineId ?? gameScene.getSelectedMachineId() ?? undefined;
      const id = debugTriggerJackpot(gameScene.getSimState(), targetId);
      if (id) {
        gameScene.focusMachine(id);
        gameScene.notifyHud();
        hud.announce(`[DEBUG] Hand-pay jackpot lockup on ${id.toUpperCase()}`);
      }
      return id;
    },
    onSimulateVariance: (mode, machineId) => {
      const targetId = machineId ?? gameScene.getSelectedMachineId() ?? undefined;
      const id = debugSimulateVariance(gameScene.getSimState(), mode, targetId);
      if (id) {
        gameScene.notifyHud();
        hud.announce(`[DEBUG] ${mode === 'cold' ? 'Forced -15% variance' : '+10 spins'} on ${id.toUpperCase()}`);
      }
      return id;
    },
    onToggleCoinTest: (machineId) => {
      const targetId = machineId ?? gameScene.getSelectedMachineId() ?? undefined;
      const res = debugToggleCoinTest(gameScene.getSimState(), targetId);
      if (res) {
        gameScene.notifyHud();
        hud.announce(`[DEBUG] ${res.id.toUpperCase()} coin test: ${res.needsCoinTest ? 'REQUIRED' : 'CLEARED'}`);
      }
    },
    onRotateCabinet: (machineId) => {
      const targetId = machineId ?? gameScene.getSelectedMachineId() ?? undefined;
      const res = debugRotateCabinet(gameScene.getSimState(), targetId);
      if (res) {
        gameScene.notifyHud();
        hud.announce(`[DEBUG] Rotated ${res.id.toUpperCase()} -> ${res.facing}`);
      }
    },
    onSpawnPatron: (tier) => {
      const id = debugSpawnPatronByTier(gameScene.getSimState(), tier);
      gameScene.notifyHud();
      hud.announce(id ? `[DEBUG] Spawned ${tier} guest (${id})` : '[DEBUG] No open cabinets for guest');
    },
    onSetPatronHappiness: (value) => {
      const res = debugSetPatronHappiness(
        gameScene.getSimState(),
        value,
        gameScene.getSelectedPatronId() ?? undefined,
      );
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] ${res.id} mood -> ${res.happiness}%` : '[DEBUG] No guest to adjust');
    },
    onPlayersClubDebug: (mode) => {
      const res = debugPlayersClubAction(
        gameScene.getSimState(),
        mode,
        gameScene.getSelectedPatronId() ?? undefined,
      );
      gameScene.notifyHud();
      if (!res) hud.announce('[DEBUG] No eligible guest');
      else hud.announce(res.joined ? `[DEBUG] Club joined: ${res.playerName}` : `[DEBUG] ${res.id} declined club`);
    },
    onTriggerHardTilt: (machineId) => {
      const targetId = machineId ?? gameScene.getSelectedMachineId() ?? undefined;
      const id = debugTriggerHardTilt(gameScene.getSimState(), targetId);
      if (id) {
        gameScene.focusMachine(id);
        gameScene.notifyHud();
        hud.announce(`[DEBUG] Hard tilt eject on ${id.toUpperCase()}`);
      }
    },
    onTriggerJackpotAura: (machineId) => {
      const targetId = machineId ?? gameScene.getSelectedMachineId() ?? undefined;
      const count = debugTriggerJackpotAura(gameScene.getSimState(), targetId);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Jackpot aura boosted ${count} nearby guest(s)`);
    },
    onSetGamingMood: (mood) => {
      const next = debugSetGamingMood(gameScene.getSimState(), mood);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Gaming Rep -> ${next}`);
    },
    onTriggerSurpriseAudit: () => {
      const ok = debugTriggerSurpriseAudit(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(ok ? '[DEBUG] Surprise Gaming audit started!' : '[DEBUG] Gaming already ON-SITE');
    },
    onMasterCoreFaults: () => {
      const res = debugMasterCoreFaults(gameScene.getSimState(), gameScene.getSelectedTechId() ?? undefined);
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] ${res.name} mastered +3 faults -> ${res.promotedTo}` : '[DEBUG] No active green tech');
    },
    onToggleLeadSuspend: () => {
      const res = debugToggleLeadSuspend(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] ${res.name}: ${res.suspended ? 'SUSPENDED' : 'REINSTATED'}` : '[DEBUG] No Lead Tech on roster');
    },
    onSpawnHappyAnonGuest: () => {
      const id = debugSpawnHappyAnonymousGuest(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(id ? `[DEBUG] Spawned happy anonymous guest (${id})` : '[DEBUG] No idle cabinet available');
    },
    onAdvanceShift: () => {
      const recap = debugAdvanceShift(gameScene.getSimState());
      const s = gameScene.getSimState().shiftState;
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Ended D${recap.day} ${recap.shift.toUpperCase()} -> D${s?.day ?? 1} ${(s?.current ?? 'day').toUpperCase()}`);
    },
    onJumpToShift: (shift) => {
      debugJumpToShift(gameScene.getSimState(), shift);
      const s = gameScene.getSimState().shiftState;
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Jumped to D${s?.day ?? 1} ${shift.toUpperCase()}`);
    },
    onFlagMultipleCoinTests: () => {
      const count = debugFlagMultipleCoinTests(gameScene.getSimState(), 3);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Flagged ${count} cabinet(s) NEEDS COIN TEST`);
    },
    onSetPrioritySlotCap: (mode) => {
      const maxSlots = debugSetPrioritySlotCap(gameScene.getSimState(), mode);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Priority Slot Cap -> ${mode === 'full' ? `Full (${maxSlots})` : maxSlots}`);
    },
    onLogSampleDiscipline: (kind) => {
      const res = debugLogSampleDiscipline(
        gameScene.getSimState(),
        kind,
        gameScene.getSelectedTechId() ?? undefined,
      );
      gameScene.notifyHud();
      hud.announce(
        res
          ? `[DEBUG] Logged ${res.action.toUpperCase()} for ${res.staffName}`
          : '[DEBUG] No staff available for discipline entry',
      );
    },
    onIssueGamingFine: (tier, machineId) => {
      const targetCab = machineId ?? gameScene.getSelectedMachineId() ?? undefined;
      const targetTech = gameScene.getSelectedTechId() ?? undefined;
      const res = debugIssueGamingFine(gameScene.getSimState(), tier, targetCab, targetTech);
      gameScene.notifyHud();
      hud.announce(
        `[DEBUG] ${res.tier.toUpperCase()} Gaming fine: -$${res.cashFine}, Rep -${res.repHit}${targetCab ? ` (${targetCab.toUpperCase()})` : ''}`,
      );
    },
    onTriggerFloorEvent: (id) => {
      const ev = debugTriggerFloorEvent(gameScene.getSimState(), id);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Started event: ${ev.name} (${ev.durationSec}s)`);
    },
    onClearFloorEvent: () => {
      const ok = debugClearFloorEvent(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(ok ? '[DEBUG] Cleared active global event' : '[DEBUG] No active event');
    },
    onSeedMetricsHistory: () => {
      const seeded = debugSeedMetricsHistory(gameScene.getSimState(), 40);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Seeded ${seeded.length} sample metrics snapshots`);
    },
    onClearMetricsHistory: () => {
      debugClearMetricsHistory(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce('[DEBUG] Cleared metrics history');
    },
    onFireWithoutFinal: () => {
      const res = debugFireWithoutFinal(
        gameScene.getSimState(),
        gameScene.getSelectedTechId() ?? undefined,
      );
      gameScene.notifyHud();
      if (!res) hud.announce('[DEBUG] Need at least 2 staff to test termination dispute');
      else if (res.result.disputed) {
        hud.announce(
          `[DEBUG] Fired ${res.staffName} — DISPUTE -$${res.result.settlementCash}, Rep -${res.result.repHit}`,
        );
      } else {
        hud.announce(`[DEBUG] Fired ${res.staffName} cleanly (L3 PIP on file)`);
      }
    },
    onUnlockAllRooms: () => {
      const count = debugUnlockAllRooms(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Unlocked ${count} casino room(s)`);
    },
    onSpawnSupportStaff: (role) => {
      const res = debugSpawnSupportStaff(gameScene.getSimState(), role);
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] Spawned ${res.name} (${role})` : '[DEBUG] Could not spawn support staff');
    },
    onTestBreakRoomRecovery: () => {
      const res = debugDropStaffStamina(
        gameScene.getSimState(),
        gameScene.getSelectedTechId() ?? undefined,
        10,
      );
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] Dropped ${res.staffName} stamina to ${res.stamina}%` : '[DEBUG] No staff available');
    },
    onSpawnAmbiguousTilt: (symptomId, forceFirst, machineId) => {
      const res = debugSpawnAmbiguousTilt(
        gameScene.getSimState(),
        symptomId,
        forceFirst,
        machineId ?? gameScene.getSelectedMachineId() ?? undefined,
      );
      if (res) {
        gameScene.focusMachine(res.machineId);
        gameScene.notifyHud();
        hud.announce(`[DEBUG] Spawned ${res.symptomId} on ${res.machineId.toUpperCase()} (hidden cause set)`);
      }
    },
    onForceBlindSwapBreakage: (machineId) => {
      const res = debugForceBlindSwapBreakage(
        gameScene.getSimState(),
        machineId ?? gameScene.getSelectedMachineId() ?? undefined,
        gameScene.getSelectedTechId() ?? undefined,
      );
      if (res) {
        gameScene.focusMachine(res.machineId);
        gameScene.notifyHud();
        hud.announce(`[DEBUG] Blind-swap breakage on ${res.machineId.toUpperCase()} by ${res.techName} (${res.status})`);
      }
    },
    onSpawnUnpairedTech0: () => {
      const res = debugSpawnUnpairedTech0(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] Spawned unpaired Tech 0: ${res.name}` : '[DEBUG] No spawn tile available');
    },
    onToggleFreeRoomEdits: () => {
      const enabled = debugToggleFreeRoomEdits(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Free Room Edits: ${enabled ? 'ON ($0 moves/resizes)' : 'OFF'}`);
    },
    onVerifyRoomPathing: () => {
      const res = debugVerifyRoomPathing(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(`[DEBUG] ${res.message}`);
    },
    onSetMachineDenom: (denom, machineId) => {
      const res = debugSetMachineDenom(gameScene.getSimState(), denom, machineId);
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] ${res.id.toUpperCase()} denom -> ${formatDenom(res.denom)} (Coin Test req)` : '[DEBUG] Denom unchanged');
    },
    onSpawnTieredCrowd: () => {
      const res = debugSpawnTieredCrowd(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Spawned ${res.spawned} tiered guests (${res.targets.join(', ')})`);
    },
    onSpawnDeepCase: (symptomId, options) => {
      const id = debugSpawnDeepCase(gameScene.getSimState(), symptomId, options);
      gameScene.notifyHud();
      hud.announce(id ? `[DEBUG] Spawned ${symptomId} on ${id.toUpperCase()}` : '[DEBUG] Could not spawn deep case');
    },
    onTriggerRepeatCallNow: (machineId) => {
      const count = debugTriggerRepeatCallNow(gameScene.getSimState(), machineId);
      gameScene.notifyHud();
      hud.announce(count > 0 ? `[DEBUG] Fired ${count} REPEAT CALL(s)` : '[DEBUG] No pending repeat call on cabinet');
    },
    onToggleRevealHiddenCause: () => {
      const shown = debugToggleRevealHiddenCause(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Reveal Hidden Cause: ${shown ? 'ON' : 'OFF'}`);
    },
    onToggleRenderMode: () => {
      const mode = gameScene.toggleRenderMode();
      hud.announce(`[DEBUG] Render Mode: ${mode === 'sprites' ? 'Sprites (Atlas/Procedural)' : 'Minimal Placeholder'}`);
    },
    onToggleDepthGrid: () => {
      const on = gameScene.toggleDepthGridOverlay();
      hud.announce(`[DEBUG] Depth & Grid Overlay: ${on ? 'ON' : 'OFF'}`);
    },
    onSpawnArtShowcase: () => {
      const res = debugSpawnArtShowcase(gameScene.getSimState());
      gameScene.notifyHud();
      hud.announce(`[DEBUG] ${res.message}`);
    },
    onMarkOosFine: (machineId) => {
      const id = debugMarkOosFine(
        gameScene.getSimState(),
        machineId ?? gameScene.getSelectedMachineId() ?? undefined,
      );
      gameScene.notifyHud();
      hud.announce(id ? `[DEBUG] Marked ${id.toUpperCase()} OOS (fine)` : '[DEBUG] No eligible cabinet');
    },
    onSetCoinTestOutcome: (mode) => {
      const next = debugSetCoinTestOutcome(gameScene.getSimState(), mode);
      gameScene.notifyHud();
      hud.announce(`[DEBUG] Coin Test outcome override: ${next}`);
    },
    onFlagMachineMeal: (machineId) => {
      const id = debugFlagMachineMeal(
        gameScene.getSimState(),
        machineId ?? gameScene.getSelectedMachineId() ?? undefined,
        gameScene.getSelectedTechId() ?? undefined,
      );
      gameScene.notifyHud();
      hud.announce(id ? `[DEBUG] Flagged MEAL ! on ${id.toUpperCase()}` : '[DEBUG] No eligible cabinet');
    },
    onInjectUnflaggedSeal: (machineId) => {
      const id = debugInjectUnflaggedSealIssue(
        gameScene.getSimState(),
        machineId ?? gameScene.getSelectedMachineId() ?? undefined,
      );
      gameScene.notifyHud();
      hud.announce(id ? `[DEBUG] Injected unflagged seal issue on ${id.toUpperCase()}` : '[DEBUG] No eligible cabinet');
    },
    onCompleteMachineAuditNow: (machineId) => {
      const res = debugCompleteMachineAuditNow(
        gameScene.getSimState(),
        machineId ?? gameScene.getSelectedMachineId() ?? undefined,
      );
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] Audit completed (${res.status}): ${res.findings.join(', ')}` : '[DEBUG] No pending machine audit');
    },
    onSeedStaffLog: () => {
      const res = debugSeedStaffLog(gameScene.getSimState(), gameScene.getSelectedTechId() ?? undefined);
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] Seeded ${res.added} log entries for ${res.staffName}` : '[DEBUG] No staff available');
    },
    onTestStaffLogCap: () => {
      const res = debugTestStaffLogCap(gameScene.getSimState(), gameScene.getSelectedTechId() ?? undefined);
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] Appended 120 entries for ${res.staffName} (capped at ${res.count})` : '[DEBUG] No staff available');
    },
    onClearStaffLog: () => {
      const res = debugClearStaffLog(gameScene.getSimState(), gameScene.getSelectedTechId() ?? undefined);
      gameScene.notifyHud();
      hud.announce(res ? `[DEBUG] Cleared staff log for ${res.staffName}` : '[DEBUG] No staff available');
    },
    onSetGraphicsPreset: (preset) => {
      const cur = gameScene.getGraphicsConfig();
      const next = applyGraphicsPreset(preset, {
        showFps: cur.showFps,
        reducedMotion: cur.reducedMotion,
      });
      gameScene.applyGraphicsConfig(next);
      hud.announce(`[DEBUG] Graphics preset: ${preset}`);
    },
    onBurstVisualLoad: () => {
      const res = gameScene.triggerVisualLoadBurst();
      hud.announce(`[DEBUG] Visual burst: ${res.spawned} shown, ${res.culled} culled`);
    },
    onFirePa: (category) => {
      const msg = emitPaLine(gameScene.getSimState(), category, { priority: 'high', force: true });
      if (msg) {
        lastSpokenPaKey = `${msg.id}@${msg.expiresAt}`;
        speakPaLine({ id: msg.id, text: msg.text, priority: msg.priority }, { force: true });
      }
      gameScene.notifyHud();
      if (msg) hud.announce(`[DEBUG] PA (${category}): ${msg.text}`);
    },
    onPreviewSfx: (cue) => {
      const played = playSfx(cue);
      hud.announce(played ? `[DEBUG] SFX: ${cue}` : `[DEBUG] SFX suppressed/muted: ${cue}`);
    },
    onTestPaDuckedSfx: () => {
      const msg = emitPaLine(gameScene.getSimState(), 'win', { priority: 'high', force: true });
      if (msg) {
        lastSpokenPaKey = `${msg.id}@${msg.expiresAt}`;
        const spoke = speakPaLine(
          { id: msg.id, text: msg.text, priority: msg.priority },
          {
            force: true,
            onError: (reason) => hud.announce(`PA Voice error: ${reason}`),
          },
        );
        playSfx('ka_ching', { nowMs: performance.now() });
        window.setTimeout(() => {
          playSfx('ka_ching', { nowMs: performance.now() });
        }, 450);
        gameScene.notifyHud();
        hud.announce(
          spoke
            ? '[DEBUG] Testing PA voice + ducked ka_ching SFX'
            : '[DEBUG] PA test blocked (muted/disabled/unavailable)',
        );
      }
    },
    onStopPa: () => {
      stopPaSpeech();
      gameScene.notifyHud();
      hud.announce('[DEBUG] PA speech stopped');
    },
    onTestRadioBurst: () => {
      const machines = gameScene.getSimState().machines;
      const sampleFaults = ['BILL_VAL_JAM', 'TITO_PAPER_OUT', 'DOOR_OPEN_TILT'] as const;
      for (let i = 0; i < 3; i += 1) {
        const m = machines[i % Math.max(1, machines.length)];
        const ex = buildFourPartRadioExchange({
          callerName: 'Sarah',
          techName: 'Mike',
          themeName: m?.themeName,
          spokenName: m?.spokenName,
          faultId: sampleFaults[i],
        });
        void speakRadioCall(ex.turns[2].text, {
          speakerName: ex.callerLabel,
          themeName: m?.themeName,
          spokenName: m?.spokenName,
          faultId: sampleFaults[i],
          force: i === 0,
          onError: (reason) => hud.announce(`[DEBUG] Radio error: ${reason}`),
        });
      }
      hud.announce('[DEBUG] Queued 3 sequential radio calls');
    },
    onStopRadio: () => {
      for (const exId of activeMachineExchangeIds.values()) {
        cancelRadioExchange(exId);
      }
      activeMachineExchangeIds.clear();
      stopRadioCalls();
      hud.announce('[DEBUG] Radio queue stopped');
    },
    onToggleRadioAllVoices: () => {
      const next = !getRadioUseAllVoices();
      setRadioUseAllVoices(next);
      const count = gameScene.getSimState().techs.length;
      hud.announce(
        next
          ? '[DEBUG] Radio pool: All-27 pool (warming gracefully)'
          : `[DEBUG] Radio pool: Priority order (${Math.max(1, Math.min(27, count))} active + 2 standby)`,
      );
    },
    onClearRadioCache: () => {
      void clearRadioClipCache().then(() => hud.announce('[DEBUG] Cleared radio clip cache'));
    },
    onQueueGracefulOos: (machineId) => {
      const targetId = machineId ?? gameScene.getSelectedMachineId() ?? undefined;
      const res = debugQueueGracefulOos(gameScene.getSimState(), targetId);
      gameScene.notifyHud();
      if (!res) {
        hud.announce('[DEBUG] No eligible cabinet for graceful OOS');
      } else if (res.result.outcome === 'queued') {
        hud.announce(`[DEBUG] Queued graceful OOS on ${res.machineId.toUpperCase()}`);
      } else {
        hud.announce(`[DEBUG] ${res.machineId.toUpperCase()} -> ${res.result.outcome}${res.result.forcedByBlocker ? ' (forced by blocker)' : ''}`);
      }
    },
    onForceGuestLeave: (machineId) => {
      const targetId = machineId ?? gameScene.getSelectedMachineId() ?? undefined;
      const res = debugForceGuestLeave(gameScene.getSimState(), targetId);
      gameScene.notifyHud();
      hud.announce(
        res
          ? `[DEBUG] Guest ${res.patronId} left ${res.machineId.toUpperCase()}${res.promotedToOos ? ' -> OOS' : ''}`
          : '[DEBUG] No occupied cabinet found',
      );
    },
  },
});

const handledRadioConfirmCallIds = new Set<string>();
const MAX_HANDLED_RADIO_CONFIRM_IDS = 100;
const activeMachineExchangeIds = new Map<string, string>();
let directFaultExchangeSeq = 0;

function recordHandledRadioConfirm(callId: string): void {
  if (!callId || handledRadioConfirmCallIds.has(callId)) return;
  handledRadioConfirmCallIds.add(callId);
  if (handledRadioConfirmCallIds.size > MAX_HANDLED_RADIO_CONFIRM_IDS) {
    const oldest = handledRadioConfirmCallIds.values().next().value;
    if (oldest !== undefined) handledRadioConfirmCallIds.delete(oldest);
  }
}

function isMachineStillWaitingForRadio(machineId: string): boolean {
  const state = gameScene.getSimState();
  return (
    state.machines.some((m) => m.id === machineId && m.state === 'FAULTED') &&
    state.tickets.some((t) => t.machineId === machineId && t.status !== 'RESOLVED')
  );
}

function isFieldRepairTechOnShift(tech: ReturnType<typeof gameScene.getSimState>['techs'][number]): boolean {
  return (
    tech.role !== 'attendant' &&
    tech.role !== 'bench_tech' &&
    !isSupportRole(tech.role) &&
    !tech.suspended &&
    !tech.clockedOut
  );
}

function hasAvailableTechOnShift(state: ReturnType<typeof gameScene.getSimState>): boolean {
  return state.techs.some((t) => isFieldRepairTechOnShift(t) && t.state !== 'RESTING');
}

function resolveTechInfoForMachine(
  state: ReturnType<typeof gameScene.getSimState>,
  machineId: string,
  avoidStaffId?: string,
): RadioExchangeTechInfo | null {
  const openTicket = state.tickets.find((t) => t.machineId === machineId && t.status !== 'RESOLVED');
  let chosen = openTicket?.assignedTechId
    ? state.techs.find((t) => t.id === openTicket.assignedTechId && isFieldRepairTechOnShift(t))
    : undefined;
  if (!chosen) {
    chosen = state.techs.find((t) => isFieldRepairTechOnShift(t) && t.state === 'IDLE');
  }
  if (!chosen) {
    chosen = state.techs.find((t) => isFieldRepairTechOnShift(t) && t.state !== 'RESTING');
  }
  if (!chosen) return null;
  return {
    staffId: chosen.id,
    name: chosen.name,
    voiceId: resolveVoiceForStaff(chosen.id, avoidStaffId),
  };
}

gameScene.setMachineFaultHandler((machine) => {
  const state = gameScene.getSimState();
  const ticket = state.tickets.find((t) => t.machineId === machine.id && t.status !== 'RESOLVED');
  if (!ticket || ticket.radioCallId) return;
  if (ticket.triageStatus === 'PENDING_ATTENDANT' || ticket.triageStatus === 'CALLED_TECH') return;
  const directExpected =
    !isAttendantFirstDispatchEnabled(state) ||
    (!ticket.triageStatus && ticket.assignedRole !== 'attendant');
  if (!directExpected || activeMachineExchangeIds.has(machine.id)) return;

  const exchangeId = `direct-fault-${++directFaultExchangeSeq}`;
  activeMachineExchangeIds.set(machine.id, exchangeId);
  void speakRadioExchange({
    exchangeId,
    callerName: null,
    resolveTech: () => resolveTechInfoForMachine(gameScene.getSimState(), machine.id),
    hasAvailableTech: () => hasAvailableTechOnShift(gameScene.getSimState()),
    themeName: machine.themeName,
    spokenName: machine.spokenName,
    faultId: machine.activeFaultId,
    isStillRelevant: () => isMachineStillWaitingForRadio(machine.id),
  });
});

gameScene.setRadioEventHandler((ev) => {
  if (ev.kind === 'call_tech') {
    const prev = activeMachineExchangeIds.get(ev.machineId);
    if (prev && prev !== ev.id) {
      cancelRadioExchange(prev);
    }
    activeMachineExchangeIds.set(ev.machineId, ev.id);
    void speakRadioExchange({
      exchangeId: ev.id,
      callerStaffId: ev.speakerStaffId,
      callerName: ev.speakerName,
      callerVoiceId: resolveVoiceForStaff(ev.speakerStaffId),
      resolveTech: () =>
        resolveTechInfoForMachine(gameScene.getSimState(), ev.machineId, ev.speakerStaffId),
      hasAvailableTech: () => hasAvailableTechOnShift(gameScene.getSimState()),
      themeName: ev.themeName,
      spokenName: ev.spokenName,
      faultId: ev.faultId,
      isStillRelevant: () => isMachineStillWaitingForRadio(ev.machineId),
      onConfirmed: () => recordHandledRadioConfirm(ev.id),
    });
  } else {
    if (ev.callId && handledRadioConfirmCallIds.has(ev.callId)) return;
    const techInfo: RadioExchangeTechInfo = {
      staffId: ev.speakerStaffId,
      name: ev.speakerName,
      voiceId: resolveVoiceForStaff(ev.speakerStaffId, ev.callerStaffId),
    };
    if (ev.callId && attachTechToRadioExchange(ev.callId, techInfo)) return;
    if (ev.callId) {
      recordHandledRadioConfirm(ev.callId);
    }
    const ex = buildFourPartRadioExchange({
      techName: ev.speakerName,
      themeName: ev.themeName,
      spokenName: ev.spokenName,
      faultId: ev.faultId,
    });
    void speakRadioCall(ex.turns[3].text, {
      voiceId: techInfo.voiceId,
      speakerName: ex.techLabel,
      isStillRelevant: () => isMachineStillWaitingForRadio(ev.machineId),
    });
  }
});

gameScene.setProjectionChangeHandler((mode) => {
  hud.setProjectionDisplay(mode);
});
gameScene.setGraphicsConfigChangeHandler((cfg) => {
  applyGraphicsDomClasses(cfg);
  hud.updateGraphicsConfig(cfg);
});

gameScene.setStatsUpdateHandler((snapshot, staff, analytics) => {
  const state = gameScene.getSimState();
  syncRadioFloorContext(state);
  for (const [machineId, exchangeId] of activeMachineExchangeIds.entries()) {
    if (!isMachineStillWaitingForRadio(machineId)) {
      cancelRadioExchange(exchangeId);
      activeMachineExchangeIds.delete(machineId);
    }
  }
  const pa = state.paState?.current;
  if (pa) {
    const paKey = `${pa.id}@${pa.expiresAt}`;
    if (paKey !== lastSpokenPaKey) {
      lastSpokenPaKey = paKey;
      const spoke = speakPaLine({ id: pa.id, text: pa.text, priority: pa.priority });
      if (!spoke) {
        const prefs = getAudioPrefs();
        if (prefs.paEnabled && prefs.paIntercomFx && !prefs.paVoiceEnabled && pa.priority === 'high') {
          playSfx('pa_chime');
        }
      }
    }
  }
  hud.updateHud(
    snapshot,
    state.tickets,
    state.partsInventory,
    state.partOrders,
    staff,
    analytics,
    getDebugSnapshot(state),
    countPartsCages(state.grid),
    {
      enabled: Boolean(state.autoRestockEnabled),
      parLevels: getEffectivePartParLevels(state),
      hasBenchTech: state.techs.some(
        (t) => t.role === 'bench_tech' && !t.suspended && getTaskPriority(t, 'ORDERS') > 0,
      ),
    },
    state.activityLog ?? [],
    getPolicyBandwidthSnapshot(state),
    canDismissInspectorEarly(state),
    state.shiftRecaps ?? [],
    state.disciplineLog ?? [],
    state.metricsHistory ?? [],
    computeOpsKpis(state),
    state.auditLog ?? [],
    getRoomsSnapshot(state),
    state.machines
      .filter((m) =>
        (m.mealLog ?? []).some((e) => e.missedSignOff === true) ||
        m.oosReason === 'fine' ||
        m.oosReason === 'GAMING_SHUTDOWN' ||
        m.oosReason === 'gaming' ||
        Boolean(m.unflaggedSealIssue) ||
        Boolean(m.needsCoinTest),
      )
      .map((m) => {
        const isFine = m.oosReason === 'fine' || m.oosReason === 'GAMING_SHUTDOWN';
        const isSeal = Boolean(m.unflaggedSealIssue) || m.oosReason === 'gaming';
        const hasMeal = (m.mealLog ?? []).some((e) => e.missedSignOff === true);
        const tag = isFine ? 'Fine OOS' : isSeal ? 'Seal' : hasMeal ? 'MEAL !' : 'Coin Test';
        const tone: 'warn' | 'danger' | 'accent' = isFine || isSeal ? 'danger' : hasMeal ? 'warn' : 'accent';
        return { id: m.id, label: m.id.toUpperCase(), tag, tone };
      }),
    state,
  );
});

gameScene.setSelectMachineHandler((inspection) => {
  hud.updateInspector(inspection);
});

gameScene.setSelectEntityHandler((entity) => {
  hud.updateEntityCard(entity);
});

gameScene.setHoverHandler((hover) => {
  hud.setCanvasHover(hover);
});

gameScene.setStaffContextCommandHandler((techId, pos) => {
  const res = commandStaffContextually(gameScene.getSimState(), techId, pos);
  if (res.ok) {
    playSfx('drop_thud');
    gameScene.triggerStaffDispatchReaction(techId, pos);
    gameScene.notifyHud();
    hud.announce(res.message);
  } else if (res.message) {
    hud.announce(res.message);
  }
  return res;
});

gameScene.setTileClickHandler((pos) => {
  if (pos.x < 0 || pos.y < 0) {
    clearActivePlacement();
    return;
  }
  const state = gameScene.getSimState();
  if (placementMode === null) return;

  if (placementMode === 'place_room' && activeRoomId !== null) {
    const res = placeRoom(state, activeRoomId, pos.x, pos.y, activeRoomWidth, activeRoomHeight, {
      facing: placementFacing,
    });
    if (res.ok) {
      const placedId = activeRoomId;
      clearActivePlacement();
      gameScene.selectRoom(placedId);
      gameScene.notifyHud();
      hud.announce(`Placed ${CASINO_ROOM_DEFS[placedId].label}`);
    } else {
      hud.announce(res.reason ?? 'Cannot place room there');
    }
    return;
  }

  if (placementMode === 'move_room' && activeRoomId !== null) {
    const res = moveRoom(state, activeRoomId, pos.x, pos.y, {
      width: activeRoomWidth,
      height: activeRoomHeight,
      facing: placementFacing,
    });
    if (res.ok) {
      const movedId = activeRoomId;
      clearActivePlacement();
      gameScene.selectRoom(movedId);
      gameScene.notifyHud();
      hud.announce(`Moved ${CASINO_ROOM_DEFS[movedId].label}`);
    } else {
      hud.announce(res.reason ?? 'Cannot move room there');
    }
    return;
  }

  if (placementMode === 'set_room_door' && activeRoomId !== null) {
    const res = rotateRoomDoor(state, activeRoomId, pos);
    if (res.ok) {
      const editedId = activeRoomId;
      clearActivePlacement();
      gameScene.selectRoom(editedId);
      gameScene.notifyHud();
      hud.announce(`Set doorway on ${CASINO_ROOM_DEFS[editedId].label} (${res.facing})`);
    } else {
      hud.announce(res.reason ?? 'Pick a reachable perimeter edge tile');
    }
    return;
  }

  if (placementMode === 'move_cage' && movingCagePos !== null) {
    const from = movingCagePos;
    if (movePartsCage(state, from.x, from.y, pos.x, pos.y)) {
      clearActivePlacement();
      gameScene.notifyHud();
      hud.announce(`Moved Parts Cage to (${pos.x}, ${pos.y})`);
    } else {
      hud.announce('Cannot move cage there (occupied or blocked)');
    }
    return;
  }

  if (placementMode === 'place_stored_cage') {
    if (placeStoredCage(state, pos.x, pos.y)) {
      gameScene.notifyHud();
      hud.announce(`Placed Parts Cage at (${pos.x}, ${pos.y})`);
      if ((state.storedCages ?? 0) <= 0) clearActivePlacement();
    } else {
      hud.announce('Cannot place cage there (occupied or blocked)');
    }
    return;
  }

  if (placementMode === 'move_machine' && movingMachineId !== null) {
    const id = movingMachineId;
    const prev = state.machines.find((m) => m.id === id);
    const sameSpot = prev !== undefined && prev.pos.x === pos.x && prev.pos.y === pos.y;
    if (moveMachine(state, id, pos.x, pos.y, placementFacing)) {
      clearActivePlacement();
      gameScene.notifyHud();
      hud.announce(
        sameSpot
          ? `Queued rotation & re-install for ${id.toUpperCase()} (Facing ${placementFacing})`
          : `Queued move & install for ${id.toUpperCase()} (Facing ${placementFacing})`,
      );
    } else {
      hud.announce('Cannot move there (occupied or blocked)');
    }
    return;
  }

  if (placementMode === 'deploy_stored') {
    const stored = state.storedMachines[0];
    if (!stored) {
      clearActivePlacement();
      return;
    }
    if (deployStoredMachine(state, stored.id, pos.x, pos.y, placementFacing)) {
      gameScene.notifyHud();
      hud.announce(`Queued install for ${stored.id.toUpperCase()}`);
      if (state.storedMachines.length === 0) clearActivePlacement();
    } else {
      hud.announce('Cannot deploy there (occupied or blocked)');
    }
    return;
  }

  if (placementMode === 'cabinet' || placementMode === 'parts_cage') {
    if (
      placeTile(
        state,
        pos.x,
        pos.y,
        placementMode,
        placementMode === 'cabinet'
          ? { facing: placementFacing, cabinetType: placementCabinetType, denom: placementDenom }
          : undefined,
      )
    ) {
      gameScene.notifyHud();
      if (placementMode === 'cabinet') {
        hud.announce(`Queued ${CABINET_TYPE_DEFS[placementCabinetType].label} • ${formatDenom(placementDenom)} install (Facing ${placementFacing})`);
      }
    } else {
      hud.announce('Cannot place there (occupied or insufficient cash)');
    }
  }
});

const initCssW = Math.max(1, Math.round(root?.clientWidth || window.innerWidth || 800));
const initCssH = Math.max(1, Math.round(root?.clientHeight || window.innerHeight || 600));
const initDpr = computeEffectiveDpr(initialGraphics, window.devicePixelRatio || 1);

export const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  backgroundColor: RENDER_CONFIG.backgroundHex,
  fps: {
    limit: initialGraphics.fpsCap === 'auto' ? 0 : initialGraphics.fpsCap,
  },
  scale: {
    mode: Phaser.Scale.NONE,
    autoCenter: Phaser.Scale.NO_CENTER,
    width: Math.max(1, Math.round(initCssW * initDpr)),
    height: Math.max(1, Math.round(initCssH * initDpr)),
    zoom: 1 / initDpr,
  },
  scene: [gameScene],
});

const syncViewportSize = (dprOverride?: number): void => {
  const cssW = Math.round(root?.clientWidth || window.visualViewport?.width || window.innerWidth);
  const cssH = Math.round(root?.clientHeight || window.visualViewport?.height || window.innerHeight);
  if (cssW <= 0 || cssH <= 0) return;
  const dpr = dprOverride ?? computeEffectiveDpr(gameScene.getGraphicsConfig(), window.devicePixelRatio || 1);
  const targetW = Math.max(1, Math.round(cssW * dpr));
  const targetH = Math.max(1, Math.round(cssH * dpr));
  const nextZoom = 1 / dpr;
  const zoomChanged = Math.abs(game.scale.zoom - nextZoom) > 1e-4;
  if (zoomChanged) {
    game.scale.zoom = nextZoom;
  }
  if (game.scale.width !== targetW || game.scale.height !== targetH || zoomChanged) {
    game.scale.resize(targetW, targetH);
  }
  if (game.canvas) {
    game.canvas.style.width = `${cssW}px`;
    game.canvas.style.height = `${cssH}px`;
  }
  game.scale.updateBounds();
};
gameScene.setResolutionCapHandler((dpr) => syncViewportSize(dpr));
syncViewportSize(initDpr);
window.addEventListener('resize', () => syncViewportSize());
window.addEventListener('orientationchange', () => window.setTimeout(() => syncViewportSize(), 80));
document.addEventListener('fullscreenchange', () => window.setTimeout(() => syncViewportSize(), 40));
window.visualViewport?.addEventListener('resize', () => syncViewportSize());
if (root && typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => syncViewportSize()).observe(root);
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // Service worker registration is progressive enhancement only.
    });
  });
}
