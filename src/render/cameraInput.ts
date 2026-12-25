import Phaser from 'phaser';
import { CAMERA_LIMITS } from './iso';

const TWIST_THRESHOLD_RAD = Math.PI / 4;
const PINCH_ZOOM_DEADZONE_PX = 14;
const TRACKPAD_PAN_HOLD_MS = 260;
const TRACKPAD_WHEEL_MAX_DY = 48;
const SUPPORTS_POPOVER =
  typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

export interface CameraInputCallbacks {
  onTap: (sx: number, sy: number, isTouch: boolean) => void;
  onTapStart?: (sx: number, sy: number, isTouch: boolean) => void;
  onRightClick?: (sx: number, sy: number) => void;
  onEscape: () => void;
  onPan: (dx: number, dy: number) => void;
  onZoomAt: (zoomFactor: number, screenX: number, screenY: number) => void;
  onRotate: (step: -1 | 1) => void;
  onToggleProjection?: () => void;
  onReset: () => void;
  onHover?: (screenX: number, screenY: number, clientX: number, clientY: number) => void;
  onHoverLeave?: () => void;
}

interface PanKeys {
  up?: Phaser.Input.Keyboard.Key;
  down?: Phaser.Input.Keyboard.Key;
  left?: Phaser.Input.Keyboard.Key;
  right?: Phaser.Input.Keyboard.Key;
  w?: Phaser.Input.Keyboard.Key;
  s?: Phaser.Input.Keyboard.Key;
  a?: Phaser.Input.Keyboard.Key;
  d?: Phaser.Input.Keyboard.Key;
}

export class IsoCameraInput {
  private readonly scene: Phaser.Scene;
  private readonly callbacks: CameraInputCallbacks;
  private dragOrigin: { x: number; y: number; lastX: number; lastY: number } | null = null;
  private isDragging = false;
  private lastPinchDist: number | null = null;
  private pinchStartDist: number | null = null;
  private pinchZoomUnlocked = false;
  private wasMultiTouch = false;
  private lastPinchMid: { x: number; y: number } | null = null;
  private lastPinchAngle: number | null = null;
  private twistAccumRad = 0;
  private trackpadPanUntilMs = 0;
  private blockCanvasUntilMs = 0;
  private panKeys: PanKeys = {};

  private readonly handleCanvasPointerLeave = (): void => {
    this.callbacks.onHoverLeave?.();
  };

  private readonly handleCanvasWheel = (event: WheelEvent): void => {
    if (event.ctrlKey) {
      event.preventDefault();
    }
  };

  private readonly handleWindowInputCapture = (event: Event): void => {
    const overlayOpen = this.hasOpenOverlay();
    const onCanvas = this.isCanvasElement(event.target);
    if (!overlayOpen && onCanvas) return;

    const isTouch = event.type.startsWith('touch')
      || ('pointerType' in event && (event as PointerEvent).pointerType === 'touch');
    this.blockCanvasUntilMs = Math.max(
      this.blockCanvasUntilMs,
      performance.now() + (isTouch ? 360 : 80),
    );
    if (overlayOpen) {
      this.dragOrigin = null;
      this.isDragging = false;
      this.lastPinchDist = null;
      this.pinchStartDist = null;
      this.pinchZoomUnlocked = false;
      this.wasMultiTouch = false;
      this.lastPinchMid = null;
      this.lastPinchAngle = null;
      this.twistAccumRad = 0;
    }
  };

  constructor(scene: Phaser.Scene, callbacks: CameraInputCallbacks) {
    this.scene = scene;
    this.callbacks = callbacks;

    scene.input.addPointer(2);
    scene.game.canvas.style.touchAction = 'none';
    scene.input.mouse?.disableContextMenu();
    scene.input.on('pointerdown', this.handlePointerDown, this);
    scene.input.on('pointermove', this.handlePointerMove, this);
    scene.input.on('pointerup', this.handlePointerUp, this);
    scene.input.on('pointerupoutside', this.handlePointerUpOutside, this);
    scene.input.on('wheel', this.handleWheel, this);
    window.addEventListener('pointerdown', this.handleWindowInputCapture, { capture: true });
    window.addEventListener('touchstart', this.handleWindowInputCapture, { capture: true });
    window.addEventListener('mousedown', this.handleWindowInputCapture, { capture: true });
    window.addEventListener('click', this.handleWindowInputCapture, { capture: true });
    scene.game.canvas.addEventListener('pointerleave', this.handleCanvasPointerLeave);
    scene.game.canvas.addEventListener('wheel', this.handleCanvasWheel, { passive: false });

    const kb = scene.input.keyboard;
    if (kb) {
      kb.on('keydown-ESC', this.handleEscape, this);
      kb.on('keydown-Q', this.handleRotateLeft, this);
      kb.on('keydown-E', this.handleRotateRight, this);
      kb.on('keydown-T', this.handleToggleProjection, this);
      kb.on('keydown-ZERO', this.handleReset, this);
      kb.on('keydown-HOME', this.handleReset, this);
      this.panKeys = {
        up: kb.addKey(Phaser.Input.Keyboard.KeyCodes.UP),
        down: kb.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN),
        left: kb.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT),
        right: kb.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT),
        w: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W),
        s: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S),
        a: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A),
        d: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      };
    }
  }

  public update(dtSec: number): void {
    if (this.hasOpenOverlay()) return;
    let vx = 0;
    let vy = 0;
    if (this.panKeys.left?.isDown || this.panKeys.a?.isDown) vx += 1;
    if (this.panKeys.right?.isDown || this.panKeys.d?.isDown) vx -= 1;
    if (this.panKeys.up?.isDown || this.panKeys.w?.isDown) vy += 1;
    if (this.panKeys.down?.isDown || this.panKeys.s?.isDown) vy -= 1;
    if (vx === 0 && vy === 0) return;

    const mag = Math.hypot(vx, vy);
    const step = CAMERA_LIMITS.panSpeedPxPerSec * dtSec;
    this.callbacks.onPan((vx / mag) * step, (vy / mag) * step);
  }

  public destroy(): void {
    this.scene.input.off('pointerdown', this.handlePointerDown, this);
    this.scene.input.off('pointermove', this.handlePointerMove, this);
    this.scene.input.off('pointerup', this.handlePointerUp, this);
    this.scene.input.off('pointerupoutside', this.handlePointerUpOutside, this);
    this.scene.input.off('wheel', this.handleWheel, this);
    window.removeEventListener('pointerdown', this.handleWindowInputCapture, { capture: true });
    window.removeEventListener('touchstart', this.handleWindowInputCapture, { capture: true });
    window.removeEventListener('mousedown', this.handleWindowInputCapture, { capture: true });
    window.removeEventListener('click', this.handleWindowInputCapture, { capture: true });
    this.scene.game.canvas.removeEventListener('pointerleave', this.handleCanvasPointerLeave);
    this.scene.game.canvas.removeEventListener('wheel', this.handleCanvasWheel);
    const kb = this.scene.input.keyboard;
    if (kb) {
      kb.off('keydown-ESC', this.handleEscape, this);
      kb.off('keydown-Q', this.handleRotateLeft, this);
      kb.off('keydown-E', this.handleRotateRight, this);
      kb.off('keydown-T', this.handleToggleProjection, this);
      kb.off('keydown-ZERO', this.handleReset, this);
      kb.off('keydown-HOME', this.handleReset, this);
    }
  }

  private handleEscape(): void {
    if (document.querySelector('dialog[open]')) return;
    this.callbacks.onEscape();
  }
  private handleRotateLeft(): void { if (!this.hasOpenOverlay()) this.callbacks.onRotate(-1); }
  private handleRotateRight(): void { if (!this.hasOpenOverlay()) this.callbacks.onRotate(1); }
  private handleToggleProjection(): void { if (!this.hasOpenOverlay()) this.callbacks.onToggleProjection?.(); }
  private handleReset(): void { if (!this.hasOpenOverlay()) this.callbacks.onReset(); }

  private hasOpenOverlay(): boolean {
    if (document.querySelector('dialog[open], .hud-drawer.is-open') !== null) return true;
    return SUPPORTS_POPOVER && document.querySelector('.hud-drawer:popover-open') !== null;
  }

  private isCanvasInputBlocked(): boolean {
    return this.hasOpenOverlay() || performance.now() < this.blockCanvasUntilMs;
  }

  private isCanvasElement(el: unknown): boolean {
    return el === this.scene.game.canvas;
  }

  private handleWheel(
    pointer: Phaser.Input.Pointer,
    _objs: Phaser.GameObjects.GameObject[],
    dx: number,
    dy: number,
  ): void {
    if (this.hasOpenOverlay() || (pointer.event && !this.isCanvasElement(pointer.event.target))) return;
    const wheelEvent = pointer.event as WheelEvent | undefined;
    if (wheelEvent?.ctrlKey) {
      const factor = Math.exp(-dy * 0.01);
      this.callbacks.onZoomAt(factor, pointer.x, pointer.y);
      return;
    }
    const now = performance.now();
    const isTrackpadPan =
      dx !== 0 ||
      ((wheelEvent?.deltaMode ?? 0) === 0 && Math.abs(dy) < TRACKPAD_WHEEL_MAX_DY) ||
      now < this.trackpadPanUntilMs;
    if (isTrackpadPan) {
      this.trackpadPanUntilMs = now + TRACKPAD_PAN_HOLD_MS;
      this.callbacks.onPan(-dx, -dy);
      return;
    }
    const factor = dy > 0 ? 0.88 : 1.14;
    this.callbacks.onZoomAt(factor, pointer.x, pointer.y);
  }

  private getActivePointers(): Phaser.Input.Pointer[] {
    return this.scene.input.manager.pointers.filter((p) => p.isDown && this.isCanvasElement(p.downElement));
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (!this.isCanvasElement(pointer.downElement) || this.isCanvasInputBlocked()) return;
    const active = this.getActivePointers();
    if (active.length >= 2) {
      const dist = Math.hypot(active[1].x - active[0].x, active[1].y - active[0].y);
      this.isDragging = true;
      this.wasMultiTouch = true;
      this.dragOrigin = null;
      this.lastPinchDist = dist;
      this.pinchStartDist = dist;
      this.pinchZoomUnlocked = false;
      this.lastPinchAngle = Math.atan2(active[1].y - active[0].y, active[1].x - active[0].x);
      this.twistAccumRad = 0;
      this.lastPinchMid = {
        x: (active[0].x + active[1].x) / 2,
        y: (active[0].y + active[1].y) / 2,
      };
      return;
    }
    this.dragOrigin = { x: pointer.x, y: pointer.y, lastX: pointer.x, lastY: pointer.y };
    this.isDragging = false;
    this.lastPinchDist = null;
    this.pinchStartDist = null;
    this.pinchZoomUnlocked = false;
    this.wasMultiTouch = false;
    this.lastPinchMid = null;
    this.lastPinchAngle = null;
    this.twistAccumRad = 0;
    if (pointer.wasTouch || pointer.button === 0) {
      this.callbacks.onTapStart?.(pointer.x, pointer.y, pointer.wasTouch);
    }
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    if (this.isCanvasInputBlocked()) {
      this.callbacks.onHoverLeave?.();
      return;
    }
    const active = this.getActivePointers();
    if (active.length >= 2) {
      this.callbacks.onHoverLeave?.();
      const dist = Math.hypot(active[1].x - active[0].x, active[1].y - active[0].y);
      const angle = Math.atan2(active[1].y - active[0].y, active[1].x - active[0].x);
      const midX = (active[0].x + active[1].x) / 2;
      const midY = (active[0].y + active[1].y) / 2;
      if (this.lastPinchMid !== null) {
        this.callbacks.onPan(midX - this.lastPinchMid.x, midY - this.lastPinchMid.y);
      }
      if (!this.pinchZoomUnlocked && this.pinchStartDist !== null) {
        if (Math.abs(dist - this.pinchStartDist) >= PINCH_ZOOM_DEADZONE_PX) {
          this.pinchZoomUnlocked = true;
        }
      }
      if (this.pinchZoomUnlocked && this.lastPinchDist !== null && this.lastPinchDist > 1) {
        this.callbacks.onZoomAt(dist / this.lastPinchDist, midX, midY);
      }
      if (this.lastPinchAngle !== null) {
        let deltaAngle = angle - this.lastPinchAngle;
        if (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
        else if (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
        this.twistAccumRad += deltaAngle;
        if (Math.abs(this.twistAccumRad) >= TWIST_THRESHOLD_RAD) {
          this.callbacks.onRotate(this.twistAccumRad > 0 ? 1 : -1);
          this.twistAccumRad -= Math.sign(this.twistAccumRad) * TWIST_THRESHOLD_RAD;
        }
      }
      this.lastPinchDist = dist;
      this.lastPinchAngle = angle;
      this.lastPinchMid = { x: midX, y: midY };
      this.isDragging = true;
      this.wasMultiTouch = true;
      return;
    }

    if (!pointer.isDown || !this.dragOrigin || !this.isCanvasElement(pointer.downElement)) {
      if (!pointer.isDown && !this.isDragging) {
        const isMouse =
          pointer.event instanceof PointerEvent
            ? pointer.event.pointerType === 'mouse'
            : !pointer.wasTouch;
        if (isMouse && this.isCanvasElement(pointer.event?.target)) {
          const clientX = pointer.event instanceof MouseEvent ? pointer.event.clientX : pointer.x;
          const clientY = pointer.event instanceof MouseEvent ? pointer.event.clientY : pointer.y;
          this.callbacks.onHover?.(pointer.x, pointer.y, clientX, clientY);
        } else {
          this.callbacks.onHoverLeave?.();
        }
      }
      return;
    }
    if (Math.hypot(pointer.x - this.dragOrigin.x, pointer.y - this.dragOrigin.y) > CAMERA_LIMITS.dragThresholdPx) {
      this.isDragging = true;
      this.callbacks.onHoverLeave?.();
    }
    if (this.isDragging) {
      this.callbacks.onPan(pointer.x - this.dragOrigin.lastX, pointer.y - this.dragOrigin.lastY);
      this.dragOrigin.lastX = pointer.x;
      this.dragOrigin.lastY = pointer.y;
    }
  }

  private handlePointerUpOutside(): void {
    this.lastPinchDist = null;
    this.pinchStartDist = null;
    this.pinchZoomUnlocked = false;
    this.lastPinchMid = null;
    this.lastPinchAngle = null;
    this.twistAccumRad = 0;
    if (this.getActivePointers().length === 0) {
      this.dragOrigin = null;
      this.isDragging = false;
      this.wasMultiTouch = false;
    }
  }

  private handlePointerUp(pointer: Phaser.Input.Pointer): void {
    const hadOrigin = this.dragOrigin !== null;
    const wasDragging = this.isDragging;
    const wasMulti = this.wasMultiTouch;
    this.lastPinchDist = null;
    this.pinchStartDist = null;
    this.pinchZoomUnlocked = false;
    this.lastPinchMid = null;
    this.lastPinchAngle = null;
    this.twistAccumRad = 0;
    if (this.getActivePointers().length === 0) {
      this.dragOrigin = null;
      this.isDragging = false;
      this.wasMultiTouch = false;
    }
    const isPrimaryTap = pointer.wasTouch || pointer.button === 0;
    const isRightClick = !pointer.wasTouch && pointer.button === 2;
    if (
      hadOrigin &&
      !wasDragging &&
      !wasMulti &&
      !this.isCanvasInputBlocked() &&
      this.isCanvasElement(pointer.downElement) &&
      this.isCanvasElement(pointer.upElement)
    ) {
      if (isPrimaryTap) this.callbacks.onTap(pointer.x, pointer.y, pointer.wasTouch);
      else if (isRightClick) this.callbacks.onRightClick?.(pointer.x, pointer.y);
    }
  }
}
