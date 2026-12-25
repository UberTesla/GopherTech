import type { CabinetType, DeepFaultId, FaultId } from './types';
import { DEEP_CATALOG_GROUP_A } from './faultCatalogGroupsA';
import { DEEP_CATALOG_GROUP_B } from './faultCatalogGroupsB';
import type { DeepFaultClusterDef, DeepRootCauseDef } from './faultCatalogTypes';

export type {
  DeepActionResolveContext,
  DeepActionResolution,
  DeepDiagnosticActionDef,
  DeepFaultClusterDef,
  DeepRootCauseDef,
  DeepSecondaryDamageRisk,
} from './faultCatalogTypes';

export const DEEP_FAULT_IDS: readonly DeepFaultId[] = [
  'TOUCH_FAULT',
  'BV_FAULT',
  'PRINTER_FAULT',
  'VIDEO_BLANK',
  'BUS_LINK_DOWN',
  'PHANTOM_DOOR_OPEN',
  'BOOT_NVRAM_FAULT',
  'REEL_TILT_DEEP',
  'DECK_OR_HOST_DISABLED',
];

const ALL_CLUSTERS: readonly DeepFaultClusterDef[] = [
  ...DEEP_CATALOG_GROUP_A,
  ...DEEP_CATALOG_GROUP_B,
];

export const DEEP_FAULT_CATALOG: Readonly<Record<DeepFaultId, DeepFaultClusterDef>> =
  ALL_CLUSTERS.reduce(
    (acc, cluster) => {
      acc[cluster.symptomId] = cluster;
      return acc;
    },
    {} as Record<DeepFaultId, DeepFaultClusterDef>,
  );

const ROUTINE_SIMPLE_FAULTS: readonly FaultId[] = [
  'TITO_PAPER_OUT',
  'TITO_JAM',
  'BILL_VAL_JAM',
];

export function isRoutineSimpleFault(faultId: FaultId): boolean {
  return ROUTINE_SIMPLE_FAULTS.includes(faultId);
}

export function getDeepFaultCluster(symptomId: DeepFaultId): DeepFaultClusterDef {
  return DEEP_FAULT_CATALOG[symptomId];
}

export function getDeepRootCause(
  symptomId: DeepFaultId,
  rootCauseId: string,
): DeepRootCauseDef | undefined {
  return DEEP_FAULT_CATALOG[symptomId].rootCauses.find((r) => r.id === rootCauseId);
}

export function getCompatibleDeepFaultIds(cabinetType: CabinetType): DeepFaultId[] {
  return DEEP_FAULT_IDS.filter((id) =>
    DEEP_FAULT_CATALOG[id].cabinetTypes.includes(cabinetType),
  );
}

export function pickDeepRootCause(
  symptomId: DeepFaultId,
  rng: () => number = Math.random,
  forcedRootCauseId?: string,
): DeepRootCauseDef {
  const cluster = DEEP_FAULT_CATALOG[symptomId];
  if (forcedRootCauseId) {
    const found = cluster.rootCauses.find((r) => r.id === forcedRootCauseId);
    if (found) return found;
  }
  const idx = Math.min(
    cluster.rootCauses.length - 1,
    Math.floor(Math.max(0, rng()) * cluster.rootCauses.length),
  );
  return cluster.rootCauses[idx];
}

export function getRelevantDeepActionIdsForSuspect(
  symptomId: DeepFaultId,
  suspectId: string,
): string[] {
  const cluster = DEEP_FAULT_CATALOG[symptomId];
  const ids: string[] = [];
  for (const action of cluster.actions) {
    if (action.stage === 'triage' || action.stage === 'isolate') {
      const dummy = action.resolve({
        hiddenRootCauseId: suspectId,
        intermittent: false,
        disputedJackpot: false,
        gamingClearedDispute: false,
        remainingSuspectIds: cluster.rootCauses.map((r) => r.id),
        clues: [],
      });
      if (dummy.confirmsCause === suspectId || dummy.eliminatesCauses.length > 0) {
        ids.push(action.id);
      }
    } else if (action.targetsCauses?.includes(suspectId)) {
      ids.push(action.id);
    }
  }
  return ids;
}
