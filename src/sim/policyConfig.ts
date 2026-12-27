import type {
  AutoCompOnKickMode,
  AutoRestockMode,
  FloorPolicies,
  GamingMoodTier,
  PolicyKey,
  PrioritySlotCapMode,
  SimState,
} from './types';
import { isTechOnDuty } from './shiftConfig';

export const POLICY_KEYS: readonly PolicyKey[] = [
  'gamingPriority',
  'strictCoinTest',
  'zeroToleranceMeal',
  'payForSkills',
  'autoCompOnKick',
  'autoPitchPlayersClub',
  'autoRestockMode',
  'batchCoinTest',
  'autoBatchGaming',
  'autoInternalAudit',
  'diagnosticFirst',
  'highLimitPriority',
  'prioritySlotCap',
  'autoPairTrainees',
  'preferGracefulOos',
];

export const DEFAULT_FLOOR_POLICIES: Readonly<FloorPolicies> = {
  gamingPriority: false,
  strictCoinTest: false,
  zeroToleranceMeal: false,
  payForSkills: false,
  autoCompOnKick: 'off',
  autoPitchPlayersClub: false,
  autoRestockMode: 'off',
  batchCoinTest: false,
  autoBatchGaming: false,
  autoInternalAudit: false,
  diagnosticFirst: false,
  highLimitPriority: false,
  prioritySlotCap: 'base',
  autoPairTrainees: false,
  preferGracefulOos: true,
};

export const POLICY_TUNING = {
  tech2Capacity: 1,
  leadCapacity: 2,
  benchCapacity: 2,
  autoCompCashFloor: 150,
  autoPitchMinHappiness: 65,
  autoPitchCooldownSec: 90,
  recentPositiveEventWindowSec: 45,
  diagnosticFirstDiagMult: 1.2,
  diagnosticFirstBreakMult: 0.45,
  autoBatchGamingAlertThreshold: 2,
  costs: {
    gamingPriority: 1,
    strictCoinTest: 1,
    zeroToleranceMeal: 2,
    payForSkills: 1,
    autoCompOnKick: { off: 0, vip: 1, all: 2 } as Readonly<Record<AutoCompOnKickMode, number>>,
    autoPitchPlayersClub: 1,
    autoRestockMode: { off: 0, standard: 1, rush_critical: 2 } as Readonly<Record<AutoRestockMode, number>>,
    batchCoinTest: 1,
    autoBatchGaming: 1,
    autoInternalAudit: 2,
    diagnosticFirst: 1,
    highLimitPriority: 1,
    prioritySlotCap: { base: 0, expanded: 1, full: 2 } as Readonly<Record<PrioritySlotCapMode, number>>,
    autoPairTrainees: 1,
    preferGracefulOos: 0,
  },
  prioritySlots: { base: 3, expanded: 4, full: 6 } as Readonly<Record<PrioritySlotCapMode, number>>,
} as const;

export const GAMING_MOOD_TUNING = {
  defaultMood: 75,
  minMood: 0,
  maxMood: 100,
  cooperativeThreshold: 70,
  neutralThreshold: 40,
  calmTargetMood: 80,
  calmDriftPerSec: 0.08,
  rapidCallCooldownSec: 90,
  spamPenalty: 12,
  graceTimerBaseSec: 20,
  graceTimerAnnoyedSec: 12,
  unescortedMoodDrop: 10,
  violationMoodDrop: {
    minor: 6,
    moderate: 14,
    major: 22,
  },
  batchBonusPerExtraCab: 8,
  cleanVisitBonus: 5,
  earlyDismissMoodBonus: 8,
  annoyedFineMultMid: 1.5,
  annoyedFineMultHigh: 2.0,
  surpriseAuditCheckIntervalSec: 45,
  surpriseAuditBaseChance: 0.03,
  surpriseAuditAnnoyedChance: 0.16,
  surpriseAuditDurationSec: 30,
  fines: {
    minor: { cash: 350, rep: 2 },
    moderate: { cash: 1500, rep: 8 },
    major: { cash: 5000, rep: 18 },
  },
} as const;

export const AUDIT_TUNING = {
  durationSec: 18,
  cleanAuditMoodBonus: 6,
  staminaCost: 8,
} as const;

export interface PolicyBandwidthSnapshot {
  readonly capacity: number;
  readonly used: number;
  readonly activeCost: number;
  readonly overBandwidth: boolean;
  readonly configured: FloorPolicies;
  readonly effective: FloorPolicies;
  readonly pausedPolicies: readonly PolicyKey[];
}

export function getConfiguredPolicies(
  state: Pick<SimState, 'policies' | 'autoRestockEnabled'>,
): FloorPolicies {
  const stored = state.policies;
  return {
    gamingPriority: Boolean(stored?.gamingPriority ?? DEFAULT_FLOOR_POLICIES.gamingPriority),
    strictCoinTest: Boolean(stored?.strictCoinTest ?? DEFAULT_FLOOR_POLICIES.strictCoinTest),
    zeroToleranceMeal: Boolean(stored?.zeroToleranceMeal ?? DEFAULT_FLOOR_POLICIES.zeroToleranceMeal),
    payForSkills: Boolean(stored?.payForSkills ?? DEFAULT_FLOOR_POLICIES.payForSkills),
    autoCompOnKick: stored?.autoCompOnKick ?? DEFAULT_FLOOR_POLICIES.autoCompOnKick,
    autoPitchPlayersClub: Boolean(
      stored?.autoPitchPlayersClub ?? DEFAULT_FLOOR_POLICIES.autoPitchPlayersClub,
    ),
    autoRestockMode: stored?.autoRestockMode ?? DEFAULT_FLOOR_POLICIES.autoRestockMode,
    batchCoinTest: Boolean(stored?.batchCoinTest ?? DEFAULT_FLOOR_POLICIES.batchCoinTest),
    autoBatchGaming: Boolean(stored?.autoBatchGaming ?? DEFAULT_FLOOR_POLICIES.autoBatchGaming),
    autoInternalAudit: Boolean(stored?.autoInternalAudit ?? DEFAULT_FLOOR_POLICIES.autoInternalAudit),
    diagnosticFirst: Boolean(stored?.diagnosticFirst ?? DEFAULT_FLOOR_POLICIES.diagnosticFirst),
    highLimitPriority: Boolean(stored?.highLimitPriority ?? DEFAULT_FLOOR_POLICIES.highLimitPriority),
    prioritySlotCap: stored?.prioritySlotCap ?? DEFAULT_FLOOR_POLICIES.prioritySlotCap,
    autoPairTrainees: Boolean(stored?.autoPairTrainees ?? DEFAULT_FLOOR_POLICIES.autoPairTrainees),
    preferGracefulOos: Boolean(
      stored?.preferGracefulOos ?? DEFAULT_FLOOR_POLICIES.preferGracefulOos,
    ),
  };
}

export function getSinglePolicyCost(policies: FloorPolicies, key: PolicyKey): number {
  switch (key) {
    case 'gamingPriority':
      return policies.gamingPriority ? POLICY_TUNING.costs.gamingPriority : 0;
    case 'strictCoinTest':
      return policies.strictCoinTest ? POLICY_TUNING.costs.strictCoinTest : 0;
    case 'zeroToleranceMeal':
      return policies.zeroToleranceMeal ? POLICY_TUNING.costs.zeroToleranceMeal : 0;
    case 'payForSkills':
      return policies.payForSkills ? POLICY_TUNING.costs.payForSkills : 0;
    case 'autoCompOnKick':
      return POLICY_TUNING.costs.autoCompOnKick[policies.autoCompOnKick];
    case 'autoPitchPlayersClub':
      return policies.autoPitchPlayersClub ? POLICY_TUNING.costs.autoPitchPlayersClub : 0;
    case 'autoRestockMode':
      return POLICY_TUNING.costs.autoRestockMode[policies.autoRestockMode];
    case 'batchCoinTest':
      return policies.batchCoinTest ? POLICY_TUNING.costs.batchCoinTest : 0;
    case 'autoBatchGaming':
      return policies.autoBatchGaming ? POLICY_TUNING.costs.autoBatchGaming : 0;
    case 'autoInternalAudit':
      return policies.autoInternalAudit ? POLICY_TUNING.costs.autoInternalAudit : 0;
    case 'diagnosticFirst':
      return policies.diagnosticFirst ? POLICY_TUNING.costs.diagnosticFirst : 0;
    case 'highLimitPriority':
      return policies.highLimitPriority ? POLICY_TUNING.costs.highLimitPriority : 0;
    case 'prioritySlotCap':
      return POLICY_TUNING.costs.prioritySlotCap[policies.prioritySlotCap];
    case 'autoPairTrainees':
      return policies.autoPairTrainees ? POLICY_TUNING.costs.autoPairTrainees : 0;
    case 'preferGracefulOos':
      return 0;
  }
}

export function getPolicyCapacity(state: Pick<SimState, 'techs' | 'shiftState'>): number {
  let capacity = 0;
  for (const tech of state.techs) {
    if (!isTechOnDuty(state, tech)) continue;
    if (tech.role === 'lead_tech') {
      capacity += POLICY_TUNING.leadCapacity;
    } else if (tech.role === 'bench_tech') {
      capacity += POLICY_TUNING.benchCapacity;
    } else if (tech.role === 'green_tech' && tech.techTier === 'II') {
      capacity += POLICY_TUNING.tech2Capacity;
    }
  }
  return capacity;
}

function resetPolicyValue(policies: FloorPolicies, key: PolicyKey): void {
  if (key === 'autoCompOnKick') {
    policies.autoCompOnKick = 'off';
  } else if (key === 'autoRestockMode') {
    policies.autoRestockMode = 'off';
  } else if (key === 'prioritySlotCap') {
    policies.prioritySlotCap = 'base';
  } else {
    policies[key] = false;
  }
}

export function getPolicyBandwidthSnapshot(
  state: Pick<SimState, 'techs' | 'policies' | 'autoRestockEnabled' | 'shiftState'>,
): PolicyBandwidthSnapshot {
  const configured = getConfiguredPolicies(state);
  const effective: FloorPolicies = { ...configured };
  const capacity = getPolicyCapacity(state);
  let used = 0;
  let activeCost = 0;
  let remaining = capacity;
  const pausedPolicies: PolicyKey[] = [];

  for (const key of POLICY_KEYS) {
    const cost = getSinglePolicyCost(configured, key);
    if (cost <= 0) continue;
    used += cost;
    if (cost <= remaining) {
      remaining -= cost;
      activeCost += cost;
    } else {
      pausedPolicies.push(key);
      resetPolicyValue(effective, key);
    }
  }

  return {
    capacity,
    used,
    activeCost,
    overBandwidth: used > capacity,
    configured,
    effective,
    pausedPolicies,
  };
}

export function isPolicyEffective(
  state: Pick<SimState, 'techs' | 'policies' | 'autoRestockEnabled' | 'shiftState'>,
  key:
    | 'gamingPriority'
    | 'strictCoinTest'
    | 'zeroToleranceMeal'
    | 'payForSkills'
    | 'autoPitchPlayersClub'
    | 'batchCoinTest'
    | 'autoBatchGaming'
    | 'autoInternalAudit'
    | 'diagnosticFirst'
    | 'highLimitPriority'
    | 'autoPairTrainees'
    | 'preferGracefulOos',
): boolean {
  return Boolean(getPolicyBandwidthSnapshot(state).effective[key]);
}

export function getEffectiveAutoCompMode(
  state: Pick<SimState, 'techs' | 'policies' | 'autoRestockEnabled' | 'shiftState'>,
): AutoCompOnKickMode {
  return getPolicyBandwidthSnapshot(state).effective.autoCompOnKick;
}

export function getEffectiveAutoRestockMode(
  state: Pick<SimState, 'techs' | 'policies' | 'autoRestockEnabled' | 'shiftState'>,
): AutoRestockMode {
  const snapshot = getPolicyBandwidthSnapshot(state);
  if (snapshot.configured.autoRestockMode !== 'off') {
    return snapshot.effective.autoRestockMode;
  }
  return state.autoRestockEnabled ? 'standard' : 'off';
}

export function getEffectivePrioritySlotCap(
  state: Pick<SimState, 'techs' | 'policies' | 'autoRestockEnabled' | 'shiftState'>,
): PrioritySlotCapMode {
  return getPolicyBandwidthSnapshot(state).effective.prioritySlotCap;
}

export function getMaxPrioritySlots(
  state: Pick<SimState, 'techs' | 'policies' | 'autoRestockEnabled' | 'shiftState'>,
): number {
  const mode = getEffectivePrioritySlotCap(state);
  return POLICY_TUNING.prioritySlots[mode];
}

export function clampGamingMood(value: number): number {
  if (!Number.isFinite(value)) return GAMING_MOOD_TUNING.defaultMood;
  return Math.max(GAMING_MOOD_TUNING.minMood, Math.min(GAMING_MOOD_TUNING.maxMood, value));
}

export function getGamingMood(state: Pick<SimState, 'gamingMood'>): number {
  return clampGamingMood(state.gamingMood ?? GAMING_MOOD_TUNING.defaultMood);
}

export function getGamingMoodTier(mood: number): GamingMoodTier {
  const clamped = clampGamingMood(mood);
  if (clamped >= GAMING_MOOD_TUNING.cooperativeThreshold) return 'cooperative';
  if (clamped >= GAMING_MOOD_TUNING.neutralThreshold) return 'cautious';
  return 'annoyed';
}

export function getGamingFineMultiplier(state: Pick<SimState, 'gamingMood'>): number {
  const mood = getGamingMood(state);
  if (mood < 20) return GAMING_MOOD_TUNING.annoyedFineMultHigh;
  if (mood < GAMING_MOOD_TUNING.neutralThreshold) return GAMING_MOOD_TUNING.annoyedFineMultMid;
  return 1.0;
}

export function countWaitingForGaming(state: Pick<SimState, 'machines'>): number {
  let count = 0;
  for (const m of state.machines) {
    if (
      m.state === 'AWAITING_INSPECTOR' ||
      (m.state === 'OUT_OF_SERVICE' && (m.oosReason === 'AWAITING_BOARD' || m.oosReason === 'gaming')) ||
      Boolean(m.denomGamingSealRequired)
    ) {
      count += 1;
    }
  }
  return count;
}
