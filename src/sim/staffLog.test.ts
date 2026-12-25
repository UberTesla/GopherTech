import { describe, expect, it } from 'vitest';
import {
  STAFF_LOG_TUNING,
  addStaffNote,
  appendMealEntry,
  appendStaffLog,
  completeMachineAudit,
  createDefaultWorld,
  deriveDisciplineTags,
  fireStaff,
  getFormerStaffLogProfiles,
  getStaffLog,
  getStaffTagCounts,
  pairTechs,
  resolveCoinTest,
  toggleStaffLogTag,
  issueDiscipline,
} from './world';
import { getStaffInitials } from './meal';

describe('Task 43: Per-Staff Tagged Action & Discipline Logs', () => {
  it('enforces independent 100-entry ring cap per staff, deduplicates tags, and always includes kind tag', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const green = state.techs.find((t) => t.role === 'green_tech')!;

    appendStaffLog(state, {
      tech: green,
      kind: 'action',
      summary: 'Protected entry',
      tags: ['repair', 'repair', 'clean'],
    });
    const first = getStaffLog(state, green.id)[0];
    expect(first.tags).toEqual(['action', 'repair', 'clean']);

    // Flood lead beyond cap -> green's log remains untouched
    for (let i = 0; i < STAFF_LOG_TUNING.maxEntriesPerStaff + 25; i += 1) {
      appendStaffLog(state, {
        tech: lead,
        kind: 'action',
        summary: `Lead entry ${i}`,
        tags: ['repair'],
      });
    }
    expect(state.staffLogs![lead.id]).toHaveLength(STAFF_LOG_TUNING.maxEntriesPerStaff);
    expect(state.staffLogs![green.id]).toHaveLength(1);
    expect(getStaffLog(state, lead.id)[0].summary).toBe(
      `Lead entry ${STAFF_LOG_TUNING.maxEntriesPerStaff + 24}`,
    );
  });

  it('filters newest-first by kind, tags (any vs all), machineId, and search', () => {
    const state = createDefaultWorld();
    const tech = state.techs[0];
    state.elapsedSec = 10;
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: 'Fixed printer jam',
      machineId: 'cab-1',
      tags: ['repair', 'clean'],
    });
    state.elapsedSec = 20;
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: 'Coin test failed',
      detail: 'Meter delta miscount',
      machineId: 'cab-2',
      tags: ['coin_test', 'error'],
    });
    state.elapsedSec = 30;
    appendStaffLog(state, {
      tech,
      kind: 'discipline',
      summary: 'Verbal coaching issued',
      machineId: 'cab-2',
      tags: ['verbal', 'policy'],
    });

    const all = getStaffLog(state, tech.id);
    expect(all.map((e) => e.t)).toEqual([30, 20, 10]);

    expect(getStaffLog(state, tech.id, { kind: 'discipline' })).toHaveLength(1);
    expect(getStaffLog(state, tech.id, { tags: ['repair', 'verbal'], matchMode: 'any' })).toHaveLength(2);
    expect(getStaffLog(state, tech.id, { tags: ['coin_test', 'error'], matchMode: 'all' })).toHaveLength(1);
    expect(getStaffLog(state, tech.id, { tags: ['coin_test', 'repair'], matchMode: 'all' })).toHaveLength(0);
    expect(getStaffLog(state, tech.id, { machineId: 'cab-2' })).toHaveLength(2);
    expect(getStaffLog(state, tech.id, { search: 'miscount' })).toHaveLength(1);

    const counts = getStaffTagCounts(state, tech.id);
    expect(counts.action).toBe(2);
    expect(counts.discipline).toBe(1);
    expect(counts.error).toBe(1);
  });

  it('toggles only supervisor flags and adds manual notes preserving base tags', () => {
    const state = createDefaultWorld();
    const tech = state.techs[0];
    const entry = appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: 'Check BV',
      tags: ['diagnostic'],
    });

    // Core tags cannot be toggled off
    expect(toggleStaffLogTag(state, tech.id, entry.id, 'diagnostic')).toBe(false);
    expect(entry.tags).toContain('diagnostic');

    // Supervisor flags toggle cleanly
    expect(toggleStaffLogTag(state, tech.id, entry.id, 'follow_up')).toBe(true);
    expect(entry.tags).toContain('follow_up');
    expect(toggleStaffLogTag(state, tech.id, entry.id, 'follow_up')).toBe(true);
    expect(entry.tags).not.toContain('follow_up');

    const note = addStaffNote(state, tech.id, 'Reviewed MEAL habits', ['commend']);
    expect(note).not.toBeNull();
    expect(note!.tags).toEqual(['action', 'manual', 'commend']);
  });

  it('hydrates legacy disciplineLog entries via deriveDisciplineTags and deduplicates mirrored entries', () => {
    const state = createDefaultWorld();
    const tech = state.techs[0];

    const derived = deriveDisciplineTags({
      action: 'written',
      issuedBy: 'gaming',
      reason: 'Skipped coin test',
    });
    expect(derived).toEqual(['discipline', 'written', 'gaming_board']);

    // Inject unmirrored legacy discipline entry
    state.disciplineLog = [
      {
        id: 'legacy-1',
        t: 5,
        day: 1,
        shift: 'day',
        staffId: tech.id,
        initials: 'T.T.',
        staffName: tech.name,
        action: 'verbal',
        reason: 'Legacy write-up',
        issuedBy: 'policy',
        levelAfter: 1,
      },
    ];
    expect(getStaffLog(state, tech.id)).toHaveLength(1);
    expect(getStaffLog(state, tech.id)[0].tags).toEqual(['discipline', 'verbal', 'policy']);

    // Add mirrored copy with same sourceDisciplineId -> still only 1 entry
    appendStaffLog(state, {
      tech,
      kind: 'discipline',
      summary: 'VERBAL: Legacy write-up',
      tags: ['verbal', 'policy'],
      sourceDisciplineId: 'legacy-1',
    });
    expect(getStaffLog(state, tech.id)).toHaveLength(1);
  });

  it('instruments coin tests, audits, pairing, discipline, and retains former staff logs after termination', () => {
    const state = createDefaultWorld();
    const lead = state.techs.find((t) => t.role === 'lead_tech')!;
    const green = state.techs.find((t) => t.role === 'green_tech')!;
    green.techTier = 'I';

    // Shadow pairing logs on both
    expect(pairTechs(state, green.id, lead.id)).toBe(true);
    expect(getStaffLog(state, green.id, { tags: ['shadow'] }).length).toBeGreaterThanOrEqual(1);
    expect(getStaffLog(state, lead.id, { tags: ['shadow'] }).length).toBeGreaterThanOrEqual(1);

    // Coin test fail logs error + detail, then pass logs clean
    state.machines[0] = {
      ...state.machines[0],
      state: 'IDLE',
      activeFaultId: null,
      needsCoinTest: true,
      coinTestOrigin: 'audit',
    };
    const failRes = resolveCoinTest(state, state.machines[0].id, green.id, () => 0.01);
    expect(failRes.passed).toBe(false);
    const failEntry = getStaffLog(state, green.id, { tags: ['coin_test', 'error'], matchMode: 'all' })[0];
    expect(failEntry).toBeDefined();
    expect(failEntry.detail).toBe(failRes.reason);

    const passRes = resolveCoinTest(state, state.machines[0].id, lead.id, () => 0.99);
    expect(passRes.passed).toBe(true);
    expect(getStaffLog(state, lead.id, { tags: ['coin_test', 'clean'], matchMode: 'all' }).length).toBe(1);

    // Single-machine remediate logs audit + remediate and mirrors coaching to green tech
    appendMealEntry(state.machines[1], {
      timestampSec: state.elapsedSec,
      initials: getStaffInitials(green),
      role: green.role,
      reason: 'DIAG',
      missedSignOff: true,
    });
    completeMachineAudit(state, state.machines[1].id, lead);
    expect(getStaffLog(state, lead.id, { tags: ['audit', 'remediate'], matchMode: 'all' }).length).toBe(1);
    expect(getStaffLog(state, green.id, { tags: ['discipline', 'coaching', 'internal_audit'], matchMode: 'all' }).length).toBeGreaterThanOrEqual(1);

    // Discipline escalation & termination retain former staff log
    issueDiscipline(state, green.id, 'Repeat miss', 'manual');
    const fireRes = fireStaff(state, green.id, () => 0.01);
    expect(fireRes.fired).toBe(true);
    expect(getStaffLog(state, green.id, { tags: ['terminated'] }).length).toBe(1);
    const former = getFormerStaffLogProfiles(state);
    expect(former.some((f) => f.staffId === green.id)).toBe(true);
  });
});
