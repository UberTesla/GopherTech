import { describe, expect, it } from 'vitest';
import type { FaultId } from '../sim/types';
import {
  ALL_RADIO_CLAUSES,
  ALL_RADIO_FAULT_CLAUSES,
  ALL_RADIO_INTRO_CLAUSES,
  ALL_RADIO_LOCATION_CLAUSES,
  ALL_RADIO_ROGER_CLAUSES,
  ALL_RADIO_ROGER_OPENERS,
  GENERIC_TURN2_GO_AHEAD_CLAUSES,
  ROGER_LOCATION_FREE_CHANCE,
  formatRadioFaultLabel,
  normalizeRadioThemeName,
  resolveFaultClauseId,
  resolveLocationClauseId,
  slugifyRadioClause,
  stripTtsMarkup,
} from './radioClauses';

const ALL_FAULT_IDS: readonly FaultId[] = [
  'TITO_PAPER_OUT',
  'TITO_JAM',
  'BILL_VAL_JAM',
  'BILL_VAL_FAIL',
  'DOOR_OPEN_TILT',
  'BUTTON_STUCK',
  'TOUCH_DRIFT',
  'TOUCH_DEAD',
  'PSU_FAULT',
  'RAM_CLEAR_TILT',
];

describe('radioClauses', () => {
  it('exposes the expected roger chance and clause constants', () => {
    expect(ROGER_LOCATION_FREE_CHANCE).toBe(0.55);

    expect(ALL_RADIO_ROGER_CLAUSES.length).toBe(6);
    for (const clause of ALL_RADIO_ROGER_CLAUSES) {
      expect(clause.kind).toBe('roger');
      expect(clause.label).toBe(clause.text);
      expect(clause.text.length).toBeGreaterThan(0);
    }

    expect(ALL_RADIO_ROGER_OPENERS.length).toBe(4);
    for (const clause of ALL_RADIO_ROGER_OPENERS) {
      expect(clause.kind).toBe('roger_opener');
      expect(clause.id.startsWith('roger_open_')).toBe(true);
      expect(clause.label).toBe(clause.text);
    }

    expect(ALL_RADIO_INTRO_CLAUSES.length).toBe(6);
    for (const clause of ALL_RADIO_INTRO_CLAUSES) {
      expect(clause.kind).toBe('intro');
      expect(clause.id.startsWith('intro_')).toBe(true);
      expect(clause.label).toBe(stripTtsMarkup(clause.text));
    }

    expect(GENERIC_TURN2_GO_AHEAD_CLAUSES.length).toBe(4);
    for (const clause of GENERIC_TURN2_GO_AHEAD_CLAUSES) {
      expect(clause.kind).toBe('roger');
      expect(clause.id.startsWith('t2_')).toBe(true);
      expect(clause.label).toBe(clause.text);
    }
  });

  it('builds location clauses from the floor plus deduplicated cabinet themes', () => {
    expect(ALL_RADIO_LOCATION_CLAUSES.length).toBe(52);
    expect(ALL_RADIO_LOCATION_CLAUSES[0]).toEqual({
      id: 'loc_the_floor',
      kind: 'location',
      text: 'on the floor',
      label: 'the floor',
    });

    const ids = ALL_RADIO_LOCATION_CLAUSES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe('loc_the_floor');

    for (const clause of ALL_RADIO_LOCATION_CLAUSES) {
      expect(clause.kind).toBe('location');
      expect(clause.id.startsWith('loc_')).toBe(true);
      expect(clause.text.length).toBeGreaterThan(0);
      expect(clause.text).not.toContain('&');
    }

    const aces = ALL_RADIO_LOCATION_CLAUSES.find((c) => c.id === 'loc_aces_and_faces');
    expect(aces).toBeDefined();
    expect(aces?.label).toBe('Aces & Faces');
    expect(aces?.text).toBe('at Aces and Faces');

    const dragon = ALL_RADIO_LOCATION_CLAUSES.find((c) => c.id === 'loc_dragons_pearl');
    expect(dragon).toBeDefined();
    expect(dragon?.label).toBe("Dragon's Pearl");
    expect(dragon?.text).toBe("at Dragon's Pearl");

    const copper = ALL_RADIO_LOCATION_CLAUSES.filter((c) => c.id === 'loc_copper_mine');
    expect(copper.length).toBe(1);
    const lucky = ALL_RADIO_LOCATION_CLAUSES.filter((c) => c.id === 'loc_lucky_7s');
    expect(lucky.length).toBe(1);
  });

  it('builds fault clauses for all ten faults plus the service tilt fallback', () => {
    expect(ALL_RADIO_FAULT_CLAUSES.length).toBe(12);
    const ids = ALL_RADIO_FAULT_CLAUSES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const faultId of ALL_FAULT_IDS) {
      const clause = ALL_RADIO_FAULT_CLAUSES.find(
        (c) => c.id === `flt_${faultId.toLowerCase()}`,
      );
      expect(clause).toBeDefined();
      expect(clause?.kind).toBe('fault');
      expect(clause?.label).toBe(faultId);
      expect(clause?.text.endsWith('.')).toBe(true);
    }

    const tilt = ALL_RADIO_FAULT_CLAUSES[ALL_RADIO_FAULT_CLAUSES.length - 1];
    expect(tilt).toEqual({
      id: 'flt_service_tilt',
      kind: 'fault',
      text: "machine's tilted.",
      label: 'SERVICE_TILT',
    });
  });

  it('combines all clause arrays in order without duplicate ids', () => {
    expect(ALL_RADIO_CLAUSES).toEqual([
      ...ALL_RADIO_INTRO_CLAUSES,
      ...ALL_RADIO_LOCATION_CLAUSES,
      ...ALL_RADIO_FAULT_CLAUSES,
      ...ALL_RADIO_ROGER_CLAUSES,
      ...ALL_RADIO_ROGER_OPENERS,
    ]);
    expect(ALL_RADIO_CLAUSES.length).toBe(80);

    const ids = ALL_RADIO_CLAUSES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('strips Kokoro misaki inline markup and collapses whitespace', () => {
    expect(stripTtsMarkup('Hey, slot [tech](+1)?')).toBe('Hey, slot tech?');
    expect(stripTtsMarkup('[now](-1) is the time')).toBe('now is the time');
    expect(stripTtsMarkup('volume [+0.5] test')).toBe('volume [+0.5] test');
    expect(stripTtsMarkup('[word](+0.5) and [other](-2)')).toBe('word and other');
    expect(stripTtsMarkup('[tech](/tɛk/) here')).toBe('tech here');
    expect(stripTtsMarkup('  a   [b](+1)\t line  ')).toBe('a b line');
    expect(stripTtsMarkup('')).toBe('');
    expect(stripTtsMarkup('   ')).toBe('');
    expect(stripTtsMarkup('[tech] unmatched')).toBe('[tech] unmatched');
  });

  it('slugifies text into stable location-style ids', () => {
    expect(slugifyRadioClause('Lucky 7s')).toBe('lucky_7s');
    expect(slugifyRadioClause("Pharaoh's Fortune")).toBe('pharaohs_fortune');
    expect(slugifyRadioClause('Aces & Faces')).toBe('aces_and_faces');
    expect(slugifyRadioClause('Dragon Link™')).toBe('dragon_link');
    expect(slugifyRadioClause('  Hello,   World!  ')).toBe('hello_world');
    expect(slugifyRadioClause('multi--dash__value')).toBe('multi_dash_value');
    expect(slugifyRadioClause('©2026 #1 *Brand*')).toBe('2026_1_brand');
    expect(slugifyRadioClause('')).toBe('');
    expect(slugifyRadioClause('™®©*#')).toBe('');
    expect(slugifyRadioClause('&')).toBe('and');
  });

  it('resolves location clause ids from spoken/theme names with the floor fallback', () => {
    expect(resolveLocationClauseId()).toBe('loc_the_floor');
    expect(resolveLocationClauseId(undefined, undefined)).toBe('loc_the_floor');
    expect(resolveLocationClauseId('', '')).toBe('loc_the_floor');
    expect(resolveLocationClauseId('   ', '   ')).toBe('loc_the_floor');
    expect(resolveLocationClauseId("Dragon's Pearl")).toBe('loc_dragons_pearl');
    expect(resolveLocationClauseId("Dragon's Pearl", 'Lucky 7s')).toBe('loc_lucky_7s');
    expect(resolveLocationClauseId("Dragon's Pearl", '   ')).toBe('loc_dragons_pearl');
    expect(resolveLocationClauseId("Dragon's Pearl", '')).toBe('loc_dragons_pearl');
    expect(resolveLocationClauseId('Dragon Link™')).toBe('loc_the_floor');
    expect(resolveLocationClauseId('Aces & Faces')).toBe('loc_aces_and_faces');
    expect(resolveLocationClauseId('the floor')).toBe('loc_the_floor');
    expect(resolveLocationClauseId('Unknown Theme XYZ')).toBe('loc_the_floor');
  });

  it('resolves fault clause ids and falls back to service tilt', () => {
    for (const faultId of ALL_FAULT_IDS) {
      expect(resolveFaultClauseId(faultId)).toBe(`flt_${faultId.toLowerCase()}`);
    }
    expect(resolveFaultClauseId('TITO_JAM')).toBe('flt_tito_jam');
    expect(resolveFaultClauseId(undefined)).toBe('flt_service_tilt');
    expect(resolveFaultClauseId(null)).toBe('flt_service_tilt');
    expect(resolveFaultClauseId('' as FaultId)).toBe('flt_service_tilt');
    expect(resolveFaultClauseId('NOT_A_REAL_FAULT' as FaultId)).toBe('flt_service_tilt');
    expect(resolveFaultClauseId('SERVICE_TILT' as FaultId)).toBe('flt_service_tilt');
  });

  it('normalizes theme names with cleanup and the floor fallback', () => {
    expect(normalizeRadioThemeName()).toBe('the floor');
    expect(normalizeRadioThemeName('', '')).toBe('the floor');
    expect(normalizeRadioThemeName('   ')).toBe('the floor');
    expect(normalizeRadioThemeName('Dragon Link™')).toBe('Dragon Link');
    expect(normalizeRadioThemeName('Aces & Faces')).toBe('Aces and Faces');
    expect(normalizeRadioThemeName('  Mega   Bonus®  ')).toBe('Mega Bonus');
    expect(normalizeRadioThemeName('Wait!!!')).toBe('Wait');
    expect(normalizeRadioThemeName('What??')).toBe('What');
    expect(normalizeRadioThemeName('Really?!')).toBe('Really');
    expect(normalizeRadioThemeName('*#Special# Edition*')).toBe('Special Edition');
    expect(normalizeRadioThemeName('!!!')).toBe('the floor');
    expect(normalizeRadioThemeName('Theme', 'Spoken Name')).toBe('Spoken Name');
    expect(normalizeRadioThemeName('Theme', '   ')).toBe('Theme');
    expect(normalizeRadioThemeName('Theme', '')).toBe('Theme');
  });

  it('formats fault labels from known fault ids and cleans unknown symptom labels', () => {
    expect(formatRadioFaultLabel('TITO_PAPER_OUT')).toBe('out of ticket paper');
    expect(formatRadioFaultLabel('TITO_JAM')).toBe('printer is jammed');
    expect(formatRadioFaultLabel('BILL_VAL_JAM')).toBe('bill acceptor is jammed');
    expect(formatRadioFaultLabel('BILL_VAL_FAIL')).toBe("won't take any bills");
    expect(formatRadioFaultLabel('DOOR_OPEN_TILT')).toBe('says door open');
    expect(formatRadioFaultLabel('BUTTON_STUCK')).toBe('button is stuck');
    expect(formatRadioFaultLabel('TOUCH_DRIFT')).toBe("touchscreen isn't working right");
    expect(formatRadioFaultLabel('TOUCH_DEAD')).toBe("touchscreen isn't responding");
    expect(formatRadioFaultLabel('PSU_FAULT')).toBe('machine went dark');
    expect(formatRadioFaultLabel('RAM_CLEAR_TILT')).toBe(
      "machine's locked up with an error",
    );

    // Known fault id wins over a supplied symptom label
    expect(formatRadioFaultLabel('PSU_FAULT', 'ignored label')).toBe('machine went dark');

    expect(formatRadioFaultLabel()).toBe("machine's tilted");
    expect(formatRadioFaultLabel(null)).toBe("machine's tilted");
    expect(formatRadioFaultLabel(undefined, '   ')).toBe("machine's tilted");

    expect(formatRadioFaultLabel(undefined, 'PSU_FAULT')).toBe('power supply fault');
    expect(formatRadioFaultLabel(null, 'NVRAM / RAM error')).toBe('n v ram ram error');
    expect(formatRadioFaultLabel(undefined, 'TITO_AND_BV_OOS')).toBe(
      'ticket and bill validator out of service',
    );
    expect(formatRadioFaultLabel(undefined, '  Screen__Glitch  ')).toBe('screen glitch');
    expect(formatRadioFaultLabel(undefined, 'nvram')).toBe('nvram');
    expect(formatRadioFaultLabel('UNKNOWN' as FaultId, 'TITO_JAM_FAULT')).toBe(
      'ticket jam fault',
    );
  });
});
