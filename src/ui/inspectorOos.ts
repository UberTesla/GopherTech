import type { Machine, OosReason, StaffRole, TechState } from '../sim/types';

export interface DispatchableStaffItem {
  readonly id: string;
  readonly name: string;
  readonly role: StaffRole;
  readonly state: TechState;
}

export interface InspectorOosCallbacks {
  onTagOos: (machineId: string, reason: OosReason) => void;
  onClearOos: (machineId: string) => void;
  onDispatchTech: (techId: string, machineId: string) => void;
}

export interface InspectorOosController {
  readonly oosElement: HTMLDivElement;
  readonly dispatchElement: HTMLDivElement;
  readonly tagOosBtn: HTMLButtonElement;
  update: (machine: Machine | null, staff: readonly DispatchableStaffItem[]) => void;
}

const OOS_LABELS: Readonly<Record<OosReason, string>> = {
  NO_PARTS: 'OOS — NO PARTS',
  AWAITING_BOARD: 'OOS — AWAITING GAMING',
  GAMING_SHUTDOWN: 'OOS — FINE',
  MANUAL: 'OOS — MANUAL',
  DONOR: 'OOS — DONOR',
  fault: 'OOS — FAULT',
  gaming: 'OOS — GAMING',
  fine: 'OOS — FINE',
  audit: 'OOS — AUDIT',
  coin_test: 'OOS — COIN TEST',
  manual: 'OOS — MANUAL',
};

const ROLE_SHORT: Readonly<Record<StaffRole, string>> = {
  attendant: 'Att',
  green_tech: 'Green',
  lead_tech: 'Lead',
  bench_tech: 'Bench',
  cage_cashier: 'Cashier',
  cocktail_server: 'Server',
  club_host: 'Host',
};

export function createInspectorOos(callbacks: InspectorOosCallbacks): InspectorOosController {
  let currentMachineId: string | null = null;
  let canTagOos = false;
  let canDispatch = false;
  let lastStaffSig = '';

  const oosElement = document.createElement('div');
  oosElement.className = 'hud-inspector-oos';
  oosElement.hidden = true;

  const oosNote = document.createElement('span');
  oosNote.className = 'hud-oos-note';

  const returnBtn = document.createElement('button');
  returnBtn.type = 'button';
  returnBtn.className = 'hud-btn hud-inspector-btn hud-oos-return-btn';
  returnBtn.textContent = 'Return to Service';
  returnBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (currentMachineId !== null) callbacks.onClearOos(currentMachineId);
  });
  oosElement.append(oosNote, returnBtn);

  const tagOosBtn = document.createElement('button');
  tagOosBtn.type = 'button';
  tagOosBtn.className = 'hud-btn hud-inspector-btn hud-oos-tag-btn';
  tagOosBtn.textContent = 'Tag OOS';
  tagOosBtn.setAttribute('aria-disabled', 'true');
  tagOosBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!canTagOos || currentMachineId === null) return;
    callbacks.onTagOos(currentMachineId, 'MANUAL');
  });

  const dispatchElement = document.createElement('div');
  dispatchElement.className = 'hud-inspector-dispatch';
  dispatchElement.hidden = true;

  const dispatchLabel = document.createElement('label');
  dispatchLabel.className = 'hud-dispatch-label';
  dispatchLabel.htmlFor = 'hud-dispatch-select';
  dispatchLabel.textContent = 'Dispatch Tech:';

  const dispatchRow = document.createElement('div');
  dispatchRow.className = 'hud-dispatch-row';

  const staffSelect = document.createElement('select');
  staffSelect.id = 'hud-dispatch-select';
  staffSelect.className = 'hud-dispatch-select';

  const dispatchBtn = document.createElement('button');
  dispatchBtn.type = 'button';
  dispatchBtn.className = 'hud-btn hud-inspector-btn hud-dispatch-btn';
  dispatchBtn.textContent = 'Dispatch';
  dispatchBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!canDispatch || currentMachineId === null || !staffSelect.value) return;
    callbacks.onDispatchTech(staffSelect.value, currentMachineId);
  });

  dispatchRow.append(staffSelect, dispatchBtn);
  dispatchElement.append(dispatchLabel, dispatchRow);

  function update(machine: Machine | null, staff: readonly DispatchableStaffItem[]): void {
    if (machine === null) {
      currentMachineId = null;
      canTagOos = false;
      canDispatch = false;
      oosElement.hidden = true;
      dispatchElement.hidden = true;
      tagOosBtn.hidden = false;
      tagOosBtn.setAttribute('aria-disabled', 'true');
      return;
    }

    currentMachineId = machine.id;
    const isOos =
      machine.state === 'OUT_OF_SERVICE' &&
      !(machine.oosReason === 'coin_test' && Boolean(machine.needsCoinTest));
    const isPending = Boolean(machine.pendingRemoval || machine.pendingInstall);

    oosElement.hidden = !isOos;
    if (isOos) {
      const reason = machine.oosReason ?? 'MANUAL';
      oosNote.textContent = machine.oosDetail
        ? `${OOS_LABELS[reason]}: ${machine.oosDetail}`
        : OOS_LABELS[reason];
    }

    tagOosBtn.hidden = isOos;
    canTagOos = !isOos && !isPending;
    tagOosBtn.setAttribute('aria-disabled', String(!canTagOos));

    const actionable =
      !isPending &&
      machine.state !== 'POWERED_OFF' &&
      machine.state !== 'REBOOTING' &&
      (machine.activeFaultId !== null || machine.state === 'PARTS_DONOR');
    dispatchElement.hidden = !actionable;
    if (actionable) {
      const sig = staff.map((s) => `${s.id}:${s.name}:${s.role}:${s.state}`).join('|');
      if (sig !== lastStaffSig && document.activeElement !== staffSelect) {
        lastStaffSig = sig;
        const prev = staffSelect.value;
        staffSelect.replaceChildren();
        for (const member of staff) {
          const opt = document.createElement('option');
          opt.value = member.id;
          const status = member.state === 'IDLE' ? 'Idle' : member.state === 'RESTING' ? 'Rest' : 'Busy';
          opt.textContent = `${member.name} (${ROLE_SHORT[member.role]} · ${status})`;
          staffSelect.append(opt);
        }
        if (staff.some((s) => s.id === prev)) staffSelect.value = prev;
      }
      canDispatch = staff.length > 0;
      staffSelect.disabled = !canDispatch;
      dispatchBtn.setAttribute('aria-disabled', String(!canDispatch));
    } else {
      canDispatch = false;
    }
  }

  return { oosElement, dispatchElement, tagOosBtn, update };
}
