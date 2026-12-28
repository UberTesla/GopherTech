import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Machine, SimRadioEvent, SimState, SlotTech, Ticket } from '../sim/types';
import { createDefaultWorld } from '../sim/world';
import {
  createLiveRadioCoordinator,
  hasAnyRepairTechOnShift,
  isMachineTerminalForRadio,
  resolveRespondingTechForMachine,
} from './liveRadioCoordinator';
import {
  clearLastRadioAbort,
  formatLastRadioAbort,
  getLastRadioAbort,
  recordRadioAbort,
} from './radioAudio';
import type { CancelRadioExchangeOptions, RadioExchangeOptions } from './radioAudio';
import { runRadioExchangeScript } from './radioExchange';
import { clearVoiceQueue, enqueueVoiceTurn } from './voiceQueue';

interface MockExchangeState {
  opts: RadioExchangeOptions;
  softCancelled: boolean;
  hardCancelled: boolean;
  completed: boolean;
  currentTurnIndex: number;
  abortRecorded: boolean;
  active: boolean;
  playedTurns: (1 | 2 | 3 | 4)[];
  confirmed: boolean;
  hardStops: number;
  pendingRun: Promise<void>;
}

function makeHarness(state: SimState) {
  const exchanges = new Map<string, MockExchangeState>();
  const cancelCalls: { id: string; opts?: CancelRadioExchangeOptions }[] = [];
  const callCalls: string[] = [];
  let hardStopCalls = 0;
  let onTurn1Started: (() => void) | null = null;
  let releaseTurn1: (() => void) | null = null;
  let onTurn1Finished: (() => void) | null = null;

  const isExchangeActive = (id: string): boolean => {
    const ex = exchanges.get(id);
    return Boolean(ex && ex.active && !ex.completed && !ex.hardCancelled);
  };

  const attachTech = (id: string, tech: { staffId?: string; name?: string; voiceId?: string | null }) => {
    const ex = exchanges.get(id);
    if (!ex || ex.completed) return false;
    void tech;
    return true;
  };

  const cancelExchange = (id: string, opts?: CancelRadioExchangeOptions) => {
    cancelCalls.push({ id, opts });
    const ex = exchanges.get(id);
    if (!ex) return;
    if (!ex.abortRecorded) {
      ex.abortRecorded = true;
      recordRadioAbort({
        exchangeId: id,
        ticketId: ex.opts.ticketId ?? null,
        machineId: ex.opts.machineId ?? null,
        turnIndex: ex.currentTurnIndex,
        reason: opts?.reason ?? 'cancelled',
        caller: opts?.caller ?? 'cancelRadioExchange',
      });
    }
    if (opts?.mode === 'hard') {
      ex.hardCancelled = true;
      ex.hardStops += 1;
      ex.active = false;
      ex.completed = true;
      ex.opts.onComplete?.();
    } else {
      ex.softCancelled = true;
    }
  };

  const speakExchange = (opts: RadioExchangeOptions): Promise<void> => {
    const record: MockExchangeState = {
      opts,
      softCancelled: false,
      hardCancelled: false,
      completed: false,
      currentTurnIndex: 0,
      abortRecorded: false,
      active: true,
      playedTurns: [],
      confirmed: false,
      hardStops: 0,
      pendingRun: Promise.resolve(),
    };
    exchanges.set(opts.exchangeId, record);

    let currentTech = opts.tech ?? null;
    let passedTurn2 = false;

    const run = async (): Promise<void> => {
      try {
        const res = await runRadioExchangeScript({
          startAtTurn: opts.startAtTurn,
          isCancelled: () =>
            record.hardCancelled ||
            record.softCancelled ||
            (opts.isStillRelevant ? !opts.isStillRelevant() : false),
          hasTech: () => {
            if (passedTurn2 && currentTech) return true;
            if (!currentTech) currentTech = opts.resolveTech?.() ?? null;
            const avail = opts.hasAvailableTech ? opts.hasAvailableTech() : true;
            if (!currentTech || !avail) {
              if (!record.abortRecorded) {
                record.abortRecorded = true;
                recordRadioAbort({
                  exchangeId: opts.exchangeId,
                  ticketId: opts.ticketId ?? null,
                  machineId: opts.machineId ?? null,
                  turnIndex: record.currentTurnIndex,
                  reason: 'no_tech_on_shift',
                  caller: 'speakRadioExchange.hasTech',
                });
              }
              return false;
            }
            return true;
          },
          sleep: async () => undefined,
          getTurn1To2PauseMs: () => 0,
          getTurn2To3PauseMs: () => 0,
          getTurn3To4PauseMs: () => 0,
          playTurn: async (turn) => {
            record.currentTurnIndex = turn;
            if (turn === 2) passedTurn2 = true;
            if (turn === 1 && releaseTurn1) {
              onTurn1Started?.();
              await new Promise<void>((resolve) => {
                releaseTurn1 = resolve;
              });
              // Soft cancel must NEVER abort an actively speaking turn.
              expect(record.hardStops).toBe(0);
              onTurn1Finished?.();
            }
            record.playedTurns.push(turn);
          },
          onConfirmed: () => {
            record.confirmed = true;
            opts.onConfirmed?.();
          },
        });
        record.playedTurns = [...res.playedTurns];
        record.confirmed = res.confirmed;
      } finally {
        record.active = false;
        record.completed = true;
        opts.onComplete?.();
      }
    };

    record.pendingRun = run();
    return record.pendingRun;
  };

  const coordinator = createLiveRadioCoordinator({
    getState: () => state,
    resolveVoice: (staffId) => (staffId ? `voice_${staffId}` : null),
    speakExchange,
    speakCall: async (text) => {
      callCalls.push(text);
    },
    cancelExchange,
    attachTech,
    isExchangeActive,
    stopRadioCalls: () => {
      hardStopCalls += 1;
    },
  });

  return {
    coordinator,
    exchanges,
    cancelCalls,
    callCalls,
    getHardStopCalls: () => hardStopCalls,
    holdTurn1: () => {
      let startedResolve!: () => void;
      let finishResolve!: () => void;
      const started = new Promise<void>((r) => {
        startedResolve = r;
      });
      const finished = new Promise<void>((r) => {
        finishResolve = r;
      });
      onTurn1Started = () => startedResolve();
      onTurn1Finished = () => finishResolve();
      releaseTurn1 = () => undefined;
      return {
        started,
        finished,
        release: () => releaseTurn1?.(),
      };
    },
  };
}

function makeTicket(machine: Machine, overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: `t-${machine.id}`,
    machineId: machine.id,
    faultId: 'BILL_VAL_JAM',
    severity: 2,
    status: 'OPEN',
    assignedTechId: null,
    createdAtSec: 0,
    ...overrides,
  };
}

function makeCallTechEvent(machine: Machine, attendant: SlotTech, id = 'call-1'): SimRadioEvent {
  return {
    id,
    kind: 'call_tech',
    machineId: machine.id,
    themeName: machine.themeName,
    faultId: 'BILL_VAL_JAM',
    speakerStaffId: attendant.id,
    speakerName: attendant.name,
    speakerRole: attendant.role,
  };
}

describe('Task 52.1: live 4-part radio coordinator & soft-cancel regression tests', () => {
  afterEach(() => {
    clearLastRadioAbort();
    clearVoiceQueue();
    vi.restoreAllMocks();
  });

  it('completes all 4 turns when assignedTechId starts null and a tech is assigned before Turn 2', async () => {
    const state = createDefaultWorld();
    const machine = state.machines[0];
    machine.state = 'FAULTED';
    machine.activeFaultId = 'BILL_VAL_JAM';
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const tech = state.techs.find((t) => t.role === 'lead_tech' || t.role === 'green_tech')!;
    const ticket = makeTicket(machine, { assignedTechId: null, triageStatus: 'CALLED_TECH' });
    state.tickets = [ticket];

    const h = makeHarness(state);
    const gate = h.holdTurn1();
    h.coordinator.handleRadioEvent(makeCallTechEvent(machine, attendant, 'call-delayed'));

    await gate.started;
    // Assign the responding tech after Turn 1 begins, before Turn 2 resolves.
    ticket.assignedTechId = tech.id;
    ticket.status = 'ASSIGNED';
    gate.release();

    const ex = h.exchanges.get('call-delayed')!;
    await ex.pendingRun;

    expect(ex.playedTurns).toEqual([1, 2, 3, 4]);
    expect(ex.confirmed).toBe(true);
    expect(getLastRadioAbort()).toBeNull();
  });

  it('never aborts during open -> assigned -> en_route -> repairing -> resolved or tech re-claim', async () => {
    const state = createDefaultWorld();
    const machine = state.machines[0];
    machine.state = 'FAULTED';
    machine.activeFaultId = 'BILL_VAL_JAM';
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const tech = state.techs.find((t) => t.role === 'lead_tech' || t.role === 'green_tech')!;
    const ticket = makeTicket(machine, { assignedTechId: null, triageStatus: 'CALLED_TECH' });
    state.tickets = [ticket];

    const h = makeHarness(state);
    const gate = h.holdTurn1();
    h.coordinator.handleRadioEvent(makeCallTechEvent(machine, attendant, 'call-lifecycle'));
    await gate.started;

    // Step through every normal dispatch/repair state including RESOLVED.
    ticket.status = 'ASSIGNED';
    ticket.assignedTechId = tech.id;
    h.coordinator.syncFloorState();

    machine.state = 'DIAGNOSING';
    h.coordinator.syncFloorState();

    machine.state = 'REPAIRING';
    h.coordinator.syncFloorState();

    // Tech re-claim / duplicate tech_roger event must NOT cancel or duplicate.
    h.coordinator.handleRadioEvent({
      id: 'roger-dup',
      callId: 'call-lifecycle',
      kind: 'tech_roger',
      machineId: machine.id,
      faultId: 'BILL_VAL_JAM',
      speakerStaffId: tech.id,
      speakerName: tech.name,
      speakerRole: tech.role,
      callerStaffId: attendant.id,
    });

    machine.state = 'REBOOTING';
    h.coordinator.syncFloorState();

    ticket.status = 'RESOLVED';
    machine.state = 'IDLE';
    machine.activeFaultId = null;
    h.coordinator.syncFloorState();

    expect(isMachineTerminalForRadio(state, machine.id)).toBe(false);
    expect(h.cancelCalls).toEqual([]);
    expect(h.callCalls).toEqual([]);

    gate.release();
    const ex = h.exchanges.get('call-lifecycle')!;
    await ex.pendingRun;

    expect(ex.playedTurns).toEqual([1, 2, 3, 4]);
    expect(ex.confirmed).toBe(true);
    expect(ex.hardStops).toBe(0);
    expect(getLastRadioAbort()).toBeNull();
  });

  it('soft-cancels on OOS during Turn 1: lets Turn 1 finish, drops Turns 2-4, and logs abort metadata', async () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const state = createDefaultWorld();
    const machine = state.machines[0];
    machine.state = 'FAULTED';
    machine.activeFaultId = 'BILL_VAL_JAM';
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const ticket = makeTicket(machine, { triageStatus: 'CALLED_TECH' });
    state.tickets = [ticket];

    const h = makeHarness(state);
    const gate = h.holdTurn1();
    h.coordinator.handleRadioEvent(makeCallTechEvent(machine, attendant, 'call-oos'));
    await gate.started;

    // Place cabinet Out of Service mid-Turn 1.
    machine.state = 'OUT_OF_SERVICE';
    machine.oosReason = 'MANUAL';
    h.coordinator.syncFloorState();

    const ex = h.exchanges.get('call-oos')!;
    expect(ex.softCancelled).toBe(true);
    expect(ex.hardCancelled).toBe(false);
    expect(ex.hardStops).toBe(0);

    // Release Turn 1 and verify it finishes cleanly while Turns 2-4 are dropped.
    gate.release();
    await gate.finished;
    await ex.pendingRun;

    expect(ex.playedTurns).toEqual([1]);
    expect(ex.confirmed).toBe(false);

    const abort = getLastRadioAbort();
    expect(abort).not.toBeNull();
    expect(abort?.reason).toBe('cabinet_oos');
    expect(abort?.caller).toBe('liveRadioCoordinator.syncFloorState');
    expect(abort?.turnIndex).toBe(1);
    expect(abort?.machineId).toBe(machine.id);
    expect(abort?.ticketId).toBe(ticket.id);
    expect(formatLastRadioAbort(abort)).toBe(
      'cabinet_oos via liveRadioCoordinator.syncFloorState @ T1',
    );
    expect(debugSpy).toHaveBeenCalledWith(
      '[radio-abort]',
      expect.objectContaining({
        exchangeId: 'call-oos',
        machineId: machine.id,
        ticketId: ticket.id,
        turnIndex: 1,
        reason: 'cabinet_oos',
        caller: 'liveRadioCoordinator.syncFloorState',
      }),
    );
  });

  it('ignores duplicate dispatch events for the same machineId while an exchange is active', async () => {
    const state = createDefaultWorld();
    const machine = state.machines[0];
    machine.state = 'FAULTED';
    machine.activeFaultId = 'BILL_VAL_JAM';
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const ticket = makeTicket(machine, { triageStatus: 'CALLED_TECH' });
    state.tickets = [ticket];

    const h = makeHarness(state);
    const gate = h.holdTurn1();
    h.coordinator.handleRadioEvent(makeCallTechEvent(machine, attendant, 'call-first'));
    await gate.started;

    // Duplicate call_tech & direct fault for the same cabinet must be ignored without stopping.
    h.coordinator.handleRadioEvent(makeCallTechEvent(machine, attendant, 'call-dup'));
    h.coordinator.handleMachineFaulted(machine);

    expect(h.exchanges.size).toBe(1);
    expect(h.cancelCalls).toEqual([]);
    expect(h.getHardStopCalls()).toBe(0);

    gate.release();
    await h.exchanges.get('call-first')!.pendingRun;
    expect(h.exchanges.get('call-first')!.playedTurns).toEqual([1, 2, 3, 4]);
  });

  it('skips Turns 2 and 4 only when zero repair techs are on shift (resting techs remain eligible)', async () => {
    const state = createDefaultWorld();
    const machine = state.machines[0];
    machine.state = 'FAULTED';
    machine.activeFaultId = 'BILL_VAL_JAM';
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    const repairTechs = state.techs.filter(
      (t) => t.role === 'lead_tech' || t.role === 'green_tech',
    );
    // Resting-only repair techs still count as on shift.
    for (const t of repairTechs) {
      t.state = 'RESTING';
      t.clockedOut = false;
      t.suspended = false;
    }
    expect(hasAnyRepairTechOnShift(state)).toBe(true);
    expect(resolveRespondingTechForMachine(state, machine.id, () => 'af_heart')).not.toBeNull();

    // Clock out all repair techs -> zero techs on shift skips Turn 2 & Turn 4 cleanly.
    for (const t of repairTechs) {
      t.clockedOut = true;
    }
    expect(hasAnyRepairTechOnShift(state)).toBe(false);
    state.tickets = [makeTicket(machine, { triageStatus: 'CALLED_TECH' })];

    const h = makeHarness(state);
    h.coordinator.handleRadioEvent(makeCallTechEvent(machine, attendant, 'call-no-tech'));
    const ex = h.exchanges.get('call-no-tech')!;
    await ex.pendingRun;

    expect(ex.playedTurns).toEqual([1, 3]);
    expect(ex.confirmed).toBe(false);
    expect(getLastRadioAbort()?.reason).toBe('no_tech_on_shift');
    expect(getLastRadioAbort()?.caller).toBe('speakRadioExchange.hasTech');
  });

  it('queues a second live call on another machine and incoming PA behind the active exchange', async () => {
    clearVoiceQueue();
    const order: string[] = [];

    const first = enqueueVoiceTurn({
      channel: 'radio',
      priority: 'low',
      exchangeId: 'cab-1-call',
      run: async () => {
        order.push('cab1-start');
        await new Promise((r) => setTimeout(r, 15));
        order.push('cab1-end');
      },
    });
    const pa = enqueueVoiceTurn({
      channel: 'pa',
      priority: 'high',
      run: async () => {
        order.push('pa');
      },
    });
    const second = enqueueVoiceTurn({
      channel: 'radio',
      priority: 'low',
      exchangeId: 'cab-2-call',
      run: async () => {
        order.push('cab2');
      },
    });

    await Promise.all([first, pa, second]);
    expect(order).toEqual(['cab1-start', 'cab1-end', 'pa', 'cab2']);
  });
});
