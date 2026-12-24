import Phaser from 'phaser';
import { FAULTS_BY_ID } from '../sim/faults';
import type { FaultDef, GridPos, Machine, MachineState, SimState, SlotTech, TechState, Ticket } from '../sim/types';
import { createDefaultWorld, getStatsSnapshot, tickWorld } from '../sim/world';
import type { WorldStatsSnapshot } from '../sim/world';
import { TILE_H, TILE_W, computeIsoOrigin, gridToIso, isoToGrid } from './iso';
import type { IsoLayout } from './iso';

export interface MachineInspectionSnapshot {
  readonly machine: Machine;
  readonly fault: FaultDef | null;
  readonly ticket: Ticket | null;
}

export type StatsUpdateHandler = (snapshot: WorldStatsSnapshot) => void;
export type TileClickHandler = (pos: GridPos) => void;
export type SelectMachineHandler = (inspection: MachineInspectionSnapshot | null) => void;

export interface GameSceneOptions {
  onStatsUpdate?: StatsUpdateHandler;
  onTileClick?: TileClickHandler;
  onSelectMachine?: SelectMachineHandler;
}

export const RENDER_CONFIG = {
  backgroundHex: '#0f172a',
  faultFlashPeriodMs: 500,
  statsEmitIntervalMs: 250,
  partsCageHeightRatio: 0.5,
  partsCageInset: 0.84,
  cabinetHeightRatio: 1.05,
  cabinetInset: 0.78,
  techHeightRatio: 0.65,
  techRadiusRatio: 0.19,
  tileColors: {
    floor: 0x1e293b, floorAlt: 0x243146, border: 0x334155,
    break_room: 0x1e4d5c, break_room_rug: 0x286778, parts_cage: 0xb45309,
  },
  machineColors: {
    IDLE: 0x64748b, IN_USE: 0x22c55e, FAULTED: 0xef4444, DIAGNOSING: 0xfacc15,
    AWAITING_PART: 0xf97316, REPAIRING: 0xeab308, REBOOTING: 0x38bdf8, POWERED_OFF: 0x334155,
  } as Readonly<Record<MachineState, number>>,
  beaconColors: {
    IDLE: 0x94a3b8, IN_USE: 0x4ade80, FAULTED: 0xff3b30, DIAGNOSING: 0xfde047,
    AWAITING_PART: 0xfb923c, REPAIRING: 0xfacc15, REBOOTING: 0x38bdf8, POWERED_OFF: 0x1e293b,
  } as Readonly<Record<MachineState, number>>,
  techColors: {
    IDLE: 0xf8fafc, WALKING_TO_CABINET: 0x84cc16, DIAGNOSING: 0xfacc15,
    WALKING_TO_PARTS: 0xf59e0b, REPAIRING: 0xfde047, RESTING: 0x7dd3fc,
  } as Readonly<Record<TechState, number>>,
  faultFlashDimColor: 0x7f1d1d,
  selectionAccentColor: 0x38bdf8,
  selectionStrokeColor: 0xe0f2fe,
  techStrokeColor: 0x0f172a,
  techLabelColor: '#f8fafc',
} as const;

type Renderable =
  | { kind: 'parts_cage'; depth: number; x: number; y: number }
  | { kind: 'cabinet'; depth: number; x: number; machine: Machine }
  | { kind: 'tech'; depth: number; x: number; tech: SlotTech };

function shadeHex(color: number, factor: number): number {
  const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return (c(((color >> 16) & 0xff) * factor) << 16)
    | (c(((color >> 8) & 0xff) * factor) << 8)
    | c((color & 0xff) * factor);
}

export class GameScene extends Phaser.Scene {
  public static readonly SCENE_KEY = 'GameScene';

  private readonly simState: SimState;
  private onStatsUpdate?: StatsUpdateHandler;
  private onTileClick?: TileClickHandler;
  private onSelectMachine?: SelectMachineHandler;
  private selectedMachineId: string | null = null;
  private isPlacementActive = false;
  private gridGraphics!: Phaser.GameObjects.Graphics;
  private dynamicGraphics!: Phaser.GameObjects.Graphics;
  private readonly techLabels = new Map<string, Phaser.GameObjects.Text>();
  private layout: IsoLayout = { originX: 0, originY: 0, scale: 1 };
  private statsAccumulatorMs = 0;
  private flashElapsedMs = 0;

  constructor(options: GameSceneOptions = {}) {
    super({ key: GameScene.SCENE_KEY });
    this.simState = createDefaultWorld();
    this.onStatsUpdate = options.onStatsUpdate;
    this.onTileClick = options.onTileClick;
    this.onSelectMachine = options.onSelectMachine;
  }

  public getSimState(): SimState { return this.simState; }
  public setTileClickHandler(handler?: TileClickHandler): void { this.onTileClick = handler; }
  public notifyHud(): void { this.emitStatsSnapshot(); }

  public setStatsUpdateHandler(handler?: StatsUpdateHandler): void {
    this.onStatsUpdate = handler;
    if (handler) this.emitStatsSnapshot();
  }

  public setSelectMachineHandler(handler?: SelectMachineHandler): void {
    this.onSelectMachine = handler;
    if (handler) this.emitSelectedMachine();
  }

  public setPlacementActive(active: boolean): void {
    this.isPlacementActive = active;
    if (active && this.selectedMachineId !== null) this.clearSelection();
  }

  public clearSelection(): void {
    this.selectedMachineId = null;
    this.emitSelectedMachine();
    if (this.gridGraphics && this.dynamicGraphics) this.renderWorld();
  }

  public screenToGrid(screenX: number, screenY: number): GridPos | null {
    const pos = isoToGrid(screenX, screenY, this.layout.originX, this.layout.originY, this.layout.scale);
    const { width, height } = this.simState.grid;
    return pos.x >= 0 && pos.x < width && pos.y >= 0 && pos.y < height ? pos : null;
  }

  public create(): void {
    this.gridGraphics = this.add.graphics();
    this.dynamicGraphics = this.add.graphics();
    this.updateLayout(this.scale.width, this.scale.height);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    this.input.on('pointerdown', this.handlePointerDown, this);
    this.input.keyboard?.on('keydown-ESC', this.handleEscapeKey, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
    this.renderWorld();
    this.emitStatsSnapshot();
  }

  public update(_time: number, delta: number): void {
    tickWorld(this.simState, delta / 1000);
    this.flashElapsedMs += delta;
    this.renderWorld();
    this.statsAccumulatorMs += delta;
    if (this.statsAccumulatorMs >= RENDER_CONFIG.statsEmitIntervalMs) {
      this.statsAccumulatorMs %= RENDER_CONFIG.statsEmitIntervalMs;
      this.emitStatsSnapshot();
    }
  }

  private handleResize(gameSize: Phaser.Structs.Size): void {
    this.updateLayout(gameSize.width, gameSize.height);
    this.renderWorld();
  }

  private handleEscapeKey(): void {
    if (this.selectedMachineId !== null) this.clearSelection();
  }

  private pickCabinetAtScreen(screenX: number, screenY: number): Machine | null {
    const { originX, originY, scale } = this.layout;
    const hw = (TILE_W * scale) / 2;
    const hh = (TILE_H * scale) / 2;
    const cabH = TILE_W * scale * RENDER_CONFIG.cabinetHeightRatio;
    const ordered = [...this.simState.machines].sort((a, b) => b.pos.x + b.pos.y - (a.pos.x + a.pos.y));
    for (const machine of ordered) {
      const { sx, sy } = gridToIso(machine.pos.x, machine.pos.y, originX, originY, scale);
      if (Math.abs(screenX - sx) <= hw * 0.82 && screenY >= sy - cabH - hh * 0.82 && screenY <= sy + hh * 0.82) {
        return machine;
      }
    }
    return null;
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (this.isPlacementActive) {
      const gridPos = this.screenToGrid(pointer.x, pointer.y);
      if (gridPos !== null) this.onTileClick?.(gridPos);
      return;
    }

    const hitCabinet = this.pickCabinetAtScreen(pointer.x, pointer.y);
    if (hitCabinet !== null) {
      this.selectedMachineId = hitCabinet.id;
      this.emitSelectedMachine();
      this.renderWorld();
      return;
    }

    const gridPos = this.screenToGrid(pointer.x, pointer.y);
    if (gridPos === null) {
      if (this.selectedMachineId !== null) this.clearSelection();
      return;
    }
    const tile = this.simState.grid.tiles[gridPos.y]?.[gridPos.x];
    if (tile?.type === 'cabinet' && tile.entityId !== null) {
      this.selectedMachineId = tile.entityId;
      this.emitSelectedMachine();
      this.renderWorld();
    } else if (this.selectedMachineId !== null) {
      this.clearSelection();
    }
    this.onTileClick?.(gridPos);
  }

  private handleShutdown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    this.input.off('pointerdown', this.handlePointerDown, this);
    this.input.keyboard?.off('keydown-ESC', this.handleEscapeKey, this);
    for (const label of this.techLabels.values()) label.destroy();
    this.techLabels.clear();
  }

  private updateLayout(width: number, height: number): void {
    this.layout = computeIsoOrigin(this.simState.grid.width, this.simState.grid.height, width, height);
  }

  private renderWorld(): void {
    this.renderGrid();
    this.renderEntities();
  }

  private diamondPath(g: Phaser.GameObjects.Graphics, cx: number, cy: number, hw: number, hh: number): void {
    g.beginPath();
    g.moveTo(cx, cy - hh); g.lineTo(cx + hw, cy); g.lineTo(cx, cy + hh); g.lineTo(cx - hw, cy);
    g.closePath();
  }

  private drawIsoBox(g: Phaser.GameObjects.Graphics, cx: number, cy: number, hw: number, hh: number, h: number, color: number): void {
    const stroke = shadeHex(color, 0.35);
    g.fillStyle(shadeHex(color, 0.82), 1);
    g.beginPath();
    g.moveTo(cx - hw, cy); g.lineTo(cx, cy + hh); g.lineTo(cx, cy + hh - h); g.lineTo(cx - hw, cy - h);
    g.closePath(); g.fillPath(); g.lineStyle(1, stroke, 0.75); g.strokePath();

    g.fillStyle(shadeHex(color, 0.58), 1);
    g.beginPath();
    g.moveTo(cx, cy + hh); g.lineTo(cx + hw, cy); g.lineTo(cx + hw, cy - h); g.lineTo(cx, cy + hh - h);
    g.closePath(); g.fillPath(); g.strokePath();

    g.fillStyle(shadeHex(color, 1.15), 1);
    this.diamondPath(g, cx, cy - h, hw, hh);
    g.fillPath(); g.strokePath();
  }

  private renderGrid(): void {
    const { originX, originY, scale } = this.layout;
    const hw = (TILE_W * scale) / 2;
    const hh = (TILE_H * scale) / 2;
    const g = this.gridGraphics;
    g.clear();

    for (let y = 0; y < this.simState.grid.height; y += 1) {
      for (let x = 0; x < this.simState.grid.width; x += 1) {
        const isBreak = this.simState.grid.tiles[y][x].type === 'break_room';
        const { sx, sy } = gridToIso(x, y, originX, originY, scale);
        const fill = isBreak ? RENDER_CONFIG.tileColors.break_room : (x + y) % 2 === 0 ? RENDER_CONFIG.tileColors.floor : RENDER_CONFIG.tileColors.floorAlt;
        g.fillStyle(fill, 1); g.lineStyle(1, RENDER_CONFIG.tileColors.border, 0.85);
        this.diamondPath(g, sx, sy, hw, hh); g.fillPath(); g.strokePath();
        if (isBreak) {
          g.fillStyle(RENDER_CONFIG.tileColors.break_room_rug, 0.9); g.lineStyle(1, 0x38bdf8, 0.45);
          this.diamondPath(g, sx, sy, hw * 0.72, hh * 0.72); g.fillPath(); g.strokePath();
        }
      }
    }
  }

  private renderEntities(): void {
    const { originX, originY, scale } = this.layout;
    const hw = (TILE_W * scale) / 2;
    const hh = (TILE_H * scale) / 2;
    const g = this.dynamicGraphics;
    const flashBright = Math.floor(this.flashElapsedMs / (RENDER_CONFIG.faultFlashPeriodMs / 2)) % 2 === 0;
    g.clear();

    const items: Renderable[] = [];
    for (let y = 0; y < this.simState.grid.height; y += 1) {
      for (let x = 0; x < this.simState.grid.width; x += 1) {
        if (this.simState.grid.tiles[y][x].type === 'parts_cage') items.push({ kind: 'parts_cage', depth: x + y, x, y });
      }
    }
    for (const machine of this.simState.machines) items.push({ kind: 'cabinet', depth: machine.pos.x + machine.pos.y, x: machine.pos.x, machine });
    for (const tech of this.simState.techs) items.push({ kind: 'tech', depth: tech.pos.x + tech.pos.y + 0.05, x: tech.pos.x, tech });
    items.sort((a, b) => (a.depth !== b.depth ? a.depth - b.depth : a.x - b.x));

    const activeTechIds = new Set<string>();
    const fontSize = Math.max(9, Math.min(13, Math.floor(12 * scale)));

    for (const item of items) {
      if (item.kind === 'parts_cage') {
        const { sx, sy } = gridToIso(item.x, item.y, originX, originY, scale);
        const h = TILE_W * scale * RENDER_CONFIG.partsCageHeightRatio;
        const k = RENDER_CONFIG.partsCageInset;
        this.drawIsoBox(g, sx, sy, hw * k, hh * k, h, RENDER_CONFIG.tileColors.parts_cage);
        g.fillStyle(0x78350f, 0.75); this.diamondPath(g, sx, sy - h, hw * k * 0.52, hh * k * 0.52); g.fillPath();
      } else if (item.kind === 'cabinet') {
        this.drawCabinet(g, item.machine, hw, hh, flashBright);
      } else {
        activeTechIds.add(item.tech.id);
        this.drawTech(g, item.tech, fontSize);
      }
    }
    for (const [id, label] of this.techLabels.entries()) {
      if (!activeTechIds.has(id)) { label.destroy(); this.techLabels.delete(id); }
    }
  }

  private drawCabinet(g: Phaser.GameObjects.Graphics, machine: Machine, hw: number, hh: number, flashBright: boolean): void {
    const { originX, originY, scale } = this.layout;
    const { sx, sy } = gridToIso(machine.pos.x, machine.pos.y, originX, originY, scale);
    const isFaulted = machine.state === 'FAULTED';
    const color = isFaulted && !flashBright ? RENDER_CONFIG.faultFlashDimColor : RENDER_CONFIG.machineColors[machine.state];
    const h = TILE_W * scale * RENDER_CONFIG.cabinetHeightRatio;
    const k = RENDER_CONFIG.cabinetInset;

    if (machine.id === this.selectedMachineId) {
      g.lineStyle(3, RENDER_CONFIG.selectionAccentColor, 1); this.diamondPath(g, sx, sy, hw * 0.98, hh * 0.98); g.strokePath();
      g.lineStyle(1, RENDER_CONFIG.selectionStrokeColor, 1); this.diamondPath(g, sx, sy, hw * 1.04, hh * 1.04); g.strokePath();
    }
    this.drawIsoBox(g, sx, sy, hw * k, hh * k, h, color);

    // Front screen inset
    g.fillStyle(machine.state === 'POWERED_OFF' ? 0x0f172a : shadeHex(color, 1.35), 0.72);
    g.beginPath();
    g.moveTo(sx + hw * k * 0.16, sy + hh * k * 0.84 - h * 0.68);
    g.lineTo(sx + hw * k * 0.84, sy + hh * k * 0.16 - h * 0.68);
    g.lineTo(sx + hw * k * 0.84, sy + hh * k * 0.16 - h * 0.34);
    g.lineTo(sx + hw * k * 0.16, sy + hh * k * 0.84 - h * 0.34);
    g.closePath(); g.fillPath();

    // Glowing light tower beacon
    const by = sy - h - Math.max(2, 4 * scale);
    const br = Math.max(2.5, 4.5 * scale);
    const lit = machine.state !== 'POWERED_OFF' && (!isFaulted || flashBright);
    const bColor = lit ? RENDER_CONFIG.beaconColors[machine.state] : 0x1e293b;
    if (lit && machine.state !== 'IDLE') { g.fillStyle(bColor, isFaulted ? 0.42 : 0.28); g.fillCircle(sx, by, br * 1.9); }
    g.fillStyle(bColor, 1); g.lineStyle(1, 0x0f172a, 0.9); g.fillCircle(sx, by, br); g.strokeCircle(sx, by, br);
  }

  private drawTech(g: Phaser.GameObjects.Graphics, tech: SlotTech, fontSize: number): void {
    const { originX, originY, scale } = this.layout;
    const { sx, sy } = gridToIso(tech.pos.x, tech.pos.y, originX, originY, scale);
    const r = Math.max(4, TILE_W * scale * RENDER_CONFIG.techRadiusRatio);
    const bodyH = Math.max(10, TILE_W * scale * RENDER_CONFIG.techHeightRatio * 0.6);
    const color = RENDER_CONFIG.techColors[tech.state];

    g.fillStyle(0x020617, 0.42); g.fillEllipse(sx, sy + 2 * scale, r * 2.1, r * 1.1);
    g.fillStyle(shadeHex(color, 0.78), 1); g.fillRect(sx - r, sy - bodyH, r * 2, bodyH); g.fillEllipse(sx, sy, r * 2, r * 0.95);
    g.fillStyle(shadeHex(color, 1.1), 1); g.lineStyle(1.5, RENDER_CONFIG.techStrokeColor, 1);
    g.fillEllipse(sx, sy - bodyH, r * 2, r * 0.95); g.strokeEllipse(sx, sy - bodyH, r * 2, r * 0.95);

    const labelY = sy - bodyH - r * 0.65;
    const initial = tech.name.charAt(0).toUpperCase();
    let label = this.techLabels.get(tech.id);
    if (!label) {
      label = this.add.text(sx, labelY, initial, {
        fontFamily: 'system-ui, sans-serif', fontSize: `${fontSize}px`, fontStyle: 'bold',
        color: RENDER_CONFIG.techLabelColor, backgroundColor: 'rgba(15, 23, 42, 0.8)', padding: { x: 3, y: 1 },
      });
      label.setOrigin(0.5, 1);
      this.techLabels.set(tech.id, label);
    } else {
      label.setText(initial); label.setFontSize(`${fontSize}px`); label.setPosition(sx, labelY);
    }
  }

  private emitSelectedMachine(): void {
    if (!this.onSelectMachine) return;
    const machine = this.selectedMachineId !== null ? this.simState.machines.find((m) => m.id === this.selectedMachineId) : undefined;
    if (!machine) { this.selectedMachineId = null; this.onSelectMachine(null); return; }
    const fault = machine.activeFaultId !== null ? FAULTS_BY_ID[machine.activeFaultId] : null;
    const ticket = this.simState.tickets.find((t) => t.machineId === machine.id && t.status !== 'RESOLVED') ?? null;
    this.onSelectMachine({ machine, fault, ticket });
  }

  private emitStatsSnapshot(): void {
    if (this.onStatsUpdate) this.onStatsUpdate(getStatsSnapshot(this.simState));
    if (this.selectedMachineId !== null) this.emitSelectedMachine();
  }
}
