export interface GridPos {
  x: number;
  y: number;
}

export type TileType = 'floor' | 'cabinet' | 'parts_cage' | 'break_room';

export interface GridTile {
  x: number;
  y: number;
  type: TileType;
  walkable: boolean;
  entityId: string | null;
}

export interface Grid {
  width: number;
  height: number;
  tiles: GridTile[][];
}

export type MachineState =
  | 'IDLE'
  | 'IN_USE'
  | 'FAULTED'
  | 'DIAGNOSING'
  | 'AWAITING_PART'
  | 'REPAIRING'
  | 'REBOOTING'
  | 'POWERED_OFF';

export type TechState =
  | 'IDLE'
  | 'WALKING_TO_CABINET'
  | 'DIAGNOSING'
  | 'WALKING_TO_PARTS'
  | 'REPAIRING'
  | 'RESTING';

export type PartType =
  | 'PRINTER_PAPER'
  | 'BILL_VALIDATOR'
  | 'BUTTON_PACK'
  | 'TOUCHSCREEN'
  | 'POWER_SUPPLY';

export type FaultId =
  | 'TITO_PAPER_OUT'
  | 'TITO_JAM'
  | 'BILL_VAL_JAM'
  | 'BILL_VAL_FAIL'
  | 'DOOR_OPEN_TILT'
  | 'BUTTON_STUCK'
  | 'TOUCH_DRIFT'
  | 'TOUCH_DEAD'
  | 'PSU_FAULT'
  | 'RAM_CLEAR_TILT';

export type FaultSeverity = 1 | 2 | 3;

export interface FaultDef {
  readonly id: FaultId;
  readonly severity: FaultSeverity;
  readonly baseDiagSec: number;
  readonly baseRepairSec: number;
  readonly requiredPart: PartType | null;
  readonly weight: number;
}

export type TicketStatus = 'OPEN' | 'ASSIGNED' | 'RESOLVED';

export interface Ticket {
  id: string;
  machineId: string;
  faultId: FaultId;
  severity: FaultSeverity;
  status: TicketStatus;
  assignedTechId: string | null;
  createdAtSec: number;
  priorityBoost?: boolean;
}

export interface Machine {
  id: string;
  pos: GridPos;
  state: MachineState;
  activeFaultId: FaultId | null;
  patronId: string | null;
  assignedTechId: string | null;
  wear: number;
  faultRollElapsedSec: number;
  frustrationSec: number;
  rebootRemainingSec: number;
  totalRevenue: number;
}

export interface SlotTech {
  id: string;
  name: string;
  pos: GridPos;
  state: TechState;
  skill: number;
  speed: number;
  stamina: number;
  patience: number;
  assignedTicketId: string | null;
  carriedPart: PartType | null;
  path: GridPos[];
  actionRemainingSec: number;
  wagePerHour: number;
}

export type SimSpeed = 0 | 1 | 2 | 3;

export interface SimState {
  elapsedSec: number;
  speed: SimSpeed;
  cash: number;
  reputation: number;
  grid: Grid;
  machines: Machine[];
  techs: SlotTech[];
  tickets: Ticket[];
  partsInventory: Record<PartType, number>;
}
