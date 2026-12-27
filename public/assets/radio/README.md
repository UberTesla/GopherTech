# Pre-Baked Two-Way Radio Clauses

Drop optional pre-recorded or pre-generated voice clauses into this folder alongside `manifest.json`.
Vite copies `public/assets/radio/` directly into `dist/assets/radio/`, so zero model downloads are needed for instant 0ms playback on launch.

- Any voice included here plays **immediately at 0ms** with the procedural squelch, hiss, bandpass filter, compressor, and selected roger beep.
- You can bake just **2 starter voices** (e.g., 1 female + 1 male) or all 4–6 voices.
- When Enhanced Radio Voices (Kokoro) is enabled, the worker skips any voice+clause pairs already baked here and quietly pre-warms the remaining voices in the background.

## `manifest.json` Schema

```json
{
  "voices": [
    { "id": "af_heart", "low": 340, "high": 3000 },
    { "id": "am_michael", "low": 300, "high": 2800 }
  ],
  "clips": {
    "af_heart": {
      "loc_the_floor": "af_heart/loc_the_floor.mp3",
      "loc_dragon_s_pearl": "af_heart/loc_dragon_s_pearl.mp3",
      "flt_bill_val_jam": "af_heart/flt_bill_val_jam.mp3"
    },
    "am_michael": {
      "loc_the_floor": "am_michael/loc_the_floor.mp3",
      "flt_bill_val_jam": "am_michael/flt_bill_val_jam.mp3"
    }
  }
}
```

## All 33 Clause IDs (22 Locations + 11 Faults)

### Locations (`loc_*`)
- `loc_the_floor` — "Slot tech needed on the floor"
- `loc_lucky_7s` — "Slot tech needed at Lucky 7s"
- `loc_triple_cherry` — "Slot tech needed at Triple Cherry"
- `loc_bell_ringer` — "Slot tech needed at Bell Ringer"
- `loc_diamond_reserve` — "Slot tech needed at Diamond Reserve"
- `loc_royal_crown` — "Slot tech needed at Royal Crown"
- `loc_golden_horseshoe` — "Slot tech needed at Golden Horseshoe"
- `loc_pharaohs_fortune` — "Slot tech needed at Pharaoh's Fortune"
- `loc_neon_nights` — "Slot tech needed at Neon Nights"
- `loc_dragons_pearl` — "Slot tech needed at Dragon's Pearl"
- `loc_wild_frontier` — "Slot tech needed at Wild Frontier"
- `loc_midnight_express` — "Slot tech needed at Midnight Express"
- `loc_velvet_vault` — "Slot tech needed at Velvet Vault"
- `loc_jacks_or_better` — "Slot tech needed at Jacks or Better"
- `loc_deuces_wild` — "Slot tech needed at Deuces Wild"
- `loc_double_bonus` — "Slot tech needed at Double Bonus"
- `loc_royal_flush` — "Slot tech needed at Royal Flush"
- `loc_aces_and_faces` — "Slot tech needed at Aces and Faces"
- `loc_black_tie_poker` — "Slot tech needed at Black Tie Poker"
- `loc_copper_mine` — "Slot tech needed at Copper Mine"
- `loc_sovereign_gold` — "Slot tech needed at Sovereign Gold"
- `loc_black_tie` — "Slot tech needed at Black Tie"

### Faults (`flt_*`)
- `flt_tito_paper_out` — "ticket paper out."
- `flt_tito_jam` — "ticket printer jam."
- `flt_bill_val_jam` — "bill validator jam."
- `flt_bill_val_fail` — "bill validator failure."
- `flt_door_open_tilt` — "door open tilt."
- `flt_button_stuck` — "stuck button."
- `flt_touch_drift` — "touchscreen drift."
- `flt_touch_dead` — "dead touchscreen."
- `flt_psu_fault` — "power supply fault."
- `flt_ram_clear_tilt` — "ram clear tilt."
- `flt_service_tilt` — "service tilt."
