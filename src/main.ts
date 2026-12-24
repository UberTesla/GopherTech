/// <reference types="vite/client" />
import Phaser from 'phaser';
import './ui/styles.css';
import { GameScene, RENDER_CONFIG } from './render/GameScene';
import { hireTech, placeTile, setSpeed } from './sim/world';
import { initHud } from './ui/hud';
import type { PlacementMode } from './ui/hud';

const root = document.getElementById('app');
if (root) {
  root.textContent = '';
  root.style.width = '100vw';
  root.style.height = '100vh';
  root.style.overflow = 'hidden';
  root.style.backgroundColor = RENDER_CONFIG.backgroundHex;
}

document.documentElement.style.margin = '0';
document.documentElement.style.padding = '0';
document.documentElement.style.backgroundColor = RENDER_CONFIG.backgroundHex;
document.body.style.margin = '0';
document.body.style.padding = '0';
document.body.style.overflow = 'hidden';
document.body.style.backgroundColor = RENDER_CONFIG.backgroundHex;

export const gameScene = new GameScene();

let placementMode: PlacementMode = null;

export const hud = initHud({
  initialSpeed: gameScene.getSimState().speed,
  onSetSpeed: (speed) => {
    setSpeed(gameScene.getSimState(), speed);
    gameScene.notifyHud();
  },
  onPlacementModeChange: (mode) => {
    placementMode = mode;
  },
  onHireTech: (name) => {
    const hired = hireTech(gameScene.getSimState(), name);
    gameScene.notifyHud();
    return hired !== null;
  },
});

gameScene.setStatsUpdateHandler((snapshot) => {
  hud.updateHud(snapshot, gameScene.getSimState().tickets);
});

gameScene.setTileClickHandler((pos) => {
  if (placementMode === null) return;
  const placed = placeTile(gameScene.getSimState(), pos.x, pos.y, placementMode);
  if (placed) {
    gameScene.notifyHud();
  } else {
    hud.announce('Cannot place there (occupied or insufficient cash)');
  }
});

export const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  backgroundColor: RENDER_CONFIG.backgroundHex,
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: window.innerWidth,
    height: window.innerHeight,
  },
  scene: [gameScene],
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // Service worker registration is progressive enhancement only.
    });
  });
}
