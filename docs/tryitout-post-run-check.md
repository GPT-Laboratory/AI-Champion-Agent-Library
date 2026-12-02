# Try It Out post-run check (optional, per agent)

An agent whose output a deterministic helper can verify gets that check after every successful Try It Out job. The
check is own code, makes no model call and costs no tokens. It catches the slips a small model makes on a lookup
(for example a row sent to review under the wrong rule) and tells the visitor about them in the same run.

## What the visitor sees

- In the progress feed, before `agent settled (clean exit)`: one summary line, then up to 5 findings, indented.
  Example for a result in which the model sent a duplicate of E-04 to review as `no-catalogue`:

  ```
  helper check: 1 mismatch with the ebom-join helper (details in ebom-join-check.md)
    E-12: rule is "no-catalogue", helper says "multi-catalogue"
  ```

- On the page, above the result: a badge "Checked by tool" with the same summary, green when every checked cell
  agrees, amber when there are differences, grey when nothing could be checked. The badge reads the status from
  `GET /api/tryitout/jobs/:id/check` (kept on the job by the server), never from a file of the download: the agent
  can write any file name, so a file could not prove anything.
- In the download, next to the agent's own files: the report (`<helper>-check.md`) with all findings. For
  ifc-ebom-compiler the mismatches are a table, one row per element the agent got wrong, with the class-row
  columns; a cell that differs shows the helper's value (`✓`, a green chip on the page) and the agent's (`✗`, red),
  the other cells show the agreed value. Quantities are compared by value (`5.18` and `5.180` agree). For
  ifc-ebom-compiler also `ebom.xlsx`: the E-BOM lines joined by the tool from the agent's billed rows (metres
  rounded up to whole 3 m sticks, block titles from the upload), the class rows with a per-row "tool check" column,
  the review items and the check summary. It is written only when the class rows meet the contract.

The agent's own files are never changed or removed. The job's status is the agent's: a mismatch does not fail the job,
and a check that throws only gives the line `helper check failed to run; the result is unchecked`. A report or
spreadsheet is left out (with a feed line saying why) when the output already has a file of that name or the artifact
is at its file or size cap; the badge then still shows the status, without a file name.

## Which agents have one

| Agent | Result section checked | Report | Code |
|---|---|---|---|
| ifc-ebom-compiler | `## E-BOM class rows`, against the contract and cell by cell against the helper's own rows | `ebom-join-check.md`, `ebom.xlsx` | `src/lib/ebom/ebomCheck.ts` (CLI `scripts/ebom-join.ts`) |
| warranty-register-check | `## Warranty register check` | `warranty-status-check.md` | `src/lib/warranty/resultCheck.ts` (CLI `scripts/warranty-status.ts`) |
| procurement-lead-time-check | `## Lead time check` | `procurement-lead-time-check.md` | `src/lib/procurement/resultCheck.ts` (CLI `scripts/procurement-lead-time.ts`) |
| material-delivery-check | `## Delivery check` | `delivery-check-check.md` | `src/lib/delivery/resultCheck.ts` (CLI `scripts/delivery-check.ts`) |
| bms-digital-twin | `## Point mapping` | `bms-point-status-check.md` | `src/lib/bms/resultCheck.ts` (CLI `scripts/bms-point-status.ts`) |
| carbon-epd-enrichment | `## Per-product rows` | `carbon-lifecycle-check.md` | `src/lib/carbon/resultCheck.ts` (CLI `scripts/carbon-lifecycle.ts`) |
| qto-normalization | `## Normalised rows` | `qto-group-totals-check.md` | `src/lib/qto/resultCheck.ts` (CLI `scripts/qto-group-totals.ts`) |
| scope-rule-drafter | The notes typed in the task box (numbered S-1, S-2, ... as the skill does) against the attached element facts. `## RULES` and `## Sentence mapping`: every rule in the compiler's grammar, its field a column and its value in the data; one mapping row per note, the unturned notes copied. Per note, the same lookup as the tool step (exclusion wording, values named): a rule from a note without a wording, naming no value, naming two or more, or naming another value is a finding, and so are not-an-exclusion for a note with a wording and no-field-value for a note that names a value. Each finding says what the tool expected, e.g. `S-6: made the rule type_name = Round duct, but the note names no value of the data -> expected not-a-rule (no-field-value, or not-about-elements)`. The report also has the dry run (which elements each rule would exclude) and a per-note table: what the tool found next to what the agent made of it. The badge shows the dry run, e.g. "2 rules, all valid: text:1 excludes E-06; text:2 excludes E-05" | `rule-check-check.md` | `src/lib/rules/ruleCheck.ts` (CLI `scripts/rule-check.ts`) |
| product-sourcing-mbom | `## Matching stages` (per line and stage, the catalog rows left; notes in parentheses are free text), `## Per-line rows` (candidates, status, unit_same, near_miss, review and the copied cells; the note is free text), `## M-BOM draft` (exactly the matched lines, with the hit's supplier and sales unit) and the line ids of `## Open items for the engineer`, against the skill's equality rules. A missing section or a section that is not a table (an M-BOM draft written as CSV) is one finding; the other sections are still checked. Tables without the outer pipes are read. When the whole `## Per-line rows` table is missing, the report lists the headings the result has instead. The badge carries the counts, e.g. "3 matched, 1 ambiguous, 2 no-match; 5 for review" (the tool may count; the agent never does) | `sourcing-match-check.md` | `src/lib/sourcing/mbomCheck.ts` (CLI `scripts/sourcing-match.ts`) |
| cut-sheet-qa | `## Requirement checks` (every key of every check line), `## Requirement rows` (every cell; the note by its kind) and `## Open items for the engineer` (the review items, in order, with their verdicts), against the cut-sheet-check helper on the shared check engine (`docs/check-engine.md`) | `cut-sheet-check-check.md` (mismatch table by line) | `src/lib/checks/cutSheet.ts` (CLI `scripts/cut-sheet-check.ts`) |
| d2-code-validation | The same three sections, against the d2-check helper (a requirement row finds the design line with its room and key) | `d2-check-check.md` (mismatch table by line) | `src/lib/checks/d2.ts` (CLI `scripts/d2-check.ts`) |

Each check reads `result.md` first, else any `.md`/`.txt` of the output with that section, and takes the upload as
input (with no upload, the task text). The six table helpers are wired through `helperCheck` with the same
`runCli(input, result)` their CLI uses, so the app and `npx tsx scripts/<helper>.ts <input> <result>` agree.

## Tool step before the run

The same idea, in front of the model: an agent can have a deterministic step that rewrites its input before the run
(`PRE_RUN_STEPS` in `src/lib/server/tryitout/preRunStep.ts`), so the model copies a tool's answer instead of working
it out. It runs on both paths, writes one feed line, and leaves the input unchanged (with a feed line saying so) if
it cannot read it. Uploads of agents without a step are passed on byte for byte.

| Agent | What the step writes | Code |
|---|---|---|
| ifc-ebom-compiler | Four last ELEMENTS columns, each the answer of one part of the skill's step table, worked out with the same rules as the ebom-join helper: `excluded_by` (the id of the first scope rule whose field holds exactly its value, or `-`), `block_known` (Y/N: loc_block is a block of BLOCKS), `catalogue_match` (the one matching CATALOGUE designation, `none` or `several`) and `qty_source` (`count`, `stated`, `geom`, `zero`, `unsettled`, or `-` without a single match); a section `## RULES NOT TIED TO DATA` (rule lines with a broken shape or an unknown field, or `none`); the whole answer to copy: `## CLASS DECISIONS` (the helper's class rows as the result table) and `## REVIEW ITEMS` (the review table, or `none`); and, for the model's own work, `## FACTS TO CHECK` (cells a lookup can tell are unreadable: an ifc_class or geom_family the catalogue does not have, a size that is not a whole number, a loc_block that is not a block, a stated length about 1000 times the geometry reading) and `## KNOWN VALUES` (per field, the values a repair may name). The model copies the decisions and proposes fact repairs (`## Fact repairs`: which known value a cell meant); the check (`src/lib/ebom/repairs.ts`) accepts a repair only when it names a value the data uses, applies the accepted ones and reports the class rows and E-BOM lines after them (also in `ebom.xlsx`). It decides no class row (live runs with the four columns alone still billed or reviewed elements whose `excluded_by` held a rule id). The step table stays in the skill for use without the tool. Given tool columns or sections are replaced, never trusted. Feed line: `tool step: excluded_by, block_known, catalogue_match and qty_source worked out for 11 elements from 2 rules (excluded: E-05 rules:2, E-06 rules:1); 1 not tied to data; class rows written for the model to copy: 3 bill, 2 exclude, 6 review` | `src/lib/ebom/prepare.ts` |
| product-sourcing-mbom | Two sections: `## MATCHING STAGES` (a sentence and a table: per E-BOM line, the catalog rows left after the class, size and material tests, e.g. `\| BL-03 \| Expansion vessel \| CP-05 \| CP-05 (any size) \| none (steel wanted) \| no-match \|`) and `## LINE DECISIONS` (the per-line rows). The model copies both into its result and writes only the M-BOM draft and the open items from them; the 36 per-catalog-row check lines are gone. Given sections are replaced. Feed line: `tool step: 6 E-BOM lines matched against 6 catalog rows (3 matched, 1 ambiguous, 2 no-match)` | `src/lib/sourcing/mbomCheck.ts` (`prepareSourcingUpload`) |
| scope-rule-drafter | A section `## VALUES`: for `ifc_class`, `type_name`, `system`, `size_mm` and `loc_block`, every value that occurs in ELEMENTS, each block with its tab and title (`K2 (Basement, Storage rooms)`). With the notes (the task text, which the step also gets), a section `## NOTE LOOKUP`, one line per note: `S-4: wording: supplied by \| named: type_name = Exhaust valve; loc_block = K2 \| note: ...`. The skill's step table reads these lines: no wording is not-an-exclusion, two or more named values is more-than-one-condition, none is no-field-value, and a rule is always the one named value. The model judges only "work on elements, not elements" and "one value, but narrowed". Given VALUES and NOTE LOOKUP sections are replaced. Feed line ends `; 6 notes looked up (5 with an exclusion wording, 3 naming exactly one value)` | `src/lib/rules/ruleCheck.ts` (`prepareRuleUpload`) |

The post-run check compares the result with the original upload, so the step and the check cannot hide each other's
mistakes. On the direct-model fallback, a job with a file also sends the task text (behind its own data delimiter),
as the container path does with `task.txt`.

## Adding one

1. Put the check logic in `src/lib/` as pure code (no I/O), so the CLI and the app run the same thing.
2. A helper with `runCli(input, result)` (exit codes 0 match, 1 `MISMATCHES (n)` then exactly n lines, one per finding;
   anything printed after them, such as a dry-run table, is shown in the report but not counted; 2 bad input):
   add a row to `HELPER_CHECKS` in `src/lib/server/tryitout/postRunCheck.ts`. Anything else: add a `PostRunCheck` to
   `POST_RUN_CHECKS`. It gets the task text, the upload as text (or null) and the output files, and returns the
   report file name and text, one summary line, the status (`match`, `differences`, `not-checked`), the findings and
   optional attachments.
3. Add tests in a new test file (pre-existing test files stay unmodified, `src/lib/mcptest/criteria.test.ts`).

The check runs on both paths: the Pi container (`src/lib/server/tryitout/piRunner.ts`) and the direct-model fallback
(`src/lib/server/tryItOutRunner.ts`).
