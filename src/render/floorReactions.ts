import type Phaser from 'phaser';
import { manhattanDistance } from '../sim/pathfinding';
import type { GridPos, SimState } from '../sim/types';
import { shouldShowPopup } from './graphicsSettings';
import type { GraphicsConfig } from './graphicsSettings';
import { gridToIso } from './iso';
import type { IsoLayout } from './iso';
import type { SelectedEntityRef } from './GameScene';

export type FloorBurstKind = 'fix_pop' | 'spark_zap' | 'jackpot_fanfare';

export interface StaffHopOffset {
  readonly dy: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: number;
  size: number;
  lifeMs: number;
  maxLifeMs: number;
}

interface DispatchRing {
  gridX: number;
  gridY: number;
  lifeMs: number;
  maxLifeMs: number;
}

interface StaffHopState {
  phase: 'start' | 'travel' | 'arrive';
  elapsedMs: number;
  targetPos: GridPos;
}

interface MicroBarkInstance {
  entityId: string;
  textObj: Phaser.GameObjects.Text;
  elapsedMs: number;
  durationMs: number;
  fallbackPos: GridPos;
}

interface BubbleHitBox {
  sx: number;
  sy: number;
  w: number;
  h: number;
  ref: SelectedEntityRef;
}

const WOBBLE_DURATION_MS = 120;
const HOP_DURATION_MS = 180;
const RING_DURATION_MS = 380;
const BARK_DURATION_MS = 2200;
const MAX_ACTIVE_BARKS = 2;

const BURST_PALETTES: Readonly<Record<FloorBurstKind, readonly number[]>> = {
  fix_pop: [0x2dd4bf, 0xf5b942, 0x86efac],
  spark_zap: [0xf97316, 0xef4444, 0xfef08a],
  jackpot_fanfare: [0xfacc15, 0xfef08a, 0xf59e0b, 0xffffff],
};

const BURST_COUNTS: Readonly<Record<FloorBurstKind, number>> = {
  fix_pop: 8,
  spark_zap: 9,
  jackpot_fanfare: 10,
};

const FAULTED_SEAT_STATES = new Set([
  'FAULTED',
  'OUT_OF_SERVICE',
  'DIAGNOSING',
  'REPAIRING',
  'AWAITING_PART',
  'AWAITING_INSPECTOR',
]);

export class FloorReactionsManager {
  private readonly scene: Phaser.Scene;
  private readonly fxGraphics: Phaser.GameObjects.Graphics;
  private readonly bubblePool = new Map<string, Phaser.GameObjects.Text>();
  private readonly bubbleHitBoxes: BubbleHitBox[] = [];
  private readonly wobbles = new Map<string, number>();
  private readonly wobbleOffsets = new Map<string, number>();
  private readonly hops = new Map<string, StaffHopState>();
  private readonly hopOffsets = new Map<string, StaffHopOffset>();
  private particles: BurstParticle[] = [];
  private rings: DispatchRing[] = [];
  private barks: MicroBarkInstance[] = [];
  private textRes: number;

  constructor(scene: Phaser.Scene, textRes = 1) {
    this.scene = scene;
    this.textRes = textRes;
    this.fxGraphics = scene.add.graphics().setDepth(4900);
  }

  public setTextResolution(dpr: number): void {
    const next = Math.min(2, Math.max(0.75, Number.isFinite(dpr) ? dpr : 1));
    if (Math.abs(next - this.textRes) < 1e-3) return;
    this.textRes = next;
    for (const lbl of this.bubblePool.values()) lbl.setResolution(next);
    for (const bark of this.barks) bark.textObj.setResolution(next);
  }

  public triggerCabinetWobble(machineId: string, graphics: GraphicsConfig): void {
    if (graphics.reducedMotion || graphics.spriteMode === 'minimal') return;
    this.wobbles.set(machineId, WOBBLE_DURATION_MS);
  }

  public spawnFloorBurst(
    gridX: number,
    gridY: number,
    kind: FloorBurstKind,
    layout: IsoLayout,
    graphics: GraphicsConfig,
  ): void {
    if (graphics.reducedMotion || graphics.glowsAndBeacons === 'off') return;
    const { sx, sy } = gridToIso(gridX, gridY, layout);
    const originY = layout.verticalScale === 0 ? sy - 8 * layout.scale : sy - 34 * layout.scale;
    const palette = BURST_PALETTES[kind];
    const count = BURST_COUNTS[kind];
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = kind === 'jackpot_fanfare' ? 58 + Math.random() * 44 : 42 + Math.random() * 34;
      const maxLifeMs = kind === 'jackpot_fanfare' ? 520 : 380;
      this.particles.push({
        x: sx,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (kind === 'jackpot_fanfare' ? 46 : 22),
        color: palette[i % palette.length],
        size: kind === 'jackpot_fanfare' ? 3.2 : 2.6,
        lifeMs: 0,
        maxLifeMs,
      });
    }
  }

  public triggerStaffDispatch(techId: string, targetPos: GridPos, graphics: GraphicsConfig): void {
    if (graphics.reducedMotion || !graphics.characterBob) return;
    this.rings.push({ gridX: targetPos.x, gridY: targetPos.y, lifeMs: 0, maxLifeMs: RING_DURATION_MS });
    this.hops.set(techId, { phase: 'start', elapsedMs: 0, targetPos: { x: targetPos.x, y: targetPos.y } });
  }

  public spawnMicroBark(
    entityId: string,
    text: string,
    state: SimState,
    layout: IsoLayout,
    graphics: GraphicsConfig,
    cssZoom: number,
  ): boolean {
    if (!shouldShowPopup(graphics, 'routine')) return false;
    if (cssZoom < 0.78) return false;
    if (this.barks.length >= MAX_ACTIVE_BARKS) return false;

    const pos = this.findEntityPos(state, entityId) ?? {
      x: Math.floor(state.grid.width / 2),
      y: Math.floor(state.grid.height / 2),
    };
    const pt = gridToIso(pos.x, pos.y, layout);
    const textObj = this.scene.add.text(pt.sx, pt.sy - 62, text, {
      fontFamily: 'system-ui, sans-serif',
      fontSize: '10px',
      fontStyle: 'bold',
      color: '#fef3c7',
      backgroundColor: 'rgba(7, 26, 34, 0.92)',
      padding: { x: 5, y: 2 },
      stroke: '#020617',
      strokeThickness: 2,
    }).setOrigin(0.5, 1).setResolution(this.textRes).setDepth(4950);

    this.barks.push({
      entityId,
      textObj,
      elapsedMs: 0,
      durationMs: BARK_DURATION_MS,
      fallbackPos: { x: pos.x, y: pos.y },
    });
    return true;
  }

  public getCabinetWobbleOffsets(): ReadonlyMap<string, number> {
    return this.wobbleOffsets;
  }

  public getStaffHopOffsets(): ReadonlyMap<string, StaffHopOffset> {
    return this.hopOffsets;
  }

  public pickBubbleAtWorld(worldX: number, worldY: number): SelectedEntityRef | null {
    for (let i = this.bubbleHitBoxes.length - 1; i >= 0; i -= 1) {
      const box = this.bubbleHitBoxes[i];
      if (
        worldX >= box.sx - box.w / 2 - 4 &&
        worldX <= box.sx + box.w / 2 + 4 &&
        worldY >= box.sy - box.h - 4 &&
        worldY <= box.sy + 4
      ) {
        return box.ref;
      }
    }
    return null;
  }

  public update(
    deltaMs: number,
    state: SimState,
    layout: IsoLayout,
    graphics: GraphicsConfig,
    cssZoom: number,
  ): void {
    // 1. Cabinet wobbles
    this.wobbleOffsets.clear();
    if (graphics.reducedMotion || graphics.spriteMode === 'minimal') {
      this.wobbles.clear();
    } else {
      for (const [id, remaining] of this.wobbles.entries()) {
        const next = remaining - deltaMs;
        if (next <= 0) {
          this.wobbles.delete(id);
        } else {
          this.wobbles.set(id, next);
          const progress = 1 - next / WOBBLE_DURATION_MS;
          const amp = (1 - progress) * 4;
          this.wobbleOffsets.set(id, Math.sin(progress * Math.PI * 6) * amp);
        }
      }
    }

    // 2. Staff squash-and-stretch hops
    this.hopOffsets.clear();
    if (graphics.reducedMotion || !graphics.characterBob) {
      this.hops.clear();
    } else {
      for (const [techId, hop] of this.hops.entries()) {
        const tech = state.techs.find((t) => t.id === techId);
        if (!tech) {
          this.hops.delete(techId);
          continue;
        }
        if (hop.phase === 'travel') {
          if (manhattanDistance(tech.pos, hop.targetPos) <= 0.35 || tech.path.length === 0) {
            hop.phase = 'arrive';
            hop.elapsedMs = 0;
          }
          continue;
        }
        hop.elapsedMs += deltaMs;
        if (hop.elapsedMs >= HOP_DURATION_MS) {
          if (hop.phase === 'start') {
            hop.phase = 'travel';
            hop.elapsedMs = 0;
          } else {
            this.hops.delete(techId);
          }
          continue;
        }
        const t = hop.elapsedMs / HOP_DURATION_MS;
        const arc = Math.sin(t * Math.PI);
        const scaleY = t < 0.25 ? 0.86 + t * 0.56 : 1 + arc * 0.14;
        const scaleX = 1 / Math.max(0.8, scaleY);
        this.hopOffsets.set(techId, { dy: -arc * 8, scaleX, scaleY });
      }
    }

    // 3. Particles & dispatch rings
    const g = this.fxGraphics;
    g.clear();
    if (graphics.reducedMotion || graphics.glowsAndBeacons === 'off') {
      this.particles = [];
    } else if (this.particles.length > 0) {
      const dtSec = deltaMs / 1000;
      this.particles = this.particles.filter((p) => {
        p.lifeMs += deltaMs;
        if (p.lifeMs >= p.maxLifeMs) return false;
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.vy += 120 * dtSec;
        const alpha = 1 - p.lifeMs / p.maxLifeMs;
        g.fillStyle(p.color, alpha);
        g.fillCircle(p.x, p.y, p.size * (0.5 + 0.5 * alpha));
        return true;
      });
    }

    if (graphics.reducedMotion || !graphics.characterBob) {
      this.rings = [];
    } else if (this.rings.length > 0) {
      this.rings = this.rings.filter((r) => {
        r.lifeMs += deltaMs;
        if (r.lifeMs >= r.maxLifeMs) return false;
        const t = r.lifeMs / r.maxLifeMs;
        const pt = gridToIso(r.gridX, r.gridY, layout);
        const radX = layout.halfW * (0.35 + 0.65 * t);
        const radY = layout.halfH * (0.35 + 0.65 * t);
        g.lineStyle(2.2 * (1 - t) + 0.6, 0x2dd4bf, (1 - t) * 0.9);
        g.strokeEllipse(pt.sx, pt.sy, radX * 2, radY * 2);
        return true;
      });
    }

    // 4. Micro-barks
    if (graphics.floatingPopups === 'off' || this.barks.length > 0) {
      this.barks = this.barks.filter((b) => {
        b.elapsedMs += deltaMs;
        if (graphics.floatingPopups === 'off' || b.elapsedMs >= b.durationMs) {
          b.textObj.destroy();
          return false;
        }
        const t = b.elapsedMs / b.durationMs;
        const pos = this.findEntityPos(state, b.entityId) ?? b.fallbackPos;
        const pt = gridToIso(pos.x, pos.y, layout);
        const rise = graphics.reducedMotion ? 0 : t * 14;
        const alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
        b.textObj.setPosition(pt.sx, pt.sy - 62 - rise).setAlpha(Math.max(0, alpha)).setVisible(cssZoom >= 0.78);
        return true;
      });
    }

    // 5. Actionable thought bubbles
    this.updateBubbles(state, layout, cssZoom);
  }

  private updateBubbles(state: SimState, layout: IsoLayout, cssZoom: number): void {
    this.bubbleHitBoxes.length = 0;
    const activeIds = new Set<string>();
    const showBubbles = cssZoom >= 0.72;

    if (showBubbles) {
      const machineById = new Map(state.machines.map((m) => [m.id, m]));
      const escalatedTicketIds = new Set(
        state.tickets.filter((t) => t.status !== 'RESOLVED' && t.needsEscalation === true).map((t) => t.id),
      );

      for (const p of state.patrons) {
        const seat = p.targetMachineId ? machineById.get(p.targetMachineId) : undefined;
        let icon: string | null = null;
        if (seat && seat.state === 'JACKPOT_LOCKUP') icon = '💰';
        else if (seat && FAULTED_SEAT_STATES.has(seat.state)) icon = '🔧';
        else if ((p.happiness ?? 75) < 40) icon = '💢';
        else if (p.state === 'LEAVING') icon = '💸';
        else if (
          p.state === 'PLAYING' &&
          (p.happiness ?? 75) < 72 &&
          (p.lastServiceDrinkSec === undefined || state.elapsedSec - p.lastServiceDrinkSec > 75)
        ) {
          icon = '🍸';
        }
        if (!icon) continue;
        const key = `p:${p.id}`;
        activeIds.add(key);
        const pt = gridToIso(p.x, p.y, layout);
        const by = pt.sy - (p.state === 'PLAYING' ? 50 : 46);
        this.placeBubble(key, pt.sx, by, icon, { kind: 'patron', id: p.id });
      }

      for (const t of state.techs) {
        if (t.suspended || t.clockedOut) continue;
        let icon: string | null = null;
        const stumped =
          (t.assignedTicketId !== null && escalatedTicketIds.has(t.assignedTicketId)) ||
          state.machines.some((m) => m.diagnosticCase?.stumpedByTechId === t.id);
        if (stumped) icon = '❓';
        else if (t.stamina < 35 || t.state === 'RESTING') icon = '☕';
        else if (t.pairedWithTechId || (t.shadowRequiredRemaining ?? 0) > 0) icon = '👀';
        else if (t.carriedPart !== null) icon = '📦';
        if (!icon) continue;
        const key = `t:${t.id}`;
        activeIds.add(key);
        const pt = gridToIso(t.pos.x, t.pos.y, layout);
        const by = pt.sy - 62;
        this.placeBubble(key, pt.sx, by, icon, { kind: 'tech', id: t.id });
      }
    }

    for (const [key, lbl] of this.bubblePool.entries()) {
      if (!activeIds.has(key)) {
        lbl.destroy();
        this.bubblePool.delete(key);
      }
    }
  }

  private placeBubble(key: string, sx: number, sy: number, icon: string, ref: SelectedEntityRef): void {
    let lbl = this.bubblePool.get(key);
    if (!lbl) {
      lbl = this.scene.add.text(sx, sy, icon, {
        fontFamily: 'system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif',
        fontSize: '11px',
        backgroundColor: 'rgba(7, 26, 34, 0.88)',
        padding: { x: 3, y: 1 },
      }).setOrigin(0.5, 1).setResolution(this.textRes).setDepth(3960);
      this.bubblePool.set(key, lbl);
    } else {
      lbl.setText(icon).setPosition(sx, sy).setVisible(true);
    }
    this.bubbleHitBoxes.push({ sx, sy, w: lbl.width || 20, h: lbl.height || 18, ref });
  }

  private findEntityPos(state: SimState, entityId: string): GridPos | null {
    const tech = state.techs.find((t) => t.id === entityId);
    if (tech) return tech.pos;
    const patron = state.patrons.find((p) => p.id === entityId);
    if (patron) return { x: patron.x, y: patron.y };
    const machine = state.machines.find((m) => m.id === entityId);
    if (machine) return machine.pos;
    return null;
  }

  public clear(): void {
    this.fxGraphics.clear();
    for (const lbl of this.bubblePool.values()) lbl.destroy();
    this.bubblePool.clear();
    this.bubbleHitBoxes.length = 0;
    this.wobbles.clear();
    this.wobbleOffsets.clear();
    this.hops.clear();
    this.hopOffsets.clear();
    this.particles = [];
    this.rings = [];
    for (const b of this.barks) b.textObj.destroy();
    this.barks = [];
  }

  public destroy(): void {
    this.clear();
    this.fxGraphics.destroy();
  }
}
