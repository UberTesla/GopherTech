import type { CabinetFacing, CabinetType, CasinoRoomId, GridPos, PatronTier, StaffRole, TechTier } from '../sim/types';

export const ATLAS_KEY = 'floor_atlas';
export const ATLAS_IMAGE_PATH = './assets/floor-atlas.png';
export const ATLAS_DATA_PATH = './assets/floor-atlas.json';

export type SpriteCategory = 'cabinet' | 'overlay' | 'tile' | 'prop' | 'character' | 'shadow';

export interface SpriteFrameSpec {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly originX: number;
  readonly originY: number;
  readonly category: SpriteCategory;
}

const CAB_TYPES: readonly CabinetType[] = ['reel', 'video', 'poker'];
const FACINGS: readonly CabinetFacing[] = ['N', 'S', 'E', 'W'];

const CABINET_SPECS: readonly SpriteFrameSpec[] = CAB_TYPES.flatMap((t) =>
  FACINGS.map((f): SpriteFrameSpec => ({
    key: `cab_${t}_${f}`,
    width: 64,
    height: 96,
    originX: 0.5,
    originY: 0.83,
    category: 'cabinet',
  })),
);

const OVERLAY_SPECS: readonly SpriteFrameSpec[] = [
  { key: 'cab_stool', width: 32, height: 36, originX: 0.5, originY: 0.78, category: 'overlay' },
  { key: 'ov_occupied_glow', width: 64, height: 96, originX: 0.5, originY: 0.83, category: 'overlay' },
  { key: 'ov_open_door', width: 64, height: 96, originX: 0.5, originY: 0.83, category: 'overlay' },
  { key: 'ov_oos_tag', width: 64, height: 96, originX: 0.5, originY: 0.83, category: 'overlay' },
  { key: 'ov_candle_fault', width: 32, height: 32, originX: 0.5, originY: 0.5, category: 'overlay' },
  { key: 'ov_candle_jackpot', width: 32, height: 32, originX: 0.5, originY: 0.5, category: 'overlay' },
  { key: 'ov_candle_gaming', width: 32, height: 32, originX: 0.5, originY: 0.5, category: 'overlay' },
  { key: 'ov_velvet_rope', width: 72, height: 48, originX: 0.5, originY: 0.65, category: 'overlay' },
];

const TILE_SPECS: readonly SpriteFrameSpec[] = [
  { key: 'tile_carpet', width: 64, height: 36, originX: 0.5, originY: 0.5, category: 'tile' },
  { key: 'tile_main_cage', width: 64, height: 36, originX: 0.5, originY: 0.5, category: 'tile' },
  { key: 'tile_parts_cage', width: 64, height: 36, originX: 0.5, originY: 0.5, category: 'tile' },
  { key: 'tile_service_bar', width: 64, height: 36, originX: 0.5, originY: 0.5, category: 'tile' },
  { key: 'tile_players_club_desk', width: 64, height: 36, originX: 0.5, originY: 0.5, category: 'tile' },
  { key: 'tile_break_room', width: 64, height: 36, originX: 0.5, originY: 0.5, category: 'tile' },
  { key: 'tile_restrooms', width: 64, height: 36, originX: 0.5, originY: 0.5, category: 'tile' },
];

const PROP_SPECS: readonly SpriteFrameSpec[] = [
  { key: 'prop_main_cage', width: 48, height: 54, originX: 0.5, originY: 0.78, category: 'prop' },
  { key: 'prop_parts_cage', width: 48, height: 54, originX: 0.5, originY: 0.78, category: 'prop' },
  { key: 'prop_service_bar', width: 48, height: 54, originX: 0.5, originY: 0.78, category: 'prop' },
  { key: 'prop_players_club_desk', width: 48, height: 54, originX: 0.5, originY: 0.78, category: 'prop' },
  { key: 'prop_break_room', width: 48, height: 54, originX: 0.5, originY: 0.78, category: 'prop' },
  { key: 'prop_restrooms', width: 48, height: 54, originX: 0.5, originY: 0.78, category: 'prop' },
];

const CHARACTER_KEYS: readonly string[] = [
  'char_tech_0',
  'char_tech_1',
  'char_tech_2',
  'char_lead_tech',
  'char_bench_tech',
  'char_attendant',
  'char_gaming_inspector',
  'char_cage_cashier',
  'char_cocktail_server',
  'char_club_host',
  'guest_bronze',
  'guest_silver',
  'guest_gold',
  'guest_platinum',
];

const CHARACTER_SPECS: readonly SpriteFrameSpec[] = [
  ...CHARACTER_KEYS.map((key): SpriteFrameSpec => ({
    key,
    width: 36,
    height: 56,
    originX: 0.5,
    originY: 0.86,
    category: 'character',
  })),
  { key: 'char_shadow', width: 32, height: 16, originX: 0.5, originY: 0.5, category: 'shadow' },
];

export const ASSET_MANIFEST: readonly SpriteFrameSpec[] = [
  ...CABINET_SPECS,
  ...OVERLAY_SPECS,
  ...TILE_SPECS,
  ...PROP_SPECS,
  ...CHARACTER_SPECS,
];

export const ASSET_MANIFEST_BY_KEY: Readonly<Record<string, SpriteFrameSpec>> =
  ASSET_MANIFEST.reduce(
    (acc, spec) => {
      acc[spec.key] = spec;
      return acc;
    },
    {} as Record<string, SpriteFrameSpec>,
  );

export function getCabinetFrameKey(cabinetType: CabinetType, facing: CabinetFacing): string {
  return `cab_${cabinetType}_${facing}`;
}

const CHAIR_TILE_OFFSETS: Readonly<Record<CabinetFacing, GridPos>> = {
  N: { x: 0, y: -1 },
  S: { x: 0, y: 1 },
  E: { x: 1, y: 0 },
  W: { x: -1, y: 0 },
};

export function getChairTileOffset(facing: CabinetFacing): GridPos {
  const off = CHAIR_TILE_OFFSETS[facing];
  return { x: off.x, y: off.y };
}

export function getStaffFrameKey(role: StaffRole, techTier?: TechTier): string {
  if (role === 'green_tech') {
    if (techTier === 'II') return 'char_tech_2';
    if (techTier === 'I') return 'char_tech_1';
    return 'char_tech_0';
  }
  if (role === 'lead_tech') return 'char_lead_tech';
  if (role === 'bench_tech') return 'char_bench_tech';
  if (role === 'attendant') return 'char_attendant';
  if (role === 'cage_cashier') return 'char_cage_cashier';
  if (role === 'cocktail_server') return 'char_cocktail_server';
  return 'char_club_host';
}

export function getGuestFrameKey(tier: PatronTier): string {
  return `guest_${tier}`;
}

export function getRoomTileFrameKey(roomId: CasinoRoomId | 'parts_cage'): string {
  return `tile_${roomId}`;
}

export function getRoomPropFrameKey(roomId: CasinoRoomId | 'parts_cage'): string {
  return `prop_${roomId}`;
}
