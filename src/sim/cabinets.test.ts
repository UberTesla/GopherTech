import { describe, expect, it } from 'vitest';
import { assignPatron, createMachine, tickMachine } from './machine';
import { getMealInkClass } from './meal';
import {
  CABINET_MODELS,
  completeCoinTest,
  completeHandPay,
  createDefaultWorld,
  debugRotateCabinet,
  debugSetEconomyBalance,
  debugSimulateVariance,
  debugToggleCoinTest,
  debugTriggerJackpot,
  findCabinetInteractionTile,
  getCabinetFrontTile,
  getCabinetHoldMetrics,
  getMachineAnalyticsSnapshot,
  moveMachine,
  placeTile,
  rotateCabinet,
  runCoinTest,
  setCabinetParHold,
  triggerJackpotLockup,
} from './world';

describe('Task 30: orientations, varieties, themes, par/hold & hand-pay jackpots', () => {
  it('computes front interaction tiles for N/S/E/W and enforces front-only access when blocked', () => {
    const state = createDefaultWorld();
    const pos = { x: 10, y: 6 };
    expect(getCabinetFrontTile(pos, 'N')).toEqual({ x: 10, y: 5 });
    expect(getCabinetFrontTile(pos, 'E')).toEqual({ x: 11, y: 6 });
    expect(getCabinetFrontTile(pos, 'S')).toEqual({ x: 10, y: 7 });
    expect(getCabinetFrontTile(pos, 'W')).toEqual({ x: 9, y: 6 });

    expect(findCabinetInteractionTile(state.grid, { x: 10, y: 10 }, { pos, facing: 'E' })).toEqual({ x: 11, y: 6 });

    // Block front tile (11, 6) -> returns null (no side/back access fallback)
    state.grid.tiles[6][11] = { x: 11, y: 6, type: 'parts_cage', walkable: false, entityId: null };
    expect(findCabinetInteractionTile(state.grid, { x: 10, y: 10 }, { pos, facing: 'E' })).toBeNull();
  });

  it('allows rotateCabinet only while pendingInstall (moving or installing)', () => {
    const state = createDefaultWorld();
    state.cash = 10_000;
    // Installed cabinet cannot be rotated
    expect(rotateCabinet(state, 'cab-1')).toBeNull();

    // Newly placed cabinet (pendingInstall) can be rotated
    expect(placeTile(state, 9, 6, 'cabinet', { facing: 'S' })).toBe(true);
    const placed = state.machines.find((m) => m.pos.x === 9 && m.pos.y === 6)!;
    expect(rotateCabinet(state, placed.id)).toBe('W');

    // Moving an existing cabinet sets pendingInstall, allowing rotation
    expect(moveMachine(state, 'cab-1', 10, 6)).toBe(true);
    expect(rotateCabinet(state, 'cab-1')).toBe('E');
  });

  it('allows moving a cabinet to its current spot to rotate and queue re-install', () => {
    const state = createDefaultWorld();
    const cab1 = state.machines.find((m) => m.id === 'cab-1')!;
    expect(moveMachine(state, 'cab-1', cab1.pos.x, cab1.pos.y, 'E')).toBe(true);
    const updated = state.machines.find((m) => m.id === 'cab-1')!;
    expect(updated.pos).toEqual(cab1.pos);
    expect(updated.facing).toBe('E');
    expect(updated.pendingInstall).toBe(true);
    expect(updated.coinTestReason).toBe('MOVE');
    expect(state.grid.tiles[cab1.pos.y][cab1.pos.x].entityId).toBe('cab-1');
  });

  it('assigns themed names by modelId while keeping short bank IDs for logs', () => {
    const state = createDefaultWorld();
    state.cash = 10_000;
    expect(placeTile(state, 0, 0, 'cabinet', { modelId: 'high_limit', facing: 'E' })).toBe(true);
    const placed = state.machines.find((m) => m.pos.x === 0 && m.pos.y === 0)!;
    expect(placed.modelId).toBe('high_limit');
    expect(placed.facing).toBe('E');
    expect(CABINET_MODELS.high_limit.themes).toContain(placed.themeName);
    expect(placed.id).toMatch(/^cab-\d+$/);

    const analytics = getMachineAnalyticsSnapshot(state);
    const row = analytics.rows.find((r) => r.id === placed.id)!;
    expect(row.themeName).toBe(placed.themeName);
    expect(row.modelId).toBe('high_limit');
  });

  it('tracks totalCoinIn/totalPayouts separately, triggers JACKPOT_LOCKUP, holds NEEDS_PAYOUT, and logs hand-pay ink by role', () => {
    const state = createDefaultWorld();
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;

    // Spin simulation tracks coinIn and payouts separately
    const cab = assignPatron(createMachine('cab-spin', 2, 2, { modelId: 'video' }), 'p-1');
    const steady = tickMachine(cab, 2.5, () => 0.99);
    expect(steady.coinInEarned).toBeGreaterThan(0);
    expect(steady.payoutDeducted).toBeGreaterThan(0);
    expect(steady.machine.totalCoinIn).toBeCloseTo(steady.coinInEarned!, 4);
    expect(steady.machine.totalPayouts).toBeCloseTo(steady.payoutDeducted!, 4);

    // Low roll triggers JACKPOT_LOCKUP above model threshold
    const jackpotSpin = tickMachine(steady.machine, 2.5, () => 0.0001);
    expect(jackpotSpin.machine.state).toBe('JACKPOT_LOCKUP');
    expect(jackpotSpin.jackpotHitAmount).toBeGreaterThanOrEqual(CABINET_MODELS.video.jackpotThreshold);

    // Low cash holds NEEDS_PAYOUT without going negative
    const cab1Idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.cash = 100;
    expect(triggerJackpotLockup(state, 'cab-1', 1500)).toBe(true);
    expect(state.machines[cab1Idx].state).toBe('JACKPOT_LOCKUP');
    expect(state.machines[cab1Idx].needsPayout).toBe(true);
    expect(completeHandPay(state, 'cab-1', attendant)).toBe(false);
    expect(state.cash).toBe(100);

    // Funded hand-pay deducts cash, clears lockup, and logs blue ink for attendant
    state.cash = 2500;
    expect(completeHandPay(state, 'cab-1', attendant)).toBe(true);
    expect(state.cash).toBe(1000);
    expect(state.machines[cab1Idx].state).toBe('IDLE');
    expect(state.machines[cab1Idx].totalPayouts).toBe(1500);
    const attMeal = state.machines[cab1Idx].mealLog.at(-1)!;
    expect(attMeal.reason).toBe('HAND_PAY');
    expect(getMealInkClass(attMeal)).toBe('meal-ink-attendant');
    expect(attMeal.note).toContain('CAB-1');

    // Tech hand-pay logs in red ink
    expect(triggerJackpotLockup(state, 'cab-1', 1200)).toBe(true);
    state.cash = 2000;
    expect(completeHandPay(state, 'cab-1', lead)).toBe(true);
    expect(getMealInkClass(state.machines[cab1Idx].mealLog.at(-1)!)).toBe('meal-ink-tech');
  });

  it('flags SECURE_SETTING coin test on parHoldPct change, updates theoWin, and signs off PAR X% -> Y% / COIN TEST OK', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const cab1Idx = state.machines.findIndex((m) => m.id === 'cab-1');
    const prevPar = state.machines[cab1Idx].parHoldPct!;
    state.machines[cab1Idx].totalCoinIn = 1000;
    state.machines[cab1Idx].totalPayouts = 900;

    const newPar = prevPar === 11 ? 8 : 11;
    expect(setCabinetParHold(state, 'cab-1', newPar)).toBe(true);
    expect(state.machines[cab1Idx].needsCoinTest).toBe(true);
    expect(state.machines[cab1Idx].coinTestReason).toBe('SECURE_SETTING');

    const hold = getCabinetHoldMetrics(state.machines[cab1Idx]);
    expect(hold.theoWin).toBeCloseTo(1000 * (newPar / 100), 4);
    expect(hold.actualWin).toBe(100);
    expect(hold.variancePct).toBeCloseTo(10 - newPar, 4);

    expect(runCoinTest(state, 'cab-1', lead.id)).toBe(true);
    expect(completeCoinTest(state, 'cab-1', lead, () => 0.99)).toBe(true);
    const meal = state.machines[cab1Idx].mealLog.at(-1)!;
    expect(meal.note).toBe(`PAR ${prevPar}% -> ${newPar}% / COIN TEST OK`);
    expect(getMealInkClass(meal)).toBe('meal-ink-tech');
  });

  it('supports Task 30 debug helpers', () => {
    const state = createDefaultWorld();
    expect(debugTriggerJackpot(state, 'cab-1')).toBe('cab-1');
    expect(state.machines.find((m) => m.id === 'cab-1')!.state).toBe('JACKPOT_LOCKUP');

    expect(debugSimulateVariance(state, 'cold', 'cab-2')).toBe('cab-2');
    const coldHold = getCabinetHoldMetrics(state.machines.find((m) => m.id === 'cab-2')!);
    expect(coldHold.variancePct).toBeCloseTo(-15, 2);

    expect(debugToggleCoinTest(state, 'cab-3')).toEqual({ id: 'cab-3', needsCoinTest: true });
    expect(debugToggleCoinTest(state, 'cab-3')).toEqual({ id: 'cab-3', needsCoinTest: false });

    const before = state.machines.find((m) => m.id === 'cab-1')!.facing ?? 'S';
    const rotated = debugRotateCabinet(state, 'cab-1');
    expect(rotated?.id).toBe('cab-1');
    expect(rotated?.facing).not.toBe(before);
  });

  it('converges spin payouts toward parHoldPct and scales with debugSetEconomyBalance', () => {
    let seed = 1337;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    const runSpins = (balance: number) => {
      let cab = assignPatron(createMachine('cab-ev', 2, 2, { modelId: 'video' }), 'p-1');
      let net = 0;
      let coinIn = 0;
      for (let i = 0; i < 4000; i += 1) {
        if (cab.state !== 'IN_USE') {
          cab = { ...cab, state: 'IN_USE', activeFaultId: null, patronId: 'p-1', pendingPayoutAmount: undefined };
        }
        const res = tickMachine(cab, 2.5, rng, 1, 1, balance);
        cab = res.machine;
        coinIn += res.coinInEarned ?? 0;
        net += res.revenueEarned;
        if (res.jackpotHitAmount) net -= res.jackpotHitAmount;
      }
      return { net, coinIn, holdPct: (net / coinIn) * 100 };
    };

    const state = createDefaultWorld();
    expect(debugSetEconomyBalance(state, 99)).toBe(2.5);
    expect(debugSetEconomyBalance(state, 0.1)).toBe(0.5);
    expect(debugSetEconomyBalance(state, 1.37)).toBe(1.25);

    const normal = runSpins(1.0);
    const rich = runSpins(2.0);
    expect(normal.net).toBeGreaterThan(0);
    expect(normal.holdPct).toBeGreaterThan(2);
    expect(rich.holdPct).toBeGreaterThan(normal.holdPct);
  });
});
