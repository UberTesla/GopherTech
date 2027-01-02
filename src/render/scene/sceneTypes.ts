import type { StaffContextResult } from '../../sim/guests';
import type { PromotionEligibility } from '../../sim/progression';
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
  StaffRole,
  StaffRoleBadge,
  StaffShiftAssignment,
  TaskCategory,
  TechOverride,
  TechState,
  ThemeLicense,
  Ticket,
} from '../../sim/types';
import type { MachineAnalyticsSnapshot, StaffSnapshot, WorldStatsSnapshot } from '../../sim/world';
import type { GraphicsConfig } from '../graphicsSettings';
import type { ProjectionMode } from '../iso';
import { PROJECTION_STORAGE_KEY, VIEW_MODE_STORAGE_KEY } from '../isoDraw';
import type { ViewMode } from '../isoDraw';

export const VIEW_MODES: readonly ViewMode[] = ['solid', 'xray', 'outline'];

export function loadSavedViewMode(): ViewMode {
  try {
    const raw = globalThis.localStorage?.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === 'solid' || raw === 'xray' || raw === 'outline') return raw;
  } catch { /* ignore */ }
  return 'solid';
}

export function persistViewMode(mode: ViewMode): void {
  try { globalThis.localStorage?.setItem(VIEW_MODE_STORAGE_KEY, mode); } catch { /* ignore */ }
}

export function loadSavedProjection(): ProjectionMode {
  try {
    const raw = globalThis.localStorage?.getItem(PROJECTION_STORAGE_KEY);
    if (raw === 'iso' || raw === 'topdown') return raw;
  } catch { /* ignore */ }
  return 'iso';
}

export function persistProjection(mode: ProjectionMode): void {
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
  readonly preferGracefulOos?: boolean;
  readonly licenseInventory?: readonly ThemeLicense[];
  readonly cash?: number;
}

export interface CanvasHoverSnapshot {
  readonly title: string;
  readonly detail: string;
  readonly clientX: number;
  readonly clientY: number;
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
      readonly runningToJackpot: boolean;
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
