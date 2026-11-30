## Matching stages
Catalog rows left after each test, read left to right: same class, then same size, then same material. A size or material the E-BOM line leaves empty accepts any.

| line_id | description | same class | + same size | + same material | status |
|---|---|---|---|---|---|
| BL-01 | Water pipe | CP-01 | CP-01 | CP-01 | matched: CP-01 |
| BL-02 | Radiator valve | CP-02, CP-03 | CP-02, CP-03 | CP-02, CP-03 | ambiguous: CP-02, CP-03 |
| BL-03 | Expansion vessel | CP-05 | CP-05 (any size) | none (steel wanted) | no-match |
| BL-04 | Floor drain | none (no row of class SYN-EC109) | - | - | no-match |
| BL-05 | Pipe clamp | CP-04 | CP-04 | CP-04 | matched: CP-04 |
| BL-06 | Circulation pump | CP-06 | CP-06 (any size) | CP-06 | matched: CP-06 |

## Per-line rows
| line_id | description | qty | unit | candidates | status | unit_same | near_miss | review | note |
|---|---|---|---|---|---|---|---|---|---|
| BL-01 | Water pipe | 120 | m | CP-01 | matched | Y | - | NO | - |
| BL-02 | Radiator valve | 20 | pcs | CP-02,CP-03 | ambiguous | - | - | YES | - |
| BL-03 | Expansion vessel | 1 | pcs | - | no-match | - | CP-05 | YES | underspecified |
| BL-04 | Floor drain | 6 | pcs | - | no-match | - | - | YES | - |
| BL-05 | Pipe clamp | 100 | pcs | CP-04 | matched | N | - | YES | unit E-BOM pcs vs sales_unit pack10 |
| BL-06 | Circulation pump | 2 | pcs | CP-06 | matched | Y | - | YES | underspecified |

## M-BOM draft
| line_id | product_id | supplier | qty | unit | sales_unit |
|---|---|---|---|---|---|
| BL-01 | CP-01 | SynSupplier A | 120 | m | m |
| BL-05 | CP-04 | SynSupplier B | 100 | pcs | pack10 |
| BL-06 | CP-06 | SynSupplier B | 2 | pcs | pcs |

## Open items for the engineer
BL-02, ambiguous, candidates CP-02,CP-03
BL-03, no-match, near miss CP-05
BL-04, no-match, no catalog row of this class
BL-05, matched, unit E-BOM pcs vs sales_unit pack10
BL-06, matched, underspecified

Draft for engineer review. Candidates come only from the supplied synthetic catalog excerpt; no catalog lookup was made.

