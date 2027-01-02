export { claimNextTicket } from './tech/techDispatch';
export { completeManualDiagnosis, tickTech } from './tech/techStateMachine';
export { PART_COSTS, ROLE_DEFAULTS, TECH_TUNING, createTech, getWalkSpeed, isRunningToJackpot } from './techHelpers';
export type { TechStatsInput } from './techHelpers';
export {
  DIAGNOSTIC_TUNING,
  completeDiagnosticRepair,
  runDiagnosticAction,
  spawnAmbiguousTilt,
  startDiagnosticSession,
} from './diagnostics';
export type { DiagnosticActionResult, DiagnosticRepairResult } from './diagnostics';
export {
  PROMOTION_TUNING,
  getPromotionEligibility,
  getStaffFullName,
  getStaffRoleBadge,
  getStaffRoleLabel,
  promoteStaff,
} from './progression';
export type { PromotionEligibility } from './progression';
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
  clearDisciplineStep,
  forceReopenWithoutCoinTest,
  issueDiscipline,
  pairTechs,
  reinstateStaff,
  runCoinTest,
  suspendStaff,
  unpairTech,
} from './hrCompliance';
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
