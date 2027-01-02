import { getRadioReadinessSnapshot, onRadioReadinessChange } from '../../audio/radioAudio';
import type { GraphicsConfig, RenderDiagnostics } from '../../render/graphicsSettings';
import type { DebugSnapshot } from '../../sim/debug';
import type { AudioDebugPanelController } from '../audioDebugPanel';
import type { DebugPanelCallbacks, DebugPanelController } from '../debugPanel';
import type { DrawerManager } from '../hudMenus';

export interface HudDebugDrawersHandle {
  readonly audioDebugDrawer: ReturnType<DrawerManager['createDrawer']> | null;
  readonly debugDrawer: ReturnType<DrawerManager['createDrawer']> | null;
  readonly updateDebug: (
    debug: DebugSnapshot | undefined,
    renderDiag: RenderDiagnostics | undefined,
    preset: GraphicsConfig['preset'],
  ) => void;
  readonly destroy: () => void;
}

export function createHudDebugDrawers(opts: {
  drawers: DrawerManager;
  debugCallbacks: DebugPanelCallbacks | undefined;
  announce: (msg: string) => void;
  onSetRadioEnhancedVoices?: (enabled: boolean) => void;
  onSetRadioRogerBeep?: (style: Parameters<typeof import('../../audio/sfx').setRadioRogerBeep>[0]) => void;
  getRenderDiagnostics?: () => RenderDiagnostics;
  getCurrentPreset: () => GraphicsConfig['preset'];
}): HudDebugDrawersHandle {
  const { drawers, debugCallbacks, announce, getRenderDiagnostics, getCurrentPreset } = opts;
  let destroyed = false;

  const audioDebugDrawer = debugCallbacks
    ? drawers.createDrawer('hud-drawer-audio-lab', 'Deep Audio Lab (Temp)')
    : null;
  let audioDebugPanel: AudioDebugPanelController | null = null;
  let audioDebugPanelPromise: Promise<AudioDebugPanelController | null> | null = null;
  const ensureAudioDebugPanel = (): Promise<AudioDebugPanelController | null> => {
    if (audioDebugPanel) return Promise.resolve(audioDebugPanel);
    if (!audioDebugDrawer) return Promise.resolve(null);
    if (!audioDebugPanelPromise) {
      audioDebugPanelPromise = import('../audioDebugPanel').then(({ createAudioDebugPanel }) => {
        if (destroyed || !audioDebugDrawer) return null;
        const panel = createAudioDebugPanel({
          onAnnounce: (msg) => announce(msg),
          onSetRadioEnhancedVoices: (enabled) => opts.onSetRadioEnhancedVoices?.(enabled),
          onSetRadioRogerBeep: (style) => opts.onSetRadioRogerBeep?.(style),
          onClearRadioCache: () => debugCallbacks?.onClearRadioCache?.(),
        });
        audioDebugDrawer.body.append(panel.element);
        audioDebugPanel = panel;
        return panel;
      });
    }
    return audioDebugPanelPromise;
  };
  const unsubscribeAudioDebugOpen = audioDebugDrawer?.onOpenChange?.((open) => {
    if (open) {
      void ensureAudioDebugPanel().then((panel) => {
        if (!destroyed) panel?.setVisible?.(true);
      });
    } else {
      audioDebugPanel?.setVisible?.(false);
    }
  });

  const debugDrawer = debugCallbacks
    ? drawers.createDrawer('hud-drawer-debug', 'Debug Tools')
    : null;
  let debugPanel: DebugPanelController | null = null;
  let debugPanelPromise: Promise<DebugPanelController | null> | null = null;
  let latestDebugSnapshot: DebugSnapshot | undefined;
  const ensureDebugPanel = (): Promise<DebugPanelController | null> => {
    if (debugPanel) return Promise.resolve(debugPanel);
    if (!debugCallbacks || !debugDrawer) return Promise.resolve(null);
    if (!debugPanelPromise) {
      debugPanelPromise = import('../debugPanel').then(({ createDebugPanel }) => {
        if (destroyed || !debugDrawer) return null;
        const panel = createDebugPanel({
          ...debugCallbacks,
          onOpenAudioDebug: () => {
            audioDebugDrawer?.open();
            debugCallbacks.onOpenAudioDebug?.();
          },
        });
        debugDrawer.body.append(panel.element);
        panel.updateRadioReadiness(getRadioReadinessSnapshot());
        if (latestDebugSnapshot) {
          panel.update(latestDebugSnapshot, getRenderDiagnostics?.(), getCurrentPreset());
        }
        debugPanel = panel;
        return panel;
      });
    }
    return debugPanelPromise;
  };
  const unsubscribeDebugOpen = debugDrawer?.onOpenChange?.((open) => {
    if (open) {
      void ensureDebugPanel().then((panel) => {
        if (!destroyed) panel?.setVisible?.(true);
      });
    } else {
      debugPanel?.setVisible?.(false);
    }
  });
  const unsubscribeRadioReadiness = onRadioReadinessChange((snap) => {
    debugPanel?.updateRadioReadiness(snap);
  });

  return {
    audioDebugDrawer,
    debugDrawer,
    updateDebug(debug, renderDiag, preset) {
      if (debug) latestDebugSnapshot = debug;
      if (debug && debugPanel) {
        debugPanel.update(debug, renderDiag, preset);
      }
    },
    destroy() {
      destroyed = true;
      unsubscribeRadioReadiness();
      unsubscribeAudioDebugOpen?.();
      unsubscribeDebugOpen?.();
      debugPanel?.destroy?.();
      audioDebugPanel?.destroy();
    },
  };
}
