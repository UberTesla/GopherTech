import type { SimState, SlotTech, StaffRoleBadge, TechTier } from './types';
import { appendTechLog } from './activityLog';
import { appendStaffLog } from './staffLog';
import { FAULT_CATALOG, FAULT_TIMING_CONFIG } from './faults';
import { emitFloorEvent } from './floorActions';
import { getStaffInitials } from './meal';
import { isConsumablePart } from './parts';
import { ROLE_DEFAULTS, clampStat } from './techHelpers';

export const PROMOTION_TUNING = {
  attendantCallsForTech0: 3,
  tech0MasteredForTech1: 2,
  tech1MasteredForTech2: 5,
  tech1MaxBreakagesForTech2: 2,
  tech2MasteredForLead: 7,
  tech2HardwareMasteredForBench: 3,
  loyaltyWageDiscount: 0.85,
  tierWages: {
    '0': 24,
    I: 30,
    II: 38,
  } as Readonly<Record<TechTier, number>>,
  tierBreakMultipliers: {
    '0': 1.0,
    I: 0.35,
    II: 0.1,
  } as Readonly<Record<TechTier, number>>,
  tierSkillStep: { I: 14, II: 14, lead: 16, bench: 14 },
  tierSpeedStep: { I: 8, II: 6, lead: 6, bench: 4 },
} as const;

export const STAFF_FIRST_NAMES: readonly string[] = [
  'Casey', 'Riley', 'Jordan', 'Taylor', 'Quinn', 'Sam', 'Drew', 'Jamie', 'Devon', 'Avery',
];

export const STAFF_LAST_NAMES: readonly string[] = [
  'Patel', 'Brooks', 'Chen', 'Kim', 'Rivera', 'Hayes', 'Foster', 'Grant', 'Diaz', 'cole', 'Bennett', 'Price',
  'Ward', 'Sato', 'Keller', 'Ortiz',
].map((n) => n[0].toUpperCase() + n.slice(1));

export function getTechTier(tech: Pick<SlotTech, 'role' | 'techTier'>): TechTier | undefined {
  if (tech.role !== 'green_tech') return undefined;
  return tech.techTier ?? '0';
}

export function getStaffFullName(tech: Pick<SlotTech, 'name' | 'firstName' | 'lastName'>): string {
  const first = tech.firstName?.trim() ?? '';
  const last = tech.lastName?.trim() ?? '';
  if (first.length > 0 && last.length > 0) return `${first} ${last}`;
  return tech.name;
}

export function getStaffRoleBadge(tech: Pick<SlotTech, 'role' | 'techTier'>): StaffRoleBadge {
  if (tech.role === 'attendant') return 'ATT';
  if (tech.role === 'lead_tech') return 'LEAD';
  if (tech.role === 'bench_tech') return 'BENCH';
  if (tech.role === 'cage_cashier') return 'CAGE';
  if (tech.role === 'cocktail_server') return 'BAR';
  if (tech.role === 'club_host') return 'HOST';
  const tier = tech.techTier ?? '0';
  return tier === 'II' ? 'T2' : tier === 'I' ? 'T1' : 'T0';
}

export function getStaffRoleLabel(tech: Pick<SlotTech, 'role' | 'techTier'>): string {
  if (tech.role === 'attendant') return 'Slot Attendant';
  if (tech.role === 'lead_tech') return 'Lead Tech';
  if (tech.role === 'bench_tech') return 'Bench Tech';
  if (tech.role === 'cage_cashier') return 'Cage Cashier';
  if (tech.role === 'cocktail_server') return 'Cocktail Server';
  if (tech.role === 'club_host') return 'Players Club Host';
  const tier = tech.techTier ?? '0';
  return tier === 'II' ? 'Tech II' : tier === 'I' ? 'Tech I' : 'Tech 0';
}

export function countMasteredFaults(tech: Pick<SlotTech, 'knownFaults'>): number {
  let count = 0;
  for (const fault of FAULT_CATALOG) {
    if ((tech.knownFaults[fault.id] ?? 0) >= FAULT_TIMING_CONFIG.masteryThreshold) {
      count += 1;
    }
  }
  return count;
}

export function countMasteredHardwareFaults(tech: Pick<SlotTech, 'knownFaults'>): number {
  let count = 0;
  for (const fault of FAULT_CATALOG) {
    if (fault.requiredPart !== null && !isConsumablePart(fault.requiredPart)) {
      if ((tech.knownFaults[fault.id] ?? 0) >= FAULT_TIMING_CONFIG.masteryThreshold) {
        count += 1;
      }
    }
  }
  return count;
}

export function pickUniqueStaffName(
  existingTechs: readonly SlotTech[],
  preferredName?: string,
): { firstName: string; lastName: string; fullName: string } {
  const used = new Set(existingTechs.map((t) => getStaffInitials(t)));
  const cleaned = preferredName?.trim() ?? '';
  const words = cleaned.split(/\s+/).filter(Boolean);

  if (words.length >= 2) {
    const firstName = words[0];
    const lastName = words.slice(1).join(' ');
    const candidate = `${firstName[0]}${lastName[0]}`.toUpperCase();
    if (!used.has(candidate)) {
      return { firstName, lastName, fullName: `${firstName} ${lastName}` };
    }
    for (const altLast of STAFF_LAST_NAMES) {
      const altInit = `${firstName[0]}${altLast[0]}`.toUpperCase();
      if (!used.has(altInit)) {
        return { firstName, lastName: altLast, fullName: `${firstName} ${altLast}` };
      }
    }
    return { firstName, lastName, fullName: `${firstName} ${lastName}` };
  }

  const firstName = words[0] ?? STAFF_FIRST_NAMES[existingTechs.length % STAFF_FIRST_NAMES.length];
  for (let i = 0; i < STAFF_LAST_NAMES.length; i += 1) {
    const lastName = STAFF_LAST_NAMES[(existingTechs.length + i) % STAFF_LAST_NAMES.length];
    const init = `${firstName[0]}${lastName[0]}`.toUpperCase();
    if (!used.has(init)) {
      return { firstName, lastName, fullName: `${firstName} ${lastName}` };
    }
  }
  const fallbackLast = STAFF_LAST_NAMES[existingTechs.length % STAFF_LAST_NAMES.length];
  return { firstName, lastName: fallbackLast, fullName: `${firstName} ${fallbackLast}` };
}

export function ensureTechHierarchyFields(tech: SlotTech): SlotTech {
  let techTier = tech.techTier;
  if (tech.role === 'green_tech' && techTier === undefined) {
    const mastered = countMasteredFaults(tech);
    techTier =
      mastered >= PROMOTION_TUNING.tech1MasteredForTech2
        ? 'II'
        : mastered >= PROMOTION_TUNING.tech0MasteredForTech1
          ? 'I'
          : '0';
  }
  let firstName = tech.firstName;
  let lastName = tech.lastName;
  if (!firstName && !lastName && tech.name.includes(' ')) {
    const parts = tech.name.trim().split(/\s+/);
    if (parts.length >= 2) {
      firstName = parts[0];
      lastName = parts.slice(1).join(' ');
    }
  }
  let wagePerHour = tech.wagePerHour;
  if (tech.role === 'bench_tech') {
    const targetBenchWage = tech.promotedFromWithin
      ? Math.round(ROLE_DEFAULTS.bench_tech.wagePerHour * PROMOTION_TUNING.loyaltyWageDiscount)
      : ROLE_DEFAULTS.bench_tech.wagePerHour;
    if (!Number.isFinite(wagePerHour) || wagePerHour < targetBenchWage) {
      wagePerHour = targetBenchWage;
    }
  }
  return {
    ...tech,
    wagePerHour,
    ...(techTier !== undefined ? { techTier } : {}),
    ...(firstName !== undefined ? { firstName } : {}),
    ...(lastName !== undefined ? { lastName } : {}),
  };
}

export interface PromotionEligibility {
  readonly eligible: boolean;
  readonly currentBadge: StaffRoleBadge;
  readonly nextLabel: string | null;
  readonly requiresBranchChoice: boolean;
  readonly leadEligible: boolean;
  readonly benchEligible: boolean;
  readonly reason: string | null;
  readonly leadReason: string | null;
  readonly benchReason: string | null;
}

export function getPromotionEligibility(tech: SlotTech): PromotionEligibility {
  const currentBadge = getStaffRoleBadge(tech);
  if (
    tech.role === 'cage_cashier' ||
    tech.role === 'cocktail_server' ||
    tech.role === 'club_host'
  ) {
    return {
      eligible: false,
      currentBadge,
      nextLabel: null,
      requiresBranchChoice: false,
      leadEligible: false,
      benchEligible: false,
      reason: 'Support role (not on repair promotion ladder)',
      leadReason: null,
      benchReason: null,
    };
  }
  if ((tech.disciplineLevel ?? 0) >= 2 && tech.role !== 'lead_tech' && tech.role !== 'bench_tech') {
    const freezeMsg = 'Promotion frozen at Written Warning / PIP — clear discipline first';
    const isT2 = tech.role === 'green_tech' && (getTechTier(tech) ?? '0') === 'II';
    return {
      eligible: false,
      currentBadge,
      nextLabel: isT2 ? 'Lead / Bench' : tech.role === 'attendant' ? 'Tech 0' : getTechTier(tech) === 'I' ? 'Tech II' : 'Tech I',
      requiresBranchChoice: isT2,
      leadEligible: false,
      benchEligible: false,
      reason: freezeMsg,
      leadReason: isT2 ? freezeMsg : null,
      benchReason: isT2 ? freezeMsg : null,
    };
  }
  const mastered = countMasteredFaults(tech);
  const hwMastered = countMasteredHardwareFaults(tech);
  const calls = tech.serviceCallsCompleted ?? 0;
  const breaks = tech.partBreakCount ?? 0;

  if (tech.role === 'attendant') {
    const eligible = calls >= PROMOTION_TUNING.attendantCallsForTech0;
    const reason = eligible
      ? null
      : `Needs ${PROMOTION_TUNING.attendantCallsForTech0} completed service calls (${calls}/${PROMOTION_TUNING.attendantCallsForTech0})`;
    return {
      eligible,
      currentBadge,
      nextLabel: 'Tech 0',
      requiresBranchChoice: false,
      leadEligible: false,
      benchEligible: false,
      reason,
      leadReason: null,
      benchReason: null,
    };
  }

  if (tech.role === 'green_tech') {
    const tier = getTechTier(tech) ?? '0';
    if (tier === '0') {
      const eligible = mastered >= PROMOTION_TUNING.tech0MasteredForTech1;
      const reason = eligible
        ? null
        : `Master ${PROMOTION_TUNING.tech0MasteredForTech1} faults (${mastered}/${PROMOTION_TUNING.tech0MasteredForTech1})`;
      return {
        eligible,
        currentBadge,
        nextLabel: 'Tech I',
        requiresBranchChoice: false,
        leadEligible: false,
        benchEligible: false,
        reason,
        leadReason: null,
        benchReason: null,
      };
    }

    if (tier === 'I') {
      const enoughFaults = mastered >= PROMOTION_TUNING.tech1MasteredForTech2;
      const cleanRecord =
        breaks <= PROMOTION_TUNING.tech1MaxBreakagesForTech2 ||
        mastered >= PROMOTION_TUNING.tech1MasteredForTech2 + 1;
      const eligible = enoughFaults && cleanRecord;
      const reason = eligible
        ? null
        : !enoughFaults
          ? `Master ${PROMOTION_TUNING.tech1MasteredForTech2} faults (${mastered}/${PROMOTION_TUNING.tech1MasteredForTech2})`
          : `Low breakage required (<= ${PROMOTION_TUNING.tech1MaxBreakagesForTech2} breaks, or master ${PROMOTION_TUNING.tech1MasteredForTech2 + 1} faults)`;
      return {
        eligible,
        currentBadge,
        nextLabel: 'Tech II',
        requiresBranchChoice: false,
        leadEligible: false,
        benchEligible: false,
        reason,
        leadReason: null,
        benchReason: null,
      };
    }

    // Tech II -> Lead Tech or Bench Tech branch choice
    const leadEligible = mastered >= PROMOTION_TUNING.tech2MasteredForLead;
    const benchEligible = hwMastered >= PROMOTION_TUNING.tech2HardwareMasteredForBench;
    const leadReason = leadEligible
      ? null
      : `Lead needs ${PROMOTION_TUNING.tech2MasteredForLead} mastered faults (${mastered}/${PROMOTION_TUNING.tech2MasteredForLead})`;
    const benchReason = benchEligible
      ? null
      : `Bench needs ${PROMOTION_TUNING.tech2HardwareMasteredForBench} hardware faults mastered (${hwMastered}/${PROMOTION_TUNING.tech2HardwareMasteredForBench})`;
    return {
      eligible: leadEligible || benchEligible,
      currentBadge,
      nextLabel: 'Lead / Bench',
      requiresBranchChoice: true,
      leadEligible,
      benchEligible,
      reason: leadEligible || benchEligible ? null : `${leadReason}; ${benchReason}`,
      leadReason,
      benchReason,
    };
  }

  return {
    eligible: false,
    currentBadge,
    nextLabel: null,
    requiresBranchChoice: false,
    leadEligible: false,
    benchEligible: false,
    reason: 'Top of career ladder',
    leadReason: null,
    benchReason: null,
  };
}

export function promoteStaff(
  state: SimState,
  techId: string,
  targetRole?: 'lead' | 'bench',
  viaPolicy = false,
): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech) return false;
  const check = getPromotionEligibility(tech);
  if (!check.eligible) return false;
  const sourceTag = viaPolicy ? 'policy' : 'manual';

  if (tech.role === 'attendant') {
    tech.role = 'green_tech';
    tech.techTier = '0';
    tech.taskPriorities = undefined;
    tech.wagePerHour = Math.round(PROMOTION_TUNING.tierWages['0'] * PROMOTION_TUNING.loyaltyWageDiscount);
    tech.promotedFromWithin = true;
    appendTechLog(state, tech, 'PROMOTED', `Promoted ATT → Tech 0 ($${tech.wagePerHour}/hr)`, 'ok');
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: `Promoted ATT → Tech 0 ($${tech.wagePerHour}/hr)`,
      tags: ['action', 'promotion', sourceTag],
    });
    emitFloorEvent(state, tech.pos.x, tech.pos.y, 'PROMOTED!', 'repair');
    return true;
  }

  if (tech.role === 'green_tech') {
    const tier = getTechTier(tech) ?? '0';
    if (tier === '0') {
      tech.techTier = 'I';
      tech.skill = clampStat(tech.skill + PROMOTION_TUNING.tierSkillStep.I);
      tech.speed = clampStat(tech.speed + PROMOTION_TUNING.tierSpeedStep.I);
      tech.wagePerHour = Math.round(PROMOTION_TUNING.tierWages.I * PROMOTION_TUNING.loyaltyWageDiscount);
      tech.promotedFromWithin = true;
      appendTechLog(state, tech, 'PROMOTED', `Promoted Tech 0 → Tech I ($${tech.wagePerHour}/hr)`, 'ok');
      appendStaffLog(state, {
        tech,
        kind: 'action',
        summary: `Promoted Tech 0 → Tech I ($${tech.wagePerHour}/hr)`,
        tags: ['action', 'promotion', sourceTag],
      });
      emitFloorEvent(state, tech.pos.x, tech.pos.y, 'PROMOTED!', 'repair');
      return true;
    }

    if (tier === 'I') {
      tech.techTier = 'II';
      tech.skill = clampStat(tech.skill + PROMOTION_TUNING.tierSkillStep.II);
      tech.speed = clampStat(tech.speed + PROMOTION_TUNING.tierSpeedStep.II);
      tech.wagePerHour = Math.round(PROMOTION_TUNING.tierWages.II * PROMOTION_TUNING.loyaltyWageDiscount);
      tech.promotedFromWithin = true;
      appendTechLog(state, tech, 'PROMOTED', `Promoted Tech I → Tech II ($${tech.wagePerHour}/hr)`, 'ok');
      appendStaffLog(state, {
        tech,
        kind: 'action',
        summary: `Promoted Tech I → Tech II ($${tech.wagePerHour}/hr)`,
        tags: ['action', 'promotion', sourceTag],
      });
      emitFloorEvent(state, tech.pos.x, tech.pos.y, 'PROMOTED!', 'repair');
      return true;
    }

    // Tech II branch choice
    const branch = targetRole ?? (check.leadEligible ? 'lead' : 'bench');
    if (branch === 'lead' && !check.leadEligible) return false;
    if (branch === 'bench' && !check.benchEligible) return false;

    const nextRole = branch === 'lead' ? 'lead_tech' : 'bench_tech';
    tech.role = nextRole;
    tech.techTier = undefined;
    tech.taskPriorities = undefined;
    tech.skill = clampStat(tech.skill + (branch === 'lead' ? PROMOTION_TUNING.tierSkillStep.lead : PROMOTION_TUNING.tierSkillStep.bench));
    tech.speed = clampStat(tech.speed + (branch === 'lead' ? PROMOTION_TUNING.tierSpeedStep.lead : PROMOTION_TUNING.tierSpeedStep.bench));
    tech.wagePerHour = Math.round(ROLE_DEFAULTS[nextRole].wagePerHour * PROMOTION_TUNING.loyaltyWageDiscount);
    tech.promotedFromWithin = true;
    appendTechLog(state, tech, 'PROMOTED', `Promoted Tech II → ${branch === 'lead' ? 'Lead Tech' : 'Bench Tech'} ($${tech.wagePerHour}/hr)`, 'ok');
    appendStaffLog(state, {
      tech,
      kind: 'action',
      summary: `Promoted Tech II → ${branch === 'lead' ? 'Lead Tech' : 'Bench Tech'} ($${tech.wagePerHour}/hr)`,
      tags: ['action', 'promotion', sourceTag],
    });
    emitFloorEvent(state, tech.pos.x, tech.pos.y, 'PROMOTED!', 'repair');
    return true;
  }

  return false;
}
