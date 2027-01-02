import type { ActiveFloorEvent, FloorEventId, SimState, Ticket } from '../types';

export type RadioCallFormat = '2-part' | '4-part';

export const RADIO_CALL_WEIGHTING_CONFIG = {
  baseTwoPartChance: 0.15,
  perQueuedCallBonus: 0.2,
  highPriorityEventBonus: 0.65,
  maxTwoPartChance: 0.95,
  highPriorityEventIds: ['POWER_FLICKER'] as readonly FloorEventId[],
  defaultGateTimeoutSec: 25,
} as const;

export interface RadioCallWeightingInput {
  readonly queuedRadioCalls: number;
  readonly activeEvents?: readonly Pick<ActiveFloorEvent, 'id'>[];
}

export function hasHighPriorityFloorEvent(
  activeEvents?: readonly Pick<ActiveFloorEvent, 'id'>[],
): boolean {
  if (!activeEvents || activeEvents.length === 0) return false;
  return activeEvents.some((ev) =>
    RADIO_CALL_WEIGHTING_CONFIG.highPriorityEventIds.includes(ev.id),
  );
}

export function computeTwoPartRadioChance(input: RadioCallWeightingInput): number {
  const queueDepth = Math.max(0, Math.floor(input.queuedRadioCalls));
  let chance =
    RADIO_CALL_WEIGHTING_CONFIG.baseTwoPartChance +
    queueDepth * RADIO_CALL_WEIGHTING_CONFIG.perQueuedCallBonus;
  if (hasHighPriorityFloorEvent(input.activeEvents)) {
    chance += RADIO_CALL_WEIGHTING_CONFIG.highPriorityEventBonus;
  }
  return Math.min(RADIO_CALL_WEIGHTING_CONFIG.maxTwoPartChance, Math.max(0, chance));
}

export function selectRadioCallFormat(
  input: RadioCallWeightingInput,
  rng: () => number = Math.random,
): RadioCallFormat {
  const twoPartChance = computeTwoPartRadioChance(input);
  return rng() < twoPartChance ? '2-part' : '4-part';
}

export function isTicketGatedByRadioCall(
  ticket: Pick<Ticket, 'radioCallPending' | 'radioCallGateExpiresAtSec'>,
  nowSec?: number,
): boolean {
  if (!ticket.radioCallPending) return false;
  if (
    nowSec !== undefined &&
    ticket.radioCallGateExpiresAtSec !== undefined &&
    nowSec >= ticket.radioCallGateExpiresAtSec
  ) {
    return false;
  }
  return true;
}

export function completeRadioDispatchCall(
  state: Pick<SimState, 'tickets'>,
  callOrMachineId: string,
  machineIdFallback?: string,
): number {
  let cleared = 0;
  for (const ticket of state.tickets) {
    if (!ticket.radioCallPending) continue;
    const matchesCall = ticket.radioCallId === callOrMachineId;
    const matchesMachineDirect =
      !ticket.radioCallId &&
      (ticket.machineId === callOrMachineId ||
        (machineIdFallback !== undefined && ticket.machineId === machineIdFallback));
    if (matchesCall || matchesMachineDirect) {
      ticket.radioCallPending = false;
      ticket.radioCallGateExpiresAtSec = undefined;
      cleared += 1;
    }
  }
  return cleared;
}

export function expireStaleRadioDispatchGates(
  state: Pick<SimState, 'tickets' | 'elapsedSec'>,
): number {
  let expired = 0;
  for (const ticket of state.tickets) {
    if (!ticket.radioCallPending) continue;
    if (
      ticket.radioCallGateExpiresAtSec !== undefined &&
      state.elapsedSec >= ticket.radioCallGateExpiresAtSec
    ) {
      ticket.radioCallPending = false;
      ticket.radioCallGateExpiresAtSec = undefined;
      expired += 1;
    }
  }
  return expired;
}
