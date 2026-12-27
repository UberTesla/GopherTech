import { describe, expect, it } from 'vitest';
import { assignPatron, setAwaitingInspector, startDiagnosis, triggerFault } from './machine';
import { spawnPatronToIdleMachine, tickPatrons } from './patron';
import { SAVE_KEY, SAVE_VERSION, loadWorld, saveWorld } from './storage';
import type { SaveStorage } from './storage';
import {
  applyGamingFine,
  cancelPendingOos,
  countPendingCoinTests,
  createDefaultWorld,
  forceGuestLeaveForDebug,
  getConfiguredPolicies,
  getPatronHappiness,
  isHardOosBlocker,
  kickGuestFromMachine,
  requestMachineAudit,
  requestMachineOos,
  setFloorPolicy,
  sweepCoinTests,
  sweepPendingOos,
  tickWorld,
} from './world';

function createMemoryStorage(): SaveStorage & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function seatGuest(state: ReturnType<typeof createDefaultWorld>, machineIndex: number, id: string) {
  const cab = state.machines[machineIndex];
  state.machines[machineIndex] = assignPatron(
    { ...cab, state: 'IDLE', activeFaultId: null, patronId: null },
    id,
  );
  const patron = {
    id,
    x: cab.pos.x,
    y: cab.pos.y + 1,
    state: 'PLAYING' as const,
    targetMachineId: cab.id,
    path: [],
    patience: 60,
    sessionRemainingSec: 40,
    tier: 'gold' as const,
    happiness: 82,
    isTracked: false,
    trackedCoinIn: 0,
    trackedNetWin: 0,
  };
  state.patrons.push(patron);
  return patron;
}

describe('Task 49: Graceful vs. Immediate OOS (Pending OOS on Guest Leave)', () => {
  it('queues pendingOos on an occupied cabinet without disturbing the seated guest', () => {
    const state = createDefaultWorld();
    const guest = seatGuest(state, 0, 'p-seated-1');
    const cabId = state.machines[0].id;
    const cashBefore = state.cash;
    const moodBefore = getPatronHappiness(guest);

    const res = requestMachineOos(state, cabId, {
      mode: 'graceful',
      reason: 'manual',
      requestedBy: 'player',
    });

    expect(res.outcome).toBe('queued');
    expect(res.wasGraceful).toBe(true);
    expect(res.forcedByBlocker).toBe(false);
    expect(state.machines[0].state).toBe('IN_USE');
    expect(state.machines[0].patronId).toBe(guest.id);
    expect(state.machines[0].pendingOos).toBeDefined();
    expect(state.machines[0].pendingOos?.reason).toBe('manual');
    expect(guest.state).toBe('PLAYING');
    expect(getPatronHappiness(guest)).toBe(moodBefore);
    expect(state.cash).toBe(cashBefore);
  });

  it('transitions straight to OUT_OF_SERVICE on unoccupied cabinets even in graceful mode', () => {
    const state = createDefaultWorld();
    const cab = { ...state.machines[0], state: 'IDLE' as const, patronId: null, activeFaultId: null };
    state.machines[0] = cab;

    const res = requestMachineOos(state, cab.id, { mode: 'graceful', reason: 'manual' });
    expect(res.outcome).toBe('oos_now');
    expect(res.forcedByBlocker).toBe(false);
    expect(res.wasGraceful).toBe(false);
    expect(state.machines[0].state).toBe('OUT_OF_SERVICE');
    expect(state.machines[0].pendingOos).toBeUndefined();

    const dup = requestMachineOos(state, cab.id, { mode: 'immediate' });
    expect(dup.outcome).toBe('already_oos');
  });

  it('blocks incoming seat selection, arrival seating, and kick re-seating onto pendingOos cabinets', () => {
    const state = createDefaultWorld();
    // Make only cab-0 and cab-1 idle; put pendingOos on cab-0
    for (let i = 0; i < state.machines.length; i += 1) {
      state.machines[i] = {
        ...state.machines[i],
        state: i <= 1 ? 'IDLE' : 'POWERED_OFF',
        patronId: null,
        activeFaultId: null,
      };
    }
    state.machines[0].pendingOos = {
      requestedAtSec: state.elapsedSec,
      reason: 'manual',
      requestedBy: 'player',
    };

    // spawnPatronToIdleMachine skips cab-0
    const walkedIn = spawnPatronToIdleMachine(state, 'p-new', () => 0);
    expect(walkedIn).not.toBeNull();
    expect(walkedIn?.targetMachineId).toBe(state.machines[1].id);

    // Arrival onto a cabinet that acquired pendingOos mid-walk sends guest leaving
    const lateWalker = {
      id: 'p-late',
      x: state.machines[0].pos.x,
      y: state.machines[0].pos.y + 1,
      state: 'WALKING_TO_CABINET' as const,
      targetMachineId: state.machines[0].id,
      path: [],
      patience: 60,
      sessionRemainingSec: 50,
      tier: 'silver' as const,
      happiness: 80,
    };
    state.patrons.push(lateWalker);
    tickPatrons(state, 1);
    expect(lateWalker.state).toBe('LEAVING');
    expect(state.machines[0].patronId).toBeNull();

    // kickGuestFromMachine re-seat skips pendingOos cab-0
    state.machines[0].pendingOos = {
      requestedAtSec: state.elapsedSec,
      reason: 'manual',
      requestedBy: 'player',
    };
    state.machines[2] = { ...state.machines[2], state: 'IDLE', patronId: null };
    const kicked = seatGuest(state, 1, 'p-kick');
    kickGuestFromMachine(state, state.machines[1].id, 'manual');
    expect(kicked.targetMachineId).not.toBe(state.machines[0].id);
  });

  it('promotes directly to OUT_OF_SERVICE on guest cash-out and debug leave without seat stealing', () => {
    const state = createDefaultWorld();
    const g1 = seatGuest(state, 0, 'p-out-1');
    g1.sessionRemainingSec = 0.5;
    requestMachineOos(state, state.machines[0].id, { mode: 'graceful', reason: 'manual' });

    // Waiting guest trying to arrive at same tick must NOT steal the seat
    const waiting = {
      id: 'p-wait',
      x: state.machines[0].pos.x,
      y: state.machines[0].pos.y + 1,
      state: 'WALKING_TO_CABINET' as const,
      targetMachineId: state.machines[0].id,
      path: [],
      patience: 60,
      sessionRemainingSec: 50,
      tier: 'bronze' as const,
      happiness: 75,
    };
    state.patrons.push(waiting);

    tickPatrons(state, 1);
    expect(state.machines[0].state).toBe('OUT_OF_SERVICE');
    expect(state.machines[0].pendingOos).toBeUndefined();
    expect(g1.state).toBe('LEAVING');
    expect(waiting.state).toBe('LEAVING');

    // Also verify forceGuestLeaveForDebug promotes pendingOos immediately
    seatGuest(state, 1, 'p-dbg-leave');
    requestMachineOos(state, state.machines[1].id, { mode: 'graceful', reason: 'manual' });
    const forced = forceGuestLeaveForDebug(state, state.machines[1].id);
    expect(forced?.promotedToOos).toBe(true);
    expect(state.machines[1].state).toBe('OUT_OF_SERVICE');
    expect(state.machines[1].pendingOos).toBeUndefined();
  });

  it('starts followUp audit_only and remediate tasks automatically on guest departure', () => {
    const state = createDefaultWorld();

    // Spot audit via followUp
    const g1 = seatGuest(state, 0, 'p-aud-1');
    g1.sessionRemainingSec = 0.5;
    const req1 = requestMachineAudit(state, state.machines[0].id, 'audit_only', {
      deferUntilGuestLeaves: true,
    });
    expect(req1.ok).toBe(true);
    expect(req1.pendingOos).toBe(true);
    expect(state.machines[0].pendingOos?.followUp).toBe('audit_only');
    expect(state.machines[0].pendingAudit).toBeUndefined();

    tickPatrons(state, 1);
    expect(state.machines[0].state).toBe('OUT_OF_SERVICE');
    expect(state.machines[0].pendingOos).toBeUndefined();
    expect(state.machines[0].pendingAudit?.mode).toBe('audit_only');

    // Remediate via direct requestMachineOos followUp
    const g2 = seatGuest(state, 1, 'p-aud-2');
    g2.sessionRemainingSec = 0.5;
    const req2 = requestMachineOos(state, state.machines[1].id, {
      mode: 'graceful',
      reason: 'audit',
      followUp: 'remediate',
    });
    expect(req2.outcome).toBe('queued');
    tickPatrons(state, 1);
    expect(state.machines[1].state).toBe('OUT_OF_SERVICE');
    expect(state.machines[1].pendingAudit?.mode).toBe('remediate');
  });

  it('supports cancelPendingOos and immediate override (preserving autoCompOnKick)', () => {
    const state = createDefaultWorld();
    setFloorPolicy(state, 'autoCompOnKick', 'all');
    const g1 = seatGuest(state, 0, 'p-cancel');
    requestMachineOos(state, state.machines[0].id, { mode: 'graceful', reason: 'manual' });
    expect(cancelPendingOos(state, state.machines[0].id)).toBe(true);
    expect(cancelPendingOos(state, state.machines[0].id)).toBe(false);
    expect(state.machines[0].pendingOos).toBeUndefined();
    expect(state.machines[0].state).toBe('IN_USE');
    expect(g1.state).toBe('PLAYING');

    // Immediate override while pending ejects guest with mood drop + autoCompOnKick
    const g2 = seatGuest(state, 1, 'p-force');
    const cashBefore = state.cash;
    const moodBefore = getPatronHappiness(g2);
    requestMachineOos(state, state.machines[1].id, { mode: 'graceful', reason: 'manual' });
    const forced = requestMachineOos(state, state.machines[1].id, { mode: 'immediate', reason: 'manual' });
    expect(forced.outcome).toBe('oos_now');
    expect(forced.forcedByBlocker).toBe(false);
    expect(state.machines[1].state).toBe('OUT_OF_SERVICE');
    expect(state.machines[1].pendingOos).toBeUndefined();
    expect(state.cash).toBeLessThan(cashBefore); // autoCompOnKick fired
    expect(getPatronHappiness(g2)).not.toBe(moodBefore); // kick mood drop applied
  });

  it('forces immediate OOS on hard blockers and preempts existing pendingOos during sweep/tick', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;

    // AWAITING_INSPECTOR forces immediate
    seatGuest(state, 0, 'p-seal');
    state.machines[0] = setAwaitingInspector(
      startDiagnosis(triggerFault(state.machines[0], 'RAM_CLEAR_TILT'), lead.id),
    );
    expect(isHardOosBlocker(state.machines[0])).toBe(true);
    const sealRes = requestMachineOos(state, state.machines[0].id, { mode: 'graceful' });
    expect(sealRes.outcome).toBe('oos_now');
    expect(sealRes.forcedByBlocker).toBe(true);
    expect(state.machines[0].state).toBe('OUT_OF_SERVICE');

    // disputedJackpot forces immediate
    seatGuest(state, 1, 'p-disp');
    state.machines[1].diagnosticCase = {
      symptomId: 'REEL_TILT_DEEP',
      hiddenRootCauseId: 'rc-1',
      stage: 'triage',
      remainingSuspectIds: ['rc-1'],
      clues: [],
      stepsTaken: [],
      intermittent: false,
      disputedJackpot: true,
      soaked: false,
      isRepeatCall: false,
      repeatCount: 0,
      startedAtSec: 0,
    };
    const dispRes = requestMachineOos(state, state.machines[1].id, { mode: 'graceful' });
    expect(dispRes.outcome).toBe('oos_now');
    expect(dispRes.forcedByBlocker).toBe(true);

    // oosReason === 'fine' is a hard blocker
    applyGamingFine(state, 'major', 'Tampered seal', state.machines[2].id);
    expect(isHardOosBlocker(state.machines[2])).toBe(true);

    // Existing pendingOos gets preempted when a fault triggers during tickWorld / sweepPendingOos
    seatGuest(state, 3, 'p-preempt');
    requestMachineOos(state, state.machines[3].id, { mode: 'graceful', reason: 'manual' });
    expect(state.machines[3].pendingOos).toBeDefined();
    state.machines[3] = {
      ...triggerFault(state.machines[3], 'BILL_VAL_JAM'),
      pendingOos: state.machines[3].pendingOos,
    };
    sweepPendingOos(state);
    expect(state.machines[3].pendingOos).toBeUndefined();
    tickWorld(state, 0.1, () => 0.99);
    expect(state.machines[3].pendingOos).toBeUndefined();
  });

  it('excludes pendingOos cabinets from coin-test counts and sweepCoinTests', () => {
    const state = createDefaultWorld();
    setFloorPolicy(state, 'batchCoinTest', true);

    state.machines[0] = {
      ...state.machines[0],
      state: 'IDLE',
      activeFaultId: null,
      needsCoinTest: true,
      coinTestQueued: false,
      pendingOos: {
        requestedAtSec: state.elapsedSec,
        reason: 'manual',
        requestedBy: 'player',
      },
    };
    state.machines[1] = {
      ...state.machines[1],
      state: 'IDLE',
      activeFaultId: null,
      needsCoinTest: true,
      coinTestQueued: false,
    };

    expect(countPendingCoinTests(state)).toBe(1);
    expect(sweepCoinTests(state)).toBe(1);
    expect(state.machines[0].coinTestQueued).toBe(false);
    expect(state.machines[1].coinTestQueued).toBe(true);
  });

  it('hydrates legacy saves missing pendingOos and preferGracefulOos safely', () => {
    const store = createMemoryStorage();
    const state = createDefaultWorld();
    saveWorld(state, store);

    const parsed = JSON.parse(store.map.get(SAVE_KEY)!) as {
      version: number;
      savedAt: number;
      state: Record<string, unknown>;
    };
    expect(parsed.version).toBe(SAVE_VERSION);

    // Strip pendingOos from machines and preferGracefulOos from policies
    const machines = (parsed.state.machines as Record<string, unknown>[]).map((m) => {
      const copy = { ...m };
      delete copy.pendingOos;
      return copy;
    });
    const policies = { ...(parsed.state.policies as Record<string, unknown> | undefined) };
    delete policies.preferGracefulOos;
    parsed.state.machines = machines;
    parsed.state.policies = policies;
    store.setItem(SAVE_KEY, JSON.stringify(parsed));

    const loaded = loadWorld(store);
    expect(loaded).not.toBeNull();
    expect(loaded!.machines[0].pendingOos).toBeUndefined();
    expect(getConfiguredPolicies(loaded!).preferGracefulOos).toBe(true);
  });
});
