import type { StaffRole, StaffRoleBadge, StaffShiftAssignment } from './types';

export type StaffDepartment = 'slot_tech' | 'floor_ops' | 'support';

export type StaffStatusFilter = 'on_duty' | 'off_shift' | 'tired' | 'promotable' | 'flagged';

export const STAFF_FILTER_TUNING = {
  tiredStaminaThreshold: 35,
} as const;

export const STAFF_DEPARTMENTS: readonly StaffDepartment[] = [
  'slot_tech',
  'floor_ops',
  'support',
];

export const STAFF_DEPARTMENT_LABELS: Readonly<Record<StaffDepartment, string>> = {
  slot_tech: 'Techs',
  floor_ops: 'Floor',
  support: 'Support',
};

export const STAFF_POSITIONS: readonly StaffRoleBadge[] = [
  'ATT',
  'T0',
  'T1',
  'T2',
  'LEAD',
  'BENCH',
  'CAGE',
  'BAR',
  'HOST',
];

export const STAFF_POSITION_RANK: Readonly<Record<StaffRoleBadge, number>> = {
  BENCH: 9,
  LEAD: 8,
  T2: 7,
  T1: 6,
  T0: 5,
  CAGE: 4,
  HOST: 3,
  BAR: 2,
  ATT: 1,
};

export function getStaffPositionRank(badge: StaffRoleBadge): number {
  return STAFF_POSITION_RANK[badge] ?? 0;
}

export function sortStaffByPosition<
  T extends { readonly roleBadge: StaffRoleBadge; readonly fullName?: string; readonly name?: string; readonly id?: string },
>(staff: readonly T[]): T[] {
  return [...staff].sort((a, b) => {
    const rankDiff = getStaffPositionRank(b.roleBadge) - getStaffPositionRank(a.roleBadge);
    if (rankDiff !== 0) return rankDiff;
    const nameDiff = (a.fullName ?? a.name ?? '').localeCompare(b.fullName ?? b.name ?? '');
    if (nameDiff !== 0) return nameDiff;
    return (a.id ?? '').localeCompare(b.id ?? '');
  });
}

export const STAFF_STATUS_FILTERS: readonly StaffStatusFilter[] = [
  'on_duty',
  'off_shift',
  'tired',
  'promotable',
  'flagged',
];

export const STAFF_STATUS_LABELS: Readonly<Record<StaffStatusFilter, string>> = {
  on_duty: 'On-Duty',
  off_shift: 'Off/Susp',
  tired: 'Tired',
  promotable: 'Promo',
  flagged: 'Flagged',
};

export interface StaffFilterState {
  departments: Set<StaffDepartment>;
  positions: Set<StaffRoleBadge>;
  shifts: Set<StaffShiftAssignment>;
  statuses: Set<StaffStatusFilter>;
}

export interface StaffFilterable {
  readonly role: StaffRole;
  readonly roleBadge: StaffRoleBadge;
  readonly assignedShift: StaffShiftAssignment;
  readonly clockedOut: boolean;
  readonly suspended: boolean;
  readonly stamina: number;
  readonly disciplineLevel: number;
  readonly shadowRequiredRemaining: number;
  readonly promotion: { readonly eligible: boolean };
}

export function getStaffDepartment(role: StaffRole): StaffDepartment {
  if (role === 'attendant') return 'floor_ops';
  if (role === 'cage_cashier' || role === 'cocktail_server' || role === 'club_host') {
    return 'support';
  }
  return 'slot_tech';
}

export function createEmptyStaffFilter(): StaffFilterState {
  return {
    departments: new Set<StaffDepartment>(),
    positions: new Set<StaffRoleBadge>(),
    shifts: new Set<StaffShiftAssignment>(),
    statuses: new Set<StaffStatusFilter>(),
  };
}

export function countActiveStaffFilters(filter: StaffFilterState): number {
  return (
    filter.departments.size +
    filter.positions.size +
    filter.shifts.size +
    filter.statuses.size
  );
}

function matchesStatus(member: StaffFilterable, status: StaffStatusFilter): boolean {
  switch (status) {
    case 'on_duty':
      return !member.suspended && !member.clockedOut;
    case 'off_shift':
      return member.clockedOut || member.suspended;
    case 'tired':
      return member.stamina < STAFF_FILTER_TUNING.tiredStaminaThreshold;
    case 'promotable':
      return member.promotion.eligible;
    case 'flagged':
      return (
        member.disciplineLevel > 0 ||
        member.shadowRequiredRemaining > 0 ||
        member.suspended
      );
  }
}

export function matchesStaffFilter(member: StaffFilterable, filter: StaffFilterState): boolean {
  if (filter.departments.size > 0 && !filter.departments.has(getStaffDepartment(member.role))) {
    return false;
  }
  if (filter.positions.size > 0 && !filter.positions.has(member.roleBadge)) {
    return false;
  }
  if (filter.shifts.size > 0 && !filter.shifts.has(member.assignedShift)) {
    return false;
  }
  if (filter.statuses.size > 0) {
    let anyMatch = false;
    for (const status of filter.statuses) {
      if (matchesStatus(member, status)) {
        anyMatch = true;
        break;
      }
    }
    if (!anyMatch) return false;
  }
  return true;
}
