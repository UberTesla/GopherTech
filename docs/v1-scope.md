# V1 Scope — GopherTech

Lean V1 specification for **GopherTech**, the isometric slot technician management sim.

## Goal

A playable cross-platform (browser, Android, PC via PWA) isometric slot technician management sim inspired by Theme Hospital, built with TypeScript, Vite, and Phaser 3, using colored placeholder tiles first.

## Non-Goals (Out of Scope for V1)

- No wiring or network drops
- No custom sprite art
- No audio
- No multi-floor layouts
- No table games
- No save/load yet

## Core Loop

```text
Patrons spawn
  -> pick IDLE cabinet
  -> IN_USE generates coin-in revenue
  -> periodic fault roll
  -> FAULTED halts revenue & starts patron frustration timer
  -> ticket queued
  -> Tech claims ticket
  -> A* pathfind to cabinet
  -> diagnose
  -> fetch part (if needed)
  -> repair
  -> reboot
  -> IDLE
```

See `docs/slot-faults.md` for the V1 fault catalog and timing formulas.

## Machine States

- `IDLE`
- `IN_USE`
- `FAULTED`
- `DIAGNOSING`
- `AWAITING_PART`
- `REPAIRING`
- `REBOOTING`
- `POWERED_OFF`

## Grid & Rooms

- **Floor Tile** — Walkable casino floor.
- **Slot Cabinet (1x1)** — Revenue-generating machine that transitions through machine states.
- **Parts Cage / Tool Bench** — Source for replacement parts when a diagnosed fault requires one.
- **Break Room** — Recovery area where low-stamina techs rest.

## Tech Stats (0–100)

- **Skill** — Controls diagnosis speed and accuracy.
- **Speed** — Controls walk and repair speed.
- **Stamina** — Drains over time; at `<20%` the tech seeks the Break Room.
- **Patience** — Reduces patron frustration buildup while interacting with faulted cabinets/patrons.

## Tech States

- `IDLE`
- `WALKING_TO_CABINET`
- `DIAGNOSING`
- `WALKING_TO_PARTS`
- `REPAIRING`
- `RESTING`

## V1 Economy & HUD

- **Starting cash:** `$10,000`
- **Revenue:** Tick-based net win revenue while cabinets are `IN_USE`.
- **Expenses:** Tech wages and replacement part costs.
- **HUD:**
  - Speed controls: `Pause`, `1x`, `2x`, `3x`
  - Cash and reputation indicators
  - Active ticket queue
  - Basic build buttons
