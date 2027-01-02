# AGENTS.md

Project rules and working agreements for GopherTech (`gophertech`).

## Stack

- **Language:** TypeScript
- **Bundler / Dev Server:** Vite
- **Renderer / Engine:** Phaser 3
- **Testing & CI:** Vitest (`npm test` / `npm run test:watch`) with mandatory CI test gate in `.github/workflows/deploy.yml` and `.github/workflows/deploy-experiments.yml`
- **Target:** Cross-platform PWA (browser, Android, PC) with build-time stamped Service Worker caching (`public/sw.js`)

## Architecture & Strict Separation

- `src/sim/` — Headless simulation logic **ONLY**. Zero Phaser or DOM imports; pure, deterministic state transitions.
- `src/render/` — Visuals, isometric camera, procedural sprites, and Phaser 3 scene rendering.
- `src/ui/` — HUD overlays, modals, and management drawers.
- `src/audio/` — Procedural SFX, PA voice announcements (`public/assets/pa/`), and 4-part modular neural/standard two-way radio audio pipeline.
- `src/utils/` — Shared utilities including the priority-capable async `TaskQueue` (concurrency, priority, timeout, cancellation).
- `public/` — PWA manifest, icons, recorded PA/radio assets, and `sw.js` (build-time stamped app cache versioning + persistent capped `gophertech-audio-v1` PA audio cache).
- `docs/` — Project specifications and reference catalogs.

## Directory Map

```text
.
├── AGENTS.md                   # Project rules, architecture boundaries, and workflow rules
├── AIdeas.md                   # Out-of-scope idea backlog (15-item active cap)
├── index.html                  # Vite HTML entry point
├── package.json                # Dependencies and scripts (SemVer 0.x.y; test, test:watch, typecheck, build)
├── tsconfig.json               # Strict TypeScript configuration
├── vite.config.ts              # Vite build config (relative base + build-time SW cache version stamping)
├── .github/workflows/
│   ├── deploy.yml              # Pages deploy (typecheck + Vitest CI gate + build)
│   └── deploy-experiments.yml  # Experimental branch Pages deploy (typecheck + Vitest CI gate + build)
├── docs/
│   ├── v1-scope.md             # Lean V1 scope, states, stats, economy, and HUD
│   ├── slot-faults.md          # V1 fault catalog and timing formulas
│   ├── parts-and-swaptronics.md # Parts inventory, Core Bin, Bench Tech, and swaptronics spec
│   └── staff-and-compliance.md # Staff hierarchy, fault mastery, and Gaming Board compliance spec
├── public/
│   ├── manifest.webmanifest    # PWA web manifest
│   ├── icon.svg                # App icon
│   ├── sw.js                   # Service worker (build-time stamped cache + capped gophertech-audio-v1)
│   ├── assets/pa/              # Pre-recorded PA announcer MP3 clips & manifest
│   └── assets/radio/           # Radio audio assets/docs
└── src/
    ├── main.ts                 # App composition root (scene, HUD, audio, placement wiring)
    ├── sim/                    # Headless simulation (no Phaser/DOM imports)
    ├── render/                 # Phaser 3 rendering, procedural sprites, and camera
    ├── ui/                     # HUD overlays, modals, and management drawers
    ├── audio/                  # SFX, PA voice, and 4-part modular neural/standard radio pipeline
    └── utils/                  # Shared utilities (priority-capable async TaskQueue)
```

## Reference Docs (Read Only When Tasked)

- `docs/v1-scope.md` — V1 gameplay loop, machine/tech states, grid rooms, stats, economy, and HUD.
- `docs/slot-faults.md` — Authentic V1 slot fault catalog (10 faults) and diagnosis/repair/reboot formulas.
- `docs/parts-and-swaptronics.md` — Parts inventory, Core Bin, Bench Tech, and swaptronics spec.
- `docs/staff-and-compliance.md` — Staff hierarchy, fault mastery, and Gaming Board compliance spec.
- `AIdeas.md` — Out-of-scope idea backlog (cap at **15 active items**; archive older, implemented, or obsolete ones).

## Workflow Rules

1. Plan first, edit second for multi-file changes.
2. One module per task; do not refactor unrelated files.
3. No silent fixes—flag bugs outside the current task instead of fixing them.
4. Delegate routine commands (`npm install`, `npm run build`, tests, linters) to the user; provide the exact command to run locally.
5. Versioning: SemVer is required on every update (bump package.json, starting at 0.1.0; never increment major unless explicitly told).
6. No auto-commits; leave all git actions to the user.
7. End every completed change with a concise Conventional Commits message the user can copy-paste.
8. Keep files under ~350–400 lines; propose splitting before growing monoliths.
9. Use relative paths only.
