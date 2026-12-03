# Agent flowcharts ("How this agent works")

Every agent with a skill gets a flowchart on its page, under the summary: what goes in, what the AI model does, what
fixed-rule tools do around it, what comes out and what a person decides. It is meant for someone who has never seen
the agent: plain words, a few boxes, one colour per kind of step.

| Colour | Kind of step |
|---|---|
| Blue (in a dashed box) | The AI model: the agent's own steps, side by side |
| Green | A tool: fixed rules, no AI (prepares the input, checks the result, or works on the result) |
| Amber | A person: who reviews the draft and what they decide |
| Grey | What goes in and what comes out, and the pipeline neighbours (dashed arrows) |

The same steps are always on the page as a numbered text list ("Text version"). Screen readers get that list, and it
is what shows if the chart cannot be drawn.

## Where the content comes from

| Part | Source |
|---|---|
| Input, the agent's steps, output, review | `data/tryitout-prompts/<slug>/flow.yaml`, written in plain words from the agent's entry, skill and example |
| Which tool steps appear | The code that runs them, never the file: a tool before the model (`PRE_RUN_STEPS`, or a skill helper with a `before` step), a tool check after it (`POST_RUN_CHECKS`), a tool that works on the result (a skill helper that is not the check) |
| "Comes from" / "Goes on to" | The pipeline the agent is a step of (`data/pipelines`) |

`flow.yaml` must give text for exactly the tool steps the agent has. `src/lib/server/agentFlow.ts` refuses a file
that leaves one out or adds one that does not run, so the chart cannot show a tool that does not exist or hide one
that does. `src/lib/server/agentFlow.test.ts` checks every shipped file that way and runs every chart through
Mermaid's own parser.

## flow.yaml

```yaml
input: "Clash report from the coordination model (CSV)"      # what goes in, at most 90 characters
steps:                                                        # what the model does: 2 to 4 steps, at most 80 each
  - "Answers four yes/no tests for each clash"
  - "Reads the priority from a fixed table"
  - "Looks up the resolution type and who should resolve it"
output: "Prioritised clash list, one row per clash"            # what comes out (a draft), at most 90
tool_after: "groups the open clashes that share an element into findings for RFIs"
review: "The BIM coordinator confirms priorities and owners"   # who decides what, at most 90
```

The tool keys `tool_before`, `tool_check` and `tool_after` are each required exactly when the agent has that tool
step. They take at most 100 characters and read after "Tool:". Write for a site engineer, not a developer: no file
names, column names or code words. The file is site configuration and is not part of the skill download.

## Code

- `src/lib/agentFlow.ts`: the flow as Mermaid text and as text lines (pure, tested in `agentFlow.test.ts`).
- `src/lib/server/agentFlow.ts`: reads and checks `flow.yaml`, adds the tool steps and pipeline neighbours.
- `src/lib/components/AgentFlowchart.svelte`: draws the chart with the `mermaid` package, with the legend and the text
  version. Mermaid is loaded only in the browser and only on a page with a flow, with `securityLevel: 'strict'`.
- The agent page (`src/routes/agents/[slug]`) adds the `flow` key only for an agent with a flow. A broken file is
  logged and leaves the page without a chart.
