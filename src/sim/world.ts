import type { SimState } from './types';
import { COMPLIANCE_TUNING } from './compliance';
import { countPendingCoinTests } from './policies';
import { getEffectiveShiftState } from './shiftConfig';
import { getActiveFloorEvents, getEffectivePartPriceMultiplier } from './floorEventConfig';
import { DEFAULT_VARIANT } from './variant';
import {
  countWaitingForGaming,
  getGamingMood,
  getGamingMoodTier,
  getMaxPrioritySlots,
  getPolicyBandwidthSnapshot,
  isPolicyEffective,
  POLICY_TUNING,
} from './policyConfig';
import type { WorldStatsSnapshot } from './worldSetup';
export {
  ATTENDANT_TOGGLEABLE_FAULTS,
  DEFAULT_ATTENDANT_RESPONSIBILITIES,
  DISPATCH_TUNING,
  FAULT_DISPATCH_META,
  canAttendantHandleFault,
  createTicketDispatchFields,
  emitSimRadioEvent,
  getEffectiveAttendantResponsibilities,
  getTechRoleForFault,
  hasOnDutyAttendantForTriage,
  isAttendantFirstDispatchEnabled,
  isFaultToggleableForAttendant,
  resetDispatchResponsibilities,
  setAttendantFirstDispatch,
  setAttendantResponsibility,
  shouldStartAttendantTriage,
} from './dispatchConfig';
export type { FaultDispatchMeta } from './dispatchConfig';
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
export {
  MEAL_TUNING,
  appendMealEntry,
  ensureMachineMealAndMetrics,
  getMachineAnalyticsSnapshot,
  getMealInkClass,
  getStaffInitials,
} from './meal';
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
  cancelPendingOos,
  forceGuestLeaveForDebug,
  isHardOosBlocker,
  isMachineOccupied,
  promotePendingOosOnSeatClear,
  requestMachineOos,
  sweepPendingOos,
} from './machineOos';
export type { RequestMachineOosOptions, RequestMachineOosResult } from './machineOos';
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

export { tickWorld } from './world/worldTick';
export {
  ASSET_ID_CONFIG,
  allocateAssetId,
  commitPendingCabinetMove,
  computeFloorLocation,
  ensureMachineAssetIds,
  formatAssetId,
  formatMachineLocationRef,
  recordCabinetMoveLog,
} from './world/assetLocations';
export {
  CASHBOX_TUNING,
  advanceCashboxFill,
  canClearCashboxFull,
  isMultiDeptDropActive,
  recordCashboxDropLog,
  resetCashboxOnClear,
  runScheduledDrop,
} from './world/cashboxDrop';
export {
  MOVIE_TIE_IN_THEMES,
  SLOT_THEME_CATALOG,
  getThemeEntryByName,
  getThemesByCategory,
} from './world/slotThemes';
export type { SlotThemeCategory, SlotThemeEntry } from './world/slotThemes';
export {
  LICENSABLE_THEMES,
  THEME_LICENSE_CONFIG,
  allocateLicenseId,
  convertMachineTheme,
  createThemeLicense,
  ensureMachineLicenses,
  getCompatibleThemesForCabinet,
  getLicensableThemeById,
  getLicensableThemeByName,
  getLicenseInventorySummary,
  getThemeConversionQuote,
  getThemeLicensePrice,
  isThemeCompatibleWithCabinet,
  pickRandomCompatibleTheme,
} from './world/themeLicenses';
export type {
  LicensableThemeDef,
  LicenseStorageGroup,
  ThemeConversionQuote,
  ThemeConversionResult,
} from './world/themeLicenses';
export {
  RADIO_CALL_WEIGHTING_CONFIG,
  completeRadioDispatchCall,
  computeTwoPartRadioChance,
  expireStaleRadioDispatchGates,
  hasHighPriorityFloorEvent,
  isTicketGatedByRadioCall,
  selectRadioCallFormat,
} from './radio/radioCallWeighting';
export type { RadioCallWeightingInput } from './radio/radioCallWeighting';
export {
  setSpeed,
  debugTimeWarp,
  placeTile,
  hireTech,
  toggleMachinePower,
  prioritizeTicket,
  fireTech,
  sendTechToRest,
  getStaffSnapshot,
} from './world/worldActions';
export type { StaffSnapshot } from './world/worldActions';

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
  };
}
