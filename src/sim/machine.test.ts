import { describe, expect, it } from 'vitest';
import {
  MACHINE_TUNING,
  assignPatron,
  createMachine,
  setAwaitingInspector,
  setAwaitingPart,
  startDiagnosis,
  startReboot,
  startRepair,
  tickMachine,
  togglePower,
  triggerFault,
} from './machine';
import { FAULT_CATALOG, FAULTS_BY_ID } from './faults';
import type { FaultId } from './types';

describe('machine state machine', () => {
  it('createMachine starts in IDLE with zeroed timers and null references', () => {
    const machine = createMachine('cab-1', 3, 4);

    expect(machine.id).toBe('cab-1');
    expect(machine.pos).toEqual({ x: 3, y: 4 });
    expect(machine.state).toBe('IDLE');
    expect(machine.activeFaultId).toBeNull();
    expect(machine.patronId).toBeNull();
    expect(machine.assignedTechId).toBeNull();
    expect(machine.wear).toBe(0);
    expect(machine.faultRollElapsedSec).toBe(0);
    expect(machine.frustrationSec).toBe(0);
    expect(machine.rebootRemainingSec).toBe(0);
    expect(machine.totalRevenue).toBe(0);
  });

  it('transitions cleanly through the full part-required repair lifecycle', () => {
    let machine = createMachine('cab-2', 5, 5);

    machine = assignPatron(machine, 'patron-1');
    expect(machine.state).toBe('IN_USE');
    expect(machine.patronId).toBe('patron-1');

    machine = triggerFault(machine, 'TITO_PAPER_OUT');
    expect(machine.state).toBe('FAULTED');
    expect(machine.activeFaultId).toBe('TITO_PAPER_OUT');
    expect(machine.patronId).toBe('patron-1');

    machine = startDiagnosis(machine, 'tech-1');
    expect(machine.state).toBe('DIAGNOSING');
    expect(machine.assignedTechId).toBe('tech-1');

    expect(() => startRepair(machine, 'tech-1')).toThrow(/AWAITING_PART/);

    machine = setAwaitingPart(machine);
    expect(machine.state).toBe('AWAITING_PART');

    machine = startRepair(machine, 'tech-1');
    expect(machine.state).toBe('REPAIRING');

    machine = startReboot(machine);
    expect(machine.state).toBe('REBOOTING');
    expect(machine.assignedTechId).toBeNull();
    expect(machine.rebootRemainingSec).toBe(4);

    const tickResult = tickMachine(machine, 4);
    expect(tickResult.rebootCompleted).toBe(true);
    expect(tickResult.machine.state).toBe('IDLE');
    expect(tickResult.machine.activeFaultId).toBeNull();
    expect(tickResult.machine.patronId).toBeNull();
    expect(tickResult.machine.rebootRemainingSec).toBe(0);
  });

  it.each<{ faultId: FaultId; expectedRebootSec: number }>([
    { faultId: 'TITO_JAM', expectedRebootSec: 4 },
    { faultId: 'BILL_VAL_JAM', expectedRebootSec: 4 },
    { faultId: 'PSU_FAULT', expectedRebootSec: 8 },
    { faultId: 'RAM_CLEAR_TILT', expectedRebootSec: 8 },
  ])('reboots $faultId back to IDLE after $expectedRebootSec s', ({ faultId, expectedRebootSec }) => {
    let machine = createMachine('cab-reboot', 1, 1);
    machine = assignPatron(machine, 'patron-1');
    machine = triggerFault(machine, faultId);
    machine = startDiagnosis(machine, 'tech-1');
    if (FAULTS_BY_ID[faultId].requiredPart !== null) {
      machine = setAwaitingPart(machine);
    }
    if (FAULTS_BY_ID[faultId].requiresGamingBoard) {
      expect(() => startRepair(machine, 'tech-1')).toThrow(/Gaming Board/);
      machine = setAwaitingInspector(machine);
      expect(machine.state).toBe('AWAITING_INSPECTOR');
      expect(() => startRepair(machine, 'tech-1')).toThrow(/Gaming Board/);
      machine = { ...machine, inspectorCleared: true };
    }
    machine = startRepair(machine, 'tech-1');
    machine = startReboot(machine);

    expect(machine.state).toBe('REBOOTING');
    expect(machine.rebootRemainingSec).toBe(expectedRebootSec);

    const beforeDone = tickMachine(machine, expectedRebootSec - 0.1);
    expect(beforeDone.rebootCompleted).toBe(false);
    expect(beforeDone.machine.state).toBe('REBOOTING');
    expect(beforeDone.machine.rebootRemainingSec).toBeCloseTo(0.1, 5);

    const done = tickMachine(beforeDone.machine, 0.1);
    expect(done.rebootCompleted).toBe(true);
    expect(done.machine.state).toBe('IDLE');
    expect(done.machine.rebootRemainingSec).toBe(0);
    expect(Boolean(done.machine.inspectorCleared)).toBe(false);
  });

  it('togglePower disables and restores a cabinet cleanly without leaving invalid state', () => {
    const idle = createMachine('cab-pwr', 2, 2);
    const offFromIdle = togglePower(idle);
    expect(offFromIdle.state).toBe('POWERED_OFF');
    expect(offFromIdle.patronId).toBeNull();
    expect(offFromIdle.activeFaultId).toBeNull();

    const restored = togglePower(offFromIdle);
    expect(restored.state).toBe('IDLE');

    const inUse = assignPatron(restored, 'patron-9');
    const offFromUse = togglePower(inUse);
    expect(offFromUse.state).toBe('POWERED_OFF');
    expect(offFromUse.patronId).toBeNull();
    expect(offFromUse.assignedTechId).toBeNull();

    const faulted = triggerFault(inUse, 'DOOR_OPEN_TILT');
    expect(() => togglePower(faulted)).toThrow(/togglePower/);
  });

  it('enforces post-repair fault cooldown before automatic tilt rolls resume', () => {
    let machine = createMachine('cab-cool', 1, 1);
    machine = assignPatron(machine, 'patron-cool');
    machine = triggerFault(machine, 'TITO_JAM');
    machine = startDiagnosis(machine, 'tech-1');
    machine = startRepair(machine, 'tech-1');
    machine = startReboot(machine);

    const afterReboot = tickMachine(machine, 4);
    expect(afterReboot.rebootCompleted).toBe(true);
    expect(afterReboot.machine.faultCooldownRemainingSec).toBe(MACHINE_TUNING.postRepairCooldownSec);

    // Use rng = 0.02 (> jackpot chance per spin, < baseFaultChancePerRoll = 0.025)
    // so spins do not trigger a jackpot lockup while fault rolls would always tilt once active.
    const inUse = assignPatron(afterReboot.machine, 'patron-cool-2');
    const tiltRng = () => 0.02;
    const midCooldown = tickMachine(inUse, MACHINE_TUNING.postRepairCooldownSec - 0.5, tiltRng);
    expect(midCooldown.faultTriggered).toBeNull();
    expect(midCooldown.machine.state).toBe('IN_USE');
    expect(midCooldown.machine.faultCooldownRemainingSec).toBeCloseTo(0.5, 5);
    expect(midCooldown.machine.faultRollElapsedSec).toBe(0);

    const afterCooldown = tickMachine(
      midCooldown.machine,
      0.5 + MACHINE_TUNING.faultRollIntervalSec,
      tiltRng,
    );
    expect(afterCooldown.machine.faultCooldownRemainingSec).toBe(0);
    expect(afterCooldown.faultTriggered).not.toBeNull();
    expect(afterCooldown.machine.state).toBe('FAULTED');
  });

  it('keeps repair durations differentiated by fault severity', () => {
    const sev1 = FAULT_CATALOG.filter((f) => f.severity === 1);
    const sev2 = FAULT_CATALOG.filter((f) => f.severity === 2);
    const sev3 = FAULT_CATALOG.filter((f) => f.severity === 3);

    const minSev1 = Math.min(...sev1.map((f) => f.baseRepairSec));
    const maxSev2 = Math.max(...sev2.map((f) => f.baseRepairSec));
    const maxSev3 = Math.max(...sev3.map((f) => f.baseRepairSec));

    expect(minSev1).toBeGreaterThan(maxSev2);
    expect(minSev1).toBeGreaterThan(maxSev3);
  });
});
