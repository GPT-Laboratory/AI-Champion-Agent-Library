// Server-only: an agent's flowchart data (docs/agent-flowcharts.md). The plain-language text is the agent's own
// data/tryitout-prompts/<slug>/flow.yaml; which tool steps appear is decided by the code that runs them, never by the
// file: a tool before the model (PRE_RUN_STEPS, or a helper the skill needs first), a tool check after it
// (POST_RUN_CHECKS), and a tool that works on the result (a skill helper that is not the check). The file must give
// text for exactly those steps, so the chart cannot show a tool that does not run or hide one that does.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import type { AgentFlow } from '$lib/agentFlow'
import { SKILL_HELPERS } from '$lib/skillHelpers'
import { PRE_RUN_STEPS } from './tryitout/preRunStep'
import { POST_RUN_CHECKS } from './tryitout/postRunCheck'
import { listPipelines } from './pipelines'

export const PROMPTS_DIR = join(process.cwd(), 'data', 'tryitout-prompts')
const SLUG = /^[a-z0-9][a-z0-9-]*$/

const line = (max: number) => z.string().trim().min(3).max(max).refine((s) => !/[\r\n]/.test(s), 'one line')
const FlowSchema = z
  .object({
    input: line(90),
    tool_before: line(100).optional(),
    steps: z.array(line(80)).min(2).max(4),
    tool_check: line(100).optional(),
    output: line(90),
    tool_after: line(100).optional(),
    review: line(90),
  })
  .strict()

/** Which tool steps the app runs for an agent. */
export function toolSteps(slug: string): { before: boolean; check: boolean; after: boolean } {
  const helper = SKILL_HELPERS[slug]
  const check = POST_RUN_CHECKS.has(slug)
  return { before: PRE_RUN_STEPS.has(slug) || Boolean(helper?.before), check, after: Boolean(helper?.after) && !check }
}

/** The flow file read and checked against the agent's tool steps; throws with what is wrong. */
export function parseFlow(slug: string, text: string): Omit<AgentFlow, 'from' | 'next'> {
  const r = FlowSchema.safeParse(parseYaml(text))
  if (!r.success) throw new Error(`flow.yaml of ${slug}: ${r.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`).join('; ')}`)
  const f = r.data
  const t = toolSteps(slug)
  const wrong: string[] = []
  for (const [key, runs, what] of [
    ['tool_before', t.before, 'tool step before the model'],
    ['tool_check', t.check, 'tool check after the model'],
    ['tool_after', t.after, 'tool that works on the result'],
  ] as const) {
    if (runs && !f[key]) wrong.push(`${key} is missing: the agent has a ${what}`)
    if (!runs && f[key]) wrong.push(`${key} must go: the agent has no ${what}`)
  }
  if (wrong.length) throw new Error(`flow.yaml of ${slug}: ${wrong.join('; ')}`)
  return {
    input: f.input,
    ...(f.tool_before ? { toolBefore: f.tool_before } : {}),
    steps: f.steps,
    ...(f.tool_check ? { toolCheck: f.tool_check } : {}),
    output: f.output,
    ...(f.tool_after ? { toolAfter: f.tool_after } : {}),
    review: f.review,
  }
}

/**
 * The agent's flow, with its pipeline neighbours (the first pipeline it is a step of), or null when it has no
 * flow.yaml. `title` gives an agent's display title. Throws on an invalid file.
 */
export async function loadAgentFlow(slug: string, title: (slug: string) => string = (s) => s, dir: string = PROMPTS_DIR, pipelinesDir?: string): Promise<AgentFlow | null> {
  if (!SLUG.test(slug)) return null
  let text: string
  try {
    text = await readFile(join(dir, slug, 'flow.yaml'), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
  const flow: AgentFlow = parseFlow(slug, text)
  try {
    const p = (await listPipelines(pipelinesDir)).find((x) => x.steps.includes(slug))
    if (p) {
      const i = p.steps.indexOf(slug)
      if (i > 0) flow.from = { agent: title(p.steps[i - 1]), pipeline: p.title }
      if (i < p.steps.length - 1) flow.next = { agent: title(p.steps[i + 1]), pipeline: p.title }
    }
  } catch {
    // a broken pipeline never breaks an agent page: the chart is drawn without its neighbours
  }
  return flow
}
