import type { CabinetType, DeepFaultId, DiagnosticActionSeverity, DiagnosticStage, FaultId, PartType } from './types';

export interface DeepRootCauseDef {
  readonly id: string;
  readonly label: string;
  readonly mappedFaultId: FaultId;
  readonly isZeroCostFix: boolean;
  readonly requiredPart?: PartType;
  readonly requiresGamingSeal?: boolean;
  readonly triggersCoinTest?: boolean;
  readonly intermittent?: boolean;
  readonly disputedJackpot?: boolean;
}

export interface DeepActionResolveContext {
  readonly hiddenRootCauseId: string;
  readonly intermittent: boolean;
  readonly disputedJackpot: boolean;
  readonly gamingClearedDispute: boolean;
  readonly remainingSuspectIds: readonly string[];
  readonly clues: readonly string[];
}

export interface DeepActionResolution {
  readonly clueText: string;
  readonly clueTag: string;
  readonly eliminatesCauses: readonly string[];
  readonly confirmsCause?: string;
  readonly falseNegativeOnIntermittent?: boolean;
  readonly repairsCauseIds?: readonly string[];
  readonly marksSoaked?: boolean;
  readonly holdsForGaming?: boolean;
}

export interface DeepSecondaryDamageRisk {
  readonly chance: number;
  readonly note: string;
  readonly cost: number;
  readonly downtimeSec: number;
}

export interface DeepDiagnosticActionDef {
  readonly id: string;
  readonly label: string;
  readonly stage: DiagnosticStage;
  readonly durationSec: number;
  readonly requiresClues?: readonly string[];
  readonly riskTier: DiagnosticActionSeverity;
  readonly breakageBaseChance: number;
  readonly secondaryDamageRisk?: DeepSecondaryDamageRisk;
  readonly requiredPart?: PartType;
  readonly requiresGamingSeal?: boolean;
  readonly isResetKey?: boolean;
  readonly isSoak?: boolean;
  readonly targetsCauses?: readonly string[];
  readonly resolve: (ctx: DeepActionResolveContext) => DeepActionResolution;
}

export interface DeepFaultClusterDef {
  readonly symptomId: DeepFaultId;
  readonly displayTitle: string;
  readonly symptomText: string;
  readonly cabinetTypes: readonly CabinetType[];
  readonly rootCauses: readonly DeepRootCauseDef[];
  readonly actions: readonly DeepDiagnosticActionDef[];
}
