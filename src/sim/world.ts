import type { CabinetFacing, CabinetModelId, CabinetType, DenomValue, DisciplineLevel, FaultId, SimSpeed, SimState, StaffRole, StaffRoleBadge, StaffShiftAssignment, TaskCategory, TechOverride, TechState, TechTier, SlotTech } from './types';
import {
  CABINET_TYPE_DEFS,
  deriveLegacyModelId,
  formatDenom,
  getCabinetPlacementCost,
  mapLegacyModelToCabinetType,
  mapLegacyModelToDenom,
  pickThemeNameByType,
} from './cabinetConfig';
import {
  detectFloorBottlenecks,
  isTerrariumState,
  recordTerrariumAutoRepair,
  tickTerrariumLoop,
} from './terrariumLoop';
export {
  TERRARIUM_TUNING,
  acknowledgeCheckInDigest,
  computeCheckInDigest,
  detectFloorBottlenecks,
  ensureTerrariumState,
  isTerrariumState,
  onTerrariumShiftRollover,
  recordManualIntervention,
  recordTerrariumAudit,
  recordTerrariumAutoRepair,
  recordTerrariumCoinTest,
  recordTerrariumEventSurvived,
  recordTerrariumFine,
  recordTerrariumHandpay,
  simulateNextShift,
  startStressTest,
  tickTerrariumLoop,
} from './terrariumLoop';
export type { SimulateNextShiftResult } from './terrariumLoop';
import { appendFloorLog, appendPatronLog, appendTechLog } from './activityLog';
import { CABINET_MODELS, PAR_HOLD_TUNING, getEffectiveParHoldPct, pickThemeName } from './cabinets';
import {
  GUEST_TUNING,
  applyJackpotHappinessAura,
  checkPatronTierAdvancement,
  clampHappiness,
  getPatronBetMultiplier,
  getPatronHappiness,
  getPatronImpatienceMultiplier,
  kickGuestFromMachine,
} from './guests';
import { COMPLIANCE_TUNING, tickInspector } from './compliance';
import { tickRepeatCalls } from './deepDiagnostics';
import { DEBUG_CONFIG } from './debug';
import { DISCIPLINE_LABELS, fireStaff, getTerminationDisputeRisk } from './hrCompliance';
import { FAULTS_BY_ID } from './faults';
import { emitPaLine, tickPaQueue } from './flavor';
import { DEFAULT_VARIANT } from './variant';
export {
  MICRO_BARKS,
  PA_CATEGORIES,
  PA_LINES,
  PA_TUNING,
  emitPaLine,
  ensurePaState,
  pickMicroBark,
  pickPaLine,
  tickPaQueue,
} from './flavor';
export {
  AVAILABLE_VARIANTS,
  DEFAULT_VARIANT,
  VARIANT_BADGE_LABELS,
  getVariantSaveKey,
  isArcadeEnabled,
  isTerrariumEnabled,
  resolveVariantFromUrl,
} from './variant';
import {
  getActiveFloorEventModifiers,
  getActiveFloorEvents,
  getEffectivePartPriceMultiplier,
  getEffectiveSurpriseAuditMultiplier,
} from './floorEventConfig';
import { tickGlobalEvent } from './floorEvents';
import { createMachine, tickMachine, togglePower } from './machine';
import { maybeSampleMetrics, recordMttrSample } from './metrics';
import { releaseTechAssignments } from './overrides';
import { isInBounds, manhattanDistance } from './pathfinding';
import { runBenchAutoRestock, tickPartOrders } from './parts';
import {
  runAutoBatchGamingCheck,
  runAutoPairTraineesCheck,
  runGamingPriorityCheck,
  runPayForSkillsCheck,
  triggerSurpriseGamingAudit,
} from './policies';
import {
  GAMING_MOOD_TUNING,
  POLICY_TUNING,
  countWaitingForGaming,
  getGamingMood,
  getGamingMoodTier,
  getMaxPrioritySlots,
  getPolicyBandwidthSnapshot,
  isPolicyEffective,
} from './policyConfig';
import { countPendingCoinTests } from './policies';
import {
  getEffectiveShiftState,
  getShiftModifier,
  getStaffAssignedShift,
  recordShiftMetric,
} from './shiftConfig';
import { tickShift } from './shifts';
import { getEffectiveTaskPriorities } from './priorities';
import { getMainCagePayoutBuffer } from './roomConfig';
import { tickRoomEffects } from './rooms';
import { spawnPatronToIdleMachine, tickPatrons } from './patron';
import { TECH_TUNING, createTech, grantTipBoost, tickTech } from './tech';
import { findNearestTilePath } from './techHelpers';
import {
  BUILD_COSTS,
  HIRE_COSTS,
  WORLD_TUNING,
  clampReputation,
  findWalkableSpawnTile,
  getCounters,
  pushEvent,
} from './worldSetup';
import type { PlaceableTileType, WorldStatsSnapshot } from './worldSetup';
export { BUILD_COSTS, HIRE_COSTS, WORLD_TUNING, createDefaultWorld } from './worldSetup';
export type { PlaceableTileType, WorldStatsSnapshot } from './worldSetup';
export {
  ACTIVITY_LOG_TUNING,
  appendFineLog,
  appendFloorLog,
  appendPatronLog,
  appendTechLog,
  formatLogTimestamp,
} from './activityLog';
export type { FineLogInput, FloorLogInput } from './activityLog';
export { AUDIT_LOG_TUNING, appendAuditReport } from './auditLog';
export type { AppendAuditReportInput } from './auditLog';
export { COMPLIANCE_TUNING, canDismissInspectorEarly, dismissInspectorEarly, scheduleInspector } from './compliance';
export { getRelevantFaultsForRole, isFaultMastered } from './faults';
import {
  getPromotionEligibility,
  getStaffFullName,
  getStaffRoleBadge,
  pickUniqueStaffName,
} from './progression';
import type { PromotionEligibility } from './progression';
import { getStaffInitials } from './meal';
export { MEAL_TUNING, appendMealEntry, ensureMachineMealAndMetrics, getMachineAnalyticsSnapshot, getMealInkClass, getStaffInitials } from './meal';
export type { MealInkClass } from './meal';
export {
  PROMOTION_TUNING,
  ensureTechHierarchyFields,
  getPromotionEligibility,
  getStaffFullName,
  getStaffRoleBadge,
  getStaffRoleLabel,
  pickUniqueStaffName,
  promoteStaff,
} from './progression';
export type { PromotionEligibility } from './progression';
export {
  STAFF_DEPARTMENTS,
  STAFF_DEPARTMENT_LABELS,
  STAFF_FILTER_TUNING,
  STAFF_POSITIONS,
  STAFF_POSITION_RANK,
  STAFF_STATUS_FILTERS,
  STAFF_STATUS_LABELS,
  countActiveStaffFilters,
  createEmptyStaffFilter,
  getStaffDepartment,
  getStaffPositionRank,
  matchesStaffFilter,
  sortStaffByPosition,
} from './staffFilter';
export type {
  StaffDepartment,
  StaffFilterState,
  StaffFilterable,
  StaffStatusFilter,
} from './staffFilter';
export {
  COIN_TEST_TUNING,
  completeCoinTest,
  computeCoinTestFailureChance,
  hasRemainingServiceBlocker,
  isFineOosReason,
  isSeniorCoinTestTech,
  mapCoinTestReasonToOrigin,
  resolveCoinTest,
} from './coinTest';
export type { CoinTestResolutionResult } from './coinTest';
export {
  MACHINE_AUDIT_TUNING,
  cancelMachineAudit,
  claimNextMachineAuditJob,
  completeMachineAudit,
  getMachineAuditBlockReason,
  hasEligibleAuditorOnShift,
  hasGamingSealDiscrepancy,
  invalidateMachineAudit,
  isEligibleMachineAuditor,
  requestMachineAudit,
} from './machineAudit';
export type { MachineAuditCompletionResult, MachineAuditRequestResult } from './machineAudit';
export {
  DISCIPLINE_LABELS,
  HR_COMPLIANCE_TUNING,
  TERMINATION_DISPUTE_TUNING,
  clearDisciplineStep,
  fireStaff,
  forceReopenWithoutCoinTest,
  getMealInitialsForTech,
  getPairedMentor,
  getTerminationDisputeRisk,
  isMentorEligible,
  isTraineeEligible,
  issueDiscipline,
  pairTechs,
  recordRookieShadowNeed,
  reinstateStaff,
  runCoinTest,
  suspendStaff,
  unpairTech,
} from './hrCompliance';
export type { FireStaffResult, TerminationDisputeRisk } from './hrCompliance';
import { appendStaffLog, getStaffLogHighlightSummary } from './staffLog';
import type { StaffLogTag } from './types';
export {
  STAFF_LOG_TAG_META,
  STAFF_LOG_TUNING,
  SUPERVISOR_FLAG_TAGS,
  addStaffNote,
  appendStaffLog,
  deriveDisciplineTags,
  getFormerStaffLogProfiles,
  getStaffLog,
  getStaffLogHighlightSummary,
  getStaffTagCounts,
  isSupervisorFlagTag,
  toggleStaffLogTag,
} from './staffLog';
export type {
  AppendStaffLogInput,
  FormerStaffLogProfile,
  StaffLogHighlightSummary,
  StaffLogTagMeta,
} from './staffLog';
export {
  DISCIPLINE_LOG_TUNING,
  appendDisciplineEntry,
  disciplineLevelToAction,
  formatDottedInitials,
} from './disciplineLog';
export type { AppendDisciplineInput } from './disciplineLog';
export type { MachineAnalyticsRow, MachineAnalyticsSnapshot, MachineAnalyticsSummary } from './meal';
export { completeMachineInstall, completeMachineRemoval, deployStoredMachine, moveMachine, storeMachine } from './floorActions';
export {
  countPartsCages,
  findFirstPartsCage,
  movePartsCage,
  placeStoredCage,
  storePartsCage,
} from './cageActions';
export { completeManualDiagnosis } from './tech';
export {
  DIAGNOSTIC_TUNING,
  completeDiagnosticRepair,
  runDiagnosticAction,
  spawnAmbiguousTilt,
  startDiagnosticSession,
} from './diagnostics';
export type { DiagnosticActionResult, DiagnosticRepairResult } from './diagnostics';
export {
  DEEP_FAULT_CATALOG,
  DEEP_FAULT_IDS,
  getCompatibleDeepFaultIds,
  getDeepFaultCluster,
  getDeepRootCause,
  getRelevantDeepActionIdsForSuspect,
  isRoutineSimpleFault,
  pickDeepRootCause,
} from './faultCatalog';
export type {
  DeepActionResolveContext,
  DeepActionResolution,
  DeepDiagnosticActionDef,
  DeepFaultClusterDef,
  DeepRootCauseDef,
  DeepSecondaryDamageRisk,
} from './faultCatalog';
export {
  DEEP_DIAG_TUNING,
  advanceTechDeepCaseStep,
  completeDeepDiagnosticCase,
  ensureDeepDiagnosticCase,
  runDeepDiagnosticAction,
  spawnDeepDiagnosticCase,
  tickRepeatCalls,
  triggerPendingRepeatCallNow,
} from './deepDiagnostics';
export type { DeepActionResult, DeepActionStatus, DeepCompleteResult, SpawnDeepCaseOptions } from './deepDiagnostics';
export {
  AMBIGUOUS_SYMPTOM_IDS,
  SEVERITY_RISK_TUNING,
  SYMPTOM_MATRIX,
  computeActionBreakageChance,
  getDiagnosticActionsForSession,
  getRelevantActionIdsForSuspect,
  getRootCauseDef,
  getSymptomEntry,
  getSymptomMappingForFault,
  getSymptomTextForMachine,
  pickHiddenRootCause,
} from './symptomMatrix';
export type { RootCauseDef, SymptomMatrixEntry } from './symptomMatrix';
export {
  CABINET_TYPES,
  CABINET_TYPE_DEFS,
  DENOM_DEFS,
  DENOM_VALUES,
  HIGH_LIMIT_DENOM_THRESHOLD,
  deriveLegacyModelId,
  formatDenom,
  formatDenomBadge,
  getCabinetBadgeText,
  getCabinetPlacementCost,
  getDefaultParHoldForMachine,
  getEffectiveCabinetType,
  getEffectiveDenom,
  getEffectiveMaxBet,
  getMachineBaseWager,
  getMachineCoinInPerSec,
  getMachineJackpotProfile,
  isHighLimitMachine,
  isValidDenom,
  mapLegacyModelToCabinetType,
  mapLegacyModelToDenom,
  pickThemeNameByType,
} from './cabinetConfig';
export type { CabinetTypeDef, DenomDef, MachineJackpotProfile } from './cabinetConfig';
export {
  CABINET_FACINGS,
  CABINET_MODELS,
  CABINET_MODEL_IDS,
  FACING_OFFSETS,
  PAR_HOLD_TUNING,
  clampEconomyBalance,
  clampParHoldPct,
  completeHandPay,
  ensureMachineTask30Fields,
  findCabinetInteractionTile,
  getCabinetDisplayName,
  getCabinetFrontTile,
  getCabinetHoldMetrics,
  getCabinetModel,
  pickThemeName,
  rotateCabinet,
  rotateFacing,
  setCabinetParHold,
  setMachineDenom,
  triggerJackpotLockup,
} from './cabinets';
export type { CabinetHoldMetrics, CabinetModelDef } from './cabinets';
export {
  COMP_CONFIG,
  COMP_KINDS,
  GUEST_TUNING,
  PATRON_TIER_CONFIG,
  PATRON_TIER_ORDER,
  applyJackpotHappinessAura,
  canIssueComp,
  checkPatronTierAdvancement,
  clampHappiness,
  commandStaffContextually,
  enrollGuestOnHandPay,
  ensurePatronTask31Fields,
  generateGuestName,
  getPatronBetMultiplier,
  getPatronDisplayName,
  getPatronHappiness,
  getPatronImpatienceMultiplier,
  getPatronTier,
  getPlayersClubJoinChance,
  isDenomPreferredForTier,
  issueComp,
  kickGuestFromMachine,
  moveStaffToTile,
  offerPlayersClub,
  pickWalkInTier,
} from './guests';
export type { CompDef, PatronTierDef, StaffContextAction, StaffContextResult } from './guests';
export {
  DEBUG_CONFIG,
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
  debugInjectUnflaggedSealIssue,
  debugIssueGamingFine,
  debugJumpToShift,
  debugLogSampleDiscipline,
  debugMarkOosFine,
  debugMasterCoreFaults,
  debugPlayersClubAction,
  debugRotateCabinet,
  debugSeedMetricsHistory,
  debugSeedStaffLog,
  debugSetCoinTestOutcome,
  debugSetEconomyBalance,
  debugSetGamingInspector,
  debugSetGamingMood,
  debugSetMachineDenom,
  debugSetPartsStock,
  debugSetPatronHappiness,
  debugSetPrioritySlotCap,
  debugSetReputation,
  debugSimulateVariance,
  debugSpawnAmbiguousTilt,
  debugSpawnHappyAnonymousGuest,
  debugSpawnPatronByTier,
  debugSpawnSupportStaff,
  debugSpawnTieredCrowd,
  debugSpawnArtShowcase,
  debugSpawnDeepCase,
  debugSpawnUnpairedTech0,
  debugStaffAction,
  debugTestStaffLogCap,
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
  getDebugSnapshot,
} from './debug';
export {
  AUDIT_TUNING,
  DEFAULT_FLOOR_POLICIES,
  GAMING_MOOD_TUNING,
  POLICY_KEYS,
  POLICY_TUNING,
  clampGamingMood,
  countWaitingForGaming,
  getConfiguredPolicies,
  getEffectiveAutoCompMode,
  getEffectiveAutoRestockMode,
  getEffectivePrioritySlotCap,
  getGamingFineMultiplier,
  getGamingMood,
  getGamingMoodTier,
  getMaxPrioritySlots,
  getPolicyBandwidthSnapshot,
  getPolicyCapacity,
  getSinglePolicyCost,
  isPolicyEffective,
} from './policyConfig';
export type { PolicyBandwidthSnapshot } from './policyConfig';
export {
  adjustGamingMood,
  applyGamingFine,
  claimNextConvertPlayerJob,
  completeConvertPlayerJob,
  completeInternalAudit,
  countPendingCoinTests,
  isTraineeNeedingMentor,
  recordGamingSealCleared,
  runAutoBatchGamingCheck,
  runAutoPairTraineesCheck,
  runGamingAuditChecks,
  runGamingPriorityCheck,
  runInternalAudit,
  runPayForSkillsCheck,
  setFloorPolicy,
  sweepCoinTests,
  triggerSurpriseGamingAudit,
  tryAutoPairTrainee,
} from './policies';
export {
  SHIFT_LABELS,
  SHIFT_MODIFIERS,
  SHIFT_ORDER,
  SHIFT_TUNING,
  STAFF_SHIFT_OPTIONS,
  createDefaultShiftState,
  createEmptyShiftAccum,
  getEffectiveShiftState,
  getNextShift,
  getShiftModifier,
  getStaffAssignedShift,
  isTechOnDuty,
  isTechScheduledForShift,
  recordShiftMetric,
} from './shiftConfig';
export type { ShiftModifier } from './shiftConfig';
export {
  isTechBusyWithUrgentWork,
  setStaffShift,
  tickShift,
  transitionToShift,
} from './shifts';
export {
  FLOOR_EVENT_DEFS,
  FLOOR_EVENT_IDS,
  FLOOR_EVENT_TUNING,
  getActiveFloorEventModifiers,
  getActiveFloorEvents,
  getEffectiveDrinkCompBonus,
  getEffectiveGraceTimerMultiplier,
  getEffectivePartPriceMultiplier,
  getEffectiveStandardOrderEtaMultiplier,
  getEffectiveSurpriseAuditMultiplier,
  getPowerFlickerCoinTestChance,
  hasActiveFloorEvent,
} from './floorEventConfig';
export type { FloorEventDef, FloorEventModifiers } from './floorEventConfig';
export {
  clearActiveFloorEvent,
  rollShiftFloorEvent,
  tickGlobalEvent,
  triggerGlobalEvent,
} from './floorEvents';
export {
  METRICS_TUNING,
  clearMetricsHistory,
  computeOpsKpis,
  createEmptyOpsAccum,
  ensureOpsAccum,
  maybeSampleMetrics,
  recordGamingWaitSample,
  recordMttrSample,
  recordOpsMetric,
  sampleMetricsSnapshot,
  seedSampleMetricsHistory,
} from './metrics';
export type { OpsKpiSummary } from './metrics';
export {
  CASINO_ROOM_DEFS,
  CASINO_ROOM_IDS,
  ROOM_BLUEPRINT_REFUND_RATIO,
  ROOM_TUNING,
  SUPPORT_ROLES,
  countRoomStaff,
  getBreakRoomRecoveryMultiplier,
  getDefaultDoorForRoom,
  getHandPayDurationMultiplier,
  getMainCagePayoutBuffer,
  getOnDutyRoomStaff,
  getRoom,
  getRoomDoorOutsideTile,
  getRoomDoorTile,
  getRoomExpansionCost,
  getRoomFacing,
  getRoomPerimeterDoorCandidates,
  getRoomTileCost,
  hasRoom,
  isRoomStaffed,
  isSupportRole,
} from './roomConfig';
export type { CasinoRoomDef, RoomDoorCandidate } from './roomConfig';
export {
  ensureStarterBreakRoom,
  findRoomAtTile,
  moveRoom,
  placeRoom,
  repathRoomStaff,
  resizeRoom,
  returnRoomToBlueprint,
  rotateRoomDoor,
  syncRoomWalkability,
  validateRoomFootprint,
} from './roomLayout';
export type { RoomFootprintValidation } from './roomLayout';
export {
  getRoomsSnapshot,
  tickRoomEffects,
  tickSupportStaff,
  unlockAllRooms,
  unlockRoom,
} from './rooms';
export type { RoomSnapshot } from './rooms';
export type {
  DebugGamingMode,
  DebugPartsMode,
  DebugSnapshot,
  DebugStaffAction,
  DebugVarianceMode,
} from './debug';
export {
  assignTechToMachine,
  cancelTechOverride,
  clearMachineOos,
  recallTechToFloor,
  setMachineOos,
} from './overrides';
export {
  PARTS_TUNING,
  PART_TYPES,
  cancelPartOrder,
  getEligibleDonorMachines,
  getPartOrderCost,
  getPartRefurbCost,
  getPartSalvageValue,
  orderPart,
  recycleBrokenPart,
  restoreDonorMachine,
  runBenchAutoRestock,
  swapPartFromDonor,
} from './parts';
export {
  AUTO_RESTOCK_TUNING,
  DEFAULT_PART_PAR_LEVELS,
  DEFAULT_TASK_PRIORITIES,
  MAX_PRIORITY_RANK,
  PRIORITY_LABELS,
  TASK_CATEGORIES,
  TASK_CATEGORY_LABELS,
  TASK_CATEGORY_SHORT,
  clampPriorityLevel,
  getActiveTaskOrder,
  getDefaultTaskPriorities,
  getEffectivePartParLevels,
  getEffectiveTaskPriorities,
  getOrderedTaskCategories,
  getPartParLevel,
  getRelevantTaskCategories,
  getTaskPriority,
  getTicketTaskCategory,
  isTaskCategoryActiveWithinCap,
  moveTechTaskPriority,
  normalizeTaskPriorities,
  setAutoRestockEnabled,
  setPartParLevel,
  setTechTaskPriority,
  toggleTechTaskPriority,
} from './priorities';

export function tickWorld(
  state: SimState,
  rawDtSec: number,
  rng: () => number = Math.random,
): void {
  if (state.speed === 0 || rawDtSec <= 0) {
    return;
  }

  const dtSec = Math.min(rawDtSec, WORLD_TUNING.maxRawDtSec) * state.speed;
  const prevElapsed = state.elapsedSec;
  state.elapsedSec += dtSec;
  const counters = getCounters(state);

  // Advance global floor event timer & 3-shift clock
  tickGlobalEvent(state, dtSec);
  tickShift(state, dtSec, rng);
  const shiftMod = getShiftModifier(getEffectiveShiftState(state).current);
  const eventMod = getActiveFloorEventModifiers(state);

  // Spawn patrons at the entrance doorway scaled by shift & active event traffic
  const spawnInterval =
    WORLD_TUNING.patronSpawnIntervalSec / (shiftMod.spawnRateMult * eventMod.spawnRateMult);
  const spawnTicks =
    Math.floor(state.elapsedSec / spawnInterval) -
    Math.floor(prevElapsed / spawnInterval);
  for (let s = 0; s < spawnTicks; s += 1) {
    const nextId = `patron-${counters.patron + 1}`;
    const spawned = spawnPatronToIdleMachine(state, nextId, rng);
    if (!spawned) break;
    counters.patron += 1;
  }

  // Move patrons along paths, seat on arrival, leave when sessions end or cabinets fault out
  tickPatrons(state, dtSec);
  // Advance casino room passive effects (Restrooms comfort, Service Bar lift, Club Desk passive enrollment)
  tickRoomEffects(state, dtSec, rng);
  // Advance Gaming Board inspector scheduling and on-site visit window
  tickInspector(state, dtSec);
  // Fire pending REPEAT CALL re-tilts for unresolved/unsoaked deep diagnostic cases
  tickRepeatCalls(state, rng);
  // Advance pending Parts Cage replenishment orders
  tickPartOrders(state, dtSec);
  // Bench Tech automatic Standard replenishment when below par levels
  runBenchAutoRestock(state);
  // Policy automation: Pay for Skills auto-promotion, Auto-Pair Trainees, Gaming escort, and Auto-Batch Gaming
  runPayForSkillsCheck(state);
  runAutoPairTraineesCheck(state);
  runGamingPriorityCheck(state);
  runAutoBatchGamingCheck(state);
  // Periodic unannounced Gaming audit roll when inspector is IDLE
  const auditInterval = GAMING_MOOD_TUNING.surpriseAuditCheckIntervalSec;
  if (
    state.inspector.status === 'IDLE' &&
    state.machines.length > 0 &&
    Math.floor(state.elapsedSec / auditInterval) > Math.floor(prevElapsed / auditInterval)
  ) {
    const mood = getGamingMood(state);
    const baseAuditChance =
      mood < GAMING_MOOD_TUNING.neutralThreshold
        ? GAMING_MOOD_TUNING.surpriseAuditAnnoyedChance
        : GAMING_MOOD_TUNING.surpriseAuditBaseChance;
    const chance = Math.min(1, baseAuditChance * getEffectiveSurpriseAuditMultiplier(state));
    if (rng() < chance) {
      triggerSurpriseGamingAudit(state);
    }
  }

  // Advance machines, collect revenue, queue fault tickets, apply abandonment penalties
  for (let i = 0; i < state.machines.length; i += 1) {
    const preMachine = state.machines[i];
    const seatedPatron = preMachine.patronId !== null
      ? state.patrons.find((p) => p.id === preMachine.patronId)
      : undefined;
    const betMult = getPatronBetMultiplier(seatedPatron);
    const impMult = getPatronImpatienceMultiplier(seatedPatron) * eventMod.impatienceMult;
    const result = tickMachine(
      preMachine,
      dtSec,
      rng,
      betMult * shiftMod.coinInMult * eventMod.coinInMult,
      impMult,
      state.economyBalance ?? PAR_HOLD_TUNING.defaultEconomyBalance,
      {
        faultRateMult: shiftMod.faultRateMult,
        jackpotChanceMult: shiftMod.jackpotChanceMult * eventMod.jackpotChanceMult,
      },
    );
    const ms = result.machine.state;
    if (seatedPatron) {
      if (result.coinInEarned && result.coinInEarned > 0) {
        const parPct = getEffectiveParHoldPct(result.machine);
        recordShiftMetric(state, 'theoWin', result.coinInEarned * (parPct / 100));
        if (seatedPatron.isTracked) {
          seatedPatron.trackedCoinIn = (seatedPatron.trackedCoinIn ?? 0) + result.coinInEarned;
          seatedPatron.trackedNetWin = (seatedPatron.trackedNetWin ?? 0) + (result.payoutDeducted ?? 0) - result.coinInEarned;
          checkPatronTierAdvancement(state, seatedPatron);
        }
        if (parPct <= GUEST_TUNING.looseParThreshold) {
          seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) + GUEST_TUNING.parHappinessDriftPerSec * dtSec);
        } else if (parPct >= GUEST_TUNING.tightParThreshold) {
          seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) - GUEST_TUNING.parHappinessDriftPerSec * dtSec);
        }
      }
      if (ms === 'FAULTED' || ms === 'OUT_OF_SERVICE') {
        seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) - GUEST_TUNING.faultWaitDrainPerSec * impMult * dtSec);
      } else if (ms === 'JACKPOT_LOCKUP') {
        seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) - GUEST_TUNING.lockupWaitDrainPerSec * impMult * dtSec);
      }
    }
    if (ms === 'IDLE' || ms === 'IN_USE') {
      result.machine.metrics = { ...result.machine.metrics, uptimeSec: result.machine.metrics.uptimeSec + dtSec };
    } else if (
      ms === 'FAULTED' || ms === 'DIAGNOSING' || ms === 'REPAIRING' ||
      ms === 'AWAITING_PART' || ms === 'AWAITING_INSPECTOR' || ms === 'JACKPOT_LOCKUP' ||
      ms === 'PARTS_DONOR' || ms === 'OUT_OF_SERVICE'
    ) {
      result.machine.metrics = { ...result.machine.metrics, downtimeSec: result.machine.metrics.downtimeSec + dtSec };
    }
    if (result.machine.state === 'JACKPOT_LOCKUP') {
      result.machine.needsPayout =
        state.cash + getMainCagePayoutBuffer(state) < (result.machine.pendingPayoutAmount ?? 0);
    }
    state.machines[i] = result.machine;
    if (result.winPopupAmount && result.winPopupAmount > 0) {
      if (seatedPatron) {
        seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) + GUEST_TUNING.winHappinessGain);
        seatedPatron.lastPositiveEventSec = state.elapsedSec;
        appendPatronLog(
          state,
          seatedPatron,
          'WIN',
          `Won $${result.winPopupAmount.toLocaleString()} on ${result.machine.id.toUpperCase()}`,
          'ok',
          result.machine.id,
        );
      }
      pushEvent(state, result.machine.pos.x, result.machine.pos.y, `+$${result.winPopupAmount.toLocaleString()}!`, 'cash');
    }
    if (result.jackpotHitAmount && result.jackpotHitAmount > 0) {
      const lowCash = state.cash + getMainCagePayoutBuffer(state) < result.jackpotHitAmount;
      result.machine.needsPayout = lowCash;
      if (seatedPatron) {
        seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) + GUEST_TUNING.jackpotHappinessGain);
        seatedPatron.lastPositiveEventSec = state.elapsedSec;
        appendPatronLog(
          state,
          seatedPatron,
          'JACKPOT',
          `Hit $${result.jackpotHitAmount.toLocaleString()} jackpot on ${result.machine.id.toUpperCase()}${lowCash ? ' (low cash)' : ''}`,
          lowCash ? 'warn' : 'ok',
          result.machine.id,
        );
      } else {
        appendFloorLog(state, {
          category: 'cabinet',
          tone: lowCash ? 'warn' : 'ok',
          action: 'JACKPOT',
          detail: `${result.machine.id.toUpperCase()} hit $${result.jackpotHitAmount.toLocaleString()}${lowCash ? ' (low cash)' : ''}`,
          machineId: result.machine.id,
        });
      }
      applyJackpotHappinessAura(state, result.machine.pos, seatedPatron?.id);
      emitPaLine(state, 'win', { priority: 'high', rng });
      pushEvent(
        state,
        result.machine.pos.x,
        result.machine.pos.y,
        `+$${result.jackpotHitAmount.toLocaleString()}!`,
        lowCash ? 'warn' : 'cash',
      );
    }
    if (result.revenueEarned !== 0) {
      state.cash += result.revenueEarned;
      recordShiftMetric(state, 'actualWin', result.revenueEarned);
      if (result.revenueEarned > 0) {
        const acc = (counters.cashAccByMachine.get(result.machine.id) ?? 0) + result.revenueEarned;
        if (acc >= WORLD_TUNING.cashPopupThreshold) {
          const remaining = acc % WORLD_TUNING.cashPopupThreshold;
          counters.cashAccByMachine.set(result.machine.id, remaining);
          pushEvent(state, result.machine.pos.x, result.machine.pos.y, `+$${WORLD_TUNING.cashPopupThreshold}`, 'cash');
          for (const tech of state.techs) {
            if (
              tech.role === 'attendant' &&
              (tech.tipBoostTimer ?? 0) <= 0 &&
              manhattanDistance(tech.pos, result.machine.pos) <= TECH_TUNING.tipRadarRangeTiles &&
              rng() < WORLD_TUNING.tipRadarChanceOnPayout
            ) {
              grantTipBoost(tech, state);
            }
          }
        } else {
          counters.cashAccByMachine.set(result.machine.id, acc);
        }
      }
    }

    if (result.machine.state === 'FAULTED' && result.machine.activeFaultId !== null) {
      if (result.machine.activeFaultId === 'RAM_CLEAR_TILT' && result.machine.patronId !== null) {
        kickGuestFromMachine(state, result.machine.id, 'hard_tilt');
      }
      const activeFaultId = result.machine.activeFaultId;
      for (const t of state.tickets) {
        if (t.machineId === result.machine.id && t.status !== 'RESOLVED' && t.faultId !== activeFaultId) {
          t.status = 'RESOLVED';
          t.assignedTechId = null;
          t.needsEscalation = false;
          for (const tech of state.techs) {
            if (tech.assignedTicketId === t.id) {
              tech.assignedTicketId = null;
              tech.path = [];
              tech.actionRemainingSec = 0;
              tech.state = 'IDLE';
              if (tech.override?.kind === 'ASSIGN_MACHINE') tech.override = undefined;
            }
          }
        }
      }
      const hasActiveTicket = state.tickets.some(
        (t) => t.machineId === result.machine.id && t.status !== 'RESOLVED' && t.faultId === activeFaultId,
      );
      if (!hasActiveTicket) {
        counters.ticket += 1;
        state.tickets.push({
          id: `ticket-${counters.ticket}`,
          machineId: result.machine.id,
          faultId: result.machine.activeFaultId,
          severity: FAULTS_BY_ID[result.machine.activeFaultId].severity,
          status: 'OPEN',
          assignedTechId: null,
          createdAtSec: state.elapsedSec,
          assignedRole: FAULTS_BY_ID[result.machine.activeFaultId].initialRole,
          escalated: false,
        });
        emitPaLine(state, 'chaos', { priority: 'low', rng });
      }
    }

    if (result.patronAbandoned) {
      state.reputation = clampReputation(state.reputation - WORLD_TUNING.patronAbandonedRepPenalty);
      if (seatedPatron) {
        appendPatronLog(
          state,
          seatedPatron,
          'LEFT ANGRY',
          `Abandoned ${result.machine.id.toUpperCase()} (Rep -${WORLD_TUNING.patronAbandonedRepPenalty})`,
          'error',
          result.machine.id,
        );
      } else {
        appendFloorLog(state, {
          category: 'guest',
          tone: 'error',
          action: 'LEFT ANGRY',
          detail: `Guest abandoned ${result.machine.id.toUpperCase()}`,
          machineId: result.machine.id,
        });
      }
      pushEvent(state, result.machine.pos.x, result.machine.pos.y, 'LEFT ANGRY', 'error');
    }
  }

  // Advance techs, emit part pickup & repair popups, and reward newly resolved tickets
  const unresolvedBefore = new Set(
    state.tickets.filter((t) => t.status !== 'RESOLVED').map((t) => t.id),
  );
  const prevParts = new Map(state.techs.map((t) => [t.id, t.carriedPart]));
  for (const tech of state.techs) {
    tickTech(tech, dtSec, state, rng);
    if (prevParts.get(tech.id) === null && tech.carriedPart !== null) {
      pushEvent(state, tech.pos.x, tech.pos.y, '+PART', 'warn');
    }
  }
  for (const ticket of state.tickets) {
    if (ticket.status === 'RESOLVED' && unresolvedBefore.has(ticket.id)) {
      state.cash += WORLD_TUNING.repairBonusCash;
      state.reputation = clampReputation(state.reputation + WORLD_TUNING.repairReputationBonus);
      recordShiftMetric(state, 'faultsCleared', 1);
      recordTerrariumAutoRepair(state);
      recordMttrSample(state, Math.max(0, state.elapsedSec - ticket.createdAtSec));
      const machine = state.machines.find((m) => m.id === ticket.machineId);
      if (machine) {
        pushEvent(state, machine.pos.x, machine.pos.y, 'FIXED', 'repair');
      }
    }
  }

  // Periodic operations KPI / chart snapshot sampling
  maybeSampleMetrics(state);
  // Advance PA announcer queue (expiry + occasional ambient line)
  tickPaQueue(state, rng);
  // Advance terrarium stress test timer when terrarium mode is active
  tickTerrariumLoop(state, dtSec, rng);

  // Periodic tech payroll deduction
  const wageTicks =
    Math.floor(state.elapsedSec / WORLD_TUNING.wageIntervalSec) -
    Math.floor(prevElapsed / WORLD_TUNING.wageIntervalSec);
  if (wageTicks > 0) {
    const totalWages = state.techs.reduce(
      (sum, tech) => (tech.suspended || tech.clockedOut ? sum : sum + tech.wagePerHour * WORLD_TUNING.wageSimHoursPerPayroll * wageTicks),
      0,
    );
    state.cash -= totalWages;
    recordShiftMetric(state, 'payrollPaid', totalWages);
  }
}

export function setSpeed(state: SimState, multiplier: SimSpeed): void {
  state.speed = multiplier;
}

export function debugTimeWarp(
  state: SimState,
  totalSec: number,
  rng: () => number = Math.random,
): void {
  if (totalSec <= 0) return;
  const prevSpeed = state.speed;
  if (prevSpeed === 0) state.speed = 1;
  let remaining = totalSec;
  while (remaining > 1e-9) {
    const step = Math.min(DEBUG_CONFIG.timeWarpStepSec, remaining);
    tickWorld(state, step, rng);
    remaining -= step;
  }
  state.speed = prevSpeed;
}

export function placeTile(
  state: SimState,
  x: number,
  y: number,
  type: PlaceableTileType,
  options?: {
    facing?: CabinetFacing;
    modelId?: CabinetModelId;
    cabinetType?: CabinetType;
    denom?: DenomValue;
    maxBet?: number;
  },
): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !isInBounds(state.grid, { x, y })) {
    return false;
  }

  const tile = state.grid.tiles[y][x];
  if (tile.type !== 'floor' || tile.entityId !== null) {
    return false;
  }

  if (type === 'cabinet' || type === 'parts_cage') {
    const hasTechHere = state.techs.some(
      (tech) => Math.round(tech.pos.x) === x && Math.round(tech.pos.y) === y,
    );
    if (hasTechHere) return false;
  }

  const hasExplicitSplit = options?.cabinetType !== undefined || options?.denom !== undefined;
  const legacyModelId: CabinetModelId = options?.modelId ?? 'video';
  const cabinetType: CabinetType = options?.cabinetType ?? mapLegacyModelToCabinetType(legacyModelId);
  const denom: DenomValue = options?.denom ?? mapLegacyModelToDenom(legacyModelId);
  const modelId: CabinetModelId = hasExplicitSplit ? deriveLegacyModelId(denom) : legacyModelId;
  const cost = type === 'cabinet'
    ? (hasExplicitSplit ? getCabinetPlacementCost(cabinetType, denom) : CABINET_MODELS[modelId].cost)
    : BUILD_COSTS[type];
  if (state.cash < cost) {
    return false;
  }

  state.cash -= cost;
  if (type === 'cabinet') {
    const counters = getCounters(state);
    counters.machine += 1;
    const themeName = hasExplicitSplit && options?.cabinetType !== undefined
      ? pickThemeNameByType(cabinetType, counters.machine - 1)
      : pickThemeName(modelId, counters.machine - 1);
    const machine = {
      ...createMachine(`cab-${counters.machine}`, x, y, {
        facing: options?.facing ?? 'S',
        modelId,
        cabinetType,
        denom,
        ...(options?.maxBet !== undefined ? { maxBet: options.maxBet } : {}),
        themeName,
      }),
      state: 'POWERED_OFF' as const,
      pendingInstall: true,
      coinTestReason: 'INSTALL' as const,
    };
    state.machines.push(machine);
    tile.type = 'cabinet';
    tile.walkable = false;
    tile.entityId = machine.id;
    appendFloorLog(state, {
      category: 'cabinet',
      tone: 'info',
      action: 'BUILD',
      detail: `Queued ${CABINET_TYPE_DEFS[cabinetType].label} (${formatDenom(denom)}) ${machine.id.toUpperCase()} at (${x}, ${y})`,
      machineId: machine.id,
    });
    pushEvent(state, x, y, 'INSTALL QUEUED', 'warn');
  } else if (type === 'parts_cage') {
    tile.type = 'parts_cage';
    tile.walkable = false;
    tile.entityId = null;
    appendFloorLog(state, {
      category: 'parts',
      tone: 'info',
      action: 'BUILD',
      detail: `Placed Parts Cage at (${x}, ${y})`,
    });
  } else {
    tile.type = 'break_room';
    tile.walkable = true;
    tile.entityId = null;
    appendFloorLog(state, {
      category: 'system',
      tone: 'info',
      action: 'BUILD',
      detail: `Placed Break Room at (${x}, ${y})`,
    });
  }

  return true;
}

export function hireTech(state: SimState, name: string, role: StaffRole = 'green_tech'): SlotTech | null {
  const trimmedName = name.trim();
  const cost = HIRE_COSTS[role];
  if (trimmedName.length === 0 || state.cash < cost) {
    return null;
  }

  const spawn = findWalkableSpawnTile(state);
  if (spawn === null) {
    return null;
  }

  state.cash -= cost;
  const counters = getCounters(state);
  counters.tech += 1;
  const picked = pickUniqueStaffName(state.techs, trimmedName);
  const tech = createTech(`tech-${counters.tech}`, picked.fullName, spawn.x, spawn.y, role, {
    firstName: picked.firstName,
    lastName: picked.lastName,
    ...(role === 'green_tech' ? { techTier: '0' as const } : {}),
  });
  state.techs.push(tech);
  appendTechLog(state, tech, 'HIRED', `Joined as ${role.replace('_', ' ')} (-$${cost})`, 'ok');
  return tech;
}

export function toggleMachinePower(state: SimState, machineId: string): boolean {
  const machineIndex = state.machines.findIndex((m) => m.id === machineId);
  if (machineIndex === -1) return false;

  const machine = state.machines[machineIndex];
  if (machine.pendingRemoval || machine.pendingInstall) return false;
  const hasAssignedTech =
    machine.assignedTechId !== null ||
    state.tickets.some((t) => t.machineId === machineId && t.status === 'ASSIGNED');
  if (hasAssignedTech) return false;

  try {
    const nextMachine = togglePower(machine);
    state.machines[machineIndex] = nextMachine;
    if (nextMachine.state === 'POWERED_OFF') {
      for (const t of state.tickets) {
        if (t.machineId === machineId && t.status !== 'RESOLVED') {
          t.status = 'RESOLVED';
          t.assignedTechId = null;
          t.needsEscalation = false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function prioritizeTicket(state: SimState, machineId: string): boolean {
  const ticket = state.tickets.find(
    (t) => t.machineId === machineId && t.status === 'OPEN' && t.assignedTechId === null,
  );
  if (!ticket || ticket.priorityBoost) return false;
  ticket.priorityBoost = true;
  return true;
}

export interface StaffSnapshot {
  readonly id: string;
  readonly name: string;
  readonly fullName: string;
  readonly initials: string;
  readonly role: StaffRole;
  readonly techTier?: TechTier;
  readonly roleBadge: StaffRoleBadge;
  readonly promotedFromWithin: boolean;
  readonly promotion: PromotionEligibility;
  readonly pairedWithTechId?: string;
  readonly pairedWithName?: string;
  readonly shadowRequiredRemaining: number;
  readonly disciplineLevel: DisciplineLevel;
  readonly disciplineLabel: string;
  readonly disciplineCount: number;
  readonly terminationDisputeRiskPct: number;
  readonly terminationSettlementCash: number;
  readonly suspended: boolean;
  readonly suspendedReason?: string;
  readonly assignedShift: StaffShiftAssignment;
  readonly clockedOut: boolean;
  readonly taskPriorities: Readonly<Record<TaskCategory, number>>;
  readonly state: TechState;
  readonly stamina: number;
  readonly wage: number;
  readonly knownFaults: Readonly<Partial<Record<FaultId, number>>>;
  readonly tipBoostTimer: number;
  readonly currentTicketId: string | null;
  readonly override?: TechOverride;
  readonly logTotal: number;
  readonly logHasAttention: boolean;
  readonly logHighlights: readonly { readonly tag: StaffLogTag; readonly count: number }[];
}

/** Dismisses a staff member and releases active jobs. Keeps at least 1 staff member on the floor. */
export function fireTech(
  state: SimState,
  techId: string,
  rng: () => number = Math.random,
): boolean {
  return fireStaff(state, techId, rng).fired;
}

export function sendTechToRest(state: SimState, techId: string): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech || tech.state === 'RESTING') return false;

  const path = findNearestTilePath(state.grid, tech.pos, 'break_room', false);
  if (path === null) return false;

  releaseTechAssignments(state, tech);
  tech.override = { kind: 'FORCE_REST' };
  tech.path = path;
  tech.state = 'RESTING';
  appendTechLog(state, tech, 'BREAK', 'Sent to break room', 'info');
  appendStaffLog(state, {
    tech,
    kind: 'action',
    summary: 'Sent to break room',
    tags: ['action', 'break', 'manual'],
  });
  pushEvent(state, tech.pos.x, tech.pos.y, 'ON BREAK', 'warn');
  return true;
}

export function getStaffSnapshot(state: SimState): StaffSnapshot[] {
  return state.techs.map((tech) => {
    const partner = tech.pairedWithTechId
      ? state.techs.find((t) => t.id === tech.pairedWithTechId)
      : undefined;
    const discLevel: DisciplineLevel = tech.disciplineLevel ?? 0;
    const dispute = getTerminationDisputeRisk(state, tech);
    const logSummary = getStaffLogHighlightSummary(state, tech.id);
    return {
      id: tech.id,
      name: tech.name,
      fullName: getStaffFullName(tech),
      initials: getStaffInitials(tech),
      role: tech.role,
      ...(tech.techTier !== undefined ? { techTier: tech.techTier } : {}),
      roleBadge: getStaffRoleBadge(tech),
      promotedFromWithin: Boolean(tech.promotedFromWithin),
      promotion: getPromotionEligibility(tech),
      ...(partner ? { pairedWithTechId: partner.id, pairedWithName: getStaffFullName(partner) } : {}),
      shadowRequiredRemaining: tech.shadowRequiredRemaining ?? 0,
      disciplineLevel: discLevel,
      disciplineLabel: DISCIPLINE_LABELS[discLevel],
      disciplineCount: tech.disciplineHistory?.length ?? 0,
      terminationDisputeRiskPct: dispute.riskPct,
      terminationSettlementCash: dispute.settlementCash,
      suspended: Boolean(tech.suspended),
      ...(tech.suspendedReason ? { suspendedReason: tech.suspendedReason } : {}),
      assignedShift: getStaffAssignedShift(tech),
      clockedOut: Boolean(tech.clockedOut),
      taskPriorities: getEffectiveTaskPriorities(tech),
      state: tech.state,
      stamina: tech.stamina,
      wage: tech.wagePerHour * WORLD_TUNING.wageSimHoursPerPayroll,
      knownFaults: { ...tech.knownFaults },
      tipBoostTimer: tech.tipBoostTimer ?? 0,
      currentTicketId: tech.assignedTicketId,
      ...(tech.override ? { override: { ...tech.override } } : {}),
      logTotal: logSummary.total,
      logHasAttention: logSummary.hasAttention,
      logHighlights: logSummary.highlights,
    };
  });
}

export function getStatsSnapshot(state: SimState): WorldStatsSnapshot {
  let openTickets = 0;
  for (const ticket of state.tickets) {
    if (ticket.status !== 'RESOLVED') openTickets += 1;
  }

  let activeMachines = 0;
  let faultedMachines = 0;
  for (const machine of state.machines) {
    if (machine.state === 'IN_USE') {
      activeMachines += 1;
    } else if (
      machine.state === 'FAULTED' ||
      machine.state === 'DIAGNOSING' ||
      machine.state === 'AWAITING_PART' ||
      machine.state === 'AWAITING_INSPECTOR' ||
      machine.state === 'REPAIRING' ||
      machine.state === 'JACKPOT_LOCKUP' ||
      (machine.state === 'OUT_OF_SERVICE' && machine.activeFaultId !== null)
    ) {
      faultedMachines += 1;
    }
  }

  return {
    cash: state.cash, reputation: state.reputation, openTickets,
    activeMachines, faultedMachines, storedMachines: state.storedMachines.length,
    storedCages: state.storedCages ?? 0, techCount: state.techs.length,
    inspectorStatus: state.inspector.status,
    inspectorTimerSec: state.inspector.status === 'SCHEDULED' ? state.inspector.etaSec : state.inspector.onSiteRemainingSec,
    inspectorTotalSec:
      state.inspector.status === 'SCHEDULED'
        ? state.inspector.totalEtaSec ??
          (state.inspector.visitType === 'EMERGENCY' ? COMPLIANCE_TUNING.emergencyEtaSec : COMPLIANCE_TUNING.standardEtaSec)
        : state.inspector.status === 'ON_SITE'
          ? state.inspector.onSiteTotalSec ?? COMPLIANCE_TUNING.onSiteVisitSec
          : 0,
    inspectorVisitType: state.inspector.visitType,
    gamingMood: getGamingMood(state),
    gamingMoodTier: getGamingMoodTier(getGamingMood(state)),
    waitingForGaming: countWaitingForGaming(state),
    policyUsed: getPolicyBandwidthSnapshot(state).activeCost,
    policyCapacity: getPolicyBandwidthSnapshot(state).capacity,
    policyOverBandwidth: getPolicyBandwidthSnapshot(state).overBandwidth,
    internalAuditActive: state.techs.some((t) => t.floorJob?.kind === 'internal_audit'),
    shiftName: getEffectiveShiftState(state).current,
    shiftDay: getEffectiveShiftState(state).day,
    shiftElapsedSec: getEffectiveShiftState(state).shiftElapsedSec,
    shiftDurationSec: getEffectiveShiftState(state).shiftDurationSec,
    pendingCoinTests: countPendingCoinTests(state),
    suppressGamingAlert:
      isPolicyEffective(state, 'autoBatchGaming') &&
      countWaitingForGaming(state) < POLICY_TUNING.autoBatchGamingAlertThreshold,
    maxPrioritySlots: getMaxPrioritySlots(state),
    ...(() => {
      const liveEvents = getActiveFloorEvents(state).map((e) => ({ ...e }));
      return {
        activeEvent: liveEvents[0] ?? null,
        activeEvents: liveEvents,
      };
    })(),
    partPriceMultiplier: getEffectivePartPriceMultiplier(state),
    variant: state.variant ?? DEFAULT_VARIANT,
    paCurrent: state.paState?.current ?? null,
    terrarium: isTerrariumState(state)
      ? (() => {
          const ts = state.terrarium;
          const top = detectFloorBottlenecks(state)[0] ?? null;
          return {
            handsOffShifts: ts?.handsOffShifts ?? 0,
            bestHandsOffShifts: ts?.bestHandsOffShifts ?? 0,
            eventsSurvived: ts?.eventsSurvived ?? 0,
            fortifiedCount: ts?.fortifiedCount ?? 0,
            ...(ts?.lastResetReason ? { lastResetReason: ts.lastResetReason } : {}),
            digestReady: Boolean(ts?.digestReady),
            stressTestActive: Boolean(ts?.stressTest?.active),
            stressTestRemainingSec: ts?.stressTest?.active
              ? Math.max(0, ts.stressTest.endsAtSec - state.elapsedSec)
              : 0,
            stressTestClean: Boolean(
              ts?.stressTest && !ts.stressTest.hadIntervention && !ts.stressTest.hadFine,
            ),
            topBottleneck: top,
          };
        })()
      : null,
  };
}
