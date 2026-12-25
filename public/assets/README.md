# Drop-In Sprite Atlas (`public/assets/`)

GopherTech automatically attempts to load an optional Phaser 3 JSON Hash/Array atlas at runtime:

- Image: `public/assets/floor-atlas.png`
- Atlas JSON: `public/assets/floor-atlas.json`
- Texture key: `floor_atlas`

Any missing atlas file or missing frame key seamlessly falls back to the built-in procedural offscreen `<canvas>` sprite baker (`src/render/proceduralSprites.ts`).

## Base Grid & Lighting

- Isometric diamond tile: **`64 × 32 px`** (`TILE_W = 64`, `TILE_H = 32`)
- Lighting: soft warm top-left key light, dark `#0b1120` outline

## Frame Keys, Dimensions & Anchors

| Category | Frame Keys | Size (px) | Origin (`originX`, `originY`) |
| --- | --- | --- | --- |
| Cabinets | `cab_{reel\|video\|poker}_{N\|S\|E\|W}` | `64 × 96` | `(0.5, 0.83)` |
| Stool | `cab_stool` | `32 × 36` | `(0.5, 0.78)` |
| Overlays | `ov_occupied_glow`, `ov_open_door`, `ov_oos_tag` | `64 × 96` | `(0.5, 0.83)` |
| Topper Candles | `ov_candle_fault`, `ov_candle_jackpot`, `ov_candle_gaming` | `32 × 32` | `(0.5, 0.5)` |
| Stanchions | `ov_velvet_rope` | `72 × 48` | `(0.5, 0.65)` |
| Floor Tiles | `tile_carpet`, `tile_main_cage`, `tile_parts_cage`, `tile_service_bar`, `tile_players_club_desk`, `tile_break_room`, `tile_restrooms` | `64 × 36` | `(0.5, 0.5)` |
| Room Props | `prop_main_cage`, `prop_parts_cage`, `prop_service_bar`, `prop_players_club_desk`, `prop_break_room`, `prop_restrooms` | `48 × 54` | `(0.5, 0.78)` |
| Staff Characters | `char_tech_0`, `char_tech_1`, `char_tech_2`, `char_lead_tech`, `char_bench_tech`, `char_attendant`, `char_gaming_inspector`, `char_cage_cashier`, `char_cocktail_server`, `char_club_host` | `36 × 56` | `(0.5, 0.86)` |
| Guest Characters | `guest_bronze`, `guest_silver`, `guest_gold`, `guest_platinum` | `36 × 56` | `(0.5, 0.86)` |
| Contact Shadow | `char_shadow` | `32 × 16` | `(0.5, 0.5)` |

Source of truth: `src/render/assetManifest.ts`.
