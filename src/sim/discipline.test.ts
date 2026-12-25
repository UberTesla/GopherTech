import { describe, expect, it } from 'vitest';
import { appendMealEntry, getStaffInitials } from './meal';
import {
  DISCIPLINE_LOG_TUNING,
  appendDisciplineEntry,
  clearDisciplineStep,
  completeInternalAudit,
  createDefaultWorld,
  debugIssueGamingFine,
  formatDottedInitials,
  getActiveTaskOrder,
  getEffectivePrioritySlotCap,
  getEffectiveTaskPriorities,
  getMaxPrioritySlots,
  getPolicyBandwidthSnapshot,
  hireTech,
  isTaskCategoryActiveWithinCap,
  issueDiscipline,
  reinstateStaff,
  setFloorPolicy,
  setTechTaskPriority,
  suspendStaff,
  toggleTechTaskPriority,
} from './world';

describe('Priority slot cap policy & enforcement', () => {
  it('defaults to 3 active slots, scales with prioritySlotCap, and trims gracefully when over bandwidth', () => {
    const state = createDefaultWorld();
    // Starter Lead Tech gives BW 2
    expect(getEffectivePrioritySlotCap(state)).toBe('base');
    expect(getMaxPrioritySlots(state)).toBe(3);

    const bench = hireTech(state, 'Sam Brooks', 'bench_tech')!;
    expect(bench).not.toBeNull();
    // Bench Tech starts with 3 active slots: BENCH_REPAIR, ORDERS, MALFUNCTIONS
    expect(getActiveTaskOrder(bench, getMaxPrioritySlots(state))).toEqual([
      'BENCH_REPAIR',
      'ORDERS',
      'MALFUNCTIONS',
    ]);

    // Blocked at default cap 3
    expect(toggleTechTaskPriority(state, bench.id, 'INSTALLS')).toBeNull();
    expect(setTechTaskPriority(state, bench.id, 'INSTALLS', 4)).toBe(false);

    // Expanding policy to 4 allows enabling INSTALLS (BW 1)
    setFloorPolicy(state, 'prioritySlotCap', 'expanded');
    expect(getEffectivePrioritySlotCap(state)).toBe('expanded');
    expect(getMaxPrioritySlots(state)).toBe(4);
    expect(toggleTechTaskPriority(state, bench.id, 'INSTALLS')).toBe(4);
    expect(getEffectiveTaskPriorities(bench).INSTALLS).toBe(4);
    expect(isTaskCategoryActiveWithinCap(state, bench, 'INSTALLS')).toBe(true);

    // Full mode allows 6 slots (BW 2)
    setFloorPolicy(state, 'prioritySlotCap', 'full');
    expect(getMaxPrioritySlots(state)).toBe(6);

    // Consume all BW (Lead +2, Bench +2 = 4) with earlier-ordered policies so prioritySlotCap gets paused
    setFloorPolicy(state, 'zeroToleranceMeal', true); // BW 2
    setFloorPolicy(state, 'autoInternalAudit', true); // BW 2
    const snap = getPolicyBandwidthSnapshot(state);
    expect(snap.overBandwidth).toBe(true);
    expect(snap.pausedPolicies).toContain('prioritySlotCap');

    // Falls back safely to 3 while preserving saved #4 rank in taskPriorities
    expect(getMaxPrioritySlots(state)).toBe(3);
    expect(getEffectiveTaskPriorities(bench).INSTALLS).toBe(4);
    expect(getActiveTaskOrder(bench, getMaxPrioritySlots(state))).toEqual([
      'BENCH_REPAIR',
      'ORDERS',
      'MALFUNCTIONS',
    ]);
    expect(isTaskCategoryActiveWithinCap(state, bench, 'INSTALLS')).toBe(false);
  });
});

describe('Structured discipline log', () => {
  it('formats dotted initials from first/last names and legacy single names', () => {
    expect(formatDottedInitials({ name: 'Alex', firstName: 'Alex', lastName: 'Lin' })).toBe('A.L.');
    expect(formatDottedInitials({ name: 'Morgan Vance' })).toBe('M.V.');
    expect(formatDottedInitials({ name: 'Riley' })).toBe('R.I.');
  });

  it('logs rookie coaching, progressive escalations, clear step, suspend, and reinstate', () => {
    const state = createDefaultWorld();
    const rookie = state.techs.find((t) => t.role === 'green_tech')!;
    rookie.techTier = '0';

    // Tech 0 rookie protection logs coaching (levelAfter 0)
    expect(issueDiscipline(state, rookie.id, 'Rookie breakage', 'policy')).toBe(0);
    expect(state.disciplineLog).toHaveLength(1);
    expect(state.disciplineLog![0]).toMatchObject({
      staffId: rookie.id,
      initials: 'A.L.',
      action: 'coaching',
      issuedBy: 'policy',
      levelAfter: 0,
    });

    // Tech I escalates verbal -> written -> pip
    rookie.techTier = 'I';
    expect(issueDiscipline(state, rookie.id, 'Sloppy MEAL entry', 'policy')).toBe(1);
    expect(issueDiscipline(state, rookie.id, 'Skipped Coin Test', 'gaming')).toBe(2);
    expect(issueDiscipline(state, rookie.id, 'Repeat seal error', 'gaming')).toBe(3);

    const actions = state.disciplineLog!.map((e) => e.action);
    expect(actions).toEqual(['coaching', 'verbal', 'written', 'pip']);
    expect(state.disciplineLog![2].issuedBy).toBe('gaming');

    // Clear discipline step logs coaching
    expect(clearDisciplineStep(state, rookie.id)).toBe(2);
    expect(state.disciplineLog![4]).toMatchObject({
      action: 'coaching',
      issuedBy: 'manual',
      levelAfter: 2,
    });

    // Suspend & reinstate log cleanly
    expect(suspendStaff(state, rookie.id, 'Reviewing incident')).toBe(true);
    expect(reinstateStaff(state, rookie.id)).toBe(true);
    expect(state.disciplineLog!.slice(-2).map((e) => e.action)).toEqual(['suspend', 'reinstate']);
  });

  it('logs internal_audit coaching notes without issuing public Gaming fines', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const cab = state.machines[0];
    const cashBefore = state.cash;

    appendMealEntry(cab, {
      timestampSec: state.elapsedSec,
      initials: getStaffInitials(green),
      role: green.role,
      reason: 'DIAG',
      missedSignOff: true,
    });

    const result = completeInternalAudit(state, lead);
    expect(result.mealFixed).toBe(1);
    expect(state.cash).toBe(cashBefore);
    expect(cab.mealLog.some((e) => e.missedSignOff)).toBe(false);

    const auditEntry = state.disciplineLog!.find((e) => e.issuedBy === 'internal_audit');
    expect(auditEntry).toBeDefined();
    expect(auditEntry).toMatchObject({
      staffId: green.id,
      action: 'coaching',
      issuedBy: 'internal_audit',
    });
  });

  it('ring-buffers disciplineLog at maxEntries', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const overflow = 15;
    for (let i = 0; i < DISCIPLINE_LOG_TUNING.maxEntries + overflow; i += 1) {
      appendDisciplineEntry(state, {
        tech: lead,
        action: 'coaching',
        reason: `Entry ${i}`,
        issuedBy: 'manual',
      });
    }
    expect(state.disciplineLog).toHaveLength(DISCIPLINE_LOG_TUNING.maxEntries);
    expect(state.disciplineLog![0].reason).toBe(`Entry ${overflow}`);
    expect(state.disciplineLog![DISCIPLINE_LOG_TUNING.maxEntries - 1].reason).toBe(
      `Entry ${DISCIPLINE_LOG_TUNING.maxEntries + overflow - 1}`,
    );
  });

  it('issues debug Gaming fines and logs cash, rep, MEAL, activity, and discipline entries', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.techTier = 'I';
    const cab = state.machines[0];
    const cashBefore = state.cash;
    const repBefore = state.reputation;

    const res = debugIssueGamingFine(state, 'moderate', cab.id, green.id);
    expect(res.tier).toBe('moderate');
    expect(res.cashFine).toBeGreaterThan(0);
    expect(res.repHit).toBeGreaterThan(0);
    expect(state.cash).toBe(cashBefore - res.cashFine);
    expect(state.reputation).toBe(repBefore - res.repHit);

    expect(state.activityLog?.some((e) => e.action === 'GAMING FINE' && e.machineId === cab.id)).toBe(true);
    expect(cab.mealLog.some((e) => e.reason === 'GAMING_FINE')).toBe(true);
    expect(
      state.disciplineLog?.some(
        (e) => e.staffId === green.id && e.issuedBy === 'gaming' && e.action === 'verbal',
      ),
    ).toBe(true);
  });
});
