import { CABINET_TYPE_DEFS } from '../sim/cabinetConfig';
import { CABINET_MODELS } from '../sim/cabinets';
import type { FaultId } from '../sim/types';

export interface RadioClauseDef {
  readonly id: string;
  readonly kind: 'intro' | 'location' | 'fault' | 'roger';
  readonly text: string;
  readonly label?: string;
}

export const ALL_RADIO_ROGER_CLAUSES: readonly RadioClauseDef[] = [
  { id: 'roger_copy_omw', kind: 'roger', text: 'Copy that, on my way.', label: 'Copy that, on my way.' },
  { id: 'roger_heading_over', kind: 'roger', text: 'Roger, heading over now.', label: 'Roger, heading over now.' },
  { id: 'roger_ten_four', kind: 'roger', text: 'Ten-four, on my way.', label: 'Ten-four, on my way.' },
  { id: 'roger_got_it', kind: 'roger', text: "Copy, I've got it.", label: "Copy, I've got it." },
  { id: 'roger_heading_there', kind: 'roger', text: 'Got it, heading there now.', label: 'Got it, heading there now.' },
];

export const ALL_RADIO_INTRO_CLAUSES: readonly RadioClauseDef[] = [
  { id: 'intro_slot_tech_needed', kind: 'intro', text: 'Slot tech needed', label: 'Slot tech needed' },
  { id: 'intro_service_call', kind: 'intro', text: 'Service call', label: 'Service call' },
  { id: 'intro_need_a_tech', kind: 'intro', text: 'Need a tech', label: 'Need a tech' },
  { id: 'intro_can_i_get_a_tech', kind: 'intro', text: 'Can I get a tech', label: 'Can I get a tech' },
  { id: 'intro_tech_requested', kind: 'intro', text: 'Tech requested', label: 'Tech requested' },
  { id: 'intro_need_a_slot_tech', kind: 'intro', text: 'Need a slot tech', label: 'Need a slot tech' },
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
