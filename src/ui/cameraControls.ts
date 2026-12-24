import { CAMERA_LIMITS } from '../render/iso';

export interface CameraCallbacks {
  onZoom: (delta: number) => void;
  onRotate: (step: -1 | 1) => void;
  onTilt: (delta: number) => void;
  onReset: () => void;
}

function makeCamButton(symbol: string, ariaLabel: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'hud-btn hud-cam-btn';
  btn.textContent = symbol;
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
  const bar = document.createElement('div');
  bar.className = 'hud-camera-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Camera controls');
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());

  bar.append(
    makeCamButton('−', 'Zoom out', () => callbacks.onZoom(-CAMERA_LIMITS.zoomStep)),
    makeCamButton('+', 'Zoom in', () => callbacks.onZoom(CAMERA_LIMITS.zoomStep)),
    makeCamButton('⟲', 'Rotate left (Q)', () => callbacks.onRotate(-1)),
    makeCamButton('⟳', 'Rotate right (E)', () => callbacks.onRotate(1)),
    makeCamButton('▲', 'Tilt up (R)', () => callbacks.onTilt(CAMERA_LIMITS.tiltStep)),
    makeCamButton('▼', 'Tilt down (F)', () => callbacks.onTilt(-CAMERA_LIMITS.tiltStep)),
    makeCamButton('⌖', 'Reset camera (0)', () => callbacks.onReset()),
  );

  return bar;
}
