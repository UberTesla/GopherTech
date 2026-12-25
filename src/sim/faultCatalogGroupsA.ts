import type { DeepFaultClusterDef } from './faultCatalogTypes';

const elim = (all: readonly string[], keep: readonly string[]): string[] =>
  all.filter((id) => !keep.includes(id));

const TOUCH_ALL = [
  'dual_usb_db9_conflict',
  'missing_5v_12v_rail',
  'protocol_mismatch_3m_elo',
  'unseated_zif_tail',
  'pcap_grease_ground_emi',
  'ir_bezel_obstruction',
  'thermal_12v_droop',
] as const;

const BV_ALL = [
  'host_inhibited',
  'dirty_optics_uncalibrated',
  'debris_jam',
  'unseated_stacker_pusher',
  'anti_pullback_home_sensor',
  'icb_rfid_mismatch_battery',
  'missing_12v_corrupt_fw',
  'bad_sensor_pcb',
] as const;

const PRT_ALL = [
  'upside_down_stock_tof',
  'damp_unfanned_tickets',
  'ticket_chaff_jam',
  'rail_24v_out_of_spec',
  'flushed_firmware_all_leds',
  'unlatched_interconnect_pcb',
  'thermal_head_cable',
] as const;

const VID_ALL = [
  'dead_backlight_inverter',
  'loose_dp_dvi_lvds',
  'osd_input_misconfig',
  'dead_display_power_rail',
  'cpu_thermal_trip',
  'hung_gpu_logic_box',
] as const;

const BUS_ALL = [
  'psu_swollen_caps_ripple',
  'shorted_bv_bus',
  'shorted_printer_bus',
  'tripped_io_breaker',
  'bad_door_vfd_board',
] as const;

export const DEEP_CATALOG_GROUP_A: readonly DeepFaultClusterDef[] = [
  {
    symptomId: 'TOUCH_FAULT',
    displayTitle: 'Touch Fault',
    symptomText: 'Touchscreen unresponsive, ghost-touching, inverted, or cutting out during play.',
    cabinetTypes: ['video', 'poker'],
    rootCauses: [
      { id: 'dual_usb_db9_conflict', label: 'Dual USB + DB9 Conflict', mappedFaultId: 'TOUCH_DRIFT', isZeroCostFix: true },
      { id: 'missing_5v_12v_rail', label: 'Missing 5V/12V Touch Rail', mappedFaultId: 'PSU_FAULT', isZeroCostFix: false, requiredPart: 'POWER_SUPPLY' },
      { id: 'protocol_mismatch_3m_elo', label: '3M / ELO Protocol Mismatch', mappedFaultId: 'TOUCH_DRIFT', isZeroCostFix: true },
      { id: 'unseated_zif_tail', label: 'Unseated ZIF Flex Tail', mappedFaultId: 'TOUCH_DEAD', isZeroCostFix: true },
      { id: 'pcap_grease_ground_emi', label: 'PCAP Grease / Ground EMI', mappedFaultId: 'TOUCH_DRIFT', isZeroCostFix: true },
      { id: 'ir_bezel_obstruction', label: 'IR Bezel Obstruction', mappedFaultId: 'TOUCH_DRIFT', isZeroCostFix: true },
      { id: 'thermal_12v_droop', label: 'Thermal 12V Droop', mappedFaultId: 'PSU_FAULT', isZeroCostFix: false, requiredPart: 'POWER_SUPPLY', intermittent: true },
    ],
    actions: [
      {
        id: 'touch_triage_led',
        label: 'Inspect EX II Controller LED',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'missing_5v_12v_rail') {
            return { clueTag: 'touch_led_off', clueText: 'EX II controller LED is completely dark — suspect missing power rail.', eliminatesCauses: elim(TOUCH_ALL, ['missing_5v_12v_rail']), confirmsCause: 'missing_5v_12v_rail' };
          }
          return { clueTag: 'touch_led_checked', clueText: 'EX II LED solid green, blinks on touch → controller powered; check cable, glass, or load droop.', eliminatesCauses: ['missing_5v_12v_rail'] };
        },
      },
      {
        id: 'touch_triage_surface',
        label: 'Inspect Glass, Bezel & Ground',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'ir_bezel_obstruction') {
            return { clueTag: 'touch_bezel_found', clueText: 'Sticky residue and lint blocking IR bezel emitters.', eliminatesCauses: elim(TOUCH_ALL, ['ir_bezel_obstruction']), confirmsCause: 'ir_bezel_obstruction' };
          }
          if (hiddenRootCauseId === 'pcap_grease_ground_emi') {
            return { clueTag: 'touch_emi_found', clueText: 'Heavy grease film & loose ground strap inducing PCAP ghost touches.', eliminatesCauses: elim(TOUCH_ALL, ['pcap_grease_ground_emi']), confirmsCause: 'pcap_grease_ground_emi' };
          }
          return { clueTag: 'touch_surface_ok', clueText: 'Glass clean and IR bezel unobstructed.', eliminatesCauses: ['ir_bezel_obstruction', 'pcap_grease_ground_emi'] };
        },
      },
      {
        id: 'touch_iso_cabling',
        label: 'Check USB/DB9 & 3M/ELO Protocol',
        stage: 'isolate',
        durationSec: 3,
        requiresClues: ['touch_led_checked'],
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'dual_usb_db9_conflict') {
            return { clueTag: 'touch_dual_cable', clueText: 'Both USB and DB9 touch cables plugged in simultaneously!', eliminatesCauses: elim(TOUCH_ALL, ['dual_usb_db9_conflict']), confirmsCause: 'dual_usb_db9_conflict' };
          }
          if (hiddenRootCauseId === 'protocol_mismatch_3m_elo') {
            return { clueTag: 'touch_proto_bad', clueText: 'OS driver set to 3M while cabinet uses ELO controller.', eliminatesCauses: elim(TOUCH_ALL, ['protocol_mismatch_3m_elo']), confirmsCause: 'protocol_mismatch_3m_elo' };
          }
          return { clueTag: 'touch_cable_ok', clueText: 'Single cable attached and driver protocol matches hardware.', eliminatesCauses: ['dual_usb_db9_conflict', 'protocol_mismatch_3m_elo'] };
        },
      },
      {
        id: 'touch_iso_dc_static',
        label: 'Quick Static 5V/12V Rail Check',
        stage: 'isolate',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId, intermittent }) => {
          if (hiddenRootCauseId === 'thermal_12v_droop' && intermittent) {
            return { clueTag: 'touch_dc_cold_ok', clueText: '12.0V DC reads OK cold (no load applied).', eliminatesCauses: [], falseNegativeOnIntermittent: true };
          }
          if (hiddenRootCauseId === 'missing_5v_12v_rail') {
            return { clueTag: 'touch_dc_dead', clueText: '12V touch rail reads 0.2V — PSU rail dead.', eliminatesCauses: elim(TOUCH_ALL, ['missing_5v_12v_rail']), confirmsCause: 'missing_5v_12v_rail' };
          }
          return { clueTag: 'touch_dc_ok', clueText: '5V/12V rails steady at idle.', eliminatesCauses: ['missing_5v_12v_rail'] };
        },
      },
      {
        id: 'touch_iso_dc_load',
        label: 'Thermal 12V Load / Ripple Test',
        stage: 'isolate',
        durationSec: 4,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'thermal_12v_droop') {
            return { clueTag: 'touch_droop_found', clueText: 'Under load, 12V droops to 9.4V with heavy AC ripple!', eliminatesCauses: elim(TOUCH_ALL, ['thermal_12v_droop']), confirmsCause: 'thermal_12v_droop' };
          }
          return { clueTag: 'touch_load_ok', clueText: '12V rail holds within tolerance under thermal load.', eliminatesCauses: ['thermal_12v_droop'] };
        },
      },
      {
        id: 'touch_iso_zif_ground',
        label: 'Inspect ZIF Flex Tail Connector',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'medium',
        breakageBaseChance: 0.08,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'unseated_zif_tail') {
            return { clueTag: 'touch_zif_found', clueText: 'ZIF flex tail popped half-out of latch bar.', eliminatesCauses: elim(TOUCH_ALL, ['unseated_zif_tail']), confirmsCause: 'unseated_zif_tail' };
          }
          return { clueTag: 'touch_zif_ok', clueText: 'ZIF tail fully seated and latched.', eliminatesCauses: ['unseated_zif_tail'] };
        },
      },
      {
        id: 'touch_rep_config_cable',
        label: 'Remove Extra Cable / Set Protocol ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0.02,
        targetsCauses: ['dual_usb_db9_conflict', 'protocol_mismatch_3m_elo'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'touch_rep_cfg',
          clueText: hiddenRootCauseId === 'dual_usb_db9_conflict' || hiddenRootCauseId === 'protocol_mismatch_3m_elo'
            ? 'Removed conflicting cable / matched 3M-ELO protocol.'
            : 'Cable & protocol adjusted, but symptom persists.',
          eliminatesCauses: ['dual_usb_db9_conflict', 'protocol_mismatch_3m_elo'],
          repairsCauseIds: ['dual_usb_db9_conflict', 'protocol_mismatch_3m_elo'],
        }),
      },
      {
        id: 'touch_rep_surface_zif',
        label: 'Clean Glass, Ground & Reseat ZIF ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'medium',
        breakageBaseChance: 0.1,
        targetsCauses: ['pcap_grease_ground_emi', 'ir_bezel_obstruction', 'unseated_zif_tail'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'touch_rep_zif',
          clueText: ['pcap_grease_ground_emi', 'ir_bezel_obstruction', 'unseated_zif_tail'].includes(hiddenRootCauseId)
            ? 'Cleaned bezel/PCAP ground and firmly re-seated ZIF tail.'
            : 'Surface cleaned and ZIF re-seated, but touch still fails.',
          eliminatesCauses: ['pcap_grease_ground_emi', 'ir_bezel_obstruction', 'unseated_zif_tail'],
          repairsCauseIds: ['pcap_grease_ground_emi', 'ir_bezel_obstruction', 'unseated_zif_tail'],
        }),
      },
      {
        id: 'touch_rep_psu',
        label: 'Replace Power Supply',
        stage: 'repair',
        durationSec: 5,
        riskTier: 'high',
        breakageBaseChance: 0.28,
        requiredPart: 'POWER_SUPPLY',
        targetsCauses: ['missing_5v_12v_rail', 'thermal_12v_droop'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'touch_rep_psu_done',
          clueText: hiddenRootCauseId === 'missing_5v_12v_rail' || hiddenRootCauseId === 'thermal_12v_droop'
            ? 'Installed fresh PSU; 5V/12V rails hold rock-solid.'
            : 'PSU swapped unnecessarily — fault remains.',
          eliminatesCauses: ['missing_5v_12v_rail', 'thermal_12v_droop'],
          repairsCauseIds: ['missing_5v_12v_rail', 'thermal_12v_droop'],
        }),
      },
      {
        id: 'touch_ver_soak',
        label: 'Thermal Burn-In & 9-Pt Calibration',
        stage: 'verify',
        durationSec: 4,
        riskTier: 'low',
        breakageBaseChance: 0,
        isSoak: true,
        resolve: () => ({
          clueTag: 'touch_soaked',
          clueText: 'Completed 9-point touch calibration and thermal soak.',
          eliminatesCauses: [],
          marksSoaked: true,
        }),
      },
    ],
  },
  {
    symptomId: 'BV_FAULT',
    displayTitle: 'Bill Validator Fault',
    symptomText: 'BV rejecting valid bills, jamming in stacker, or reporting offline.',
    cabinetTypes: ['reel', 'video', 'poker'],
    rootCauses: [
      { id: 'host_inhibited', label: 'Host-Inhibited (Not Broken)', mappedFaultId: 'BILL_VAL_JAM', isZeroCostFix: true },
      { id: 'dirty_optics_uncalibrated', label: 'Dirty Optics / Uncalibrated', mappedFaultId: 'BILL_VAL_JAM', isZeroCostFix: true },
      { id: 'debris_jam', label: 'Bill Path Debris / Jam', mappedFaultId: 'BILL_VAL_JAM', isZeroCostFix: true },
      { id: 'unseated_stacker_pusher', label: 'Unseated Stacker / Pusher (8/9 Red)', mappedFaultId: 'BILL_VAL_JAM', isZeroCostFix: true },
      { id: 'anti_pullback_home_sensor', label: 'Anti-Pullback Home Sensor', mappedFaultId: 'BILL_VAL_JAM', isZeroCostFix: true },
      { id: 'icb_rfid_mismatch_battery', label: 'ICB/RFID Mismatch (<3.6V Batt)', mappedFaultId: 'BILL_VAL_JAM', isZeroCostFix: true },
      { id: 'missing_12v_corrupt_fw', label: 'Missing +12V / Corrupt FW (15 Red)', mappedFaultId: 'PSU_FAULT', isZeroCostFix: false, requiredPart: 'POWER_SUPPLY' },
      { id: 'bad_sensor_pcb', label: 'Bad BV Sensor PCB / Head', mappedFaultId: 'BILL_VAL_FAIL', isZeroCostFix: false, requiredPart: 'BILL_VALIDATOR' },
    ],
    actions: [
      {
        id: 'bv_triage_led',
        label: 'Read BV LED Flash Code',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'unseated_stacker_pusher') {
            return { clueTag: 'bv_led_8_9', clueText: '8/9 Red flashes — stacker cash box unseated or pusher home lost.', eliminatesCauses: elim(BV_ALL, ['unseated_stacker_pusher']), confirmsCause: 'unseated_stacker_pusher' };
          }
          if (hiddenRootCauseId === 'missing_12v_corrupt_fw') {
            return { clueTag: 'bv_led_15', clueText: '15 Red flashes / dim LED — missing +12V rail or corrupt BV firmware.', eliminatesCauses: elim(BV_ALL, ['missing_12v_corrupt_fw']), confirmsCause: 'missing_12v_corrupt_fw' };
          }
          if (hiddenRootCauseId === 'host_inhibited') {
            return { clueTag: 'bv_led_inhibit', clueText: 'Solid disabled LED — BV healthy, inhibited by host/SAS.', eliminatesCauses: elim(BV_ALL, ['host_inhibited']), confirmsCause: 'host_inhibited' };
          }
          return { clueTag: 'bv_led_checked', clueText: 'LED indicates reject/transport fault; host enabled and stacker seated.', eliminatesCauses: ['unseated_stacker_pusher', 'missing_12v_corrupt_fw', 'host_inhibited'] };
        },
      },
      {
        id: 'bv_iso_dip8',
        label: 'Run BV DIP #8 Standalone Test',
        stage: 'isolate',
        durationSec: 3,
        requiresClues: ['bv_led_checked'],
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          const internal = ['dirty_optics_uncalibrated', 'debris_jam', 'anti_pullback_home_sensor', 'bad_sensor_pcb'];
          if (internal.includes(hiddenRootCauseId)) {
            return { clueTag: 'bv_dip8_fail', clueText: 'DIP #8 standalone rejects bill — internal BV optics, jam, home sensor, or PCB.', eliminatesCauses: elim(BV_ALL, internal) };
          }
          return { clueTag: 'bv_dip8_pass', clueText: 'DIP #8 accepts bills cleanly — issue is external (ICB/RFID, host, or stacker).', eliminatesCauses: internal };
        },
      },
      {
        id: 'bv_iso_path_optics',
        label: 'Inspect Bill Path & Anti-Pullback',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'debris_jam') {
            return { clueTag: 'bv_debris', clueText: 'Torn ticket stub wedged along optical gate.', eliminatesCauses: elim(BV_ALL, ['debris_jam']), confirmsCause: 'debris_jam' };
          }
          if (hiddenRootCauseId === 'dirty_optics_uncalibrated') {
            return { clueTag: 'bv_dirty', clueText: 'Dull optical prisms; calibration out of range.', eliminatesCauses: elim(BV_ALL, ['dirty_optics_uncalibrated']), confirmsCause: 'dirty_optics_uncalibrated' };
          }
          if (hiddenRootCauseId === 'anti_pullback_home_sensor') {
            return { clueTag: 'bv_home', clueText: 'Anti-pullback centering lever sticking off home sensor.', eliminatesCauses: elim(BV_ALL, ['anti_pullback_home_sensor']), confirmsCause: 'anti_pullback_home_sensor' };
          }
          return { clueTag: 'bv_path_clear', clueText: 'Transport path clean, optics bright, home sensor free.', eliminatesCauses: ['debris_jam', 'dirty_optics_uncalibrated', 'anti_pullback_home_sensor'] };
        },
      },
      {
        id: 'bv_iso_icb',
        label: 'Check ICB/RFID & <3.6V Battery',
        stage: 'isolate',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'icb_rfid_mismatch_battery') {
            return { clueTag: 'bv_icb_bad', clueText: 'ICB battery reads 3.1V (<3.6V) causing RFID mismatch!', eliminatesCauses: elim(BV_ALL, ['icb_rfid_mismatch_battery']), confirmsCause: 'icb_rfid_mismatch_battery' };
          }
          return { clueTag: 'bv_icb_ok', clueText: 'ICB module synced and battery reads 3.65V.', eliminatesCauses: ['icb_rfid_mismatch_battery'] };
        },
      },
      {
        id: 'bv_rep_zero_cost',
        label: 'Clear Inhibit / Clean / Reseat ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0.02,
        targetsCauses: ['host_inhibited', 'dirty_optics_uncalibrated', 'debris_jam', 'unseated_stacker_pusher', 'anti_pullback_home_sensor', 'icb_rfid_mismatch_battery'],
        resolve: ({ hiddenRootCauseId }) => {
          const fixable = ['host_inhibited', 'dirty_optics_uncalibrated', 'debris_jam', 'unseated_stacker_pusher', 'anti_pullback_home_sensor', 'icb_rfid_mismatch_battery'];
          return {
            clueTag: 'bv_rep_zero',
            clueText: fixable.includes(hiddenRootCauseId)
              ? 'Cleared fault condition and re-calibrated bill transport.'
              : 'Service completed, but BV still fails validation.',
            eliminatesCauses: fixable,
            repairsCauseIds: fixable,
          };
        },
      },
      {
        id: 'bv_rep_psu',
        label: 'Replace PSU / Restore +12V Rail',
        stage: 'repair',
        durationSec: 5,
        riskTier: 'high',
        breakageBaseChance: 0.25,
        requiredPart: 'POWER_SUPPLY',
        targetsCauses: ['missing_12v_corrupt_fw'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'bv_rep_psu_done',
          clueText: hiddenRootCauseId === 'missing_12v_corrupt_fw'
            ? 'Restored clean +12V rail and re-flashed BV firmware.'
            : 'PSU swapped — fault still active.',
          eliminatesCauses: ['missing_12v_corrupt_fw'],
          repairsCauseIds: ['missing_12v_corrupt_fw'],
        }),
      },
      {
        id: 'bv_rep_head',
        label: 'Swap BV Sensor PCB / Head',
        stage: 'repair',
        durationSec: 5,
        riskTier: 'high',
        breakageBaseChance: 0.35,
        requiredPart: 'BILL_VALIDATOR',
        targetsCauses: ['bad_sensor_pcb'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'bv_rep_head_done',
          clueText: hiddenRootCauseId === 'bad_sensor_pcb'
            ? 'New BV sensor head accepted test notes cleanly.'
            : 'Swapped BV head unnecessarily — fault persists.',
          eliminatesCauses: ['bad_sensor_pcb'],
          repairsCauseIds: ['bad_sensor_pcb'],
        }),
      },
      {
        id: 'bv_ver_bills',
        label: 'Verify Multi-Bill Acceptance',
        stage: 'verify',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        isSoak: true,
        resolve: () => ({ clueTag: 'bv_verified', clueText: 'Accepted $1/$5/$20/$100 test bills cleanly.', eliminatesCauses: [], marksSoaked: true }),
      },
    ],
  },
  {
    symptomId: 'PRINTER_FAULT',
    displayTitle: 'Ticket Printer Fault',
    symptomText: 'Printer spits blank tickets, jams mid-voucher, or reports offline.',
    cabinetTypes: ['reel', 'video', 'poker'],
    rootCauses: [
      { id: 'upside_down_stock_tof', label: 'Upside-Down Stock / Missing TOF Mark', mappedFaultId: 'TITO_PAPER_OUT', isZeroCostFix: true },
      { id: 'damp_unfanned_tickets', label: 'Damp / Un-Fanned Ticket Stack', mappedFaultId: 'TITO_JAM', isZeroCostFix: true },
      { id: 'ticket_chaff_jam', label: 'Ticket Chaff Jam', mappedFaultId: 'TITO_JAM', isZeroCostFix: true },
      { id: 'rail_24v_out_of_spec', label: '+24VDC Rail Out of Spec (<21V/>25V)', mappedFaultId: 'PSU_FAULT', isZeroCostFix: false, requiredPart: 'POWER_SUPPLY' },
      { id: 'flushed_firmware_all_leds', label: 'Flushed Firmware (All LEDs ON)', mappedFaultId: 'TITO_JAM', isZeroCostFix: true },
      { id: 'unlatched_interconnect_pcb', label: 'Unlatched Sliding Interconnect PCB', mappedFaultId: 'TITO_JAM', isZeroCostFix: true },
      { id: 'thermal_head_cable', label: 'Faulty Thermal Head / Cable', mappedFaultId: 'TITO_PAPER_OUT', isZeroCostFix: false, requiredPart: 'PRINTER_PAPER' },
    ],
    actions: [
      {
        id: 'prt_triage_leds',
        label: 'Check Printer LEDs & Stock Orientation',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'flushed_firmware_all_leds') {
            return { clueTag: 'prt_fw_all_leds', clueText: 'All printer LEDs stuck solid ON — firmware flushed.', eliminatesCauses: elim(PRT_ALL, ['flushed_firmware_all_leds']), confirmsCause: 'flushed_firmware_all_leds' };
          }
          if (hiddenRootCauseId === 'upside_down_stock_tof') {
            return { clueTag: 'prt_tof_bad', clueText: 'Ticket stack loaded upside-down; TOF black mark not facing sensor.', eliminatesCauses: elim(PRT_ALL, ['upside_down_stock_tof']), confirmsCause: 'upside_down_stock_tof' };
          }
          return { clueTag: 'prt_led_ok', clueText: 'Stock facing correctly and LEDs in normal blink pattern.', eliminatesCauses: ['flushed_firmware_all_leds', 'upside_down_stock_tof'] };
        },
      },
      {
        id: 'prt_iso_feed',
        label: 'Run Standalone FEED Self-Test',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          const pathCauses = ['damp_unfanned_tickets', 'ticket_chaff_jam', 'thermal_head_cable'];
          if (pathCauses.includes(hiddenRootCauseId)) {
            return { clueTag: 'prt_feed_fail', clueText: 'FEED self-test fails mechanically/faintly — stack, chaff, or thermal head.', eliminatesCauses: elim(PRT_ALL, pathCauses) };
          }
          return { clueTag: 'prt_feed_ok', clueText: 'Standalone FEED prints crisp test slip — check 24V rail or interconnect PCB.', eliminatesCauses: pathCauses };
        },
      },
      {
        id: 'prt_iso_24v',
        label: 'Measure +24VDC Printer Rail',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'rail_24v_out_of_spec') {
            return { clueTag: 'prt_24v_bad', clueText: 'Printer rail reads 19.6VDC (<21V min) — out of spec!', eliminatesCauses: elim(PRT_ALL, ['rail_24v_out_of_spec']), confirmsCause: 'rail_24v_out_of_spec' };
          }
          return { clueTag: 'prt_24v_ok', clueText: 'Printer rail reads steady 24.1VDC.', eliminatesCauses: ['rail_24v_out_of_spec'] };
        },
      },
      {
        id: 'prt_iso_interconnect',
        label: 'Inspect Sliding Interconnect Latch',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'unlatched_interconnect_pcb') {
            return { clueTag: 'prt_interconnect_bad', clueText: 'Sliding interconnect PCB unlatched; Epic 950 flex cable misaligned.', eliminatesCauses: elim(PRT_ALL, ['unlatched_interconnect_pcb']), confirmsCause: 'unlatched_interconnect_pcb' };
          }
          return { clueTag: 'prt_interconnect_ok', clueText: 'Interconnect PCB latched cleanly and flex cable aligned.', eliminatesCauses: ['unlatched_interconnect_pcb'] };
        },
      },
      {
        id: 'prt_rep_stock_fw',
        label: 'Reload/Fan Stock, Clear Chaff / Reflash ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0.03,
        targetsCauses: ['upside_down_stock_tof', 'damp_unfanned_tickets', 'ticket_chaff_jam', 'flushed_firmware_all_leds'],
        resolve: ({ hiddenRootCauseId }) => {
          const ok = ['upside_down_stock_tof', 'damp_unfanned_tickets', 'ticket_chaff_jam', 'flushed_firmware_all_leds'].includes(hiddenRootCauseId);
          return {
            clueTag: 'prt_rep_basic',
            clueText: ok ? 'Cleared chaff, fanned/loaded TOF stock, and verified firmware.' : 'Stock/chaff serviced, fault still present.',
            eliminatesCauses: ['upside_down_stock_tof', 'damp_unfanned_tickets', 'ticket_chaff_jam', 'flushed_firmware_all_leds'],
            repairsCauseIds: ['upside_down_stock_tof', 'damp_unfanned_tickets', 'ticket_chaff_jam', 'flushed_firmware_all_leds'],
          };
        },
      },
      {
        id: 'prt_rep_interconnect',
        label: 'Align & Latch Interconnect PCB ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'medium',
        breakageBaseChance: 0.14,
        secondaryDamageRisk: { chance: 0.35, note: 'Pinched Epic 950 flex cable while slamming un-inspected slide tray!', cost: 65, downtimeSec: 10 },
        targetsCauses: ['unlatched_interconnect_pcb'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'prt_rep_pcb',
          clueText: hiddenRootCauseId === 'unlatched_interconnect_pcb'
            ? 'Carefully aligned flex ribbon and latched sliding interconnect PCB.'
            : 'Interconnect reseated; printer still faulting.',
          eliminatesCauses: ['unlatched_interconnect_pcb'],
          repairsCauseIds: ['unlatched_interconnect_pcb'],
        }),
      },
      {
        id: 'prt_rep_psu',
        label: 'Replace +24VDC Power Supply',
        stage: 'repair',
        durationSec: 5,
        riskTier: 'high',
        breakageBaseChance: 0.25,
        requiredPart: 'POWER_SUPPLY',
        targetsCauses: ['rail_24v_out_of_spec'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'prt_rep_psu_done',
          clueText: hiddenRootCauseId === 'rail_24v_out_of_spec' ? 'Replaced PSU; +24VDC rail holds at 24.0V.' : 'Swapped PSU unnecessarily.',
          eliminatesCauses: ['rail_24v_out_of_spec'],
          repairsCauseIds: ['rail_24v_out_of_spec'],
        }),
      },
      {
        id: 'prt_rep_head',
        label: 'Replace Thermal Head / Stock Unit',
        stage: 'repair',
        durationSec: 4,
        riskTier: 'high',
        breakageBaseChance: 0.25,
        requiredPart: 'PRINTER_PAPER',
        targetsCauses: ['thermal_head_cable'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'prt_rep_head_done',
          clueText: hiddenRootCauseId === 'thermal_head_cable' ? 'Thermal head and cable replaced; crisp printing restored.' : 'Thermal head swapped unnecessarily.',
          eliminatesCauses: ['thermal_head_cable'],
          repairsCauseIds: ['thermal_head_cable'],
        }),
      },
      {
        id: 'prt_ver_voucher',
        label: 'Print Test Voucher & Soak',
        stage: 'verify',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        isSoak: true,
        resolve: () => ({ clueTag: 'prt_verified', clueText: 'Printed 2 test vouchers with clean barcode and TOF stop.', eliminatesCauses: [], marksSoaked: true }),
      },
    ],
  },
  {
    symptomId: 'VIDEO_BLANK',
    displayTitle: 'Blank Video Display',
    symptomText: 'Main display is completely black; cabinet may still emit audio or fan noise.',
    cabinetTypes: ['video', 'poker'],
    rootCauses: [
      { id: 'dead_backlight_inverter', label: 'Dead Backlight / Inverter', mappedFaultId: 'TOUCH_DEAD', isZeroCostFix: false, requiredPart: 'TOUCHSCREEN' },
      { id: 'loose_dp_dvi_lvds', label: 'Loose DP / DVI / LVDS Cable', mappedFaultId: 'TOUCH_DRIFT', isZeroCostFix: true },
      { id: 'osd_input_misconfig', label: 'OSD Input Misconfigured', mappedFaultId: 'TOUCH_DRIFT', isZeroCostFix: true },
      { id: 'dead_display_power_rail', label: 'Dead Display Power Rail', mappedFaultId: 'PSU_FAULT', isZeroCostFix: false, requiredPart: 'POWER_SUPPLY' },
      { id: 'cpu_thermal_trip', label: 'CPU Thermal Trip (tt)', mappedFaultId: 'PSU_FAULT', isZeroCostFix: true, intermittent: true },
      { id: 'hung_gpu_logic_box', label: 'Hung GPU / Logic Box', mappedFaultId: 'TOUCH_DRIFT', isZeroCostFix: true },
    ],
    actions: [
      {
        id: 'vid_triage_flashlight',
        label: 'Flashlight Screen Test',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'dead_backlight_inverter') {
            return { clueTag: 'vid_faint_img', clueText: 'Faint live reel image visible under flashlight → backlight/inverter dead!', eliminatesCauses: elim(VID_ALL, ['dead_backlight_inverter']), confirmsCause: 'dead_backlight_inverter' };
          }
          return { clueTag: 'vid_no_img', clueText: 'Zero faint image visible under flashlight — backlight/panel intact.', eliminatesCauses: ['dead_backlight_inverter'] };
        },
      },
      {
        id: 'vid_triage_thermal',
        label: 'Check Fans, Audio & "tt" Thermal LED',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'cpu_thermal_trip') {
            return { clueTag: 'vid_tt_trip', clueText: 'Logic box fan clogged and "tt" thermal trip LED blinking!', eliminatesCauses: elim(VID_ALL, ['cpu_thermal_trip']), confirmsCause: 'cpu_thermal_trip' };
          }
          if (hiddenRootCauseId === 'hung_gpu_logic_box') {
            return { clueTag: 'vid_gpu_hung', clueText: 'Cabinet audio frozen and GPU heartbeat dark.', eliminatesCauses: elim(VID_ALL, ['hung_gpu_logic_box']), confirmsCause: 'hung_gpu_logic_box' };
          }
          return { clueTag: 'vid_logic_alive', clueText: 'Fans spinning cleanly, audio live, no thermal trip LED.', eliminatesCauses: ['cpu_thermal_trip', 'hung_gpu_logic_box'] };
        },
      },
      {
        id: 'vid_iso_cable_osd',
        label: 'Inspect DP/DVI/LVDS Cable & OSD Input',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'loose_dp_dvi_lvds') {
            return { clueTag: 'vid_cable_loose', clueText: 'LVDS/DP connector unseated from monitor board.', eliminatesCauses: elim(VID_ALL, ['loose_dp_dvi_lvds']), confirmsCause: 'loose_dp_dvi_lvds' };
          }
          if (hiddenRootCauseId === 'osd_input_misconfig') {
            return { clueTag: 'vid_osd_wrong', clueText: 'Display OSD switched to unused HDMI-2 input.', eliminatesCauses: elim(VID_ALL, ['osd_input_misconfig']), confirmsCause: 'osd_input_misconfig' };
          }
          return { clueTag: 'vid_cable_ok', clueText: 'Video cable locked and OSD input set correctly.', eliminatesCauses: ['loose_dp_dvi_lvds', 'osd_input_misconfig'] };
        },
      },
      {
        id: 'vid_iso_power_static',
        label: 'Static Display Power Rail Check',
        stage: 'isolate',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId, intermittent }) => {
          if (hiddenRootCauseId === 'cpu_thermal_trip' && intermittent) {
            return { clueTag: 'vid_pwr_cold_ok', clueText: 'Display power rail reads OK cold (cabinet cooled off).', eliminatesCauses: [], falseNegativeOnIntermittent: true };
          }
          if (hiddenRootCauseId === 'dead_display_power_rail') {
            return { clueTag: 'vid_pwr_dead', clueText: 'Display power connector reads 0V.', eliminatesCauses: elim(VID_ALL, ['dead_display_power_rail']), confirmsCause: 'dead_display_power_rail' };
          }
          return { clueTag: 'vid_pwr_ok', clueText: 'Display power rail steady at nominal voltage.', eliminatesCauses: ['dead_display_power_rail'] };
        },
      },
      {
        id: 'vid_rep_cable_osd',
        label: 'Reseat Cable / Fix OSD / Reset Logic ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0.03,
        targetsCauses: ['loose_dp_dvi_lvds', 'osd_input_misconfig', 'cpu_thermal_trip', 'hung_gpu_logic_box'],
        resolve: ({ hiddenRootCauseId }) => {
          const ok = ['loose_dp_dvi_lvds', 'osd_input_misconfig', 'cpu_thermal_trip', 'hung_gpu_logic_box'].includes(hiddenRootCauseId);
          return {
            clueTag: 'vid_rep_zero',
            clueText: ok ? 'Cleared video signal, dust/thermal issue, or hung GPU.' : 'Cables/OSD checked, screen still black.',
            eliminatesCauses: ['loose_dp_dvi_lvds', 'osd_input_misconfig', 'cpu_thermal_trip', 'hung_gpu_logic_box'],
            repairsCauseIds: ['loose_dp_dvi_lvds', 'osd_input_misconfig', 'cpu_thermal_trip', 'hung_gpu_logic_box'],
          };
        },
      },
      {
        id: 'vid_rep_psu',
        label: 'Swap Display Power Supply',
        stage: 'repair',
        durationSec: 5,
        riskTier: 'high',
        breakageBaseChance: 0.25,
        requiredPart: 'POWER_SUPPLY',
        targetsCauses: ['dead_display_power_rail'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'vid_rep_psu_done',
          clueText: hiddenRootCauseId === 'dead_display_power_rail' ? 'Display PSU replaced; screen lights up immediately.' : 'PSU swapped unnecessarily.',
          eliminatesCauses: ['dead_display_power_rail'],
          repairsCauseIds: ['dead_display_power_rail'],
        }),
      },
      {
        id: 'vid_rep_backlight',
        label: 'Replace Display / Backlight Assembly',
        stage: 'repair',
        durationSec: 5,
        riskTier: 'high',
        breakageBaseChance: 0.32,
        requiredPart: 'TOUCHSCREEN',
        targetsCauses: ['dead_backlight_inverter'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'vid_rep_lcd_done',
          clueText: hiddenRootCauseId === 'dead_backlight_inverter' ? 'Backlight panel replaced; full brightness restored.' : 'Display replaced unnecessarily.',
          eliminatesCauses: ['dead_backlight_inverter'],
          repairsCauseIds: ['dead_backlight_inverter'],
        }),
      },
      {
        id: 'vid_ver_soak',
        label: 'Thermal Burn-In & Signal Verify',
        stage: 'verify',
        durationSec: 4,
        riskTier: 'low',
        breakageBaseChance: 0,
        isSoak: true,
        resolve: () => ({ clueTag: 'vid_soaked', clueText: 'Display held crisp image with normal exhaust temps.', eliminatesCauses: [], marksSoaked: true }),
      },
    ],
  },
  {
    symptomId: 'BUS_LINK_DOWN',
    displayTitle: 'Netplex Bus Link Down',
    symptomText: 'Peripheral link errors (NETPLEX / BV / Printer / VFD all dropping together).',
    cabinetTypes: ['reel', 'video', 'poker'],
    rootCauses: [
      { id: 'psu_swollen_caps_ripple', label: 'PSU Swollen Caps / AC Ripple', mappedFaultId: 'PSU_FAULT', isZeroCostFix: false, requiredPart: 'POWER_SUPPLY', intermittent: true },
      { id: 'shorted_bv_bus', label: 'Shorted BV Dragging Bus', mappedFaultId: 'BILL_VAL_FAIL', isZeroCostFix: false, requiredPart: 'BILL_VALIDATOR' },
      { id: 'shorted_printer_bus', label: 'Shorted Printer Dragging Bus', mappedFaultId: 'TITO_PAPER_OUT', isZeroCostFix: false, requiredPart: 'PRINTER_PAPER' },
      { id: 'tripped_io_breaker', label: 'Tripped I/O Breaker', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
      { id: 'bad_door_vfd_board', label: 'Bad Door / VFD Board', mappedFaultId: 'BUTTON_STUCK', isZeroCostFix: false, requiredPart: 'BUTTON_PACK' },
    ],
    actions: [
      {
        id: 'bus_triage_breaker',
        label: 'Inspect Bus LEDs & I/O Breaker',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'tripped_io_breaker') {
            return { clueTag: 'bus_breaker_tripped', clueText: 'I/O sub-breaker popped out on power strip.', eliminatesCauses: elim(BUS_ALL, ['tripped_io_breaker']), confirmsCause: 'tripped_io_breaker' };
          }
          return { clueTag: 'bus_breaker_ok', clueText: 'Breakers closed; Netplex link pulsing/dropping across peripherals.', eliminatesCauses: ['tripped_io_breaker'] };
        },
      },
      {
        id: 'bus_iso_disconnect',
        label: 'Netplex Half-Split Disconnect (BV+Printer)',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          const periphs = ['shorted_bv_bus', 'shorted_printer_bus'];
          if (periphs.includes(hiddenRootCauseId)) {
            return { clueTag: 'bus_split_done', clueText: 'Bus recovered when BV + Printer unplugged! Short is in BV or Printer.', eliminatesCauses: elim(BUS_ALL, periphs) };
          }
          return { clueTag: 'bus_split_done', clueText: 'Bus STILL down with BV + Printer unplugged! Short is upstream (PSU/Breaker/VFD).', eliminatesCauses: periphs };
        },
      },
      {
        id: 'bus_iso_periph_probe',
        label: 'Plug Peripherals Back One-by-One',
        stage: 'isolate',
        durationSec: 3,
        requiresClues: ['bus_split_done'],
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'shorted_bv_bus') {
            return { clueTag: 'bus_bv_short', clueText: 'Bus collapses the instant BV plugs back in!', eliminatesCauses: elim(BUS_ALL, ['shorted_bv_bus']), confirmsCause: 'shorted_bv_bus' };
          }
          if (hiddenRootCauseId === 'shorted_printer_bus') {
            return { clueTag: 'bus_prt_short', clueText: 'Bus collapses the instant Printer plugs back in!', eliminatesCauses: elim(BUS_ALL, ['shorted_printer_bus']), confirmsCause: 'shorted_printer_bus' };
          }
          return { clueTag: 'bus_periphs_ok', clueText: 'Both BV and Printer draw normal current individually.', eliminatesCauses: ['shorted_bv_bus', 'shorted_printer_bus'] };
        },
      },
      {
        id: 'bus_iso_dc_static',
        label: 'Quick Static DC Voltage Check',
        stage: 'isolate',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId, intermittent }) => {
          if (hiddenRootCauseId === 'psu_swollen_caps_ripple' && intermittent) {
            return { clueTag: 'bus_dc_cold_ok', clueText: '12.0V DC reads OK cold on multimeter.', eliminatesCauses: [], falseNegativeOnIntermittent: true };
          }
          return { clueTag: 'bus_dc_checked', clueText: 'Static DC bus reads nominal; check AC ripple under load.', eliminatesCauses: [] };
        },
      },
      {
        id: 'bus_iso_ripple',
        label: 'Load / AC Ripple Meter Test',
        stage: 'isolate',
        durationSec: 4,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'psu_swollen_caps_ripple') {
            return { clueTag: 'bus_ripple_bad', clueText: 'High 1.4Vpp AC ripple under load — swollen PSU filter caps!', eliminatesCauses: elim(BUS_ALL, ['psu_swollen_caps_ripple']), confirmsCause: 'psu_swollen_caps_ripple' };
          }
          return { clueTag: 'bus_ripple_ok', clueText: 'AC ripple <50mVpp under load — PSU filter caps healthy.', eliminatesCauses: ['psu_swollen_caps_ripple'] };
        },
      },
      {
        id: 'bus_rep_breaker',
        label: 'Reset I/O Breaker ($0)',
        stage: 'repair',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        targetsCauses: ['tripped_io_breaker'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'bus_rep_brk',
          clueText: hiddenRootCauseId === 'tripped_io_breaker' ? 'Reset tripped I/O breaker; bus online.' : 'Breaker already set.',
          eliminatesCauses: ['tripped_io_breaker'],
          repairsCauseIds: ['tripped_io_breaker'],
        }),
      },
      {
        id: 'bus_rep_psu',
        label: 'Replace PSU (Filter Caps)',
        stage: 'repair',
        durationSec: 5,
        riskTier: 'high',
        breakageBaseChance: 0.25,
        requiredPart: 'POWER_SUPPLY',
        targetsCauses: ['psu_swollen_caps_ripple'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'bus_rep_psu_done',
          clueText: hiddenRootCauseId === 'psu_swollen_caps_ripple' ? 'Installed fresh PSU; AC ripple eliminated.' : 'Swapped PSU unnecessarily.',
          eliminatesCauses: ['psu_swollen_caps_ripple'],
          repairsCauseIds: ['psu_swollen_caps_ripple'],
        }),
      },
      {
        id: 'bus_rep_bv',
        label: 'Replace Shorted BV Head',
        stage: 'repair',
        durationSec: 4,
        riskTier: 'high',
        breakageBaseChance: 0.3,
        requiredPart: 'BILL_VALIDATOR',
        targetsCauses: ['shorted_bv_bus'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'bus_rep_bv_done',
          clueText: hiddenRootCauseId === 'shorted_bv_bus' ? 'Replaced shorted BV; bus stabilized.' : 'Swapped BV unnecessarily.',
          eliminatesCauses: ['shorted_bv_bus'],
          repairsCauseIds: ['shorted_bv_bus'],
        }),
      },
      {
        id: 'bus_rep_printer',
        label: 'Replace Shorted Printer',
        stage: 'repair',
        durationSec: 4,
        riskTier: 'high',
        breakageBaseChance: 0.28,
        requiredPart: 'PRINTER_PAPER',
        targetsCauses: ['shorted_printer_bus'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'bus_rep_prt_done',
          clueText: hiddenRootCauseId === 'shorted_printer_bus' ? 'Replaced shorted printer; bus stabilized.' : 'Swapped printer unnecessarily.',
          eliminatesCauses: ['shorted_printer_bus'],
          repairsCauseIds: ['shorted_printer_bus'],
        }),
      },
      {
        id: 'bus_rep_vfd',
        label: 'Replace Door / VFD Board',
        stage: 'repair',
        durationSec: 4,
        riskTier: 'high',
        breakageBaseChance: 0.3,
        requiredPart: 'BUTTON_PACK',
        targetsCauses: ['bad_door_vfd_board'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'bus_rep_vfd_done',
          clueText: hiddenRootCauseId === 'bad_door_vfd_board' ? 'Replaced bad Door/VFD board; bus cleared.' : 'Swapped VFD board unnecessarily.',
          eliminatesCauses: ['bad_door_vfd_board'],
          repairsCauseIds: ['bad_door_vfd_board'],
        }),
      },
      {
        id: 'bus_ver_soak',
        label: 'Load Burn-In & Netplex Poll Soak',
        stage: 'verify',
        durationSec: 4,
        riskTier: 'low',
        breakageBaseChance: 0,
        isSoak: true,
        resolve: () => ({ clueTag: 'bus_soaked', clueText: 'Netplex link completed load soak with zero drops.', eliminatesCauses: [], marksSoaked: true }),
      },
    ],
  },
];
