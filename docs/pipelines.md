# Pipelines

A pipeline runs several agents one after the other on one page, with a deterministic tool between each pair and a
human approval at each hand-over. Each step is an ordinary Try It Out job (`src/lib/tryItOut.ts`, the job API is
unchanged), so each step gets its own tool step, tool check and download, exactly as on the agent's own page.
The runner is generic: a pipeline is a `pipeline.yaml` naming agents and the hand-over between each pair. There are
two: "Plain-language rules to E-BOM to M-BOM" and "Clashes to RFIs". To add one,
see [adding-a-pipeline.md](adding-a-pipeline.md).

## Plain-language rules to E-BOM to M-BOM

Page: `/pipelines/rules-to-mbom`. Definition: `data/pipelines/rules-to-mbom/pipeline.yaml`. Ways in: the "Agent pipelines"
link in the catalog's filter bar, next to Status (the list `/pipelines`, every folder of `data/pipelines`) and each member agent's page ("Step n of
the pipeline …").

| # | What happens | Who |
|---|---|---|
| Inputs | Element facts (the Scope Rule Drafter's example data, or your own file in the same format) and scope notes typed one per line (prefilled with the rule agent's example notes). If the data already has scope rules: keep them and add the new ones (default), replace them, or use only them (step 1 is skipped). The product data of step 3 (designation mapping and catalog excerpt) can be viewed here too. | you |
| 1 | Scope Rule Drafter: notes to scope rules; the rule-check tool checks them and shows what each excludes. | model, tool |
| Gate 1 | The rules, editable. "Approve and continue" puts them into `## RULES` of the element facts (`ebomUpload`, the same splice as the one-click hand-over). | you, tool |
| 2 | IFC EBOM Compiler on that data; its tool step works out every class row and review item (and the four lookup columns behind them) for the model to copy, and its check compares every class row with the ebom-join helper (a table of the elements the model got wrong, tool value in green, the model's in red); `ebom.xlsx` is offered. | model, tool |
| Gate 2 | The ebom-join tool joins the class rows into E-BOM lines (block x designation, metres up to whole 3 m sticks) and maps each designation to product class, size and material (`designation-mapping.csv`). The rows are the tool's own unless you pick the agent's: when the agent's differ, the gate names the elements and offers both (the tool's by default, so a slip such as a billed element that a rule excludes never reaches the M-BOM). The agent's rows must meet the contract, or the pipeline stops here. With the tool's rows, the E-BOM agent's fact repairs are applied first: they are shown one per line, editable, and the tool refuses any that names a value the data does not use. The E-BOM lines are editable too (CSV), like the rules at gate 1; lines the sourcing helper cannot read stop the hand-over. The gate also shows the Product Sourcing input: the lines and the catalog excerpt they are matched against, and the mapping. | tool, you |
| 3 | Product Sourcing E-BOM to M-BOM on those lines and the catalog excerpt (`catalog-excerpt.csv`); its tool step does the matching and shows it as stages (same class, then size, then material): matched, ambiguous or no-match per line, an M-BOM draft and open items; the sourcing-match tool checks every cell. | model, tool |

The hand-overs are `rules-into-facts` and `ebom-lines-for-sourcing` in `src/lib/pipeline/handovers.ts`, built on the
pure functions of `src/lib/pipeline/rulesToMbom.ts` (tested in `rulesToMbom.test.ts`, including the whole chain run
with tools only). The page is `src/routes/pipelines/[slug]` with the generic `src/lib/components/PipelineRunner.svelte`;
the loader is `src/lib/server/pipelines.ts`.

The example is built so the last step shows each sourcing outcome: the bend matches but is sold in packs of 5 (unit
review), the 250 duct matches cleanly, the 100 duct has two suppliers (ambiguous).

Larger inputs for testing are in `data/test-sets/` (40 and 160 elements, 10 and 16 notes; see its README): attach
`element-facts-medium.txt` or `element-facts-large.txt` as your own element facts and paste the matching
`scope-notes-*.txt`. `element-facts-messy.txt` (with `scope-notes-medium.txt`) is the set for the E-BOM agent's own
work: facts written the way exports write them, which only its fact repairs make billable (key:
`element-facts-messy.repairs.csv`). The mapping and catalog excerpt cover every designation of those sets.

All data is synthetic. Every result is a draft for expert review.

## Clashes to RFIs

Page: `/pipelines/clashes-to-rfis`. Definition: `data/pipelines/clashes-to-rfis/pipeline.yaml` (no data files).

| # | What happens | Who |
|---|---|---|
| Inputs | A clash report (CSV export of a coordination run: Clash Prioritization's example, or your own file in the same columns) and the task for step 1. | you |
| 1 | Clash Prioritization: one row per clash with status, the four tests, the priority from the truth table, and the resolution type and responsible discipline from the pair lookup. With the example unchanged, the saved result is shown (no model call). | model |
| Gate | The clash-classify tool (`src/lib/clash/clashClassify.ts`) works out every row by the skill's rules. If the agent's rows differ, the gate names the clashes and offers both (the tool's by default); if they cannot be read, only the tool's can be handed over. The clash-patterns tool groups the open clashes that share an element into findings, with the highest priority of the group, and leaves closed clashes out. The findings table is editable: write the open questions and owners the tool could not (the gate lists the rows still to complete), delete findings that need no RFI. Below the box, an open view follows every edit: the findings as they will be handed over (as a table), each change against the tool's findings (changed cell, deleted or added finding), and the tool's pattern groups. Edits the RFI agent cannot read (header, eight cells, a known priority, unique ids) stop the hand-over. | tool, you |
| 2 | RFI Generation from Findings: one RFI draft per finding, in the RFI system's template. | model |

The hand-over is `clash-findings-for-rfis` in `src/lib/pipeline/handovers.ts`, built on `src/lib/pipeline/clashesToRfis.ts`
(tested in `clashesToRfis.test.ts`, including the example report through the tool's rows and the clash-patterns
helper into an RFI input). `scripts/clash-classify.test.ts` keeps the tool, the skill and the answer key in step: the
same pair lookup line for line, and every worked row of the skill reproduced.

The example gives four findings from eight clashes: the three clashes of supply duct SD-12 are one CRITICAL finding,
the two of riser RS-3 one HIGH finding, CL-007 has no penetration value (its question is a note the coordinator should
turn into a question), and the resolved CL-006 is left out. No finding has a question yet: that is the coordinator's
part at the gate.

## Live flowchart

Every pipeline page shows the run as a flowchart beside the steps (on the right on wide screens, below the steps on
narrow ones; it stays in view while the page scrolls). The stages are the inputs, each agent step, the tool and your
approval between two steps, and the drafts at the end, coloured like the agent flowchart (blue the model, green a tool,
amber you, grey data). The stage the run is at is outlined and marked "Now" (`aria-current="step"`): the inputs before
the run, a running step, a hand-over waiting for your approval, the drafts when the run is done, or the stage where
it failed or stopped. A finished step shows its tool check, and each stage links to its part of the page while that
part is shown. The states come from `src/lib/pipeline/pipelineFlow.ts` (pure, tested in `pipelineFlow.test.ts`); the
chart is `src/lib/components/PipelineFlowchart.svelte`, plain HTML rather than Mermaid so it follows every change at once.

## Notes

- The steps run in the visitor's session one after the other; on the container path each step warms its own
  container (the session's container is replaced when the agent changes), so a step can take a little longer to start.
- There is no `kind: system` catalog entry: with `AGENT_KINDS` on, `data/agents` may only add the library's own
  MCP-server entries (`scripts/ingest.kinds.test.ts`), and the flag is off by default. The agent-page links lead here.
- Running a pipeline needs all its agents to be runnable; otherwise the page says so and the run button is off.
