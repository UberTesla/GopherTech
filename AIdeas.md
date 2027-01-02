# AIdeas

Out-of-scope feature ideas and architectural improvements quarantined for future review.

## Rules

- **Cap:** Maximum **15 active items**.
- **Deduplicate & archive:** Scan existing entries before adding. Never add duplicates. Move implemented, obsolete, or overflow older items to `## Completed / Archived`.
- **Entry template:**
  `- **[YYYY-MM-DD] [Target Module]:** One-sentence pitch. *Value:* One-sentence explanation of the problem it solves.`

## Active Ideas

- **[2026-12-24] [Floor Ops / Compliance]:** Scheduled Floor Moves & Gaming Approval — batch cabinet installs, relocations, and removals into scheduled "Move" work orders requiring Gaming Board sign-off before management executes them on designated days of the week. *Value:* Reflects real casino floor-move logistics and turns major layout changes into weekly strategic planning.

## Completed / Archived

- **[2026-12-27] [Audio / Dispatch]:** Attendant-first radio dispatch with tech "Roger" reply — implemented in `0.48.0` (`dispatchConfig.ts`, `dispatchPanel.ts`, `radioAudio.ts`).
- **[2027-01-02] [Staff / Compliance]:** Tiered Staff Hierarchy (Attendant / Green Tech / Lead Tech) — shipped in Task 12.
- **[2027-01-02] [Staff / Compliance]:** Fault Mastery & Interactive Diagnosis — shipped in Task 13.
- **[2027-01-02] [Staff / Compliance]:** Gaming Board / Compliance Seal Workflow — shipped in Task 14.
- **[2027-01-02] [Parts / Swaptronics]:** Parts Inventory, Core Bin, Bench Tech & Swaptronics — shipped in Task 15.
- **[2027-01-02] [Testing / CI]:** Standardized Vitest npm scripts (test / test:watch) and mandatory CI test gate in deploy workflows — implemented in 0.53.0.
- **[2027-01-02] [PWA / Audio]:** Build-time stamped Service Worker cache versioning and capped persistent PA audio cache (gophertech-audio-v1) — implemented in 0.54.0.
