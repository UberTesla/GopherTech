import { getEffectiveCabinetType } from '../sim/cabinetConfig';
import type { Machine, ThemeLicense } from '../sim/types';
import {
  getCompatibleThemesForCabinet,
  getLicenseInventorySummary,
} from '../sim/world/themeLicenses';

export interface InspectorLicenseSectionController {
  readonly element: HTMLElement;
  readonly update: (
    machine: Machine | null,
    licenseInventory: readonly ThemeLicense[],
    cash: number,
  ) => void;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function createInspectorLicenseSection(
  onConvertTheme?: (machineId: string, targetThemeId: string) => void,
): InspectorLicenseSectionController {
  const box = makeEl('div', 'hud-inspector-audit');
  box.dataset.section = 'theme-license';

  const head = makeEl('div', 'hud-audit-row-head');
  const title = makeEl('span', 'hud-audit-row-lbl', 'Theme License');
  const activeBadge = makeEl('span', 'hud-audit-row-badge', '—');
  head.append(title, activeBadge);

  const controls = makeEl('div');
  controls.style.display = 'flex';
  controls.style.gap = '6px';
  controls.style.alignItems = 'center';

  const select = document.createElement('select');
  select.className = 'hud-settings-select';
  select.style.flex = '1';
  select.style.minWidth = '0';
  select.setAttribute('aria-label', 'Convert cabinet theme');

  const convertBtn = makeEl('button', 'hud-btn hud-inspector-btn', 'Convert');
  convertBtn.type = 'button';
  convertBtn.style.whiteSpace = 'nowrap';

  const storageEl = makeEl('div');
  storageEl.style.fontSize = '0.66rem';
  storageEl.style.color = 'var(--hud-muted)';
  storageEl.style.lineHeight = '1.3';

  let currentMachineId: string | null = null;
  let currentMachine: Machine | null = null;
  let currentInventory: readonly ThemeLicense[] = [];
  let currentCash = 0;

  const syncButtonLabel = (): void => {
    if (!currentMachine) {
      convertBtn.textContent = 'Convert';
      convertBtn.setAttribute('aria-disabled', 'true');
      return;
    }
    const targetId = select.value;
    const cabType = getEffectiveCabinetType(currentMachine);
    const compatible = getCompatibleThemesForCabinet(cabType);
    const target = compatible.find((t) => t.id === targetId);
    if (!target || target.id === currentMachine.themeId || currentMachine.pendingInstall || currentMachine.pendingRemoval) {
      convertBtn.textContent = 'Convert';
      convertBtn.setAttribute('aria-disabled', 'true');
      convertBtn.dataset.tooltip = !target
        ? 'Select a compatible theme'
        : target.id === currentMachine.themeId
          ? 'Already active on this cabinet'
          : 'Finish queued install/removal before converting';
      return;
    }
    const ownedCount = currentInventory.filter(
      (lic) => lic.themeId === target.id && lic.compatibleCabinetTypes.includes(cabType),
    ).length;
    if (ownedCount > 0) {
      convertBtn.textContent = 'Free (Owned)';
      convertBtn.setAttribute('aria-disabled', 'false');
      convertBtn.dataset.tooltip = `Swap to ${target.name} using an owned license ($0); current license returns to storage`;
      return;
    }
    const canAfford = currentCash >= target.licensePrice;
    convertBtn.textContent = `Buy ($${target.licensePrice})`;
    convertBtn.setAttribute('aria-disabled', String(!canAfford));
    convertBtn.dataset.tooltip = canAfford
      ? `Buy ${target.name} license for $${target.licensePrice}; current license returns to storage`
      : `Need $${target.licensePrice} to purchase ${target.name} license`;
  };

  select.addEventListener('change', (e) => {
    e.stopPropagation();
    syncButtonLabel();
  });

  convertBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!currentMachineId || convertBtn.getAttribute('aria-disabled') === 'true') return;
    if (!select.value) return;
    onConvertTheme?.(currentMachineId, select.value);
  });

  controls.append(select, convertBtn);
  box.append(head, controls, storageEl);

  const update = (
    machine: Machine | null,
    licenseInventory: readonly ThemeLicense[],
    cash: number,
  ): void => {
    if (!machine) {
      currentMachineId = null;
      currentMachine = null;
      currentInventory = [];
      currentCash = 0;
      box.hidden = true;
      return;
    }

    const switchedMachine = currentMachineId !== machine.id;
    currentMachineId = machine.id;
    currentMachine = machine;
    currentInventory = licenseInventory;
    currentCash = cash;
    box.hidden = false;

    const themeLabel = machine.themeName ?? machine.themeId ?? 'Unassigned';
    activeBadge.textContent = machine.licenseId ? `${themeLabel} · ${machine.licenseId}` : themeLabel;

    const cabType = getEffectiveCabinetType(machine);
    const compatible = getCompatibleThemesForCabinet(cabType);
    const prevValue = select.value;

    const countByTheme = new Map<string, number>();
    for (const lic of licenseInventory) {
      if (lic.compatibleCabinetTypes.includes(cabType)) {
        countByTheme.set(lic.themeId, (countByTheme.get(lic.themeId) ?? 0) + 1);
      }
    }

    const options = compatible.map((t) => {
      const owned = countByTheme.get(t.id) ?? 0;
      const suffix =
        t.id === machine.themeId
          ? ' (Active)'
          : owned > 0
            ? ` — Free (Owned ×${owned})`
            : ` — Buy License ($${t.licensePrice})`;
      return { value: t.id, label: `${t.name}${suffix}` };
    });

    const sig = options.map((o) => `${o.value}:${o.label}`).join('|');
    if (select.dataset.sig !== sig) {
      select.dataset.sig = sig;
      select.innerHTML = '';
      for (const item of options) {
        const opt = document.createElement('option');
        opt.value = item.value;
        opt.textContent = item.label;
        select.append(opt);
      }
    }

    if (!switchedMachine && prevValue && compatible.some((t) => t.id === prevValue)) {
      select.value = prevValue;
    } else {
      const firstOther = compatible.find((t) => t.id !== machine.themeId) ?? compatible[0];
      if (firstOther) select.value = firstOther.id;
    }

    syncButtonLabel();

    const groups = getLicenseInventorySummary(licenseInventory);
    if (groups.length === 0) {
      storageEl.textContent = 'Storage (0): No unused licenses';
    } else {
      const preview = groups
        .slice(0, 4)
        .map((g) => `${g.themeName} ×${g.count}`)
        .join(', ');
      const extra = groups.length > 4 ? ` +${groups.length - 4} more` : '';
      storageEl.textContent = `Storage (${licenseInventory.length}): ${preview}${extra}`;
    }
  };

  return { element: box, update };
}
