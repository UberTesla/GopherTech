import { describe, expect, it } from 'vitest';
import {
  countActiveStaffFilters,
  createEmptyStaffFilter,
  getStaffDepartment,
  matchesStaffFilter,
  sortStaffByPosition,
} from './world';
import type { StaffFilterable } from './world';

function makeMember(overrides: Partial<StaffFilterable> = {}): StaffFilterable {
  return {
    role: 'green_tech',
    roleBadge: 'T0',
    assignedShift: 'day',
    clockedOut: false,
    suspended: false,
    stamina: 80,
    disciplineLevel: 0,
    shadowRequiredRemaining: 0,
    promotion: { eligible: false },
    ...overrides,
  };
}

describe('staffFilter', () => {
  it('maps every staff role to the expected department', () => {
    expect(getStaffDepartment('attendant')).toBe('floor_ops');
    expect(getStaffDepartment('green_tech')).toBe('slot_tech');
    expect(getStaffDepartment('lead_tech')).toBe('slot_tech');
    expect(getStaffDepartment('bench_tech')).toBe('slot_tech');
    expect(getStaffDepartment('cage_cashier')).toBe('support');
    expect(getStaffDepartment('cocktail_server')).toBe('support');
    expect(getStaffDepartment('club_host')).toBe('support');
  });

  it('matches all staff when filter is empty and counts active chips', () => {
    const filter = createEmptyStaffFilter();
    expect(countActiveStaffFilters(filter)).toBe(0);
    expect(matchesStaffFilter(makeMember(), filter)).toBe(true);
    expect(matchesStaffFilter(makeMember({ role: 'club_host', roleBadge: 'HOST' }), filter)).toBe(true);

    filter.departments.add('support');
    filter.shifts.add('swing');
    expect(countActiveStaffFilters(filter)).toBe(2);
  });

  it('uses OR within a group and AND across groups', () => {
    const filter = createEmptyStaffFilter();
    filter.departments.add('slot_tech');
    filter.departments.add('floor_ops');
    filter.positions.add('ATT');
    filter.positions.add('LEAD');
    filter.shifts.add('swing');

    expect(
      matchesStaffFilter(
        makeMember({ role: 'attendant', roleBadge: 'ATT', assignedShift: 'swing' }),
        filter,
      ),
    ).toBe(true);
    expect(
      matchesStaffFilter(
        makeMember({ role: 'lead_tech', roleBadge: 'LEAD', assignedShift: 'swing' }),
        filter,
      ),
    ).toBe(true);
    // Fails shift AND
    expect(
      matchesStaffFilter(
        makeMember({ role: 'lead_tech', roleBadge: 'LEAD', assignedShift: 'day' }),
        filter,
      ),
    ).toBe(false);
    // Fails position AND
    expect(
      matchesStaffFilter(
        makeMember({ role: 'green_tech', roleBadge: 'T0', assignedShift: 'swing' }),
        filter,
      ),
    ).toBe(false);
    // Fails department AND
    expect(
      matchesStaffFilter(
        makeMember({ role: 'club_host', roleBadge: 'HOST', assignedShift: 'swing' }),
        filter,
      ),
    ).toBe(false);
  });

  it('evaluates all 5 status predicates accurately', () => {
    const onDuty = makeMember({ clockedOut: false, suspended: false });
    const offShift = makeMember({ clockedOut: true, suspended: false });
    const suspended = makeMember({ clockedOut: false, suspended: true });
    const tired = makeMember({ stamina: 20 });
    const promotable = makeMember({ promotion: { eligible: true } });
    const disciplined = makeMember({ disciplineLevel: 1 });
    const shadowing = makeMember({ shadowRequiredRemaining: 2 });

    const check = (status: 'on_duty' | 'off_shift' | 'tired' | 'promotable' | 'flagged', m: StaffFilterable) => {
      const f = createEmptyStaffFilter();
      f.statuses.add(status);
      return matchesStaffFilter(m, f);
    };

    expect(check('on_duty', onDuty)).toBe(true);
    expect(check('on_duty', offShift)).toBe(false);
    expect(check('on_duty', suspended)).toBe(false);

    expect(check('off_shift', offShift)).toBe(true);
    expect(check('off_shift', suspended)).toBe(true);
    expect(check('off_shift', onDuty)).toBe(false);

    expect(check('tired', tired)).toBe(true);
    expect(check('tired', onDuty)).toBe(false);

    expect(check('promotable', promotable)).toBe(true);
    expect(check('promotable', onDuty)).toBe(false);

    expect(check('flagged', disciplined)).toBe(true);
    expect(check('flagged', shadowing)).toBe(true);
    expect(check('flagged', suspended)).toBe(true);
    expect(check('flagged', onDuty)).toBe(false);
  });

  it('auto-sorts staff highest position first, breaks ties alphabetically, and stays pure', () => {
    const input = [
      { id: '1', roleBadge: 'ATT' as const, fullName: 'Zoe Reyes' },
      { id: '2', roleBadge: 'BAR' as const, fullName: 'Mia Vega' },
      { id: '3', roleBadge: 'LEAD' as const, fullName: 'Morgan Vance' },
      { id: '4', roleBadge: 'BENCH' as const, fullName: 'Drew Chen' },
      { id: '5', roleBadge: 'T1' as const, fullName: 'Sam Patel' },
      { id: '6', roleBadge: 'T2' as const, fullName: 'Alex Lin' },
      { id: '7', roleBadge: 'T0' as const, fullName: 'Casey Diaz' },
      { id: '8', roleBadge: 'T0' as const, fullName: 'Avery Brooks' },
      { id: '9', roleBadge: 'CAGE' as const, fullName: 'Jordan Sato' },
      { id: '10', roleBadge: 'HOST' as const, fullName: 'Riley Kim' },
    ];
    const snapshot = input.map((m) => m.id);
    const sorted = sortStaffByPosition(input);

    expect(sorted.map((m) => m.roleBadge)).toEqual([
      'BENCH',
      'LEAD',
      'T2',
      'T1',
      'T0',
      'T0',
      'CAGE',
      'HOST',
      'BAR',
      'ATT',
    ]);
    // Tie-break alphabetically by fullName
    expect(sorted[4].fullName).toBe('Avery Brooks');
    expect(sorted[5].fullName).toBe('Casey Diaz');
    // Original array not mutated
    expect(input.map((m) => m.id)).toEqual(snapshot);
  });
});
