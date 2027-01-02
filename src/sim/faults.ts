import type { FaultDef, FaultId, SlotTech, StaffRole } from './types';

export const FAULT_TIMING_CONFIG = {
  statDivisor: 200,
  minStat: 0,
  maxStat: 100,
  masteryThreshold: 100,
  normalRebootSec: 4,
  extendedRebootSec: 8,
  extendedRebootFaultIds: ['PSU_FAULT', 'RAM_CLEAR_TILT'] as readonly FaultId[],
} as const;

export const FAULT_CATALOG: readonly FaultDef[] = [
  { id: 'TITO_PAPER_OUT', severity: 3, baseDiagSec: 2, baseRepairSec: 7, requiredPart: 'PRINTER_PAPER', weight: 25, initialRole: 'attendant', diagnosticSteps: ['Open printer bezel', 'Check paper sensor flag', 'Confirm stock empty'] },
  { id: 'TITO_JAM', severity: 2, baseDiagSec: 4, baseRepairSec: 11, requiredPart: null, weight: 15, initialRole: 'attendant', diagnosticSteps: ['Open printer chute', 'Clear jammed ticket path', 'Run feed test'] },
  { id: 'BILL_VAL_JAM', severity: 2, baseDiagSec: 5, baseRepairSec: 14, requiredPart: null, weight: 20, initialRole: 'attendant', diagnosticSteps: ['Pull cash box', 'Inspect transport rollers', 'Clear wedged bill'] },
  { id: 'BILL_VAL_FAIL', severity: 1, baseDiagSec: 8, baseRepairSec: 18, requiredPart: 'BILL_VALIDATOR', weight: 5, initialRole: 'lead_tech', diagnosticSteps: ['Check acceptor status LED', 'Reseat validator harness', 'Confirm head fault'] },
  { id: 'DOOR_OPEN_TILT', severity: 2, baseDiagSec: 3, baseRepairSec: 9, requiredPart: null, weight: 12, initialRole: 'green_tech', diagnosticSteps: ['Inspect main door optics', 'Check belly latch switch', 'Verify tilt clears'] },
  { id: 'BUTTON_STUCK', severity: 2, baseDiagSec: 4, baseRepairSec: 13, requiredPart: 'BUTTON_PACK', weight: 8, initialRole: 'green_tech', diagnosticSteps: ['Test play deck inputs', 'Check microswitch return', 'Isolate stuck deck switch'] },
  { id: 'TOUCH_DRIFT', severity: 3, baseDiagSec: 5, baseRepairSec: 10, requiredPart: null, weight: 7, initialRole: 'green_tech', diagnosticSteps: ['Run 4-point touch test', 'Check bezel pinch points', 'Confirm calibration offset'] },
  { id: 'TOUCH_DEAD', severity: 1, baseDiagSec: 7, baseRepairSec: 21, requiredPart: 'TOUCHSCREEN', weight: 3, initialRole: 'lead_tech', diagnosticSteps: ['Check touch controller LED', 'Reseat USB/serial cable', 'Confirm dead digitizer'] },
  { id: 'PSU_FAULT', severity: 1, baseDiagSec: 10, baseRepairSec: 26, requiredPart: 'POWER_SUPPLY', weight: 3, initialRole: 'lead_tech', diagnosticSteps: ['Measure +12V / +24V rails', 'Check breaker & AC inlet', 'Confirm PSU rail drop'] },
  { id: 'RAM_CLEAR_TILT', severity: 1, baseDiagSec: 12, baseRepairSec: 30, requiredPart: null, weight: 2, initialRole: 'lead_tech', requiresGamingBoard: true, diagnosticSteps: ['Read NVRAM CRC error code', 'Verify battery voltage', 'Log Gaming Board seal request'] },
  { id: 'CASHBOX_FULL', severity: 2, baseDiagSec: 3, baseRepairSec: 12, requiredPart: null, weight: 0, initialRole: 'green_tech', coordinationRoles: ['security', 'surveillance', 'cage', 'tech'], diagnosticSteps: ['Verify stacker full sensor', 'Confirm drop team clearance', 'Swap cashbox cassette and re-latch'] },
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
  const weighted = FAULT_CATALOG.filter((fault) => fault.weight > 0);
  const totalWeight = weighted.reduce((sum, fault) => sum + fault.weight, 0);
  const raw = rng();
  const lastFault = weighted[weighted.length - 1];

  if (raw >= 1) {
    return lastFault;
  }

  const normalized = raw < 0 ? 0 : raw;
  let threshold = normalized * totalWeight;

  for (const fault of weighted) {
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

export function isFaultMastered(
  tech: Pick<SlotTech, 'role' | 'knownFaults'>,
  faultId: FaultId,
): boolean {
  if (tech.role === 'lead_tech' || tech.role === 'bench_tech') return true;
  return (tech.knownFaults[faultId] ?? 0) >= FAULT_TIMING_CONFIG.masteryThreshold;
}

const ATTENDANT_FAULTS: readonly FaultDef[] = FAULT_CATALOG.filter(
  (f) => f.initialRole === 'attendant',
);

export function getRelevantFaultsForRole(role: StaffRole): readonly FaultDef[] {
  if (role === 'attendant') return ATTENDANT_FAULTS;
  if (role === 'cage_cashier' || role === 'cocktail_server' || role === 'club_host') return [];
  return FAULT_CATALOG;
}
