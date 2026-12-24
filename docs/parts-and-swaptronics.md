# Parts Inventory, Core Bin & Swaptronics Spec

Design specification for planned roadmap Task 15. Extends `docs/v1-scope.md`, `docs/slot-faults.md`, and `docs/staff-and-compliance.md`.

## Two-Bin Inventory (`good` vs. `broken`)

- Every `PartType` (`PRINTER_PAPER`, `BILL_VALIDATOR`, `BUTTON_PACK`, `TOUCHSCREEN`, `POWER_SUPPLY`) tracks two counts in the Parts Cage:
  - **`good`:** Usable stock ready to install on the floor.
  - **`broken`:** Failed or pulled components held in the **Core Bin**.
- **Consumables vs. Hardware:**
  - `PRINTER_PAPER` is consumed permanently when installed.
  - Hardware components (`BILL_VALIDATOR`, `BUTTON_PACK`, `TOUCHSCREEN`, `POWER_SUPPLY`) move into `broken` when replaced.
- **Replenishment Orders:**
  - **Standard Delivery:** Lower unit cost with a longer lead time.
  - **Rush Overnight:** High fee with fast arrival for urgent outages.

## Core Bin & Bench Tech Refurbishment

- Items sitting in `broken` (the Core Bin) have two recovery paths:
  1. **Sell / Recycle:** Liquidate broken cores immediately for a small salvage credit.
  2. **Bench Tech Refurbishment:** A dedicated **Bench Tech** role works at the Parts Cage / Tool Bench to gradually restore `broken` hardware parts back into `good` stock at low cost.

## Rookie Breakage ("Tuition Tax")

- Technicians with low `knownFaults` mastery on a fault roll a small breakage chance during repair.
- When breakage triggers:
  - The replacement part is wasted and sent to `broken`.
  - The tech receives a large **mastery XP boost** (`+35` to `+50`).
  - A lighthearted `SimEvent` pops above the cabinet (e.g., `"TUITION TAX!"` or `"BROKE IT — LEARNED!"`).
- **Gameplay Tradeoff:** Cheap penny-reel cabinets become safe training grounds for green hires, while high-limit banks favor experienced techs.

## Swaptronics (Donor Cabinet Cannibalization)

- When `good` stock is `0` (or when isolating an uncertain fault), the player can trigger **`Swap from Donor`** on a faulted cabinet and choose an `IDLE` or lower-earning donor cabinet.
- A technician pulls the working part from the donor, installs it into the faulted target cabinet to restore higher revenue immediately, and leaves the donor:
  - Powered off (`POWERED_OFF`)
  - Tagged `PARTS_DONOR`
  - Assigned `missingPart: PartType` until backfilled from Parts Cage `good` stock.
