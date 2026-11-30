// src/lib/server/pipelines.ts
// Server-only module — SvelteKit enforces that src/lib/server/ cannot be imported client-side.
//
// Pipelines (docs/pipelines.md, docs/adding-a-pipeline.md): data/pipelines/<slug>/pipeline.yaml names the agents in
// order with a hand-over (src/lib/pipeline/handovers.ts) between each pair, and the data files the hand-overs read;
// each step's task and the starting input are the agents' own Try It Out examples. The page /pipelines/<slug> runs
// the steps as ordinary Try It Out jobs, one after the other, so the job API is unchanged.
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { inArray } from 'drizzle-orm'
import { db, agents } from './db.js'
import { loadTryItOutExample } from './tryItOutExample'
import { HANDOVERS } from '$lib/pipeline/handovers'

export const PIPELINES_DIR = process.env.PIPELINES_DIR ?? join(process.cwd(), 'data', 'pipelines')
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const FileName = z.string().max(100).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)

const AgentStep = z.object({ agent: z.string().regex(SLUG), label: z.string().trim().min(1).max(120).optional() }).strict()
const HandOverStep = z.object({ handover: z.string().regex(SLUG) }).strict()

const PipelineSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    summary: z.string().trim().min(1).max(1000),
    /** Shown under the first agent's task box. */
    task_hint: z.string().trim().min(1).max(300).optional(),
    steps: z.array(z.union([AgentStep, HandOverStep])).min(3).max(15),
    files: z.array(z.object({ name: FileName, label: z.string().trim().min(1).max(160) }).strict()).max(10).default([]),
  })
  .strict()
  .superRefine((p, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steps'], message })
    p.steps.forEach((s, i) => {
      if (i % 2 === 0 && !('agent' in s)) issue(`step ${i + 1} must be an agent (steps alternate agent, handover, agent ...)`)
      if (i % 2 === 1 && !('handover' in s)) issue(`step ${i + 1} must be a handover (steps alternate agent, handover, agent ...)`)
    })
    if (p.steps.length % 2 === 0) issue('the last step must be an agent')
    const files = new Set(p.files.map((f) => f.name))
    p.steps.forEach((s, i) => {
      if (!('handover' in s)) return
      const h = HANDOVERS.get(s.handover)
      if (!h) return issue(`unknown handover "${s.handover}" (known: ${[...HANDOVERS.keys()].join(', ')})`)
      const before = (p.steps[i - 1] as { agent: string }).agent
      const after = (p.steps[i + 1] as { agent?: string } | undefined)?.agent
      if (h.from && h.from !== before) issue(`handover "${h.id}" follows ${h.from}, not ${before}`)
      if (h.to && after && h.to !== after) issue(`handover "${h.id}" leads to ${h.to}, not ${after}`)
      for (const f of h.needs ?? []) if (!files.has(f)) issue(`handover "${h.id}" needs the file ${f} in files`)
    })
  })

export interface PipelineDef {
  slug: string
  title: string
  summary: string
  taskHint?: string
  /** The agents in order (slugs). */
  steps: string[]
  /** Per agent: the label shown after its title, e.g. "model: notes to scope rules". */
  labels: (string | undefined)[]
  /** The hand-over after each agent but the last (ids of HANDOVERS). */
  handovers: string[]
  files: { name: string; label: string }[]
}

/** The pipeline's definition, or null when there is no such pipeline. Throws on an invalid pipeline.yaml. */
export async function loadPipelineDef(slug: string, dir: string = PIPELINES_DIR): Promise<PipelineDef | null> {
  if (!SLUG.test(slug)) return null // before any path join
  let raw: string
  try {
    raw = await readFile(join(dir, slug, 'pipeline.yaml'), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
  const parsed = PipelineSchema.safeParse(parseYaml(raw))
  if (!parsed.success) throw new Error(`invalid pipelines/${slug}/pipeline.yaml: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`)
  const d = parsed.data
  const agentSteps = d.steps.filter((s): s is z.infer<typeof AgentStep> => 'agent' in s)
  return {
    slug,
    title: d.title,
    summary: d.summary,
    ...(d.task_hint ? { taskHint: d.task_hint } : {}),
    steps: agentSteps.map((s) => s.agent),
    labels: agentSteps.map((s) => s.label),
    handovers: d.steps.flatMap((s) => ('handover' in s ? [s.handover] : [])),
    files: d.files,
  }
}

/** Every pipeline, in folder order. */
export async function listPipelines(dir: string = PIPELINES_DIR): Promise<PipelineDef[]> {
  let names: string[]
  try {
    names = (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()
  } catch {
    return []
  }
  const out: PipelineDef[] = []
  for (const n of names) {
    const p = await loadPipelineDef(n, dir)
    if (p) out.push(p)
  }
  return out
}

/** The pipelines an agent is a step of (for the link on its page): slug, title and the step number. */
export async function pipelinesOf(agentSlug: string, dir: string = PIPELINES_DIR): Promise<{ slug: string; title: string; step: number }[]> {
  try {
    return (await listPipelines(dir)).flatMap((p) => {
      const i = p.steps.indexOf(agentSlug)
      return i < 0 ? [] : [{ slug: p.slug, title: p.title, step: i + 1 }]
    })
  } catch {
    return [] // a broken pipeline never breaks an agent page
  }
}

export interface PipelineCard {
  slug: string
  title: string
  summary: string
  steps: { slug: string; title: string }[]
}

/** Every pipeline for the list page /pipelines, with its steps' agent titles. A broken pipeline is left out. */
export async function listPipelineCards(dir: string = PIPELINES_DIR): Promise<PipelineCard[]> {
  let defs: PipelineDef[]
  try {
    defs = await listPipelines(dir)
  } catch (err) {
    console.warn('Pipelines not listed:', (err as Error).message)
    return []
  }
  const slugs = [...new Set(defs.flatMap((d) => d.steps))]
  const titles = new Map(
    slugs.length ? db.select({ slug: agents.slug, title: agents.title }).from(agents).where(inArray(agents.slug, slugs)).all().map((r) => [r.slug, r.title]) : [],
  )
  return defs.map((d) => ({ slug: d.slug, title: d.title, summary: d.summary, steps: d.steps.map((s) => ({ slug: s, title: titles.get(s) ?? s })) }))
}

export interface PipelineStep {
  slug: string
  title: string
  /** The label after the title, e.g. "model: notes to scope rules". */
  label: string
  /** The agent's example task (for the first step: what the task box starts with). */
  task: string
  /** The agent's example labels for its task and file (the first step's are the input labels of the page). */
  taskLabel?: string
  fileLabel?: string
  /** False when the agent is not runnable in Try It Out here (then the pipeline cannot run). */
  runnable: boolean
}

export interface PipelinePage {
  slug: string
  title: string
  summary: string
  taskHint?: string
  steps: PipelineStep[]
  /** The hand-over ids between the steps (one fewer than steps). */
  handovers: string[]
  /** The first step's example file: the pipeline's starting data. */
  data: { name: string; text: string }
  /** The pipeline's data files, with their labels. */
  files: { name: string; label: string; text: string }[]
}

/** Everything the pipeline page needs, or null when there is no such pipeline. */
export async function loadPipelinePage(slug: string, dir: string = PIPELINES_DIR): Promise<PipelinePage | null> {
  const def = await loadPipelineDef(slug, dir)
  if (!def) return null
  const rows = db
    .select({ slug: agents.slug, title: agents.title, mode: agents.tryItOutMode })
    .from(agents)
    .where(inArray(agents.slug, def.steps))
    .all()
  const bySlug = new Map(rows.map((r) => [r.slug, r]))
  const examples = await Promise.all(def.steps.map((s) => loadTryItOutExample(s)))
  const first = examples[0]
  if (!first?.file) throw new Error(`pipelines/${slug}: the first step (${def.steps[0]}) needs an example file (the starting data)`)
  return {
    slug,
    title: def.title,
    summary: def.summary,
    ...(def.taskHint ? { taskHint: def.taskHint } : {}),
    steps: def.steps.map((s, i) => ({
      slug: s,
      title: bySlug.get(s)?.title ?? s,
      label: def.labels[i] ?? 'agent step',
      task: examples[i]?.task ?? '',
      ...(examples[i]?.labels?.task ? { taskLabel: examples[i]!.labels!.task } : {}),
      ...(examples[i]?.labels?.file ? { fileLabel: examples[i]!.labels!.file } : {}),
      runnable: bySlug.get(s)?.mode === 'runnable',
    })),
    handovers: def.handovers,
    data: first.file,
    files: await Promise.all(def.files.map(async (f) => ({ ...f, text: await readFile(join(dir, slug, f.name), 'utf8') }))),
  }
}
