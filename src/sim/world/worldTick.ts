import type { SimState } from '../types';
import { tickMachine } from '../machine';
import { TECH_TUNING, grantTipBoost, tickTech } from '../tech';
import { FAULTS_BY_ID } from '../faults';
import { createTicketDispatchFields } from '../dispatchConfig';
import {
  applyJackpotHappinessAura,
  checkPatronTierAdvancement,
  clampHappiness,
  getPatronBetMultiplier,
  getPatronHappiness,
  getPatronImpatienceMultiplier,
  GUEST_TUNING,
  kickGuestFromMachine,
} from '../guests';
import { appendFloorLog, appendPatronLog } from '../activityLog';
import { getCounters, pushEvent, WORLD_TUNING, clampReputation } from '../worldSetup';
import { getMainCagePayoutBuffer } from '../roomConfig';
import { emitPaLine, tickPaQueue } from '../flavor';
import { manhattanDistance } from '../pathfinding';
import { sweepPendingOos } from '../machineOos';
import { maybeSampleMetrics, recordMttrSample } from '../metrics';
import { tickGlobalEvent } from '../floorEvents';
import { tickShift } from '../shifts';
import { getEffectiveShiftState, getShiftModifier, recordShiftMetric } from '../shiftConfig';
import { getActiveFloorEventModifiers, getEffectiveSurpriseAuditMultiplier } from '../floorEventConfig';
import { spawnPatronToIdleMachine, tickPatrons } from '../patron';
import { tickRoomEffects } from '../rooms';
import { tickInspector } from '../compliance';
import { tickRepeatCalls } from '../deepDiagnostics';
import { getEffectiveParHoldPct, PAR_HOLD_TUNING } from '../cabinets';
import { tickPartOrders, runBenchAutoRestock } from '../parts';
import {
  runAutoBatchGamingCheck,
  runAutoPairTraineesCheck,
  runGamingPriorityCheck,
  runPayForSkillsCheck,
  triggerSurpriseGamingAudit,
} from '../policies';
import { GAMING_MOOD_TUNING, getGamingMood } from '../policyConfig';

export function tickWorld(
  state: SimState,
  rawDtSec: number,
  rng: () => number = Math.random,
): void {
  if (state.speed === 0 || rawDtSec <= 0) {
    return;
  }

  const dtSec = Math.min(rawDtSec, WORLD_TUNING.maxRawDtSec) * state.speed;
  const prevElapsed = state.elapsedSec;
  state.elapsedSec += dtSec;
  const counters = getCounters(state);

  // Advance global floor event timer & 3-shift clock
  tickGlobalEvent(state, dtSec);
  tickShift(state, dtSec, rng);
  const shiftMod = getShiftModifier(getEffectiveShiftState(state).current);
  const eventMod = getActiveFloorEventModifiers(state);

  // Spawn patrons at the entrance doorway scaled by shift & active event traffic
  const spawnInterval =
    WORLD_TUNING.patronSpawnIntervalSec / (shiftMod.spawnRateMult * eventMod.spawnRateMult);
  const spawnTicks =
    Math.floor(state.elapsedSec / spawnInterval) -
    Math.floor(prevElapsed / spawnInterval);
  for (let s = 0; s < spawnTicks; s += 1) {
    const nextId = `patron-${counters.patron + 1}`;
    const spawned = spawnPatronToIdleMachine(state, nextId, rng);
    if (!spawned) break;
    counters.patron += 1;
  }

  // Move patrons along paths, seat on arrival, leave when sessions end or cabinets fault out
  tickPatrons(state, dtSec);
  // Advance casino room passive effects (Restrooms comfort, Service Bar lift, Club Desk passive enrollment)
  tickRoomEffects(state, dtSec, rng);
  // Advance Gaming Board inspector scheduling and on-site visit window
  tickInspector(state, dtSec);
  // Fire pending REPEAT CALL re-tilts for unresolved/unsoaked deep diagnostic cases
  tickRepeatCalls(state, rng);
  // Advance pending Parts Cage replenishment orders
  tickPartOrders(state, dtSec);
  // Bench Tech automatic Standard replenishment when below par levels
  runBenchAutoRestock(state);
  // Policy automation: Pay for Skills auto-promotion, Auto-Pair Trainees, Gaming escort, and Auto-Batch Gaming
  runPayForSkillsCheck(state);
  runAutoPairTraineesCheck(state);
  runGamingPriorityCheck(state);
  runAutoBatchGamingCheck(state);
  // Periodic unannounced Gaming audit roll when inspector is IDLE
  const auditInterval = GAMING_MOOD_TUNING.surpriseAuditCheckIntervalSec;
  if (
    state.inspector.status === 'IDLE' &&
    state.machines.length > 0 &&
    Math.floor(state.elapsedSec / auditInterval) > Math.floor(prevElapsed / auditInterval)
  ) {
    const mood = getGamingMood(state);
    const baseAuditChance =
      mood < GAMING_MOOD_TUNING.neutralThreshold
        ? GAMING_MOOD_TUNING.surpriseAuditAnnoyedChance
        : GAMING_MOOD_TUNING.surpriseAuditBaseChance;
    const chance = Math.min(1, baseAuditChance * getEffectiveSurpriseAuditMultiplier(state));
    if (rng() < chance) {
      triggerSurpriseGamingAudit(state);
    }
  }

  // Advance machines, collect revenue, queue fault tickets, apply abandonment penalties
  for (let i = 0; i < state.machines.length; i += 1) {
    const preMachine = state.machines[i];
    const seatedPatron = preMachine.patronId !== null
      ? state.patrons.find((p) => p.id === preMachine.patronId)
      : undefined;
    const betMult = getPatronBetMultiplier(seatedPatron);
    const impMult = getPatronImpatienceMultiplier(seatedPatron) * eventMod.impatienceMult;
    const result = tickMachine(
      preMachine,
      dtSec,
      rng,
      betMult * shiftMod.coinInMult * eventMod.coinInMult,
      impMult,
      state.economyBalance ?? PAR_HOLD_TUNING.defaultEconomyBalance,
      {
        faultRateMult: shiftMod.faultRateMult,
        jackpotChanceMult: shiftMod.jackpotChanceMult * eventMod.jackpotChanceMult,
      },
    );
    const ms = result.machine.state;
    if (seatedPatron) {
      if (result.coinInEarned && result.coinInEarned > 0) {
        const parPct = getEffectiveParHoldPct(result.machine);
        recordShiftMetric(state, 'theoWin', result.coinInEarned * (parPct / 100));
        if (seatedPatron.isTracked) {
          seatedPatron.trackedCoinIn = (seatedPatron.trackedCoinIn ?? 0) + result.coinInEarned;
          seatedPatron.trackedNetWin = (seatedPatron.trackedNetWin ?? 0) + (result.payoutDeducted ?? 0) - result.coinInEarned;
          checkPatronTierAdvancement(state, seatedPatron);
        }
        if (parPct <= GUEST_TUNING.looseParThreshold) {
          seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) + GUEST_TUNING.parHappinessDriftPerSec * dtSec);
        } else if (parPct >= GUEST_TUNING.tightParThreshold) {
          seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) - GUEST_TUNING.parHappinessDriftPerSec * dtSec);
        }
      }
      if (ms === 'FAULTED' || ms === 'OUT_OF_SERVICE') {
        seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) - GUEST_TUNING.faultWaitDrainPerSec * impMult * dtSec);
      } else if (ms === 'JACKPOT_LOCKUP') {
        seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) - GUEST_TUNING.lockupWaitDrainPerSec * impMult * dtSec);
      }
    }
    if (ms === 'IDLE' || ms === 'IN_USE') {
      result.machine.metrics = { ...result.machine.metrics, uptimeSec: result.machine.metrics.uptimeSec + dtSec };
    } else if (
      ms === 'FAULTED' || ms === 'DIAGNOSING' || ms === 'REPAIRING' ||
      ms === 'AWAITING_PART' || ms === 'AWAITING_INSPECTOR' || ms === 'JACKPOT_LOCKUP' ||
      ms === 'PARTS_DONOR' || ms === 'OUT_OF_SERVICE'
    ) {
      result.machine.metrics = { ...result.machine.metrics, downtimeSec: result.machine.metrics.downtimeSec + dtSec };
    }
    if (result.machine.state === 'JACKPOT_LOCKUP') {
      result.machine.needsPayout =
        state.cash + getMainCagePayoutBuffer(state) < (result.machine.pendingPayoutAmount ?? 0);
    }
    state.machines[i] = result.machine;
    if (result.winPopupAmount && result.winPopupAmount > 0) {
      if (seatedPatron) {
        seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) + GUEST_TUNING.winHappinessGain);
        seatedPatron.lastPositiveEventSec = state.elapsedSec;
        appendPatronLog(
          state,
          seatedPatron,
          'WIN',
          `Won $${result.winPopupAmount.toLocaleString()} on ${result.machine.id.toUpperCase()}`,
          'ok',
          result.machine.id,
        );
      }
      pushEvent(state, result.machine.pos.x, result.machine.pos.y, `+$${result.winPopupAmount.toLocaleString()}!`, 'cash');
    }
    if (result.jackpotHitAmount && result.jackpotHitAmount > 0) {
      const lowCash = state.cash + getMainCagePayoutBuffer(state) < result.jackpotHitAmount;
      result.machine.needsPayout = lowCash;
      if (seatedPatron) {
        seatedPatron.happiness = clampHappiness(getPatronHappiness(seatedPatron) + GUEST_TUNING.jackpotHappinessGain);
        seatedPatron.lastPositiveEventSec = state.elapsedSec;
        appendPatronLog(
          state,
          seatedPatron,
          'JACKPOT',
          `Hit $${result.jackpotHitAmount.toLocaleString()} jackpot on ${result.machine.id.toUpperCase()}${lowCash ? ' (low cash)' : ''}`,
          lowCash ? 'warn' : 'ok',
          result.machine.id,
        );
      } else {
        appendFloorLog(state, {
          category: 'cabinet',
          tone: lowCash ? 'warn' : 'ok',
          action: 'JACKPOT',
          detail: `${result.machine.id.toUpperCase()} hit $${result.jackpotHitAmount.toLocaleString()}${lowCash ? ' (low cash)' : ''}`,
          machineId: result.machine.id,
        });
      }
      applyJackpotHappinessAura(state, result.machine.pos, seatedPatron?.id);
      emitPaLine(state, 'win', { priority: 'high', rng });
      pushEvent(
        state,
        result.machine.pos.x,
        result.machine.pos.y,
        `+$${result.jackpotHitAmount.toLocaleString()}!`,
        lowCash ? 'warn' : 'cash',
      );
    }
    if (result.revenueEarned !== 0) {
      state.cash += result.revenueEarned;
      recordShiftMetric(state, 'actualWin', result.revenueEarned);
      if (result.revenueEarned > 0) {
        const acc = (counters.cashAccByMachine.get(result.machine.id) ?? 0) + result.revenueEarned;
        if (acc >= WORLD_TUNING.cashPopupThreshold) {
          const remaining = acc % WORLD_TUNING.cashPopupThreshold;
          counters.cashAccByMachine.set(result.machine.id, remaining);
          pushEvent(state, result.machine.pos.x, result.machine.pos.y, `+$${WORLD_TUNING.cashPopupThreshold}`, 'cash');
          for (const tech of state.techs) {
            if (
              tech.role === 'attendant' &&
              (tech.tipBoostTimer ?? 0) <= 0 &&
              manhattanDistance(tech.pos, result.machine.pos) <= TECH_TUNING.tipRadarRangeTiles &&
              rng() < WORLD_TUNING.tipRadarChanceOnPayout
            ) {
              grantTipBoost(tech, state);
            }
          }
        } else {
          counters.cashAccByMachine.set(result.machine.id, acc);
        }
      }
    }

    if (result.machine.state === 'FAULTED' && result.machine.activeFaultId !== null) {
      if (result.machine.activeFaultId === 'RAM_CLEAR_TILT' && result.machine.patronId !== null) {
        kickGuestFromMachine(state, result.machine.id, 'hard_tilt');
      }
      const activeFaultId = result.machine.activeFaultId;
      for (const t of state.tickets) {
        if (t.machineId === result.machine.id && t.status !== 'RESOLVED' && t.faultId !== activeFaultId) {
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
      const hasActiveTicket = state.tickets.some(
        (t) => t.machineId === result.machine.id && t.status !== 'RESOLVED' && t.faultId === activeFaultId,
      );
      if (!hasActiveTicket) {
        counters.ticket += 1;
        state.tickets.push({
          id: `ticket-${counters.ticket}`,
          machineId: result.machine.id,
          faultId: result.machine.activeFaultId,
          severity: FAULTS_BY_ID[result.machine.activeFaultId].severity,
          status: 'OPEN',
          assignedTechId: null,
          createdAtSec: state.elapsedSec,
          ...createTicketDispatchFields(state, result.machine.activeFaultId),
          escalated: false,
        });
        emitPaLine(state, 'chaos', { priority: 'low', rng });
      }
    }

    if (result.patronAbandoned) {
      state.reputation = clampReputation(state.reputation - WORLD_TUNING.patronAbandonedRepPenalty);
      if (seatedPatron) {
        appendPatronLog(
          state,
          seatedPatron,
          'LEFT ANGRY',
          `Abandoned ${result.machine.id.toUpperCase()} (Rep -${WORLD_TUNING.patronAbandonedRepPenalty})`,
          'error',
          result.machine.id,
        );
      } else {
        appendFloorLog(state, {
          category: 'guest',
          tone: 'error',
          action: 'LEFT ANGRY',
          detail: `Guest abandoned ${result.machine.id.toUpperCase()}`,
          machineId: result.machine.id,
        });
      }
      pushEvent(state, result.machine.pos.x, result.machine.pos.y, 'LEFT ANGRY', 'error');
    }
  }

  // Advance techs, emit part pickup & repair popups, and reward newly resolved tickets
  const unresolvedBefore = new Set(
    state.tickets.filter((t) => t.status !== 'RESOLVED').map((t) => t.id),
  );
  const prevParts = new Map(state.techs.map((t) => [t.id, t.carriedPart]));
  for (const tech of state.techs) {
    tickTech(tech, dtSec, state, rng);
    if (prevParts.get(tech.id) === null && tech.carriedPart !== null) {
      pushEvent(state, tech.pos.x, tech.pos.y, '+PART', 'warn');
    }
  }
  for (const ticket of state.tickets) {
    if (ticket.status === 'RESOLVED' && unresolvedBefore.has(ticket.id)) {
      state.cash += WORLD_TUNING.repairBonusCash;
      state.reputation = clampReputation(state.reputation + WORLD_TUNING.repairReputationBonus);
      recordShiftMetric(state, 'faultsCleared', 1);
      recordMttrSample(state, Math.max(0, state.elapsedSec - ticket.createdAtSec));
      const machine = state.machines.find((m) => m.id === ticket.machineId);
      if (machine) {
        pushEvent(state, machine.pos.x, machine.pos.y, 'FIXED', 'repair');
      }
    }
  }

  // Periodic operations KPI / chart snapshot sampling
  sweepPendingOos(state);
  maybeSampleMetrics(state);
  // Advance PA announcer queue (expiry + occasional ambient line)
  tickPaQueue(state, rng);

  // Periodic tech payroll deduction
  const wageTicks =
    Math.floor(state.elapsedSec / WORLD_TUNING.wageIntervalSec) -
    Math.floor(prevElapsed / WORLD_TUNING.wageIntervalSec);
  if (wageTicks > 0) {
    const totalWages = state.techs.reduce(
      (sum, tech) => (tech.suspended || tech.clockedOut ? sum : sum + tech.wagePerHour * WORLD_TUNING.wageSimHoursPerPayroll * wageTicks),
      0,
    );
    state.cash -= totalWages;
    recordShiftMetric(state, 'payrollPaid', totalWages);
  }
}
