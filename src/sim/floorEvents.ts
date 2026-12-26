import type { ActiveFloorEvent, FaultId, FloorEventId, SimState } from './types';
import { appendFloorLog } from './activityLog';
import { FAULTS_BY_ID } from './faults';
import { emitPaLine } from './flavor';
import { emitFloorEvent } from './floorActions';
import { FLOOR_EVENT_DEFS, FLOOR_EVENT_IDS, FLOOR_EVENT_TUNING } from './floorEventConfig';
import { triggerFault } from './machine';
import { findEntranceTile, spawnPatronToIdleMachine } from './patron';
import { getGamingMood } from './policyConfig';
import { getEffectiveShiftState } from './shiftConfig';
import { recordTerrariumEventSurvived } from './terrariumLoop';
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

function ensureActiveEventsList(state: SimState): ActiveFloorEvent[] {
  if (state.activeEvents === undefined) {
    state.activeEvents =
      state.activeEvent && state.activeEvent.remainingSec > 0 ? [state.activeEvent] : [];
  } else {
    state.activeEvents = state.activeEvents.filter((e) => e.remainingSec > 0);
  }
  return state.activeEvents;
}

function syncActiveEvents(state: SimState, list: ActiveFloorEvent[]): void {
  const live = list.filter((e) => e.remainingSec > 1e-9);
  if (live.length === 0) {
    state.activeEvents = undefined;
    state.activeEvent = undefined;
  } else {
    state.activeEvents = live;
    state.activeEvent = live[0];
  }
}

export function triggerGlobalEvent(
  state: SimState,
  id: FloorEventId,
  rng: () => number = Math.random,
): ActiveFloorEvent {
  const def = FLOOR_EVENT_DEFS[id];
  const shift = getEffectiveShiftState(state);
  const list = ensureActiveEventsList(state);
  const existingIdx = list.findIndex((e) => e.id === id);
  const refreshed = existingIdx !== -1;
  const active: ActiveFloorEvent = {
    id: def.id,
    name: def.name,
    remainingSec: def.durationSec,
    durationSec: def.durationSec,
    summary: def.summary,
  };
  if (refreshed) {
    list[existingIdx] = active;
  } else {
    list.push(active);
  }
  syncActiveEvents(state, list);
  state.lastEventDay = shift.day;

  const entrance = findEntranceTile(state.grid);
  emitFloorEvent(state, entrance.x, entrance.y, `${def.icon} ${def.name.toUpperCase()}`, 'warn');

  let extra = '';
  if (id === 'POWER_FLICKER') {
    const tilted = applyPowerFlicker(state, rng);
    extra = ` (${tilted} cab${tilted === 1 ? '' : 's'} tilted)`;
    emitPaLine(state, 'chaos', { priority: 'high', rng });
  } else if (id === 'VIP_SURGE') {
    const spawned = applyVipSurgeSpawns(state, rng);
    extra = spawned > 0 ? ` (+${spawned} VIP guest${spawned === 1 ? '' : 's'})` : '';
    emitPaLine(state, 'rush', { priority: 'high', rng });
  }

  appendFloorLog(state, {
    category: id === 'AUDIT_WAVE' ? 'gaming' : 'system',
    tone: id === 'POWER_FLICKER' || id === 'AUDIT_WAVE' ? 'error' : 'warn',
    action: 'EVENT',
    detail: `${def.name} ${refreshed ? 'refreshed' : 'started'} (${def.durationSec}s)${extra} — ${def.summary}`,
  });
  return active;
}

export function clearActiveFloorEvent(state: SimState, id?: FloorEventId): boolean {
  const list = ensureActiveEventsList(state);
  if (list.length === 0) return false;

  if (id !== undefined) {
    const idx = list.findIndex((e) => e.id === id);
    if (idx === -1) return false;
    const [prev] = list.splice(idx, 1);
    syncActiveEvents(state, list);
    appendFloorLog(state, {
      category: 'system',
      tone: 'info',
      action: 'EVENT END',
      detail: `${prev.name} ended`,
    });
    return true;
  }

  const names = list.map((e) => e.name).join(', ');
  state.activeEvents = undefined;
  state.activeEvent = undefined;
  appendFloorLog(state, {
    category: 'system',
    tone: 'info',
    action: 'EVENT END',
    detail: `${names} ended`,
  });
  return true;
}

export function tickGlobalEvent(state: SimState, dtSec: number): boolean {
  if (dtSec <= 0) return false;
  const list = ensureActiveEventsList(state);
  if (list.length === 0) return false;

  const remaining: ActiveFloorEvent[] = [];
  const expired: ActiveFloorEvent[] = [];
  for (const ev of list) {
    ev.remainingSec = Math.max(0, ev.remainingSec - dtSec);
    if (ev.remainingSec <= 1e-9) {
      expired.push(ev);
    } else {
      remaining.push(ev);
    }
  }
  for (const ev of expired) {
    if (ev.id === 'POWER_FLICKER' || ev.id === 'VIP_SURGE') {
      recordTerrariumEventSurvived(state, false);
    }
    appendFloorLog(state, {
      category: 'system',
      tone: 'info',
      action: 'EVENT END',
      detail: `${ev.name} ended`,
    });
  }
  syncActiveEvents(state, remaining);
  return expired.length > 0;
}

export function rollShiftFloorEvent(
  state: SimState,
  rng: () => number = Math.random,
): ActiveFloorEvent | null {
  const list = ensureActiveEventsList(state);
  if (list.length >= FLOOR_EVENT_TUNING.maxConcurrentEvents) return null;

  const shift = getEffectiveShiftState(state);
  const mood = getGamingMood(state);
  const baseChance =
    mood < FLOOR_EVENT_TUNING.annoyedMoodThreshold
      ? FLOOR_EVENT_TUNING.elevatedRollChance
      : FLOOR_EVENT_TUNING.baseShiftRollChance;
  const chance = baseChance * Math.pow(FLOOR_EVENT_TUNING.concurrentRollDecay, list.length);

  if (rng() >= chance) return null;

  const activeIds = new Set(list.map((e) => e.id));
  const candidates = FLOOR_EVENT_IDS.filter((id) => !activeIds.has(id));
  if (candidates.length === 0) return null;

  // Weight event selection by current shift and Gaming Rep
  const weights: Record<FloorEventId, number> = {
    POWER_FLICKER: shift.current === 'graveyard' ? 1.5 : 1.0,
    HEAT_WAVE: shift.current === 'day' ? 1.8 : shift.current === 'swing' ? 1.2 : 0.4,
    PARTS_SURGE: 1.0,
    VIP_SURGE: shift.current === 'swing' ? 2.0 : 0.8,
    AUDIT_WAVE: mood < FLOOR_EVENT_TUNING.annoyedMoodThreshold ? 2.2 : shift.current === 'graveyard' ? 1.4 : 0.8,
  };

  let totalWeight = 0;
  for (const id of candidates) totalWeight += weights[id];
  let pick = Math.max(0, Math.min(0.9999, rng())) * totalWeight;
  for (const id of candidates) {
    if (pick < weights[id]) {
      return triggerGlobalEvent(state, id, rng);
    }
    pick -= weights[id];
  }
  return triggerGlobalEvent(state, candidates[0], rng);
}
