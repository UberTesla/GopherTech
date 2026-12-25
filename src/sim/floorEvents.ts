import type { ActiveFloorEvent, FaultId, FloorEventId, SimState } from './types';
import { appendFloorLog } from './activityLog';
import { FAULTS_BY_ID } from './faults';
import { emitFloorEvent } from './floorActions';
import { FLOOR_EVENT_DEFS, FLOOR_EVENT_IDS, FLOOR_EVENT_TUNING } from './floorEventConfig';
import { triggerFault } from './machine';
import { findEntranceTile, spawnPatronToIdleMachine } from './patron';
import { getGamingMood } from './policyConfig';
import { getEffectiveShiftState } from './shiftConfig';
import { getCounters } from './worldSetup';

function applyPowerFlicker(state: SimState, rng: () => number): number {
  const pool = FLOOR_EVENT_DEFS.POWER_FLICKER.tiltFaultPool ?? ['RAM_CLEAR_TILT', 'PSU_FAULT'];
  const eligibleIndices: number[] = [];
  for (let i = 0; i < state.machines.length; i += 1) {
    const m = state.machines[i];
    if (!m.pendingInstall && !m.pendingRemoval && (m.state === 'IN_USE' || m.state === 'IDLE')) {
      eligibleIndices.push(i);
    }
  }
  if (eligibleIndices.length === 0) return 0;

  const span = FLOOR_EVENT_TUNING.maxFlickerTilts - FLOOR_EVENT_TUNING.minFlickerTilts + 1;
  const targetCount = Math.min(
    eligibleIndices.length,
    FLOOR_EVENT_TUNING.minFlickerTilts + Math.floor(Math.max(0, Math.min(0.9999, rng())) * span),
  );

  // Shuffle eligible indices deterministically with rng
  for (let i = eligibleIndices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.max(0, Math.min(0.9999, rng())) * (i + 1));
    const tmp = eligibleIndices[i];
    eligibleIndices[i] = eligibleIndices[j];
    eligibleIndices[j] = tmp;
  }

  const counters = getCounters(state);
  let tilted = 0;
  for (let k = 0; k < targetCount; k += 1) {
    const idx = eligibleIndices[k];
    const m = state.machines[idx];
    const faultId: FaultId = pool[Math.floor(Math.max(0, Math.min(0.9999, rng())) * pool.length)];
    const faulted = triggerFault(m, faultId);
    state.machines[idx] = faulted;

    for (const t of state.tickets) {
      if (t.machineId === m.id && t.status !== 'RESOLVED' && t.faultId !== faultId) {
        t.status = 'RESOLVED';
        t.assignedTechId = null;
        t.needsEscalation = false;
        for (const tech of state.techs) {
          if (tech.assignedTicketId === t.id) {
            tech.assignedTicketId = null;
            tech.path = [];
            tech.actionRemainingSec = 0;
            tech.state = 'IDLE';
            if (tech.override?.kind === 'ASSIGN_MACHINE') tech.override = undefined;
          }
        }
      }
    }

    const hasTicket = state.tickets.some(
      (t) => t.machineId === m.id && t.status !== 'RESOLVED' && t.faultId === faultId,
    );
    if (!hasTicket) {
      counters.ticket += 1;
      const def = FAULTS_BY_ID[faultId];
      state.tickets.push({
        id: `ticket-${counters.ticket}`,
        machineId: m.id,
        faultId,
        severity: def.severity,
        status: 'OPEN',
        assignedTechId: null,
        createdAtSec: state.elapsedSec,
        assignedRole: def.initialRole,
        escalated: false,
      });
    }
    emitFloorEvent(state, faulted.pos.x, faulted.pos.y, 'POWER FLICKER!', 'error');
    tilted += 1;
  }
  return tilted;
}

function applyVipSurgeSpawns(state: SimState, rng: () => number): number {
  const counters = getCounters(state);
  let spawned = 0;
  for (let i = 0; i < FLOOR_EVENT_TUNING.immediateVipCount; i += 1) {
    const tier = rng() < 0.4 ? 'platinum' : 'gold';
    const nextId = `patron-${counters.patron + 1}`;
    const patron = spawnPatronToIdleMachine(state, nextId, rng, tier);
    if (!patron) break;
    counters.patron += 1;
    spawned += 1;
  }
  return spawned;
}

export function triggerGlobalEvent(
  state: SimState,
  id: FloorEventId,
  rng: () => number = Math.random,
): ActiveFloorEvent {
  const def = FLOOR_EVENT_DEFS[id];
  const shift = getEffectiveShiftState(state);
  const active: ActiveFloorEvent = {
    id: def.id,
    name: def.name,
    remainingSec: def.durationSec,
    durationSec: def.durationSec,
    summary: def.summary,
  };
  state.activeEvent = active;
  state.lastEventDay = shift.day;

  const entrance = findEntranceTile(state.grid);
  emitFloorEvent(state, entrance.x, entrance.y, `${def.icon} ${def.name.toUpperCase()}`, 'warn');

  let extra = '';
  if (id === 'POWER_FLICKER') {
    const tilted = applyPowerFlicker(state, rng);
    extra = ` (${tilted} cab${tilted === 1 ? '' : 's'} tilted)`;
  } else if (id === 'VIP_SURGE') {
    const spawned = applyVipSurgeSpawns(state, rng);
    extra = spawned > 0 ? ` (+${spawned} VIP guest${spawned === 1 ? '' : 's'})` : '';
  }

  appendFloorLog(state, {
    category: id === 'AUDIT_WAVE' ? 'gaming' : 'system',
    tone: id === 'POWER_FLICKER' || id === 'AUDIT_WAVE' ? 'error' : 'warn',
    action: 'EVENT',
    detail: `${def.name} started (${def.durationSec}s)${extra} — ${def.summary}`,
  });
  return active;
}

export function clearActiveFloorEvent(state: SimState): boolean {
  const prev = state.activeEvent;
  if (!prev) return false;
  state.activeEvent = undefined;
  appendFloorLog(state, {
    category: 'system',
    tone: 'info',
    action: 'EVENT END',
    detail: `${prev.name} ended`,
  });
  return true;
}

export function tickGlobalEvent(state: SimState, dtSec: number): boolean {
  if (dtSec <= 0 || !state.activeEvent) return false;
  state.activeEvent.remainingSec = Math.max(0, state.activeEvent.remainingSec - dtSec);
  if (state.activeEvent.remainingSec <= 1e-9) {
    clearActiveFloorEvent(state);
    return true;
  }
  return false;
}

export function rollShiftFloorEvent(
  state: SimState,
  rng: () => number = Math.random,
): ActiveFloorEvent | null {
  if (state.activeEvent && state.activeEvent.remainingSec > 0) return null;
  const shift = getEffectiveShiftState(state);
  const mood = getGamingMood(state);
  const chance =
    mood < FLOOR_EVENT_TUNING.annoyedMoodThreshold
      ? FLOOR_EVENT_TUNING.elevatedRollChance
      : FLOOR_EVENT_TUNING.baseShiftRollChance;

  if (rng() >= chance) return null;

  // Weight event selection by current shift and Gaming Rep
  const weights: Record<FloorEventId, number> = {
    POWER_FLICKER: shift.current === 'graveyard' ? 1.5 : 1.0,
    HEAT_WAVE: shift.current === 'day' ? 1.8 : shift.current === 'swing' ? 1.2 : 0.4,
    PARTS_SURGE: 1.0,
    VIP_SURGE: shift.current === 'swing' ? 2.0 : 0.8,
    AUDIT_WAVE: mood < FLOOR_EVENT_TUNING.annoyedMoodThreshold ? 2.2 : shift.current === 'graveyard' ? 1.4 : 0.8,
  };

  let totalWeight = 0;
  for (const id of FLOOR_EVENT_IDS) totalWeight += weights[id];
  let pick = Math.max(0, Math.min(0.9999, rng())) * totalWeight;
  for (const id of FLOOR_EVENT_IDS) {
    if (pick < weights[id]) {
      return triggerGlobalEvent(state, id, rng);
    }
    pick -= weights[id];
  }
  return triggerGlobalEvent(state, FLOOR_EVENT_IDS[0], rng);
}
