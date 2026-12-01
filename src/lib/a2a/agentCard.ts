// The A2A Agent Card of a library agent (docs/a2a-agent-card.md). Client-safe, pure, no I/O.
// Shape: A2A protocol 1.0.0, AgentCard of the normative specification/a2a.proto (package lf.a2a.v1), in its proto3 JSON
// mapping (camelCase names; a oneof member is a key of its own, e.g. `httpAuthSecurityScheme`).
//
// The library has no A2A endpoint yet, so the card is a TEMPLATE for whoever hosts the skill (the skill zip carries
// it): `supportedInterfaces[0].url` points at a reserved `.example` host and must be replaced with the real endpoint;
// everything else describes the agent as the library knows it. A card is only usable with a live endpoint behind it.

export const A2A_PROTOCOL_VERSION = '1.0'
/** The host in a template card's interface URL: a reserved name (RFC 2606), so it can never resolve. */
export const TEMPLATE_HOST = 'your-a2a-host.example'
export const TEMPLATE_URL_PREFIX = `https://${TEMPLATE_HOST}/a2a/`

export interface AgentInterface {
  url: string
  protocolBinding: string
  protocolVersion: string
  tenant?: string
}
export interface AgentSkill {
  id: string
  name: string
  description: string
  tags: string[]
  examples?: string[]
  inputModes?: string[]
  outputModes?: string[]
}
export interface SecurityScheme {
  httpAuthSecurityScheme?: { scheme: string; bearerFormat?: string; description?: string }
  apiKeySecurityScheme?: { location: string; name: string; description?: string }
}
export interface AgentCard {
  name: string
  description: string
  supportedInterfaces: AgentInterface[]
  provider?: { organization: string; url: string }
  version: string
  documentationUrl?: string
  capabilities: { streaming?: boolean; pushNotifications?: boolean; extendedAgentCard?: boolean }
  securitySchemes?: Record<string, SecurityScheme>
  securityRequirements?: { schemes: Record<string, { list: string[] }> }[]
  defaultInputModes: string[]
  defaultOutputModes: string[]
  skills: AgentSkill[]
  iconUrl?: string
}

export interface CardInput {
  slug: string
  title: string
  /** The catalog summary (the entry's description). */
  summary: string
  tags: string[]
  /** The Try It Out example task, if the agent has one (becomes the skill's example). */
  exampleTask: string | null
  /** True when the agent's skill uses an input file besides the task text. */
  takesFile: boolean
  /** A content version, e.g. a hash of the skill and the entry (changes when either changes). */
  version: string
  /** The library's address, for the provider and the documentation link. */
  origin: string
  provider: { organization: string; url?: string }
}

/** The one-line caveat every card carries: the agents are drafts on synthetic examples. */
export const CARD_CAVEAT = 'Every result is a draft for expert review; the examples are synthetic.'

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

/** The skill's example: the example task, at most 300 characters, as one line. */
function example(task: string | null): string[] | undefined {
  if (!task || task.trim() === '') return undefined
  const t = oneLine(task)
  return [t.length > 300 ? `${t.slice(0, 297)}...` : t]
}

/** The agent's card template (see the file comment). */
export function agentCard(c: CardInput): AgentCard {
  const origin = c.origin.replace(/\/+$/, '')
  const inputModes = ['text/plain']
  const outputModes = ['text/markdown']
  // The caveat replaces a summary's own "Output is a draft." so the card says it once.
  const summary = oneLine(c.summary).replace(/\s*Output is a draft\.?$/i, '')
  const description = `${summary}${/[.!?]$/.test(summary) ? '' : '.'} ${CARD_CAVEAT}${
    c.takesFile ? ' Send the task as a text part and the input data as a second text part (or a text/plain file part).' : ''
  }`
  return {
    name: c.title,
    description,
    supportedInterfaces: [{ url: `${TEMPLATE_URL_PREFIX}${c.slug}`, protocolBinding: 'HTTP+JSON', protocolVersion: A2A_PROTOCOL_VERSION }],
    provider: { organization: c.provider.organization, url: c.provider.url ?? origin },
    version: c.version,
    documentationUrl: `${origin}/agents/${c.slug}`,
    capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false },
    securitySchemes: {
      bearer: { httpAuthSecurityScheme: { scheme: 'Bearer', description: 'A token issued by whoever hosts this agent; the agent spends model budget on every call.' } },
    },
    securityRequirements: [{ schemes: { bearer: { list: [] } } }],
    defaultInputModes: inputModes,
    defaultOutputModes: outputModes,
    skills: [
      {
        id: c.slug,
        name: c.title,
        description: oneLine(c.summary),
        tags: c.tags.length ? c.tags : [c.slug],
        ...(example(c.exampleTask) ? { examples: example(c.exampleTask) } : {}),
        inputModes,
        outputModes,
      },
    ],
  }
}

/** The fields the 1.0 proto marks REQUIRED that are missing or empty, as paths ([] = the card has them all). */
export function missingRequired(card: unknown): string[] {
  const out: string[] = []
  const c = (card ?? {}) as Record<string, unknown>
  const str = (v: unknown) => typeof v === 'string' && v.trim() !== ''
  const arr = (v: unknown) => Array.isArray(v) && v.length > 0
  for (const f of ['name', 'description', 'version']) if (!str(c[f])) out.push(f)
  if (typeof c.capabilities !== 'object' || c.capabilities === null) out.push('capabilities')
  for (const f of ['defaultInputModes', 'defaultOutputModes']) if (!arr(c[f])) out.push(f)
  if (!arr(c.supportedInterfaces)) out.push('supportedInterfaces')
  else
    (c.supportedInterfaces as Record<string, unknown>[]).forEach((i, n) => {
      for (const f of ['url', 'protocolBinding', 'protocolVersion']) if (!str(i[f])) out.push(`supportedInterfaces[${n}].${f}`)
    })
  if (!arr(c.skills)) out.push('skills')
  else
    (c.skills as Record<string, unknown>[]).forEach((s, n) => {
      for (const f of ['id', 'name', 'description']) if (!str(s[f])) out.push(`skills[${n}].${f}`)
      if (!arr(s.tags)) out.push(`skills[${n}].tags`)
    })
  const p = c.provider as Record<string, unknown> | undefined
  if (p !== undefined) for (const f of ['organization', 'url']) if (!str(p[f])) out.push(`provider.${f}`)
  return out
}

/** True while the card still points at the template host (it must be edited before it is published). */
export const isTemplate = (card: AgentCard): boolean => card.supportedInterfaces.some((i) => i.url.startsWith(TEMPLATE_URL_PREFIX))
