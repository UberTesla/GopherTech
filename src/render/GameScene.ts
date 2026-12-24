import Phaser from 'phaser';
import type { GridPos, MachineState, SimState, TechState } from '../sim/types';
import { createDefaultWorld, getStatsSnapshot, tickWorld } from '../sim/world';
import type { WorldStatsSnapshot } from '../sim/world';

export type StatsUpdateHandler = (snapshot: WorldStatsSnapshot) => void;
export type TileClickHandler = (pos: GridPos) => void;

export interface GameSceneOptions {
  onStatsUpdate?: StatsUpdateHandler;
  onTileClick?: TileClickHandler;
}

export const RENDER_CONFIG = {
  backgroundHex: '#0f172a',
  gridPaddingPx: 24,
  minTileSizePx: 16,
  maxTileSizePx: 64,
  cabinetInsetRatio: 0.12,
  techRadiusRatio: 0.3,
  faultFlashPeriodMs: 500,
  statsEmitIntervalMs: 250,
  tileColors: {
    floor: 0x1e293b,
    border: 0x334155,
    break_room: 0x1e4d5c,
    parts_cage: 0x92400e,
  },
  machineColors: {
    IDLE: 0x64748b,
    IN_USE: 0x22c55e,
    FAULTED: 0xef4444,
    DIAGNOSING: 0xfacc15,
    AWAITING_PART: 0xf97316,
    REPAIRING: 0xeab308,
    REBOOTING: 0x38bdf8,
    POWERED_OFF: 0x1f2937,
  } as Readonly<Record<MachineState, number>>,
  faultFlashDimColor: 0x7f1d1d,
  faultFlashBorderColor: 0xfca5a5,
  techStrokeColor: 0x0f172a,
  techLabelColor: '#f8fafc',
  techColors: {
    IDLE: 0xf8fafc,
    WALKING_TO_CABINET: 0x84cc16,
    DIAGNOSING: 0xfacc15,
    WALKING_TO_PARTS: 0xf59e0b,
    REPAIRING: 0xfde047,
    RESTING: 0x7dd3fc,
  } as Readonly<Record<TechState, number>>,
} as const;

interface GridLayout {
  tileSize: number;
  originX: number;
  originY: number;
}

export class GameScene extends Phaser.Scene {
  public static readonly SCENE_KEY = 'GameScene';

  private readonly simState: SimState;
  private onStatsUpdate?: StatsUpdateHandler;
  private onTileClick?: TileClickHandler;
  private gridGraphics!: Phaser.GameObjects.Graphics;
  private dynamicGraphics!: Phaser.GameObjects.Graphics;
  private readonly techLabels = new Map<string, Phaser.GameObjects.Text>();
  private layout: GridLayout = { tileSize: 32, originX: 0, originY: 0 };
  private statsAccumulatorMs = 0;
  private flashElapsedMs = 0;

  constructor(options: GameSceneOptions = {}) {
    super({ key: GameScene.SCENE_KEY });
    this.simState = createDefaultWorld();
    this.onStatsUpdate = options.onStatsUpdate;
    this.onTileClick = options.onTileClick;
  }

  public getSimState(): SimState {
    return this.simState;
  }

  public setStatsUpdateHandler(handler?: StatsUpdateHandler): void {
    this.onStatsUpdate = handler;
    if (handler) {
      this.emitStatsSnapshot();
    }
  }

  public setTileClickHandler(handler?: TileClickHandler): void {
    this.onTileClick = handler;
  }

  public notifyHud(): void {
    this.emitStatsSnapshot();
  }

  public screenToGrid(screenX: number, screenY: number): GridPos | null {
    const { tileSize, originX, originY } = this.layout;
    if (tileSize <= 0) {
      return null;
    }

    const x = Math.floor((screenX - originX) / tileSize);
    const y = Math.floor((screenY - originY) / tileSize);
    const { width, height } = this.simState.grid;

    if (x < 0 || x >= width || y < 0 || y >= height) {
      return null;
    }

    return { x, y };
  }

  public create(): void {
    this.gridGraphics = this.add.graphics();
    this.dynamicGraphics = this.add.graphics();

    this.updateLayout(this.scale.width, this.scale.height);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    this.input.on('pointerdown', this.handlePointerDown, this);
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

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (!this.onTileClick) {
      return;
    }
    const gridPos = this.screenToGrid(pointer.x, pointer.y);
    if (gridPos !== null) {
      this.onTileClick(gridPos);
    }
  }

  private handleShutdown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    this.input.off('pointerdown', this.handlePointerDown, this);
    for (const label of this.techLabels.values()) {
      label.destroy();
    }
    this.techLabels.clear();
  }

  private updateLayout(width: number, height: number): void {
    const { width: gridW, height: gridH } = this.simState.grid;
    const availW = Math.max(0, width - RENDER_CONFIG.gridPaddingPx * 2);
    const availH = Math.max(0, height - RENDER_CONFIG.gridPaddingPx * 2);
    const rawTile = Math.floor(Math.min(availW / gridW, availH / gridH));
    const tileSize = Math.max(
      RENDER_CONFIG.minTileSizePx,
      Math.min(RENDER_CONFIG.maxTileSizePx, rawTile),
    );

    const originX = Math.floor((width - gridW * tileSize) / 2);
    const originY = Math.floor((height - gridH * tileSize) / 2);
    this.layout = { tileSize, originX, originY };
  }

  private renderWorld(): void {
    this.renderGrid();
    this.renderEntities();
  }

  private renderGrid(): void {
    const { tileSize, originX, originY } = this.layout;
    const { grid } = this.simState;
    const g = this.gridGraphics;

    g.clear();
    g.lineStyle(1, RENDER_CONFIG.tileColors.border, 1);

    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        const tile = grid.tiles[y][x];
        const px = originX + x * tileSize;
        const py = originY + y * tileSize;

        let fillColor: number = RENDER_CONFIG.tileColors.floor;
        if (tile.type === 'break_room') {
          fillColor = RENDER_CONFIG.tileColors.break_room;
        } else if (tile.type === 'parts_cage') {
          fillColor = RENDER_CONFIG.tileColors.parts_cage;
        }

        g.fillStyle(fillColor, 1);
        g.fillRect(px, py, tileSize, tileSize);
        g.strokeRect(px, py, tileSize, tileSize);
      }
    }
  }

  private renderEntities(): void {
    const { tileSize, originX, originY } = this.layout;
    const g = this.dynamicGraphics;
    const flashBright =
      Math.floor(this.flashElapsedMs / (RENDER_CONFIG.faultFlashPeriodMs / 2)) % 2 === 0;

    g.clear();

    // Render slot cabinets colored by MachineState
    const inset = Math.max(2, Math.floor(tileSize * RENDER_CONFIG.cabinetInsetRatio));
    const cabinetSize = Math.max(4, tileSize - inset * 2);

    for (const machine of this.simState.machines) {
      const px = originX + machine.pos.x * tileSize + inset;
      const py = originY + machine.pos.y * tileSize + inset;
      const isFaulted = machine.state === 'FAULTED';
      const fillColor = isFaulted && !flashBright
        ? RENDER_CONFIG.faultFlashDimColor
        : RENDER_CONFIG.machineColors[machine.state];

      g.fillStyle(fillColor, 1);
      g.fillRect(px, py, cabinetSize, cabinetSize);

      if (isFaulted) {
        g.lineStyle(2, RENDER_CONFIG.faultFlashBorderColor, 1);
        g.strokeRect(px, py, cabinetSize, cabinetSize);
      }
    }

    // Render SlotTech markers and sync floating name labels
    const activeIds = new Set<string>();
    const techRadius = Math.max(4, tileSize * RENDER_CONFIG.techRadiusRatio);
    const fontSize = Math.max(9, Math.min(13, Math.floor(tileSize * 0.28)));

    for (const tech of this.simState.techs) {
      activeIds.add(tech.id);
      const cx = originX + (tech.pos.x + 0.5) * tileSize;
      const cy = originY + (tech.pos.y + 0.5) * tileSize;

      g.fillStyle(RENDER_CONFIG.techColors[tech.state], 1);
      g.lineStyle(2, RENDER_CONFIG.techStrokeColor, 1);
      g.fillCircle(cx, cy, techRadius);
      g.strokeCircle(cx, cy, techRadius);

      let label = this.techLabels.get(tech.id);
      if (!label) {
        label = this.add.text(cx, cy - techRadius - 2, tech.name, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: `${fontSize}px`,
          color: RENDER_CONFIG.techLabelColor,
          backgroundColor: 'rgba(15, 23, 42, 0.72)',
          padding: { x: 3, y: 1 },
        });
        label.setOrigin(0.5, 1);
        this.techLabels.set(tech.id, label);
      } else {
        label.setText(tech.name);
        label.setFontSize(`${fontSize}px`);
        label.setPosition(cx, cy - techRadius - 2);
      }
    }

    for (const [id, label] of this.techLabels.entries()) {
      if (!activeIds.has(id)) {
        label.destroy();
        this.techLabels.delete(id);
      }
    }
  }

  private emitStatsSnapshot(): void {
    if (this.onStatsUpdate) {
      this.onStatsUpdate(getStatsSnapshot(this.simState));
    }
  }
}
