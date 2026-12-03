# Try It Out: the unchanged example costs no tokens

When a visitor runs an agent with its example **unchanged**, the job is answered from the example's saved result.
Unchanged means the task text and the input file are the ones `example.yaml` ships. The model is not called, so no
tokens are spent.

This applies only to agents whose `example.yaml` has a `result`. Those are the agents with a deterministic helper:
their saved result is the answer key the helper checks, so it is exactly what a correct run returns. Agents without
a saved result always run the model.

## What the visitor sees

- **Before running:** a note under the Run button: "Unchanged example: running it shows the saved result and its tool
  check, without a model call. Change the task or the file to run the agent." It disappears as soon as the task or
  the file changes.
- **The feed:** `example input unchanged: showing the saved example result (no model call, no tokens used)`, then the
  tool check line, then `agent settled (clean exit)`.
- **The result:** the job is otherwise an ordinary succeeded job. `result.md` is in the artifact, the agent's
  post-run tool check runs on it (badge "Checked by tool: matches", the report, and `ebom.xlsx` for the E-BOM agent),
  and the download and the result view work as for a model run.
- **"Show example result":** hidden while the run's result is the saved example (from the moment the unchanged
  example is run, and after a reload, read from the feed line above), since the same result is already shown. A run
  on the model keeps it.
- **In the pipeline:** step 1 with the example data and the example notes is answered the same way. The later steps
  get handed-over inputs, which are never an example, so they run the model.

## What counts as unchanged

The texts are compared after normalising line endings (CRLF to LF), dropping trailing spaces on each line and dropping
blank lines at either end. Any other change, such as one character in the task, a different file, or a missing or
extra file, runs the model.

## Running the model on the example anyway

- **One job:** submit with the form field `model=always`. The live-run harness `scripts/tryout-run.ts` always sends
  it, so counted live runs and their spend log stay real.
- **On the page:** change the task or the file, even by a word.
- **The whole server:** set `TRYITOUT_EXAMPLE_SHORTCUT=off` (also `0`, `false` or `no`), e.g. on a test deployment
  used to try the model on the examples.

## Code

- `src/lib/server/tryitout/savedExample.ts`: the comparison (`savedExampleFor`) and the switch.
- `src/lib/server/tryItOutRunner.ts`: `runSavedExampleJob`, called first in `runJob`. If the shortcut fails for any
  reason, it falls back to the normal run.
- `src/routes/api/tryitout/jobs/+server.ts`: reads `model=always`.
- `src/lib/components/TryItOutPanel.svelte`: the note.

Tests: `savedExample.test.ts` (every agent with a saved result answers its own unchanged example),
`tryItOutRunner.savedExample.test.ts` (no container call, the check runs, opt-outs) and
`TryItOutPanel.savedNote.test.ts`.
