import type { DeepFaultClusterDef } from './faultCatalogTypes';

const elim = (all: readonly string[], keep: readonly string[]): string[] =>
  all.filter((id) => !keep.includes(id));

const DOOR_ALL = [
  'wrong_door_unlatched',
  'pinched_harness_latch',
  'stuck_microswitch',
  'dirty_misaligned_optics',
  'loose_io_card',
] as const;

const BOOT_ALL = [
  'dead_cmos_battery',
  'leaking_varta_corroded_mpu',
  'unseated_config_chip',
  'faulty_cf_cfast',
  'smart_card_mismatch',
  'audit_key_left_on',
  'corrupt_eeprom_ram',
] as const;

const REEL_ALL = [
  'unplugged_reel_connector',
  'dirty_flooded_reel_optic',
  'bad_stepper_reel_assy',
  'upstream_harness_board',
] as const;

const DECK_ALL = [
  'button_cap_disengaged',
  'burned_bulb',
  'loose_backplane_cable',
  'sas_smib_host_disabled',
] as const;

export const DEEP_CATALOG_GROUP_B: readonly DeepFaultClusterDef[] = [
  {
    symptomId: 'PHANTOM_DOOR_OPEN',
    displayTitle: 'Phantom Door Open',
    symptomText: 'Cabinet reports M / B / MB / Logic Door Open despite appearing shut.',
    cabinetTypes: ['reel', 'video', 'poker'],
    rootCauses: [
      { id: 'wrong_door_unlatched', label: 'Wrong Door Unlatched (MB/Lower)', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
      { id: 'pinched_harness_latch', label: 'Pinched Harness Blocking Latch', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
      { id: 'stuck_microswitch', label: 'Stuck / Over-Tightened Microswitch', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
      { id: 'dirty_misaligned_optics', label: 'Dirty / Misaligned Door Optics', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
      { id: 'loose_io_card', label: 'Loose I/O Card Edge Connector', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
    ],
    actions: [
      {
        id: 'door_triage_code',
        label: 'Read Door Code (M/B/MB/Logic)',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'wrong_door_unlatched') {
            return { clueTag: 'door_mb_open', clueText: 'Banner shows MB (Belly/Lower) door slightly ajar.', eliminatesCauses: elim(DOOR_ALL, ['wrong_door_unlatched']), confirmsCause: 'wrong_door_unlatched' };
          }
          return { clueTag: 'door_code_checked', clueText: 'All physical doors visually shut; phantom open persists.', eliminatesCauses: ['wrong_door_unlatched'] };
        },
      },
      {
        id: 'door_iso_latch',
        label: 'Inspect Latch Bar & Harness Routing',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'pinched_harness_latch') {
            return { clueTag: 'door_pinched', clueText: 'Speaker harness pinched inside latch catch!', eliminatesCauses: elim(DOOR_ALL, ['pinched_harness_latch']), confirmsCause: 'pinched_harness_latch' };
          }
          return { clueTag: 'door_latch_ok', clueText: 'Latch bar closes smoothly with zero harness pinch.', eliminatesCauses: ['pinched_harness_latch'] };
        },
      },
      {
        id: 'door_iso_switch_optics',
        label: 'Continuity Test Switch & Door Optics',
        stage: 'isolate',
        durationSec: 3,
        requiresClues: ['door_code_checked'],
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'stuck_microswitch') {
            return { clueTag: 'door_sw_bad', clueText: 'Microswitch plunger binding/over-tightened.', eliminatesCauses: elim(DOOR_ALL, ['stuck_microswitch']), confirmsCause: 'stuck_microswitch' };
          }
          if (hiddenRootCauseId === 'dirty_misaligned_optics') {
            return { clueTag: 'door_opt_bad', clueText: 'Door optic pair dusty and misaligned 3mm.', eliminatesCauses: elim(DOOR_ALL, ['dirty_misaligned_optics']), confirmsCause: 'dirty_misaligned_optics' };
          }
          return { clueTag: 'door_sw_ok', clueText: 'Switch continuity and optical sensor beam both pass.', eliminatesCauses: ['stuck_microswitch', 'dirty_misaligned_optics'] };
        },
      },
      {
        id: 'door_iso_io_card',
        label: 'Inspect I/O Card Edge Connector',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'loose_io_card') {
            return { clueTag: 'door_io_bad', clueText: 'I/O card backed slightly out of backplane slot.', eliminatesCauses: elim(DOOR_ALL, ['loose_io_card']), confirmsCause: 'loose_io_card' };
          }
          return { clueTag: 'door_io_ok', clueText: 'I/O card seated tightly.', eliminatesCauses: ['loose_io_card'] };
        },
      },
      {
        id: 'door_rep_latch_switch',
        label: 'Latch / Reroute / Adjust Switch & Optics ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0.02,
        targetsCauses: ['wrong_door_unlatched', 'pinched_harness_latch', 'stuck_microswitch', 'dirty_misaligned_optics'],
        resolve: ({ hiddenRootCauseId }) => {
          const ok = ['wrong_door_unlatched', 'pinched_harness_latch', 'stuck_microswitch', 'dirty_misaligned_optics'].includes(hiddenRootCauseId);
          return {
            clueTag: 'door_rep_mech',
            clueText: ok ? 'Adjusted door/latch/optics; open flag cleared.' : 'Mechanical checks done; fault still open.',
            eliminatesCauses: ['wrong_door_unlatched', 'pinched_harness_latch', 'stuck_microswitch', 'dirty_misaligned_optics'],
            repairsCauseIds: ['wrong_door_unlatched', 'pinched_harness_latch', 'stuck_microswitch', 'dirty_misaligned_optics'],
          };
        },
      },
      {
        id: 'door_rep_io',
        label: 'Reseat I/O Card ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'medium',
        breakageBaseChance: 0.1,
        targetsCauses: ['loose_io_card'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'door_rep_io_done',
          clueText: hiddenRootCauseId === 'loose_io_card' ? 'Reseated I/O card; door sensor reads closed.' : 'I/O card reseated; phantom open remains.',
          eliminatesCauses: ['loose_io_card'],
          repairsCauseIds: ['loose_io_card'],
        }),
      },
      {
        id: 'door_ver_cycle',
        label: 'Cycle Door Open/Close Check',
        stage: 'verify',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        isSoak: true,
        resolve: () => ({ clueTag: 'door_verified', clueText: 'Door cycled cleanly with zero phantom alerts.', eliminatesCauses: [], marksSoaked: true }),
      },
    ],
  },
  {
    symptomId: 'BOOT_NVRAM_FAULT',
    displayTitle: 'Boot / NVRAM Fault',
    symptomText: 'No boot, watchdog loop, audit screen trap, or RAM/EEPROM error banner.',
    cabinetTypes: ['reel', 'video', 'poker'],
    rootCauses: [
      { id: 'dead_cmos_battery', label: 'Dead <2.9V CMOS / Telltale Battery', mappedFaultId: 'RAM_CLEAR_TILT', isZeroCostFix: true, triggersCoinTest: true },
      { id: 'leaking_varta_corroded_mpu', label: 'Leaking Varta / Corroded MPU', mappedFaultId: 'RAM_CLEAR_TILT', isZeroCostFix: false, requiredPart: 'POWER_SUPPLY', requiresGamingSeal: true, triggersCoinTest: true },
      { id: 'unseated_config_chip', label: 'Unseated Config Stick / Chip', mappedFaultId: 'RAM_CLEAR_TILT', isZeroCostFix: true, requiresGamingSeal: true },
      { id: 'faulty_cf_cfast', label: 'Faulty CF / CFast Card', mappedFaultId: 'RAM_CLEAR_TILT', isZeroCostFix: true, requiresGamingSeal: true },
      { id: 'smart_card_mismatch', label: 'Smart Card Mismatch', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
      { id: 'audit_key_left_on', label: 'Audit Key Left ON', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
      { id: 'corrupt_eeprom_ram', label: 'Corrupt EEPROM / RAM', mappedFaultId: 'RAM_CLEAR_TILT', isZeroCostFix: true, requiresGamingSeal: true, triggersCoinTest: true },
    ],
    actions: [
      {
        id: 'boot_triage_key',
        label: 'Check Audit Key & Smart Card',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'audit_key_left_on') {
            return { clueTag: 'boot_audit_key', clueText: 'Audit/jackpot key switch left turned ON!', eliminatesCauses: elim(BOOT_ALL, ['audit_key_left_on']), confirmsCause: 'audit_key_left_on' };
          }
          if (hiddenRootCauseId === 'smart_card_mismatch') {
            return { clueTag: 'boot_smart_card', clueText: 'Smart card ID does not match cabinet asset.', eliminatesCauses: elim(BOOT_ALL, ['smart_card_mismatch']), confirmsCause: 'smart_card_mismatch' };
          }
          return { clueTag: 'boot_key_ok', clueText: 'Audit key OFF and smart card matches.', eliminatesCauses: ['audit_key_left_on', 'smart_card_mismatch'] };
        },
      },
      {
        id: 'boot_iso_cmos',
        label: 'Measure CMOS / Telltale Battery',
        stage: 'isolate',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'dead_cmos_battery') {
            return { clueTag: 'boot_cmos_dead', clueText: 'CMOS coin cell reads 2.3V (<2.9V threshold)!', eliminatesCauses: elim(BOOT_ALL, ['dead_cmos_battery']), confirmsCause: 'dead_cmos_battery' };
          }
          return { clueTag: 'boot_cmos_ok', clueText: 'CMOS battery reads 3.12V.', eliminatesCauses: ['dead_cmos_battery'] };
        },
      },
      {
        id: 'boot_iso_mpu',
        label: 'Inspect Sealed MPU Window (Gaming Seal)',
        stage: 'isolate',
        durationSec: 4,
        requiresGamingSeal: true,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'leaking_varta_corroded_mpu') {
            return { clueTag: 'boot_varta', clueText: 'Green Varta battery corrosion across MPU traces!', eliminatesCauses: elim(BOOT_ALL, ['leaking_varta_corroded_mpu']), confirmsCause: 'leaking_varta_corroded_mpu' };
          }
          if (hiddenRootCauseId === 'unseated_config_chip') {
            return { clueTag: 'boot_chip', clueText: 'Config stick loose / misoriented pin 1!', eliminatesCauses: elim(BOOT_ALL, ['unseated_config_chip']), confirmsCause: 'unseated_config_chip' };
          }
          if (hiddenRootCauseId === 'faulty_cf_cfast') {
            return { clueTag: 'boot_cf', clueText: 'CF/CFast media fails boot read CRC.', eliminatesCauses: elim(BOOT_ALL, ['faulty_cf_cfast']), confirmsCause: 'faulty_cf_cfast' };
          }
          return { clueTag: 'boot_nvram_bad', clueText: 'MPU hardware intact; EEPROM/RAM signature corrupted.', eliminatesCauses: elim(BOOT_ALL, ['corrupt_eeprom_ram']), confirmsCause: 'corrupt_eeprom_ram' };
        },
      },
      {
        id: 'boot_rep_key_cmos',
        label: 'Reset Key / Smart Card / CMOS ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0.02,
        targetsCauses: ['audit_key_left_on', 'smart_card_mismatch', 'dead_cmos_battery'],
        resolve: ({ hiddenRootCauseId }) => {
          const ok = ['audit_key_left_on', 'smart_card_mismatch', 'dead_cmos_battery'].includes(hiddenRootCauseId);
          return {
            clueTag: 'boot_rep_basic',
            clueText: ok ? 'Cleared key/smart card or replaced CMOS battery.' : 'Basic boot checks done; MPU error persists.',
            eliminatesCauses: ['audit_key_left_on', 'smart_card_mismatch', 'dead_cmos_battery'],
            repairsCauseIds: ['audit_key_left_on', 'smart_card_mismatch', 'dead_cmos_battery'],
          };
        },
      },
      {
        id: 'boot_rep_mpu_media',
        label: 'Reseat Chip / Replace CF (Gaming Seal)',
        stage: 'repair',
        durationSec: 5,
        requiresGamingSeal: true,
        riskTier: 'medium',
        breakageBaseChance: 0.12,
        targetsCauses: ['unseated_config_chip', 'faulty_cf_cfast'],
        resolve: ({ hiddenRootCauseId }) => {
          const ok = ['unseated_config_chip', 'faulty_cf_cfast'].includes(hiddenRootCauseId);
          return {
            clueTag: 'boot_rep_media',
            clueText: ok ? 'Reseated config stick / swapped CF media under Gaming witness.' : 'Media/chip fine; fault remains.',
            eliminatesCauses: ['unseated_config_chip', 'faulty_cf_cfast'],
            repairsCauseIds: ['unseated_config_chip', 'faulty_cf_cfast'],
          };
        },
      },
      {
        id: 'boot_rep_varta_psu',
        label: 'Replace Corroded MPU / Power (Gaming Seal)',
        stage: 'repair',
        durationSec: 6,
        requiresGamingSeal: true,
        requiredPart: 'POWER_SUPPLY',
        riskTier: 'high',
        breakageBaseChance: 0.25,
        targetsCauses: ['leaking_varta_corroded_mpu'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'boot_rep_mpu',
          clueText: hiddenRootCauseId === 'leaking_varta_corroded_mpu' ? 'Replaced corroded MPU assembly under Gaming seal.' : 'Swapped PSU/MPU unnecessarily.',
          eliminatesCauses: ['leaking_varta_corroded_mpu'],
          repairsCauseIds: ['leaking_varta_corroded_mpu'],
        }),
      },
      {
        id: 'boot_rep_ram_clear',
        label: 'Authorized RAM Clear (Gaming Seal)',
        stage: 'repair',
        durationSec: 5,
        requiresGamingSeal: true,
        riskTier: 'medium',
        breakageBaseChance: 0.08,
        targetsCauses: ['corrupt_eeprom_ram'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'boot_ram_cleared',
          clueText: hiddenRootCauseId === 'corrupt_eeprom_ram'
            ? 'RAM clear restored valid NVRAM signature (NEEDS COIN TEST).'
            : 'RAM clear completed, hardware fault still active.',
          eliminatesCauses: ['corrupt_eeprom_ram'],
          repairsCauseIds: ['corrupt_eeprom_ram'],
        }),
      },
      {
        id: 'boot_ver_crc',
        label: 'Boot CRC & Soak Verify',
        stage: 'verify',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        isSoak: true,
        resolve: () => ({ clueTag: 'boot_verified', clueText: 'Clean boot, zero watchdog resets.', eliminatesCauses: [], marksSoaked: true }),
      },
    ],
  },
  {
    symptomId: 'REEL_TILT_DEEP',
    displayTitle: 'Reel Tilt (Deep)',
    symptomText: 'Mechanical reel failed to index or stalled mid-spin.',
    cabinetTypes: ['reel'],
    rootCauses: [
      { id: 'unplugged_reel_connector', label: 'Unplugged Reel Connector', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
      { id: 'dirty_flooded_reel_optic', label: 'Dirty / Flooded Reel Optic', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
      { id: 'bad_stepper_reel_assy', label: 'Bad Stepper / Reel Assembly', mappedFaultId: 'BUTTON_STUCK', isZeroCostFix: false, requiredPart: 'BUTTON_PACK' },
      { id: 'upstream_harness_board', label: 'Upstream Harness / Driver Board', mappedFaultId: 'PSU_FAULT', isZeroCostFix: false, requiredPart: 'POWER_SUPPLY' },
    ],
    actions: [
      {
        id: 'reel_triage_align',
        label: 'Inspect Reel Alignment & Meter',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ disputedJackpot, gamingClearedDispute }) => ({
          clueTag: 'reel_aligned_checked',
          clueText: disputedJackpot && !gamingClearedDispute
            ? '⚠ DISPUTED JACKPOT STOP! Preserve reel positions and call Gaming — DO NOT turn reset key!'
            : 'Reel alignment recorded; safe to perform half-split swap.',
          eliminatesCauses: [],
        }),
      },
      {
        id: 'reel_hold_gaming',
        label: 'Hold Cabinet & Call Gaming',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ disputedJackpot }) => ({
          clueTag: 'reel_held_gaming',
          clueText: disputedJackpot
            ? 'Evidence preserved! Holding cabinet for Gaming witness clearance.'
            : 'No disputed payout present; Gaming hold not required.',
          eliminatesCauses: [],
          holdsForGaming: true,
        }),
      },
      {
        id: 'reel_iso_ab_swap',
        label: 'A/B Cross-Swap Reel 1 ↔ Reel 2',
        stage: 'isolate',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0.02,
        resolve: ({ hiddenRootCauseId }) => {
          const onReel = ['dirty_flooded_reel_optic', 'bad_stepper_reel_assy'];
          if (onReel.includes(hiddenRootCauseId)) {
            return { clueTag: 'reel_swap_followed', clueText: 'Tilt FOLLOWED the reel to slot 2! Fault is optic or stepper assembly.', eliminatesCauses: elim(REEL_ALL, onReel) };
          }
          return { clueTag: 'reel_swap_stayed', clueText: 'Tilt STAYED at slot 1! Fault is unplugged connector or upstream harness/board.', eliminatesCauses: onReel };
        },
      },
      {
        id: 'reel_iso_optic',
        label: 'Inspect Reel Optic & Connector',
        stage: 'isolate',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'dirty_flooded_reel_optic') {
            return { clueTag: 'reel_optic_bad', clueText: 'Reel index optic flooded with lint/cleaning residue.', eliminatesCauses: elim(REEL_ALL, ['dirty_flooded_reel_optic']), confirmsCause: 'dirty_flooded_reel_optic' };
          }
          if (hiddenRootCauseId === 'unplugged_reel_connector') {
            return { clueTag: 'reel_conn_bad', clueText: 'Reel 1 molex harness unseated from shelf.', eliminatesCauses: elim(REEL_ALL, ['unplugged_reel_connector']), confirmsCause: 'unplugged_reel_connector' };
          }
          return { clueTag: 'reel_optic_ok', clueText: 'Connector seated and optic sensor clean.', eliminatesCauses: ['dirty_flooded_reel_optic', 'unplugged_reel_connector'] };
        },
      },
      {
        id: 'reel_reset_key',
        label: 'Turn Reset Key',
        stage: 'repair',
        durationSec: 1,
        riskTier: 'high',
        breakageBaseChance: 0,
        isResetKey: true,
        resolve: () => ({
          clueTag: 'reel_reset_attempted',
          clueText: 'Turned jackpot reset key.',
          eliminatesCauses: [],
        }),
      },
      {
        id: 'reel_rep_conn_optic',
        label: 'Reseat Connector / Clean Optic ($0)',
        stage: 'repair',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0.02,
        targetsCauses: ['unplugged_reel_connector', 'dirty_flooded_reel_optic'],
        resolve: ({ hiddenRootCauseId }) => {
          const ok = ['unplugged_reel_connector', 'dirty_flooded_reel_optic'].includes(hiddenRootCauseId);
          return {
            clueTag: 'reel_rep_zero',
            clueText: ok ? 'Reseated reel connector / cleaned index optic.' : 'Cleaned & reseated; tilt persists.',
            eliminatesCauses: ['unplugged_reel_connector', 'dirty_flooded_reel_optic'],
            repairsCauseIds: ['unplugged_reel_connector', 'dirty_flooded_reel_optic'],
          };
        },
      },
      {
        id: 'reel_rep_stepper',
        label: 'Replace Stepper / Reel Assembly',
        stage: 'repair',
        durationSec: 4,
        riskTier: 'high',
        breakageBaseChance: 0.28,
        requiredPart: 'BUTTON_PACK',
        targetsCauses: ['bad_stepper_reel_assy'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'reel_rep_step_done',
          clueText: hiddenRootCauseId === 'bad_stepper_reel_assy' ? 'Installed fresh stepper/reel assembly.' : 'Swapped reel assembly unnecessarily.',
          eliminatesCauses: ['bad_stepper_reel_assy'],
          repairsCauseIds: ['bad_stepper_reel_assy'],
        }),
      },
      {
        id: 'reel_rep_harness',
        label: 'Replace Upstream Driver / PSU',
        stage: 'repair',
        durationSec: 5,
        riskTier: 'high',
        breakageBaseChance: 0.26,
        requiredPart: 'POWER_SUPPLY',
        targetsCauses: ['upstream_harness_board'],
        resolve: ({ hiddenRootCauseId }) => ({
          clueTag: 'reel_rep_drv_done',
          clueText: hiddenRootCauseId === 'upstream_harness_board' ? 'Replaced upstream driver power board.' : 'Swapped PSU unnecessarily.',
          eliminatesCauses: ['upstream_harness_board'],
          repairsCauseIds: ['upstream_harness_board'],
        }),
      },
      {
        id: 'reel_ver_spins',
        label: '5-Spin Reel Index Verify',
        stage: 'verify',
        durationSec: 3,
        riskTier: 'low',
        breakageBaseChance: 0,
        isSoak: true,
        resolve: () => ({ clueTag: 'reel_verified', clueText: 'All reels home accurately across 5 test spins.', eliminatesCauses: [], marksSoaked: true }),
      },
    ],
  },
  {
    symptomId: 'DECK_OR_HOST_DISABLED',
    displayTitle: 'Dead Deck / Host Disabled',
    symptomText: 'Spin button unresponsive or cabinet displays "Disabled by Host".',
    cabinetTypes: ['reel', 'video', 'poker'],
    rootCauses: [
      { id: 'button_cap_disengaged', label: 'Button Cap Disengaged (Lit, No Click)', mappedFaultId: 'BUTTON_STUCK', isZeroCostFix: true },
      { id: 'burned_bulb', label: 'Burned Bulb (Clicks, Dark)', mappedFaultId: 'BUTTON_STUCK', isZeroCostFix: true },
      { id: 'loose_backplane_cable', label: 'Loose Backplane / Panel Cable', mappedFaultId: 'BUTTON_STUCK', isZeroCostFix: true },
      { id: 'sas_smib_host_disabled', label: 'SAS / SMIB Host-Disabled', mappedFaultId: 'DOOR_OPEN_TILT', isZeroCostFix: true },
    ],
    actions: [
      {
        id: 'deck_triage_feel',
        label: 'Test Button Click & Illumination',
        stage: 'triage',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'button_cap_disengaged') {
            return { clueTag: 'deck_no_click', clueText: 'Button lit bright but zero tactile click — cap popped off switch.', eliminatesCauses: elim(DECK_ALL, ['button_cap_disengaged']), confirmsCause: 'button_cap_disengaged' };
          }
          if (hiddenRootCauseId === 'burned_bulb') {
            return { clueTag: 'deck_dark_click', clueText: 'Crisp tactile click, completely dark — burned bulb.', eliminatesCauses: elim(DECK_ALL, ['burned_bulb']), confirmsCause: 'burned_bulb' };
          }
          return { clueTag: 'deck_mech_ok', clueText: 'Cap clicks and illuminates normally — check backplane or SAS/SMIB.', eliminatesCauses: ['button_cap_disengaged', 'burned_bulb'] };
        },
      },
      {
        id: 'deck_iso_sas',
        label: 'Check SAS / SMIB Host Poll LED',
        stage: 'isolate',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'sas_smib_host_disabled') {
            return { clueTag: 'deck_sas_lock', clueText: 'SMIB poll LED solid red — SAS host-disable flag active!', eliminatesCauses: elim(DECK_ALL, ['sas_smib_host_disabled']), confirmsCause: 'sas_smib_host_disabled' };
          }
          return { clueTag: 'deck_sas_ok', clueText: 'SAS/SMIB polling green with no host lock.', eliminatesCauses: ['sas_smib_host_disabled'] };
        },
      },
      {
        id: 'deck_iso_backplane',
        label: 'Inspect Under-Deck Backplane Cable',
        stage: 'isolate',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        resolve: ({ hiddenRootCauseId }) => {
          if (hiddenRootCauseId === 'loose_backplane_cable') {
            return { clueTag: 'deck_bp_loose', clueText: 'Player panel ribbon cable half-unplugged.', eliminatesCauses: elim(DECK_ALL, ['loose_backplane_cable']), confirmsCause: 'loose_backplane_cable' };
          }
          return { clueTag: 'deck_bp_ok', clueText: 'Backplane cable locked tight.', eliminatesCauses: ['loose_backplane_cable'] };
        },
      },
      {
        id: 'deck_rep_zero',
        label: 'Fix Cap/Bulb, Reseat Cable or Unlock Host ($0)',
        stage: 'repair',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0.02,
        targetsCauses: [...DECK_ALL],
        resolve: () => ({
          clueTag: 'deck_rep_done',
          clueText: 'Restored button deck / cleared SAS host lock.',
          eliminatesCauses: [...DECK_ALL],
          repairsCauseIds: [...DECK_ALL],
        }),
      },
      {
        id: 'deck_ver_test',
        label: 'Switch Test & Test Spin',
        stage: 'verify',
        durationSec: 2,
        riskTier: 'low',
        breakageBaseChance: 0,
        isSoak: true,
        resolve: () => ({ clueTag: 'deck_verified', clueText: 'Buttons register cleanly and host poll green.', eliminatesCauses: [], marksSoaked: true }),
      },
    ],
  },
];
