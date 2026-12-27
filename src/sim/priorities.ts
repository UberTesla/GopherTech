import type { PartType, SimState, SlotTech, StaffRole, TaskCategory, Ticket } from './types';
import { FAULTS_BY_ID } from './faults';
import { getMaxPrioritySlots } from './policyConfig';

export const TASK_CATEGORIES: readonly TaskCategory[] = [
  'MALFUNCTIONS',
  'INSTALLS',
  'CUSTOMER_SERVICE',
  'convert_player',
  'BENCH_REPAIR',
  'ORDERS',
];

export const MAX_PRIORITY_RANK = 4;

export const PRIORITY_LABELS: Readonly<Record<0 | 1 | 2 | 3 | 4, string>> = {
  0: 'Off',
  1: '#1',
  2: '#2',
  3: '#3',
  4: '#4',
};

export const TASK_CATEGORY_LABELS: Readonly<Record<TaskCategory, string>> = {
  MALFUNCTIONS: 'Malfunctions',
  INSTALLS: 'Installs',
  CUSTOMER_SERVICE: 'Customer Service',
  convert_player: 'Convert Player',
  BENCH_REPAIR: 'Bench Repair',
  ORDERS: 'Auto-Orders',
};

export const TASK_CATEGORY_SHORT: Readonly<Record<TaskCategory, string>> = {
  MALFUNCTIONS: 'Malf',
  INSTALLS: 'Inst',
  CUSTOMER_SERVICE: 'Svc',
  convert_player: 'Club',
  BENCH_REPAIR: 'Bench',
  ORDERS: 'Ord',
};

export const DEFAULT_TASK_PRIORITIES: Readonly<Record<StaffRole, Readonly<Record<TaskCategory, number>>>> = {
  attendant: { MALFUNCTIONS: 0, INSTALLS: 0, CUSTOMER_SERVICE: 1, convert_player: 2, BENCH_REPAIR: 0, ORDERS: 0 },
  green_tech: { MALFUNCTIONS: 1, INSTALLS: 2, CUSTOMER_SERVICE: 3, convert_player: 0, BENCH_REPAIR: 0, ORDERS: 0 },
  lead_tech: { MALFUNCTIONS: 1, INSTALLS: 2, CUSTOMER_SERVICE: 3, convert_player: 0, BENCH_REPAIR: 0, ORDERS: 0 },
  bench_tech: { MALFUNCTIONS: 3, INSTALLS: 0, CUSTOMER_SERVICE: 0, convert_player: 0, BENCH_REPAIR: 1, ORDERS: 2 },
  cage_cashier: { MALFUNCTIONS: 0, INSTALLS: 0, CUSTOMER_SERVICE: 0, convert_player: 0, BENCH_REPAIR: 0, ORDERS: 0 },
  cocktail_server: { MALFUNCTIONS: 0, INSTALLS: 0, CUSTOMER_SERVICE: 0, convert_player: 0, BENCH_REPAIR: 0, ORDERS: 0 },
  club_host: { MALFUNCTIONS: 0, INSTALLS: 0, CUSTOMER_SERVICE: 0, convert_player: 0, BENCH_REPAIR: 0, ORDERS: 0 },
};

export const DEFAULT_PART_PAR_LEVELS: Readonly<Record<PartType, number>> = {
  PRINTER_PAPER: 8,
  BUTTON_PACK: 3,
  BILL_VALIDATOR: 2,
  TOUCHSCREEN: 2,
  POWER_SUPPLY: 2,
};

export const AUTO_RESTOCK_TUNING = {
  minParLevel: 0,
  maxParLevel: 50,
  urgentBackupThreshold: 2,
} as const;

export function clampPriorityLevel(level: number): 0 | 1 | 2 | 3 | 4 {
  if (!Number.isFinite(level)) return 0;
  const rounded = Math.round(level);
  if (rounded <= 0) return 0;
  if (rounded >= MAX_PRIORITY_RANK) return MAX_PRIORITY_RANK;
  return rounded as 1 | 2 | 3;
}

export function getRelevantTaskCategories(role: StaffRole): readonly TaskCategory[] {
  if (role === 'cage_cashier' || role === 'cocktail_server' || role === 'club_host') return [];
  if (role === 'attendant') return ['CUSTOMER_SERVICE', 'convert_player'];
  if (role === 'bench_tech') return ['BENCH_REPAIR', 'ORDERS', 'MALFUNCTIONS', 'INSTALLS'];
  return ['MALFUNCTIONS', 'INSTALLS', 'CUSTOMER_SERVICE'];
}

export function getDefaultTaskPriorities(role: StaffRole): Record<TaskCategory, number> {
  return { ...DEFAULT_TASK_PRIORITIES[role] };
}

/** Normalizes priorities so enabled relevant categories always have unique consecutive ranks 1..K and everything else is 0. */
export function normalizeTaskPriorities(
  role: StaffRole,
  stored?: Partial<Record<TaskCategory, number>>,
): Record<TaskCategory, number> {
  const defaults = DEFAULT_TASK_PRIORITIES[role];
  const relevant = getRelevantTaskCategories(role);
  const result: Record<TaskCategory, number> = {
    MALFUNCTIONS: 0,
    INSTALLS: 0,
    CUSTOMER_SERVICE: 0,
    convert_player: 0,
    BENCH_REPAIR: 0,
    ORDERS: 0,
  };

  const activeEntries: { cat: TaskCategory; val: number; defIdx: number }[] = [];
  for (let i = 0; i < relevant.length; i += 1) {
    const cat = relevant[i];
    const raw = stored?.[cat] ?? defaults[cat];
    const val = Number.isFinite(raw) ? raw : 0;
    if (val > 0) {
      activeEntries.push({ cat, val, defIdx: i });
    }
  }

  activeEntries.sort((a, b) => (a.val !== b.val ? a.val - b.val : a.defIdx - b.defIdx));
  for (let i = 0; i < activeEntries.length; i += 1) {
    result[activeEntries[i].cat] = i + 1;
  }
  return result;
}

export function getEffectiveTaskPriorities(
  tech: Pick<SlotTech, 'role' | 'taskPriorities'>,
): Record<TaskCategory, number> {
  return normalizeTaskPriorities(tech.role, tech.taskPriorities);
}

export function getTaskPriority(
  tech: Pick<SlotTech, 'role' | 'taskPriorities'>,
  category: TaskCategory,
): number {
  return getEffectiveTaskPriorities(tech)[category];
}

export function getActiveTaskOrder(
  tech: Pick<SlotTech, 'role' | 'taskPriorities'>,
  maxSlots?: number,
): TaskCategory[] {
  const effective = getEffectiveTaskPriorities(tech);
  const active = getRelevantTaskCategories(tech.role)
    .filter((cat) => effective[cat] > 0)
    .sort((a, b) => effective[a] - effective[b]);
  if (maxSlots !== undefined && Number.isFinite(maxSlots)) {
    return active.slice(0, Math.max(0, Math.floor(maxSlots)));
  }
  return active;
}

export function isTaskCategoryActiveWithinCap(
  state: Pick<SimState, 'techs' | 'policies' | 'autoRestockEnabled' | 'shiftState'>,
  tech: Pick<SlotTech, 'role' | 'taskPriorities'>,
  category: TaskCategory,
): boolean {
  return getActiveTaskOrder(tech, getMaxPrioritySlots(state)).includes(category);
}

export function getOrderedTaskCategories(
  tech: Pick<SlotTech, 'role' | 'taskPriorities'>,
): TaskCategory[] {
  const effective = getEffectiveTaskPriorities(tech);
  const relevant = getRelevantTaskCategories(tech.role);
  const active = relevant
    .filter((cat) => effective[cat] > 0)
    .sort((a, b) => effective[a] - effective[b]);
  const off = relevant.filter((cat) => effective[cat] <= 0);
  return [...active, ...off];
}

function writeActiveOrder(tech: SlotTech, activeOrder: readonly TaskCategory[]): void {
  const next: Record<TaskCategory, number> = {
    MALFUNCTIONS: 0,
    INSTALLS: 0,
    CUSTOMER_SERVICE: 0,
    convert_player: 0,
    BENCH_REPAIR: 0,
    ORDERS: 0,
  };
  for (let i = 0; i < activeOrder.length; i += 1) {
    next[activeOrder[i]] = i + 1;
  }
  tech.taskPriorities = next;
}

export function setTechTaskPriority(
  state: SimState,
  techId: string,
  category: TaskCategory,
  level: number,
): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech) return false;
  if (!getRelevantTaskCategories(tech.role).includes(category)) return false;

  const existingActive = getActiveTaskOrder(tech);
  const wasActive = existingActive.includes(category);
  const active = existingActive.filter((c) => c !== category);
  if (Number.isFinite(level) && level > 0) {
    if (!wasActive && active.length >= getMaxPrioritySlots(state)) {
      return false;
    }
    const insertIdx = Math.max(0, Math.min(active.length, Math.round(level) - 1));
    active.splice(insertIdx, 0, category);
  }
  writeActiveOrder(tech, active);
  return true;
}

export function moveTechTaskPriority(
  state: SimState,
  techId: string,
  category: TaskCategory,
  direction: 'up' | 'down',
): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech) return false;
  const active = getActiveTaskOrder(tech);
  const idx = active.indexOf(category);
  if (idx === -1) return false;

  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= active.length) return false;

  const temp = active[targetIdx];
  active[targetIdx] = active[idx];
  active[idx] = temp;
  writeActiveOrder(tech, active);
  return true;
}

export function toggleTechTaskPriority(
  state: SimState,
  techId: string,
  category: TaskCategory,
): number | null {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech) return null;
  if (!getRelevantTaskCategories(tech.role).includes(category)) return null;

  const active = getActiveTaskOrder(tech);
  const idx = active.indexOf(category);
  if (idx !== -1) {
    active.splice(idx, 1);
    writeActiveOrder(tech, active);
    return 0;
  }
  if (active.length >= getMaxPrioritySlots(state)) {
    return null;
  }
  active.push(category);
  writeActiveOrder(tech, active);
  return active.length;
}

export function getTicketTaskCategory(
  ticket: Pick<Ticket, 'faultId' | 'escalated' | 'assignedRole' | 'triageStatus'>,
): 'CUSTOMER_SERVICE' | 'MALFUNCTIONS' {
  if (
    ticket.triageStatus === 'PENDING_ATTENDANT' ||
    ticket.triageStatus === 'ATTENDANT_ASSESSING' ||
    ticket.triageStatus === 'HANDLED_BY_ATTENDANT'
  ) {
    return 'CUSTOMER_SERVICE';
  }
  if (ticket.triageStatus === 'CALLED_TECH') {
    return 'MALFUNCTIONS';
  }
  const targetRole = ticket.assignedRole ?? FAULTS_BY_ID[ticket.faultId].initialRole;
  return !ticket.escalated && targetRole === 'attendant' ? 'CUSTOMER_SERVICE' : 'MALFUNCTIONS';
}

export function getEffectivePartParLevels(
  state: Pick<SimState, 'partParLevels'>,
): Record<PartType, number> {
  const stored = state.partParLevels;
  return {
    PRINTER_PAPER: stored?.PRINTER_PAPER ?? DEFAULT_PART_PAR_LEVELS.PRINTER_PAPER,
    BUTTON_PACK: stored?.BUTTON_PACK ?? DEFAULT_PART_PAR_LEVELS.BUTTON_PACK,
    BILL_VALIDATOR: stored?.BILL_VALIDATOR ?? DEFAULT_PART_PAR_LEVELS.BILL_VALIDATOR,
    TOUCHSCREEN: stored?.TOUCHSCREEN ?? DEFAULT_PART_PAR_LEVELS.TOUCHSCREEN,
    POWER_SUPPLY: stored?.POWER_SUPPLY ?? DEFAULT_PART_PAR_LEVELS.POWER_SUPPLY,
  };
}

export function getPartParLevel(
  state: Pick<SimState, 'partParLevels'>,
  partType: PartType,
): number {
  const raw = state.partParLevels?.[partType] ?? DEFAULT_PART_PAR_LEVELS[partType];
  if (!Number.isFinite(raw)) return 0;
  return Math.max(
    AUTO_RESTOCK_TUNING.minParLevel,
    Math.min(AUTO_RESTOCK_TUNING.maxParLevel, Math.round(raw)),
  );
}

export function setPartParLevel(
  state: SimState,
  partType: PartType,
  par: number,
): number {
  const clamped = Number.isFinite(par)
    ? Math.max(
        AUTO_RESTOCK_TUNING.minParLevel,
        Math.min(AUTO_RESTOCK_TUNING.maxParLevel, Math.round(par)),
      )
    : 0;
  state.partParLevels = {
    ...(state.partParLevels ?? {}),
    [partType]: clamped,
  };
  return clamped;
}

export function setAutoRestockEnabled(state: SimState, enabled: boolean): boolean {
  state.autoRestockEnabled = enabled;
  if (state.policies) {
    state.policies = {
      ...state.policies,
      autoRestockMode: enabled
        ? (state.policies.autoRestockMode === 'off' ? 'standard' : state.policies.autoRestockMode)
        : 'off',
    };
  }
  return enabled;
}
