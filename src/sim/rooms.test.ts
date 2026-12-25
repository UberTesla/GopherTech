import { describe, expect, it } from 'vitest';
import {
  CASINO_ROOM_DEFS,
  ROOM_TUNING,
  assignTechToMachine,
  createDefaultWorld,
  getBreakRoomRecoveryMultiplier,
  getHandPayDurationMultiplier,
  getMainCagePayoutBuffer,
  getRelevantFaultsForRole,
  getRoomsSnapshot,
  hasRoom,
  hireTech,
  isRoomStaffed,
  runCoinTest,
  tickRoomEffects,
  tickSupportStaff,
  tickWorld,
  triggerJackpotLockup,
  unlockAllRooms,
  unlockRoom,
} from './world';
import { completeHandPay } from './cabinets';
import { getPatronHappiness } from './guests';
import { tickPatrons } from './patron';
import { createTech } from './techHelpers';
import { claimNextTicket } from './tech';

describe('Task 35: Casino Rooms & Support Staff', () => {
  it('unlocks a room, deducts cash, rejects duplicates, and persists through JSON save/load', () => {
    const state = createDefaultWorld();
    const startCash = state.cash;
    const cost = CASINO_ROOM_DEFS.main_cage.cost;

    const first = unlockRoom(state, 'main_cage');
    expect(first.ok).toBe(true);
    expect(state.cash).toBe(startCash - cost);
    expect(hasRoom(state, 'main_cage')).toBe(true);

    const dup = unlockRoom(state, 'main_cage');
    expect(dup.ok).toBe(false);
    expect(state.cash).toBe(startCash - cost);

    const roundTrip = JSON.parse(JSON.stringify(state)) as typeof state;
    expect(hasRoom(roundTrip, 'break_room')).toBe(true);
    expect(hasRoom(roundTrip, 'main_cage')).toBe(true);
    expect(roundTrip.rooms).toHaveLength(2);

    const snap = getRoomsSnapshot(roundTrip).find((r) => r.id === 'main_cage');
    expect(snap?.unlocked).toBe(true);
    expect(snap?.staffed).toBe(false);
  });

  it('rejects unlocking a room when cash is insufficient', () => {
    const state = createDefaultWorld();
    state.cash = 100;
    const res = unlockRoom(state, 'main_cage');
    expect(res.ok).toBe(false);
    expect(hasRoom(state, 'main_cage')).toBe(false);
  });

  it('players_club_desk + club_host passively enrolls happy anonymous guests and increments clubSignups', () => {
    const state = createDefaultWorld();
    expect(unlockRoom(state, 'players_club_desk').ok).toBe(true);
    const host = hireTech(state, 'Riley Park', 'club_host');
    expect(host).not.toBeNull();
    expect(isRoomStaffed(state, 'players_club_desk')).toBe(true);

    const cab = state.machines[0];
    state.patrons.push({
      id: 'p-1',
      x: cab.pos.x,
      y: cab.pos.y,
      state: 'PLAYING',
      targetMachineId: cab.id,
      path: [],
      patience: 100,
      sessionRemainingSec: 120,
      tier: 'bronze',
      happiness: 88,
      isTracked: false,
    });

    // Always succeed RNG roll (0 < chance)
    tickRoomEffects(state, 5, () => 0);

    expect(state.patrons[0].isTracked).toBe(true);
    expect(state.patrons[0].playerName).toBeTruthy();
    expect(state.opsAccum?.clubSignups ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('service_bar + cocktail_server respects cash safety floor before issuing passive Drink Comps', () => {
    const state = createDefaultWorld();
    expect(unlockRoom(state, 'service_bar').ok).toBe(true);
    const server = createTech('srv-1', 'Tessa Vega', 12, 4, 'cocktail_server');
    state.techs.push(server);

    const cab = state.machines[0];
    state.patrons.push({
      id: 'p-drink',
      x: cab.pos.x,
      y: cab.pos.y,
      state: 'PLAYING',
      targetMachineId: cab.id,
      path: [],
      patience: 100,
      sessionRemainingSec: 90,
      tier: 'gold',
      happiness: 55,
      isTracked: false,
    });

    // Below cash safety floor -> server must NOT spend cash on passive drinks
    state.cash = ROOM_TUNING.serviceBarCashFloor;
    tickSupportStaff(server, 1, state, () => 0.5);
    expect(server.floorJob ?? null).toBeNull();
    expect(state.cash).toBe(ROOM_TUNING.serviceBarCashFloor);

    // Above cash safety floor -> server claims serve_drink job and delivers after duration
    state.cash = ROOM_TUNING.serviceBarCashFloor + 200;
    const cashBefore = state.cash;
    tickSupportStaff(server, 1, state, () => 0.5);
    expect(server.floorJob?.kind).toBe('serve_drink');

    // Walk & serve to completion
    for (let i = 0; i < 40; i += 1) {
      tickSupportStaff(server, 0.5, state, () => 0.5);
      if (server.floorJob === null) break;
    }
    expect(state.cash).toBe(cashBefore - ROOM_TUNING.serviceBarDrinkCost);
    expect(getPatronHappiness(state.patrons[0])).toBeGreaterThan(55);
  });

  it('main_cage + cage_cashier shortens hand-pay processing time and boosts payout cash buffer', () => {
    const state = createDefaultWorld();
    expect(getHandPayDurationMultiplier(state)).toBe(1);
    expect(getMainCagePayoutBuffer(state)).toBe(0);

    expect(unlockRoom(state, 'main_cage').ok).toBe(true);
    const unstaffedMult = getHandPayDurationMultiplier(state);
    expect(unstaffedMult).toBeLessThan(1);
    expect(getMainCagePayoutBuffer(state)).toBe(ROOM_TUNING.mainCagePayoutBufferBase);

    const cashier = hireTech(state, 'Morgan Sato', 'cage_cashier');
    expect(cashier).not.toBeNull();
    const staffedMult = getHandPayDurationMultiplier(state);
    expect(staffedMult).toBeLessThan(unstaffedMult);
    expect(getMainCagePayoutBuffer(state)).toBe(
      ROOM_TUNING.mainCagePayoutBufferBase + ROOM_TUNING.mainCagePayoutBufferPerCashier,
    );

    // Test payout buffer avoids NEEDS_PAYOUT lockup when cash alone is slightly below jackpot
    const cab = state.machines[0];
    state.cash = 400;
    triggerJackpotLockup(state, cab.id, 1800);
    expect(state.machines[0].needsPayout).toBe(false);

    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    expect(completeHandPay(state, cab.id, attendant)).toBe(true);
  });

  it('break_room speeds stamina recovery and restrooms prevent long-session comfort decay', () => {
    const state = createDefaultWorld();
    expect(hasRoom(state, 'break_room')).toBe(true);
    expect(getBreakRoomRecoveryMultiplier(state)).toBe(ROOM_TUNING.breakRoomRecoveryMult);
    // Remove starter break_room to verify base recovery multiplier drops back to 1
    state.rooms = [];
    expect(getBreakRoomRecoveryMultiplier(state)).toBe(1);

    const cab = state.machines[0];
    state.patrons.push({
      id: 'p-long',
      x: cab.pos.x,
      y: cab.pos.y,
      state: 'PLAYING',
      targetMachineId: cab.id,
      path: [],
      patience: 100,
      sessionRemainingSec: 180,
      tier: 'bronze',
      happiness: 80,
      sessionElapsedSec: ROOM_TUNING.restroomComfortThresholdSec + 5,
    });

    // Without restrooms -> comfort decays over long session
    tickRoomEffects(state, 10, () => 0.99);
    const afterNoRestroom = getPatronHappiness(state.patrons[0]);
    expect(afterNoRestroom).toBeLessThan(80);

    // Unlock all rooms -> break_room boosts regen, restrooms halt comfort decay
    expect(unlockAllRooms(state, true)).toBe(5);
    expect(getBreakRoomRecoveryMultiplier(state)).toBe(ROOM_TUNING.breakRoomRecoveryMult);
    tickRoomEffects(state, 10, () => 0.99);
    expect(getPatronHappiness(state.patrons[0])).toBeGreaterThanOrEqual(afterNoRestroom);
  });

  it('keeps support staff off the repair/coin-test/ticket claiming pipeline', () => {
    const state = createDefaultWorld();
    const cashier = hireTech(state, 'Jamie Kim', 'cage_cashier')!;
    const cab = state.machines[0];
    state.tickets.push({
      id: 't-1',
      machineId: cab.id,
      faultId: 'DOOR_OPEN_TILT',
      severity: 2,
      status: 'OPEN',
      assignedTechId: null,
      createdAtSec: 0,
    });
    state.machines[0] = { ...cab, state: 'FAULTED', activeFaultId: 'DOOR_OPEN_TILT', needsCoinTest: true };

    expect(claimNextTicket(cashier, state.tickets, state.machines, state.grid, false)).toBeNull();
    expect(assignTechToMachine(state, cashier.id, cab.id)).toBe(false);
    expect(runCoinTest(state, cab.id, cashier.id)).toBe(true);
    expect(cashier.floorJob ?? null).toBeNull();

    // Ensure tickWorld runs cleanly with support roles present
    tickWorld(state, 0.2, () => 0.5);
  });

  it('scopes relevant fault mastery tasks cleanly by staff role', () => {
    expect(getRelevantFaultsForRole('attendant').map((f) => f.id)).toEqual([
      'TITO_PAPER_OUT',
      'TITO_JAM',
      'BILL_VAL_JAM',
    ]);
    expect(getRelevantFaultsForRole('green_tech')).toHaveLength(10);
    expect(getRelevantFaultsForRole('lead_tech')).toHaveLength(10);
    expect(getRelevantFaultsForRole('bench_tech')).toHaveLength(10);
    expect(getRelevantFaultsForRole('cage_cashier')).toEqual([]);
    expect(getRelevantFaultsForRole('cocktail_server')).toEqual([]);
    expect(getRelevantFaultsForRole('club_host')).toEqual([]);
  });

  it('logs club_host pitches (even roaming without desk) and passive desk enrollments', () => {
    const state = createDefaultWorld();
    const host = hireTech(state, 'Avery Price', 'club_host')!;
    const cab = state.machines[0];
    state.patrons.push({
      id: 'p-host-1',
      x: cab.pos.x,
      y: cab.pos.y,
      state: 'PLAYING',
      targetMachineId: cab.id,
      path: [],
      patience: 100,
      sessionRemainingSec: 120,
      tier: 'bronze',
      happiness: 90,
      isTracked: false,
    });

    // Works without players_club_desk unlocked
    tickSupportStaff(host, 0.5, state, () => 0);
    expect(host.floorJob?.kind).toBe('host_pitch');
    for (let i = 0; i < 40 && host.floorJob !== null; i += 1) {
      tickSupportStaff(host, 0.5, state, () => 0);
    }
    expect(host.activityLog?.some((e) => e.action === 'CLUB PITCH')).toBe(true);

    // Passive desk enrollment also logs DESK ENROLL on the on-duty club_host
    expect(unlockRoom(state, 'players_club_desk').ok).toBe(true);
    state.patrons.push({
      id: 'p-host-2',
      x: cab.pos.x,
      y: cab.pos.y,
      state: 'PLAYING',
      targetMachineId: cab.id,
      path: [],
      patience: 100,
      sessionRemainingSec: 120,
      tier: 'bronze',
      happiness: 90,
      isTracked: false,
    });
    tickRoomEffects(state, 5, () => 0);
    expect(host.activityLog?.some((e) => e.action === 'DESK ENROLL')).toBe(true);
  });

  it('logs cage_cashier ON POST, PREP PAYOUT, VERIFIED PAYOUT, and TITO CASH-OUT', () => {
    const state = createDefaultWorld();
    expect(unlockRoom(state, 'main_cage').ok).toBe(true);
    const cashier = hireTech(state, 'Morgan Sato', 'cage_cashier')!;

    // Walk cashier to main_cage and log ON POST
    for (let i = 0; i < 60; i += 1) {
      tickSupportStaff(cashier, 0.5, state, () => 0.5);
      if (cashier.activityLog?.some((e) => e.action === 'ON POST')) break;
    }
    expect(cashier.activityLog?.some((e) => e.action === 'ON POST')).toBe(true);

    // Jackpot lockup & hand-pay log PREP PAYOUT + VERIFIED PAYOUT
    const cab = state.machines[0];
    expect(triggerJackpotLockup(state, cab.id, 1500)).toBe(true);
    expect(cashier.activityLog?.some((e) => e.action === 'PREP PAYOUT')).toBe(true);
    const att = state.techs.find((t) => t.role === 'attendant')!;
    expect(completeHandPay(state, cab.id, att)).toBe(true);
    expect(cashier.activityLog?.some((e) => e.action === 'VERIFIED PAYOUT')).toBe(true);

    // Patron session completion logs TITO CASH-OUT
    state.machines[0] = { ...state.machines[0], state: 'IN_USE', patronId: 'p-cashout' };
    state.patrons.push({
      id: 'p-cashout',
      x: cab.pos.x,
      y: cab.pos.y,
      state: 'PLAYING',
      targetMachineId: cab.id,
      path: [],
      patience: 100,
      sessionRemainingSec: 0.1,
      tier: 'bronze',
      happiness: 80,
      isTracked: false,
    });
    tickPatrons(state, 1);
    expect(cashier.activityLog?.some((e) => e.action === 'TITO CASH-OUT')).toBe(true);
  });
});
