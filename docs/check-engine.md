# Check engine for the check-line agents

Several agents follow the same skill shape. They write:
- `## <checks>`: one check line per item, e.g. `S-01 key=... test=... | cs_line="..." | flag=Y | verdict=compliant`;
- `## <rows>`: a table, with or without the outer pipes;
- `## <open items>`: one line `<id>, <verdict>, <reason>` per item that needs review.

Every cell of these follows from the input by the skill's rules: copy a line, tick Y/N tests, read the verdict off a
fixed lookup. So a helper can work out the whole expected result. That is what this engine is for.

| Piece | File | Role |
|---|---|---|
| Engine | `src/lib/checks/engine.ts` | Reads the three sections; writes the reference result from the expected records; checks a result line by line, naming every missing, extra, repeated or wrong line with what the tool expects; the mismatch table for the report; the badge summary |
| Requirement rules | `src/lib/checks/requirements.ts` | The `eq` / `ge` / `le` requirement check shared by cut-sheet QA and D2: unit_same, flag, verdict, the `required` and `note` cells |
| Agent modules | `src/lib/checks/cutSheet.ts`, `src/lib/checks/d2.ts` | Read the agent's upload, build one record per item with the skill's rules, and give the agent's section names, table columns, check-line format and closing line |
| CLIs | `scripts/cut-sheet-check.ts`, `scripts/d2-check.ts` | `<upload.txt> [result.md]`: without a result they print the expected result.md; with one they check it (exit 0 match, 1 `MISMATCHES (n)` and n lines, 2 unreadable input) |

## How a result is checked

- **Check lines:** every key the helper writes is compared. Numbers are compared by value (`5.18` = `5.180`), and spaces
  and outer quotes don't count.
- **Table:** every column but the id is compared. A note is checked by its kind: `-`, a unit difference naming both
  units, or "not stated".
- **Open items:** exactly the items with review YES, in input order, each with its verdict. The reason is free text.
- **Findings:** every missing, extra or repeated item is a finding of its own, with the reason ("S-06 is missing from
  the open items: it needs review (not-stated)"). The order is a finding only when the items themselves are right.
- **Report:** in `<helper>-check.md` the mismatches are a table by item, with the tool's value (green) and the agent's
  (red). The badge counts the verdicts the tool made, e.g. "2 compliant, 3 deviation, 1 not-stated; 4 for review".

## What each agent gets

- **An example key:** `example-result.md`, written by its helper, named in `example.yaml` with "Not a model run".
  Running the unchanged example therefore costs no tokens (see `docs/tryitout-saved-example.md`).
- **A post-run check** on every live run (`HELPER_CHECKS` in `src/lib/server/tryitout/postRunCheck.ts`).
- **The helper in the skill download** (`SKILL_HELPERS` in `src/lib/skillHelpers.ts`).
- **An alignment test** `scripts/ddc-alignment.<slug>.test.ts`. It checks that:
  - the helper reproduces the key;
  - every worked line of `SKILL.md` gives the same unit_same, flag and verdict under the helper's rules, so the skill
    and the tool cannot drift apart;
  - broken results are named;
  - an unreadable input exits 2.

  For cut-sheet QA, a live gpt-4.1-mini result is a fixture that must pass.

## Adding an agent of this shape

1. Write `src/lib/checks/<agent>.ts`: read the upload (`sections`, `csvSection`), and build one `ItemRecord` per item
   with the skill's rules (check-line values in the line's order, the table row, the verdict, review, a reason).
   Give an `AgentSpec` with the section names, table columns, check-line format and closing line, copied from the
   skill, and a `runCli`.
2. Write `scripts/<helper>.ts`, a copy of `scripts/cut-sheet-check.ts`.
3. Register the helper in `SKILL_HELPERS` and `HELPER_CHECKS` (with `matchSummary: verdictSummary(...)` and
   `mismatchReport: mismatchReport(...)`).
4. Write the key with the CLI and add `result` and `result_label` to `example.yaml`.
5. Write `scripts/ddc-alignment.<slug>.test.ts` on the model of `ddc-alignment.cut-sheet-qa.test.ts`.

Agents of this shape still without a helper: change-order consistency, daily-report cross-check, punch-list closure,
O&M completeness, QC inspection record and safety observation classification.
