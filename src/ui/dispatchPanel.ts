import './dispatchPanel.css';
import {
  FAULT_DISPATCH_META,
  getEffectiveAttendantResponsibilities,
  isAttendantFirstDispatchEnabled,
} from '../sim/dispatchConfig';
import type { FaultId, SimState } from '../sim/types';

export interface DispatchPanelCallbacks {
  onSetAttendantFirstDispatch: (enabled: boolean) => void;
  onSetAttendantResponsibility: (faultId: FaultId, attendantHandles: boolean) => void;
  onResetDefaults: () => void;
}

export interface DispatchPanelController {
  readonly element: HTMLElement;
  update: (state: SimState) => void;
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function createDispatchPanel(callbacks: DispatchPanelCallbacks): DispatchPanelController {
  const panel = createEl('section', 'hud-dispatch-panel');
  panel.setAttribute('aria-label', 'Attendant and technician dispatch responsibilities');
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());

  let triageEnabled = true;
  const triageBox = createEl('div', 'hud-dispatch-triage-box');
  const triageHead = createEl('div', 'hud-dispatch-triage-head');
  const triageTitle = createEl('span', 'hud-dispatch-triage-title', 'Attendant-First Triage');
  const triageBtn = createEl('button', 'hud-btn hud-dispatch-seg-btn', 'ON');
  triageBtn.type = 'button';
  triageBtn.setAttribute('aria-pressed', 'true');
  triageBtn.dataset.tooltip =
    'Attendants inspect tilted cabinets silently first and only radio a tech if it is outside their scope.';
  triageBtn.addEventListener('click', () => {
    callbacks.onSetAttendantFirstDispatch(!triageEnabled);
  });
  triageHead.append(triageTitle, triageBtn);
  triageBox.append(
    triageHead,
    createEl(
      'p',
      'hud-dispatch-desc',
      'SOP (0 Bandwidth): When on, attendants walk to tilts first and only radio a tech when needed. Techs answer with Roger.',
    ),
  );

  const list = createEl('div', 'hud-dispatch-list');
  const rowRefs = new Map<
    FaultId,
    { attBtn: HTMLButtonElement; techBtn: HTMLButtonElement }
  >();

  for (const meta of FAULT_DISPATCH_META) {
    const row = createEl('div', 'hud-dispatch-row');
    const info = createEl('div', 'hud-dispatch-info');
    info.append(
      createEl('span', 'hud-dispatch-label', meta.label),
      createEl('span', 'hud-dispatch-callout', `Radio: "${meta.attendantCallout}"`),
    );

    if (meta.toggleable) {
      const seg = createEl('div', 'hud-dispatch-seg');
      const attBtn = createEl('button', 'hud-btn hud-dispatch-seg-btn', 'Attendant');
      const techBtn = createEl('button', 'hud-btn hud-dispatch-seg-btn', 'Tech');
      attBtn.type = techBtn.type = 'button';
      attBtn.dataset.tooltip = `Attendants clear ${meta.label} directly with no radio call`;
      techBtn.dataset.tooltip = `Attendants radio a slot tech after assessing ${meta.label}`;
      attBtn.addEventListener('click', () => {
        callbacks.onSetAttendantResponsibility(meta.faultId, true);
      });
      techBtn.addEventListener('click', () => {
        callbacks.onSetAttendantResponsibility(meta.faultId, false);
      });
      seg.append(attBtn, techBtn);
      rowRefs.set(meta.faultId, { attBtn, techBtn });
      row.append(info, seg);
    } else {
      const lockBadge = createEl(
        'span',
        'hud-dispatch-lock',
        `Tech Only · ${meta.lockReason ?? 'Hardware'}`,
      );
      row.append(info, lockBadge);
    }

    list.append(row);
  }

  const footer = createEl('div', 'hud-dispatch-footer');
  const resetBtn = createEl('button', 'hud-btn hud-dispatch-reset-btn', 'Reset Defaults');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => callbacks.onResetDefaults());
  footer.append(resetBtn);

  panel.append(triageBox, list, footer);

  function update(state: SimState): void {
    triageEnabled = isAttendantFirstDispatchEnabled(state);
    triageBtn.textContent = triageEnabled ? 'ON' : 'OFF';
    triageBtn.setAttribute('aria-pressed', String(triageEnabled));

    const map = getEffectiveAttendantResponsibilities(state);
    for (const [faultId, ref] of rowRefs.entries()) {
      const isAtt = Boolean(map[faultId]);
      ref.attBtn.setAttribute('aria-pressed', String(isAtt));
      ref.techBtn.setAttribute('aria-pressed', String(!isAtt));
    }
  }

  return { element: panel, update };
}
