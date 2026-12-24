# Staff Hierarchy, Fault Mastery & Compliance Seal Spec

Design specification for planned roadmap Tasks 12–14. Extends `docs/v1-scope.md` and `docs/slot-faults.md`.

## Staff Roles (Task 12)

Split `SlotTech` into three distinct operational roles:

| Role | Wage | Fault Scope | Special Behavior |
| --- | --- | --- | --- |
| **Slot Attendant** | Low | `TITO_PAPER_OUT`, `TITO_JAM`, `BILL_VAL_JAM`, hand-pays | Fast walk speed; gets a temporary **"Tip Radar"** speed boost when jackpots/hand-pays fire. Escalates hardware/logic faults to Techs. |
| **Green Tech (Tier 1)** | Low | Basic faults only at hire (e.g., `DOOR_OPEN_TILT`, `TITO_JAM`) | High chance to stall on unfamiliar faults (`NEEDS_ESCALATION`) until trained or assisted. |
| **Lead Tech (Tier 2)** | High (rare) | All faults | Handles escalations and passively teaches nearby Green Techs. Included in the tutorial casino for onboarding. |

## Training & Fault Mastery (Task 13)

- Track per-fault proficiency on each technician via `knownFaults: Record<FaultId, number>`.
- Green hires begin with proficiency only in basic faults; unfamiliar faults stall the call in `NEEDS_ESCALATION`.
- Two resolution paths for `NEEDS_ESCALATION`:
  1. **Interactive Diagnostic Check:** Player steps through a short diagnostic workflow directly on the cabinet, resolving the stall and granting XP to the assigned tech's `knownFaults` entry.
  2. **Lead Tech Takeover:** A Lead Tech takes over the ticket, resolves the fault, and teaches the Green Tech so future calls of that fault type succeed faster.

## Gaming Board / Compliance Seal Workflow (Task 14)

Faults involving the logic cage / CPU (`RAM_CLEAR_TILT`, logic swaps, and future seal-breaking repairs) require regulatory oversight before opening the sealed enclosure.

- **Fault Flag:** Add `requiresGamingBoard?: boolean` to fault definitions (initially enabled on `RAM_CLEAR_TILT`).
- **Machine State:** Add `AWAITING_INSPECTOR` between `DIAGNOSING` and `REPAIRING`.
  - While in `AWAITING_INSPECTOR`, the cabinet stays locked out generating `$0` revenue until cleared and re-sealed.
- **Inspector Scheduling (via Cabinet Inspector):**
  - **Standard Slot:** Free or low fee, longer arrival window.
  - **Emergency Call-In:** High fee, fast arrival.
- **Batching Strategy:** Multiple sealed-cage repairs can be cleared during a single on-site inspector visit, rewarding players who coordinate downtime.
- **Re-Seal Step:** After the tech finishes the repair, the inspector re-applies the security tape before the cabinet transitions into `REBOOTING`.
