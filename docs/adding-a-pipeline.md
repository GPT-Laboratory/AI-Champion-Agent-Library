# Adding a pipeline

A pipeline runs several agents one after the other on one page, `/pipelines/<slug>`. Between each pair of agents
there is a **hand-over**: a deterministic tool step that turns the previous agent's result into the next agent's
input, and a **gate** where the visitor reviews that input, may edit it, and approves it. Each agent step is an
ordinary Try It Out job, so it gets its own tool step, tool check and download, exactly as on the agent's own page.
The job API is unchanged and the steps run in the visitor's browser session.

The shipped pipelines, "Plain-language rules to E-BOM to M-BOM" and "Clashes to RFIs", are described in
[pipelines.md](pipelines.md).

| Piece | Where | What it does |
|---|---|---|
| Definition | `data/pipelines/<slug>/pipeline.yaml` | The agents in order, the hand-over between each pair, and the data files the hand-overs read |
| Hand-overs | `src/lib/pipeline/handovers.ts` (`HANDOVERS`) | Each hand-over's gate fields and its `build` (the next input). Pure, client-safe, no model call |
| Loader | `src/lib/server/pipelines.ts` | Reads and validates the definitions, and adds each agent's title, example task and labels |
| Runner | `src/lib/components/PipelineRunner.svelte` | Generic. Runs the jobs and draws each gate from its hand-over's description. It knows no agent |
| Pages | `src/routes/pipelines/` | `/pipelines` (the list) and `/pipelines/<slug>` (the runner). Every folder of `data/pipelines` shows up |

## The quick way: YAML only

When the next agent can read the previous agent's `result.md` as its input file, use the generic hand-over
`result-as-input`. Its gate shows the result in a text box. The visitor can edit it, and the edited text becomes the next agent's
input file (`previous-result.md`). No code is needed:

```yaml
# data/pipelines/clashes-ranked/pipeline.yaml (a sketch)
title: Clashes ranked, then RFIs
summary: >-
  Rank the clashes of a coordination run, then draft an RFI for each finding that needs one. You review the ranking
  before the RFIs are drafted.
task_hint: Say what to rank by; the clash list is the attached file.
steps:
  - agent: clash-prioritization
    label: "model: rank the clashes"
  - handover: result-as-input
  - agent: rfi-generation-from-findings
    label: "model: draft the RFIs"
```

`result-as-input` only works as well as the next agent reads the previous result. Here the RFI agent's skill expects a
findings table (`finding_id | clash_ids | priority | ...`), and the clash ranking is not one. With `result-as-input`,
the visitor would have to edit the result into that shape at the gate. The shipped pipeline of these two,
`clashes-to-rfis`, therefore has a hand-over of its own, `clash-findings-for-rfis`, that writes the findings table from
the ranking with the clash-patterns helper (see [Writing a hand-over](#writing-a-hand-over); the sketch there is a variant
that also reads a contacts file).

Then:

1. Check that every agent named is runnable in Try It Out (`tryItOutMode: runnable`, see
   `scripts/set-try-it-out-mode.ts`). Otherwise the page says so and the run button is off.
2. Check that the first agent's `data/tryitout-prompts/<slug>/example.yaml` has a `file`. It is the pipeline's
   starting data, and its `file_label` and `task_label` label the page's inputs. The task box starts with that
   example's `task`. Every later agent gets its own example `task` as its task text.
3. Open `/pipelines/<slug>` with the dev server. The list page `/pipelines` and each member agent's page ("Step n of
   the pipeline …") link to it.
4. Add a test (see [Tests](#tests)).

## pipeline.yaml

| Key | Required | Meaning |
|---|---|---|
| `title` | yes | Page heading and list entry, at most 120 characters |
| `summary` | yes | One paragraph under the title, at most 1000 characters |
| `task_hint` | no | One line under the first agent's task box |
| `steps` | yes | Agents and hand-overs, alternating, starting and ending with an agent: `- agent: <slug>` (optional `label:`, shown after the agent's title, e.g. `"model: notes to scope rules"`) and `- handover: <id>` (an id of `HANDOVERS`). At least two agents, at most eight |
| `files` | no | Data files in the pipeline's folder that the hand-overs read: `- name: <file>` and `label:` (the page offers "View <label>" with the inputs) |

The loader refuses a definition, with a message naming the problem, when:
- the steps do not alternate;
- a hand-over id is unknown;
- a hand-over is placed after or before an agent other than the ones it declares (`from` and `to`);
- a hand-over needs a file that `files` does not list.

A broken definition leaves the pipeline off the list page and never breaks an agent page. `src/lib/server/pipelines.test.ts`
loads the shipped definitions, so CI fails on a broken one.

## Writing a hand-over

Write a new hand-over when the next agent needs something other than the previous result as it stands: a part of
it spliced into the pipeline's data, a join, a mapping through a data file, a check that must stop the pipeline.
Add it to `src/lib/pipeline/handovers.ts` and to `HANDOVERS`. The pure functions it calls belong in a module of
their own, with their own tests. `src/lib/pipeline/rulesToMbom.ts` and `src/lib/pipeline/clashesToRfis.ts` hold the
ones the shipped pipelines use.

```ts
export const myHandOver: HandOver = {
  id: 'findings-with-contacts',           // what pipeline.yaml names; lower case and hyphens
  title: 'Tool: findings into the RFI input',
  from: 'clash-prioritization',           // optional: the loader refuses any other order
  to: 'rfi-generation-from-findings',
  needs: ['project-contacts.csv'],        // optional: data files it reads (ctx.files[name])
  fields: [
    {
      id: 'findings-contacts',            // unique across all hand-overs; the page uses #pipeline-<id>
      kind: 'text',                       // a text box; or 'choice' with options
      label: () => 'Findings for the RFI agent, one per line; edit or delete lines',
      initial: (ctx) => findingsOf(ctx.prev.result).join('\n'),
      messages: (ctx, v) => ({ warnings: unreadable(v['findings-contacts']) }),
    },
  ],
  build: (ctx, v) => {
    const text = rfiInput(v['findings-contacts'], ctx.files['project-contacts.csv'])
    return text ? { fileName: 'findings.txt', text, problems: [] } : { fileName: '', text: '', problems: ['no finding to hand over'] }
  },
}
```

What the runner gives a hand-over (`GateContext`):

- `data`: the pipeline's starting data (the example file, or the visitor's own file);
- `start`: the values of the start fields;
- `prev`: the agent step just run: its `slug`, `task`, the `input` file it got, its `result` (`result.md`, `''` if
  it was skipped) and `skipped`;
- `files`: the pipeline's data files by name.

What the runner does with a hand-over:

- **Fields** are drawn in order: a text box (`kind: 'text'`, always monospace) or radio buttons
  (`kind: 'choice'`, with `options`).
  - Each field's `initial(ctx, values)` is its default, and it may read the fields before it.
  - When the visitor changes a field, every field after it goes back to its default. In the shipped gate 2,
    switching the row source or editing the repairs rebuilds the E-BOM lines.
  - `show` hides a field (its value is kept).
  - `messages` puts text under it: `info` (paragraphs), `list` (monospace) and `warnings` (red, not blocking).
  - `notes` does the same at the top of the gate.
- **`build(ctx, values)`** is worked out again on every edit.
  - `text` is the next agent's input file, named `fileName`.
  - `text: ''` with `problems` shows the problems and hides "Approve and continue". Use it for anything the next
    agent cannot read: check the text with that agent's own parser, as `sourcingUpload` does.
  - `views` are "View …" sections at the gate, e.g. the next input together with its reference data. They are
    collapsed unless marked `open: true`, and worked out again on every edit like the rest of `build`, so a view of
    the edited fields follows the edits (the clash gate's findings view does). The visitor's own open or closed
    choice is kept while they edit.
- **`startFields`** are drawn with the pipeline's inputs, before anything runs (`ctx.prev` is empty there).
- **`skipsPrevious(ctx)`**: when it returns true, the agent before the gate is not run (status "Skipped"), and the
  gate passes at once with its defaults. Use it when the data already holds what that agent would write. The
  shipped example is "use only the data's own rules", which skips the rule agent.

Rules for hand-overs, so a pipeline stays a chain of checked steps:

- **No model call, no I/O, no randomness.** The page and the tests run the same code.
- **Never trust the previous agent's output as it stands.** Read it with the tool that checks that agent, if there
  is one (`parseResultTable`, `checkRepairs`, the agent's helper). Hand over the tool's own answer where the tool
  can work it out. `ebom-lines-for-sourcing` hands over the tool's class rows unless the visitor picks the agent's.
- **Show what is handed over, and let the visitor change it.** Every gate is a human approval, so edits are the
  visitor's decision. Check edits against the data, as the repair lines are, and refuse anything the next agent
  cannot read.
- Keep the agents' own contracts. A hand-over writes input files in the format the next agent's `SKILL.md` and tool
  step read. If the next agent has a tool step before its run (`src/lib/server/tryitout/preRunStep.ts`), it runs on
  the handed-over file as on any upload.

## Tests

- **Hand-over:** unit tests for its pure functions, and for the hand-over itself through `initialValues`, `setField`
  and `build` (see `src/lib/pipeline/handovers.test.ts`). The strongest test runs the whole chain with tools only:
  each agent's answer key, or the result its helper would write, through every hand-over. Check that the last
  agent's input reads and gives the expected outcome (see `rulesToMbom.test.ts` and `scripts/test-sets.test.ts`).
- **Definition:** `src/lib/server/pipelines.test.ts` loads every shipped `pipeline.yaml`. Add the new slug to its
  expectations (the list and the step numbers of the agent pages).
- **Page, for a new hand-over:** a runner test with the fake job API, as in
  `src/lib/components/PipelineRunner.test.ts`. Submit, finish the job, check the gate's fields, edit, approve, and
  check what the next job got.
- **Then:** the full suite, `npm run build`, `scripts/check-ddc-decoupling.sh` and the confidential-name scan, as for
  any change. Add a section on the new pipeline to [pipelines.md](pipelines.md).

## Limits

- **Runs in the browser, client-side:** one Try It Out job per agent, in the visitor's session. Closing the page
  stops the pipeline. A server-side pipeline job would need a decision on running systems
  (`docs/agent-capability-matrix.md`).
- **Linear only:** no branches, no loops, and only one agent per step.
- **Inputs:** each agent gets one input file and its example task (only the first agent's task is editable). The
  hand-over reads only `result.md` of the step before it, plus the pipeline's data files.
- **Not a catalog entry:** there is no `kind: system` catalog entry for a pipeline. With `AGENT_KINDS` on,
  `data/agents` may only add the library's own MCP-server entries (`scripts/ingest.kinds.test.ts`).
