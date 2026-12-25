import { describe, expect, it } from 'vitest';
import { assignPatron, triggerFault } from './machine';
import { appendMealEntry, ensureMachineMealAndMetrics } from './meal';
import {
  applyGamingFine,
  assignTechToMachine,
  cancelTechOverride,
  clearMachineOos,
  createDefaultWorld,
  getStatsSnapshot,
  orderPart,
  PARTS_TUNING,
  recallTechToFloor,
  scheduleInspector,
  sendTechToRest,
  setMachineOos,
  tickWorld,
} from './world';

describe('Out-of-Service state and staff action overrides', () => {
  it('tags and clears OUT_OF_SERVICE, releases patrons without rep loss, releases techs, and logs MEAL entries', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    const cab = assignPatron(state.machines[cabIdx], 'patron-1');
    state.machines[cabIdx] = triggerFault(cab, 'DOOR_OPEN_TILT');
    state.patrons.push({
      id: 'patron-1',
      x: cab.pos.x,
      y: cab.pos.y + 1,
      state: 'PLAYING',
      targetMachineId: cab.id,
      path: [],
      patience: 60,
      sessionRemainingSec: 40,
    });
    const repBefore = state.reputation;

    // Assign tech to cab-1 so we verify release on OOS
    expect(assignTechToMachine(state, green.id, 'cab-1')).toBe(true);
    expect(green.override).toEqual({ kind: 'ASSIGN_MACHINE', targetMachineId: 'cab-1' });

    expect(setMachineOos(state, 'cab-1', 'MANUAL')).toBe(true);
    const tagged = state.machines.find((m) => m.id === 'cab-1')!;
    expect(tagged.state).toBe('OUT_OF_SERVICE');
    expect(tagged.oosReason).toBe('MANUAL');
    expect(tagged.patronId).toBeNull();
    expect(state.reputation).toBe(repBefore);
    expect(state.patrons[0].state).toBe('LEAVING');
    expect(green.state).toBe('IDLE');
    expect(green.assignedTicketId).toBeNull();
    expect(green.override).toBeUndefined();
    expect(tagged.mealLog.some((e) => e.reason === 'TAG_OOS' && e.initials === 'PL' && e.note === 'MANUAL')).toBe(true);
    expect(getStatsSnapshot(state).faultedMachines).toBe(1);

    // Clearing OOS returns faulted machine to FAULTED and logs CLEAR_OOS
    expect(clearMachineOos(state, 'cab-1')).toBe(true);
    const cleared = state.machines.find((m) => m.id === 'cab-1')!;
    expect(cleared.state).toBe('FAULTED');
    expect(cleared.oosReason).toBeUndefined();
    expect(cleared.mealLog.some((e) => e.reason === 'CLEAR_OOS')).toBe(true);
  });

  it('auto-tags NO_PARTS when stock is empty, frees the tech, and auto-clears when parts arrive', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.knownFaults.BUTTON_STUCK = 100;
    state.techs = [green];
    state.partsInventory.BUTTON_PACK = { good: 0, broken: 0 };
    const rng = () => 0.99;

    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'BUTTON_STUCK');

    let sawNoPartsEvent = false;
    for (let step = 0; step < 250; step += 1) {
      tickWorld(state, 0.1, rng);
      for (const ev of state.events.splice(0)) {
        if (ev.text === 'OOS — NO PARTS') sawNoPartsEvent = true;
      }
      if (state.machines.find((m) => m.id === 'cab-1')?.state === 'OUT_OF_SERVICE') break;
    }

    const oosCab = state.machines.find((m) => m.id === 'cab-1')!;
    expect(sawNoPartsEvent).toBe(true);
    expect(oosCab.state).toBe('OUT_OF_SERVICE');
    expect(oosCab.oosReason).toBe('NO_PARTS');
    expect(green.state).toBe('IDLE');

    // Rush order arrival auto-clears OOS back to FAULTED
    expect(orderPart(state, 'BUTTON_PACK', 1, true)).not.toBeNull();
    for (let step = 0; step < Math.ceil((PARTS_TUNING.rushEtaSec + 2) * 10); step += 1) {
      tickWorld(state, 0.1, rng);
      const cur = state.machines.find((m) => m.id === 'cab-1')!;
      if (cur.state !== 'OUT_OF_SERVICE') break;
    }
    expect(state.machines.find((m) => m.id === 'cab-1')!.state).not.toBe('OUT_OF_SERVICE');
  });

  it('auto-clears AWAITING_BOARD OOS when the Gaming Board inspector arrives ON_SITE', () => {
    const state = createDefaultWorld();
    const rng = () => 0.99;
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'RAM_CLEAR_TILT');
    expect(setMachineOos(state, 'cab-1', 'AWAITING_BOARD')).toBe(true);

    expect(scheduleInspector(state, 'EMERGENCY')).toBe(true);
    for (let step = 0; step < 250; step += 1) {
      tickWorld(state, 0.1, rng);
      if (state.inspector.status === 'ON_SITE') break;
    }

    expect(state.inspector.status).toBe('ON_SITE');
    expect(state.machines.find((m) => m.id === 'cab-1')!.state).not.toBe('OUT_OF_SERVICE');
  });

  it('supports FORCE_REST, RETURN_TO_FLOOR recall, and cancelTechOverride', () => {
    const state = createDefaultWorld();
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;

    expect(sendTechToRest(state, green.id)).toBe(true);
    expect(green.state).toBe('RESTING');
    expect(green.override).toEqual({ kind: 'FORCE_REST' });

    expect(recallTechToFloor(state, green.id)).toBe(true);
    expect(green.state).toBe('IDLE');
    expect(green.override).toEqual({ kind: 'RETURN_TO_FLOOR' });

    expect(cancelTechOverride(state, green.id)).toBe(true);
    expect(green.override).toBeUndefined();
    expect(cancelTechOverride(state, green.id)).toBe(false);

    // Override dispatches lead_tech straight onto a faulted cabinet
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cabIdx] = triggerFault(state.machines[cabIdx], 'DOOR_OPEN_TILT');
    expect(assignTechToMachine(state, lead.id, 'cab-1')).toBe(true);
    expect(lead.state).toBe('WALKING_TO_CABINET');
    expect(lead.override).toEqual({ kind: 'ASSIGN_MACHINE', targetMachineId: 'cab-1' });
  });

  it('expires ASSIGN_MACHINE once tilt is repaired and claims next queued ticket, and expires RETURN_TO_FLOOR above low stamina', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    state.techs = [lead];
    lead.stamina = 90;

    // RETURN_TO_FLOOR expires immediately on tick when stamina >= lowStaminaThreshold
    expect(sendTechToRest(state, lead.id)).toBe(true);
    expect(recallTechToFloor(state, lead.id)).toBe(true);
    expect(lead.override).toEqual({ kind: 'RETURN_TO_FLOOR' });
    tickWorld(state, 0.1, () => 0.99);
    expect(lead.override).toBeUndefined();

    // ASSIGN_MACHINE expires once cab-1 is repaired, and lead immediately picks up cab-2
    const cab1Idx = state.machines.findIndex((m) => m.id === 'cab-1');
    const cab2Idx = state.machines.findIndex((m) => m.id === 'cab-2');
    state.machines[cab1Idx] = triggerFault(state.machines[cab1Idx], 'DOOR_OPEN_TILT');
    state.machines[cab2Idx] = triggerFault(state.machines[cab2Idx], 'DOOR_OPEN_TILT');
    expect(assignTechToMachine(state, lead.id, 'cab-1')).toBe(true);
    expect(lead.override).toEqual({ kind: 'ASSIGN_MACHINE', targetMachineId: 'cab-1' });

    for (let step = 0; step < 500; step += 1) {
      tickWorld(state, 0.1, () => 0.99);
      const cab1 = state.machines.find((m) => m.id === 'cab-1')!;
      if (cab1.state === 'REBOOTING' || cab1.state === 'IDLE') break;
    }
    expect(lead.override).toBeUndefined();
    expect(['REBOOTING', 'IDLE']).toContain(state.machines.find((m) => m.id === 'cab-1')!.state);

    tickWorld(state, 0.1, () => 0.99);
    expect(lead.assignedTicketId).not.toBeNull();
    const ticket = state.tickets.find((t) => t.id === lead.assignedTicketId)!;
    expect(ticket.machineId).toBe('cab-2');
    expect(lead.override).toBeUndefined();
  });

  it('tags major Gaming fines as GAMING_SHUTDOWN with oosDetail, migrates legacy saves, and clears detail on restore', () => {
    const state = createDefaultWorld();
    applyGamingFine(state, 'major', 'Repeat audit miss', 'cab-1');
    const shut = state.machines.find((m) => m.id === 'cab-1')!;
    expect(shut.state).toBe('OUT_OF_SERVICE');
    expect(shut.oosReason).toBe('GAMING_SHUTDOWN');
    expect(shut.oosDetail).toContain('Repeat audit miss');
    expect(shut.mealLog.some((e) => e.reason === 'TAG_OOS' && e.initials === 'GB' && e.authorRole === 'inspector')).toBe(true);

    expect(clearMachineOos(state, 'cab-1')).toBe(true);
    const restored = state.machines.find((m) => m.id === 'cab-1')!;
    expect(restored.oosReason).toBeUndefined();
    expect(restored.oosDetail).toBeUndefined();

    // Legacy save migration: OUT_OF_SERVICE + MANUAL preceded by GAMING_FINE
    const legacy = {
      ...state.machines.find((m) => m.id === 'cab-2')!,
      state: 'OUT_OF_SERVICE' as const,
      oosReason: 'MANUAL' as const,
      oosDetail: undefined,
      mealLog: [],
    };
    appendMealEntry(legacy, {
      timestampSec: 12,
      initials: 'GB',
      role: 'inspector',
      reason: 'GAMING_FINE',
      note: 'MAJOR fine -$5000: Legacy shutdown',
    });
    appendMealEntry(legacy, {
      timestampSec: 12,
      initials: 'PL',
      role: 'player',
      reason: 'TAG_OOS',
      note: 'MANUAL',
    });
    const migrated = ensureMachineMealAndMetrics(legacy);
    expect(migrated.oosReason).toBe('GAMING_SHUTDOWN');
    expect(migrated.oosDetail).toBe('MAJOR fine -$5000: Legacy shutdown');
  });
});
