import Phaser from 'phaser';
import { FAULTS_BY_ID } from '../sim/faults';
import type { FaultDef, GridPos, Machine, Patron, SimEvent, SimState, SlotTech, Ticket } from '../sim/types';
import { createDefaultWorld, getStatsSnapshot, tickWorld } from '../sim/world';
import type { WorldStatsSnapshot } from '../sim/world';
import { TILE_H, TILE_W, computeIsoOrigin, gridToIso, isoToGrid } from './iso';
import type { IsoLayout } from './iso';
import {
  RENDER_CONFIG,
  drawCabinet,
  drawFloorTile,
  drawPartsCage,
  drawPatronBody,
  drawTechBody,
} from './isoDraw';

export { RENDER_CONFIG } from './isoDraw';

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

type Renderable =
  | { kind: 'parts_cage'; depth: number; x: number; y: number }
  | { kind: 'cabinet'; depth: number; x: number; machine: Machine }
  | { kind: 'patron'; depth: number; x: number; patron: Patron }
  | { kind: 'tech'; depth: number; x: number; tech: SlotTech };

interface FloatingPopup {
  text: Phaser.GameObjects.Text;
  elapsedMs: number;
  startY: number;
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
  private activePopups: FloatingPopup[] = [];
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
    this.drainEvents();
    this.updatePopups(delta);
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
    for (const popup of this.activePopups) popup.text.destroy();
    this.activePopups = [];
  }

  private updateLayout(width: number, height: number): void {
    this.layout = computeIsoOrigin(this.simState.grid.width, this.simState.grid.height, width, height);
  }

  private drainEvents(): void {
    if (this.simState.events.length === 0) return;
    const drained = this.simState.events.splice(0);
    for (const ev of drained) this.spawnEventPopup(ev);
  }

  private spawnEventPopup(ev: SimEvent): void {
    const { originX, originY, scale } = this.layout;
    const { sx, sy } = gridToIso(ev.x, ev.y, originX, originY, scale);
    const startY = sy - TILE_W * scale * RENDER_CONFIG.cabinetHeightRatio - 10 * scale;
    const fontSize = Math.max(10, Math.min(14, Math.floor(12 * scale)));
    const text = this.add.text(sx, startY, ev.text, {
      fontFamily: 'system-ui, sans-serif',
      fontSize: `${fontSize}px`,
      fontStyle: 'bold',
      color: RENDER_CONFIG.eventColors[ev.kind],
      stroke: '#020617',
      strokeThickness: 3,
    });
    text.setOrigin(0.5, 1);
    text.setDepth(1000);
    this.activePopups.push({ text, elapsedMs: 0, startY });
  }

  private updatePopups(delta: number): void {
    if (this.activePopups.length === 0) return;
    const kept: FloatingPopup[] = [];
    for (const popup of this.activePopups) {
      popup.elapsedMs += delta;
      const t = popup.elapsedMs / RENDER_CONFIG.popupDurationMs;
      if (t >= 1) {
        popup.text.destroy();
      } else {
        popup.text.setY(popup.startY - RENDER_CONFIG.popupRisePx * t);
        popup.text.setAlpha(1 - t);
        kept.push(popup);
      }
    }
    this.activePopups = kept;
  }

  private renderWorld(): void {
    this.renderGrid();
    this.renderEntities();
  }

  private renderGrid(): void {
    const { originX, originY, scale } = this.layout;
    const hw = (TILE_W * scale) / 2;
    const hh = (TILE_H * scale) / 2;
    const g = this.gridGraphics;
    g.clear();

    for (let y = 0; y < this.simState.grid.height; y += 1) {
      for (let x = 0; x < this.simState.grid.width; x += 1) {
        const { sx, sy } = gridToIso(x, y, originX, originY, scale);
        drawFloorTile(g, this.simState.grid.tiles[y][x].type, x, y, sx, sy, hw, hh);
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
        if (this.simState.grid.tiles[y][x].type === 'parts_cage') {
          items.push({ kind: 'parts_cage', depth: x + y, x, y });
        }
      }
    }
    for (const machine of this.simState.machines) {
      items.push({ kind: 'cabinet', depth: machine.pos.x + machine.pos.y, x: machine.pos.x, machine });
    }
    for (const patron of this.simState.patrons) {
      items.push({ kind: 'patron', depth: patron.x + patron.y + 0.04, x: patron.x, patron });
    }
    for (const tech of this.simState.techs) {
      items.push({ kind: 'tech', depth: tech.pos.x + tech.pos.y + 0.06, x: tech.pos.x, tech });
    }
    items.sort((a, b) => (a.depth !== b.depth ? a.depth - b.depth : a.x - b.x));

    const activeTechIds = new Set<string>();
    const fontSize = Math.max(9, Math.min(13, Math.floor(12 * scale)));

    for (const item of items) {
      if (item.kind === 'parts_cage') {
        const { sx, sy } = gridToIso(item.x, item.y, originX, originY, scale);
        drawPartsCage(g, sx, sy, hw, hh, scale);
      } else if (item.kind === 'cabinet') {
        drawCabinet(g, item.machine, this.layout, hw, hh, flashBright, item.machine.id === this.selectedMachineId);
      } else if (item.kind === 'patron') {
        drawPatronBody(g, item.patron, this.layout);
      } else {
        activeTechIds.add(item.tech.id);
        const { sx, labelY } = drawTechBody(g, item.tech, this.layout, flashBright);
        const initial = item.tech.name.charAt(0).toUpperCase();
        const roleLabelColor = RENDER_CONFIG.roleLabelColors[item.tech.role];
        let label = this.techLabels.get(item.tech.id);
        if (!label) {
          label = this.add.text(sx, labelY, initial, {
            fontFamily: 'system-ui, sans-serif', fontSize: `${fontSize}px`, fontStyle: 'bold',
            color: roleLabelColor, backgroundColor: 'rgba(15, 23, 42, 0.85)', padding: { x: 3, y: 1 },
          });
          label.setOrigin(0.5, 1);
          this.techLabels.set(item.tech.id, label);
        } else {
          label.setText(initial); label.setFontSize(`${fontSize}px`); label.setColor(roleLabelColor); label.setPosition(sx, labelY);
        }
      }
    }

    for (const [id, label] of this.techLabels.entries()) {
      if (!activeTechIds.has(id)) { label.destroy(); this.techLabels.delete(id); }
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
