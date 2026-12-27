import './policiesPanel.css';
import type { AuditReportEntry, AutoCompOnKickMode, AutoRestockMode, FloorPolicies, GamingMoodTier, InspectorStatus, InspectorVisitType, PolicyKey, PrioritySlotCapMode } from '../sim/types';
import { POLICY_TUNING, getGamingMoodTier } from '../sim/policyConfig';
import type { PolicyBandwidthSnapshot } from '../sim/policyConfig';

export interface ComplianceFlaggedMachineItem {
  readonly id: string;
  readonly label: string;
  readonly tag: string;
  readonly tone: 'warn' | 'danger' | 'accent';
}

export interface PoliciesPanelCallbacks {
  onSetPolicy: <K extends PolicyKey>(key: K, value: FloorPolicies[K]) => void;
  onRunInternalAudit: () => void;
  onSweepCoinTests?: () => void;
  onScheduleInspector: (type: InspectorVisitType) => void;
  onDismissInspector?: () => void;
  onFocusMachine?: (machineId: string) => void;
}

export interface PoliciesPanelController {
  readonly element: HTMLElement;
  update: (
    snapshot: PolicyBandwidthSnapshot,
    gamingMood: number,
    waitingForGaming: number,
    internalAuditActive: boolean,
    inspectorStatus?: InspectorStatus,
    canDismiss?: { ok: boolean; reason?: string },
    pendingCoinTests?: number,
    latestInternalAudit?: AuditReportEntry | null,
    flaggedMachines?: readonly ComplianceFlaggedMachineItem[],
  ) => void;
}

interface PolicyMeta {
  readonly key: PolicyKey;
  readonly label: string;
  readonly description: string;
}

const BOOLEAN_POLICY_META: readonly (PolicyMeta & {
  readonly key:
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
    | 'preferGracefulOos';
  readonly cost: number;
})[] = [
  {
    key: 'gamingPriority',
    label: 'Gaming Priority',
    cost: POLICY_TUNING.costs.gamingPriority,
    description: 'Pull highest-tier available tech to escort Gaming when on-site.',
  },
  {
    key: 'strictCoinTest',
    label: 'Strict Coin Test',
    cost: POLICY_TUNING.costs.strictCoinTest,
    description: 'Hard-block reopening any cabinet flagged NEEDS COIN TEST.',
  },
  {
    key: 'zeroToleranceMeal',
    label: 'Zero-Tolerance MEAL',
    cost: POLICY_TUNING.costs.zeroToleranceMeal,
    description: 'Auto-discipline sloppy MEAL sign-offs (Tech 0 stays protected).',
  },
  {
    key: 'payForSkills',
    label: 'Pay for Skills',
    cost: POLICY_TUNING.costs.payForSkills,
    description: 'Auto-promote eligible Tech 0 → Tech I → Tech II (stops at Tech II).',
  },
  {
    key: 'autoPitchPlayersClub',
    label: 'Auto-Pitch Players Club',
    cost: POLICY_TUNING.costs.autoPitchPlayersClub,
    description: 'Attendants pitch Players Club to happy anonymous guests.',
  },
  {
    key: 'batchCoinTest',
    label: 'Batch Coin Test',
    cost: POLICY_TUNING.costs.batchCoinTest,
    description: 'Unlock Sweep Coin Tests button to queue all flagged cabinets at once.',
  },
  {
    key: 'autoBatchGaming',
    label: 'Auto-Batch Gaming',
    cost: POLICY_TUNING.costs.autoBatchGaming,
    description: 'Stage sealed cabinets OOS — AWAITING GAMING until 2+ jobs batch.',
  },
  {
    key: 'autoInternalAudit',
    label: 'Auto-Audit (Grave)',
    cost: POLICY_TUNING.costs.autoInternalAudit,
    description: 'Auto-run Internal Audit at the start of every Graveyard shift.',
  },
  {
    key: 'diagnosticFirst',
    label: 'Diagnostic First',
    cost: POLICY_TUNING.costs.diagnosticFirst,
    description: 'Junior techs take longer diagnosing to sharply reduce broken parts.',
  },
  {
    key: 'highLimitPriority',
    label: 'High-Limit Priority',
    cost: POLICY_TUNING.costs.highLimitPriority,
    description: 'Prioritize High Limit faults and jackpots ahead of equal-severity cabs.',
  },
  {
    key: 'autoPairTrainees',
    label: 'Auto-Pair Trainees',
    cost: POLICY_TUNING.costs.autoPairTrainees,
    description: 'Pair Tech 0 / shadowing techs with an idle Tech II or Lead on risky calls.',
  },
  {
    key: 'preferGracefulOos',
    label: 'Prefer Graceful OOS',
    cost: POLICY_TUNING.costs.preferGracefulOos,
    description: 'Wait for seated guests to finish before placing cabinets OOS for routine maintenance or audits.',
  },
];

const COMP_MODES: readonly { value: AutoCompOnKickMode; label: string; cost: number }[] = [
  { value: 'off', label: 'Off', cost: 0 },
  { value: 'vip', label: 'VIP', cost: 1 },
  { value: 'all', label: 'All', cost: 2 },
];

const RESTOCK_MODES: readonly { value: AutoRestockMode; label: string; cost: number }[] = [
  { value: 'off', label: 'Off', cost: 0 },
  { value: 'standard', label: 'Std', cost: 1 },
  { value: 'rush_critical', label: 'Rush HL', cost: 2 },
];

const SLOT_CAP_MODES: readonly { value: PrioritySlotCapMode; label: string; cost: number }[] = [
  { value: 'base', label: '3', cost: POLICY_TUNING.costs.prioritySlotCap.base },
  { value: 'expanded', label: '4', cost: POLICY_TUNING.costs.prioritySlotCap.expanded },
  { value: 'full', label: 'Full', cost: POLICY_TUNING.costs.prioritySlotCap.full },
];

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

function formatMoodTierLabel(tier: GamingMoodTier): string {
  if (tier === 'cooperative') return 'Cooperative';
  if (tier === 'cautious') return 'Cautious';
  return 'Annoyed';
}

export function createPoliciesPanel(callbacks: PoliciesPanelCallbacks): PoliciesPanelController {
  const panel = createEl('section', 'hud-policies-panel');
  panel.setAttribute('aria-label', 'Floor policies and compliance');
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());

  // Bandwidth header
  const bwBox = createEl('div', 'hud-policies-bw');
  const bwHead = createEl('div', 'hud-policies-bw-head');
  const bwLabel = createEl('span', 'hud-policies-bw-label', 'Bandwidth: 0 / 0');
  const bwHint = createEl('span', 'hud-policies-bw-hint', 'T2 +1 · Lead/Bench +2');
  bwHead.append(bwLabel, bwHint);
  const bwBar = document.createElement('progress');
  bwBar.className = 'hud-progress hud-policies-bw-bar';
  bwBar.max = 1;
  bwBar.value = 0;
  const bwWarn = createEl(
    'p',
    'hud-policies-warn',
    'Over bandwidth — excess policies temporarily paused. Reinstate or promote senior staff.',
  );
  bwWarn.hidden = true;
  bwBox.append(bwHead, bwBar, bwWarn);

  const list = createEl('div', 'hud-policies-list');
  const boolRows = new Map<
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
    { row: HTMLDivElement; toggleBtn: HTMLButtonElement; pausedBadge: HTMLSpanElement; value: boolean }
  >();

  for (const meta of BOOLEAN_POLICY_META) {
    const row = createEl('div', 'hud-policy-row');
    const info = createEl('div', 'hud-policy-info');
    const head = createEl('div', 'hud-policy-head');
    const title = createEl('span', 'hud-policy-title', meta.label);
    const costBadge = createEl('span', 'hud-policy-cost', `BW ${meta.cost}`);
    const pausedBadge = createEl('span', 'hud-policy-paused', 'PAUSED');
    pausedBadge.hidden = true;
    head.append(title, costBadge, pausedBadge);
    info.append(head, createEl('p', 'hud-policy-desc', meta.description));

    const toggleBtn = createEl('button', 'hud-btn hud-policy-toggle', 'OFF');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-pressed', 'false');
    const ref = { row, toggleBtn, pausedBadge, value: false };
    toggleBtn.addEventListener('click', () => {
      callbacks.onSetPolicy(meta.key, !ref.value);
    });
    boolRows.set(meta.key, ref);

    row.append(info, toggleBtn);
    list.append(row);
  }

  // Segmented: Auto-Comp on Kick
  const compRow = createEl('div', 'hud-policy-row hud-policy-row-stack');
  const compHead = createEl('div', 'hud-policy-head');
  const compPaused = createEl('span', 'hud-policy-paused', 'PAUSED');
  compPaused.hidden = true;
  compHead.append(
    createEl('span', 'hud-policy-title', 'Auto-Comp on Kick'),
    createEl('span', 'hud-policy-cost', 'BW 0/1/2'),
    compPaused,
  );
  const compDesc = createEl(
    'p',
    'hud-policy-desc',
    `Auto-apology comp when ejected (skips if cash < $${POLICY_TUNING.autoCompCashFloor}).`,
  );
  const compGroup = createEl('div', 'hud-policy-seg');
  const compBtns = new Map<AutoCompOnKickMode, HTMLButtonElement>();
  for (const mode of COMP_MODES) {
    const btn = createEl('button', 'hud-btn hud-policy-seg-btn', `${mode.label} (${mode.cost})`);
    btn.type = 'button';
    btn.addEventListener('click', () => callbacks.onSetPolicy('autoCompOnKick', mode.value));
    compBtns.set(mode.value, btn);
    compGroup.append(btn);
  }
  compRow.append(compHead, compDesc, compGroup);
  list.append(compRow);

  // Segmented: Auto-Restock Mode
  const restockRow = createEl('div', 'hud-policy-row hud-policy-row-stack');
  const restockHead = createEl('div', 'hud-policy-head');
  const restockPaused = createEl('span', 'hud-policy-paused', 'PAUSED');
  restockPaused.hidden = true;
  restockHead.append(
    createEl('span', 'hud-policy-title', 'Auto-Restock Mode'),
    createEl('span', 'hud-policy-cost', 'BW 0/1/2'),
    restockPaused,
  );
  const restockDesc = createEl(
    'p',
    'hud-policy-desc',
    'Rush HL triggers Rush orders when a High Limit part hits zero stock.',
  );
  const restockGroup = createEl('div', 'hud-policy-seg');
  const restockBtns = new Map<AutoRestockMode, HTMLButtonElement>();
  for (const mode of RESTOCK_MODES) {
    const btn = createEl('button', 'hud-btn hud-policy-seg-btn', `${mode.label} (${mode.cost})`);
    btn.type = 'button';
    btn.addEventListener('click', () => callbacks.onSetPolicy('autoRestockMode', mode.value));
    restockBtns.set(mode.value, btn);
    restockGroup.append(btn);
  }
  restockRow.append(restockHead, restockDesc, restockGroup);
  list.append(restockRow);

  // Segmented: Priority Slot Cap
  const capRow = createEl('div', 'hud-policy-row hud-policy-row-stack');
  const capHead = createEl('div', 'hud-policy-head');
  const capPaused = createEl('span', 'hud-policy-paused', 'PAUSED');
  capPaused.hidden = true;
  capHead.append(
    createEl('span', 'hud-policy-title', 'Priority Slot Cap'),
    createEl('span', 'hud-policy-cost', 'BW 0/1/2'),
    capPaused,
  );
  const capDesc = createEl(
    'p',
    'hud-policy-desc',
    'Active task priority slots allowed per staff member (3 / 4 / Full).',
  );
  const capGroup = createEl('div', 'hud-policy-seg');
  const capBtns = new Map<PrioritySlotCapMode, HTMLButtonElement>();
  for (const mode of SLOT_CAP_MODES) {
    const btn = createEl('button', 'hud-btn hud-policy-seg-btn', `${mode.label} (${mode.cost})`);
    btn.type = 'button';
    btn.addEventListener('click', () => callbacks.onSetPolicy('prioritySlotCap', mode.value));
    capBtns.set(mode.value, btn);
    capGroup.append(btn);
  }
  capRow.append(capHead, capDesc, capGroup);
  list.append(capRow);

  // Compliance & Internal Audit section
  const compSection = createEl('div', 'hud-policies-compliance');
  const compTitle = createEl('div', 'hud-policy-head');
  const moodBadge = createEl('span', 'hud-gaming-mood-inline', 'Gaming Rep: 75');
  const batchBadge = createEl('span', 'hud-policy-cost', 'Batch: 0');
  compTitle.append(
    createEl('span', 'hud-policy-title', 'Gaming & Compliance'),
    moodBadge,
    batchBadge,
  );
  const compActions = createEl('div', 'hud-policies-audit-actions');
  const auditBtn = createEl('button', 'hud-btn hud-policy-audit-btn', 'Run Internal Audit');
  auditBtn.type = 'button';
  auditBtn.dataset.tooltip = 'Pulls Lead/Tech II to fix MEAL flags, queue coin tests, and buffer Gaming Rep';
  auditBtn.addEventListener('click', () => {
    if (auditBtn.getAttribute('aria-disabled') === 'true') return;
    callbacks.onRunInternalAudit();
  });
  const callGamingBtn = createEl('button', 'hud-btn hud-policy-call-btn', 'Call Gaming');
  callGamingBtn.type = 'button';
  callGamingBtn.dataset.tooltip = 'Schedule a Standard Gaming inspector visit';
  callGamingBtn.addEventListener('click', () => callbacks.onScheduleInspector('STANDARD'));
  const dismissGamingBtn = createEl('button', 'hud-btn hud-policy-call-btn hud-entity-ok-btn', 'Dismiss Gaming');
  dismissGamingBtn.type = 'button';
  dismissGamingBtn.hidden = true;
  dismissGamingBtn.dataset.tooltip = 'Release Gaming early for a Gaming Rep boost';
  dismissGamingBtn.addEventListener('click', () => {
    if (dismissGamingBtn.getAttribute('aria-disabled') === 'true') return;
    callbacks.onDismissInspector?.();
  });
  const auditNoteEl = createEl('p', 'hud-policy-audit-note', '');
  auditNoteEl.hidden = true;
  const sweepBtn = createEl('button', 'hud-btn hud-policy-audit-btn', 'Sweep Coin Tests (0)');
  sweepBtn.type = 'button';
  sweepBtn.addEventListener('click', () => {
    if (sweepBtn.getAttribute('aria-disabled') === 'true') return;
    callbacks.onSweepCoinTests?.();
  });
  const watchlistWrap = createEl('div', 'hud-policies-watchlist');
  watchlistWrap.hidden = true;
  const watchlistHead = createEl('span', 'hud-policy-watchlist-title', 'Flagged Cabinets');
  const watchlistGrid = createEl('div', 'hud-policy-watchlist-grid');
  watchlistWrap.append(watchlistHead, watchlistGrid);
  let lastWatchlistSig = '';

  compActions.append(auditBtn, callGamingBtn, dismissGamingBtn);
  compSection.append(compTitle, compActions, auditNoteEl, sweepBtn, watchlistWrap);

  panel.append(bwBox, list, compSection);

  function update(
    snapshot: PolicyBandwidthSnapshot,
    gamingMood: number,
    waitingForGaming: number,
    internalAuditActive: boolean,
    inspectorStatus: InspectorStatus = 'IDLE',
    canDismiss: { ok: boolean; reason?: string } = { ok: false },
    pendingCoinTests = 0,
    latestInternalAudit: AuditReportEntry | null = null,
    flaggedMachines: readonly ComplianceFlaggedMachineItem[] = [],
  ): void {
    const pausedSet = new Set(snapshot.pausedPolicies);
    bwLabel.textContent = `Bandwidth: ${snapshot.used} / ${snapshot.capacity}`;
    bwLabel.dataset.over = String(snapshot.overBandwidth);
    bwBar.max = Math.max(1, snapshot.capacity);
    bwBar.value = Math.min(snapshot.used, Math.max(1, snapshot.capacity));
    bwBar.dataset.tone = snapshot.overBandwidth
      ? 'high'
      : snapshot.used === snapshot.capacity && snapshot.capacity > 0
        ? 'warn'
        : 'ok';
    bwWarn.hidden = !snapshot.overBandwidth;

    for (const meta of BOOLEAN_POLICY_META) {
      const ref = boolRows.get(meta.key)!;
      const enabled = Boolean(snapshot.configured[meta.key]);
      const paused = pausedSet.has(meta.key);
      ref.value = enabled;
      ref.row.dataset.paused = String(paused);
      ref.pausedBadge.hidden = !paused;
      ref.toggleBtn.textContent = paused ? 'PAUSED' : enabled ? 'ON' : 'OFF';
      ref.toggleBtn.setAttribute('aria-pressed', String(enabled && !paused));
    }

    const compPausedFlag = pausedSet.has('autoCompOnKick');
    compRow.dataset.paused = String(compPausedFlag);
    compPaused.hidden = !compPausedFlag;
    for (const mode of COMP_MODES) {
      const btn = compBtns.get(mode.value)!;
      btn.setAttribute('aria-pressed', String(snapshot.configured.autoCompOnKick === mode.value));
    }

    const restockPausedFlag = pausedSet.has('autoRestockMode');
    restockRow.dataset.paused = String(restockPausedFlag);
    restockPaused.hidden = !restockPausedFlag;
    for (const mode of RESTOCK_MODES) {
      const btn = restockBtns.get(mode.value)!;
      btn.setAttribute('aria-pressed', String(snapshot.configured.autoRestockMode === mode.value));
    }

    const capPausedFlag = pausedSet.has('prioritySlotCap');
    capRow.dataset.paused = String(capPausedFlag);
    capPaused.hidden = !capPausedFlag;
    for (const mode of SLOT_CAP_MODES) {
      const btn = capBtns.get(mode.value)!;
      btn.setAttribute('aria-pressed', String(snapshot.configured.prioritySlotCap === mode.value));
    }

    const roundedMood = Math.round(gamingMood);
    const tier = getGamingMoodTier(roundedMood);
    moodBadge.textContent = `Gaming Rep: ${roundedMood} (${formatMoodTierLabel(tier)})`;
    moodBadge.dataset.tier = tier;
    batchBadge.textContent = `Batch: ${waitingForGaming}`;

    const hasSenior = snapshot.capacity > 0;
    auditBtn.textContent = internalAuditActive ? 'Audit Running...' : 'Run Internal Audit';
    auditBtn.setAttribute('aria-disabled', String(internalAuditActive || !hasSenior));
    if (internalAuditActive) {
      auditBtn.dataset.tooltip = 'An internal compliance audit is already in progress';
    } else if (!hasSenior) {
      auditBtn.dataset.tooltip = 'Requires an active Lead Tech or Tech II';
    } else {
      auditBtn.dataset.tooltip = 'Pulls Lead/Tech II to fix MEAL flags, queue coin tests, and buffer Gaming Rep';
    }

    const onSite = inspectorStatus === 'ON_SITE';
    callGamingBtn.hidden = onSite;
    dismissGamingBtn.hidden = !onSite;
    if (onSite) {
      dismissGamingBtn.setAttribute('aria-disabled', String(!canDismiss.ok));
      dismissGamingBtn.dataset.tooltip = canDismiss.ok
        ? 'Release Gaming early for a Gaming Rep boost'
        : (canDismiss.reason ?? 'Cannot dismiss Gaming right now');
    }

    const escCount = latestInternalAudit?.escalatedToCoinTest ?? 0;
    const fineEscCount = latestInternalAudit?.fineOosEscalated ?? 0;
    auditNoteEl.hidden = escCount <= 0;
    if (escCount > 0) {
      auditNoteEl.textContent = `Last audit escalated ${escCount} cab(s) to Coin Test${fineEscCount > 0 ? ` (${fineEscCount} from fine-OOS)` : ''}.`;
    }

    const batchEnabled = snapshot.effective.batchCoinTest;
    sweepBtn.textContent = `Sweep Coin Tests (${pendingCoinTests})`;
    sweepBtn.setAttribute('aria-disabled', String(!batchEnabled || pendingCoinTests <= 0));
    sweepBtn.dataset.tooltip = !batchEnabled
      ? 'Enable Batch Coin Test policy to sweep coin tests'
      : pendingCoinTests <= 0
        ? 'No unqueued cabinets need a coin test'
        : `Queue coin tests on all ${pendingCoinTests} flagged cabinet(s)`;

    const wSig = flaggedMachines.map((m) => `${m.id}:${m.tag}:${m.tone}`).join('|');
    if (wSig !== lastWatchlistSig) {
      lastWatchlistSig = wSig;
      watchlistWrap.hidden = flaggedMachines.length === 0;
      const btns = flaggedMachines.map((m) => {
        const b = createEl('button', 'hud-btn hud-policy-watch-btn', `${m.label} · ${m.tag}`);
        b.type = 'button';
        b.dataset.tone = m.tone;
        b.dataset.tooltip = `Jump to ${m.label} to inspect or run Audit & Remediate`;
        b.addEventListener('click', () => callbacks.onFocusMachine?.(m.id));
        return b;
      });
      watchlistGrid.replaceChildren(...btns);
    }
  }

  return { element: panel, update };
}
