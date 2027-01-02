import type { GameScene } from '../render/GameScene';
import type { CabinetFacing, CabinetModelId, CabinetType, CasinoRoomId, DenomValue, GridPos } from '../sim/types';
import {
  CABINET_TYPE_DEFS,
  CASINO_ROOM_DEFS,
  deployStoredMachine,
  formatDenom,
  getRoom,
  moveMachine,
  movePartsCage,
  moveRoom,
  placeRoom,
  placeStoredCage,
  placeTile,
  rotateRoomDoor,
} from '../sim/world';
import type { HudController, PlacementMode } from '../ui/hud';

export interface PlacementController {
  getMode: () => PlacementMode;
  setMode: (mode: PlacementMode) => void;
  setModelId: (modelId: CabinetModelId) => void;
  setCabinetType: (cabinetType: CabinetType) => void;
  setDenom: (denom: DenomValue) => void;
  setFacing: (facing: CabinetFacing) => void;
  getFacing: () => CabinetFacing;
  startMoveMachine: (machineId: string, opts: {
    facing: CabinetFacing;
    modelId: CabinetModelId;
    cabinetType: CabinetType;
    denom: DenomValue;
  }) => void;
  startMoveCage: (pos: GridPos) => void;
  startRoomPlacement: (
    mode: 'place_room' | 'move_room' | 'set_room_door',
    roomId: CasinoRoomId,
    width: number,
    height: number,
    facing?: CabinetFacing,
  ) => void;
  syncPreview: () => void;
  rotateRoomDims: () => void;
  clear: () => void;
  handleTileClick: (pos: GridPos) => void;
}

export function createPlacementController(
  gameScene: GameScene,
  getHud: () => HudController,
): PlacementController {
  let placementMode: PlacementMode = null;
  let placementModelId: CabinetModelId = 'video';
  let placementCabinetType: CabinetType = 'video';
  let placementDenom: DenomValue = 0.25;
  let placementFacing: CabinetFacing = 'S';
  let movingMachineId: string | null = null;
  let movingCagePos: GridPos | null = null;
  let activeRoomId: CasinoRoomId | null = null;
  let activeRoomWidth = 2;
  let activeRoomHeight = 2;

  function syncPreview(): void {
    if (placementMode === null) {
      gameScene.setPlacementPreview(null);
      return;
    }
    const movingMachine =
      placementMode === 'move_machine' && movingMachineId !== null
        ? gameScene.getSimState().machines.find((m) => m.id === movingMachineId)
        : undefined;
    const activeRoom =
      (placementMode === 'move_room' || placementMode === 'set_room_door') && activeRoomId !== null
        ? getRoom(gameScene.getSimState(), activeRoomId)
        : undefined;
    gameScene.setPlacementPreview({
      mode: placementMode,
      facing: placementFacing,
      modelId: placementModelId,
      cabinetType: placementCabinetType,
      denom: placementDenom,
      ...(placementMode === 'move_machine' && movingMachineId !== null
        ? { sourceMachineId: movingMachineId }
        : {}),
      ...(movingMachine
        ? { anchorPos: { x: movingMachine.pos.x, y: movingMachine.pos.y } }
        : placementMode === 'move_cage' && movingCagePos !== null
          ? { anchorPos: { x: movingCagePos.x, y: movingCagePos.y } }
          : activeRoom
            ? { anchorPos: { x: activeRoom.x, y: activeRoom.y } }
            : {}),
      ...(activeRoomId !== null &&
        (placementMode === 'place_room' || placementMode === 'move_room' || placementMode === 'set_room_door')
        ? { roomId: activeRoomId, roomWidth: activeRoomWidth, roomHeight: activeRoomHeight }
        : {}),
    });
  }

  function clear(): void {
    placementMode = null;
    movingMachineId = null;
    movingCagePos = null;
    activeRoomId = null;
    gameScene.setPlacementPreview(null);
    getHud().setPlacementMode(null);
  }

  function handleTileClick(pos: GridPos): void {
    const hud = getHud();
    if (pos.x < 0 || pos.y < 0) {
      clear();
      return;
    }
    const state = gameScene.getSimState();
    if (placementMode === null) return;

    if (placementMode === 'place_room' && activeRoomId !== null) {
      const res = placeRoom(state, activeRoomId, pos.x, pos.y, activeRoomWidth, activeRoomHeight, {
        facing: placementFacing,
      });
      if (res.ok) {
        const placedId = activeRoomId;
        clear();
        gameScene.selectRoom(placedId);
        gameScene.notifyHud();
        hud.announce(`Placed ${CASINO_ROOM_DEFS[placedId].label}`);
      } else {
        hud.announce(res.reason ?? 'Cannot place room there');
      }
      return;
    }

    if (placementMode === 'move_room' && activeRoomId !== null) {
      const res = moveRoom(state, activeRoomId, pos.x, pos.y, {
        width: activeRoomWidth,
        height: activeRoomHeight,
        facing: placementFacing,
      });
      if (res.ok) {
        const movedId = activeRoomId;
        clear();
        gameScene.selectRoom(movedId);
        gameScene.notifyHud();
        hud.announce(`Moved ${CASINO_ROOM_DEFS[movedId].label}`);
      } else {
        hud.announce(res.reason ?? 'Cannot move room there');
      }
      return;
    }

    if (placementMode === 'set_room_door' && activeRoomId !== null) {
      const res = rotateRoomDoor(state, activeRoomId, pos);
      if (res.ok) {
        const editedId = activeRoomId;
        clear();
        gameScene.selectRoom(editedId);
        gameScene.notifyHud();
        hud.announce(`Set doorway on ${CASINO_ROOM_DEFS[editedId].label} (${res.facing})`);
      } else {
        hud.announce(res.reason ?? 'Pick a reachable perimeter edge tile');
      }
      return;
    }

    if (placementMode === 'move_cage' && movingCagePos !== null) {
      const from = movingCagePos;
      if (movePartsCage(state, from.x, from.y, pos.x, pos.y)) {
        clear();
        gameScene.notifyHud();
        hud.announce(`Moved Parts Cage to (${pos.x}, ${pos.y})`);
      } else {
        hud.announce('Cannot move cage there (occupied or blocked)');
      }
      return;
    }

    if (placementMode === 'place_stored_cage') {
      if (placeStoredCage(state, pos.x, pos.y)) {
        gameScene.notifyHud();
        hud.announce(`Placed Parts Cage at (${pos.x}, ${pos.y})`);
        if ((state.storedCages ?? 0) <= 0) clear();
      } else {
        hud.announce('Cannot place cage there (occupied or blocked)');
      }
      return;
    }

    if (placementMode === 'move_machine' && movingMachineId !== null) {
      const id = movingMachineId;
      const prev = state.machines.find((m) => m.id === id);
      const sameSpot = prev !== undefined && prev.pos.x === pos.x && prev.pos.y === pos.y;
      if (moveMachine(state, id, pos.x, pos.y, placementFacing)) {
        clear();
        gameScene.notifyHud();
        hud.announce(
          sameSpot
            ? `Queued rotation & re-install for ${id.toUpperCase()} (Facing ${placementFacing})`
            : `Queued move & install for ${id.toUpperCase()} (Facing ${placementFacing})`,
        );
      } else {
        hud.announce('Cannot move there (occupied or blocked)');
      }
      return;
    }

    if (placementMode === 'deploy_stored') {
      const stored = state.storedMachines[0];
      if (!stored) {
        clear();
        return;
      }
      if (deployStoredMachine(state, stored.id, pos.x, pos.y, placementFacing)) {
        gameScene.notifyHud();
        hud.announce(`Queued install for ${stored.id.toUpperCase()}`);
        if (state.storedMachines.length === 0) clear();
      } else {
        hud.announce('Cannot deploy there (occupied or blocked)');
      }
      return;
    }

    if (placementMode === 'cabinet' || placementMode === 'parts_cage') {
      if (
        placeTile(
          state,
          pos.x,
          pos.y,
          placementMode,
          placementMode === 'cabinet'
            ? { facing: placementFacing, cabinetType: placementCabinetType, denom: placementDenom }
            : undefined,
        )
      ) {
        gameScene.notifyHud();
        if (placementMode === 'cabinet') {
          hud.announce(
            `Queued ${CABINET_TYPE_DEFS[placementCabinetType].label} • ${formatDenom(placementDenom)} install (Facing ${placementFacing})`,
          );
        }
      } else {
        hud.announce('Cannot place there (occupied or insufficient cash)');
      }
    }
  }

  return {
    getMode: () => placementMode,
    setMode(mode) {
      placementMode = mode;
      if (mode !== 'move_machine') movingMachineId = null;
      if (mode !== 'move_cage') movingCagePos = null;
      syncPreview();
    },
    setModelId(modelId) {
      placementModelId = modelId;
      syncPreview();
    },
    setCabinetType(cabinetType) {
      placementCabinetType = cabinetType;
      syncPreview();
    },
    setDenom(denom) {
      placementDenom = denom;
      syncPreview();
    },
    setFacing(facing) {
      placementFacing = facing;
      syncPreview();
    },
    getFacing: () => placementFacing,
    startMoveMachine(machineId, opts) {
      placementFacing = opts.facing;
      placementModelId = opts.modelId;
      placementCabinetType = opts.cabinetType;
      placementDenom = opts.denom;
      movingMachineId = machineId;
      placementMode = 'move_machine';
      syncPreview();
    },
    startMoveCage(pos) {
      movingCagePos = pos;
      placementMode = 'move_cage';
      syncPreview();
    },
    startRoomPlacement(mode, roomId, width, height, facing) {
      activeRoomId = roomId;
      activeRoomWidth = width;
      activeRoomHeight = height;
      if (facing) placementFacing = facing;
      placementMode = mode;
      syncPreview();
    },
    syncPreview,
    rotateRoomDims() {
      if (placementMode === 'place_room' || placementMode === 'move_room') {
        const prevW = activeRoomWidth;
        activeRoomWidth = activeRoomHeight;
        activeRoomHeight = prevW;
        syncPreview();
      }
    },
    clear,
    handleTileClick,
  };
}
