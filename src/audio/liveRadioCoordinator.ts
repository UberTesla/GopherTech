import { isAttendantFirstDispatchEnabled } from '../sim/dispatchConfig';
import { getActiveFloorEvents } from '../sim/floorEventConfig';
import { manhattanDistance } from '../sim/pathfinding';
import { completeRadioDispatchCall, selectRadioCallFormat } from '../sim/radio/radioCallWeighting';
import { isSupportRole } from '../sim/roomConfig';
import type { Machine, SimRadioEvent, SimState, SlotTech, Ticket } from '../sim/types';
import { buildFourPartRadioExchange } from './radioExchange';
import { formatMachineLocationRef } from '../sim/world/assetLocations';
import type {
  CancelRadioExchangeOptions,
  RadioCallOptions,
  RadioExchangeOptions,
  RadioExchangeTechInfo,
} from './radioAudio';

export interface ActiveMachineExchangeEntry {
  readonly exchangeId: string;
  readonly ticketId: string | null;
}

export interface LiveRadioCoordinatorDeps {
  readonly getState: () => SimState;
  readonly resolveVoice: (staffId?: string, avoidStaffId?: string) => string | null;
  readonly speakExchange: (opts: RadioExchangeOptions) => Promise<void>;
  readonly speakCall: (text: string, opts?: RadioCallOptions) => Promise<void>;
  readonly cancelExchange: (exchangeId: string, opts?: CancelRadioExchangeOptions) => void;
  readonly attachTech: (exchangeId: string, tech: RadioExchangeTechInfo) => boolean;
  readonly isExchangeActive: (exchangeId: string) => boolean;
  readonly stopRadioCalls: (reason?: string, caller?: string) => void;
  readonly getQueueDepth?: () => number;
  readonly rng?: () => number;
}

export interface LiveRadioCoordinator {
  readonly handleMachineFaulted: (machine: Machine) => void;
  readonly handleRadioEvent: (ev: SimRadioEvent) => void;
  readonly handleManualDispatch: (
    techId: string,
    machineId: string,
    machineBefore: Machine | undefined,
    techBefore: SlotTech | undefined,
    openTicketBefore: Ticket | undefined,
  ) => void;
  readonly syncFloorState: () => void;
  readonly hardStopAll: (reason: string, caller: string) => void;
  readonly getActiveExchangeForMachine: (machineId: string) => ActiveMachineExchangeEntry | undefined;
}

const MAX_HANDLED_RADIO_CONFIRM_IDS = 100;

export function isFieldRepairTechOnShift(tech: SlotTech): boolean {
  return (
    tech.role !== 'attendant' &&
    tech.role !== 'bench_tech' &&
    !isSupportRole(tech.role) &&
    !tech.suspended &&
    !tech.clockedOut
  );
}

export function hasAnyRepairTechOnShift(state: Pick<SimState, 'techs'>): boolean {
  return state.techs.some(isFieldRepairTechOnShift);
}

/**
 * Only explicit OOS (or removed cabinet) terminates a live radio exchange.
 * Normal dispatch transitions (open -> assigned -> en_route -> diagnosing ->
 * repairing -> rebooting -> resolved) never cut an exchange short.
 */
export function isMachineTerminalForRadio(
  state: Pick<SimState, 'machines'>,
  machineId: string,
): boolean {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) return true;
  return machine.state === 'OUT_OF_SERVICE';
}

export function resolveRespondingTechForMachine(
  state: Pick<SimState, 'techs' | 'tickets' | 'machines'>,
  machineId: string,
  resolveVoice: (staffId?: string, avoidStaffId?: string) => string | null,
  avoidStaffId?: string,
): RadioExchangeTechInfo | null {
  const openTicket = state.tickets.find((t) => t.machineId === machineId && t.status !== 'RESOLVED');
  let chosen = openTicket?.assignedTechId
    ? state.techs.find((t) => t.id === openTicket.assignedTechId && isFieldRepairTechOnShift(t))
    : undefined;

  const machine = state.machines.find((m) => m.id === machineId);
  const pickNearest = (candidates: SlotTech[]): SlotTech | undefined => {
    if (candidates.length === 0) return undefined;
    if (!machine) return candidates[0];
    return [...candidates].sort(
      (a, b) => manhattanDistance(a.pos, machine.pos) - manhattanDistance(b.pos, machine.pos),
    )[0];
  };

  if (!chosen) {
    chosen = pickNearest(state.techs.filter((t) => isFieldRepairTechOnShift(t) && t.state === 'IDLE'));
  }
  if (!chosen) {
    chosen = pickNearest(
      state.techs.filter((t) => isFieldRepairTechOnShift(t) && t.state !== 'RESTING'),
    );
  }
  if (!chosen) {
    // Only skip Turn 2/4 when zero repair techs are on shift; keep resting on-shift techs eligible.
    chosen = pickNearest(state.techs.filter(isFieldRepairTechOnShift));
  }
  if (!chosen) return null;

  return {
    staffId: chosen.id,
    name: chosen.name,
    voiceId: resolveVoice(chosen.id, avoidStaffId),
  };
}

export function createLiveRadioCoordinator(deps: LiveRadioCoordinatorDeps): LiveRadioCoordinator {
  const activeMachineExchanges = new Map<string, ActiveMachineExchangeEntry>();
  const handledConfirmCallIds = new Set<string>();
  let directExchangeSeq = 0;

  const recordHandledConfirm = (callId: string): void => {
    if (!callId || handledConfirmCallIds.has(callId)) return;
    handledConfirmCallIds.add(callId);
    if (handledConfirmCallIds.size > MAX_HANDLED_RADIO_CONFIRM_IDS) {
      const oldest = handledConfirmCallIds.values().next().value;
      if (oldest !== undefined) handledConfirmCallIds.delete(oldest);
    }
  };

  const cleanupEntry = (machineId: string, exchangeId: string): void => {
    if (activeMachineExchanges.get(machineId)?.exchangeId === exchangeId) {
      activeMachineExchanges.delete(machineId);
    }
    completeRadioDispatchCall(deps.getState(), exchangeId, machineId);
  };

  const isMachineLive = (machineId: string): boolean =>
    !isMachineTerminalForRadio(deps.getState(), machineId);

  const handleMachineFaulted = (machine: Machine): void => {
    const state = deps.getState();
    const ticket = state.tickets.find((t) => t.machineId === machine.id && t.status !== 'RESOLVED');
    if (!ticket || ticket.radioCallId) return;
    if (ticket.triageStatus === 'PENDING_ATTENDANT' || ticket.triageStatus === 'CALLED_TECH') return;
    const directExpected =
      !isAttendantFirstDispatchEnabled(state) ||
      (!ticket.triageStatus && ticket.assignedRole !== 'attendant');
    if (!directExpected) return;

    const existing = activeMachineExchanges.get(machine.id);
    if (existing && deps.isExchangeActive(existing.exchangeId)) return;

    const format = selectRadioCallFormat(
      {
        queuedRadioCalls: Math.max(activeMachineExchanges.size, deps.getQueueDepth?.() ?? 0),
        activeEvents: getActiveFloorEvents(state),
      },
      deps.rng,
    );
    ticket.radioCallFormat = format;
    directExchangeSeq += 1;
    const exchangeId = `direct-fault-${directExchangeSeq}`;
    activeMachineExchanges.set(machine.id, { exchangeId, ticketId: ticket.id });
    void deps.speakExchange({
      exchangeId,
      ticketId: ticket.id,
      machineId: machine.id,
      locationTag: formatMachineLocationRef(machine),
      format,
      callerName: null,
      resolveTech: () =>
        resolveRespondingTechForMachine(deps.getState(), machine.id, deps.resolveVoice),
      hasAvailableTech: () => hasAnyRepairTechOnShift(deps.getState()),
      themeName: machine.themeName,
      spokenName: machine.spokenName,
      faultId: machine.activeFaultId,
      isStillRelevant: () => isMachineLive(machine.id),
      onComplete: () => cleanupEntry(machine.id, exchangeId),
    });
  };

  const handleRadioEvent = (ev: SimRadioEvent): void => {
    const state = deps.getState();
    if (ev.kind === 'call_tech') {
      const existing = activeMachineExchanges.get(ev.machineId);
      if (existing && deps.isExchangeActive(existing.exchangeId)) {
        // Duplicate/follow-up dispatch event while an exchange is already live: ignore cleanly.
        return;
      }
      const openTicket = state.tickets.find(
        (t) => t.machineId === ev.machineId && t.status !== 'RESOLVED',
      );
      const format = selectRadioCallFormat(
        {
          queuedRadioCalls: Math.max(activeMachineExchanges.size, deps.getQueueDepth?.() ?? 0),
          activeEvents: getActiveFloorEvents(state),
        },
        deps.rng,
      );
      if (openTicket) {
        openTicket.radioCallFormat = format;
      }
      const evMachine = state.machines.find((m) => m.id === ev.machineId);
      activeMachineExchanges.set(ev.machineId, {
        exchangeId: ev.id,
        ticketId: openTicket?.id ?? null,
      });
      void deps.speakExchange({
        exchangeId: ev.id,
        ticketId: openTicket?.id ?? null,
        machineId: ev.machineId,
        locationTag: evMachine ? formatMachineLocationRef(evMachine) : null,
        format,
        callerStaffId: ev.speakerStaffId,
        callerName: ev.speakerName,
        callerVoiceId: deps.resolveVoice(ev.speakerStaffId),
        resolveTech: () =>
          resolveRespondingTechForMachine(
            deps.getState(),
            ev.machineId,
            deps.resolveVoice,
            ev.speakerStaffId,
          ),
        hasAvailableTech: () => hasAnyRepairTechOnShift(deps.getState()),
        themeName: ev.themeName,
        spokenName: ev.spokenName,
        faultId: ev.faultId,
        isStillRelevant: () => isMachineLive(ev.machineId),
        onConfirmed: () => recordHandledConfirm(ev.id),
        onComplete: () => cleanupEntry(ev.machineId, ev.id),
      });
      return;
    }

    // ev.kind === 'tech_roger'
    const techInfo: RadioExchangeTechInfo = {
      staffId: ev.speakerStaffId,
      name: ev.speakerName,
      voiceId: deps.resolveVoice(ev.speakerStaffId, ev.callerStaffId),
    };

    // Match active exchange by callId first, then by machineId so legacy Roger guards
    // never overwrite or self-cancel an active 4-part exchange on the same cabinet.
    const activeByMachine = activeMachineExchanges.get(ev.machineId);
    const targetExchangeId =
      ev.callId && deps.isExchangeActive(ev.callId)
        ? ev.callId
        : activeByMachine && deps.isExchangeActive(activeByMachine.exchangeId)
          ? activeByMachine.exchangeId
          : null;

    if (targetExchangeId) {
      deps.attachTech(targetExchangeId, techInfo);
      return;
    }

    if (ev.callId && handledConfirmCallIds.has(ev.callId)) return;
    if (ev.callId) recordHandledConfirm(ev.callId);
    if (!isMachineLive(ev.machineId)) return;

    const ex = buildFourPartRadioExchange({
      techName: ev.speakerName,
      themeName: ev.themeName,
      spokenName: ev.spokenName,
      faultId: ev.faultId,
    });
    const rogerMachine = deps.getState().machines.find((m) => m.id === ev.machineId);
    void deps.speakCall(ex.turns[3].text, {
      voiceId: techInfo.voiceId,
      speakerName: ex.techLabel,
      machineId: ev.machineId,
      locationTag: rogerMachine ? formatMachineLocationRef(rogerMachine) : null,
      isStillRelevant: () => isMachineLive(ev.machineId),
    });
  };

  const handleManualDispatch = (
    _techId: string,
    machineId: string,
    machineBefore: Machine | undefined,
    techBefore: SlotTech | undefined,
    openTicketBefore: Ticket | undefined,
  ): void => {
    if (!techBefore || !machineBefore || !isFieldRepairTechOnShift(techBefore)) return;
    if (machineBefore.state === 'OUT_OF_SERVICE') return;

    const techInfo: RadioExchangeTechInfo = {
      staffId: techBefore.id,
      name: techBefore.name,
      voiceId: deps.resolveVoice(techBefore.id),
    };
    const existing = activeMachineExchanges.get(machineId);
    if (existing && deps.isExchangeActive(existing.exchangeId)) {
      deps.attachTech(existing.exchangeId, techInfo);
      return;
    }
    if (openTicketBefore && !openTicketBefore.radioCallId && machineBefore.state === 'FAULTED') {
      directExchangeSeq += 1;
      const exchangeId = `manual-dispatch-${directExchangeSeq}`;
      activeMachineExchanges.set(machineId, { exchangeId, ticketId: openTicketBefore.id });
      void deps.speakExchange({
        exchangeId,
        ticketId: openTicketBefore.id,
        machineId,
        locationTag: formatMachineLocationRef(machineBefore),
        startAtTurn: 3,
        callerName: null,
        tech: techInfo,
        themeName: machineBefore.themeName,
        spokenName: machineBefore.spokenName,
        faultId: machineBefore.activeFaultId,
        isStillRelevant: () => isMachineLive(machineId),
        onComplete: () => cleanupEntry(machineId, exchangeId),
      });
    }
  };

  const syncFloorState = (): void => {
    const state = deps.getState();
    for (const [machineId, entry] of activeMachineExchanges.entries()) {
      if (!deps.isExchangeActive(entry.exchangeId)) {
        activeMachineExchanges.delete(machineId);
        continue;
      }
      if (isMachineTerminalForRadio(state, machineId)) {
        deps.cancelExchange(entry.exchangeId, {
          mode: 'soft',
          reason: 'cabinet_oos',
          caller: 'liveRadioCoordinator.syncFloorState',
        });
        activeMachineExchanges.delete(machineId);
        completeRadioDispatchCall(state, entry.exchangeId, machineId);
      }
    }
  };

  const hardStopAll = (reason: string, caller: string): void => {
    handledConfirmCallIds.clear();
    const state = deps.getState();
    for (const [machineId, entry] of activeMachineExchanges.entries()) {
      deps.cancelExchange(entry.exchangeId, { mode: 'hard', reason, caller });
      completeRadioDispatchCall(state, entry.exchangeId, machineId);
    }
    activeMachineExchanges.clear();
    deps.stopRadioCalls(reason, caller);
  };

  return {
    handleMachineFaulted,
    handleRadioEvent,
    handleManualDispatch,
    syncFloorState,
    hardStopAll,
    getActiveExchangeForMachine: (machineId) => activeMachineExchanges.get(machineId),
  };
}
