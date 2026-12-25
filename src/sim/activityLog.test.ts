import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_LOG_TUNING,
  appendFloorLog,
  appendPatronLog,
  appendTechLog,
  formatLogTimestamp,
} from './activityLog';
import { completeHandPay, setCabinetParHold, triggerJackpotLockup } from './cabinets';
import { scheduleInspector } from './compliance';
import { issueComp, offerPlayersClub } from './guests';
import { orderPart } from './parts';
import { spawnPatronToIdleMachine } from './patron';
import {
  applyGamingFine,
  createDefaultWorld,
  forceReopenWithoutCoinTest,
  getStaffInitials,
  hireTech,
  runGamingAuditChecks,
  sendTechToRest,
  transitionToShift,
} from './world';

describe('activityLog', () => {
  it('formats timestamps as MM:SS and clamps negatives', () => {
    expect(formatLogTimestamp(-5)).toBe('00:00');
    expect(formatLogTimestamp(9.8)).toBe('00:09');
    expect(formatLogTimestamp(125)).toBe('02:05');
  });

  it('caps entity and floor logs at configured bounds and mirrors entries', () => {
    const state = createDefaultWorld();
    const tech = state.techs[0];
    const patron = spawnPatronToIdleMachine(state, 'patron-cap-test', () => 0.1)!;
    expect(patron).toBeTruthy();

    for (let i = 0; i < ACTIVITY_LOG_TUNING.maxEntityEntries + 10; i += 1) {
      state.elapsedSec = i;
      appendTechLog(state, tech, 'STEP', `Tech step ${i}`, 'info');
    }
    expect(tech.activityLog?.length).toBe(ACTIVITY_LOG_TUNING.maxEntityEntries);
    expect(tech.activityLog?.[0].detail).toBe('Tech step 10');

    for (let i = 0; i < ACTIVITY_LOG_TUNING.maxFloorEntries + 20; i += 1) {
      state.elapsedSec = i;
      appendPatronLog(state, patron, 'PLAY', `Patron step ${i}`, 'ok');
    }
    expect(patron.activityLog?.length).toBe(ACTIVITY_LOG_TUNING.maxEntityEntries);
    expect(state.activityLog?.length).toBe(ACTIVITY_LOG_TUNING.maxFloorEntries);
    expect(state.activityLog?.[state.activityLog.length - 1].category).toBe('guest');
  });

  it('stays backwards-compatible when activityLog is undefined on legacy saves', () => {
    const state = createDefaultWorld();
    delete state.activityLog;
    delete state.techs[0].activityLog;

    appendFloorLog(state, { category: 'system', action: 'LOAD', detail: 'Legacy save loaded' });
    appendTechLog(state, state.techs[0], 'TEST', 'Legacy tech entry', 'ok');

    const getLog = (holder: { activityLog?: readonly unknown[] }) => holder.activityLog;
    expect(getLog(state)?.length).toBe(2);
    expect(getLog(state.techs[0])?.length).toBe(1);
  });

  it('records real gameplay logs across staff, guest, parts, Gaming, par-hold, and hand-pay flows', () => {
    const state = createDefaultWorld();
    state.cash = 10000;

    const hired = hireTech(state, 'Casey Brooks', 'green_tech');
    expect(hired).not.toBeNull();
    expect(hired!.activityLog?.some((e) => e.action === 'HIRED')).toBe(true);

    sendTechToRest(state, hired!.id);
    expect(hired!.activityLog?.some((e) => e.action === 'BREAK')).toBe(true);

    const patron = spawnPatronToIdleMachine(state, 'patron-log-1', () => 0.1)!;
    expect(patron.activityLog?.some((e) => e.action === 'ARRIVED')).toBe(true);

    const club = offerPlayersClub(state, patron.id, () => 0.01);
    expect(club.joined).toBe(true);
    expect(patron.activityLog?.some((e) => e.action === 'CLUB JOIN')).toBe(true);

    expect(issueComp(state, patron.id, 'drink')).toBe(true);
    expect(patron.activityLog?.some((e) => e.action === 'COMP')).toBe(true);

    expect(orderPart(state, 'BUTTON_PACK', 2, false)).not.toBeNull();
    expect(state.activityLog?.some((e) => e.category === 'parts' && e.action === 'ORDER')).toBe(true);

    expect(scheduleInspector(state, 'EMERGENCY')).toBe(true);
    expect(state.activityLog?.some((e) => e.category === 'gaming' && e.action === 'GAMING')).toBe(true);

    const cab = state.machines[0];
    expect(setCabinetParHold(state, cab.id, 10)).toBe(true);
    expect(state.activityLog?.some((e) => e.category === 'cabinet' && e.action === 'PAR CHANGE')).toBe(true);

    expect(triggerJackpotLockup(state, cab.id, 1200)).toBe(true);
    expect(completeHandPay(state, cab.id, hired!)).toBe(true);
    expect(hired!.activityLog?.some((e) => e.action === 'HAND-PAY')).toBe(true);
  });

  it('logs Gaming fines across floor log, implicated tech log, MEAL audit findings, and shift handoff log', () => {
    const state = createDefaultWorld();
    state.cash = 25000;
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;

    // Direct applyGamingFine with techId
    const direct = applyGamingFine(state, 'moderate', 'Unsealed CPU access', 'cab-1', lead.id);
    expect(
      state.activityLog?.some(
        (e) =>
          e.action === 'GAMING FINE' &&
          e.detail.includes(`-$${direct.cashFine}`) &&
          e.detail.includes('CAB-1') &&
          e.detail.includes('Unsealed CPU access'),
      ),
    ).toBe(true);
    expect(lead.activityLog?.some((e) => e.action === 'GAMING FINE')).toBe(true);

    // forceReopenWithoutCoinTest logs to floor & tech
    state.machines[1].needsCoinTest = true;
    expect(forceReopenWithoutCoinTest(state, 'cab-2', lead.id)).toBe(true);
    expect(
      state.activityLog?.some(
        (e) => e.action === 'GAMING FINE' && e.detail.includes('Reopened without Coin Test'),
      ),
    ).toBe(true);
    expect(
      lead.activityLog?.some(
        (e) => e.action === 'GAMING FINE' && e.detail.includes('Reopened without Coin Test'),
      ),
    ).toBe(true);

    // Audit missed MEAL sign-off mirrors fine into signing tech's log without double discipline
    const discBefore = green.disciplineLevel ?? 0;
    state.machines[2].mealLog.push({
      timestampSec: 12,
      initials: getStaffInitials(green),
      role: green.role,
      reason: 'DIAG',
      missedSignOff: true,
    });
    expect(runGamingAuditChecks(state)).toBe(1);
    expect(green.disciplineLevel ?? 0).toBe(discBefore);
    expect(
      green.activityLog?.some(
        (e) => e.action === 'GAMING FINE' && e.detail.includes('Missing MEAL sign-off'),
      ),
    ).toBe(true);

    // Shift transition log includes accumulated fines
    const recap = transitionToShift(state, 'swing');
    expect(recap.gamingFines).toBeGreaterThan(0);
    expect(
      state.activityLog?.some(
        (e) => e.action === 'SHIFT' && e.detail.includes(`Fines $${recap.gamingFines}`),
      ),
    ).toBe(true);
  });
});
