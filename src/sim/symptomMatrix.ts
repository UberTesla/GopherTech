import type {
  AmbiguousSymptomId,
  DiagnosticAction,
  DiagnosticActionSeverity,
  FaultId,
  Machine,
  PartType,
  SlotTech,
} from './types';

export interface RootCauseDef {
  readonly id: string;
  readonly label: string;
  readonly mappedFaultId: FaultId;
  readonly requiredPart: PartType | null;
  readonly requiresGamingSeal?: boolean;
  readonly triggersCoinTest?: boolean;
}

export interface SymptomMatrixEntry {
  readonly id: AmbiguousSymptomId;
  readonly title: string;
  readonly symptomText: string;
  readonly rootCauses: readonly RootCauseDef[];
  readonly actions: readonly DiagnosticAction[];
}

export const AMBIGUOUS_SYMPTOM_IDS: readonly AmbiguousSymptomId[] = [
  'PRINTER_JAM',
  'BV_REJECT',
  'DISPLAY_BLANK',
  'RAM_CLEAR_TILT',
  'DOOR_OPEN_ERROR',
  'HANDPAY_LOCKUP_STUCK',
];

export const SEVERITY_RISK_TUNING: Readonly<
  Record<DiagnosticActionSeverity, { readonly min: number; readonly max: number; readonly base: number }>
> = {
  low: { min: 0.0, max: 0.05, base: 0.01 },
  medium: { min: 0.1, max: 0.25, base: 0.16 },
  high: { min: 0.3, max: 0.55, base: 0.42 },
};

export const SYMPTOM_MATRIX: Readonly<Record<AmbiguousSymptomId, SymptomMatrixEntry>> = {
  PRINTER_JAM: {
    id: 'PRINTER_JAM',
    title: 'Printer Jam / No Ticket',
    symptomText: 'Cabinet chimes on cash-out and refuses to print a voucher (PRINTER_JAM / NO_TICKET).',
    rootCauses: [
      { id: 'paper_roll_out', label: 'Paper Roll Empty', mappedFaultId: 'TITO_PAPER_OUT', requiredPart: 'PRINTER_PAPER' },
      { id: 'dirty_thermal_head', label: 'Dirty Thermal Head', mappedFaultId: 'TITO_JAM', requiredPart: null },
      { id: 'bad_printer_board', label: 'Bad Printer Board', mappedFaultId: 'TITO_JAM', requiredPart: 'PRINTER_PAPER' },
      { id: 'loose_usb_harness', label: 'Loose USB/Serial Harness', mappedFaultId: 'TITO_JAM', requiredPart: null },
    ],
    actions: [
      {
        id: 'pj_check_paper',
        label: 'Check paper path & spindle',
        resultText: 'Inspected ticket stack, feed roller, and optical paper-low flag.',
        severity: 'low',
        eliminatesRootCauses: ['paper_roll_out'],
      },
      {
        id: 'pj_clean_thermal',
        label: 'Inspect & wipe thermal head',
        resultText: 'Checked printhead elements for adhesive buildup or paper dust.',
        severity: 'low',
        eliminatesRootCauses: ['dirty_thermal_head'],
      },
      {
        id: 'pj_reseat_usb',
        label: 'Reseat USB/serial harness',
        resultText: 'Disconnected and re-latched printer comm cable to the I/O tray.',
        severity: 'medium',
        targetsRootCauses: ['loose_usb_harness'],
        riskPart: 'PRINTER_PAPER',
      },
      {
        id: 'pj_swap_board',
        label: 'Hot-swap printer assembly',
        resultText: 'Replaced printer board assembly under live cabinet power.',
        severity: 'high',
        targetsRootCauses: ['bad_printer_board'],
        riskPart: 'PRINTER_PAPER',
      },
    ],
  },
  BV_REJECT: {
    id: 'BV_REJECT',
    title: 'BV Reject / Comm Fail',
    symptomText: 'Bills spit back out or bezel stays dark with comm timeout (BV_REJECT / BV_COMM_FAIL).',
    rootCauses: [
      { id: 'dirty_optical_lenses', label: 'Dirty Optical Lenses', mappedFaultId: 'BILL_VAL_JAM', requiredPart: null },
      { id: 'jammed_bill_stacker', label: 'Jammed / Full Bill Stacker', mappedFaultId: 'CASHBOX_FULL', requiredPart: null },
      { id: 'faulty_bv_head', label: 'Faulty BV Head', mappedFaultId: 'BILL_VAL_FAIL', requiredPart: 'BILL_VALIDATOR' },
      { id: 'dropped_dc_rail', label: 'Dropped DC Rail', mappedFaultId: 'PSU_FAULT', requiredPart: 'POWER_SUPPLY' },
    ],
    actions: [
      {
        id: 'bv_clean_optics',
        label: 'Inspect & clean optical lenses',
        resultText: 'Wiped bezel and transport optics and verified sensor LED readouts.',
        severity: 'low',
        eliminatesRootCauses: ['dirty_optical_lenses'],
      },
      {
        id: 'bv_check_stacker',
        label: 'Inspect bill stacker & chute',
        resultText: 'Pulled cash box and checked transport belt for wedged currency.',
        severity: 'low',
        eliminatesRootCauses: ['jammed_bill_stacker'],
      },
      {
        id: 'bv_measure_dc',
        label: 'Measure +12V/+24V DC rails',
        resultText: 'Checked validator cradle power pins with a multimeter under load.',
        severity: 'low',
        eliminatesRootCauses: ['dropped_dc_rail'],
      },
      {
        id: 'bv_reseat_head',
        label: 'Power-cycle & reseat BV head',
        resultText: 'Pulled validator head and cycled cradle harness latch.',
        severity: 'medium',
        targetsRootCauses: ['jammed_bill_stacker', 'dirty_optical_lenses'],
        riskPart: 'BILL_VALIDATOR',
      },
      {
        id: 'bv_swap_head',
        label: 'Hot-swap bill validator head',
        resultText: 'Swapped in a spare bill validator head assembly.',
        severity: 'high',
        targetsRootCauses: ['faulty_bv_head'],
        requiresPart: 'BILL_VALIDATOR',
        riskPart: 'BILL_VALIDATOR',
      },
    ],
  },
  DISPLAY_BLANK: {
    id: 'DISPLAY_BLANK',
    title: 'Reel Tilt / Display Blank',
    symptomText: 'Main screen is blank or frozen mid-reel with cabinet chimes active (REEL_TILT / DISPLAY_BLANK).',
    rootCauses: [
      { id: 'loose_lvds_cable', label: 'Loose LVDS/Video Cable', mappedFaultId: 'TOUCH_DRIFT', requiredPart: null },
      { id: 'failing_psu', label: 'Failing PSU', mappedFaultId: 'PSU_FAULT', requiredPart: 'POWER_SUPPLY' },
      { id: 'bad_gpu_card', label: 'Bad GPU/Driver Card', mappedFaultId: 'TOUCH_DEAD', requiredPart: 'TOUCHSCREEN' },
      { id: 'corrupted_os_cf', label: 'Corrupted OS/CF Card', mappedFaultId: 'RAM_CLEAR_TILT', requiredPart: null, requiresGamingSeal: true, triggersCoinTest: true },
    ],
    actions: [
      {
        id: 'disp_read_logs',
        label: 'Read boot & watchdog logs',
        resultText: 'Checked service display LEDs and serial boot diagnostics.',
        severity: 'low',
        eliminatesRootCauses: ['corrupted_os_cf'],
      },
      {
        id: 'disp_measure_psu',
        label: 'Measure PSU rails under load',
        resultText: 'Tested +5V, +12V, and +24V rails with multimeter probes.',
        severity: 'low',
        eliminatesRootCauses: ['failing_psu'],
      },
      {
        id: 'disp_reseat_lvds',
        label: 'Reseat LVDS/video cable',
        resultText: 'Re-latched display ribbon and secondary video connector.',
        severity: 'medium',
        targetsRootCauses: ['loose_lvds_cable'],
        riskPart: 'TOUCHSCREEN',
      },
      {
        id: 'disp_swap_psu',
        label: 'Hot-swap PSU unit',
        resultText: 'Installed replacement power supply module.',
        severity: 'high',
        targetsRootCauses: ['failing_psu'],
        requiresPart: 'POWER_SUPPLY',
        riskPart: 'POWER_SUPPLY',
      },
      {
        id: 'disp_swap_gpu',
        label: 'Hot-swap display/GPU assembly',
        resultText: 'Replaced display controller / GPU driver card.',
        severity: 'high',
        targetsRootCauses: ['bad_gpu_card'],
        requiresPart: 'TOUCHSCREEN',
        riskPart: 'TOUCHSCREEN',
      },
    ],
  },
  RAM_CLEAR_TILT: {
    id: 'RAM_CLEAR_TILT',
    title: 'RAM Clear / Logic Alarm',
    symptomText: 'Critical NVRAM integrity fault locked behind the sealed CPU cage (RAM_CLEAR_TILT).',
    rootCauses: [
      { id: 'dead_cmos_battery', label: 'Dead CMOS Battery', mappedFaultId: 'RAM_CLEAR_TILT', requiredPart: null, requiresGamingSeal: true, triggersCoinTest: true },
      { id: 'brownout_bad_psu', label: 'Brownout / Bad PSU', mappedFaultId: 'PSU_FAULT', requiredPart: 'POWER_SUPPLY' },
      { id: 'failing_cpu_board', label: 'Failing CPU/Logic Board (Sealed)', mappedFaultId: 'RAM_CLEAR_TILT', requiredPart: 'POWER_SUPPLY', requiresGamingSeal: true, triggersCoinTest: true },
    ],
    actions: [
      {
        id: 'ram36_read_hex',
        label: 'Read boot checksum hex code',
        resultText: 'Logged CRC/NVRAM signature from external diagnostic header.',
        severity: 'low',
        eliminatesRootCauses: ['dead_cmos_battery'],
      },
      {
        id: 'ram36_check_psu',
        label: 'Measure PSU standby ripple',
        resultText: 'Monitored standby voltage ripple for brownout dips.',
        severity: 'low',
        eliminatesRootCauses: ['brownout_bad_psu'],
      },
      {
        id: 'ram36_force_clear',
        label: 'Force RAM clear (Coin Test req)',
        resultText: 'Executed logic reset chip sequence — cabinet requires Coin Test.',
        severity: 'medium',
        targetsRootCauses: ['dead_cmos_battery'],
        requiresGamingSeal: true,
        triggersCoinTest: true,
        riskPart: 'POWER_SUPPLY',
      },
      {
        id: 'ram36_swap_cpu',
        label: 'Swap sealed CPU/logic board',
        resultText: 'Replaced sealed CPU board assembly with Gaming witness.',
        severity: 'high',
        targetsRootCauses: ['failing_cpu_board'],
        requiresGamingSeal: true,
        triggersCoinTest: true,
        riskPart: 'POWER_SUPPLY',
      },
    ],
  },
  DOOR_OPEN_ERROR: {
    id: 'DOOR_OPEN_ERROR',
    title: 'Door Open Error',
    symptomText: 'Door-open interlock alarm keeps sounding even with cabinet latched (DOOR_OPEN_ERROR).',
    rootCauses: [
      { id: 'bent_latch_switch', label: 'Bent Latch / Dirty Cherry Switch', mappedFaultId: 'DOOR_OPEN_TILT', requiredPart: null },
      { id: 'damaged_door_harness', label: 'Damaged Door Harness', mappedFaultId: 'DOOR_OPEN_TILT', requiredPart: 'BUTTON_PACK' },
      { id: 'faulty_io_board', label: 'Faulty I/O Board', mappedFaultId: 'BUTTON_STUCK', requiredPart: 'BUTTON_PACK' },
    ],
    actions: [
      {
        id: 'door36_inspect_latch',
        label: 'Inspect latch & cherry switch',
        resultText: 'Checked striker alignment and audible switch click.',
        severity: 'low',
        eliminatesRootCauses: ['bent_latch_switch'],
      },
      {
        id: 'door36_continuity',
        label: 'Continuity-test door harness',
        resultText: 'Probed hinge flex harness for intermittent open conductors.',
        severity: 'low',
        eliminatesRootCauses: ['damaged_door_harness'],
      },
      {
        id: 'door36_adjust_switch',
        label: 'Adjust door switch & bracket',
        resultText: 'Re-shimmed cherry switch tab and reseated door harness plug.',
        severity: 'medium',
        targetsRootCauses: ['bent_latch_switch', 'damaged_door_harness'],
        riskPart: 'BUTTON_PACK',
      },
      {
        id: 'door36_swap_io',
        label: 'Hot-swap I/O interface pack',
        resultText: 'Replaced deck/door I/O board assembly.',
        severity: 'high',
        targetsRootCauses: ['faulty_io_board'],
        requiresPart: 'BUTTON_PACK',
        riskPart: 'BUTTON_PACK',
      },
    ],
  },
  HANDPAY_LOCKUP_STUCK: {
    id: 'HANDPAY_LOCKUP_STUCK',
    title: 'Hand-Pay Lockup Stuck',
    symptomText: 'Cabinet stuck on payout verification screen after attendant key turn (HANDPAY_LOCKUP_STUCK).',
    rootCauses: [
      { id: 'mechanical_button_jam', label: 'Mechanical Button Jam', mappedFaultId: 'BUTTON_STUCK', requiredPart: 'BUTTON_PACK' },
      { id: 'corrupt_payout_meter', label: 'Corrupt Payout Meter', mappedFaultId: 'RAM_CLEAR_TILT', requiredPart: null, requiresGamingSeal: true, triggersCoinTest: true },
      { id: 'jackpot_verify_fault', label: 'Jackpot Verify Fault', mappedFaultId: 'TOUCH_DRIFT', requiredPart: null },
    ],
    actions: [
      {
        id: 'hp36_check_deck',
        label: 'Inspect button deck switches',
        resultText: 'Checked cash-out and attendant-reset deck plungers for binding.',
        severity: 'low',
        eliminatesRootCauses: ['mechanical_button_jam'],
      },
      {
        id: 'hp36_read_meters',
        label: 'Read payout meter log',
        resultText: 'Compared soft meter totals against last audited hand-pay snapshot.',
        severity: 'low',
        eliminatesRootCauses: ['corrupt_payout_meter'],
      },
      {
        id: 'hp36_recalibrate',
        label: 'Power-cycle & re-verify screen',
        resultText: 'Ran verification sequence and reset touch prompt alignment.',
        severity: 'medium',
        targetsRootCauses: ['jackpot_verify_fault'],
        riskPart: 'BUTTON_PACK',
      },
      {
        id: 'hp36_swap_deck',
        label: 'Hot-swap button deck pack',
        resultText: 'Swapped entire play-deck switch assembly.',
        severity: 'high',
        targetsRootCauses: ['mechanical_button_jam'],
        requiresPart: 'BUTTON_PACK',
        riskPart: 'BUTTON_PACK',
      },
    ],
  },
};

export function getSymptomEntry(symptomId: AmbiguousSymptomId): SymptomMatrixEntry {
  return SYMPTOM_MATRIX[symptomId];
}

export function getRootCauseDef(
  symptomId: AmbiguousSymptomId,
  rootCauseId: string,
): RootCauseDef | undefined {
  return SYMPTOM_MATRIX[symptomId].rootCauses.find((r) => r.id === rootCauseId);
}

export function pickHiddenRootCause(
  symptomId: AmbiguousSymptomId,
  rng: () => number = Math.random,
  forcedRootCauseId?: string,
): RootCauseDef {
  const entry = SYMPTOM_MATRIX[symptomId];
  if (forcedRootCauseId) {
    const exact = entry.rootCauses.find((r) => r.id === forcedRootCauseId);
    if (exact) return exact;
  }
  const idx = Math.floor(Math.max(0, Math.min(0.9999, rng())) * entry.rootCauses.length);
  return entry.rootCauses[idx];
}

const DEFAULT_FAULT_MAPPING: Readonly<
  Record<FaultId, { readonly symptomId: AmbiguousSymptomId; readonly rootCauseId: string }>
> = {
  TITO_PAPER_OUT: { symptomId: 'PRINTER_JAM', rootCauseId: 'paper_roll_out' },
  TITO_JAM: { symptomId: 'PRINTER_JAM', rootCauseId: 'dirty_thermal_head' },
  BILL_VAL_JAM: { symptomId: 'BV_REJECT', rootCauseId: 'dirty_optical_lenses' },
  BILL_VAL_FAIL: { symptomId: 'BV_REJECT', rootCauseId: 'faulty_bv_head' },
  DOOR_OPEN_TILT: { symptomId: 'DOOR_OPEN_ERROR', rootCauseId: 'bent_latch_switch' },
  BUTTON_STUCK: { symptomId: 'HANDPAY_LOCKUP_STUCK', rootCauseId: 'mechanical_button_jam' },
  TOUCH_DRIFT: { symptomId: 'DISPLAY_BLANK', rootCauseId: 'loose_lvds_cable' },
  TOUCH_DEAD: { symptomId: 'DISPLAY_BLANK', rootCauseId: 'bad_gpu_card' },
  PSU_FAULT: { symptomId: 'DISPLAY_BLANK', rootCauseId: 'failing_psu' },
  RAM_CLEAR_TILT: { symptomId: 'RAM_CLEAR_TILT', rootCauseId: 'dead_cmos_battery' },
  CASHBOX_FULL: { symptomId: 'BV_REJECT', rootCauseId: 'jammed_bill_stacker' },
};

export function getSymptomMappingForFault(
  faultId: FaultId,
  rng?: () => number,
): { symptomId: AmbiguousSymptomId; rootCause: RootCauseDef } {
  const mapped = DEFAULT_FAULT_MAPPING[faultId];
  if (rng) {
    const candidates = SYMPTOM_MATRIX[mapped.symptomId].rootCauses.filter(
      (rc) => rc.mappedFaultId === faultId,
    );
    if (candidates.length > 0) {
      const idx = Math.floor(Math.max(0, Math.min(0.9999, rng())) * candidates.length);
      return { symptomId: mapped.symptomId, rootCause: candidates[idx] };
    }
  }
  const rootCause =
    getRootCauseDef(mapped.symptomId, mapped.rootCauseId) ??
    SYMPTOM_MATRIX[mapped.symptomId].rootCauses[0];
  return { symptomId: mapped.symptomId, rootCause };
}

export function getSymptomTextForMachine(
  machine: Pick<Machine, 'symptomId' | 'activeFaultId'>,
): string {
  if (machine.symptomId && SYMPTOM_MATRIX[machine.symptomId]) {
    return SYMPTOM_MATRIX[machine.symptomId].symptomText;
  }
  if (machine.activeFaultId !== null) {
    const { symptomId } = getSymptomMappingForFault(machine.activeFaultId);
    return SYMPTOM_MATRIX[symptomId].symptomText;
  }
  return 'Cabinet tilt active — inspect on the Diagnostic Workbench.';
}

export function getRelevantActionIdsForSuspect(
  symptomId: AmbiguousSymptomId,
  rootCauseId: string,
): string[] {
  const entry = SYMPTOM_MATRIX[symptomId];
  if (!entry) return [];
  const ids: string[] = [];
  for (const action of entry.actions) {
    const inElim = action.eliminatesRootCauses?.includes(rootCauseId) ?? false;
    const inTarget = action.targetsRootCauses?.includes(rootCauseId) ?? false;
    if (inElim || inTarget) {
      ids.push(action.id);
    }
  }
  return ids;
}

export function getDiagnosticActionsForSession(
  faultId: FaultId,
  symptomId?: AmbiguousSymptomId,
): readonly DiagnosticAction[] {
  const resolvedId =
    symptomId && SYMPTOM_MATRIX[symptomId]
      ? symptomId
      : getSymptomMappingForFault(faultId).symptomId;
  return SYMPTOM_MATRIX[resolvedId].actions;
}

export function computeActionBreakageChance(
  severity: DiagnosticActionSeverity,
  tech: Pick<SlotTech, 'role' | 'techTier' | 'knownFaults'> | undefined,
  faultId: FaultId,
  isPaired: boolean,
  unnarrowedCount: number,
): number {
  const band = SEVERITY_RISK_TUNING[severity];
  const mastery = tech
    ? tech.role === 'lead_tech' || tech.role === 'bench_tech'
      ? 100
      : Math.max(0, Math.min(100, tech.knownFaults[faultId] ?? 0))
    : 50;
  const tierFactor = !tech
    ? 1.0
    : tech.role === 'lead_tech'
      ? 0.55
      : tech.role === 'bench_tech'
        ? 0.65
        : tech.role === 'green_tech'
          ? tech.techTier === 'II'
            ? 0.72
            : tech.techTier === 'I'
              ? 0.9
              : 1.2
          : 1.05;
  const masteryFactor = 1.15 - (mastery / 100) * 0.45;
  const unnarrowedFactor = unnarrowedCount > 1 ? 1.15 : 0.8;
  const pairFactor = isPaired ? 0.5 : 1.0;

  const raw = band.base * tierFactor * masteryFactor * unnarrowedFactor * pairFactor;
  return Math.max(band.min, Math.min(band.max, raw));
}
