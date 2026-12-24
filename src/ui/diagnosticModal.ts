import './diagnosticModal.css';
import { FAULT_META } from './inspector';
import type { CabinetInspectorData } from './inspector';

export interface DiagnosticModalCallbacks {
  onComplete: (machineId: string) => void;
}

export interface DiagnosticModalController {
  readonly element: HTMLDialogElement;
  open: (data: CabinetInspectorData) => void;
  close: () => void;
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

export function createDiagnosticModal(
  callbacks: DiagnosticModalCallbacks,
): DiagnosticModalController {
  let activeMachineId: string | null = null;

  const dialog = document.createElement('dialog');
  dialog.className = 'hud-diag-modal';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'hud-diag-title');

  // Stop canvas taps from leaking while interacting with the modal
  dialog.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
  });

  // Reset returnValue on close so stale values never leak across opens
  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
    activeMachineId = null;
  });

  // Fallback light-dismiss for browsers without <dialog closedby> support
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e: PointerEvent): boolean => {
      if (e.target !== dialog) return false;
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e) && dialog.open) dialog.close();
    });
  }

  const header = createEl('div', 'hud-diag-header');
  const titleEl = createEl('h1', 'hud-diag-title', 'Diagnose & Train');
  titleEl.id = 'hud-diag-title';

  const closeBtn = createEl('button', 'hud-diag-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close diagnostic checklist');
  closeBtn.addEventListener('click', () => dialog.close());
  header.append(titleEl, closeBtn);

  const body = createEl('div', 'hud-diag-body');
  const meta = createEl('div', 'hud-diag-meta');
  const faultEl = createEl('span', 'hud-diag-fault', '');
  const codeEl = createEl('span', 'hud-diag-code', '');
  const symptomEl = createEl('p', 'hud-diag-symptom', '');
  meta.append(faultEl, codeEl, symptomEl);

  const hintEl = createEl('p', 'hud-diag-hint', 'Complete each floor check in order to train the technician.');
  const stepList = createEl('ol', 'hud-diag-steps');
  body.append(meta, hintEl, stepList);
  dialog.append(header, body);

  function open(data: CabinetInspectorData): void {
    const { machine, fault, assignedTechName } = data;
    if (!fault) return;
    activeMachineId = machine.id;

    const metaInfo = FAULT_META[fault.id];
    const techLabel = assignedTechName ? ` · Stumped: ${assignedTechName}` : '';
    titleEl.textContent = `Diagnose ${machine.id.toUpperCase()}`;
    faultEl.textContent = metaInfo.label;
    codeEl.textContent = `${fault.id} · SEV ${fault.severity}${techLabel}`;
    symptomEl.textContent = metaInfo.symptom;

    const steps = fault.diagnosticSteps && fault.diagnosticSteps.length > 0
      ? fault.diagnosticSteps
      : ['Verify fault code', 'Inspect cabinet assembly', 'Confirm repair path'];

    stepList.replaceChildren();
    const inputs: HTMLInputElement[] = [];
    const labels: HTMLLabelElement[] = [];

    steps.forEach((stepText, index) => {
      const li = document.createElement('li');
      const label = createEl('label', 'hud-diag-step');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'hud-diag-checkbox';
      input.disabled = index > 0;
      label.dataset.locked = String(index > 0);
      label.dataset.done = 'false';

      const textSpan = createEl('span', undefined, `${index + 1}. ${stepText}`);
      label.append(input, textSpan);
      li.append(label);
      stepList.append(li);
      inputs.push(input);
      labels.push(label);

      input.addEventListener('change', () => {
        if (!input.checked) return;
        input.disabled = true;
        label.dataset.done = 'true';
        label.dataset.locked = 'false';

        const nextInput = inputs[index + 1];
        const nextLabel = labels[index + 1];
        if (nextInput && nextLabel) {
          nextInput.disabled = false;
          nextLabel.dataset.locked = 'false';
          nextInput.focus();
          return;
        }

        const completedId = activeMachineId;
        dialog.close('completed');
        if (completedId !== null) callbacks.onComplete(completedId);
      });
    });

    if (inputs[0]) inputs[0].setAttribute('autofocus', '');
    if (!dialog.open) dialog.showModal();
    inputs[0]?.focus();
  }

  function close(): void {
    if (dialog.open) dialog.close();
  }

  return { element: dialog, open, close };
}
