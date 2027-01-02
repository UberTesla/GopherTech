export interface GridPos {
  x: number;
  y: number;
}

export type TileType = 'floor' | 'cabinet' | 'parts_cage' | 'break_room' | 'entrance';

export interface GridTile {
  x: number;
  y: number;
  type: TileType;
  walkable: boolean;
  entityId: string | null;
}

export interface Grid {
  width: number;
  height: number;
  tiles: GridTile[][];
}

export type MachineState =
  | 'IDLE'
  | 'IN_USE'
  | 'FAULTED'
  | 'DIAGNOSING'
  | 'AWAITING_PART'
  | 'AWAITING_INSPECTOR'
  | 'REPAIRING'
  | 'REBOOTING'
  | 'JACKPOT_LOCKUP'
  | 'PARTS_DONOR'
  | 'OUT_OF_SERVICE'
  | 'POWERED_OFF';

export type CabinetFacing = 'N' | 'S' | 'E' | 'W';

export type CabinetModelId = 'penny' | 'video' | 'high_limit';

export type CabinetType = 'reel' | 'video' | 'poker';

export type DenomValue = 0.01 | 0.02 | 0.05 | 0.25 | 1 | 5 | 25;

export type OosReason =
  | 'NO_PARTS'
  | 'AWAITING_BOARD'
  | 'MANUAL'
  | 'DONOR'
  | 'GAMING_SHUTDOWN'
  | 'fault'
  | 'gaming'
  | 'fine'
  | 'audit'
  | 'coin_test'
  | 'manual';

export type PendingOosFollowUp = 'none' | 'audit_only' | 'remediate';

export interface PendingOosRequest {
  readonly requestedAtSec: number;
  readonly reason: string;
  readonly requestedBy: 'player' | 'policy';
  readonly followUp?: PendingOosFollowUp;
}

export type TechOverrideKind = 'ASSIGN_MACHINE' | 'FORCE_REST' | 'RETURN_TO_FLOOR' | 'MOVE_TO_TILE';

export interface TechOverride {
  kind: TechOverrideKind;
  targetMachineId?: string;
  targetPos?: GridPos;
  holdRemainingSec?: number;
}

export type TechState =
  | 'IDLE'
  | 'WALKING_TO_CABINET'
  | 'DIAGNOSING'
  | 'WALKING_TO_PARTS'
  | 'REPAIRING'
  | 'RESTING';

export type PartType =
  | 'PRINTER_PAPER'
  | 'BILL_VALIDATOR'
  | 'BUTTON_PACK'
  | 'TOUCHSCREEN'
  | 'POWER_SUPPLY';

import type { PaState } from './flavor';
import type { GameVariant } from './variant';

export type { ActivePaMessage, MicroBarkCategory, PaCategory, PaLineDef, PaPriority, PaState } from './flavor';
export type { GameVariant } from './variant';

export type FaultId =
  | 'TITO_PAPER_OUT'
  | 'TITO_JAM'
  | 'BILL_VAL_JAM'
  | 'BILL_VAL_FAIL'
  | 'DOOR_OPEN_TILT'
  | 'BUTTON_STUCK'
  | 'TOUCH_DRIFT'
  | 'TOUCH_DEAD'
  | 'PSU_FAULT'
  | 'RAM_CLEAR_TILT'
  | 'CASHBOX_FULL';

export type CoordinationRole = 'security' | 'surveillance' | 'cage' | 'tech';

export interface ThemeLicense {
  readonly licenseId: string;
  readonly themeId: string;
  readonly themeName: string;
  readonly compatibleCabinetTypes: readonly CabinetType[];
  readonly purchasedAtSec: number;
}

export interface CashboxDropLogEntry {
  readonly id: string;
  readonly assetId: string;
  readonly machineId: string;
  readonly floorLocation: string;
  readonly previousFillPct: number;
  readonly timestampSec: number;
  readonly day: number;
  readonly shift: ShiftName;
  readonly trigger: 'scheduled_drop' | 'tilt_clear';
}

export type StaffRole =
  | 'attendant'
  | 'green_tech'
  | 'lead_tech'
  | 'bench_tech'
  | 'cage_cashier'
  | 'cocktail_server'
  | 'club_host';

export type TechTier = '0' | 'I' | 'II';

export type StaffRoleBadge = 'ATT' | 'T0' | 'T1' | 'T2' | 'LEAD' | 'BENCH' | 'CAGE' | 'BAR' | 'HOST';

export type DisciplineLevel = 0 | 1 | 2 | 3;

export interface DisciplineRecord {
  readonly level: 1 | 2 | 3;
  readonly reason: string;
  readonly timestampSec: number;
}

export type CoinTestReason =
  | 'RAM_CLEAR'
  | 'CPU_SWAP'
  | 'SECURE_SETTING'
  | 'INSTALL'
  | 'MOVE'
  | 'CONVERSION'
  | 'AUDIT'
  | 'FINE'
  | 'MANUAL';

export type CoinTestOrigin = 'audit' | 'fine' | 'config' | 'repair' | 'manual';

export interface LastCoinTestRecord {
  readonly passed: boolean;
  readonly t: number;
  readonly day: number;
  readonly shift: ShiftName;
  readonly byTechId: string;
  readonly initials: string;
  readonly reason?: string;
}

export interface CoinTestStats {
  passed: number;
  failed: number;
}

export type CoinTestDebugOutcome = 'normal' | 'force_pass' | 'force_fail';

export type MachineAuditMode = 'audit_only' | 'remediate';

export type MachineAuditStatus = 'verified' | 'flagged';

export interface MachineAuditRecord {
  readonly t: number;
  readonly day: number;
  readonly shift: ShiftName;
  readonly byTechId: string;
  status: MachineAuditStatus;
}

export interface PendingMachineAudit {
  readonly mode: MachineAuditMode;
  assignedTechId?: string;
  readonly requestedAt: number;
  progressSec: number;
  readonly durationSec: number;
}

export type FaultSeverity = 1 | 2 | 3;

export interface FaultDef {
  readonly id: FaultId;
  readonly severity: FaultSeverity;
  readonly baseDiagSec: number;
  readonly baseRepairSec: number;
  readonly requiredPart: PartType | null;
  readonly weight: number;
  readonly initialRole: StaffRole;
  readonly requiresGamingBoard?: boolean;
  readonly coordinationRoles?: readonly CoordinationRole[];
  readonly diagnosticSteps?: readonly string[];
}

export type TicketStatus = 'OPEN' | 'ASSIGNED' | 'RESOLVED';

export type TicketTriageStatus =
  | 'PENDING_ATTENDANT'
  | 'ATTENDANT_ASSESSING'
  | 'HANDLED_BY_ATTENDANT'
  | 'CALLED_TECH';

export type RadioCallFormat = '2-part' | '4-part';

export type SimRadioEventKind = 'call_tech' | 'tech_roger';

export interface SimRadioEvent {
  readonly id: string;
  readonly callId?: string;
  readonly kind: SimRadioEventKind;
  readonly machineId: string;
  readonly themeName?: string;
  readonly spokenName?: string;
  readonly faultId: FaultId;
  readonly speakerStaffId: string;
  readonly speakerName: string;
  readonly speakerRole: StaffRole;
  readonly callerStaffId?: string;
}

export interface Ticket {
  id: string;
  machineId: string;
  faultId: FaultId;
  severity: FaultSeverity;
  status: TicketStatus;
  assignedTechId: string | null;
  createdAtSec: number;
  priorityBoost?: boolean;
  assignedRole?: StaffRole;
  escalated?: boolean;
  needsEscalation?: boolean;
  escalatedByTechId?: string;
  triageStatus?: TicketTriageStatus;
  calledByStaffId?: string;
  radioCallId?: string;
  radioCallPending?: boolean;
  radioCallGateExpiresAtSec?: number;
  radioCallFormat?: RadioCallFormat;
  rogerSent?: boolean;
}

export type MealRole = StaffRole | 'inspector' | 'player';

export interface MealEntry {
  timestampSec: number;
  initials: string;
  role: MealRole;
  authorRole?: MealRole;
  reason: string;
  faultId?: FaultId;
  note?: string;
  missedSignOff?: boolean;
  auditResolved?: boolean;
}

export interface MachineMetrics {
  uptimeSec: number;
  downtimeSec: number;
  totalRevenue: number;
  totalRepairCost: number;
  faultCount: number;
  rootCauseFlagged?: boolean;
  flaggedFaultId?: FaultId;
  rootCauseShieldSec?: number;
}

export type AmbiguousSymptomId =
  | 'PRINTER_JAM'
  | 'BV_REJECT'
  | 'DISPLAY_BLANK'
  | 'RAM_CLEAR_TILT'
  | 'DOOR_OPEN_ERROR'
  | 'HANDPAY_LOCKUP_STUCK';

export type DeepFaultId =
  | 'TOUCH_FAULT'
  | 'BV_FAULT'
  | 'PRINTER_FAULT'
  | 'VIDEO_BLANK'
  | 'BUS_LINK_DOWN'
  | 'PHANTOM_DOOR_OPEN'
  | 'BOOT_NVRAM_FAULT'
  | 'REEL_TILT_DEEP'
  | 'DECK_OR_HOST_DISABLED';

export type DiagnosticStage = 'triage' | 'isolate' | 'repair' | 'verify';

export interface DiagnosticClue {
  tag: string;
  text: string;
  stage: DiagnosticStage;
  timestampSec: number;
  isFalseNegative?: boolean;
}

export interface DiagnosticCase {
  symptomId: DeepFaultId;
  hiddenRootCauseId: string;
  stage: DiagnosticStage;
  remainingSuspectIds: string[];
  clues: DiagnosticClue[];
  stepsTaken: string[];
  intermittent: boolean;
  disputedJackpot: boolean;
  gamingClearedDispute?: boolean;
  repairedCorrectly?: boolean;
  soaked: boolean;
  isRepeatCall: boolean;
  repeatCount: number;
  stumpedByTechId?: string;
  techId?: string;
  blockedReason?: DiagnosticBlockedReason;
  missingPart?: PartType;
  startedAtSec: number;
}

export interface PendingRepeatCall {
  dueAtSec: number;
  symptomId: DeepFaultId;
  hiddenRootCauseId: string;
  intermittent: boolean;
  repeatCount: number;
  lastTechId?: string;
}

export type DiagnosticActionSeverity = 'low' | 'medium' | 'high';

export type DiagnosticActionStatus =
  | 'ok'
  | 'red_herring'
  | 'root_cause'
  | 'blocked_part'
  | 'blocked_seal'
  | 'broken_part';

export type DiagnosticBlockedReason = 'BLOCKED_NO_PART' | 'BLOCKED_SEAL';

export interface DiagnosticAction {
  readonly id: string;
  readonly label: string;
  readonly resultText: string;
  readonly isRedHerring?: boolean;
  readonly revealsRootCause?: boolean;
  readonly requiresPart?: PartType;
  readonly requiresGamingSeal?: boolean;
  readonly severity?: DiagnosticActionSeverity;
  readonly eliminatesRootCauses?: readonly string[];
  readonly targetsRootCauses?: readonly string[];
  readonly triggersCoinTest?: boolean;
  readonly riskPart?: PartType;
}

export interface DiagnosticActionLogEntry {
  actionId: string;
  label: string;
  resultText: string;
  status: DiagnosticActionStatus;
  severity?: DiagnosticActionSeverity;
}

export interface DiagnosticSession {
  machineId: string;
  techId: string;
  symptom: string;
  actionsTaken: DiagnosticActionLogEntry[];
  rootCauseConfirmed: boolean;
  blockedReason?: DiagnosticBlockedReason;
  startedAtSec: number;
  symptomId?: AmbiguousSymptomId;
  hiddenRootCauseId?: string;
  candidateRootCauseIds?: string[];
  breakagesTriggered?: number;
}

export interface Machine {
  id: string;
  pos: GridPos;
  state: MachineState;
  activeFaultId: FaultId | null;
  patronId: string | null;
  assignedTechId: string | null;
  wear: number;
  faultRollElapsedSec: number;
  faultCooldownRemainingSec?: number;
  assetId?: string;
  floorLocation?: string;
  movePending?: boolean;
  pendingFloorLocation?: string;
  cashboxFill?: number;
  frustrationSec: number;
  rebootRemainingSec: number;
  totalRevenue: number;
  pendingRemoval?: boolean;
  pendingInstall?: boolean;
  inspectorCleared?: boolean;
  missingPart?: PartType;
  oosReason?: OosReason;
  oosDetail?: string;
  pendingOos?: PendingOosRequest | null;
  diagnosticSession?: DiagnosticSession;
  diagnosticCase?: DiagnosticCase;
  pendingRepeatCall?: PendingRepeatCall;
  symptomId?: AmbiguousSymptomId;
  hiddenRootCauseId?: string;
  faultIdentified?: boolean;
  needsCoinTest?: boolean;
  coinTestQueued?: boolean;
  coinTestReason?: CoinTestReason;
  coinTestOrigin?: CoinTestOrigin;
  coinTestFailures?: number;
  requiresSeniorCoinTest?: boolean;
  lastCoinTest?: LastCoinTestRecord;
  lastAudited?: MachineAuditRecord;
  pendingAudit?: PendingMachineAudit;
  unflaggedSealIssue?: boolean;
  facing?: CabinetFacing;
  modelId?: CabinetModelId;
  cabinetType?: CabinetType;
  denom?: DenomValue;
  maxBet?: number;
  denomGamingSealRequired?: boolean;
  themeId?: string;
  themeName?: string;
  licenseId?: string;
  spokenName?: string;
  parHoldPct?: number;
  totalCoinIn?: number;
  totalPayouts?: number;
  pendingPayoutAmount?: number;
  needsPayout?: boolean;
  parChangeNote?: string;
  spinAccumSec?: number;
  mealLog: MealEntry[];
  metrics: MachineMetrics;
}

export type FloorJobKind =
  | 'install'
  | 'remove'
  | 'restore_donor'
  | 'coin_test'
  | 'hand_pay'
  | 'internal_audit'
  | 'machine_audit'
  | 'convert_player'
  | 'serve_drink'
  | 'host_pitch';

export interface TechFloorJob {
  machineId: string;
  kind: FloorJobKind;
  patronId?: string;
}

export type TaskCategory =
  | 'MALFUNCTIONS'
  | 'INSTALLS'
  | 'CUSTOMER_SERVICE'
  | 'BENCH_REPAIR'
  | 'ORDERS'
  | 'convert_player';

export type AutoCompOnKickMode = 'off' | 'vip' | 'all';

export type AutoRestockMode = 'off' | 'standard' | 'rush_critical';

export type PrioritySlotCapMode = 'base' | 'expanded' | 'full';

export type DisciplineActionKind =
  | 'coaching'
  | 'verbal'
  | 'written'
  | 'pip'
  | 'suspend'
  | 'reinstate'
  | 'dispute';

export type DisciplineIssuer =
  | 'manual'
  | 'policy'
  | 'internal_audit'
  | 'gaming'
  | 'hr_dispute';

export type SupervisorFlagTag = 'follow_up' | 'needs_review' | 'commend' | 'resolved';

export type StaffLogTagGroup =
  | 'category'
  | 'action'
  | 'discipline'
  | 'outcome'
  | 'source'
  | 'flag';

export type StaffLogTagTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger' | 'purple';

export type StaffLogTag =
  | 'action'
  | 'discipline'
  | 'repair'
  | 'diagnostic'
  | 'coin_test'
  | 'audit'
  | 'remediate'
  | 'meal'
  | 'gaming'
  | 'shadow'
  | 'handpay'
  | 'comp'
  | 'players_club'
  | 'drink_service'
  | 'cage'
  | 'break'
  | 'dispatch'
  | 'shift'
  | 'restock'
  | 'bench_refurb'
  | 'promotion'
  | 'coaching'
  | 'verbal'
  | 'written'
  | 'pip'
  | 'suspend'
  | 'reinstate'
  | 'dispute'
  | 'terminated'
  | 'cleared'
  | 'clean'
  | 'error'
  | 'breakage'
  | 'repeat_call'
  | 'stumped'
  | 'blind_swap'
  | 'soak_skipped'
  | 'evidence_spoilage'
  | 'manual'
  | 'auto'
  | 'policy'
  | 'internal_audit'
  | 'gaming_board'
  | 'hr_dispute'
  | 'shift_system'
  | SupervisorFlagTag;

export type StaffLogKind = 'action' | 'discipline';

export interface StaffLogEntry {
  readonly id: string;
  readonly t: number;
  readonly day: number;
  readonly shift: ShiftName;
  readonly staffId: string;
  readonly initials: string;
  readonly staffName: string;
  readonly kind: StaffLogKind;
  readonly summary: string;
  readonly detail?: string;
  readonly machineId?: string;
  tags: StaffLogTag[];
  readonly sourceDisciplineId?: string;
}

export interface StaffLogFilter {
  readonly kind?: 'all' | StaffLogKind;
  readonly tags?: readonly StaffLogTag[];
  readonly matchMode?: 'any' | 'all';
  readonly machineId?: string;
  readonly search?: string;
}

export interface DisciplineEntry {
  readonly id: string;
  readonly t: number;
  readonly day: number;
  readonly shift: ShiftName;
  readonly staffId: string;
  readonly initials: string;
  readonly staffName: string;
  readonly action: DisciplineActionKind;
  readonly reason: string;
  readonly issuedBy: DisciplineIssuer;
  readonly levelAfter: DisciplineLevel;
  readonly tags?: readonly StaffLogTag[];
}

export type AuditKind = 'internal' | 'gaming_surprise' | 'gaming_visit';

export interface AuditReportEntry {
  readonly id: string;
  readonly t: number;
  readonly day: number;
  readonly shift: ShiftName;
  readonly kind: AuditKind;
  readonly auditorName: string;
  readonly auditorInitials: string;
  readonly passed: boolean;
  readonly mealFlagsFixed: number;
  readonly coinTestsQueued: number;
  readonly sealsStaged: number;
  readonly escalatedToCoinTest?: number;
  readonly fineOosEscalated?: number;
  readonly violationsFound: number;
  readonly finesTotal: number;
  readonly gamingRepDelta: number;
  readonly summary: string;
  readonly findings: readonly string[];
}

export type ShiftName = 'day' | 'swing' | 'graveyard';

export type StaffShiftAssignment = ShiftName | 'flex';

export type FloorEventId =
  | 'POWER_FLICKER'
  | 'HEAT_WAVE'
  | 'PARTS_SURGE'
  | 'VIP_SURGE'
  | 'AUDIT_WAVE';

export interface ActiveFloorEvent {
  readonly id: FloorEventId;
  readonly name: string;
  remainingSec: number;
  readonly durationSec: number;
  readonly summary: string;
}

export interface MetricsSnapshot {
  readonly t: number;
  readonly day: number;
  readonly shift: ShiftName;
  readonly cash: number;
  readonly theoWin: number;
  readonly actualWin: number;
  readonly uptimePct: number;
  readonly avgHappiness: number;
  readonly openTickets: number;
  readonly avgMttr: number;
  readonly gamingWait: number;
  readonly compsIssued: number;
  readonly partsOrdered: number;
  readonly partsRefurbed: number;
  readonly clubSignups: number;
  readonly clubPitches: number;
  readonly misdiagnosisBreakages: number;
}

export interface OpsMetricsAccum {
  mttrTotalSec: number;
  mttrCount: number;
  gamingWaitTotalSec: number;
  gamingWaitCount: number;
  compsIssued: number;
  compCostTotal: number;
  partsOrdered: number;
  partsRefurbed: number;
  clubSignups: number;
  clubPitches: number;
  misdiagnosisBreakages: number;
  totalRepairs: number;
}

export interface ShiftState {
  current: ShiftName;
  day: number;
  shiftElapsedSec: number;
  shiftDurationSec: number;
}

export interface ShiftAccumulators {
  actualWin: number;
  theoWin: number;
  payrollPaid: number;
  faultsCleared: number;
  gamingFines: number;
  clubSignUps: number;
}

export interface ShiftRecapEntry {
  readonly day: number;
  readonly shift: ShiftName;
  readonly actualWin: number;
  readonly theoWin: number;
  readonly payrollPaid: number;
  readonly faultsCleared: number;
  readonly gamingFines: number;
  readonly clubSignUps: number;
  readonly completedAtSec: number;
}

export interface FloorPolicies {
  gamingPriority: boolean;
  strictCoinTest: boolean;
  zeroToleranceMeal: boolean;
  payForSkills: boolean;
  autoCompOnKick: AutoCompOnKickMode;
  autoPitchPlayersClub: boolean;
  autoRestockMode: AutoRestockMode;
  batchCoinTest: boolean;
  autoBatchGaming: boolean;
  autoInternalAudit: boolean;
  diagnosticFirst: boolean;
  highLimitPriority: boolean;
  prioritySlotCap: PrioritySlotCapMode;
  autoPairTrainees: boolean;
  preferGracefulOos?: boolean;
}

export type PolicyKey = keyof FloorPolicies;

export type GamingMoodTier = 'cooperative' | 'cautious' | 'annoyed';

export type GamingFineTier = 'minor' | 'moderate' | 'major';

export type ActivityLogCategory =
  | 'staff'
  | 'guest'
  | 'cabinet'
  | 'parts'
  | 'gaming'
  | 'economy'
  | 'system';

export type ActivityLogTone = 'info' | 'ok' | 'warn' | 'error';

export interface ActivityLogEntry {
  timestampSec: number;
  category: ActivityLogCategory;
  tone: ActivityLogTone;
  action: string;
  detail: string;
  subjectId?: string;
  machineId?: string;
}

export interface SlotTech {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  role: StaffRole;
  techTier?: TechTier;
  pos: GridPos;
  state: TechState;
  skill: number;
  speed: number;
  stamina: number;
  patience: number;
  assignedTicketId: string | null;
  carriedPart: PartType | null;
  path: GridPos[];
  actionRemainingSec: number;
  actionTotalSec?: number;
  wagePerHour: number;
  floorJob?: TechFloorJob | null;
  refurbPart?: PartType | null;
  override?: TechOverride;
  serviceCallsCompleted?: number;
  coinTestsCompleted?: number;
  partBreakCount?: number;
  promotedFromWithin?: boolean;
  pairedWithTechId?: string;
  shadowRequiredRemaining?: number;
  disciplineLevel?: DisciplineLevel;
  disciplineHistory?: DisciplineRecord[];
  suspended?: boolean;
  suspendedReason?: string;
  assignedShift?: StaffShiftAssignment;
  clockedOut?: boolean;
  taskPriorities?: Record<TaskCategory, number>;
  activityLog?: ActivityLogEntry[];
  radioVoiceId?: string;
  knownFaults: Partial<Record<FaultId, number>>;
}

export type PatronState = 'WALKING_TO_CABINET' | 'PLAYING' | 'LEAVING';

export type PatronTier = 'bronze' | 'silver' | 'gold' | 'platinum';

export type CompKind = 'drink' | 'free_play' | 'meal';

export type CasinoRoomId =
  | 'main_cage'
  | 'service_bar'
  | 'players_club_desk'
  | 'break_room'
  | 'restrooms';

export interface CasinoRoom {
  id: CasinoRoomId;
  x: number;
  y: number;
  width: number;
  height: number;
  doorTile?: GridPos;
  facing?: CabinetFacing;
  unlockedAtSec: number;
}

export interface Patron {
  id: string;
  x: number;
  y: number;
  state: PatronState;
  targetMachineId: string | null;
  path: GridPos[];
  patience: number;
  sessionRemainingSec: number;
  tier?: PatronTier;
  happiness?: number;
  isTracked?: boolean;
  playerName?: string;
  trackedCoinIn?: number;
  trackedNetWin?: number;
  clubPitchCooldownUntilSec?: number;
  lastPositiveEventSec?: number;
  sessionElapsedSec?: number;
  lastServiceDrinkSec?: number;
  activityLog?: ActivityLogEntry[];
}

export type SimEventKind = 'cash' | 'repair' | 'warn' | 'error';

export interface SimEvent {
  id: string;
  x: number;
  y: number;
  text: string;
  kind: SimEventKind;
}

export type InspectorStatus = 'IDLE' | 'SCHEDULED' | 'ON_SITE';

export type InspectorVisitType = 'STANDARD' | 'EMERGENCY';

export interface InspectorState {
  status: InspectorStatus;
  etaSec: number;
  totalEtaSec?: number;
  onSiteRemainingSec: number;
  onSiteTotalSec?: number;
  visitType: InspectorVisitType | null;
  x?: number;
  y?: number;
  isSurpriseAudit?: boolean;
  graceRemainingSec?: number;
  graceViolationIssued?: boolean;
  sealedClearedThisVisit?: number;
  violationsThisVisit?: number;
  auditChecked?: boolean;
}

export interface PartStock {
  good: number;
  broken: number;
}

export interface PartOrder {
  id: string;
  partType: PartType;
  qty: number;
  etaSec: number;
  totalEtaSec?: number;
  rush: boolean;
  cost?: number;
}

export type SimSpeed = 0 | 1 | 2 | 3;

export type CabinetMoveStatus = 'pending' | 'completed';

export interface CabinetMoveLogEntry {
  readonly id: string;
  readonly assetId: string;
  readonly machineId: string;
  readonly fromLocation: string;
  readonly toLocation: string;
  readonly timestampSec: number;
  readonly day: number;
  readonly shift: ShiftName;
  readonly status: CabinetMoveStatus;
}

export interface SimState {
  elapsedSec: number;
  speed: SimSpeed;
  cash: number;
  reputation: number;
  grid: Grid;
  machines: Machine[];
  storedMachines: Machine[];
  storedCages?: number;
  nextAssetNumber?: number;
  cabinetMoveLog?: CabinetMoveLogEntry[];
  cashboxDropLog?: CashboxDropLogEntry[];
  licenseInventory?: ThemeLicense[];
  nextLicenseNumber?: number;
  multiDeptDropCoordinationEnabled?: boolean;
  radioDispatchGatingEnabled?: boolean;
  techs: SlotTech[];
  patrons: Patron[];
  tickets: Ticket[];
  events: SimEvent[];
  radioEvents?: SimRadioEvent[];
  attendantFirstDispatch?: boolean;
  attendantResponsibilities?: Partial<Record<FaultId, boolean>>;
  partsInventory: Record<PartType, PartStock>;
  partOrders: PartOrder[];
  partParLevels?: Partial<Record<PartType, number>>;
  autoRestockEnabled?: boolean;
  policies?: FloorPolicies;
  gamingMood?: number;
  lastGamingVisitSec?: number;
  economyBalance?: number;
  shiftState?: ShiftState;
  shiftRecaps?: ShiftRecapEntry[];
  shiftAccum?: ShiftAccumulators;
  activityLog?: ActivityLogEntry[];
  disciplineLog?: DisciplineEntry[];
  staffLogs?: Record<string, StaffLogEntry[]>;
  auditLog?: AuditReportEntry[];
  coinTestStats?: CoinTestStats;
  debugCoinTestOutcome?: CoinTestDebugOutcome;
  activeEvent?: ActiveFloorEvent;
  activeEvents?: ActiveFloorEvent[];
  lastEventDay?: number;
  metricsHistory?: MetricsSnapshot[];
  opsAccum?: OpsMetricsAccum;
  lastMetricsSampleSec?: number;
  rooms?: CasinoRoom[];
  debugFreeRoomEdits?: boolean;
  debugRevealHiddenCause?: boolean;
  variant?: GameVariant;
  paState?: PaState;
  inspector: InspectorState;
}
