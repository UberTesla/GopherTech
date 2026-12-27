# AIdeas

Out-of-scope feature ideas and architectural improvements quarantined for future review.

## Rules

- **Cap:** Maximum **15 active items**.
- **Deduplicate & archive:** Scan existing entries before adding. Never add duplicates. Move implemented, obsolete, or overflow older items to `## Completed / Archived`.
- **Entry template:**
  `- **[YYYY-MM-DD] [Target Module]:** One-sentence pitch. *Value:* One-sentence explanation of the problem it solves.`

## Active Ideas

- **[Planned — Task 12] Tiered Staff Hierarchy (Attendant / Green Tech / Lead Tech):** Split `SlotTech` into three roles. Attendants handle `TITO_PAPER_OUT`, `TITO_JAM`, `BILL_VAL_JAM`, and hand-pays—with a hidden "Tip Radar" speed boost when jackpots/hand-pays fire. Escalate hardware/logic faults to Techs.
- **[Planned — Task 13] Fault Mastery & Interactive Diagnosis:** Give techs a per-fault `knownFaults` mastery map. Green hires start knowing only basic faults; unfamiliar calls stall as `NEEDS_ESCALATION` until either a Lead Tech resolves/teaches it or the player completes a quick interactive diagnostic workflow. Include a tutorial casino Lead Tech for onboarding.
- **[Planned — Task 14] Gaming Board / Compliance Seal Workflow:** Faults involving the logic cage/CPU (`RAM_CLEAR_TILT`, logic swaps, future seal-breaking repairs) require Gaming Board approval to break security tape. Tech cannot open the CPU cage until an inspector is scheduled and arrives on-site. Cabinet stays locked out (`AWAITING_INSPECTOR`) generating zero revenue until cleared and re-sealed.
- **[Planned — Task 15] Parts Inventory, Core Bin, Bench Tech & Swaptronics:** Track `good` and `broken` counts per `PartType` in the Parts Cage. Pulled bad parts go into a Core Bin to be recycled for salvage, refurbished by a Bench Tech, or exchanged. Low-mastery techs have a chance to break parts during repair ("tuition tax"), granting a large mastery XP boost. Players can also perform **swaptronics**—pulling a working part from a donor cabinet (marking it `PARTS_DONOR` / offline) to revive a higher-earning machine immediately.
- **[2026-12-24] [Floor Ops / Compliance]:** Scheduled Floor Moves & Gaming Approval — batch cabinet installs, relocations, and removals into scheduled "Move" work orders requiring Gaming Board sign-off before management executes them on designated days of the week. *Value:* Reflects real casino floor-move logistics and turns major layout changes into weekly strategic planning.
- **[2026-12-27] [Audio / Dispatch]:** Attendant-first radio dispatch with tech "Roger" reply — have the assigned attendant evaluate a tilt and radio for a slot tech using non-technical floor symptoms (e.g., "touchscreen isn't working") until a tech diagnoses the root cause, scoping primary radio voices to attendants + standby and optionally playing a brief distinct-voice confirmation from the responding tech. *Value:* Matches authentic casino floor call flow while reducing active voice warming overhead and making radio exchanges feel alive.

## Completed / Archived

<!-- Empty -->
