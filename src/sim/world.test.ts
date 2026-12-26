import { describe, expect, it } from 'vitest';
import {
  CABINET_MODELS,
  COMPLIANCE_TUNING,
  HIRE_COSTS,
  PARTS_TUNING,
  completeManualDiagnosis,
  createDefaultWorld,
  deployStoredMachine,
  getPartOrderCost,
  getPartRefurbCost,
  getPartSalvageValue,
  getStatsSnapshot,
  hireTech,
  isFaultMastered,
  moveMachine,
  orderPart,
  placeTile,
  recycleBrokenPart,
  restoreDonorMachine,
  scheduleInspector,
  setSpeed,
  storeMachine,
  swapPartFromDonor,
  tickWorld,
  toggleMachinePower,
} from './world';
import { triggerFault } from './machine';
import { isWalkableTile } from './pathfinding';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('world loop, economy, and actions', () => {
  it('simulates 5 minutes deterministically with patrons, faults, repairs, and no NaNs', () => {
    const state = createDefaultWorld();
    const rng = createSeededRng(42);
    const startingCash = state.cash;
    let sawActivePatron = false;
    let sawPartFetch = false;

    for (let step = 0; step < 3000; step += 1) {
      tickWorld(state, 0.1, rng);

      if (state.machines.some((m) => m.state === 'IN_USE')) {
        sawActivePatron = true;
      }
      if (state.techs.some((t) => t.state === 'WALKING_TO_PARTS')) {
        sawPartFetch = true;
      }

      expect(Number.isNaN(state.cash)).toBe(false);
      expect(Number.isNaN(state.reputation)).toBe(false);
      for (const tech of state.techs) {
        expect(Number.isNaN(tech.stamina)).toBe(false);
        expect(Number.isNaN(tech.pos.x)).toBe(false);
        expect(Number.isNaN(tech.pos.y)).toBe(false);
      }
    }

    const totalRevenue = state.machines.reduce((sum, m) => sum + m.totalRevenue, 0);
    const resolvedTickets = state.tickets.filter((t) => t.status === 'RESOLVED');

    expect(state.elapsedSec).toBeCloseTo(300, 3);
    expect(sawActivePatron).toBe(true);
    expect(totalRevenue).toBeGreaterThan(0);
    expect(state.cash).toBeGreaterThan(startingCash);
    expect(state.tickets.length).toBeGreaterThan(0);
    expect(resolvedTickets.length).toBeGreaterThan(0);
    expect(sawPartFetch).toBe(true);
    expect(getStatsSnapshot(state).techCount).toBe(3);
  });

  it('fully pauses elapsed time and revenue when speed is 0', () => {
    const state = createDefaultWorld();
    const rng = createSeededRng(7);

    // Run briefly so patrons are actively playing on cabinets
    for (let step = 0; step < 100; step += 1) {
      tickWorld(state, 0.1, rng);
    }

    setSpeed(state, 0);
    const elapsedAtPause = state.elapsedSec;
    const cashAtPause = state.cash;

    for (let step = 0; step < 50; step += 1) {
      tickWorld(state, 0.1, rng);
    }

    expect(state.elapsedSec).toBe(elapsedAtPause);
    expect(state.cash).toBe(cashAtPause);
  });

  it('placeTile rejects out-of-bounds or occupied tiles and deducts cost on valid placement', () => {
    const state = createDefaultWorld();
    const initialCash = state.cash;
    const initialMachines = state.machines.length;

    expect(placeTile(state, -1, 0, 'cabinet')).toBe(false);
    expect(placeTile(state, state.grid.width, 0, 'parts_cage')).toBe(false);
    // Starter cabinet occupies (4, 5)
    expect(placeTile(state, 4, 5, 'cabinet')).toBe(false);
    // Starter break_room occupies (1, 1)
    expect(placeTile(state, 1, 1, 'parts_cage')).toBe(false);
    // Starter tech Alex stands on (2, 4)
    expect(placeTile(state, 2, 4, 'cabinet')).toBe(false);
    expect(state.cash).toBe(initialCash);

    expect(placeTile(state, 0, 0, 'cabinet')).toBe(true);
    expect(state.cash).toBe(initialCash - CABINET_MODELS.video.cost);
    expect(state.machines.length).toBe(initialMachines + 1);
    expect(state.grid.tiles[0][0].type).toBe('cabinet');
    expect(state.grid.tiles[0][0].walkable).toBe(false);
    const placed = state.machines.find((m) => m.pos.x === 0 && m.pos.y === 0)!;
    expect(placed.state).toBe('POWERED_OFF');
    expect(placed.pendingInstall).toBe(true);
    expect(toggleMachinePower(state, placed.id)).toBe(false);
  });

  it('hireTech deducts role-specific hiring fees and spawns on a walkable tile', () => {
    const state = createDefaultWorld();
    const initialCash = state.cash;
    const initialCount = state.techs.length;

    const attendant = hireTech(state, 'Riley', 'attendant');
    expect(attendant).not.toBeNull();
    expect(attendant!.role).toBe('attendant');
    expect(state.cash).toBe(initialCash - HIRE_COSTS.attendant);
    expect(isWalkableTile(state.grid, attendant!.pos)).toBe(true);

    const lead = hireTech(state, 'Jordan', 'lead_tech');
    expect(lead).not.toBeNull();
    expect(lead!.role).toBe('lead_tech');
    expect(state.cash).toBe(initialCash - HIRE_COSTS.attendant - HIRE_COSTS.lead_tech);
    expect(state.techs.length).toBe(initialCount + 2);
    expect(isWalkableTile(state.grid, lead!.pos)).toBe(true);
  });

  it('supports queued tech install/removal for moving, storing, and redeploying cabinets', () => {
    const state = createDefaultWorld();
    const rng = createSeededRng(12);

    // Move starter cabinet cab-1 from (4,5) to (0,0) facing S -> queued for install
    expect(moveMachine(state, 'cab-1', 5, 5)).toBe(false); // occupied by cab-2
    expect(moveMachine(state, 'cab-1', 0, 0, 'S')).toBe(true);
    expect(state.grid.tiles[5][4].type).toBe('floor');
    expect(state.grid.tiles[0][0].type).toBe('cabinet');
    expect(state.grid.tiles[0][0].entityId).toBe('cab-1');
    const movedCab = state.machines.find((m) => m.id === 'cab-1')!;
    expect(movedCab.pos).toEqual({ x: 0, y: 0 });
    expect(movedCab.state).toBe('POWERED_OFF');
    expect(movedCab.pendingInstall).toBe(true);

    // Wait for a tech to walk over and finish installing cab-1
    for (let step = 0; step < 200; step += 1) {
      tickWorld(state, 0.1, rng);
      if (!state.machines.find((m) => m.id === 'cab-1')?.pendingInstall) break;
    }
    expect(state.machines.find((m) => m.id === 'cab-1')?.pendingInstall).toBeFalsy();

    // Faulted cabinets cannot be stored (moving faulted cabinets is supported and covered in hotfix.test.ts)
    const cab2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    state.machines[cab2Idx] = triggerFault(state.machines[cab2Idx], 'TITO_JAM');
    expect(storeMachine(state, 'cab-2')).toBe(false);

    // Queue cab-1 for removal: goes out of service immediately, tech removes it later
    expect(storeMachine(state, 'cab-1')).toBe(true);
    expect(moveMachine(state, 'cab-1', 1, 0)).toBe(false);
    const queued = state.machines.find((m) => m.id === 'cab-1');
    expect(queued).toBeDefined();
    expect(queued!.state).toBe('POWERED_OFF');
    expect(queued!.pendingRemoval).toBe(true);
    expect(getStatsSnapshot(state).storedMachines).toBe(0);
    expect(toggleMachinePower(state, 'cab-1')).toBe(false);

    for (let step = 0; step < 200; step += 1) {
      tickWorld(state, 0.1, rng);
      if (getStatsSnapshot(state).storedMachines === 1) break;
    }

    expect(state.grid.tiles[0][0].type).toBe('floor');
    expect(getStatsSnapshot(state).storedMachines).toBe(1);
    expect(state.machines.find((m) => m.id === 'cab-1')).toBeUndefined();

    // Redeploy cab-1 for free at (2,0) facing S -> queued for install, tech commissions it
    const cashBeforeDeploy = state.cash;
    expect(deployStoredMachine(state, 'cab-1', 2, 0, 'S')).toBe(true);
    expect(state.cash).toBe(cashBeforeDeploy);
    expect(getStatsSnapshot(state).storedMachines).toBe(0);
    expect(state.grid.tiles[0][2].type).toBe('cabinet');
    expect(state.machines.find((m) => m.id === 'cab-1')!.pendingInstall).toBe(true);

    for (let step = 0; step < 200; step += 1) {
      tickWorld(state, 0.1, rng);
      if (!state.machines.find((m) => m.id === 'cab-1')?.pendingInstall) break;
    }
    expect(state.machines.find((m) => m.id === 'cab-1')!.pendingInstall).toBeFalsy();
  });

  it('holds RAM_CLEAR_TILT in AWAITING_INSPECTOR until Gaming Board arrives and re-seals', () => {
    const state = createDefaultWorld();
    const rng = () => 0.99; // prevent random extra faults during test

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'RAM_CLEAR_TILT');

    // Run until Lead Tech diagnoses cab-1 and parks it in AWAITING_INSPECTOR
    for (let step = 0; step < 250; step += 1) {
      tickWorld(state, 0.1, rng);
      if (state.machines.find((m) => m.id === 'cab-1')?.state === 'AWAITING_INSPECTOR') break;
    }
    const sealedCab = state.machines.find((m) => m.id === 'cab-1')!;
    expect(sealedCab.state).toBe('AWAITING_INSPECTOR');
    expect(sealedCab.totalRevenue).toBe(0);
    expect(state.inspector.status).toBe('IDLE');
    expect(getStatsSnapshot(state).faultedMachines).toBeGreaterThanOrEqual(1);

    // Stay in AWAITING_INSPECTOR while nobody is scheduled
    for (let step = 0; step < 100; step += 1) {
      tickWorld(state, 0.1, rng);
    }
    expect(state.machines.find((m) => m.id === 'cab-1')?.state).toBe('AWAITING_INSPECTOR');
    expect(state.machines.find((m) => m.id === 'cab-1')?.totalRevenue).toBe(0);

    // Schedule emergency inspector and verify fee deduction + ETA
    const cashBeforeCall = state.cash;
    expect(scheduleInspector(state, 'EMERGENCY')).toBe(true);
    expect(state.cash).toBe(cashBeforeCall - COMPLIANCE_TUNING.emergencyFee);
    expect(state.inspector.status).toBe('SCHEDULED');
    expect(getStatsSnapshot(state).inspectorStatus).toBe('SCHEDULED');

    let sawOnSite = false;
    let sawResealed = false;
    let sawFixed = false;
    for (let step = 0; step < 600; step += 1) {
      tickWorld(state, 0.1, rng);
      if (state.inspector.status === 'ON_SITE') sawOnSite = true;
      for (const ev of state.events.splice(0)) {
        if (ev.text === 'RE-SEALED') sawResealed = true;
      }
      const cab = state.machines.find((m) => m.id === 'cab-1')!;
      if (cab.state === 'IDLE' && cab.activeFaultId === null) sawFixed = true;
      if (sawFixed && state.inspector.status === 'IDLE') break;
    }

    expect(sawOnSite).toBe(true);
    expect(sawResealed).toBe(true);
    expect(sawFixed).toBe(true);
    expect(state.inspector.status).toBe('IDLE');
  });

  it('tracks role mastery, stalls green techs on unmastered faults, and supports manual diagnosis', () => {
    const state = createDefaultWorld();
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;

    expect(isFaultMastered(attendant, 'TITO_PAPER_OUT')).toBe(true);
    expect(isFaultMastered(attendant, 'BUTTON_STUCK')).toBe(false);
    expect(isFaultMastered(green, 'DOOR_OPEN_TILT')).toBe(true);
    expect(isFaultMastered(green, 'TITO_JAM')).toBe(true);
    expect(isFaultMastered(green, 'BUTTON_STUCK')).toBe(false);
    expect(isFaultMastered(lead, 'RAM_CLEAR_TILT')).toBe(true);

    // Keep only the green tech so the manual diagnosis path is tested deterministically
    state.techs = [green];
    const rng = () => 0.99;
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'BUTTON_STUCK');

    let sawStumped = false;
    for (let step = 0; step < 200; step += 1) {
      tickWorld(state, 0.1, rng);
      for (const ev of state.events.splice(0)) {
        if (ev.text === 'STUMPED!') sawStumped = true;
      }
      if (state.tickets.some((t) => t.machineId === 'cab-1' && t.needsEscalation)) break;
    }

    const stalledTicket = state.tickets.find((t) => t.machineId === 'cab-1')!;
    expect(sawStumped).toBe(true);
    expect(stalledTicket.needsEscalation).toBe(true);
    expect(stalledTicket.escalatedByTechId).toBe(green.id);
    expect(state.machines.find((m) => m.id === 'cab-1')!.state).toBe('DIAGNOSING');

    expect(completeManualDiagnosis(state, 'cab-1')).toBe(true);
    expect(isFaultMastered(green, 'BUTTON_STUCK')).toBe(true);
    expect(state.events.some((ev) => ev.text === 'TRAINED!')).toBe(true);
    expect(state.machines.find((m) => m.id === 'cab-1')!.state).toBe('AWAITING_PART');
    expect(green.state).toBe('WALKING_TO_PARTS');

    // Verify green tech fetches the part and completes the repair
    for (let step = 0; step < 400; step += 1) {
      tickWorld(state, 0.1, rng);
      if (stalledTicket.status === 'RESOLVED') break;
    }
    expect(stalledTicket.status).toBe('RESOLVED');
  });

  it('allows lead tech to take over a stalled green-tech ticket and grant +50 mastery XP', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const initialXp = green.knownFaults.BUTTON_STUCK ?? 0;

    // Pause lead briefly so green tech reaches and stalls on BUTTON_STUCK first
    state.techs = [green];
    const rng = () => 0.99;
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'BUTTON_STUCK');

    for (let step = 0; step < 200; step += 1) {
      tickWorld(state, 0.1, rng);
      if (state.tickets.some((t) => t.machineId === 'cab-1' && t.needsEscalation)) break;
    }
    expect(state.tickets.find((t) => t.machineId === 'cab-1')?.needsEscalation).toBe(true);

    // Bring lead tech back to take over and finish the call
    state.techs = [green, lead];
    let sawTrained = false;
    for (let step = 0; step < 500; step += 1) {
      tickWorld(state, 0.1, rng);
      for (const ev of state.events.splice(0)) {
        if (ev.text === 'TRAINED!') sawTrained = true;
      }
      if (state.tickets.find((t) => t.machineId === 'cab-1')?.status === 'RESOLVED') break;
    }

    expect(state.tickets.find((t) => t.machineId === 'cab-1')?.status).toBe('RESOLVED');
    expect(sawTrained).toBe(true);
    expect(green.knownFaults.BUTTON_STUCK).toBe(Math.min(100, initialXp + 50));
  });

  it('supports two-bin parts stock, standard/rush orders, and Core Bin recycling', () => {
    const state = createDefaultWorld();
    const rng = () => 0.99;

    expect(state.partsInventory.PRINTER_PAPER).toEqual({ good: 10, broken: 0 });
    expect(state.partsInventory.BILL_VALIDATOR).toEqual({ good: 3, broken: 0 });
    expect(state.partsInventory.BUTTON_PACK).toEqual({ good: 4, broken: 0 });
    expect(state.partsInventory.TOUCHSCREEN).toEqual({ good: 2, broken: 0 });
    expect(state.partsInventory.POWER_SUPPLY).toEqual({ good: 2, broken: 0 });

    const cash0 = state.cash;
    const rushOrder = orderPart(state, 'POWER_SUPPLY', 1, true);
    expect(rushOrder).not.toBeNull();
    expect(state.cash).toBe(cash0 - getPartOrderCost('POWER_SUPPLY', 1, true));
    expect(state.partOrders.length).toBe(1);

    let sawArrived = false;
    for (let step = 0; step < Math.ceil((PARTS_TUNING.rushEtaSec + 2) * 10); step += 1) {
      tickWorld(state, 0.1, rng);
      for (const ev of state.events.splice(0)) {
        if (ev.text === 'PARTS ARRIVED') sawArrived = true;
      }
      if (state.partOrders.length === 0) break;
    }
    expect(sawArrived).toBe(true);
    expect(state.partsInventory.POWER_SUPPLY.good).toBe(3);

    // Core Bin recycling credits salvage value and rejects paper/empty stock
    state.partsInventory.BUTTON_PACK.broken = 2;
    const cashBeforeRecycle = state.cash;
    expect(recycleBrokenPart(state, 'PRINTER_PAPER', 1)).toBe(false);
    expect(recycleBrokenPart(state, 'BUTTON_PACK', 1)).toBe(true);
    expect(state.partsInventory.BUTTON_PACK.broken).toBe(1);
    expect(state.cash).toBe(cashBeforeRecycle + getPartSalvageValue('BUTTON_PACK'));
    expect(state.events.some((ev) => ev.text.startsWith('RECYCLED'))).toBe(true);
  });

  it('routes replaced hardware into Core Bin and lets a bench_tech refurbish it', () => {
    const state = createDefaultWorld();
    const rng = () => 0.99;

    const bench = hireTech(state, 'Pat', 'bench_tech');
    expect(bench).not.toBeNull();
    expect(bench!.role).toBe('bench_tech');

    // Place broken PSU in Core Bin and let bench_tech walk to Parts Cage and refurbish it
    state.partsInventory.POWER_SUPPLY = { good: 0, broken: 1 };
    const cashBeforeRefurb = state.cash;
    let sawRefurbished = false;
    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, rng);
      for (const ev of state.events.splice(0)) {
        if (ev.text === 'REFURBISHED!') sawRefurbished = true;
      }
      if (state.partsInventory.POWER_SUPPLY.good === 1) break;
    }

    expect(sawRefurbished).toBe(true);
    expect(state.partsInventory.POWER_SUPPLY).toEqual({ good: 1, broken: 0 });
    const revenueDuringRefurb = state.machines.reduce((sum, m) => sum + m.totalRevenue, 0);
    expect(state.cash - revenueDuringRefurb).toBeCloseTo(cashBeforeRefurb - getPartRefurbCost('POWER_SUPPLY'), 5);
  });

  it('triggers rookie breakage (Tuition Tax) during repair and boosts mastery XP', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.knownFaults.BUTTON_STUCK = 100; // skip escalation stall so we test repair directly
    state.techs = [green];
    state.partsInventory.BUTTON_PACK = { good: 2, broken: 0 };

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'BUTTON_STUCK');
    // Set mastery to 40 (below 100) right after diagnosis starts, using RNG=0.01 to trigger breakage
    let lowMasteryApplied = false;
    let sawTuitionTax = false;
    const forceBreakRng = () => 0.01;
    const safeRng = () => 0.99;

    for (let step = 0; step < 500; step += 1) {
      const m = state.machines.find((cm) => cm.id === 'cab-1')!;
      if (!lowMasteryApplied && m.state === 'REPAIRING') {
        green.knownFaults.BUTTON_STUCK = 40;
        lowMasteryApplied = true;
      }
      tickWorld(state, 0.1, lowMasteryApplied && !sawTuitionTax ? forceBreakRng : safeRng);
      for (const ev of state.events.splice(0)) {
        if (ev.text === 'TUITION TAX!') sawTuitionTax = true;
      }
      if (sawTuitionTax) break;
    }

    expect(sawTuitionTax).toBe(true);
    expect(green.knownFaults.BUTTON_STUCK).toBe(40 + PARTS_TUNING.tuitionXpBoost);
    expect(state.partsInventory.BUTTON_PACK.broken).toBeGreaterThanOrEqual(1);
    expect(state.machines.find((m) => m.id === 'cab-1')?.state).toBe('AWAITING_PART');
    expect(green.state).toBe('WALKING_TO_PARTS');
  });

  it('supports Swaptronics donor cannibalization and restoring donor from stock', () => {
    const state = createDefaultWorld();
    const rng = () => 0.99;
    state.partsInventory.BUTTON_PACK = { good: 0, broken: 0 };

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'BUTTON_STUCK');
    // Create open ticket via one tick
    tickWorld(state, 0.1, rng);

    expect(swapPartFromDonor(state, 'cab-1', 'cab-1')).toBe(false);
    expect(swapPartFromDonor(state, 'cab-1', 'cab-2')).toBe(true);

    const target = state.machines.find((m) => m.id === 'cab-1')!;
    const donor = state.machines.find((m) => m.id === 'cab-2')!;
    expect(target.state).toBe('REPAIRING');
    expect(donor.state).toBe('PARTS_DONOR');
    expect(donor.missingPart).toBe('BUTTON_PACK');
    expect(state.events.some((ev) => ev.text === 'SWAPTRONICS!')).toBe(true);

    // Cannot restore donor while stock is 0; succeeds once stock arrives
    expect(restoreDonorMachine(state, 'cab-2')).toBe(false);
    state.partsInventory.BUTTON_PACK.good = 1;
    expect(restoreDonorMachine(state, 'cab-2')).toBe(true);
    const restored = state.machines.find((m) => m.id === 'cab-2')!;
    expect(restored.state).toBe('IDLE');
    expect(restored.missingPart).toBeUndefined();
    expect(state.partsInventory.BUTTON_PACK.good).toBe(0);
  });
});
