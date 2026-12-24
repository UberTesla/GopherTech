import Phaser from 'phaser';
import { GameScene, RENDER_CONFIG } from './render/GameScene';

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
