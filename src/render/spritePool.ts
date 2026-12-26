import type Phaser from 'phaser';
import type { ResolvedSpriteRef } from './proceduralSprites';

export interface SpritePlaceOptions {
  readonly scale?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly flipX?: boolean;
  readonly alpha?: number;
  readonly tint?: number;
}

/**
 * Reusable Phaser Image pool to avoid per-frame object allocation churn.
 */
export class SpritePool {
  private readonly scene: Phaser.Scene;
  private readonly images: Phaser.GameObjects.Image[] = [];
  private cursor = 0;

  private readonly debugLabels: Phaser.GameObjects.Text[] = [];
  private debugCursor = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  public beginFrame(): void {
    this.cursor = 0;
  }

  public place(
    ref: ResolvedSpriteRef,
    x: number,
    y: number,
    depth: number,
    opts?: SpritePlaceOptions,
  ): Phaser.GameObjects.Image {
    let img = this.images[this.cursor];
    if (!img) {
      img = this.scene.add.image(x, y, ref.textureKey, ref.frame);
      this.images.push(img);
    } else {
      if (ref.frame !== undefined) {
        img.setTexture(ref.textureKey, ref.frame);
      } else {
        img.setTexture(ref.textureKey);
      }
      img.setPosition(x, y);
    }
    img
      .setVisible(true)
      .setOrigin(ref.originX, ref.originY)
      .setDepth(depth)
      .setScale(opts?.scaleX ?? opts?.scale ?? 1, opts?.scaleY ?? opts?.scale ?? 1)
      .setFlipX(Boolean(opts?.flipX))
      .setAlpha(opts?.alpha ?? 1);
    if (opts?.tint !== undefined) {
      img.setTint(opts.tint);
    } else {
      img.clearTint();
    }
    this.cursor += 1;
    return img;
  }

  public endFrame(): void {
    for (let i = this.cursor; i < this.images.length; i += 1) {
      this.images[i].setVisible(false);
    }
  }

  public beginDebug(): void {
    this.debugCursor = 0;
  }

  public placeDebugText(x: number, y: number, text: string, color = '#7dd3fc'): void {
    let label = this.debugLabels[this.debugCursor];
    if (!label) {
      label = this.scene.add.text(x, y, text, {
        fontFamily: 'ui-monospace, monospace',
        fontSize: '8px',
        color,
        backgroundColor: 'rgba(2, 6, 23, 0.72)',
        padding: { x: 2, y: 1 },
      }).setOrigin(0.5, 0.5).setDepth(3500);
      this.debugLabels.push(label);
    } else {
      label.setText(text).setColor(color).setPosition(x, y).setVisible(true);
    }
    this.debugCursor += 1;
  }

  public endDebug(): void {
    for (let i = this.debugCursor; i < this.debugLabels.length; i += 1) {
      this.debugLabels[i].setVisible(false);
    }
  }

  public hideAll(): void {
    for (const img of this.images) img.setVisible(false);
    for (const lbl of this.debugLabels) lbl.setVisible(false);
  }

  public destroy(): void {
    for (const img of this.images) img.destroy();
    this.images.length = 0;
    for (const lbl of this.debugLabels) lbl.destroy();
    this.debugLabels.length = 0;
  }
}
