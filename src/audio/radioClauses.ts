import { CABINET_TYPE_DEFS } from '../sim/cabinetConfig';
import { CABINET_MODELS } from '../sim/cabinets';
import { SLOT_THEME_CATALOG } from '../sim/world/slotThemes';
import type { FaultId } from '../sim/types';

export interface RadioClauseDef {
  readonly id: string;
  readonly kind: 'intro' | 'location' | 'fault' | 'roger' | 'roger_opener';
  readonly text: string;
  readonly label?: string;
}

export const ROGER_LOCATION_FREE_CHANCE = 0.55;

/**
 * Strips Kokoro misaki inline stress/phoneme markup (e.g. `[tech](+1)` or
 * `[now](-1)`) into plain display text and collapses stray whitespace.
 */
export function stripTtsMarkup(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((?:[+-]?\d+(?:\.\d+)?|\/[^/]*\/)\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export const ALL_RADIO_ROGER_CLAUSES: readonly RadioClauseDef[] = [
  { id: 'roger_copy_omw', kind: 'roger', text: 'Copy, on my way.', label: 'Copy, on my way.' },
  { id: 'roger_ten_four_over', kind: 'roger', text: 'Ten-four, heading over.', label: 'Ten-four, heading over.' },
  { id: 'roger_got_it', kind: 'roger', text: "Roger, I've got it.", label: "Roger, I've got it." },
  { id: 'roger_en_route', kind: 'roger', text: 'Copy that, en route.', label: 'Copy that, en route.' },
  { id: 'roger_omw_now', kind: 'roger', text: 'On my way now.', label: 'On my way now.' },
  { id: 'roger_heading_out', kind: 'roger', text: 'Got it, heading out.', label: 'Got it, heading out.' },
];

export const ALL_RADIO_ROGER_OPENERS: readonly RadioClauseDef[] = [
  { id: 'roger_open_copy_that', kind: 'roger_opener', text: 'Copy that.', label: 'Copy that.' },
  { id: 'roger_open_roger', kind: 'roger_opener', text: 'Roger.', label: 'Roger.' },
  { id: 'roger_open_ten_four', kind: 'roger_opener', text: 'Ten-four.', label: 'Ten-four.' },
  { id: 'roger_open_got_it', kind: 'roger_opener', text: 'Got it.', label: 'Got it.' },
];

export const ALL_RADIO_INTRO_CLAUSES: readonly RadioClauseDef[] = [
  { id: 'intro_hey_slot_tech', kind: 'intro', text: 'Hey, slot [tech](+1)?', label: 'Hey, slot tech?' },
  { id: 'intro_floor_to_tech', kind: 'intro', text: 'Floor to tech.', label: 'Floor to tech.' },
  { id: 'intro_hey_need_tech', kind: 'intro', text: 'Hey, need a [tech](+1).', label: 'Hey, need a tech.' },
  { id: 'intro_tech_needed_floor', kind: 'intro', text: 'Tech needed on floor.', label: 'Tech needed on floor.' },
  { id: 'intro_dispatch_slot_tech', kind: 'intro', text: 'Dispatch to slot tech.', label: 'Dispatch to slot tech.' },
  { id: 'intro_heads_up_slot_tech', kind: 'intro', text: 'Heads up, slot tech.', label: 'Heads up, slot tech.' },
];

const FAULT_CLAUSE_LIST: readonly { readonly faultId: FaultId; readonly text: string }[] = [
  { faultId: 'TITO_PAPER_OUT', text: 'out of ticket paper.' },
  { faultId: 'TITO_JAM', text: 'printer is jammed.' },
  { faultId: 'BILL_VAL_JAM', text: 'bill acceptor is jammed.' },
  { faultId: 'BILL_VAL_FAIL', text: "won't take any bills." },
  { faultId: 'DOOR_OPEN_TILT', text: 'says door open.' },
  { faultId: 'BUTTON_STUCK', text: 'button is stuck.' },
  { faultId: 'TOUCH_DRIFT', text: "touchscreen isn't working right." },
  { faultId: 'TOUCH_DEAD', text: "touchscreen isn't responding." },
  { faultId: 'PSU_FAULT', text: 'machine went dark.' },
  { faultId: 'RAM_CLEAR_TILT', text: "machine's locked up with an error." },
  { faultId: 'CASHBOX_FULL', text: 'cashbox is full.' },
];

export function slugifyRadioClause(text: string): string {
  return text
    .toLowerCase()
    .replace(/[™®©*#]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function buildLocationClauses(): readonly RadioClauseDef[] {
  const seen = new Set<string>();
  const out: RadioClauseDef[] = [
    {
      id: 'loc_the_floor',
      kind: 'location',
      text: 'on the floor',
      label: 'the floor',
    },
  ];
  seen.add('loc_the_floor');

  const allThemes: string[] = [
    ...CABINET_TYPE_DEFS.reel.themes,
    ...CABINET_TYPE_DEFS.video.themes,
    ...CABINET_TYPE_DEFS.poker.themes,
    ...CABINET_MODELS.penny.themes,
    ...CABINET_MODELS.video.themes,
    ...CABINET_MODELS.high_limit.themes,
    ...SLOT_THEME_CATALOG.map((t) => t.name),
  ];

  for (const theme of allThemes) {
    const slug = slugifyRadioClause(theme);
    const id = `loc_${slug}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      kind: 'location',
      text: `at ${theme.replace(/&/g, 'and')}`,
      label: theme,
    });
  }
  return out;
}

function buildFaultClauses(): readonly RadioClauseDef[] {
  const out: RadioClauseDef[] = FAULT_CLAUSE_LIST.map((f) => ({
    id: `flt_${f.faultId.toLowerCase()}`,
    kind: 'fault',
    text: f.text,
    label: f.faultId,
  }));
  out.push({
    id: 'flt_service_tilt',
    kind: 'fault',
    text: "machine's tilted.",
    label: 'SERVICE_TILT',
  });
  return out;
}

export const ALL_RADIO_LOCATION_CLAUSES: readonly RadioClauseDef[] = buildLocationClauses();
export const ALL_RADIO_FAULT_CLAUSES: readonly RadioClauseDef[] = buildFaultClauses();
export const ALL_RADIO_CLAUSES: readonly RadioClauseDef[] = [
  ...ALL_RADIO_INTRO_CLAUSES,
  ...ALL_RADIO_LOCATION_CLAUSES,
  ...ALL_RADIO_FAULT_CLAUSES,
  ...ALL_RADIO_ROGER_CLAUSES,
  ...ALL_RADIO_ROGER_OPENERS,
];

const LOCATION_IDS = new Set(ALL_RADIO_LOCATION_CLAUSES.map((c) => c.id));
const FAULT_IDS = new Set(ALL_RADIO_FAULT_CLAUSES.map((c) => c.id));

export function resolveLocationClauseId(themeName?: string, spokenName?: string): string {
  const raw = spokenName && spokenName.trim().length > 0 ? spokenName : themeName;
  if (!raw || raw.trim().length === 0) return 'loc_the_floor';
  const id = `loc_${slugifyRadioClause(raw)}`;
  return LOCATION_IDS.has(id) ? id : 'loc_the_floor';
}

export function resolveFaultClauseId(faultId?: FaultId | null): string {
  if (faultId) {
    const id = `flt_${faultId.toLowerCase()}`;
    if (FAULT_IDS.has(id)) return id;
  }
  return 'flt_service_tilt';
}

export const GENERIC_TURN2_GO_AHEAD_CLAUSES: readonly RadioClauseDef[] = [
  { id: 't2_go_ahead', kind: 'roger', text: 'Go ahead.', label: 'Go ahead.' },
  { id: 't2_yeah_go_ahead', kind: 'roger', text: 'Yeah, go ahead.', label: 'Yeah, go ahead.' },
  { id: 't2_open_go_ahead', kind: 'roger', text: "I'm open, go ahead.", label: "I'm open, go ahead." },
  { id: 't2_send_it', kind: 'roger', text: 'Go ahead, send it.', label: 'Go ahead, send it.' },
];

const FAULT_SPOKEN_LABELS: Readonly<Record<FaultId, string>> = {
  TITO_PAPER_OUT: 'out of ticket paper',
  TITO_JAM: 'printer is jammed',
  BILL_VAL_JAM: 'bill acceptor is jammed',
  BILL_VAL_FAIL: "won't take any bills",
  DOOR_OPEN_TILT: 'says door open',
  BUTTON_STUCK: 'button is stuck',
  TOUCH_DRIFT: "touchscreen isn't working right",
  TOUCH_DEAD: "touchscreen isn't responding",
  PSU_FAULT: 'machine went dark',
  RAM_CLEAR_TILT: "machine's locked up with an error",
  CASHBOX_FULL: 'cashbox is full',
};

const ABBR_REPLACEMENTS: readonly [RegExp, string][] = [
  [/\bNVRAM\b/g, 'N V ram'],
  [/\bTITO\b/g, 'ticket'],
  [/\bPSU\b/g, 'power supply'],
  [/\bBV\b/g, 'bill validator'],
  [/\bOOS\b/g, 'out of service'],
  [/\bRAM\b/g, 'ram'],
];

export function normalizeRadioThemeName(themeName?: string, spokenName?: string): string {
  const raw = spokenName && spokenName.trim().length > 0 ? spokenName : themeName;
  if (!raw || raw.trim().length === 0) return 'the floor';
  const cleaned = raw
    .replace(/[™®©*#]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[!?]{2,}/g, '')
    .replace(/[!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 0 ? cleaned : 'the floor';
}

export function formatRadioFaultLabel(faultId?: FaultId | null, symptomLabel?: string): string {
  if (faultId && FAULT_SPOKEN_LABELS[faultId]) {
    return FAULT_SPOKEN_LABELS[faultId];
  }
  const raw = (symptomLabel ?? '').trim();
  if (!raw) return "machine's tilted";
  let out = raw.replace(/[_/]+/g, ' ');
  for (const [pattern, replacement] of ABBR_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
