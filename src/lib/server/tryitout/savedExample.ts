// src/lib/server/tryitout/savedExample.ts
// Server-only module — SvelteKit enforces that src/lib/server/ cannot be imported client-side.
//
// The saved-example shortcut (docs/tryitout-saved-example.md): a job whose task and input file are the agent's Try It
// Out example, unchanged, gets the example's saved result instead of a model call, so showing an example costs no
// tokens. Only agents whose example.yaml has a `result` (the answer keys their helpers check) take part. The job is
// otherwise an ordinary job: the result goes into the artifact and the agent's post-run tool check runs on it.
//
// "Unchanged" ignores line endings, trailing spaces and blank lines at either end, nothing else. A job submitted with
// the form field `model=always` (the live-run harness scripts/tryout-run.ts) always reaches the model, and
// TRYITOUT_EXAMPLE_SHORTCUT=off turns the shortcut off for the whole server.
import { loadTryItOutExample } from '../tryItOutExample'
import type { TryItOutExample } from '$lib/tryItOutExample'

/** The text as compared: LF line ends, no trailing spaces, no blank lines at the ends. */
export const normalised = (s: string): string =>
  s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .trim()

/** On unless TRYITOUT_EXAMPLE_SHORTCUT is off, 0, false or no. */
export const shortcutEnabled = (env: Record<string, string | undefined> = process.env): boolean =>
  !/^(off|0|false|no)$/i.test(env.TRYITOUT_EXAMPLE_SHORTCUT?.trim() ?? '')

/**
 * The saved result when `task` and `upload` (null: no file) are the agent's example unchanged; null otherwise, also
 * when the agent has no saved result or its example cannot be loaded.
 */
export async function savedExampleFor(
  agentId: string,
  task: string,
  upload: string | null,
  load: (slug: string) => Promise<TryItOutExample | null> = (slug) => loadTryItOutExample(slug),
): Promise<{ text: string; label: string } | null> {
  let ex: TryItOutExample | null
  try {
    ex = await load(agentId)
  } catch {
    return null
  }
  if (!ex?.result) return null
  if (normalised(task) !== normalised(ex.task)) return null
  if (ex.file ? upload === null || normalised(upload) !== normalised(ex.file.text) : upload !== null) return null
  return { text: ex.result.text, label: ex.result.label }
}

/** The feed line of a job answered from the saved example. */
export const SAVED_EXAMPLE_EVENT = 'example input unchanged: showing the saved example result (no model call, no tokens used)'
