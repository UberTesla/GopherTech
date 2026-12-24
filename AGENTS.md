# AGENTS.md

Project rules and working agreements for GopherTech (`gophertech`).

## Stack

- **Language:** TypeScript
- **Bundler / Dev Server:** Vite
- **Renderer / Engine:** Phaser 3
- **Target:** Cross-platform PWA (browser, Android, PC)

## Architecture & Strict Separation

- `src/sim/` — Headless simulation logic **ONLY**. Zero Phaser or DOM imports; pure, deterministic state transitions.
- `src/render/` — Visuals, isometric camera, placeholder tiles, and sprites (Phaser 3).
- `src/ui/` — HUD overlays and menus.
- `docs/` — Project specifications and reference catalogs.

## Directory Map

```text
.
├── AGENTS.md           # Project rules, architecture boundaries, and workflow rules
├── AIdeas.md           # Out-of-scope idea backlog (15-item active cap)
├── index.html          # Vite HTML entry point
├── package.json        # Dependencies and scripts (SemVer 0.1.0)
├── tsconfig.json       # Strict TypeScript configuration
├── vite.config.ts      # Vite build configuration (relative base)
├── docs/
│   ├── v1-scope.md     # Lean V1 scope, states, stats, economy, and HUD
│   └── slot-faults.md  # V1 fault catalog and timing formulas
└── src/
    ├── main.ts         # Minimal entry stub
    ├── sim/            # Headless simulation (no Phaser/DOM imports)
    ├── render/         # Phaser 3 rendering and camera
    └── ui/             # HUD overlays and menus
```

## Reference Docs (Read Only When Tasked)

- `docs/v1-scope.md` — V1 gameplay loop, machine/tech states, grid rooms, stats, economy, and HUD.
- `docs/slot-faults.md` — Authentic V1 slot fault catalog (10 faults) and diagnosis/repair/reboot formulas.
- `AIdeas.md` — Out-of-scope idea backlog (cap at **15 active items**; archive older, implemented, or obsolete ones).

## Workflow Rules

1. Plan first, edit second for multi-file changes.
2. One module per task; do not refactor unrelated files.
3. No silent fixes—flag bugs outside the current task instead of fixing them.
4. Delegate routine commands (`npm install`, `npm run build`, tests, linters) to the user; provide the exact command to run locally.
5. Versioning: SemVer starting at `0.1.0`; never increment major unless explicitly told.
6. No auto-commits; leave all git actions to the user.
7. End every completed change with a concise Conventional Commits message the user can copy-paste.
8. Keep files under ~350–400 lines; propose splitting before growing monoliths.
9. Use relative paths only.
