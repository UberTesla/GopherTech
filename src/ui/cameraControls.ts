import { CAMERA_LIMITS } from '../render/iso';

export interface CameraCallbacks {
  onZoom: (delta: number) => void;
  onRotate: (step: -1 | 1) => void;
  onTilt: (delta: number) => void;
  onReset: () => void;
  onRecenter?: () => void;
}

function makeCamButton(label: string, ariaLabel: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'hud-btn hud-ctrl-cam-btn';
  btn.textContent = label;
  btn.setAttribute('aria-label', ariaLabel);
  btn.title = ariaLabel;
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

export function createCameraControls(callbacks: CameraCallbacks): HTMLElement {
  const grid = document.createElement('div');
  grid.className = 'hud-camera-grid';
  grid.setAttribute('role', 'toolbar');
  grid.setAttribute('aria-label', 'Camera controls');
  grid.addEventListener('pointerdown', (e) => e.stopPropagation());

  grid.append(
    makeCamButton('− Zoom', 'Zoom out', () => callbacks.onZoom(-CAMERA_LIMITS.zoomStep)),
    makeCamButton('+ Zoom', 'Zoom in', () => callbacks.onZoom(CAMERA_LIMITS.zoomStep)),
    makeCamButton('⟲ Rot L', 'Rotate left (Q)', () => callbacks.onRotate(-1)),
    makeCamButton('⟳ Rot R', 'Rotate right (E)', () => callbacks.onRotate(1)),
    makeCamButton('▲ Tilt', 'Tilt up (R)', () => callbacks.onTilt(CAMERA_LIMITS.tiltStep)),
    makeCamButton('▼ Tilt', 'Tilt down (F)', () => callbacks.onTilt(-CAMERA_LIMITS.tiltStep)),
    makeCamButton('⌖ Fit', 'Recenter and fit floor', () => (callbacks.onRecenter ?? callbacks.onReset)()),
    makeCamButton('Reset', 'Reset camera angle and zoom (0)', () => callbacks.onReset()),
  );

  return grid;
}
