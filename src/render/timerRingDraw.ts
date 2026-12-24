import type Phaser from 'phaser';

const START_ANGLE = -Math.PI / 2;
const FULL_CIRCLE = Math.PI * 2;

export function drawWorldTimerRing(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  radius: number,
  ratio: number,
  color: number,
): void {
  const clamped = Math.max(0, Math.min(1, ratio));
  if (clamped <= 0) return;

  // Dark backing disk for contrast over bright sprites/tiles
  g.fillStyle(0x020617, 0.78);
  g.fillCircle(cx, cy, radius + 1.2);

  // Subtle outer track ring
  g.lineStyle(2, 0x475569, 0.55);
  g.strokeCircle(cx, cy, radius);

  const pieRadius = radius * 0.84;
  if (clamped >= 0.999) {
    // Full circle guard so WebGL/Canvas never drops a 2*PI arc
    g.fillStyle(color, 0.3);
    g.fillCircle(cx, cy, pieRadius);
    g.lineStyle(2.2, color, 0.98);
    g.strokeCircle(cx, cy, radius);
    return;
  }

  const endAngle = START_ANGLE + FULL_CIRCLE * clamped;

  // Translucent inner pie-chart wedge
  g.fillStyle(color, 0.3);
  g.beginPath();
  g.slice(cx, cy, pieRadius, START_ANGLE, endAngle, false);
  g.closePath();
  g.fillPath();

  // Crisp outer ring progress arc
  g.lineStyle(2.2, color, 0.98);
  g.beginPath();
  g.arc(cx, cy, radius, START_ANGLE, endAngle, false);
  g.strokePath();
}
