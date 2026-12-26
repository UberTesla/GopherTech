import { describe, expect, it } from 'vitest';
import { assignPatron, triggerFault } from './machine';
import { spawnPatronToIdleMachine } from './patron';
import {
  COMP_CONFIG,
  GUEST_TUNING,
  PATRON_TIER_CONFIG,
  checkPatronTierAdvancement,
  commandStaffContextually,
  completeHandPay,
  createDefaultWorld,
  debugPlayersClubAction,
  debugSetPatronHappiness,
  debugSpawnPatronByTier,
  debugTriggerHardTilt,
  debugTriggerJackpotAura,
  getPatronDisplayName,
  getPatronHappiness,
  getPlayersClubJoinChance,
  issueComp,
  kickGuestFromMachine,
  moveStaffToTile,
  offerPlayersClub,
  setCabinetParHold,
  tickWorld,
  triggerJackpotLockup,
} from './world';

describe('Task 31: guest tiers, happiness, comps, Players Club, kick & move staff', () => {
  it('scales bet multiplier and prefers matching cabinet varieties by guest tier', () => {
    const state = createDefaultWorld();
    const plat = spawnPatronToIdleMachine(state, 'p-plat', () => 0.1, 'platinum')!;
    expect(plat.tier).toBe('platinum');
    expect(PATRON_TIER_CONFIG.platinum.betMultiplier).toBeGreaterThan(PATRON_TIER_CONFIG.bronze.betMultiplier);
    const platTarget = state.machines.find((m) => m.id === plat.targetMachineId)!;
    expect(platTarget.modelId).toBe('high_limit');
    expect(getPatronDisplayName(plat)).toBe('Platinum Guest');

    const brz = spawnPatronToIdleMachine(state, 'p-brz', () => 0.1, 'bronze')!;
    const brzTarget = state.machines.find((m) => m.id === brz.targetMachineId)!;
    expect(brzTarget.modelId).toBe('penny');
  });

  it('scales Players Club odds with happiness and auto-names anonymous guests on hand-pay ID check', () => {
    const state = createDefaultWorld();
    const patron = spawnPatronToIdleMachine(state, 'p-club', () => 0.5, 'silver')!;

    expect(getPlayersClubJoinChance(95)).toBeGreaterThan(getPlayersClubJoinChance(20));

    // Low mood -> declines with deterministic mid roll, drops happiness
    patron.happiness = 15;
    const declined = offerPlayersClub(state, patron.id, () => 0.9);
    expect(declined.joined).toBe(false);
    expect(patron.isTracked).toBe(false);
    expect(patron.happiness).toBeLessThan(15);

    // High mood -> accepts and assigns full name
    patron.happiness = 95;
    const joined = offerPlayersClub(state, patron.id, () => 0.1);
    expect(joined.joined).toBe(true);
    expect(patron.isTracked).toBe(true);
    expect(patron.playerName).toBeTruthy();
    expect(getPatronDisplayName(patron)).toBe(patron.playerName);

    // Hand-pay ID check automatically names anonymous guests
    const anon = spawnPatronToIdleMachine(state, 'p-anon', () => 0.2, 'gold')!;
    expect(anon.isTracked).toBe(false);
    const cabIdx = state.machines.findIndex((m) => m.id === anon.targetMachineId);
    state.machines[cabIdx] = assignPatron(state.machines[cabIdx], anon.id);
    anon.state = 'PLAYING';
    state.cash = 5000;
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    expect(triggerJackpotLockup(state, state.machines[cabIdx].id, 1500)).toBe(true);
    expect(completeHandPay(state, state.machines[cabIdx].id, attendant)).toBe(true);
    expect(anon.isTracked).toBe(true);
    expect(anon.playerName).toBeTruthy();
  });

  it('enforces tier gates and cash deductions for drink, free play, and meal comps', () => {
    const state = createDefaultWorld();
    state.cash = 500;
    const brz = spawnPatronToIdleMachine(state, 'p-brz-c', () => 0.5, 'bronze')!;
    brz.happiness = 40;

    expect(issueComp(state, brz.id, 'free_play')).toBe(false);
    expect(issueComp(state, brz.id, 'meal')).toBe(false);
    expect(issueComp(state, brz.id, 'drink')).toBe(true);
    expect(state.cash).toBe(500 - COMP_CONFIG.drink.cost);
    expect(getPatronHappiness(brz)).toBe(40 + COMP_CONFIG.drink.happinessGain);

    const gld = spawnPatronToIdleMachine(state, 'p-gld-c', () => 0.5, 'gold')!;
    gld.happiness = 50;
    state.reputation = 80;
    const repBefore = state.reputation;
    expect(issueComp(state, gld.id, 'free_play')).toBe(true);
    expect(issueComp(state, gld.id, 'meal')).toBe(true);
    expect(state.reputation).toBeGreaterThan(repBefore);
    expect(getPatronHappiness(gld)).toBe(100);
  });

  it('auto-ejects patrons on hard tilts/coin tests, attempts re-seating, or leaves if unhappy', () => {
    const state = createDefaultWorld();
    const cab1Idx = state.machines.findIndex((m) => m.id === 'cab-1'); // penny
    const p1 = spawnPatronToIdleMachine(state, 'p-eject', () => 0, 'bronze')!;
    state.machines[cab1Idx] = assignPatron(state.machines[cab1Idx], p1.id);
    p1.targetMachineId = 'cab-1';
    p1.state = 'PLAYING';
    p1.happiness = 80;

    // Par/Hold change triggers NEEDS_COIN_TEST and auto-ejects -> re-seats onto open penny cab
    expect(setCabinetParHold(state, 'cab-1', 9)).toBe(true);
    expect(state.machines[cab1Idx].patronId).toBeNull();
    expect(p1.happiness).toBeLessThan(80);
    expect(p1.state).toBe('WALKING_TO_CABINET');
    expect(p1.targetMachineId).not.toBe('cab-1');

    // Very unhappy kicked guest leaves the floor
    const cab2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    state.machines[cab2Idx] = assignPatron(state.machines[cab2Idx], p1.id);
    p1.targetMachineId = 'cab-2';
    p1.state = 'PLAYING';
    p1.happiness = 10;
    expect(kickGuestFromMachine(state, 'cab-2', 'manual')).toBe(true);
    expect(p1.state).toBe('LEAVING');

    // RAM_CLEAR_TILT triggers auto-eject via tickWorld
    const cab3Idx = state.machines.findIndex((m) => m.id === 'cab-3');
    const p2 = spawnPatronToIdleMachine(state, 'p-ram', () => 0, 'silver')!;
    state.machines[cab3Idx] = assignPatron(state.machines[cab3Idx], p2.id);
    p2.targetMachineId = 'cab-3';
    p2.state = 'PLAYING';
    state.machines[cab3Idx] = triggerFault(state.machines[cab3Idx], 'RAM_CLEAR_TILT');
    tickWorld(state, 0.1, () => 0.99);
    expect(state.machines[cab3Idx].patronId).toBeNull();
  });

  it('validates walkable tiles for moveStaffToTile and expires override immediately on arrival to resume claiming', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    state.techs = [lead];
    // (4, 5) is cab-1 (not walkable)
    expect(moveStaffToTile(state, lead.id, 4, 5)).toBe(false);
    expect(moveStaffToTile(state, lead.id, 10, 10)).toBe(true);
    expect(lead.override?.kind).toBe('MOVE_TO_TILE');
    expect(lead.override?.holdRemainingSec).toBe(0);

    // Queue a faulted cabinet; lead should ignore it while walking, clear override on arrival, and claim it on next tick
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'DOOR_OPEN_TILT');

    let arrivedIdle = false;
    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (lead.state === 'IDLE' && !lead.override) {
        arrivedIdle = true;
        expect(Math.round(lead.pos.x)).toBe(10);
        expect(Math.round(lead.pos.y)).toBe(10);
        break;
      }
    }
    expect(arrivedIdle).toBe(true);
    expect(lead.override).toBeUndefined();

    tickWorld(state, 0.1, () => 0.99);
    expect(lead.state).toBe('WALKING_TO_CABINET');
    expect(lead.assignedTicketId).not.toBeNull();
  });

  it('replaces MOVE_TO_TILE with contextual hand_pay/coin_test overrides and expires on completion', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    state.techs = [lead];
    state.cash = 5000;

    // Move -> Hand-pay
    expect(moveStaffToTile(state, lead.id, 10, 10)).toBe(true);
    expect(lead.override?.kind).toBe('MOVE_TO_TILE');
    expect(triggerJackpotLockup(state, 'cab-4', 1200)).toBe(true);
    const cab4 = state.machines.find((m) => m.id === 'cab-4')!;
    const jpRes = commandStaffContextually(state, lead.id, cab4.pos);
    expect(jpRes.ok && jpRes.action).toBe('hand_pay');
    expect(lead.override).toEqual({ kind: 'ASSIGN_MACHINE', targetMachineId: 'cab-4' });

    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (state.machines.find((m) => m.id === 'cab-4')?.state === 'IDLE') break;
    }
    expect(state.machines.find((m) => m.id === 'cab-4')?.state).toBe('IDLE');
    expect(lead.override).toBeUndefined();

    // Move -> Coin test
    expect(moveStaffToTile(state, lead.id, 10, 10)).toBe(true);
    expect(lead.override?.kind).toBe('MOVE_TO_TILE');
    const cab3Idx = state.machines.findIndex((m) => m.id === 'cab-3');
    state.machines[cab3Idx] = {
      ...state.machines[cab3Idx],
      needsCoinTest: true,
      coinTestQueued: false,
      coinTestReason: 'SECURE_SETTING',
    };
    const ctRes = commandStaffContextually(state, lead.id, state.machines[cab3Idx].pos);
    expect(ctRes.ok && ctRes.action).toBe('coin_test');
    expect(lead.override).toEqual({ kind: 'ASSIGN_MACHINE', targetMachineId: 'cab-3' });

    for (let step = 0; step < 400; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      if (!state.machines.find((m) => m.id === 'cab-3')?.needsCoinTest) break;
    }
    expect(state.machines.find((m) => m.id === 'cab-3')?.needsCoinTest).toBe(false);
    expect(lead.override).toBeUndefined();
  });

  it('supports Task 31 debug helpers', () => {
    const state = createDefaultWorld();
    const pId = debugSpawnPatronByTier(state, 'platinum')!;
    expect(pId).toBeTruthy();
    expect(debugSetPatronHappiness(state, 95, pId)?.happiness).toBe(95);
    expect(debugPlayersClubAction(state, 'force', pId)?.joined).toBe(true);

    const p = state.patrons.find((x) => x.id === pId)!;
    const cabIdx = state.machines.findIndex((m) => m.id === p.targetMachineId);
    state.machines[cabIdx] = assignPatron(state.machines[cabIdx], p.id);
    p.state = 'PLAYING';
    p.x = state.machines[cabIdx].pos.x;
    p.y = state.machines[cabIdx].pos.y + 1;
    p.happiness = 50;
    expect(debugTriggerJackpotAura(state, state.machines[cabIdx].id)).toBeGreaterThanOrEqual(1);
    expect(p.happiness).toBe(50 + GUEST_TUNING.auraHappinessGain);

    expect(debugTriggerHardTilt(state, state.machines[cabIdx].id)).toBe(state.machines[cabIdx].id);
    expect(state.machines[cabIdx].patronId).toBeNull();
  });

  it('spawns walk-in guests as non-members and only advances tiers for Players Club members', () => {
    const state = createDefaultWorld();
    state.reputation = 100;
    const walkIn = spawnPatronToIdleMachine(state, 'p-walk', () => 0.99)!;
    expect(walkIn.isTracked).toBe(false);
    expect(walkIn.tier).toBe('bronze');
    expect(getPatronDisplayName(walkIn)).toBe('Non-Member');

    // Non-member cannot advance even with huge coin-in
    walkIn.trackedCoinIn = GUEST_TUNING.tierAdvanceCoinIn.platinum + 500;
    expect(checkPatronTierAdvancement(state, walkIn)).toBeNull();
    expect(walkIn.tier).toBe('bronze');

    // Enrolled member advances bronze -> silver -> gold -> platinum as trackedCoinIn rises
    walkIn.isTracked = true;
    walkIn.playerName = 'Jordan Vega';
    walkIn.trackedCoinIn = GUEST_TUNING.tierAdvanceCoinIn.silver;
    expect(checkPatronTierAdvancement(state, walkIn)).toBe('silver');
    expect(walkIn.tier).toBe('silver');

    walkIn.trackedCoinIn = GUEST_TUNING.tierAdvanceCoinIn.gold;
    expect(checkPatronTierAdvancement(state, walkIn)).toBe('gold');
    expect(walkIn.tier).toBe('gold');

    walkIn.trackedCoinIn = GUEST_TUNING.tierAdvanceCoinIn.platinum;
    expect(checkPatronTierAdvancement(state, walkIn)).toBe('platinum');
    expect(walkIn.tier).toBe('platinum');
    expect(walkIn.activityLog?.some((e) => e.action === 'TIER UP')).toBe(true);
  });

  it('dispatches contextual staff commands for floor, break room, tilt, coin test, jackpot, and healthy cabinet', () => {
    const state = createDefaultWorld();
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;

    // Healthy cabinet -> not_applicable (lets click inspect cabinet normally)
    const cab1 = state.machines.find((m) => m.id === 'cab-1')!;
    expect(commandStaffContextually(state, lead.id, cab1.pos)).toEqual({
      ok: false,
      reason: 'not_applicable',
    });

    // Walkable floor tile -> move
    const moveRes = commandStaffContextually(state, lead.id, { x: 10, y: 10 });
    expect(moveRes.ok && moveRes.action).toBe('move');
    expect(lead.override?.kind).toBe('MOVE_TO_TILE');

    // Break room tile -> send on break
    const restRes = commandStaffContextually(state, lead.id, { x: 2, y: 2 });
    expect(restRes.ok && restRes.action).toBe('rest');
    expect(lead.state).toBe('RESTING');

    // Tilted cabinet -> assign tech
    const cab2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    state.machines[cab2Idx] = triggerFault(state.machines[cab2Idx], 'BUTTON_STUCK');
    const assignRes = commandStaffContextually(state, lead.id, state.machines[cab2Idx].pos);
    expect(assignRes.ok && assignRes.action).toBe('assign_machine');

    // Coin test cabinet -> dispatch tech
    const cab3Idx = state.machines.findIndex((m) => m.id === 'cab-3');
    state.machines[cab3Idx] = {
      ...state.machines[cab3Idx],
      needsCoinTest: true,
      coinTestQueued: false,
      coinTestReason: 'SECURE_SETTING',
    };
    const ctRes = commandStaffContextually(state, lead.id, state.machines[cab3Idx].pos);
    expect(ctRes.ok && ctRes.action).toBe('coin_test');
    expect(state.machines[cab3Idx].coinTestQueued).toBe(true);

    // Jackpot lockup -> dispatch attendant for hand-pay
    state.cash = 5000;
    expect(triggerJackpotLockup(state, 'cab-4', 1200)).toBe(true);
    const cab4 = state.machines.find((m) => m.id === 'cab-4')!;
    const jpRes = commandStaffContextually(state, attendant.id, cab4.pos);
    expect(jpRes.ok && jpRes.action).toBe('hand_pay');
    expect(attendant.floorJob?.kind).toBe('hand_pay');
  });
});
