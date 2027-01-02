import { describe, expect, it } from 'vitest';
import {
  ASSET_ID_CONFIG,
  allocateAssetId,
  commitPendingCabinetMove,
  computeFloorLocation,
  ensureMachineAssetIds,
  formatAssetId,
  formatMachineLocationRef,
} from './assetLocations';
import { createDefaultWorld, deployStoredMachine, moveMachine, resolveCoinTest, storeMachine } from '../world';

describe('permanent asset IDs and dynamic floor locations', () => {
  it('formats 4-digit asset IDs and auto-expands to 5 digits past 9999', () => {
    expect(formatAssetId(1001)).toBe('1001');
    expect(formatAssetId(9999)).toBe('9999');
    expect(formatAssetId(10000)).toBe('10000');

    const state = createDefaultWorld();
    state.nextAssetNumber = 9999;
    const first = allocateAssetId(state);
    const second = allocateAssetId(state);
    const third = allocateAssetId(state);
    expect([first, second, third]).toEqual(['9999', '10000', '10001']);
  });

  it('assigns unique 4-digit asset IDs to starter machines and avoids collisions', () => {
    const state = createDefaultWorld();
    const ids = state.machines.map((m) => m.assetId);
    expect(ids.every((id) => typeof id === 'string' && /^\d{4,}$/.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);

    // Colliding nextAssetNumber must skip already-used asset IDs
    state.nextAssetNumber = ASSET_ID_CONFIG.startNumber;
    const next = allocateAssetId(state);
    expect(ids).not.toContain(next);
  });

  it('computes deterministic Zone / Bank / Position floor location tags', () => {
    const grid = { width: 16, height: 12 };
    expect(computeFloorLocation({ x: 0, y: 0 }, grid)).toBe('Z1-B01-01');
    expect(computeFloorLocation({ x: 8, y: 0 }, grid)).toBe('Z2-B01-01');
    expect(computeFloorLocation({ x: 0, y: 6 }, grid)).toBe('Z3-B01-01');
    expect(computeFloorLocation({ x: 10, y: 9 }, grid)).toBe('Z4-B04-03');
  });

  it('formats pending move references as "<AssetID> (Pending: <NewLocation>)" and commits on coin-test pass', () => {
    const state = createDefaultWorld();
    const machine = state.machines[0];
    const assetId = '1042';
    machine.assetId = assetId;
    const originalLocation = machine.floorLocation!;

    const targetX = 12;
    const targetY = 9;
    const expectedNewLocation = computeFloorLocation({ x: targetX, y: targetY }, state.grid);

    expect(moveMachine(state, machine.id, targetX, targetY)).toBe(true);
    const moved = state.machines.find((m) => m.id === machine.id)!;
    expect(moved.assetId).toBe(assetId);
    expect(moved.movePending).toBe(true);
    expect(moved.floorLocation).toBe(originalLocation);
    expect(moved.pendingFloorLocation).toBe(expectedNewLocation);
    expect(formatMachineLocationRef(moved)).toBe(`${assetId} (Pending: ${expectedNewLocation})`);

    expect(state.cabinetMoveLog?.length).toBe(1);
    expect(state.cabinetMoveLog?.[0]).toMatchObject({
      assetId,
      machineId: machine.id,
      fromLocation: originalLocation,
      toLocation: expectedNewLocation,
      status: 'pending',
    });

    // Simulate install completion -> coin test pass promotes pending location
    moved.pendingInstall = false;
    moved.state = 'IDLE';
    moved.needsCoinTest = true;
    const tech = state.techs.find((t) => t.role === 'lead_tech')!;
    const res = resolveCoinTest(state, moved.id, tech.id, () => 0.99);
    expect(res.passed).toBe(true);

    const committed = state.machines.find((m) => m.id === machine.id)!;
    expect(committed.assetId).toBe(assetId);
    expect(committed.movePending).toBe(false);
    expect(committed.pendingFloorLocation).toBeUndefined();
    expect(committed.floorLocation).toBe(expectedNewLocation);
    expect(formatMachineLocationRef(committed)).toBe(expectedNewLocation);

    expect(state.cabinetMoveLog?.length).toBe(2);
    expect(state.cabinetMoveLog?.[1]).toMatchObject({
      assetId,
      machineId: machine.id,
      fromLocation: originalLocation,
      toLocation: expectedNewLocation,
      status: 'completed',
    });

    // Ensure commitPendingCabinetMove is a no-op when no move is pending
    expect(commitPendingCabinetMove(state, committed)).toBe(committed);
  });

  it('preserves permanent assetId across storage and redeployment and backfills legacy saves', () => {
    const state = createDefaultWorld();
    const m = state.machines[1];
    m.state = 'IDLE';
    m.assignedTechId = null;
    const originalAssetId = m.assetId;

    expect(storeMachine(state, m.id)).toBe(true);
    // Simulate removal completion into storage
    const stored = state.machines.splice(
      state.machines.findIndex((x) => x.id === m.id),
      1,
    )[0];
    state.storedMachines.push(stored);

    expect(deployStoredMachine(state, m.id, 9, 9)).toBe(true);
    const redeployed = state.machines.find((x) => x.id === m.id)!;
    expect(redeployed.assetId).toBe(originalAssetId);
    expect(redeployed.movePending).toBe(true);

    // Backfill legacy machine missing assetId/floorLocation
    delete redeployed.assetId;
    delete redeployed.floorLocation;
    ensureMachineAssetIds(state);
    expect(redeployed.assetId).toMatch(/^\d{4,}$/);
    expect(redeployed.floorLocation).toBe(computeFloorLocation(redeployed.pos, state.grid));
  });
});
