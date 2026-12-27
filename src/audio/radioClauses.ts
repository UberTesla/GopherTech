import { CABINET_TYPE_DEFS } from '../sim/cabinetConfig';
import { CABINET_MODELS } from '../sim/cabinets';
import type { FaultId } from '../sim/types';

export interface RadioClauseDef {
  readonly id: string;
  readonly kind: 'location' | 'fault';
  readonly text: string;
  readonly label?: string;
}

const FAULT_CLAUSE_LIST: readonly { readonly faultId: FaultId; readonly text: string }[] = [
  { faultId: 'TITO_PAPER_OUT', text: 'ticket paper out.' },
  { faultId: 'TITO_JAM', text: 'ticket printer jam.' },
  { faultId: 'BILL_VAL_JAM', text: 'bill validator jam.' },
  { faultId: 'BILL_VAL_FAIL', text: 'bill validator failure.' },
  { faultId: 'DOOR_OPEN_TILT', text: 'door open tilt.' },
  { faultId: 'BUTTON_STUCK', text: 'stuck button.' },
  { faultId: 'TOUCH_DRIFT', text: 'touchscreen drift.' },
  { faultId: 'TOUCH_DEAD', text: 'dead touchscreen.' },
  { faultId: 'PSU_FAULT', text: 'power supply fault.' },
  { faultId: 'RAM_CLEAR_TILT', text: 'ram clear tilt.' },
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
      text: 'Slot tech needed on the floor',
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
      text: `Slot tech needed at ${theme.replace(/&/g, 'and')}`,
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
    text: 'service tilt.',
    label: 'SERVICE_TILT',
  });
  return out;
}

export const ALL_RADIO_LOCATION_CLAUSES: readonly RadioClauseDef[] = buildLocationClauses();
export const ALL_RADIO_FAULT_CLAUSES: readonly RadioClauseDef[] = buildFaultClauses();
export const ALL_RADIO_CLAUSES: readonly RadioClauseDef[] = [
  ...ALL_RADIO_LOCATION_CLAUSES,
  ...ALL_RADIO_FAULT_CLAUSES,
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
