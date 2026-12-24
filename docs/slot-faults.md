# Slot Fault Catalog (V1)

Authentic V1 fault catalog (10 faults, total weight = `100`).

## Fault Table

| Fault ID | Severity | Base Diag (s) | Base Repair (s) | Required Part | Weight |
| --- | :---: | :---: | :---: | --- | :---: |
| `TITO_PAPER_OUT` | 3 | 2 | 5 | `PRINTER_PAPER` | 25 |
| `TITO_JAM` | 2 | 4 | 8 | None | 15 |
| `BILL_VAL_JAM` | 2 | 5 | 10 | None | 20 |
| `BILL_VAL_FAIL` | 1 | 8 | 12 | `BILL_VALIDATOR` | 5 |
| `DOOR_OPEN_TILT` | 2 | 3 | 6 | None | 12 |
| `BUTTON_STUCK` | 2 | 4 | 9 | `BUTTON_PACK` | 8 |
| `TOUCH_DRIFT` | 3 | 5 | 7 | None | 7 |
| `TOUCH_DEAD` | 1 | 7 | 14 | `TOUCHSCREEN` | 3 |
| `PSU_FAULT` | 1 | 10 | 18 | `POWER_SUPPLY` | 3 |
| `RAM_CLEAR_TILT` | 1 | 12 | 20 | None | 2 |

> Severity scale: `1` = critical, `2` = moderate, `3` = minor.

## Required Parts

- `PRINTER_PAPER`
- `BILL_VALIDATOR`
- `BUTTON_PACK`
- `TOUCHSCREEN`
- `POWER_SUPPLY`

## Timing & Reboot Formulas

- **Effective diagnosis time:**
  `effectiveDiag = baseDiagSec * (1 - skill / 200)`
- **Effective repair time:**
  `effectiveRepair = baseRepairSec * (1 - speed / 200)`
- **Reboot duration:**
  - `4s` normal
  - `8s` for `POWER_SUPPLY` (`PSU_FAULT`) and `RAM_CLEAR_TILT`
