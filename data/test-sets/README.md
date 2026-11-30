# Larger test sets (synthetic)

Invented data for an invented building, larger than the agents' Try It Out examples, for testing the Scope Rule
Drafter, the IFC EBOM Compiler, Product Sourcing and the pipeline `/pipelines/rules-to-mbom` on more than a handful of
rows. Written by `scripts/make-test-sets.ts` (deterministic, so the files never drift); `scripts/test-sets.test.ts`
checks they are up to date and that their keys agree with the helpers. To change a set, change the generator and run
`npx tsx scripts/make-test-sets.ts`.

| File | For | Size |
|---|---|---|
| `element-facts-medium.txt` | Scope Rule Drafter (attach as the file) and the pipeline ("Attach your own element facts") | 40 elements, 5 blocks, 18 catalogue rows, no rules |
| `element-facts-large.txt` | the same | 160 elements, 10 blocks, 18 catalogue rows, no rules |
| `scope-notes-medium.txt` | Scope Rule Drafter task box / pipeline notes, with the medium facts | 10 notes |
| `scope-notes-large.txt` | the same, with the large facts | 16 notes |
| `scope-notes-*.key.csv` | the expected outcome per note (rule, field, value or reason); `(judgement)` marks the rows that depend on the step table's two judgement calls | |
| `element-facts-with-rules-medium.txt` | IFC EBOM Compiler alone: the medium facts with the key's rules (ids `rules:n`) and one line that is not a rule | 40 elements: 20 bill, 15 exclude, 5 review |
| `element-facts-with-rules-large.txt` | the same, large | 160 elements: 50 bill, 67 exclude, 43 review |
| `sourcing-lines-large.txt` | Product Sourcing alone | 30 E-BOM lines, 16 catalog rows |
| `element-facts-messy.txt` | the pipeline (with `scope-notes-medium.txt`): the E-BOM agent's fact repairs | the medium facts with 10 cells written the way exports write them, plus 5 elements (3 of them traps) |
| `element-facts-with-rules-messy.txt` | IFC EBOM Compiler alone, the same | 45 elements, the medium rules |
| `element-facts-messy.repairs.csv` | the expected repair per broken cell (`(none)` for the traps) and the outcome after the repairs | 15 rows |

What they cover:

- **Notes**: every row of the rule agent's step table, including the traps: values the data does not hold ("fire
  dampers", "hot-water pipes" when the system is `HOT-WATER-1`), notes naming two or more values (a type and "the
  basement", which names two blocks), a block named by its title ("the machine room" is `K4`), requirements without
  an exclusion wording, and work on elements (insulation, supports, painting).
- **Element facts**: every E-BOM outcome in the large set: billed by count, stated length and measured geometry;
  excluded by each rule; review for an unknown or `review` block, no catalogue row (size 315 ducts, size 28 copper
  pipes, temporary ducts, ...), two catalogue rows (`SYN Tee 250` and `SYN Tee 250 reducing`), zero or negative length
  and an unsettled length.
- **Messy facts**: a block named by its title (`Machine room`; `Staircase A apartments`, the title of an IV and an
  LVV block, so the discipline decides), sizes as `22 mm` and `Ø160`, a geom_family `T-branch`, an IFC proxy that is
  a bend, Finnish type names (`Pyöreä kanava`, `Väliaikainen kanava`), a misspelt and an unlabelled sprinkler system,
  and a length stated in millimetres (`5190` against a 5.190 m centreline). Without repairs the tool alone bills
  5190 m of duct and three elements a rule excludes; with the key's repairs the first 40 elements give the medium
  set's class rows back. The traps (`Ø300`, a pipe support `Kannake`, `Staircase B`) have no right repair: the agent
  must leave them in review, never pick the nearest size.
- **Pipeline**: every billed designation of the sets has a row in `data/pipelines/rules-to-mbom/designation-mapping.csv`,
  and the catalog excerpt there gives matched, ambiguous and no-match lines.

The helpers give the reference for each run: `rule-check` (with `--task` and the notes file), `ebom-join` and
`sourcing-match`, without a result file, print what the tool expects. Expect the large sets to be slow and costly for
the model (160 class rows in one answer); that is what they are for.
