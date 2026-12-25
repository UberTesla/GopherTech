import { playEventSfx } from '../audio/sfx';
import type { DeepActionResult } from '../sim/deepDiagnostics';
import { getDeepFaultCluster, getRelevantDeepActionIdsForSuspect } from '../sim/faultCatalog';
import type { DiagnosticCase, DiagnosticStage } from '../sim/types';
import type { CabinetInspectorData } from './inspector';
import { PART_LABELS } from './partsPanel';

const STAGES: readonly { id: DiagnosticStage; label: string }[] = [
  { id: 'triage', label: '1. Triage' },
  { id: 'isolate', label: '2. Isolate' },
  { id: 'repair', label: '3. Repair' },
  { id: 'verify', label: '4. Verify' },
];

const STAGE_ORDER: readonly DiagnosticStage[] = ['triage', 'isolate', 'repair', 'verify'];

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

export interface DiagnosticV2ViewController {
  readonly element: HTMLDivElement;
  render: (data: CabinetInspectorData, dc: DiagnosticCase) => void;
}

export function createDiagnosticV2View(callbacks: {
  onRunDeepAction: (machineId: string, actionId: string) => DeepActionResult;
  onAnnounce: (msg: string) => void;
  onAfterAction: () => void;
}): DiagnosticV2ViewController {
  const root = createEl('div', 'hud-diag-v2');
  const progressBar = createEl('div', 'hud-diag-stages');
  const badgesRow = createEl('div', 'hud-diag-v2-badges');
  const symptomBox = createEl('div', 'hud-diag-meta');
  const symptomText = createEl('p', 'hud-diag-symptom', '');
  const suspectsWrap = createEl('div', 'hud-diag-suspects');
  symptomBox.append(createEl('span', 'hud-diag-section-label', 'Reported Symptom (Workbench v2)'), symptomText, suspectsWrap);
  const mainGrid = createEl('div', 'hud-diag-v2-main');
  const actionsWrap = createEl('div', 'hud-diag-v2-actions');
  const cluesWrap = createEl('div', 'hud-diag-section hud-diag-log-col');
  cluesWrap.append(createEl('span', 'hud-diag-section-label', 'Case Notes Feed'));
  const cluesList = createEl('ul', 'hud-diag-log');
  cluesWrap.append(cluesList);
  mainGrid.append(cluesWrap, actionsWrap);

  root.append(progressBar, badgesRow, symptomBox, mainGrid);

  let lastSig = '';
  let activeMachineId = '';
  let lastMachineId = '';
  let hoveredSuspectId: string | null = null;
  let pinnedSuspectId: string | null = null;
  let currentDc: DiagnosticCase | null = null;
  const actionButtons = new Map<string, HTMLButtonElement>();
  const suspectPills = new Map<string, HTMLButtonElement>();
  let stageGroups: Array<{ group: HTMLDivElement; actionIds: string[] }> = [];

  const clearFilterBtn = createEl('button', 'hud-diag-suspect-clear', 'Show All');
  clearFilterBtn.type = 'button';
  clearFilterBtn.hidden = true;
  clearFilterBtn.dataset.tooltip = 'Clear suspect filter and show all steps';
  clearFilterBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    pinnedSuspectId = null;
    if (currentDc) applySuspectState(currentDc);
  });

  function applySuspectState(dc: DiagnosticCase): void {
    for (const [id, pill] of suspectPills.entries()) {
      const isPinned = pinnedSuspectId !== null && id === pinnedSuspectId;
      const isHovered = pinnedSuspectId === null && hoveredSuspectId !== null && id === hoveredSuspectId;
      if (isPinned) pill.dataset.pinned = 'true';
      else delete pill.dataset.pinned;
      if (isHovered) pill.dataset.hovered = 'true';
      else delete pill.dataset.hovered;
      pill.setAttribute('aria-pressed', String(isPinned));
    }
    clearFilterBtn.hidden = pinnedSuspectId === null;

    if (pinnedSuspectId !== null) {
      const related = new Set(getRelevantDeepActionIdsForSuspect(dc.symptomId, pinnedSuspectId));
      for (const [id, btn] of actionButtons.entries()) {
        if (related.has(id)) {
          btn.dataset.related = 'true';
          delete btn.dataset.filteredOut;
        } else {
          delete btn.dataset.related;
          btn.dataset.filteredOut = 'true';
        }
      }
      for (const sg of stageGroups) {
        sg.group.hidden = !sg.actionIds.some((id) => related.has(id));
      }
      return;
    }

    for (const sg of stageGroups) {
      sg.group.hidden = false;
    }
    for (const btn of actionButtons.values()) {
      delete btn.dataset.filteredOut;
    }
    if (hoveredSuspectId === null) {
      for (const btn of actionButtons.values()) delete btn.dataset.related;
      return;
    }
    const related = new Set(getRelevantDeepActionIdsForSuspect(dc.symptomId, hoveredSuspectId));
    for (const [id, btn] of actionButtons.entries()) {
      btn.dataset.related = related.has(id) ? 'true' : 'dim';
    }
  }

  function render(data: CabinetInspectorData, dc: DiagnosticCase): void {
    activeMachineId = data.machine.id;
    currentDc = dc;
    if (data.machine.id !== lastMachineId) {
      lastMachineId = data.machine.id;
      pinnedSuspectId = null;
      hoveredSuspectId = null;
    }
    if (pinnedSuspectId !== null && !dc.remainingSuspectIds.includes(pinnedSuspectId)) {
      pinnedSuspectId = null;
    }
    const cluster = getDeepFaultCluster(dc.symptomId);
    const sig = `${data.machine.id}|${dc.symptomId}|${dc.stage}|${dc.stepsTaken.join(',')}|${dc.clues.length}|${dc.remainingSuspectIds.join(',')}|${dc.intermittent ? 1 : 0}|${dc.disputedJackpot ? 1 : 0}|${dc.gamingClearedDispute ? 1 : 0}|${dc.soaked ? 1 : 0}|${dc.stumpedByTechId ?? ''}|${data.debugRevealHiddenCause ? 1 : 0}|${data.partsInventory.POWER_SUPPLY.good},${data.partsInventory.BILL_VALIDATOR.good},${data.partsInventory.PRINTER_PAPER.good},${data.partsInventory.TOUCHSCREEN.good},${data.partsInventory.BUTTON_PACK.good}`;
    if (sig === lastSig) return;
    lastSig = sig;

    // 4-step stage bar
    progressBar.replaceChildren();
    const curIdx = STAGE_ORDER.indexOf(dc.stage);
    for (let i = 0; i < STAGES.length; i += 1) {
      const s = STAGES[i];
      const pill = createEl('span', 'hud-diag-stage-pill', s.label);
      pill.dataset.state = i < curIdx ? 'done' : i === curIdx ? 'active' : 'pending';
      progressBar.append(pill);
    }

    // Status badges
    badgesRow.replaceChildren();
    if (dc.isRepeatCall) {
      badgesRow.append(createEl('span', 'hud-diag-v2-badge hud-v2-repeat', `REPEAT CALL ×${Math.max(1, dc.repeatCount)}`));
    }
    if (dc.stumpedByTechId) {
      badgesRow.append(createEl('span', 'hud-diag-v2-badge hud-v2-stumped', 'STUMPED'));
    }
    if (dc.intermittent) {
      badgesRow.append(createEl('span', 'hud-diag-v2-badge hud-v2-intermittent', dc.soaked ? 'INTERMITTENT (SOAKED)' : 'INTERMITTENT'));
    }
    if (dc.disputedJackpot && !dc.gamingClearedDispute) {
      badgesRow.append(createEl('span', 'hud-diag-v2-badge hud-v2-disputed', '⚠ DISPUTED JACKPOT — HOLD FOR GAMING'));
    }
    badgesRow.hidden = badgesRow.children.length === 0;

    symptomText.textContent = `${cluster.displayTitle}: ${cluster.symptomText}`;

    // Suspect Checklist
    const remSet = new Set(dc.remainingSuspectIds);
    suspectsWrap.replaceChildren();
    suspectPills.clear();
    suspectsWrap.append(createEl('span', 'hud-diag-suspects-lbl', 'Suspects:'));
    for (const rc of cluster.rootCauses) {
      const isTrue = rc.id === dc.hiddenRootCauseId;
      const reveal = Boolean(data.debugRevealHiddenCause && isTrue);
      const pill = createEl(
        'button',
        'hud-diag-suspect-pill',
        reveal ? `★ ${rc.label} (TRUE)` : rc.label,
      );
      pill.type = 'button';
      pill.setAttribute('aria-pressed', String(pinnedSuspectId === rc.id));
      pill.dataset.tooltip = 'Click to filter & pin steps for this suspect';
      pill.dataset.eliminated = String(!remSet.has(rc.id));
      if (dc.remainingSuspectIds.length === 1 && remSet.has(rc.id)) pill.dataset.confirmed = 'true';
      if (reveal) pill.dataset.revealed = 'true';
      pill.addEventListener('click', (e) => {
        e.stopPropagation();
        pinnedSuspectId = pinnedSuspectId === rc.id ? null : rc.id;
        applySuspectState(dc);
      });
      pill.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'touch') return;
        hoveredSuspectId = rc.id;
        if (pinnedSuspectId === null) applySuspectState(dc);
      });
      pill.addEventListener('pointerleave', () => {
        hoveredSuspectId = null;
        if (pinnedSuspectId === null) applySuspectState(dc);
      });
      pill.addEventListener('focus', () => {
        hoveredSuspectId = rc.id;
        if (pinnedSuspectId === null) applySuspectState(dc);
      });
      pill.addEventListener('blur', () => {
        hoveredSuspectId = null;
        if (pinnedSuspectId === null) applySuspectState(dc);
      });
      suspectPills.set(rc.id, pill);
      suspectsWrap.append(pill);
    }
    suspectsWrap.append(clearFilterBtn);

    // Grouped stage actions
    actionsWrap.replaceChildren();
    actionButtons.clear();
    stageGroups = [];
    const clueTags = dc.clues.map((c) => c.tag);
    for (const stage of STAGES) {
      const stageActions = cluster.actions.filter((a) => a.stage === stage.id);
      if (stageActions.length === 0) continue;
      const group = createEl('div', 'hud-diag-section');
      group.append(createEl('span', 'hud-diag-section-label', stage.label));
      const list = createEl('div', 'hud-diag-actions');
      const actionIds: string[] = [];
      for (const action of stageActions) {
        actionIds.push(action.id);
        const done = dc.stepsTaken.includes(action.id);
        const locked = Boolean(action.requiresClues?.some((r) => !clueTags.includes(r)));
        const btn = createEl('button', 'hud-diag-action-btn');
        btn.type = 'button';
        btn.disabled = done || locked;

        const labelSpan = createEl('span', 'hud-diag-action-label', action.label);
        btn.append(labelSpan);

        const timeTag = createEl('span', 'hud-diag-meta-tag', `${action.durationSec}s`);
        btn.append(timeTag);

        if (action.requiredPart) {
          const stock = data.partsInventory[action.requiredPart].good;
          const pTag = createEl('span', 'hud-diag-meta-tag', `${PART_LABELS[action.requiredPart]} (${stock})`);
          pTag.dataset.tone = stock > 0 ? 'ok' : 'bad';
          btn.append(pTag);
        } else if (action.stage === 'repair' && !action.isResetKey) {
          btn.append(createEl('span', 'hud-diag-meta-tag', '$0'));
        }

        const sev = createEl('span', 'hud-diag-sev-pill', action.riskTier.toUpperCase());
        sev.dataset.severity = action.riskTier;
        btn.append(sev);

        if (action.isResetKey && dc.disputedJackpot && !dc.gamingClearedDispute) {
          btn.dataset.tooltip = 'WARNING: Turning reset key before Gaming spoils disputed jackpot evidence!';
          btn.append(createEl('span', 'hud-diag-action-badge', 'TRAP!'));
        } else if (action.stage === 'repair' && action.requiredPart && dc.remainingSuspectIds.length > 1) {
          btn.dataset.tooltip = 'Early blind swap increases breakage risk while multiple suspects remain';
        } else if (locked) {
          btn.dataset.tooltip = 'Complete prerequisite triage/isolate step first';
        }

        if (done) {
          const b = createEl('span', 'hud-diag-action-badge', 'Done');
          b.dataset.status = 'ok';
          btn.append(b);
        }

        btn.addEventListener('click', () => {
          const res = callbacks.onRunDeepAction(activeMachineId, action.id);
          if (res.status === 'broken_part' || res.status === 'blocked_part' || res.status === 'blocked_seal' || res.status === 'disputed_violation') {
            playEventSfx('error');
          } else if (res.status === 'false_negative') {
            playEventSfx('warn');
          } else if (res.status === 'confirmed' || res.status === 'repaired' || res.status === 'soaked') {
            playEventSfx('cash');
          } else {
            playEventSfx('repair');
          }
          callbacks.onAnnounce(res.message);
          lastSig = '';
          callbacks.onAfterAction();
        });

        actionButtons.set(action.id, btn);
        list.append(btn);
      }
      group.append(list);
      stageGroups.push({ group, actionIds });
      actionsWrap.append(group);
    }
    applySuspectState(dc);

    // Case Notes Feed
    cluesList.replaceChildren();
    if (dc.clues.length === 0) {
      cluesList.append(createEl('li', 'hud-diag-log-empty', 'No case notes yet. Start with a Triage step above.'));
    } else {
      const reversed = [...dc.clues].reverse();
      for (let i = 0; i < reversed.length; i += 1) {
        const clue = reversed[i];
        const li = createEl('li', 'hud-diag-log-item');
        li.dataset.status = clue.isFalseNegative ? 'red_herring' : clue.tag === 'secondary_damage' ? 'blocked_part' : 'ok';
        if (i === 0) li.dataset.latest = 'true';
        const head = createEl('div', 'hud-diag-log-head');
        head.append(
          createEl('span', 'hud-diag-log-label', clue.stage.toUpperCase()),
          createEl('span', 'hud-diag-log-tag', clue.isFalseNegative ? 'COLD CHECK' : clue.tag === 'secondary_damage' ? 'DAMAGE' : 'CLUE'),
        );
        li.append(head, createEl('p', 'hud-diag-log-text', clue.text));
        cluesList.append(li);
      }
      cluesList.scrollTop = 0;
    }
  }

  return { element: root, render };
}
