import type { DiagnosticAction, FaultId } from './types';

export interface FaultDiagnosticScript {
  readonly symptom: string;
  readonly rootCauseSummary: string;
  readonly actions: readonly DiagnosticAction[];
}

export const DIAGNOSTIC_CATALOG: Readonly<Record<FaultId, FaultDiagnosticScript>> = {
  TITO_PAPER_OUT: {
    symptom: 'Cabinet refuses to cash out and chimes repeatedly after a hand-pay prompt.',
    rootCauseSummary: 'Thermal ticket printer spindle empty',
    actions: [
      {
        id: 'tito_out_check_bv',
        label: 'Inspect bill acceptor bezel',
        resultText: 'Bill acceptor LED is steady green and accepts test bills cleanly.',
        isRedHerring: true,
      },
      {
        id: 'tito_out_open_bezel',
        label: 'Open printer door',
        resultText: 'Printer module powers on with an amber status blink on the feed board.',
      },
      {
        id: 'tito_out_cycle_power',
        label: 'Soft-reboot cabinet',
        resultText: 'Cabinet boots back up with the exact same cash-out error chime.',
        isRedHerring: true,
      },
      {
        id: 'tito_out_check_flag',
        label: 'Check paper sensor & spindle',
        resultText: 'Paper-low optical flag is dropped and the thermal ticket stack is completely empty.',
        revealsRootCause: true,
        requiresPart: 'PRINTER_PAPER',
      },
    ],
  },
  TITO_JAM: {
    symptom: 'Cash-out voucher stopped halfway and the printer status lamp is flashing amber.',
    rootCauseSummary: 'Accordion-folded voucher wedged in printer chute',
    actions: [
      {
        id: 'tito_jam_swap_stack',
        label: 'Swap fresh paper stack',
        resultText: 'Remaining ticket stock looks full and dry; feeding still stalls.',
        isRedHerring: true,
      },
      {
        id: 'tito_jam_check_power',
        label: 'Check printer 24V plug',
        resultText: 'Harness latch is seated firmly with steady 24V supply.',
      },
      {
        id: 'tito_jam_inspect_roller',
        label: 'Spin transport platen',
        resultText: 'Roller resists turning halfway through a full rotation.',
      },
      {
        id: 'tito_jam_clear_chute',
        label: 'Inspect printer chute path',
        resultText: 'Found a creased voucher wedged under the optical exit gate blocking feed.',
        revealsRootCause: true,
      },
    ],
  },
  BILL_VAL_JAM: {
    symptom: 'Patron notes slide in slightly then spit back out; unit emits a rapid grinding click.',
    rootCauseSummary: 'Crumpled bill lodged in validator transport rollers',
    actions: [
      {
        id: 'bv_jam_check_printer',
        label: 'Test ticket printer feed',
        resultText: 'Ticket printer prints a clean diagnostic coupon with no hesitation.',
        isRedHerring: true,
      },
      {
        id: 'bv_jam_pull_cashbox',
        label: 'Pull and inspect cash box',
        resultText: 'Stacker plate sits level and box switch engages cleanly.',
      },
      {
        id: 'bv_jam_clean_sensors',
        label: 'Wipe bezel entrance lens',
        resultText: 'Bezel optics are clear; transport motor still binds on cycle test.',
        isRedHerring: true,
      },
      {
        id: 'bv_jam_open_head',
        label: 'Inspect validator transport rollers',
        resultText: 'Torn currency corner is wrapped around the upper drive belt blocking the path.',
        revealsRootCause: true,
      },
    ],
  },
  BILL_VAL_FAIL: {
    symptom: 'Cash bezel lights stay completely dark and bills slide in with zero motor pull.',
    rootCauseSummary: 'Failed bill validator head electronics',
    actions: [
      {
        id: 'bv_fail_pull_cashbox',
        label: 'Reseat stacker cash box',
        resultText: 'Cash box locks cleanly and full-box switch reads normal.',
        isRedHerring: true,
      },
      {
        id: 'bv_fail_check_harness',
        label: 'Check power & serial harness',
        resultText: 'Connector pins are clean and +12V arrives at the validator cradle.',
      },
      {
        id: 'bv_fail_clear_path',
        label: 'Sweep bill path for debris',
        resultText: 'Transport belt and optical chute are spotless with no obstructions.',
        isRedHerring: true,
      },
      {
        id: 'bv_fail_test_head',
        label: 'Test bill validator head',
        resultText: 'Acceptor head fails self-test with dead optical board; head replacement required.',
        revealsRootCause: true,
        requiresPart: 'BILL_VALIDATOR',
      },
    ],
  },
  DOOR_OPEN_TILT: {
    symptom: 'Cabinet reels are locked out with a loud chime despite the front door looking shut.',
    rootCauseSummary: 'Misaligned main door optic / belly latch switch',
    actions: [
      {
        id: 'door_check_nvram',
        label: 'Check audit menu counters',
        resultText: 'Accounting meters match last close; no memory CRC errors logged.',
        isRedHerring: true,
      },
      {
        id: 'door_check_topbox',
        label: 'Check topper cable harness',
        resultText: 'Topper illumination rail is secure and steady.',
        isRedHerring: true,
      },
      {
        id: 'door_check_belly',
        label: 'Inspect belly door latch',
        resultText: 'Belly panel key switch stays closed; tilt clears only when pressure is applied.',
      },
      {
        id: 'door_check_optics',
        label: 'Inspect main door optics',
        resultText: 'Main door optical receiver flag sits slightly skewed, tripping the open-door interlock.',
        revealsRootCause: true,
      },
    ],
  },
  BUTTON_STUCK: {
    symptom: 'Game triggers auto-spin alerts and refuses bet changes from the player button deck.',
    rootCauseSummary: 'Binding play-deck microswitch assembly',
    actions: [
      {
        id: 'btn_check_touch',
        label: 'Tap main screen menu',
        resultText: 'On-screen menu buttons respond immediately when pressed.',
        isRedHerring: true,
      },
      {
        id: 'btn_reseat_deck',
        label: 'Reseat button deck harness',
        resultText: 'Harness connector snaps tight, yet the stuck-input flag remains active.',
        isRedHerring: true,
      },
      {
        id: 'btn_run_io_test',
        label: 'Run I/O input matrix test',
        resultText: 'Diagnostics show one play-deck input permanently held high.',
      },
      {
        id: 'btn_check_microswitch',
        label: 'Inspect deck microswitch return',
        resultText: 'Max-Bet microswitch plunger is cracked and shorted closed; button pack needed.',
        revealsRootCause: true,
        requiresPart: 'BUTTON_PACK',
      },
    ],
  },
  TOUCH_DRIFT: {
    symptom: 'Patrons have to tap an inch to the left to select bonus tiles on the screen.',
    rootCauseSummary: 'Touchscreen calibration matrix drifted out of alignment',
    actions: [
      {
        id: 'drift_check_buttons',
        label: 'Test physical button deck',
        resultText: 'All physical deck switches register cleanly on the I/O test screen.',
        isRedHerring: true,
      },
      {
        id: 'drift_reseat_video',
        label: 'Reseat display video cable',
        resultText: 'Picture is crisp with no flicker; touch cursor offset persists.',
        isRedHerring: true,
      },
      {
        id: 'drift_check_bezel',
        label: 'Inspect bezel corners',
        resultText: 'No residue or pinched gasket around the glass frame.',
      },
      {
        id: 'drift_run_cal',
        label: 'Run 4-point touch test',
        resultText: 'Crosshair reads ~40px off target across all quadrants; recalibration restores accuracy.',
        revealsRootCause: true,
      },
    ],
  },
  TOUCH_DEAD: {
    symptom: 'Screen image animates normally, but glass ignores every single tap anywhere.',
    rootCauseSummary: 'Failed touchscreen digitizer controller',
    actions: [
      {
        id: 'dead_clean_glass',
        label: 'Clean front glass surface',
        resultText: 'Screen is spotless; capacitive taps still register zero events.',
        isRedHerring: true,
      },
      {
        id: 'dead_check_usb',
        label: 'Check touch USB/serial lead',
        resultText: 'Cable continuity tests good and port supplies +5V to the controller.',
      },
      {
        id: 'dead_run_cal',
        label: 'Launch calibration utility',
        resultText: 'Utility times out waiting for any touch coordinate packet.',
        isRedHerring: true,
      },
      {
        id: 'dead_check_controller',
        label: 'Test touch controller & digitizer',
        resultText: 'Controller heartbeat LED is dead and digitizer reads open circuit; panel swap required.',
        revealsRootCause: true,
        requiresPart: 'TOUCHSCREEN',
      },
    ],
  },
  PSU_FAULT: {
    symptom: 'Cabinet goes dark mid-spin with faint clicking from the lower service compartment.',
    rootCauseSummary: 'Power supply +12V/+24V rail collapse under load',
    actions: [
      {
        id: 'psu_check_outlet',
        label: 'Check floor AC outlet',
        resultText: 'Wall receptacle delivers steady 120V AC with no tripped breaker.',
      },
      {
        id: 'psu_check_monitor',
        label: 'Test monitor backlight lead',
        resultText: 'Monitor panel itself is healthy; it drops out whenever the cabinet rail sags.',
        isRedHerring: true,
      },
      {
        id: 'psu_check_cpu_fan',
        label: 'Inspect CPU cage fan',
        resultText: 'Fan spins briefly then pulses off in sync with the clicking relay.',
        isRedHerring: true,
      },
      {
        id: 'psu_check_rails',
        label: 'Check power rails (+12V/+24V)',
        resultText: 'Multimeter shows +12V sagging to 8.4V and +24V pulsing out of spec; PSU failed.',
        revealsRootCause: true,
        requiresPart: 'POWER_SUPPLY',
      },
    ],
  },
  RAM_CLEAR_TILT: {
    symptom: 'Boot screen freezes on a critical memory integrity alarm with the logic cage sealed.',
    rootCauseSummary: 'Corrupted NVRAM requiring sealed Gaming clear procedure',
    actions: [
      {
        id: 'ram_check_door',
        label: 'Check main door latch',
        resultText: 'Door optics read closed; critical boot alarm remains locked.',
        isRedHerring: true,
      },
      {
        id: 'ram_check_psu',
        label: 'Check power supply rails',
        resultText: 'DC rails measure dead steady at +5V, +12V, and +24V.',
        isRedHerring: true,
      },
      {
        id: 'ram_read_error',
        label: 'Read boot error hex code',
        resultText: 'Error indicates non-volatile memory checksum mismatch inside the sealed CPU cage.',
      },
      {
        id: 'ram_check_battery',
        label: 'Verify logic cage battery seal',
        resultText: 'External status LED flags backup cell fault; sealed cage must be opened.',
      },
      {
        id: 'ram_verify_nvram',
        label: 'Inspect sealed NVRAM module',
        resultText: 'Gaming seal verified broken on-site; NVRAM clear chip confirmed ready for reset.',
        revealsRootCause: true,
        requiresGamingSeal: true,
      },
    ],
  },
  CASHBOX_FULL: {
    symptom: 'Bill stacker capacity alarm active — cabinet halted until cashbox cassette is dropped.',
    rootCauseSummary: 'Cashbox cassette reached 100% bill capacity',
    actions: [
      {
        id: 'cb_check_power',
        label: 'Check power rails',
        resultText: 'Power rails nominal; alarm is strictly from stacker full sensor.',
        isRedHerring: true,
      },
      {
        id: 'cb_verify_sensor',
        label: 'Verify stacker full sensor & drop clearance',
        resultText: 'Stacker cassette verified at 100% capacity. Ready for cassette swap.',
        revealsRootCause: true,
      },
    ],
  },
};

export function getDiagnosticScript(faultId: FaultId): FaultDiagnosticScript {
  return DIAGNOSTIC_CATALOG[faultId];
}

export function getDiagnosticActionsForFault(faultId: FaultId): readonly DiagnosticAction[] {
  return DIAGNOSTIC_CATALOG[faultId].actions;
}
