import { isHardOosBlocker } from '../sim/machineOos';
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
  onRequestOos?: (machineId: string, mode: 'immediate' | 'graceful') => void;
  onCancelPendingOos?: (machineId: string) => void;
}

export interface InspectorOosController {
  readonly oosElement: HTMLDivElement;
  readonly pendingOosElement: HTMLDivElement;
  readonly dispatchElement: HTMLDivElement;
  readonly oosActionsWrap: HTMLDivElement;
  update: (
    machine: Machine | null,
    staff: readonly DispatchableStaffItem[],
    preferGracefulOos?: boolean,
  ) => void;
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
  let canPlaceOos = false;
  let canGracefulOos = false;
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

  // Pending OOS banner (shown while waiting for seated guest to finish)
  const pendingOosElement = document.createElement('div');
  pendingOosElement.className = 'hud-inspector-pending-oos';
  pendingOosElement.hidden = true;

  const pendingHead = document.createElement('div');
  pendingHead.className = 'hud-pending-oos-head';

  const pendingBadge = document.createElement('span');
  pendingBadge.className = 'hud-pending-oos-badge';
  pendingBadge.textContent = 'OOS After Guest';
  pendingHead.append(pendingBadge);

  const pendingActions = document.createElement('div');
  pendingActions.className = 'hud-pending-oos-actions';

  const pendingCancelBtn = document.createElement('button');
  pendingCancelBtn.type = 'button';
  pendingCancelBtn.className = 'hud-btn hud-inspector-btn hud-pending-oos-cancel';
  pendingCancelBtn.textContent = 'Cancel';
  pendingCancelBtn.dataset.tooltip = 'Cancel queued OOS and keep cabinet open to new guests';
  pendingCancelBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (currentMachineId !== null) callbacks.onCancelPendingOos?.(currentMachineId);
  });

  const pendingForceBtn = document.createElement('button');
  pendingForceBtn.type = 'button';
  pendingForceBtn.className = 'hud-btn hud-inspector-btn hud-oos-now-btn';
  pendingForceBtn.textContent = 'Force Now';
  pendingForceBtn.dataset.tooltip = 'Eject seated guest immediately (applies Auto-Comp on Kick) and place OOS';
  pendingForceBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (currentMachineId === null) return;
    if (callbacks.onRequestOos) callbacks.onRequestOos(currentMachineId, 'immediate');
    else callbacks.onTagOos(currentMachineId, 'MANUAL');
  });
  pendingActions.append(pendingCancelBtn, pendingForceBtn);
  pendingOosElement.append(pendingHead, pendingActions);

  // Action-grid OOS buttons wrapper
  const oosActionsWrap = document.createElement('div');
  oosActionsWrap.className = 'hud-oos-split-wrap';

  const tagOosBtn = document.createElement('button');
  tagOosBtn.type = 'button';
  tagOosBtn.className = 'hud-btn hud-inspector-btn hud-oos-tag-btn';
  tagOosBtn.textContent = 'Place OOS';
  tagOosBtn.setAttribute('aria-disabled', 'true');
  tagOosBtn.dataset.tooltip = 'Take cabinet Out of Service immediately';
  tagOosBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!canPlaceOos || currentMachineId === null) return;
    if (callbacks.onRequestOos) callbacks.onRequestOos(currentMachineId, 'immediate');
    else callbacks.onTagOos(currentMachineId, 'MANUAL');
  });

  const gracefulOosBtn = document.createElement('button');
  gracefulOosBtn.type = 'button';
  gracefulOosBtn.className = 'hud-btn hud-inspector-btn hud-oos-graceful-btn';
  gracefulOosBtn.textContent = 'OOS After Guest';
  gracefulOosBtn.hidden = true;
  gracefulOosBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!canGracefulOos || currentMachineId === null) return;
    if (callbacks.onRequestOos) callbacks.onRequestOos(currentMachineId, 'graceful');
    else callbacks.onTagOos(currentMachineId, 'MANUAL');
  });

  const oosNowBtn = document.createElement('button');
  oosNowBtn.type = 'button';
  oosNowBtn.className = 'hud-btn hud-inspector-btn hud-oos-now-btn';
  oosNowBtn.textContent = 'OOS Now';
  oosNowBtn.hidden = true;
  oosNowBtn.dataset.tooltip = 'Eject seated guest immediately (applies Auto-Comp on Kick) and place OOS';
  oosNowBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!canPlaceOos || currentMachineId === null) return;
    if (callbacks.onRequestOos) callbacks.onRequestOos(currentMachineId, 'immediate');
    else callbacks.onTagOos(currentMachineId, 'MANUAL');
  });

  oosActionsWrap.append(tagOosBtn, gracefulOosBtn, oosNowBtn);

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

  function update(
    machine: Machine | null,
    staff: readonly DispatchableStaffItem[],
    preferGracefulOos = true,
  ): void {
    if (machine === null) {
      currentMachineId = null;
      canPlaceOos = false;
      canGracefulOos = false;
      canDispatch = false;
      oosElement.hidden = true;
      pendingOosElement.hidden = true;
      dispatchElement.hidden = true;
      oosActionsWrap.hidden = false;
      tagOosBtn.hidden = false;
      gracefulOosBtn.hidden = true;
      oosNowBtn.hidden = true;
      tagOosBtn.setAttribute('aria-disabled', 'true');
      return;
    }

    currentMachineId = machine.id;
    const isOos =
      machine.state === 'OUT_OF_SERVICE' &&
      !(machine.oosReason === 'coin_test' && Boolean(machine.needsCoinTest));
    const hasPendingOos = Boolean(machine.pendingOos) && !isOos;
    const isPendingJob = Boolean(machine.pendingRemoval || machine.pendingInstall);
    const occupied = machine.patronId !== null || machine.state === 'IN_USE';
    const hardBlocker = isHardOosBlocker(machine);

    oosElement.hidden = !isOos;
    if (isOos) {
      const reason = machine.oosReason ?? 'MANUAL';
      oosNote.textContent = machine.oosDetail
        ? `${OOS_LABELS[reason]}: ${machine.oosDetail}`
        : OOS_LABELS[reason];
    }

    pendingOosElement.hidden = !hasPendingOos;
    if (hasPendingOos && machine.pendingOos) {
      const fu = machine.pendingOos.followUp;
      const suffix =
        fu === 'audit_only' ? ' · Audit' : fu === 'remediate' ? ' · Remediate' : '';
      pendingBadge.textContent = `OOS After Guest${suffix}`;
      pendingBadge.dataset.tooltip =
        'Guest may finish undisturbed; no new guests can sit down before this cabinet locks OOS';
    }

    oosActionsWrap.hidden = isOos || hasPendingOos;
    canPlaceOos = !isOos && !hasPendingOos && !isPendingJob;
    canGracefulOos = canPlaceOos && occupied && !hardBlocker;

    if (!isOos && !hasPendingOos) {
      if (!occupied) {
        oosActionsWrap.dataset.split = 'false';
        tagOosBtn.hidden = false;
        gracefulOosBtn.hidden = true;
        oosNowBtn.hidden = true;
        tagOosBtn.setAttribute('aria-disabled', String(!canPlaceOos));
      } else {
        oosActionsWrap.dataset.split = 'true';
        tagOosBtn.hidden = true;
        gracefulOosBtn.hidden = false;
        oosNowBtn.hidden = false;
        gracefulOosBtn.dataset.primary = String(preferGracefulOos && !hardBlocker);
        gracefulOosBtn.setAttribute('aria-disabled', String(!canGracefulOos));
        gracefulOosBtn.dataset.tooltip = hardBlocker
          ? 'Graceful wait unavailable during active fault, jackpot lockup, or Gaming compliance hold'
          : 'Wait for seated guest to finish, then lock cabinet OOS (blocks incoming guests)';
        oosNowBtn.setAttribute('aria-disabled', String(!canPlaceOos));
      }
    }

    const actionable =
      !isPendingJob &&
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

  return { oosElement, pendingOosElement, dispatchElement, oosActionsWrap, update };
}
