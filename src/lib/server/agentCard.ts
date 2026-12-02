// src/lib/server/agentCard.ts
// Server-only module — SvelteKit enforces that src/lib/server/ cannot be imported client-side.
//
// Loads what an agent's A2A Agent Card template needs (docs/a2a-agent-card.md): the catalog row (title, summary,
// tags), the skill (it must exist: the card is part of the skill download) and the Try It Out example. The version is
// a hash of the skill, the summary, the tags and the example, so it changes whenever the agent does.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { db, agents } from './db.js'
import { AgentIdSchema, PROMPTS_DIR } from './tryItOutPrompts'
import { loadTryItOutExample } from './tryItOutExample'
import { agentCard, type AgentCard } from '$lib/a2a/agentCard'

/** Who the cards name as provider; set A2A_PROVIDER_ORG / A2A_PROVIDER_URL to change it (the URL defaults to the site). */
export const providerOf = (env: Record<string, string | undefined> = process.env) => ({
  organization: env.A2A_PROVIDER_ORG?.trim() || 'AIC Agent Library (AI Champion project)',
  ...(env.A2A_PROVIDER_URL?.trim() ? { url: env.A2A_PROVIDER_URL.trim() } : {}),
})

/** The agent's card template, or null when the agent is not in the catalog or has no skill. */
export async function loadAgentCard(slug: string, origin: string, promptsDir: string = PROMPTS_DIR): Promise<AgentCard | null> {
  if (!AgentIdSchema.safeParse(slug).success) return null // before any path join
  let skill: string
  try {
    skill = await readFile(join(promptsDir, slug, 'SKILL.md'), 'utf8')
  } catch {
    return null
  }
  let row: { title: string; summary: string; tags: string } | undefined
  try {
    row = db.select({ title: agents.title, summary: agents.summary, tags: agents.tags }).from(agents).where(eq(agents.slug, slug)).get()
  } catch {
    return null // no catalog table yet
  }
  if (!row) return null
  let tags: string[] = []
  try {
    const t = JSON.parse(row.tags)
    if (Array.isArray(t)) tags = t.filter((x): x is string => typeof x === 'string')
  } catch {
    tags = []
  }
  const example = await loadTryItOutExample(slug, promptsDir).catch(() => null)
  const version = `skill-${createHash('sha256')
    .update([skill, row.summary, JSON.stringify(tags), example?.task ?? ''].join('\u0000'))
    .digest('hex')
    .slice(0, 12)}`
  return agentCard({
    slug,
    title: row.title,
    summary: row.summary,
    tags,
    exampleTask: example?.task ?? null,
    takesFile: Boolean(example?.file),
    version,
    origin,
    provider: providerOf(),
  })
}
