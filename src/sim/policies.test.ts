import { describe, expect, it } from 'vitest';
import { assignPatron, triggerFault } from './machine';
import { getMealInkClass } from './meal';
import { spawnPatronToIdleMachine } from './patron';
import { tickTech } from './tech';
import {
  AUDIT_LOG_TUNING,
  AUDIT_TUNING,
  GAMING_MOOD_TUNING,
  POLICY_TUNING,
  PROMOTION_TUNING,
  appendAuditReport,
  applyGamingFine,
  canDismissInspectorEarly,
  claimNextConvertPlayerJob,
  completeInternalAudit,
  createDefaultWorld,
  debugSetGamingMood,
  debugSpawnHappyAnonymousGuest,
  dismissInspectorEarly,
  forceReopenWithoutCoinTest,
  getDefaultTaskPriorities,
  getGamingFineMultiplier,
  getGamingMood,
  getPolicyBandwidthSnapshot,
  getPolicyCapacity,
  hireTech,
  issueDiscipline,
  kickGuestFromMachine,
  moveTechTaskPriority,
  recordGamingSealCleared,
  reinstateStaff,
  runBenchAutoRestock,
  runGamingPriorityCheck,
  runInternalAudit,
  runPayForSkillsCheck,
  scheduleInspector,
  setFloorPolicy,
  setPartParLevel,
  suspendStaff,
  tickWorld,
  toggleTechTaskPriority,
  triggerSurpriseGamingAudit,
} from './world';
import { tickInspector } from './compliance';

describe('Task 32: floor policies, management bandwidth, Gaming mood, fines & internal audits', () => {
  it('computes Management Bandwidth capacity and pauses excess policies when over cap', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const t0 = state.techs.find((t) => t.role === 'green_tech')!;

    // Starter crew has 1 Lead Tech (+2)
    expect(getPolicyCapacity(state)).toBe(2);

    // Promote T0 -> T2 adds +1 bandwidth
    t0.techTier = 'II';
    expect(getPolicyCapacity(state)).toBe(3);

    // Enable 3 BW worth of policies
    setFloorPolicy(state, 'gamingPriority', true); // BW 1
    setFloorPolicy(state, 'strictCoinTest', true); // BW 1
    setFloorPolicy(state, 'payForSkills', true); // BW 1
    let snap = getPolicyBandwidthSnapshot(state);
    expect(snap.used).toBe(3);
    expect(snap.overBandwidth).toBe(false);
    expect(snap.pausedPolicies).toEqual([]);

    // Suspending the Lead drops capacity 3 -> 1 and pauses excess policies gracefully
    expect(suspendStaff(state, lead.id)).toBe(true);
    expect(getPolicyCapacity(state)).toBe(1);
    snap = getPolicyBandwidthSnapshot(state);
    expect(snap.overBandwidth).toBe(true);
    expect(snap.activeCost).toBe(1);
    expect(snap.effective.gamingPriority).toBe(true);
    expect(snap.effective.strictCoinTest).toBe(false);
    expect(snap.effective.payForSkills).toBe(false);
    expect(snap.pausedPolicies).toEqual(['strictCoinTest', 'payForSkills']);

    // Reinstating restores capacity and re-activates paused policies
    expect(reinstateStaff(state, lead.id)).toBe(true);
    snap = getPolicyBandwidthSnapshot(state);
    expect(snap.overBandwidth).toBe(false);
    expect(snap.pausedPolicies).toEqual([]);
  });

  it('payForSkills auto-promotes Tech 0 -> Tech I -> Tech II, stops at Tech II, and pauses at discipline >= 2', () => {
    const state = createDefaultWorld();
    const t0 = state.techs.find((t) => t.role === 'green_tech')!;
    t0.techTier = '0';
    setFloorPolicy(state, 'payForSkills', true);

    // First master 2 faults so payForSkills promotes Tech 0 -> Tech I only
    t0.knownFaults = {
      TITO_PAPER_OUT: 100,
      TITO_JAM: 100,
    };
    expect(runPayForSkillsCheck(state)).toBe(1);
    expect(t0.techTier).toBe('I');

    // Master enough faults for Tech II, but pause auto-promotion via L2 discipline
    t0.knownFaults = {
      TITO_PAPER_OUT: 100,
      TITO_JAM: 100,
      BILL_VAL_JAM: 100,
      BILL_VAL_FAIL: 100,
      DOOR_OPEN_TILT: 100,
      BUTTON_STUCK: 100,
      TOUCH_DRIFT: 100,
      TOUCH_DEAD: 100,
    };
    issueDiscipline(state, t0.id, 'Test L1');
    issueDiscipline(state, t0.id, 'Test L2');
    expect(runPayForSkillsCheck(state)).toBe(0);
    expect(t0.techTier).toBe('I');

    // Clear discipline below 2 -> auto-promotes Tech I -> Tech II with loyalty discount and stops
    t0.disciplineLevel = 0;
    const promoted = runPayForSkillsCheck(state);
    expect(promoted).toBe(1);
    expect(t0.role).toBe('green_tech');
    expect(t0.techTier).toBe('II');
    expect(t0.promotedFromWithin).toBe(true);
    expect(t0.wagePerHour).toBe(
      Math.round(PROMOTION_TUNING.tierWages.II * PROMOTION_TUNING.loyaltyWageDiscount),
    );
    expect(runPayForSkillsCheck(state)).toBe(0);
  });

  it('autoCompOnKick respects off / vip / all modes and the cash safety floor', () => {
    const state = createDefaultWorld();
    const bench = hireTech(state, 'Casey', 'bench_tech')!;
    expect(bench.role).toBe('bench_tech');
    // Capacity = Lead(2) + Bench(2) = 4

    const setupSeated = (id: string, cabId: string, tier: 'bronze' | 'gold') => {
      const p = spawnPatronToIdleMachine(state, id, () => 0.5, tier)!;
      const idx = state.machines.findIndex((m) => m.id === cabId);
      state.machines[idx] = assignPatron(state.machines[idx], p.id);
      p.targetMachineId = cabId;
      p.state = 'PLAYING';
      return p;
    };

    // off mode -> no cash spent on kick
    state.cash = 1000;
    setFloorPolicy(state, 'autoCompOnKick', 'off');
    setupSeated('p-off', 'cab-1', 'gold');
    expect(kickGuestFromMachine(state, 'cab-1', 'manual')).toBe(true);
    expect(state.cash).toBe(1000);

    // vip mode -> skips bronze, comps gold
    setFloorPolicy(state, 'autoCompOnKick', 'vip');
    setupSeated('p-brz', 'cab-2', 'bronze');
    expect(kickGuestFromMachine(state, 'cab-2', 'manual')).toBe(true);
    expect(state.cash).toBe(1000);

    setupSeated('p-gld', 'cab-3', 'gold');
    expect(kickGuestFromMachine(state, 'cab-3', 'manual')).toBe(true);
    expect(state.cash).toBeLessThan(1000);

    // all mode -> comps bronze too
    const cashAfterVip = state.cash;
    setFloorPolicy(state, 'autoCompOnKick', 'all');
    setupSeated('p-brz2', 'cab-4', 'bronze');
    expect(kickGuestFromMachine(state, 'cab-4', 'manual')).toBe(true);
    expect(state.cash).toBeLessThan(cashAfterVip);

    // Cash safety floor blocks auto-comp when cash < $150
    state.cash = POLICY_TUNING.autoCompCashFloor - 10;
    const lowCash = state.cash;
    setupSeated('p-low', 'cab-5', 'gold');
    expect(kickGuestFromMachine(state, 'cab-5', 'manual')).toBe(true);
    expect(state.cash).toBe(lowCash);
  });

  it('strictCoinTest blocks force reopen, gamingPriority escorts Gaming, and rush_critical orders High Limit parts', () => {
    const state = createDefaultWorld();
    hireTech(state, 'Drew', 'bench_tech');
    setFloorPolicy(state, 'strictCoinTest', true);
    setFloorPolicy(state, 'gamingPriority', true);
    setFloorPolicy(state, 'autoRestockMode', 'rush_critical');

    const cab1Idx = state.machines.findIndex((m) => m.id === 'cab-1');
    state.machines[cab1Idx] = {
      ...state.machines[cab1Idx],
      needsCoinTest: true,
      coinTestReason: 'SECURE_SETTING',
    };
    expect(forceReopenWithoutCoinTest(state, 'cab-1')).toBe(false);
    expect(state.machines[cab1Idx].needsCoinTest).toBe(true);

    // gamingPriority pulls Lead Tech onto sealed cabinet when Gaming is ON-SITE
    const hlIdx = state.machines.findIndex((m) => m.id === 'cab-7');
    state.machines[hlIdx] = triggerFault(state.machines[hlIdx], 'RAM_CLEAR_TILT');
    state.inspector.status = 'ON_SITE';
    state.inspector.onSiteRemainingSec = 30;
    state.inspector.auditChecked = true;
    expect(runGamingPriorityCheck(state)).toBe(true);
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    expect(lead.override?.kind).toBe('ASSIGN_MACHINE');
    expect(lead.override?.targetMachineId).toBe('cab-7');

    // rush_critical places a Rush order when a High Limit cabinet needs a zero-stock part
    const hl2Idx = state.machines.findIndex((m) => m.id === 'cab-8');
    state.machines[hl2Idx] = triggerFault(state.machines[hl2Idx], 'PSU_FAULT');
    state.partsInventory.POWER_SUPPLY = { good: 0, broken: 0 };
    setPartParLevel(state, 'POWER_SUPPLY', 2);
    state.cash = 10_000;
    const placed = runBenchAutoRestock(state);
    expect(placed.some((o) => o.partType === 'POWER_SUPPLY' && o.rush)).toBe(true);
  });

  it('tracks Gaming mood drops on rapid calls, boosts on batched visits, and scales tiered fines', () => {
    const state = createDefaultWorld();
    state.gamingMood = 75;
    state.lastGamingVisitSec = 10;
    state.elapsedSec = 20;

    // Rapid repeat call inside cooldown drops mood
    expect(scheduleInspector(state, 'STANDARD')).toBe(true);
    expect(getGamingMood(state)).toBe(75 - GAMING_MOOD_TUNING.spamPenalty);

    // Batched visit clearing 2 sealed cabs awards goodwill bonus
    state.inspector.status = 'ON_SITE';
    state.inspector.onSiteRemainingSec = 1;
    state.inspector.auditChecked = true;
    state.inspector.violationsThisVisit = 0;
    recordGamingSealCleared(state);
    recordGamingSealCleared(state);
    const moodBeforeDepart = getGamingMood(state);
    tickInspector(state, 2);
    expect(getGamingMood(state)).toBe(
      moodBeforeDepart + GAMING_MOOD_TUNING.batchBonusPerExtraCab + GAMING_MOOD_TUNING.cleanVisitBonus,
    );

    // Annoyed mood multiplies fines and surprise audits stamp clean cabs in green ink
    debugSetGamingMood(state, 15);
    expect(getGamingFineMultiplier(state)).toBe(GAMING_MOOD_TUNING.annoyedFineMultHigh);
    state.cash = 50_000;
    const fine = applyGamingFine(state, 'moderate', 'Test violation', 'cab-1');
    expect(fine.cashFine).toBe(
      Math.round(GAMING_MOOD_TUNING.fines.moderate.cash * GAMING_MOOD_TUNING.annoyedFineMultHigh),
    );
    expect(state.cash).toBe(50_000 - fine.cashFine);

    expect(triggerSurpriseGamingAudit(state)).toBe(true);
    const cleanAuditEntry = state.machines[1].mealLog.at(-1)!;
    expect(cleanAuditEntry.reason).toBe('GAMING_AUDIT');
    expect(getMealInkClass(cleanAuditEntry)).toBe('meal-ink-gaming');
  });

  it('runInternalAudit assigns Lead/Tech II, clears MEAL flags without public fines, and grants mood buffer', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    state.gamingMood = 50;
    state.cash = 5000;
    state.reputation = 90;

    // Seed MEAL ! flag, forgotten coin test, and awaiting inspector cabinet
    state.machines[0].mealLog.push({
      timestampSec: 5,
      initials: 'AL',
      role: 'green_tech',
      reason: 'DIAG',
      missedSignOff: true,
    });
    state.machines[1].needsCoinTest = true;
    state.machines[1].coinTestQueued = false;
    state.machines[2].state = 'AWAITING_INSPECTOR';

    expect(runInternalAudit(state)).toBe(true);
    expect(lead.floorJob?.kind).toBe('internal_audit');
    expect(lead.state).toBe('REPAIRING');

    const result = completeInternalAudit(state, lead);
    expect(result.mealFixed).toBe(1);
    expect(result.coinTestsQueued).toBe(1);
    expect(result.sealsStaged).toBe(1);
    expect(state.cash).toBe(5000);
    expect(state.reputation).toBe(90);
    expect(getGamingMood(state)).toBe(50 + AUDIT_TUNING.cleanAuditMoodBonus);
    expect(state.machines[0].mealLog.some((e) => e.missedSignOff)).toBe(false);
    const auditNote = state.machines[0].mealLog.at(-1)!;
    expect(auditNote.reason).toBe('INTERNAL_AUDIT');
    expect(getMealInkClass(auditNote)).toBe('meal-ink-tech');
    expect(state.machines[1].coinTestQueued).toBe(true);
    expect(state.machines[2].state).toBe('OUT_OF_SERVICE');
    expect(state.machines[2].oosReason).toBe('AWAITING_BOARD');
  });

  it('supports attendant convert_player priority when autoPitchPlayersClub is active', () => {
    const state = createDefaultWorld();
    const attendant = state.techs.find((t) => t.role === 'attendant')!;
    expect(getDefaultTaskPriorities('attendant')).toMatchObject({
      CUSTOMER_SERVICE: 1,
      convert_player: 2,
    });

    setFloorPolicy(state, 'autoPitchPlayersClub', true);
    const patronId = debugSpawnHappyAnonymousGuest(state)!;
    const patron = state.patrons.find((p) => p.id === patronId)!;
    expect(patron.isTracked).toBe(false);
    expect(patron.happiness).toBeGreaterThanOrEqual(POLICY_TUNING.autoPitchMinHappiness);

    // Priority override disables convert_player when toggled off
    expect(toggleTechTaskPriority(state, attendant.id, 'convert_player')).toBe(0);
    expect(claimNextConvertPlayerJob(attendant, state)).toBe(false);

    // Turn back on and promote above CUSTOMER_SERVICE
    expect(toggleTechTaskPriority(state, attendant.id, 'convert_player')).toBe(2);
    expect(moveTechTaskPriority(state, attendant.id, 'convert_player', 'up')).toBe(true);

    // Attendant claims guest, walks to cabinet, and enrolls them on deterministic roll
    tickTech(attendant, 0.1, state, () => 0.1);
    expect(attendant.floorJob?.kind).toBe('convert_player');
    expect(attendant.floorJob?.patronId).toBe(patronId);

    for (let step = 0; step < 300; step += 1) {
      tickWorld(state, 0.1, () => 0.1);
      if (patron.isTracked) break;
    }
    expect(patron.isTracked).toBe(true);
    expect(patron.playerName).toBeTruthy();
  });

  it('allows early Gaming dismissal with a mood boost while blocking during surprise audits or active sealed repairs', () => {
    const state = createDefaultWorld();
    state.gamingMood = 60;

    // Blocked when IDLE or SCHEDULED
    expect(canDismissInspectorEarly(state).ok).toBe(false);
    expect(dismissInspectorEarly(state)).toBe(false);
    expect(scheduleInspector(state, 'STANDARD')).toBe(true);
    expect(dismissInspectorEarly(state)).toBe(false);

    // Blocked during a surprise audit
    state.inspector.status = 'IDLE';
    expect(triggerSurpriseGamingAudit(state)).toBe(true);
    expect(canDismissInspectorEarly(state).ok).toBe(false);
    expect(dismissInspectorEarly(state)).toBe(false);

    // Blocked while a sealed cabinet is actively REPAIRING
    state.inspector.isSurpriseAudit = false;
    state.inspector.auditChecked = true;
    const cabIdx = state.machines.findIndex((m) => m.id === 'cab-7');
    state.machines[cabIdx] = {
      ...state.machines[cabIdx],
      state: 'REPAIRING',
      activeFaultId: 'RAM_CLEAR_TILT',
    };
    expect(canDismissInspectorEarly(state).ok).toBe(false);
    expect(dismissInspectorEarly(state)).toBe(false);

    // Allowed once no sealed repair is active -> resets to IDLE and boosts mood
    state.machines[cabIdx] = {
      ...state.machines[cabIdx],
      state: 'IDLE',
      activeFaultId: null,
    };
    expect(canDismissInspectorEarly(state).ok).toBe(true);
    expect(dismissInspectorEarly(state)).toBe(true);
    expect(state.inspector.status).toBe('IDLE');
    expect(getGamingMood(state)).toBe(60 + GAMING_MOOD_TUNING.earlyDismissMoodBonus);
  });

  it('records structured audit reports for internal & surprise Gaming audits and ring-buffers at maxEntries', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const cab1 = state.machines[0];
    cab1.mealLog.push({
      timestampSec: 5,
      initials: 'AL',
      role: 'green_tech',
      reason: 'DIAG',
      missedSignOff: true,
    });
    const cab2Idx = 1;
    state.machines[cab2Idx] = {
      ...state.machines[cab2Idx],
      needsCoinTest: true,
      coinTestQueued: false,
      state: 'IDLE',
    };

    const res = completeInternalAudit(state, lead);
    expect(res.mealFixed).toBe(1);
    expect(res.coinTestsQueued).toBe(1);
    expect(state.auditLog).toHaveLength(1);
    expect(state.auditLog![0]).toMatchObject({
      kind: 'internal',
      passed: false,
      mealFlagsFixed: 1,
      coinTestsQueued: 1,
      finesTotal: 0,
      gamingRepDelta: AUDIT_TUNING.cleanAuditMoodBonus,
    });
    expect(state.auditLog![0].findings.length).toBe(2);

    // Surprise Gaming audit on clean floor records a PASS report
    expect(triggerSurpriseGamingAudit(state)).toBe(true);
    expect(state.auditLog).toHaveLength(2);
    expect(state.auditLog![1]).toMatchObject({
      kind: 'gaming_surprise',
      passed: true,
      violationsFound: 0,
      finesTotal: 0,
    });

    // Surprise Gaming audit with active NEEDS_COIN_TEST in play records violations & fines
    state.inspector.status = 'IDLE';
    const cab3Idx = 2;
    state.machines[cab3Idx] = {
      ...state.machines[cab3Idx],
      needsCoinTest: true,
      state: 'IN_USE',
    };
    expect(triggerSurpriseGamingAudit(state)).toBe(true);
    expect(state.auditLog![2]).toMatchObject({
      kind: 'gaming_surprise',
      passed: false,
      violationsFound: 1,
    });
    expect(state.auditLog![2].finesTotal).toBeGreaterThan(0);

    // Ring buffer caps at maxEntries
    for (let i = 0; i < AUDIT_LOG_TUNING.maxEntries + 10; i += 1) {
      appendAuditReport(state, {
        kind: 'internal',
        auditorName: 'Morgan Vance',
        auditorInitials: 'MV',
        passed: true,
        mealFlagsFixed: 0,
        coinTestsQueued: 0,
        sealsStaged: 0,
        violationsFound: 0,
        finesTotal: 0,
        gamingRepDelta: 0,
        summary: `Entry ${i}`,
        findings: ['Clean'],
      });
    }
    expect(state.auditLog).toHaveLength(AUDIT_LOG_TUNING.maxEntries);
  });
});
