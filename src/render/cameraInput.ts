import Phaser from 'phaser';
import { CAMERA_LIMITS } from './iso';

const TWIST_THRESHOLD_RAD = Math.PI / 4;

export interface CameraInputCallbacks {
  onTap: (sx: number, sy: number) => void;
  onEscape: () => void;
  onPan: (dx: number, dy: number) => void;
  onZoomAt: (zoomFactor: number, screenX: number, screenY: number) => void;
  onRotate: (step: -1 | 1) => void;
  onToggleProjection?: () => void;
  onReset: () => void;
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
  private lastPinchMid: { x: number; y: number } | null = null;
  private lastPinchAngle: number | null = null;
  private twistAccumRad = 0;
  private panKeys: PanKeys = {};

  constructor(scene: Phaser.Scene, callbacks: CameraInputCallbacks) {
    this.scene = scene;
    this.callbacks = callbacks;

    scene.input.addPointer(1);
    scene.input.mouse?.disableContextMenu();
    scene.input.on('pointerdown', this.handlePointerDown, this);
    scene.input.on('pointermove', this.handlePointerMove, this);
    scene.input.on('pointerup', this.handlePointerUp, this);
    scene.input.on('pointerupoutside', this.handlePointerUpOutside, this);
    scene.input.on('wheel', this.handleWheel, this);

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

  private handleEscape(): void { this.callbacks.onEscape(); }
  private handleRotateLeft(): void { this.callbacks.onRotate(-1); }
  private handleRotateRight(): void { this.callbacks.onRotate(1); }
  private handleToggleProjection(): void { this.callbacks.onToggleProjection?.(); }
  private handleReset(): void { this.callbacks.onReset(); }

  private isCanvasElement(el: unknown): boolean {
    return el === this.scene.game.canvas;
  }

  private handleWheel(
    pointer: Phaser.Input.Pointer,
    _objs: Phaser.GameObjects.GameObject[],
    _dx: number,
    dy: number,
  ): void {
    if (pointer.event && !this.isCanvasElement(pointer.event.target)) return;
    const factor = dy > 0 ? 0.88 : 1.14;
    this.callbacks.onZoomAt(factor, pointer.x, pointer.y);
  }

  private getActivePointers(): Phaser.Input.Pointer[] {
    return this.scene.input.manager.pointers.filter((p) => p.isDown && this.isCanvasElement(p.downElement));
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (!this.isCanvasElement(pointer.downElement)) return;
    const active = this.getActivePointers();
    if (active.length >= 2) {
      this.isDragging = true;
      this.dragOrigin = null;
      this.lastPinchDist = Math.hypot(active[1].x - active[0].x, active[1].y - active[0].y);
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
    this.lastPinchMid = null;
    this.lastPinchAngle = null;
    this.twistAccumRad = 0;
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    const active = this.getActivePointers();
    if (active.length >= 2) {
      const dist = Math.hypot(active[1].x - active[0].x, active[1].y - active[0].y);
      const angle = Math.atan2(active[1].y - active[0].y, active[1].x - active[0].x);
      const midX = (active[0].x + active[1].x) / 2;
      const midY = (active[0].y + active[1].y) / 2;
      if (this.lastPinchMid !== null) {
        this.callbacks.onPan(midX - this.lastPinchMid.x, midY - this.lastPinchMid.y);
      }
      if (this.lastPinchDist !== null && this.lastPinchDist > 1) {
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
      return;
    }

    if (!pointer.isDown || !this.dragOrigin || !this.isCanvasElement(pointer.downElement)) return;
    if (Math.hypot(pointer.x - this.dragOrigin.x, pointer.y - this.dragOrigin.y) > CAMERA_LIMITS.dragThresholdPx) {
      this.isDragging = true;
    }
    if (this.isDragging) {
      this.callbacks.onPan(pointer.x - this.dragOrigin.lastX, pointer.y - this.dragOrigin.lastY);
      this.dragOrigin.lastX = pointer.x;
      this.dragOrigin.lastY = pointer.y;
    }
  }

  private handlePointerUpOutside(): void {
    this.lastPinchDist = null;
    this.lastPinchMid = null;
    this.lastPinchAngle = null;
    this.twistAccumRad = 0;
    if (this.getActivePointers().length === 0) {
      this.dragOrigin = null;
      this.isDragging = false;
    }
  }

  private handlePointerUp(pointer: Phaser.Input.Pointer): void {
    const hadOrigin = this.dragOrigin !== null;
    const wasDragging = this.isDragging;
    this.lastPinchDist = null;
    this.lastPinchMid = null;
    this.lastPinchAngle = null;
    this.twistAccumRad = 0;
    if (this.getActivePointers().length === 0) {
      this.dragOrigin = null;
      this.isDragging = false;
    }
    const isPrimaryTap = pointer.wasTouch || pointer.button === 0;
    if (
      hadOrigin &&
      !wasDragging &&
      isPrimaryTap &&
      this.isCanvasElement(pointer.downElement) &&
      this.isCanvasElement(pointer.upElement)
    ) {
      this.callbacks.onTap(pointer.x, pointer.y);
    }
  }
}
