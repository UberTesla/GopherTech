import type { FaultDef, FaultId } from './types';

export const FAULT_TIMING_CONFIG = {
  statDivisor: 200,
  minStat: 0,
  maxStat: 100,
  normalRebootSec: 4,
  extendedRebootSec: 8,
  extendedRebootFaultIds: ['PSU_FAULT', 'RAM_CLEAR_TILT'] as readonly FaultId[],
} as const;

export const FAULT_CATALOG: readonly FaultDef[] = [
  { id: 'TITO_PAPER_OUT', severity: 3, baseDiagSec: 2, baseRepairSec: 5, requiredPart: 'PRINTER_PAPER', weight: 25, initialRole: 'attendant' },
  { id: 'TITO_JAM', severity: 2, baseDiagSec: 4, baseRepairSec: 8, requiredPart: null, weight: 15, initialRole: 'attendant' },
  { id: 'BILL_VAL_JAM', severity: 2, baseDiagSec: 5, baseRepairSec: 10, requiredPart: null, weight: 20, initialRole: 'attendant' },
  { id: 'BILL_VAL_FAIL', severity: 1, baseDiagSec: 8, baseRepairSec: 12, requiredPart: 'BILL_VALIDATOR', weight: 5, initialRole: 'lead_tech' },
  { id: 'DOOR_OPEN_TILT', severity: 2, baseDiagSec: 3, baseRepairSec: 6, requiredPart: null, weight: 12, initialRole: 'green_tech' },
  { id: 'BUTTON_STUCK', severity: 2, baseDiagSec: 4, baseRepairSec: 9, requiredPart: 'BUTTON_PACK', weight: 8, initialRole: 'green_tech' },
  { id: 'TOUCH_DRIFT', severity: 3, baseDiagSec: 5, baseRepairSec: 7, requiredPart: null, weight: 7, initialRole: 'green_tech' },
  { id: 'TOUCH_DEAD', severity: 1, baseDiagSec: 7, baseRepairSec: 14, requiredPart: 'TOUCHSCREEN', weight: 3, initialRole: 'lead_tech' },
  { id: 'PSU_FAULT', severity: 1, baseDiagSec: 10, baseRepairSec: 18, requiredPart: 'POWER_SUPPLY', weight: 3, initialRole: 'lead_tech' },
  { id: 'RAM_CLEAR_TILT', severity: 1, baseDiagSec: 12, baseRepairSec: 20, requiredPart: null, weight: 2, initialRole: 'lead_tech', requiresGamingBoard: true },
];

export const FAULTS_BY_ID: Readonly<Record<FaultId, FaultDef>> = FAULT_CATALOG.reduce(
  (acc, fault) => {
    acc[fault.id] = fault;
    return acc;
  },
  {} as Record<FaultId, FaultDef>,
);

function clampStat(value: number): number {
  if (value < FAULT_TIMING_CONFIG.minStat) {
    return FAULT_TIMING_CONFIG.minStat;
  }
  if (value > FAULT_TIMING_CONFIG.maxStat) {
    return FAULT_TIMING_CONFIG.maxStat;
  }
  return value;
}

export function pickWeightedFault(rng: () => number = Math.random): FaultDef {
  const totalWeight = FAULT_CATALOG.reduce((sum, fault) => sum + fault.weight, 0);
  const raw = rng();
  const lastFault = FAULT_CATALOG[FAULT_CATALOG.length - 1];

  if (raw >= 1) {
    return lastFault;
  }

  const normalized = raw < 0 ? 0 : raw;
  let threshold = normalized * totalWeight;

  for (const fault of FAULT_CATALOG) {
    if (threshold < fault.weight) {
      return fault;
    }
    threshold -= fault.weight;
  }

  return lastFault;
}

export function getEffectiveDiagTime(fault: FaultDef, techSkill: number): number {
  return fault.baseDiagSec * (1 - clampStat(techSkill) / FAULT_TIMING_CONFIG.statDivisor);
}

export function getEffectiveRepairTime(fault: FaultDef, techSpeed: number): number {
  return fault.baseRepairSec * (1 - clampStat(techSpeed) / FAULT_TIMING_CONFIG.statDivisor);
}

export function getRebootTime(fault: FaultDef): number {
  return FAULT_TIMING_CONFIG.extendedRebootFaultIds.includes(fault.id)
    ? FAULT_TIMING_CONFIG.extendedRebootSec
    : FAULT_TIMING_CONFIG.normalRebootSec;
}
