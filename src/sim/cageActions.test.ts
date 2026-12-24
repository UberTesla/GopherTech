import { describe, expect, it } from 'vitest';
import {
  countPartsCages,
  createDefaultWorld,
  findFirstPartsCage,
  hireTech,
  movePartsCage,
  orderPart,
  placeStoredCage,
  storePartsCage,
} from './world';

describe('movable and storable parts cages', () => {
  it('movePartsCage rejects invalid, same-tile, and occupied destinations', () => {
    const state = createDefaultWorld();
    const cage = findFirstPartsCage(state.grid)!;

    // Out of bounds
    expect(movePartsCage(state, cage.x, cage.y, -1, 0)).toBe(false);
    expect(movePartsCage(state, cage.x, cage.y, 99, 0)).toBe(false);
    // Non-cage source
    expect(movePartsCage(state, 0, 0, 10, 10)).toBe(false);
    // Same tile
    expect(movePartsCage(state, cage.x, cage.y, cage.x, cage.y)).toBe(false);
    // Cabinet occupied
    const cabPos = state.machines[0].pos;
    expect(movePartsCage(state, cage.x, cage.y, cabPos.x, cabPos.y)).toBe(false);
    // Tech occupied
    const techPos = state.techs[0].pos;
    expect(movePartsCage(state, cage.x, cage.y, Math.round(techPos.x), Math.round(techPos.y))).toBe(false);
    // Patron occupied
    state.patrons.push({
      id: 'patron-test',
      x: 11,
      y: 7,
      state: 'WALKING_TO_CABINET',
      targetMachineId: null,
      path: [],
      patience: 100,
      sessionRemainingSec: 10,
    });
    expect(movePartsCage(state, cage.x, cage.y, 11, 7)).toBe(false);
  });

  it('movePartsCage moves cleanly, preserves partOrders & bench repair timers, and re-paths techs', () => {
    const state = createDefaultWorld();
    // Remove second cage so there is a single deterministic target cage
    storePartsCage(state, 14, 1);
    const oldCage = { x: 13, y: 1 };
    const newCage = { x: 12, y: 9 };

    const order = orderPart(state, 'POWER_SUPPLY', 1, true)!;
    const etaBefore = order.etaSec;

    const benchWalking = hireTech(state, 'Bea', 'bench_tech')!;
    benchWalking.pos = { x: 12, y: 2 };
    benchWalking.state = 'WALKING_TO_PARTS';
    benchWalking.refurbPart = 'POWER_SUPPLY';
    benchWalking.path = [{ x: 12, y: 1 }];

    const benchRepairing = hireTech(state, 'Bo', 'bench_tech')!;
    benchRepairing.state = 'REPAIRING';
    benchRepairing.refurbPart = 'BUTTON_PACK';
    benchRepairing.actionRemainingSec = 7.5;
    benchRepairing.actionTotalSec = 10;

    const floorTech = state.techs.find((t) => t.role === 'green_tech')!;
    floorTech.pos = { x: 11, y: 2 };
    floorTech.state = 'WALKING_TO_PARTS';
    floorTech.path = [{ x: 12, y: 1 }];

    expect(movePartsCage(state, oldCage.x, oldCage.y, newCage.x, newCage.y)).toBe(true);
    expect(state.grid.tiles[oldCage.y][oldCage.x].type).toBe('floor');
    expect(state.grid.tiles[oldCage.y][oldCage.x].walkable).toBe(true);
    expect(state.grid.tiles[newCage.y][newCage.x].type).toBe('parts_cage');
    expect(state.grid.tiles[newCage.y][newCage.x].walkable).toBe(false);

    // Orders & active bench repair timer remain untouched
    expect(state.partOrders).toHaveLength(1);
    expect(state.partOrders[0].etaSec).toBe(etaBefore);
    expect(benchRepairing.state).toBe('REPAIRING');
    expect(benchRepairing.actionRemainingSec).toBe(7.5);

    // Both techs heading to parts re-path adjacent to the new cage at (12, 9)
    const floorDest = floorTech.path.at(-1)!;
    const benchDest = benchWalking.path.at(-1)!;
    expect(Math.abs(floorDest.x - newCage.x) + Math.abs(floorDest.y - newCage.y)).toBe(1);
    expect(Math.abs(benchDest.x - newCage.x) + Math.abs(benchDest.y - newCage.y)).toBe(1);
  });

  it('storePartsCage and placeStoredCage preserve global partsInventory and safely pause last-cage bench work', () => {
    const state = createDefaultWorld();
    const initialPsuGood = state.partsInventory.POWER_SUPPLY.good;
    const order = orderPart(state, 'BUTTON_PACK', 2, false)!;
    expect(countPartsCages(state.grid)).toBe(2);

    // Stash first cage
    expect(storePartsCage(state, 13, 1)).toBe(true);
    expect(state.storedCages).toBe(1);
    expect(countPartsCages(state.grid)).toBe(1);

    // Prep a bench tech repairing and a tech walking to the last cage
    const bench = hireTech(state, 'Kit', 'bench_tech')!;
    bench.state = 'REPAIRING';
    bench.refurbPart = 'POWER_SUPPLY';
    bench.actionRemainingSec = 5;

    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.state = 'WALKING_TO_PARTS';
    green.path = [{ x: 14, y: 2 }];

    // Stash last cage: halts bench repair, refunds broken core, idles walking tech
    const brokenBefore = state.partsInventory.POWER_SUPPLY.broken;
    expect(storePartsCage(state, 14, 1)).toBe(true);
    expect(state.storedCages).toBe(2);
    expect(countPartsCages(state.grid)).toBe(0);
    expect(bench.state).toBe('IDLE');
    expect(green.state).toBe('IDLE');
    expect(state.partsInventory.POWER_SUPPLY.good).toBe(initialPsuGood);
    expect(state.partsInventory.POWER_SUPPLY.broken).toBe(brokenBefore + 1);
    expect(state.partOrders).toHaveLength(1);
    expect(state.partOrders[0].id).toBe(order.id);
    expect(state.events.some((e) => e.text === 'NO CAGE ON FLOOR!')).toBe(true);

    // Place stored cage back on valid floor tile
    expect(placeStoredCage(state, 10, 9)).toBe(true);
    expect(state.storedCages).toBe(1);
    expect(countPartsCages(state.grid)).toBe(1);
    expect(state.grid.tiles[9][10].type).toBe('parts_cage');
    expect(state.partsInventory.POWER_SUPPLY.good).toBe(initialPsuGood);
  });
});
