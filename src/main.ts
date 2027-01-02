/// <reference types="vite/client" />
import { createPlacementController } from './app/placementController';
import { applyGraphicsDomClasses, bootstrapPhaserGame, playPaFallbackChimeIfNeeded, registerServiceWorkerIfProd } from './app/sceneWiring';
import './ui/styles.css';
import { hasPaClip, initPaVoice, speakPaLine, stopPaSpeech } from './audio/paVoice';
import { createLiveRadioCoordinator } from './audio/liveRadioCoordinator';
import { getVoiceQueueDepth } from './audio/voiceQueue';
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
  isRadioExchangeActive,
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
import { initCasinoAmbience, updateAmbienceFloorActivity } from './audio/casinoAmbience';
import {
  getAudioPrefs,
  initAudioUnlock,
  playSfx,
  setAmbienceEnabled,
  setAmbienceVolume,
  setMasterVolume,
  setMusicEnabled,
  setMusicVolume,
  setMuted,
  setPaEnabled,
  setPaIntercomFx,
  setPaVoiceEnabled,
  setPaVolume,
  setRadioEnabled,
  setRadioEnhancedVoices,
  setRadioRogerBeep,
  setRadioVolume,
  setSfxEnabled,
  setVolume,
} from './audio/sfx';
import { GameScene, RENDER_CONFIG } from './render/GameScene';
import {
  applyGraphicsPreset,
  detectDefaultGraphicsConfig,
  loadGraphicsConfig,
  readBrowserGraphicsEnv,
  updateGraphicsSetting,
} from './render/graphicsSettings';
import {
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
  convertMachineTheme,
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
  issueComp,
  kickGuestFromMachine,
  requestMachineOos,
  moveTechTaskPriority,
  offerPlayersClub,
  orderPart,
  pairTechs,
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
initCasinoAmbience();
initPaVoice();
initRadioAudio();
let lastSpokenPaKey: string | null = null;
let lastRadioThemeSig = '';
function syncRadioFloorContext(state: ReturnType<typeof gameScene.getSimState>, forcePrewarm = false): void {
  state.radioDispatchGatingEnabled = true;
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


const initialGraphics = loadGraphicsConfig(readBrowserGraphicsEnv());
applyGraphicsDomClasses(initialGraphics);

const activeVariant = resolveVariantFromUrl(window.location.search, window.location.pathname);

export const gameScene = new GameScene({ initialGraphics, variant: activeVariant });
syncRadioFloorContext(gameScene.getSimState(), true);

const placement = createPlacementController(gameScene, () => hud);
function clearActivePlacement(): void { placement.clear(); }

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
  onSetMasterVolume: (volume) => {
    setMasterVolume(volume);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetSfxEnabled: (enabled) => {
    setSfxEnabled(enabled);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetAudioVolume: (volume) => {
    setVolume(volume);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetMusicEnabled: (enabled) => {
    setMusicEnabled(enabled);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetMusicVolume: (volume) => {
    setMusicVolume(volume);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetAmbienceEnabled: (enabled) => {
    setAmbienceEnabled(enabled);
    hud.updateAudioPrefs(getAudioPrefs());
  },
  onSetAmbienceVolume: (volume) => {
    setAmbienceVolume(volume);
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
  onPlacementModeChange: (mode) => placement.setMode(mode),
  onPlacementModelChange: (modelId) => placement.setModelId(modelId),
  onPlacementCabinetTypeChange: (cabType) => placement.setCabinetType(cabType),
  onPlacementDenomChange: (denom) => placement.setDenom(denom),
  onPlacementFacingChange: (facing) => placement.setFacing(facing),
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
  onConvertTheme: (machineId, targetThemeId) => {
    const res = convertMachineTheme(gameScene.getSimState(), machineId, targetThemeId);
    if (res.ok) gameScene.notifyHud();
    return res;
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
    const ok = assignTechToMachine(state, techId, machineId);
    if (ok) {
      gameScene.notifyHud();
      liveRadio.handleManualDispatch(techId, machineId, machineBefore, techBefore, openTicketBefore);
    }
    return ok;
  },
  onMoveMachine: (machineId) => {
    const machine = gameScene.getSimState().machines.find((m) => m.id === machineId);
    const nextFacing = machine?.facing ?? placement.getFacing();
    placement.startMoveMachine(machineId, {
      facing: nextFacing,
      modelId: machine?.modelId ?? 'video',
      cabinetType: machine ? getEffectiveCabinetType(machine) : 'video',
      denom: machine ? getEffectiveDenom(machine) : 0.25,
    });
    hud.setPlacementMode(
      'move_machine',
      `Click a tile or current spot to place ${machineId.toUpperCase()} (R to rotate, Facing ${nextFacing})`,
      nextFacing,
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
    placement.startMoveCage(source);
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
    liveRadio.hardStopAll('game_reset', 'main.onReset');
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
    placement.startRoomPlacement('place_room', roomId, def.width, def.height);
    hud.setPlacementMode('place_room', `Tap floor to place ${def.label} (${def.width}×${def.height} · R to rotate)`);
  },
  onSelectRoom: (roomId) => gameScene.selectRoom(roomId),
  onMoveRoom: (roomId) => {
    const room = getRoom(gameScene.getSimState(), roomId);
    if (!room) return;
    placement.startRoomPlacement('move_room', roomId, room.width, room.height, room.facing ?? placement.getFacing());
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
    placement.startRoomPlacement('set_room_door', roomId, room.width, room.height);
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
  onRotateRoomPreview: () => placement.rotateRoomDims(),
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
      liveRadio.hardStopAll('debug_stop_button', 'main.debugCallbacks.onStopRadio');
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

const liveRadio = createLiveRadioCoordinator({
  getState: () => gameScene.getSimState(),
  resolveVoice: resolveVoiceForStaff,
  speakExchange: speakRadioExchange,
  speakCall: speakRadioCall,
  cancelExchange: cancelRadioExchange,
  attachTech: attachTechToRadioExchange,
  isExchangeActive: isRadioExchangeActive,
  stopRadioCalls,
  getQueueDepth: () => getVoiceQueueDepth('radio'),
});

gameScene.setMachineFaultHandler((machine) => {
  liveRadio.handleMachineFaulted(machine);
});

gameScene.setRadioEventHandler((ev) => {
  liveRadio.handleRadioEvent(ev);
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
  liveRadio.syncFloorState();
  updateAmbienceFloorActivity(snapshot.activeMachines, state.machines.length);
  const pa = state.paState?.current;
  if (pa) {
    const paKey = `${pa.id}@${pa.expiresAt}`;
    if (paKey !== lastSpokenPaKey) {
      lastSpokenPaKey = paKey;
      const spoke = speakPaLine({ id: pa.id, text: pa.text, priority: pa.priority });
      if (!spoke) {
        playPaFallbackChimeIfNeeded(pa.priority);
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

gameScene.setTileClickHandler((pos) => placement.handleTileClick(pos));

export const game = bootstrapPhaserGame(root, gameScene, initialGraphics);
registerServiceWorkerIfProd();
