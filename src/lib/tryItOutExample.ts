// src/lib/tryItOutExample.ts
// Shared (client-safe) shape of an agent's optional Try It Out example. Loaded on the server from
// data/tryitout-prompts/<slug>/example.yaml by src/lib/server/tryItOutExample.ts; rendered by TryItOutPanel.
// Kept out of src/lib/tryItOut.ts, whose types are frozen by docs/job-api-contract.md.

export interface TryItOutExample {
  /** Default task text; prefilled in the Task field. */
  task: string
  /** Default input file; attached by default, and viewable so visitors see the input format. */
  file: { name: string; text: string } | null
  /** Saved result for the default task and file; shown without a model call. `label` says where it came from. */
  result: { label: string; text: string } | null
  /** Optional wording for the panel: the task and file field labels, a hint under the task, the task placeholder. */
  labels?: { task?: string; file?: string; hint?: string; placeholder?: string }
}

/** The feed line of a job answered from the saved example (src/lib/server/tryitout/savedExample.ts). */
export const SAVED_EXAMPLE_EVENT = 'example input unchanged: showing the saved example result (no model call, no tokens used)'
