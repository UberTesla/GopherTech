import { describe, expect, it } from 'vitest';
import { triggerFault } from './machine';
import { appendMealEntry, getMealInkClass, getStaffInitials } from './meal';
import {
  PROMOTION_TUNING,
  getPromotionEligibility,
  getStaffFullName,
  getStaffRoleBadge,
  promoteStaff,
} from './progression';
import { SAVE_KEY, SAVE_VERSION, loadWorld } from './storage';
import type { SaveStorage } from './storage';
import { ROLE_DEFAULTS } from './techHelpers';
import { createDefaultWorld, hireTech } from './world';

function createMemoryStorage(): SaveStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}

describe('tech hierarchy, promote from within, full names, and MEAL ink', () => {
  it('computes initials from firstName/lastName or legacy single names and avoids duplicates on hire', () => {
    expect(getStaffInitials({ name: 'Ignored', firstName: 'Jane', lastName: 'Doe', role: 'green_tech' })).toBe('JD');
    expect(getStaffInitials({ name: 'Legacy Name', role: 'lead_tech' })).toBe('LN');
    expect(getStaffInitials({ name: 'Alex', role: 'green_tech' })).toBe('AL');
    expect(getStaffInitials('Sam', 'attendant')).toBe('SA');
    expect(getStaffInitials('Inspector', 'inspector')).toBe('GB');

    const state = createDefaultWorld();
    state.cash = 10000;
    const h1 = hireTech(state, 'Casey', 'green_tech')!;
    const h2 = hireTech(state, 'Casey', 'green_tech')!;
    expect(h1.firstName).toBe('Casey');
    expect(h1.lastName).toBeTruthy();
    expect(getStaffFullName(h1)).toContain('Casey ');
    expect(getStaffInitials(h1)).not.toBe(getStaffInitials(h2));
  });

  it('blocks premature promotions with clear missing-gate reasons and promotes full ladder with loyalty discount', () => {
    const state = createDefaultWorld();
    const att = state.techs.find((t) => t.role === 'attendant')!;
    const fullName = getStaffFullName(att);
    const initials = getStaffInitials(att);

    // ATT -> T0 blocked until 3 service calls
    expect(getPromotionEligibility(att).eligible).toBe(false);
    expect(getPromotionEligibility(att).reason).toContain('3');
    expect(promoteStaff(state, att.id)).toBe(false);

    att.serviceCallsCompleted = PROMOTION_TUNING.attendantCallsForTech0;
    expect(promoteStaff(state, att.id)).toBe(true);
    expect(att.role).toBe('green_tech');
    expect(att.techTier).toBe('0');
    expect(getStaffRoleBadge(att)).toBe('T0');
    expect(att.promotedFromWithin).toBe(true);
    expect(att.wagePerHour).toBeLessThan(ROLE_DEFAULTS.green_tech.wagePerHour);
    expect(getStaffFullName(att)).toBe(fullName);
    expect(getStaffInitials(att)).toBe(initials);
    expect(att.knownFaults.TITO_PAPER_OUT).toBe(100);

    // T0 -> T1 blocked until 2 mastered faults (already has 3 from attendant history -> eligible)
    expect(getPromotionEligibility(att).nextLabel).toBe('Tech I');
    expect(promoteStaff(state, att.id)).toBe(true);
    expect(att.techTier).toBe('I');
    expect(getStaffRoleBadge(att)).toBe('T1');
    expect(att.wagePerHour).toBeLessThan(PROMOTION_TUNING.tierWages.I);

    // T1 -> T2 blocked until 5 mastered faults
    expect(getPromotionEligibility(att).eligible).toBe(false);
    att.knownFaults.DOOR_OPEN_TILT = 100;
    att.knownFaults.TOUCH_DRIFT = 100;
    att.partBreakCount = 0;
    expect(promoteStaff(state, att.id)).toBe(true);
    expect(att.techTier).toBe('II');
    expect(getStaffRoleBadge(att)).toBe('T2');
    expect(att.wagePerHour).toBeLessThan(PROMOTION_TUNING.tierWages.II);

    // T2 -> Lead Tech branch choice
    expect(getPromotionEligibility(att).requiresBranchChoice).toBe(true);
    expect(getPromotionEligibility(att).leadEligible).toBe(false);
    att.knownFaults.BUTTON_STUCK = 100;
    att.knownFaults.PSU_FAULT = 100;
    expect(promoteStaff(state, att.id, 'lead')).toBe(true);
    expect(att.role).toBe('lead_tech');
    expect(getStaffRoleBadge(att)).toBe('LEAD');
    expect(att.wagePerHour).toBeLessThan(ROLE_DEFAULTS.lead_tech.wagePerHour);
    expect(att.knownFaults.PSU_FAULT).toBe(100);

    // T2 -> Bench Tech branch choice on a separate tech
    const green = state.techs.find((t) => t.id === 'tech-2')!;
    green.techTier = 'II';
    green.knownFaults.BUTTON_STUCK = 100;
    green.knownFaults.BILL_VAL_FAIL = 100;
    green.knownFaults.TOUCH_DEAD = 100;
    expect(getPromotionEligibility(green).benchEligible).toBe(true);
    expect(promoteStaff(state, green.id, 'bench')).toBe(true);
    expect(green.role).toBe('bench_tech');
    expect(getStaffRoleBadge(green)).toBe('BENCH');
    expect(green.wagePerHour).toBeLessThan(ROLE_DEFAULTS.bench_tech.wagePerHour);
    expect(ROLE_DEFAULTS.bench_tech.wagePerHour).toBeGreaterThan(ROLE_DEFAULTS.lead_tech.wagePerHour);
    expect(green.wagePerHour).toBeGreaterThan(att.wagePerHour);
  });

  it('migrates legacy saves missing techTier and records authorRole for MEAL ink classes', () => {
    const store = createMemoryStorage();
    const legacy = createDefaultWorld();
    const green = legacy.techs.find((t) => t.role === 'green_tech')!;
    delete green.techTier;
    green.knownFaults = { DOOR_OPEN_TILT: 100, TITO_JAM: 100, BUTTON_STUCK: 100 };
    const extBench = { ...legacy.techs[0], id: 'bench-ext', name: 'Pat Ward', role: 'bench_tech' as const, wagePerHour: 28, promotedFromWithin: false };
    const loyBench = { ...legacy.techs[0], id: 'bench-loy', name: 'Kim Sato', role: 'bench_tech' as const, wagePerHour: 24, promotedFromWithin: true };
    legacy.techs.push(extBench, loyBench);
    store.data.set(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: legacy }));

    const loaded = loadWorld(store)!;
    const migratedGreen = loaded.techs.find((t) => t.id === green.id)!;
    expect(migratedGreen.techTier).toBe('I');
    expect(loaded.techs.find((t) => t.id === 'bench-ext')!.wagePerHour).toBe(ROLE_DEFAULTS.bench_tech.wagePerHour);
    expect(loaded.techs.find((t) => t.id === 'bench-loy')!.wagePerHour).toBe(
      Math.round(ROLE_DEFAULTS.bench_tech.wagePerHour * PROMOTION_TUNING.loyaltyWageDiscount),
    );

    const cab = triggerFault(loaded.machines[0], 'TITO_JAM');
    appendMealEntry(cab, { timestampSec: 1, initials: 'MR', role: 'attendant', reason: 'JAM_CLEAR' });
    appendMealEntry(cab, { timestampSec: 2, initials: 'AL', role: 'green_tech', reason: 'DIAG' });
    appendMealEntry(cab, { timestampSec: 3, initials: 'GB', role: 'inspector', reason: 'SEAL_BREAK' });

    expect(cab.mealLog[0].authorRole).toBe('attendant');
    expect(getMealInkClass(cab.mealLog[0])).toBe('meal-ink-attendant');
    expect(cab.mealLog[1].authorRole).toBe('green_tech');
    expect(getMealInkClass(cab.mealLog[1])).toBe('meal-ink-tech');
    expect(cab.mealLog[2].authorRole).toBe('inspector');
    expect(getMealInkClass(cab.mealLog[2])).toBe('meal-ink-gaming');
  });
});
