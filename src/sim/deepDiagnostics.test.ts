import { describe, expect, it } from 'vitest';
import { SAVE_KEY, SAVE_VERSION, loadWorld } from './storage';
import type { SaveStorage } from './storage';
import {
  DEEP_FAULT_CATALOG,
  DEEP_FAULT_IDS,
  completeDeepDiagnosticCase,
  createDefaultWorld,
  debugToggleRevealHiddenCause,
  isRoutineSimpleFault,
  runDeepDiagnosticAction,
  spawnDeepDiagnosticCase,
  tickRepeatCalls,
  triggerPendingRepeatCallNow,
} from './world';

function createMemoryStorage(initial?: Record<string, string>): SaveStorage {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}

describe('Task 39: Deep Multi-Step Diagnostic Engine (v2) & Real-World Fault Catalog', () => {
  it('defines 9 real-world fault clusters with >= 3 root causes and valid 4-stage actions', () => {
    expect(DEEP_FAULT_IDS).toHaveLength(9);
    for (const symptomId of DEEP_FAULT_IDS) {
      const cluster = DEEP_FAULT_CATALOG[symptomId];
      expect(cluster.rootCauses.length).toBeGreaterThanOrEqual(3);
      expect(cluster.actions.some((a) => a.stage === 'triage')).toBe(true);
      expect(cluster.actions.some((a) => a.stage === 'isolate')).toBe(true);
      expect(cluster.actions.some((a) => a.stage === 'repair')).toBe(true);
      expect(cluster.actions.some((a) => a.stage === 'verify')).toBe(true);
    }
    expect(DEEP_FAULT_CATALOG.REEL_TILT_DEEP.cabinetTypes).toEqual(['reel']);
    expect(isRoutineSimpleFault('TITO_PAPER_OUT')).toBe(true);
    expect(isRoutineSimpleFault('PSU_FAULT')).toBe(false);
  });

  it('produces false negative on cold DC check for intermittent PSU ripple and fires REPEAT CALL when soak skipped', () => {
    const state = createDefaultWorld();
    state.partsInventory.POWER_SUPPLY.good = 3;
    const id = spawnDeepDiagnosticCase(state, 'BUS_LINK_DOWN', {
      machineId: 'cab-3',
      rootCauseId: 'psu_swollen_caps_ripple',
      forceIntermittent: true,
    })!;
    expect(id).toBe('cab-3');

    // Static check misses intermittent ripple
    const coldCheck = runDeepDiagnosticAction(state, id, 'bus_iso_dc_static', () => 0.99);
    expect(coldCheck.status).toBe('false_negative');
    expect(coldCheck.diagnosticCase!.remainingSuspectIds).toContain('psu_swollen_caps_ripple');

    // Load / AC Ripple test catches it!
    const rippleCheck = runDeepDiagnosticAction(state, id, 'bus_iso_ripple', () => 0.99);
    expect(rippleCheck.status).toBe('confirmed');
    expect(rippleCheck.diagnosticCase!.remainingSuspectIds).toEqual(['psu_swollen_caps_ripple']);

    // Repair PSU but skip burn-in soak -> schedules REPEAT CALL
    const rep = runDeepDiagnosticAction(state, id, 'bus_rep_psu', () => 0.99);
    expect(rep.status).toBe('repaired');
    const done = completeDeepDiagnosticCase(state, id, () => 0.5);
    expect(done.ok).toBe(true);
    expect(done.scheduledRepeat).toBe(true);

    const m = state.machines.find((c) => c.id === id)!;
    expect(m.pendingRepeatCall).toBeDefined();
    expect(triggerPendingRepeatCallNow(state, id)).toBe(1);
    const afterRepeat = state.machines.find((c) => c.id === id)!;
    expect(afterRepeat.diagnosticCase?.isRepeatCall).toBe(true);
    expect(afterRepeat.diagnosticCase?.repeatCount).toBe(1);
    expect(tickRepeatCalls(state)).toBe(0);
  });

  it('half-splits accurately on REEL_TILT_DEEP A/B cross-swap and BUS_LINK_DOWN disconnect', () => {
    // Branch A: fault follows reel (optic/stepper)
    const s1 = createDefaultWorld();
    const r1 = spawnDeepDiagnosticCase(s1, 'REEL_TILT_DEEP', {
      machineId: 'cab-1',
      rootCauseId: 'dirty_flooded_reel_optic',
    })!;
    const swapFollow = runDeepDiagnosticAction(s1, r1, 'reel_iso_ab_swap', () => 0.99);
    expect(swapFollow.diagnosticCase!.remainingSuspectIds).toEqual([
      'dirty_flooded_reel_optic',
      'bad_stepper_reel_assy',
    ]);

    // Branch B: fault stays in slot 1 (connector/harness)
    const r2 = spawnDeepDiagnosticCase(s1, 'REEL_TILT_DEEP', {
      machineId: 'cab-2',
      rootCauseId: 'upstream_harness_board',
    })!;
    const swapStay = runDeepDiagnosticAction(s1, r2, 'reel_iso_ab_swap', () => 0.99);
    expect(swapStay.diagnosticCase!.remainingSuspectIds).toEqual([
      'unplugged_reel_connector',
      'upstream_harness_board',
    ]);

    // Netplex bus disconnect half-split
    const b1 = spawnDeepDiagnosticCase(s1, 'BUS_LINK_DOWN', {
      machineId: 'cab-3',
      rootCauseId: 'shorted_bv_bus',
    })!;
    const disc = runDeepDiagnosticAction(s1, b1, 'bus_iso_disconnect', () => 0.99);
    expect(disc.diagnosticCase!.remainingSuspectIds).toEqual([
      'shorted_bv_bus',
      'shorted_printer_bus',
    ]);
  });

  it('penalizes turning reset key on disputedJackpot and rewards holding for Gaming', () => {
    // Trap branch: turning reset key spoils evidence -> major Gaming fine & rep hit
    const sTrap = createDefaultWorld();
    sTrap.cash = 20_000;
    const cashBefore = sTrap.cash;
    const repBefore = sTrap.reputation;
    const trapId = spawnDeepDiagnosticCase(sTrap, 'REEL_TILT_DEEP', {
      machineId: 'cab-1',
      rootCauseId: 'unplugged_reel_connector',
      forceDisputedJackpot: true,
    })!;
    const trapRes = runDeepDiagnosticAction(sTrap, trapId, 'reel_reset_key');
    expect(trapRes.status).toBe('disputed_violation');
    expect(sTrap.cash).toBeLessThan(cashBefore);
    expect(sTrap.reputation).toBeLessThan(repBefore);

    // Hold branch: holding with Gaming ON_SITE awards goodwill mood boost
    const sHold = createDefaultWorld();
    sHold.gamingMood = 60;
    sHold.inspector.status = 'ON_SITE';
    sHold.inspector.onSiteRemainingSec = 30;
    const holdId = spawnDeepDiagnosticCase(sHold, 'REEL_TILT_DEEP', {
      machineId: 'cab-1',
      rootCauseId: 'unplugged_reel_connector',
      forceDisputedJackpot: true,
    })!;
    const holdRes = runDeepDiagnosticAction(sHold, holdId, 'reel_hold_gaming');
    expect(holdRes.status).toBe('held_gaming');
    expect(sHold.gamingMood).toBeGreaterThan(60);
    expect(sHold.machines[0].diagnosticCase?.gamingClearedDispute).toBe(true);
    expect(debugToggleRevealHiddenCause(sHold)).toBe(true);
  });

  it('hydrates legacy saves without diagnosticCase cleanly', () => {
    const legacy = createDefaultWorld();
    delete legacy.machines[0].diagnosticCase;
    delete legacy.machines[0].pendingRepeatCall;
    const store = createMemoryStorage({
      [SAVE_KEY]: JSON.stringify({ version: SAVE_VERSION, savedAt: Date.now(), state: legacy }),
    });
    const loaded = loadWorld(store);
    expect(loaded).not.toBeNull();
    expect(loaded!.machines[0].diagnosticCase).toBeUndefined();
  });
});
