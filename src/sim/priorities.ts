import type { PartType, SimState, SlotTech, StaffRole, TaskCategory, Ticket } from './types';
import { FAULTS_BY_ID } from './faults';

export const TASK_CATEGORIES: readonly TaskCategory[] = [
  'MALFUNCTIONS',
  'INSTALLS',
  'CUSTOMER_SERVICE',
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
  BENCH_REPAIR: 'Bench Repair',
  ORDERS: 'Auto-Orders',
};

export const TASK_CATEGORY_SHORT: Readonly<Record<TaskCategory, string>> = {
  MALFUNCTIONS: 'Malf',
  INSTALLS: 'Inst',
  CUSTOMER_SERVICE: 'Svc',
  BENCH_REPAIR: 'Bench',
  ORDERS: 'Ord',
};

export const DEFAULT_TASK_PRIORITIES: Readonly<Record<StaffRole, Readonly<Record<TaskCategory, number>>>> = {
  attendant: { MALFUNCTIONS: 0, INSTALLS: 0, CUSTOMER_SERVICE: 1, BENCH_REPAIR: 0, ORDERS: 0 },
  green_tech: { MALFUNCTIONS: 1, INSTALLS: 2, CUSTOMER_SERVICE: 3, BENCH_REPAIR: 0, ORDERS: 0 },
  lead_tech: { MALFUNCTIONS: 1, INSTALLS: 2, CUSTOMER_SERVICE: 3, BENCH_REPAIR: 0, ORDERS: 0 },
  bench_tech: { MALFUNCTIONS: 3, INSTALLS: 0, CUSTOMER_SERVICE: 0, BENCH_REPAIR: 1, ORDERS: 2 },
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

export function getDefaultTaskPriorities(role: StaffRole): Record<TaskCategory, number> {
  return { ...DEFAULT_TASK_PRIORITIES[role] };
}

export function getEffectiveTaskPriorities(
  tech: Pick<SlotTech, 'role' | 'taskPriorities'>,
): Record<TaskCategory, number> {
  const defaults = DEFAULT_TASK_PRIORITIES[tech.role];
  const stored = tech.taskPriorities;
  return {
    MALFUNCTIONS: clampPriorityLevel(stored?.MALFUNCTIONS ?? defaults.MALFUNCTIONS),
    INSTALLS: clampPriorityLevel(stored?.INSTALLS ?? defaults.INSTALLS),
    CUSTOMER_SERVICE: clampPriorityLevel(stored?.CUSTOMER_SERVICE ?? defaults.CUSTOMER_SERVICE),
    BENCH_REPAIR: clampPriorityLevel(stored?.BENCH_REPAIR ?? defaults.BENCH_REPAIR),
    ORDERS: clampPriorityLevel(stored?.ORDERS ?? defaults.ORDERS),
  };
}

export function getTaskPriority(
  tech: Pick<SlotTech, 'role' | 'taskPriorities'>,
  category: TaskCategory,
): number {
  const raw = tech.taskPriorities?.[category] ?? DEFAULT_TASK_PRIORITIES[tech.role][category];
  return clampPriorityLevel(raw);
}

export function getRelevantTaskCategories(role: StaffRole): readonly TaskCategory[] {
  if (role === 'attendant') return ['CUSTOMER_SERVICE'];
  if (role === 'bench_tech') return ['BENCH_REPAIR', 'ORDERS', 'MALFUNCTIONS', 'INSTALLS'];
  return ['MALFUNCTIONS', 'INSTALLS', 'CUSTOMER_SERVICE'];
}

export function setTechTaskPriority(
  state: SimState,
  techId: string,
  category: TaskCategory,
  level: number,
): boolean {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech) return false;
  const next = getEffectiveTaskPriorities(tech);
  next[category] = clampPriorityLevel(level);
  tech.taskPriorities = next;
  return true;
}

export function cycleTechTaskPriority(
  state: SimState,
  techId: string,
  category: TaskCategory,
): number | null {
  const tech = state.techs.find((t) => t.id === techId);
  if (!tech) return null;
  const next = getEffectiveTaskPriorities(tech);
  const cycled = ((next[category] + 1) % (MAX_PRIORITY_RANK + 1)) as 0 | 1 | 2 | 3 | 4;
  next[category] = cycled;
  tech.taskPriorities = next;
  return cycled;
}

export function getTicketTaskCategory(
  ticket: Pick<Ticket, 'faultId' | 'escalated' | 'assignedRole'>,
): 'CUSTOMER_SERVICE' | 'MALFUNCTIONS' {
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
  return enabled;
}
