import './debugPanel.css';
import {
  clearRadioClipCache,
  formatLastRadioAbort,
  getKokoroVoiceMemorySnapshot,
  getLastRadioAbort,
  getNeuralVoiceStatus,
  getRadioReadinessSnapshot,
  onRadioAbortChange,
  radioClipCache,
} from '../audio/radioAudio';
import type { RadioReadinessSnapshot } from '../audio/radioAudio';
import { ALL_SFX_CUES } from '../audio/sfx';
import type { SfxCue } from '../audio/sfx';
import { collectAudioStorageTelemetry, formatBytes } from '../audio/storageStats';
import { GRAPHICS_PRESET_META, NAMED_GRAPHICS_PRESETS } from '../render/graphicsSettings';
import type { GraphicsPreset, NamedGraphicsPreset, RenderDiagnostics } from '../render/graphicsSettings';
import { PAR_HOLD_TUNING } from '../sim/cabinets';
import { PA_CATEGORIES } from '../sim/flavor';
import type { PaCategory } from '../sim/flavor';
import { DEBUG_CONFIG } from '../sim/debug';
import type { DebugGamingMode, DebugPartsMode, DebugSnapshot, DebugStaffAction, DebugVarianceMode } from '../sim/debug';
import { DEEP_FAULT_CATALOG, DEEP_FAULT_IDS } from '../sim/faultCatalog';
import { FLOOR_EVENT_DEFS } from '../sim/floorEventConfig';
import { FAULT_CATALOG } from '../sim/faults';
import { AMBIGUOUS_SYMPTOM_IDS, SYMPTOM_MATRIX } from '../sim/symptomMatrix';
import type { AmbiguousSymptomId, CoinTestDebugOutcome, DeepFaultId, DenomValue, FaultId, FloorEventId, GamingFineTier, PatronTier, PrioritySlotCapMode, ShiftName } from '../sim/types';
import { FAULT_META } from './inspector';

export interface DebugPanelCallbacks {
  onTriggerFault: (faultId: FaultId, machineId?: string) => string | null;
  onTriggerStumped: (faultId: FaultId, machineId?: string) => string | null;
  onAdjustCash: (delta: number) => void;
  onSetReputation: (value: number) => void;
  onSetEconomyBalance?: (value: number) => void;
  onTimeWarp: (seconds: number) => void;
  onSetPartsStock: (mode: DebugPartsMode) => void;
  onDeliverOrders: () => number;
  onSetGamingInspector: (mode: DebugGamingMode) => void;
  onStaffAction: (action: DebugStaffAction) => void;
  onTriggerJackpot?: (machineId?: string) => string | null;
  onSimulateVariance?: (mode: DebugVarianceMode, machineId?: string) => string | null;
  onToggleCoinTest?: (machineId?: string) => void;
  onRotateCabinet?: (machineId?: string) => void;
  onSpawnPatron?: (tier: PatronTier) => void;
  onSetPatronHappiness?: (value: number) => void;
  onPlayersClubDebug?: (mode: 'force' | 'roll') => void;
  onTriggerHardTilt?: (machineId?: string) => void;
  onTriggerJackpotAura?: (machineId?: string) => void;
  onSetGamingMood?: (mood: number) => void;
  onTriggerSurpriseAudit?: () => void;
  onMasterCoreFaults?: () => void;
  onToggleLeadSuspend?: () => void;
  onSpawnHappyAnonGuest?: () => void;
  onAdvanceShift?: () => void;
  onJumpToShift?: (shift: ShiftName) => void;
  onFlagMultipleCoinTests?: () => void;
  onSetPrioritySlotCap?: (mode: PrioritySlotCapMode) => void;
  onLogSampleDiscipline?: (kind: 'verbal' | 'written' | 'internal_audit') => void;
  onIssueGamingFine?: (tier: GamingFineTier, machineId?: string) => void;
  onTriggerFloorEvent?: (id: FloorEventId) => void;
  onClearFloorEvent?: () => void;
  onSeedMetricsHistory?: () => void;
  onClearMetricsHistory?: () => void;
  onFireWithoutFinal?: () => void;
  onUnlockAllRooms?: () => void;
  onSpawnSupportStaff?: (role: 'cage_cashier' | 'cocktail_server' | 'club_host') => void;
  onTestBreakRoomRecovery?: () => void;
  onSpawnAmbiguousTilt?: (symptomId: AmbiguousSymptomId, forceFirst: boolean, machineId?: string) => void;
  onForceBlindSwapBreakage?: (machineId?: string) => void;
  onSpawnUnpairedTech0?: () => void;
  onToggleFreeRoomEdits?: () => void;
  onVerifyRoomPathing?: () => void;
  onSetMachineDenom?: (denom: DenomValue, machineId?: string) => void;
  onSpawnTieredCrowd?: () => void;
  onSpawnDeepCase?: (
    symptomId: DeepFaultId,
    options: {
      machineId?: string;
      rootCauseId?: string;
      forceIntermittent?: boolean;
      forceDisputedJackpot?: boolean;
      forceStumped?: boolean;
    },
  ) => void;
  onTriggerRepeatCallNow?: (machineId?: string) => void;
  onToggleRevealHiddenCause?: () => void;
  onToggleRenderMode?: () => void;
  onToggleDepthGrid?: () => void;
  onSpawnArtShowcase?: () => void;
  onMarkOosFine?: (machineId?: string) => void;
  onSetCoinTestOutcome?: (mode: CoinTestDebugOutcome) => void;
  onFlagMachineMeal?: (machineId?: string) => void;
  onInjectUnflaggedSeal?: (machineId?: string) => void;
  onCompleteMachineAuditNow?: (machineId?: string) => void;
  onSeedStaffLog?: () => void;
  onTestStaffLogCap?: () => void;
  onClearStaffLog?: () => void;
  onSetGraphicsPreset?: (preset: NamedGraphicsPreset) => void;
  onBurstVisualLoad?: () => void;
  onFirePa?: (category: PaCategory) => void;
  onPreviewSfx?: (cue: SfxCue) => void;
  onTestPaDuckedSfx?: () => void;
  onStopPa?: () => void;
  onTestRadioBurst?: () => void;
  onStopRadio?: () => void;
  onToggleRadioAllVoices?: () => void;
  onClearRadioCache?: () => void;
  onOpenAudioDebug?: () => void;
  onQueueGracefulOos?: (machineId?: string) => void;
  onForceGuestLeave?: (machineId?: string) => void;
}

export interface DebugPanelController {
  readonly element: HTMLElement;
  update: (
    snapshot: DebugSnapshot,
    renderDiagnostics?: RenderDiagnostics,
    graphicsPreset?: GraphicsPreset,
  ) => void;
  updateRadioReadiness: (snapshot: RadioReadinessSnapshot) => void;
  setVisible?: (visible: boolean) => void;
  destroy?: () => void;
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function makeDebugBtn(label: string, onClick: () => void, tone?: 'danger' | 'warn' | 'ok' | 'accent'): HTMLButtonElement {
  const btn = createEl('button', 'hud-btn hud-debug-btn', label);
  btn.type = 'button';
  if (tone) btn.dataset.tone = tone;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

function makeSection(title: string): { root: HTMLDivElement; body: HTMLDivElement } {
  const root = createEl('div', 'hud-debug-section');
  root.append(createEl('span', 'hud-debug-label', title));
  const body = createEl('div', 'hud-debug-grid');
  root.append(body);
  return { root, body };
}

export function createDebugPanel(callbacks: DebugPanelCallbacks): DebugPanelController {
  let lastMachineSig = '';

  const panel = createEl('div', 'hud-debug-panel');
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());

  // 1. Live telemetry grid (updated in place)
  const telSection = createEl('div', 'hud-debug-section');
  telSection.append(createEl('span', 'hud-debug-label', 'Live Telemetry'));
  const telGrid = createEl('div', 'hud-debug-telemetry');
  const mkCell = (label: string): HTMLSpanElement => {
    const cell = createEl('div', 'hud-debug-cell');
    const val = createEl('span', 'hud-debug-val', '—');
    cell.append(createEl('span', 'hud-debug-cell-lbl', label), val);
    telGrid.append(cell);
    return val;
  };
  const timeVal = mkCell('Time');
  const speedVal = mkCell('Speed');
  const patronsVal = mkCell('Patrons');
  const ticketsVal = mkCell('Tickets');
  const ordersVal = mkCell('Orders');
  const diagVal = mkCell('Diag');
  const gamingVal = mkCell('Gaming');
  const floorVal = mkCell('Use/Flt/OOS');
  telSection.append(telGrid);

  // 2. Fault injection
  const faultSection = createEl('div', 'hud-debug-section');
  faultSection.append(createEl('span', 'hud-debug-label', 'Fault Injection'));
  const selectsRow = createEl('div', 'hud-debug-selects');

  const faultSelect = document.createElement('select');
  faultSelect.className = 'hud-debug-select';
  faultSelect.setAttribute('aria-label', 'Select fault to inject');
  for (const f of FAULT_CATALOG) {
    const opt = document.createElement('option');
    opt.value = f.id;
    opt.textContent = FAULT_META[f.id].label;
    faultSelect.append(opt);
  }

  const cabSelect = document.createElement('select');
  cabSelect.className = 'hud-debug-select';
  cabSelect.setAttribute('aria-label', 'Select target cabinet');

  const populateCabinets = (ids: readonly string[]): void => {
    const prev = cabSelect.value;
    cabSelect.replaceChildren();
    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.textContent = 'Auto Cabinet';
    cabSelect.append(autoOpt);
    for (const id of ids) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id.toUpperCase();
      cabSelect.append(opt);
    }
    if (prev && ids.includes(prev)) cabSelect.value = prev;
  };
  populateCabinets([]);
  selectsRow.append(faultSelect, cabSelect);

  const faultBtns = createEl('div', 'hud-debug-grid');
  faultBtns.append(
    makeDebugBtn('Trigger Fault', () => {
      callbacks.onTriggerFault(faultSelect.value as FaultId, cabSelect.value || undefined);
    }, 'danger'),
    makeDebugBtn('Trigger Stumped', () => {
      callbacks.onTriggerStumped(faultSelect.value as FaultId, cabSelect.value || undefined);
    }, 'warn'),
  );
  faultSection.append(selectsRow, faultBtns);

  // 3. Economy & Time
  const econSection = makeSection('Economy & Time');
  const cashK = Math.round(DEBUG_CONFIG.cashStep / 1000);
  econSection.body.classList.add('hud-debug-grid-3');
  econSection.body.append(
    makeDebugBtn(`+$${cashK}k`, () => callbacks.onAdjustCash(DEBUG_CONFIG.cashStep), 'ok'),
    makeDebugBtn(`-$${cashK}k`, () => callbacks.onAdjustCash(-DEBUG_CONFIG.cashStep), 'danger'),
    makeDebugBtn(`Rep ${DEBUG_CONFIG.fullReputation}`, () => callbacks.onSetReputation(DEBUG_CONFIG.fullReputation), 'accent'),
    makeDebugBtn(`+${DEBUG_CONFIG.timeWarpShortSec}s Warp`, () => callbacks.onTimeWarp(DEBUG_CONFIG.timeWarpShortSec)),
    makeDebugBtn(`+${DEBUG_CONFIG.timeWarpLongSec}s Warp`, () => callbacks.onTimeWarp(DEBUG_CONFIG.timeWarpLongSec)),
  );

  const sliderBox = createEl('div', 'hud-debug-slider-box');
  const sliderHead = createEl('div', 'hud-debug-slider-head');
  const sliderLabel = createEl('label', 'hud-debug-cell-lbl', 'Economy Balance');
  sliderLabel.htmlFor = 'hud-debug-econ-slider';
  const sliderVal = createEl('span', 'hud-debug-val', '1.00× Par');
  sliderHead.append(sliderLabel, sliderVal);
  const econSlider = document.createElement('input');
  econSlider.id = 'hud-debug-econ-slider';
  econSlider.className = 'hud-debug-slider';
  econSlider.type = 'range';
  econSlider.min = String(PAR_HOLD_TUNING.minEconomyBalance);
  econSlider.max = String(PAR_HOLD_TUNING.maxEconomyBalance);
  econSlider.step = String(PAR_HOLD_TUNING.economyBalanceStep);
  econSlider.value = String(PAR_HOLD_TUNING.defaultEconomyBalance);
  const formatBalanceTag = (v: number): string =>
    v < 0.99 ? `${v.toFixed(2)}× Loose` : v > 2.0 ? `${v.toFixed(2)}× Rich` : v > 1.01 ? `${v.toFixed(2)}× Tight` : `${v.toFixed(2)}× Par`;
  econSlider.addEventListener('input', (e) => {
    e.stopPropagation();
    const next = Number(econSlider.value);
    sliderVal.textContent = formatBalanceTag(next);
    callbacks.onSetEconomyBalance?.(next);
  });
  const sliderTicks = createEl('div', 'hud-debug-slider-ticks');
  sliderTicks.append(
    createEl('span', undefined, '0.5× Loose'),
    createEl('span', undefined, '1.0× Par'),
    createEl('span', undefined, '2.5× Rich'),
  );
  sliderBox.append(sliderHead, econSlider, sliderTicks);
  econSection.root.append(sliderBox);

  // 4. Parts & Shipments
  const partsSection = makeSection('Parts & Shipments');
  partsSection.body.append(
    makeDebugBtn(`Refill +${DEBUG_CONFIG.refillPartQty}`, () => callbacks.onSetPartsStock('refill'), 'ok'),
    makeDebugBtn('Empty Stock', () => callbacks.onSetPartsStock('empty'), 'danger'),
    makeDebugBtn(`+${DEBUG_CONFIG.brokenCoreQty} Cores`, () => callbacks.onSetPartsStock('add_cores'), 'warn'),
    makeDebugBtn('Deliver Orders', () => callbacks.onDeliverOrders(), 'accent'),
  );

  // 5. Gaming Inspector
  const gamingSection = makeSection('Gaming Inspector');
  gamingSection.body.append(
    makeDebugBtn('Gaming On-Site', () => callbacks.onSetGamingInspector('arrive_now'), 'warn'),
    makeDebugBtn('Clear Gaming', () => callbacks.onSetGamingInspector('depart_now')),
  );

  // 6. Staff
  const staffSection = makeSection('Staff');
  staffSection.body.append(
    makeDebugBtn('Full Stamina', () => callbacks.onStaffAction('restore_stamina'), 'ok'),
    makeDebugBtn('Tire Staff', () => callbacks.onStaffAction('drain_stamina'), 'warn'),
    makeDebugBtn('Max Mastery', () => callbacks.onStaffAction('max_mastery'), 'accent'),
    makeDebugBtn('Zero Mastery', () => callbacks.onStaffAction('reset_mastery'), 'danger'),
  );

  // 7. Task 30 Controls
  const task30Section = makeSection('Task 30 Controls');
  task30Section.body.classList.add('hud-debug-grid-3');
  task30Section.body.append(
    makeDebugBtn('Trigger Jackpot', () => {
      callbacks.onTriggerJackpot?.(cabSelect.value || undefined);
    }, 'warn'),
    makeDebugBtn('+10 Spins', () => {
      callbacks.onSimulateVariance?.('spins', cabSelect.value || undefined);
    }, 'ok'),
    makeDebugBtn('Force -15% Var', () => {
      callbacks.onSimulateVariance?.('cold', cabSelect.value || undefined);
    }, 'danger'),
    makeDebugBtn('Toggle Coin Test', () => {
      callbacks.onToggleCoinTest?.(cabSelect.value || undefined);
    }, 'accent'),
    makeDebugBtn('Rotate Cabinet', () => {
      callbacks.onRotateCabinet?.(cabSelect.value || undefined);
    }),
  );

  // 8. Task 31: Guests & Mood
  const task31Section = makeSection('Task 31: Guests & Mood');
  task31Section.body.classList.add('hud-debug-grid-3');
  task31Section.body.append(
    makeDebugBtn('Spawn BRZ', () => callbacks.onSpawnPatron?.('bronze')),
    makeDebugBtn('Spawn SLV', () => callbacks.onSpawnPatron?.('silver'), 'accent'),
    makeDebugBtn('Spawn GLD', () => callbacks.onSpawnPatron?.('gold'), 'warn'),
    makeDebugBtn('Spawn PLT', () => callbacks.onSpawnPatron?.('platinum'), 'ok'),
    makeDebugBtn('Mood 15', () => callbacks.onSetPatronHappiness?.(15), 'danger'),
    makeDebugBtn('Mood 50', () => callbacks.onSetPatronHappiness?.(50), 'warn'),
    makeDebugBtn('Mood 95', () => callbacks.onSetPatronHappiness?.(95), 'ok'),
    makeDebugBtn('Force Club', () => callbacks.onPlayersClubDebug?.('force'), 'ok'),
    makeDebugBtn('Club Roll', () => callbacks.onPlayersClubDebug?.('roll'), 'accent'),
    makeDebugBtn('Hard Tilt', () => callbacks.onTriggerHardTilt?.(cabSelect.value || undefined), 'danger'),
    makeDebugBtn('JP Aura', () => callbacks.onTriggerJackpotAura?.(cabSelect.value || undefined), 'warn'),
  );

  // 9. Task 32: Policies & Gaming
  const task32Section = makeSection('Task 32: Policies & Gaming');
  task32Section.body.classList.add('hud-debug-grid-3');
  task32Section.body.append(
    makeDebugBtn('G-Rep 20', () => callbacks.onSetGamingMood?.(20), 'danger'),
    makeDebugBtn('G-Rep 60', () => callbacks.onSetGamingMood?.(60), 'warn'),
    makeDebugBtn('G-Rep 90', () => callbacks.onSetGamingMood?.(90), 'ok'),
    makeDebugBtn('Surprise Audit', () => callbacks.onTriggerSurpriseAudit?.(), 'danger'),
    makeDebugBtn('Master Faults', () => callbacks.onMasterCoreFaults?.(), 'accent'),
    makeDebugBtn('Toggle Lead', () => callbacks.onToggleLeadSuspend?.(), 'warn'),
    makeDebugBtn('Happy Anon', () => callbacks.onSpawnHappyAnonGuest?.(), 'ok'),
    makeDebugBtn('Fine: Minor', () => callbacks.onIssueGamingFine?.('minor', cabSelect.value || undefined), 'warn'),
    makeDebugBtn('Fine: Mod', () => callbacks.onIssueGamingFine?.('moderate', cabSelect.value || undefined), 'danger'),
    makeDebugBtn('Fine: Major', () => callbacks.onIssueGamingFine?.('major', cabSelect.value || undefined), 'danger'),
  );

  // 10. Task 33: Shifts & Sweeps
  const task33Section = makeSection('Task 33: Shifts & Sweeps');
  task33Section.body.classList.add('hud-debug-grid-3');
  task33Section.body.append(
    makeDebugBtn('Next Shift', () => callbacks.onAdvanceShift?.(), 'accent'),
    makeDebugBtn('Day', () => callbacks.onJumpToShift?.('day')),
    makeDebugBtn('Swing', () => callbacks.onJumpToShift?.('swing'), 'warn'),
    makeDebugBtn('Graveyard', () => callbacks.onJumpToShift?.('graveyard')),
    makeDebugBtn('Flag 3 CT', () => callbacks.onFlagMultipleCoinTests?.(), 'danger'),
    makeDebugBtn('Cap: 3', () => callbacks.onSetPrioritySlotCap?.('base')),
    makeDebugBtn('Cap: 4', () => callbacks.onSetPrioritySlotCap?.('expanded'), 'accent'),
    makeDebugBtn('Cap: Full', () => callbacks.onSetPrioritySlotCap?.('full'), 'ok'),
    makeDebugBtn('Log Verbal', () => callbacks.onLogSampleDiscipline?.('verbal'), 'warn'),
    makeDebugBtn('Log Written', () => callbacks.onLogSampleDiscipline?.('written'), 'danger'),
    makeDebugBtn('Log Audit Coach', () => callbacks.onLogSampleDiscipline?.('internal_audit'), 'accent'),
  );

  // 11. Task 34: Events & Charts
  const task34Section = makeSection('Task 34: Events & Charts');
  task34Section.body.classList.add('hud-debug-grid-3');
  const makeEventBtn = (id: FloorEventId, label: string, tone: 'danger' | 'warn' | 'ok'): HTMLButtonElement => {
    const def = FLOOR_EVENT_DEFS[id];
    const btn = makeDebugBtn(label, () => callbacks.onTriggerFloorEvent?.(id), tone);
    btn.dataset.tooltipTitle = `${def.icon} ${def.name}`;
    btn.dataset.tooltip = `${def.summary} (${def.durationSec}s)`;
    return btn;
  };
  const clearEventBtn = makeDebugBtn('Clear Events', () => callbacks.onClearFloorEvent?.());
  clearEventBtn.dataset.tooltip = 'End all currently active global floor events';
  task34Section.body.append(
    makeEventBtn('POWER_FLICKER', '⚡ Flicker', 'danger'),
    makeEventBtn('HEAT_WAVE', '☀ Heat Wave', 'warn'),
    makeEventBtn('PARTS_SURGE', '📦 Parts Surge', 'warn'),
    makeEventBtn('VIP_SURGE', '💎 VIP Surge', 'ok'),
    makeEventBtn('AUDIT_WAVE', '🛡 Audit Wave', 'danger'),
    clearEventBtn,
    makeDebugBtn('Seed 40 Stats', () => callbacks.onSeedMetricsHistory?.(), 'accent'),
    makeDebugBtn('Clear Stats', () => callbacks.onClearMetricsHistory?.()),
    makeDebugBtn('Fire w/o Final', () => callbacks.onFireWithoutFinal?.(), 'danger'),
  );

  // 12. Task 35: Rooms & Support
  const task35Section = makeSection('Task 35: Rooms & Support');
  task35Section.body.classList.add('hud-debug-grid-3');
  task35Section.body.append(
    makeDebugBtn('Unlock All Rooms', () => callbacks.onUnlockAllRooms?.(), 'ok'),
    makeDebugBtn('+ Cashier', () => callbacks.onSpawnSupportStaff?.('cage_cashier'), 'accent'),
    makeDebugBtn('+ Server', () => callbacks.onSpawnSupportStaff?.('cocktail_server'), 'accent'),
    makeDebugBtn('+ Club Host', () => callbacks.onSpawnSupportStaff?.('club_host'), 'accent'),
    makeDebugBtn('Test Break Room', () => callbacks.onTestBreakRoomRecovery?.(), 'warn'),
  );

  // 13. Task 36: Multi-Cause & Auto-Pair
  const task36Section = makeSection('Task 36: Multi-Cause & Auto-Pair');
  const symptomSelect = document.createElement('select');
  symptomSelect.className = 'hud-debug-select';
  symptomSelect.setAttribute('aria-label', 'Select ambiguous symptom');
  for (const sId of AMBIGUOUS_SYMPTOM_IDS) {
    const opt = document.createElement('option');
    opt.value = sId;
    opt.textContent = SYMPTOM_MATRIX[sId].title;
    symptomSelect.append(opt);
  }
  task36Section.root.insertBefore(symptomSelect, task36Section.body);
  task36Section.body.classList.add('hud-debug-grid-3');
  task36Section.body.append(
    makeDebugBtn('Random Tilt', () => {
      callbacks.onSpawnAmbiguousTilt?.(symptomSelect.value as AmbiguousSymptomId, false, cabSelect.value || undefined);
    }, 'warn'),
    makeDebugBtn('Force Cause', () => {
      callbacks.onSpawnAmbiguousTilt?.(symptomSelect.value as AmbiguousSymptomId, true, cabSelect.value || undefined);
    }, 'accent'),
    makeDebugBtn('Blind-Swap Break', () => {
      callbacks.onForceBlindSwapBreakage?.(cabSelect.value || undefined);
    }, 'danger'),
    makeDebugBtn('+ Unpaired T0', () => {
      callbacks.onSpawnUnpairedTech0?.();
    }, 'ok'),
  );

  // 14. Task 37: Freeform Rooms
  const task37Section = makeSection('Task 37: Freeform Rooms');
  task37Section.body.append(
    makeDebugBtn('Free Room Edits', () => callbacks.onToggleFreeRoomEdits?.(), 'accent'),
    makeDebugBtn('Verify Pathing', () => callbacks.onVerifyRoomPathing?.(), 'ok'),
  );

  // 15. Task 38: Type & Denom
  const task38Section = makeSection('Task 38: Type & Denom');
  task38Section.body.classList.add('hud-debug-grid-3');
  const quickDenoms: readonly { value: DenomValue; label: string }[] = [
    { value: 0.01, label: '1¢' },
    { value: 0.25, label: '25¢' },
    { value: 1, label: '$1' },
    { value: 5, label: '$5' },
    { value: 25, label: '$25' },
  ];
  for (const d of quickDenoms) {
    task38Section.body.append(
      makeDebugBtn(`Set ${d.label}`, () => callbacks.onSetMachineDenom?.(d.value, cabSelect.value || undefined), d.value >= 5 ? 'warn' : 'accent'),
    );
  }
  task38Section.body.append(
    makeDebugBtn('Spawn Crowd', () => callbacks.onSpawnTieredCrowd?.(), 'ok'),
  );

  // 16. Task 39: Deep Diagnostics v2
  const task39Section = makeSection('Task 39: Deep Diagnostics v2');
  const deepClusterSelect = document.createElement('select');
  deepClusterSelect.className = 'hud-debug-select';
  deepClusterSelect.setAttribute('aria-label', 'Select deep fault cluster');
  for (const dId of DEEP_FAULT_IDS) {
    const opt = document.createElement('option');
    opt.value = dId;
    opt.textContent = DEEP_FAULT_CATALOG[dId].displayTitle;
    deepClusterSelect.append(opt);
  }
  const deepCauseSelect = document.createElement('select');
  deepCauseSelect.className = 'hud-debug-select';
  deepCauseSelect.setAttribute('aria-label', 'Select hidden root cause');
  const syncDeepCauses = (): void => {
    deepCauseSelect.replaceChildren();
    const randOpt = document.createElement('option');
    randOpt.value = '';
    randOpt.textContent = 'Random root cause';
    deepCauseSelect.append(randOpt);
    const cluster = DEEP_FAULT_CATALOG[deepClusterSelect.value as DeepFaultId];
    for (const rc of cluster.rootCauses) {
      const opt = document.createElement('option');
      opt.value = rc.id;
      opt.textContent = rc.label;
      deepCauseSelect.append(opt);
    }
  };
  syncDeepCauses();
  deepClusterSelect.addEventListener('change', syncDeepCauses);

  const deepFlagsRow = createEl('div', 'hud-debug-grid-3');
  const makeCheck = (lbl: string): { wrap: HTMLLabelElement; input: HTMLInputElement } => {
    const wrap = document.createElement('label');
    wrap.style.cssText = 'display:flex;align-items:center;gap:4px;font-size:0.65rem;color:#cbd5e1;';
    const input = document.createElement('input');
    input.type = 'checkbox';
    wrap.append(input, document.createTextNode(lbl));
    return { wrap, input };
  };
  const chkIntermittent = makeCheck('Intermit.');
  const chkDisputed = makeCheck('Disputed');
  const chkStumped = makeCheck('Stumped');
  deepFlagsRow.append(chkIntermittent.wrap, chkDisputed.wrap, chkStumped.wrap);

  task39Section.root.insertBefore(deepClusterSelect, task39Section.body);
  task39Section.root.insertBefore(deepCauseSelect, task39Section.body);
  task39Section.root.insertBefore(deepFlagsRow, task39Section.body);
  task39Section.body.classList.add('hud-debug-grid-3');
  task39Section.body.append(
    makeDebugBtn('Spawn Deep Case', () => {
      callbacks.onSpawnDeepCase?.(deepClusterSelect.value as DeepFaultId, {
        machineId: cabSelect.value || undefined,
        rootCauseId: deepCauseSelect.value || undefined,
        forceIntermittent: chkIntermittent.input.checked || undefined,
        forceDisputedJackpot: chkDisputed.input.checked || undefined,
        forceStumped: chkStumped.input.checked || undefined,
      });
    }, 'warn'),
    makeDebugBtn('Trigger Repeat', () => {
      callbacks.onTriggerRepeatCallNow?.(cabSelect.value || undefined);
    }, 'danger'),
    makeDebugBtn('Reveal Cause', () => {
      callbacks.onToggleRevealHiddenCause?.();
    }, 'accent'),
  );

  // 17. Task 40: Sprites & Visuals
  const task40Section = makeSection('Task 40: Sprites & Visuals');
  task40Section.body.classList.add('hud-debug-grid-3');
  task40Section.body.append(
    makeDebugBtn('Sprites / Min', () => callbacks.onToggleRenderMode?.(), 'accent'),
    makeDebugBtn('Depth & Grid', () => callbacks.onToggleDepthGrid?.(), 'warn'),
    makeDebugBtn('Art Showcase', () => callbacks.onSpawnArtShowcase?.(), 'ok'),
  );

  // 18. Task 41: Audit & Coin Test
  const task41Section = makeSection('Task 41: Audit & Coin Test');
  const ctOutcomeSelect = document.createElement('select');
  ctOutcomeSelect.className = 'hud-debug-select';
  ctOutcomeSelect.setAttribute('aria-label', 'Coin test outcome override');
  for (const [val, label] of [
    ['normal', 'Outcome: Normal'],
    ['force_pass', 'Outcome: Force Pass'],
    ['force_fail', 'Outcome: Force Fail'],
  ] as const) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    ctOutcomeSelect.append(opt);
  }
  ctOutcomeSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    callbacks.onSetCoinTestOutcome?.(ctOutcomeSelect.value as CoinTestDebugOutcome);
  });
  task41Section.root.insertBefore(ctOutcomeSelect, task41Section.body);
  task41Section.body.append(
    makeDebugBtn('Mark OOS (Fine)', () => callbacks.onMarkOosFine?.(cabSelect.value || undefined), 'danger'),
  );

  // 19. Task 42: Single-Cab Audit
  const task42Section = makeSection('Task 42: Single-Cab Audit');
  task42Section.body.classList.add('hud-debug-grid-3');
  task42Section.body.append(
    makeDebugBtn('Flag MEAL !', () => callbacks.onFlagMachineMeal?.(cabSelect.value || undefined), 'warn'),
    makeDebugBtn('Inject Seal Issue', () => callbacks.onInjectUnflaggedSeal?.(cabSelect.value || undefined), 'danger'),
    makeDebugBtn('Complete Audit', () => callbacks.onCompleteMachineAuditNow?.(cabSelect.value || undefined), 'ok'),
  );

  // 20. Task 43: Staff Logs
  const task43Section = makeSection('Task 43: Staff Logs');
  task43Section.body.classList.add('hud-debug-grid-3');
  task43Section.body.append(
    makeDebugBtn('Seed Staff Log', () => callbacks.onSeedStaffLog?.(), 'accent'),
    makeDebugBtn('Test 100-Cap', () => callbacks.onTestStaffLogCap?.(), 'warn'),
    makeDebugBtn('Clear Staff Log', () => callbacks.onClearStaffLog?.(), 'danger'),
  );

  // 21. Task 44: Graphics & Perf
  const task44Section = makeSection('Task 44: Graphics & Perf');
  const gfxDiagGrid = createEl('div', 'hud-debug-telemetry');
  const mkGfxCell = (label: string): HTMLSpanElement => {
    const cell = createEl('div', 'hud-debug-cell');
    const val = createEl('span', 'hud-debug-val', '—');
    cell.append(createEl('span', 'hud-debug-cell-lbl', label), val);
    gfxDiagGrid.append(cell);
    return val;
  };
  const gfxFpsVal = mkGfxCell('FPS');
  const gfxObjVal = mkGfxCell('Objects');
  const gfxTweenVal = mkGfxCell('Tweens');
  const gfxDprVal = mkGfxCell('Eff DPR');
  task44Section.root.insertBefore(gfxDiagGrid, task44Section.body);
  task44Section.body.classList.add('hud-debug-grid-3');
  const gfxPresetBtns = new Map<NamedGraphicsPreset, HTMLButtonElement>();
  for (const preset of NAMED_GRAPHICS_PRESETS) {
    const btn = makeDebugBtn(
      GRAPHICS_PRESET_META[preset].label,
      () => callbacks.onSetGraphicsPreset?.(preset),
      preset === 'high' ? 'ok' : preset === 'medium' ? 'accent' : preset === 'low' ? 'warn' : undefined,
    );
    btn.dataset.preset = preset;
    btn.dataset.tooltip = GRAPHICS_PRESET_META[preset].summary;
    gfxPresetBtns.set(preset, btn);
    task44Section.body.append(btn);
  }
  task44Section.body.append(
    makeDebugBtn('Burst Visual Load', () => callbacks.onBurstVisualLoad?.(), 'warn'),
  );

  // 22. Task 45–47: PA, Radio & SFX
  const task45Section = makeSection('Task 45–47: PA, Radio & SFX');
  const paSelect = document.createElement('select');
  paSelect.className = 'hud-debug-select';
  paSelect.setAttribute('aria-label', 'Select PA category');
  for (const cat of PA_CATEGORIES) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = `PA: ${cat.toUpperCase()}`;
    paSelect.append(opt);
  }
  const paRow = createEl('div', 'hud-debug-selects');
  paRow.append(
    paSelect,
    makeDebugBtn('Fire PA', () => callbacks.onFirePa?.(paSelect.value as PaCategory), 'accent'),
  );
  const radioDiagGrid = createEl('div', 'hud-debug-telemetry');
  const mkRadioCell = (label: string): HTMLSpanElement => {
    const cell = createEl('div', 'hud-debug-cell');
    const val = createEl('span', 'hud-debug-val', '—');
    cell.append(createEl('span', 'hud-debug-cell-lbl', label), val);
    radioDiagGrid.append(cell);
    return val;
  };
  const radioReadyVal = mkRadioCell('Voices Ready');
  const radioClausesVal = mkRadioCell('Clauses');
  const radioPoolVal = mkRadioCell('Voice Pool');

  const radioAllBtn = makeDebugBtn(
    'All-27: OFF (Priority order)',
    () => callbacks.onToggleRadioAllVoices?.(),
    'accent',
  );
  radioAllBtn.dataset.tooltip =
    'Debug override: Priority order (staff + 2 standby) when OFF, or full All-27 pool when ON';
  radioAllBtn.setAttribute('aria-pressed', 'false');

  const audioLabBtn = makeDebugBtn(
    '🎙 Deep Audio Lab',
    () => callbacks.onOpenAudioDebug?.(),
    'ok',
  );
  audioLabBtn.dataset.tooltip =
    'Open temporary voice audition & live tuning workbench (pause, speed, pitch, EQ, hiss, custom phrases)';

  const paVoiceRow = createEl('div', 'hud-debug-grid');
  paVoiceRow.append(
    makeDebugBtn('Test PA + Ducked SFX', () => callbacks.onTestPaDuckedSfx?.(), 'accent'),
    makeDebugBtn('Stop PA', () => callbacks.onStopPa?.(), 'warn'),
    makeDebugBtn('Test Radio x3', () => callbacks.onTestRadioBurst?.(), 'accent'),
    makeDebugBtn('Stop Radio', () => callbacks.onStopRadio?.(), 'warn'),
    radioAllBtn,
    audioLabBtn,
  );
  task45Section.root.insertBefore(radioDiagGrid, task45Section.body);
  task45Section.root.insertBefore(paRow, task45Section.body);
  task45Section.root.insertBefore(paVoiceRow, task45Section.body);
  task45Section.body.classList.add('hud-debug-grid-3');
  for (const cue of ALL_SFX_CUES) {
    task45Section.body.append(
      makeDebugBtn(cue.replace('_', ' '), () => callbacks.onPreviewSfx?.(cue)),
    );
  }

  // 23. Task 49: Graceful OOS
  const task49Section = makeSection('Task 49: Graceful OOS');
  task49Section.body.classList.add('hud-debug-grid');
  task49Section.body.append(
    makeDebugBtn('Queue Graceful OOS (Selected)', () => callbacks.onQueueGracefulOos?.(cabSelect.value || undefined), 'warn'),
    makeDebugBtn('Force Guest Leave (Selected)', () => callbacks.onForceGuestLeave?.(cabSelect.value || undefined), 'ok'),
  );

  // 24. Task 52: Memory & Storage Telemetry
  const storageSection = makeSection('Memory & Storage');
  const storageGrid = createEl('div', 'hud-debug-telemetry');
  const mkStorageCell = (label: string): HTMLSpanElement => {
    const cell = createEl('div', 'hud-debug-cell');
    const val = createEl('span', 'hud-debug-val', '—');
    cell.append(createEl('span', 'hud-debug-cell-lbl', label), val);
    storageGrid.append(cell);
    return val;
  };
  const memModelVal = mkStorageCell('Model');
  const memVoicesVal = mkStorageCell('Voices');
  const memRamVal = mkStorageCell('Clip RAM');
  const memIdbVal = mkStorageCell('Clip IDB');
  const memHitVal = mkStorageCell('Cache Hit');
  const memLocalVal = mkStorageCell('LocalStore');
  const memOriginVal = mkStorageCell('Origin');
  const memHeapVal = mkStorageCell('JS Heap');

  let storageVisible = false;
  let storageTimer: number | null = null;
  let storageRefreshing = false;

  const refreshStorageTelemetry = async (): Promise<void> => {
    if (storageRefreshing) return;
    storageRefreshing = true;
    try {
      const clipStats = await radioClipCache.syncIdbStats();
      const status = getNeuralVoiceStatus();
      const tel = await collectAudioStorageTelemetry({
        clipCacheStats: clipStats,
        voiceMemory: getKokoroVoiceMemorySnapshot(),
        modelStatus: status.status,
        modelDevice: status.device,
      });
      const estMark = tel.kokoroModel.estimated ? '~' : '';
      memModelVal.textContent =
        tel.kokoroModel.bytes > 0 ? `${estMark}${formatBytes(tel.kokoroModel.bytes)}` : '0 B';
      const vEst = tel.kokoroVoices.estimated ? '~' : '';
      const vBytes = Math.max(tel.kokoroVoices.loadedBytes, tel.kokoroVoices.cachedBytes);
      memVoicesVal.textContent = `${tel.kokoroVoices.loadedCount}/${tel.kokoroVoices.cachedCount} (${vEst}${formatBytes(vBytes)})`;
      memRamVal.textContent = `${tel.ramCache.clipCount} (${formatBytes(tel.ramCache.bytes)})`;
      memIdbVal.textContent = tel.idbCache.available
        ? `${tel.idbCache.clipCount} (${formatBytes(tel.idbCache.bytes)})`
        : 'RAM-only';
      const totalLookups = tel.l1Hits + tel.l2Hits + tel.misses;
      memHitVal.textContent =
        totalLookups > 0 ? `${Math.round(tel.cacheHitRate * 100)}% (${totalLookups})` : '—';
      memLocalVal.textContent = tel.localStorage.available
        ? `${tel.localStorage.keyCount}k (${formatBytes(tel.localStorage.bytes)})`
        : 'N/A';
      memOriginVal.textContent = tel.originStorage.available
        ? `${formatBytes(tel.originStorage.usage)}/${formatBytes(tel.originStorage.quota)}`
        : 'N/A';
      memHeapVal.textContent = tel.jsHeap.available
        ? `${formatBytes(tel.jsHeap.used)}`
        : 'N/A';
    } catch {
      // Ignore telemetry failures cleanly.
    } finally {
      storageRefreshing = false;
    }
  };

  const radioAbortLine = createEl(
    'p',
    'hud-debug-hint',
    `Last radio abort: ${formatLastRadioAbort(getLastRadioAbort())}`,
  );
  radioAbortLine.style.cssText =
    'margin:4px 0 0;font-size:0.64rem;color:#94a3b8;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-word;';
  const unsubscribeRadioAbort = onRadioAbortChange((rec) => {
    radioAbortLine.textContent = `Last radio abort: ${formatLastRadioAbort(rec)}`;
  });

  storageSection.root.insertBefore(storageGrid, storageSection.body);
  storageSection.root.insertBefore(radioAbortLine, storageSection.body);
  storageSection.body.classList.add('hud-debug-grid');
  storageSection.body.append(
    makeDebugBtn('Refresh', () => {
      void refreshStorageTelemetry();
    }, 'accent'),
    makeDebugBtn('Clear Radio Cache', () => {
      if (callbacks.onClearRadioCache) {
        callbacks.onClearRadioCache();
        window.setTimeout(() => void refreshStorageTelemetry(), 60);
      } else {
        void clearRadioClipCache().then(() => refreshStorageTelemetry());
      }
    }, 'warn'),
  );

  const stopStorageTimer = (): void => {
    if (storageTimer !== null) {
      window.clearInterval(storageTimer);
      storageTimer = null;
    }
  };

  const setVisible = (visible: boolean): void => {
    storageVisible = visible;
    stopStorageTimer();
    if (storageVisible) {
      void refreshStorageTelemetry();
      storageTimer = window.setInterval(() => {
        if (!storageVisible) {
          stopStorageTimer();
          return;
        }
        void refreshStorageTelemetry();
      }, 3000);
    }
  };

  const destroy = (): void => {
    storageVisible = false;
    stopStorageTimer();
    unsubscribeRadioAbort();
  };

  panel.append(
    telSection,
    faultSection,
    task30Section.root,
    task31Section.root,
    task32Section.root,
    task33Section.root,
    task34Section.root,
    task35Section.root,
    task36Section.root,
    task37Section.root,
    task38Section.root,
    task39Section.root,
    task40Section.root,
    task41Section.root,
    task42Section.root,
    task43Section.root,
    task44Section.root,
    task45Section.root,
    task49Section.root,
    storageSection.root,
    econSection.root,
    partsSection.root,
    gamingSection.root,
    staffSection.root,
  );

  function update(
    snapshot: DebugSnapshot,
    renderDiagnostics?: RenderDiagnostics,
    graphicsPreset?: GraphicsPreset,
  ): void {
    if (renderDiagnostics) {
      gfxFpsVal.textContent = String(renderDiagnostics.fps);
      gfxObjVal.textContent = String(renderDiagnostics.displayObjects);
      gfxTweenVal.textContent = String(renderDiagnostics.activeTweens);
      gfxDprVal.textContent = `${renderDiagnostics.effectiveDpr.toFixed(2).replace(/\.00$/, '')}×`;
    }
    if (graphicsPreset) {
      for (const [preset, btn] of gfxPresetBtns.entries()) {
        btn.setAttribute('aria-pressed', String(graphicsPreset === preset));
      }
    }
    timeVal.textContent = `${Math.floor(snapshot.elapsedSec)}s`;
    speedVal.textContent = snapshot.speed === 0 ? 'PAUSED' : `${snapshot.speed}x`;
    patronsVal.textContent = String(snapshot.patronCount);
    ticketsVal.textContent = String(snapshot.openTicketCount);
    ordersVal.textContent = String(snapshot.activeOrderCount);
    diagVal.textContent = String(snapshot.activeDiagSessionCount);
    gamingVal.textContent = snapshot.inspectorStatus;
    floorVal.textContent = `${snapshot.stateCounts.inUse}/${snapshot.stateCounts.faulted}/${snapshot.stateCounts.oos}`;
    sliderVal.textContent = formatBalanceTag(snapshot.economyBalance);
    if (document.activeElement !== econSlider) {
      econSlider.value = String(snapshot.economyBalance);
    }
    if (document.activeElement !== ctOutcomeSelect) {
      ctOutcomeSelect.value = snapshot.coinTestOutcome;
    }

    const machineSig = snapshot.machineIds.join(',');
    if (machineSig !== lastMachineSig && document.activeElement !== cabSelect) {
      lastMachineSig = machineSig;
      populateCabinets(snapshot.machineIds);
    }
  }

  function updateRadioReadiness(snap: RadioReadinessSnapshot): void {
    const devTag = snap.device === 'webgpu' ? 'GPU' : snap.device === 'wasm' ? 'WASM' : '';
    if (snap.status === 'off') {
      radioReadyVal.textContent = snap.readyVoices > 0 ? `${snap.readyVoices}/${snap.activePoolSize}` : 'Off';
      radioClausesVal.textContent = 'Disabled';
    } else if (snap.status === 'loading') {
      radioReadyVal.textContent = 'Loading…';
      radioClausesVal.textContent = `0/${snap.targetClauses}`;
    } else if (snap.status === 'error') {
      radioReadyVal.textContent = 'Error';
      radioClausesVal.textContent = 'Unavailable';
    } else {
      radioReadyVal.textContent = snap.useAllVoices
        ? `${snap.readyVoices}/${snap.totalVoices}`
        : `${snap.readyVoices}/${snap.activePoolSize} (+${snap.standbyReadyVoices}/${snap.standbyTargetVoices})`;
      radioClausesVal.textContent = devTag
        ? `${snap.cachedClauses}/${snap.targetClauses} · ${devTag}`
        : `${snap.cachedClauses}/${snap.targetClauses}`;
    }
    radioPoolVal.textContent = snap.useAllVoices
      ? `All-27 pool (${snap.totalVoices})`
      : `Priority order (${snap.activePoolSize}+${snap.standbyTargetVoices})`;
    radioAllBtn.textContent = snap.useAllVoices
      ? `All-${snap.totalVoices}: ON (All-27 pool)`
      : `All-${snap.totalVoices}: OFF (Priority order)`;
    radioAllBtn.setAttribute('aria-pressed', String(snap.useAllVoices));
  }

  updateRadioReadiness(getRadioReadinessSnapshot());

  return { element: panel, update, updateRadioReadiness, setVisible, destroy };
}
