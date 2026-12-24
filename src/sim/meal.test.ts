import { describe, expect, it } from 'vitest';
import { createMachine, triggerFault } from './machine';
import { MEAL_TUNING, appendMealEntry, ensureMachineMealAndMetrics, getStaffInitials } from './meal';
import {
  completeManualDiagnosis,
  createDefaultWorld,
  getMachineAnalyticsSnapshot,
  restoreDonorMachine,
  swapPartFromDonor,
  tickWorld,
} from './world';

describe('MEAL access log, repeat-issue detection, and machine metrics', () => {
  it('derives initials, caps MEAL log at 25 entries, and hydrates legacy machines safely', () => {
    expect(getStaffInitials('John Doe')).toBe('JD');
    expect(getStaffInitials('Mia', 'attendant')).toBe('MI');
    expect(getStaffInitials('Inspector', 'inspector')).toBe('GB');
    expect(getStaffInitials('Player', 'player')).toBe('OP');

    const cab = createMachine('cab-1', 0, 0);
    for (let i = 0; i < 32; i += 1) {
      appendMealEntry(cab, {
        timestampSec: i,
        initials: 'AX',
        role: 'green_tech',
        reason: 'DIAG',
        note: `entry-${i}`,
      });
    }
    expect(cab.mealLog.length).toBe(MEAL_TUNING.maxLogEntries);
    expect(cab.mealLog[0].note).toBe('entry-7');
    expect(cab.mealLog[cab.mealLog.length - 1].note).toBe('entry-31');

    const legacy = { ...createMachine('cab-old', 1, 1), totalRevenue: 120 } as unknown as ReturnType<typeof createMachine>;
    delete (legacy as Partial<typeof legacy>).mealLog;
    delete (legacy as Partial<typeof legacy>).metrics;
    const hydrated = ensureMachineMealAndMetrics(legacy);
    expect(hydrated.mealLog).toEqual([]);
    expect(hydrated.metrics.totalRevenue).toBe(120);
    expect(hydrated.metrics.uptimeSec).toBe(0);
  });

  it('logs Swaptronics donor pull/swap/restore and attributes restore part cost', () => {
    const state = createDefaultWorld();
    const rng = () => 0.99;
    state.partsInventory.BUTTON_PACK = { good: 0, broken: 0 };

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'BUTTON_STUCK');
    tickWorld(state, 0.1, rng);

    expect(swapPartFromDonor(state, 'cab-1', 'cab-2')).toBe(true);
    const target = state.machines.find((m) => m.id === 'cab-1')!;
    const donor = state.machines.find((m) => m.id === 'cab-2')!;
    expect(target.mealLog.some((e) => e.reason === 'SWAP_IN')).toBe(true);
    expect(donor.mealLog.some((e) => e.reason === 'DONOR_PULL')).toBe(true);

    state.partsInventory.BUTTON_PACK.good = 1;
    expect(restoreDonorMachine(state, 'cab-2')).toBe(true);
    const restored = state.machines.find((m) => m.id === 'cab-2')!;
    expect(restored.mealLog.some((e) => e.reason === 'DONOR_RESTORE')).toBe(true);
    expect(restored.metrics.totalRepairCost).toBeGreaterThan(0);
  });

  it('flags recurring faults via Lead Tech, awards resolution bonus XP, and logs PLAYER_DIAG', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const rng = () => 0.05; // triggers root cause detection easily for lead_tech

    // Seed two prior DIAG entries for BUTTON_STUCK on cab-1
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    appendMealEntry(state.machines[cabIdx], { timestampSec: 1, initials: 'AX', role: 'green_tech', reason: 'DIAG', faultId: 'BUTTON_STUCK' });
    appendMealEntry(state.machines[cabIdx], { timestampSec: 2, initials: 'AX', role: 'green_tech', reason: 'DIAG', faultId: 'BUTTON_STUCK' });

    // Stump green tech first -> test manual PLAYER_DIAG entry
    state.techs = [green];
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'BUTTON_STUCK');
    for (let step = 0; step < 200; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (state.tickets.some((t) => t.machineId === 'cab-1' && t.needsEscalation)) break;
    }
    expect(completeManualDiagnosis(state, 'cab-1')).toBe(true);
    expect(state.machines.find((m) => m.id === 'cab-1')!.mealLog.some((e) => e.reason === 'PLAYER_DIAG')).toBe(true);

    // Lead tech enters cab-1 on repeat fault -> flags root cause
    const cab2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    appendMealEntry(state.machines[cab2Idx], { timestampSec: 1, initials: 'MO', role: 'lead_tech', reason: 'DIAG', faultId: 'BILL_VAL_FAIL' });
    appendMealEntry(state.machines[cab2Idx], { timestampSec: 2, initials: 'MO', role: 'lead_tech', reason: 'DIAG', faultId: 'BILL_VAL_FAIL' });
    state.machines[cab2Idx] = triggerFault(state.machines[cab2Idx], 'BILL_VAL_FAIL');
    state.techs = [lead];

    let sawRootCause = false;
    for (let step = 0; step < 150; step += 1) {
      tickWorld(state, 0.1, rng);
      for (const ev of state.events.splice(0)) {
        if (ev.text === 'ROOT CAUSE!') sawRootCause = true;
      }
      if (state.machines.find((m) => m.id === 'cab-2')!.metrics.rootCauseFlagged) break;
    }
    const flagged = state.machines.find((m) => m.id === 'cab-2')!;
    expect(sawRootCause).toBe(true);
    expect(flagged.metrics.rootCauseFlagged).toBe(true);
    expect(flagged.metrics.flaggedFaultId).toBe('BILL_VAL_FAIL');
    expect(flagged.metrics.downtimeSec).toBeGreaterThan(0);
    expect(flagged.metrics.faultCount).toBe(1);
  });

  it('computes floor analytics rows and summary accurately across healthy, flagged, and donor cabinets', () => {
    const state = createDefaultWorld();
    const cab1 = state.machines.find((m) => m.id === 'cab-1')!;
    const cab2 = state.machines.find((m) => m.id === 'cab-2')!;
    const cab3 = state.machines.find((m) => m.id === 'cab-3')!;

    // cab-1: 0s elapsed -> default 100% uptime
    // cab-2: 60s up, 40s down, net -$50, 3 faults, 2 MEAL entries (1 missed sign-off), flagged repeat
    cab2.metrics = {
      uptimeSec: 60,
      downtimeSec: 40,
      totalRevenue: 150,
      totalRepairCost: 200,
      faultCount: 3,
      rootCauseFlagged: true,
      flaggedFaultId: 'BILL_VAL_FAIL',
    };
    appendMealEntry(cab2, { timestampSec: 10, initials: 'AX', role: 'green_tech', reason: 'DIAG', faultId: 'BILL_VAL_FAIL', missedSignOff: true });
    appendMealEntry(cab2, { timestampSec: 20, initials: 'MO', role: 'lead_tech', reason: 'ROOT_CAUSE', faultId: 'BILL_VAL_FAIL' });

    // cab-3: parts donor
    cab3.state = 'PARTS_DONOR';
    cab3.metrics = { uptimeSec: 80, downtimeSec: 20, totalRevenue: 300, totalRepairCost: 50, faultCount: 1 };

    const analytics = getMachineAnalyticsSnapshot(state);
    expect(analytics.rows.length).toBe(state.machines.length);

    const r1 = analytics.rows.find((r) => r.id === cab1.id)!;
    expect(r1.uptimePct).toBe(100);
    expect(r1.netProfit).toBe(0);
    expect(r1.isDonor).toBe(false);

    const r2 = analytics.rows.find((r) => r.id === cab2.id)!;
    expect(r2.uptimePct).toBe(60);
    expect(r2.netProfit).toBe(-50);
    expect(r2.faultCount).toBe(3);
    expect(r2.mealEntries).toBe(2);
    expect(r2.missedSignOffs).toBe(1);
    expect(r2.rootCauseFlagged).toBe(true);
    expect(r2.flaggedFaultId).toBe('BILL_VAL_FAIL');

    const r3 = analytics.rows.find((r) => r.id === cab3.id)!;
    expect(r3.uptimePct).toBe(80);
    expect(r3.netProfit).toBe(250);
    expect(r3.isDonor).toBe(true);

    expect(analytics.summary.flaggedCount).toBe(1);
    expect(analytics.summary.donorCount).toBe(1);
    expect(analytics.summary.totalNetProfit).toBe(200);
    expect(analytics.summary.floorAvgUptimePct).toBe(
      Math.round((analytics.rows.reduce((sum, r) => sum + r.uptimePct, 0)) / analytics.rows.length),
    );
  });
});
