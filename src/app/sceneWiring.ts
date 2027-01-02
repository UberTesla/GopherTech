import Phaser from 'phaser';
import { getAudioPrefs, playSfx } from '../audio/sfx';
import { GameScene, RENDER_CONFIG } from '../render/GameScene';
import { computeEffectiveDpr } from '../render/graphicsSettings';
import type { GraphicsConfig } from '../render/graphicsSettings';

export function applyGraphicsDomClasses(config: GraphicsConfig): void {
  document.documentElement.classList.toggle('gfx-no-hud-fx', !config.hudEffects);
  document.documentElement.classList.toggle('gfx-reduced-motion', config.reducedMotion);
}

export function bootstrapPhaserGame(
  root: HTMLElement | null,
  gameScene: GameScene,
  initialGraphics: GraphicsConfig,
): Phaser.Game {
  const initCssW = Math.max(1, Math.round(root?.clientWidth || window.innerWidth || 800));
  const initCssH = Math.max(1, Math.round(root?.clientHeight || window.innerHeight || 600));
  const initDpr = computeEffectiveDpr(initialGraphics, window.devicePixelRatio || 1);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'app',
    backgroundColor: RENDER_CONFIG.backgroundHex,
    fps: {
      limit: initialGraphics.fpsCap === 'auto' ? 0 : initialGraphics.fpsCap,
    },
    scale: {
      mode: Phaser.Scale.NONE,
      autoCenter: Phaser.Scale.NO_CENTER,
      width: Math.max(1, Math.round(initCssW * initDpr)),
      height: Math.max(1, Math.round(initCssH * initDpr)),
      zoom: 1 / initDpr,
    },
    scene: [gameScene],
  });

  const syncViewportSize = (dprOverride?: number): void => {
    const cssW = Math.round(root?.clientWidth || window.visualViewport?.width || window.innerWidth);
    const cssH = Math.round(root?.clientHeight || window.visualViewport?.height || window.innerHeight);
    if (cssW <= 0 || cssH <= 0) return;
    const dpr = dprOverride ?? computeEffectiveDpr(gameScene.getGraphicsConfig(), window.devicePixelRatio || 1);
    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    const nextZoom = 1 / dpr;
    const zoomChanged = Math.abs(game.scale.zoom - nextZoom) > 1e-4;
    if (zoomChanged) {
      game.scale.zoom = nextZoom;
    }
    if (game.scale.width !== targetW || game.scale.height !== targetH || zoomChanged) {
      game.scale.resize(targetW, targetH);
    }
    if (game.canvas) {
      game.canvas.style.width = `${cssW}px`;
      game.canvas.style.height = `${cssH}px`;
    }
    game.scale.updateBounds();
  };

  gameScene.setResolutionCapHandler((dpr) => syncViewportSize(dpr));
  syncViewportSize(initDpr);
  window.addEventListener('resize', () => syncViewportSize());
  window.addEventListener('orientationchange', () => window.setTimeout(() => syncViewportSize(), 80));
  document.addEventListener('fullscreenchange', () => window.setTimeout(() => syncViewportSize(), 40));
  window.visualViewport?.addEventListener('resize', () => syncViewportSize());
  if (root && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => syncViewportSize()).observe(root);
  }

  return game;
}

export function registerServiceWorkerIfProd(): void {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
        // Service worker registration is progressive enhancement only.
      });
    });
  }
}

export function playPaFallbackChimeIfNeeded(priority: string): void {
  const prefs = getAudioPrefs();
  if (prefs.paEnabled && prefs.paIntercomFx && !prefs.paVoiceEnabled && priority === 'high') {
    playSfx('pa_chime');
  }
}
