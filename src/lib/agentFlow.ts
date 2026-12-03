// The "How this agent works" flowchart on an agent page (docs/agent-flowcharts.md). Client-safe, pure, no I/O.
// An agent's flow is its own plain-language text (data/tryitout-prompts/<slug>/flow.yaml: input, the agent's steps,
// output, review) plus the tool steps the app really runs, taken from the code's registries by the server loader
// (src/lib/server/agentFlow.ts): a tool before the model, a tool check after it, a tool that works on the result.
// This module turns a flow into Mermaid text (drawn by src/lib/components/AgentFlowchart.svelte) and into the same
// steps as plain text (the text version under the chart).

/** Who does a step: the AI model, a deterministic tool (no AI), or a person. */
export type Actor = 'model' | 'tool' | 'person' | 'data'

export interface AgentFlow {
  /** What goes in. */
  input: string
  /** A tool that prepares the input before the model (only when the agent has one). */
  toolBefore?: string
  /** What the model does, in order (2 to 4 short steps). */
  steps: string[]
  /** A tool that checks the model's result (only when the agent has a post-run check). */
  toolCheck?: string
  /** What comes out. */
  output: string
  /** A tool that works on the result afterwards (only when the agent has a helper that is not its check). */
  toolAfter?: string
  /** Who reviews the draft and what they decide. */
  review: string
  /** Pipeline neighbours: the agent before this one and the one after, with the pipeline's title. */
  from?: { agent: string; pipeline: string }
  next?: { agent: string; pipeline: string }
}

export const ACTORS: readonly Actor[] = ['model', 'tool', 'person', 'data']

/**
 * The chart's colours by actor, also used by the legend so the two always match. The chart is drawn on a white card
 * in both site themes (Mermaid draws with fixed colours), so these are light-theme colours on purpose.
 */
export const PALETTE: Record<Actor, { fill: string; stroke: string; text: string }> = {
  model: { fill: '#eef2ff', stroke: '#4f46e5', text: '#1e1b4b' },
  tool: { fill: '#ecfdf5', stroke: '#047857', text: '#064e3b' },
  person: { fill: '#fffbeb', stroke: '#b45309', text: '#451a03' },
  data: { fill: '#f9fafb', stroke: '#6b7280', text: '#111827' },
}

export interface FlowNode {
  id: string
  actor: Actor
  text: string
}

/** The flow's steps in order, each with who does it; the agent's steps are one group (`agent`). */
export function flowNodes(f: AgentFlow): { before: FlowNode[]; agent: FlowNode[]; after: FlowNode[] } {
  const before: FlowNode[] = []
  if (f.from) before.push({ id: 'from', actor: 'data', text: `Comes from: ${f.from.agent}` })
  before.push({ id: 'in', actor: 'data', text: `In: ${f.input}` })
  if (f.toolBefore) before.push({ id: 'pre', actor: 'tool', text: `Tool: ${f.toolBefore}` })
  const agent = f.steps.map((s, i) => ({ id: `s${i + 1}`, actor: 'model' as const, text: `${i + 1}. ${s}` }))
  const after: FlowNode[] = []
  if (f.toolCheck) after.push({ id: 'chk', actor: 'tool', text: `Tool check: ${f.toolCheck}` })
  after.push({ id: 'out', actor: 'data', text: `Out (draft): ${f.output}` })
  if (f.toolAfter) after.push({ id: 'post', actor: 'tool', text: `Tool: ${f.toolAfter}` })
  after.push({ id: 'rev', actor: 'person', text: `Review: ${f.review}` })
  if (f.next) after.push({ id: 'next', actor: 'data', text: `Goes on to: ${f.next.agent}` })
  return { before, agent, after }
}

/** A Mermaid label: in quotes, with the characters Mermaid reads specially written as entities. */
export const mermaidLabel = (s: string): string =>
  `"${s.replace(/&/g, '#amp;').replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;').replace(/[\r\n]+/g, ' ')}"`

const SHAPE: Record<Actor, (id: string, label: string) => string> = {
  data: (id, l) => `${id}(${l})`,
  tool: (id, l) => `${id}[[${l}]]`,
  model: (id, l) => `${id}[${l}]`,
  person: (id, l) => `${id}([${l}])`,
}

/** The flowchart as Mermaid text: top to bottom, the model's steps side by side in one box, one class per actor. */
export function flowMermaid(f: AgentFlow): string {
  const { before, agent, after } = flowNodes(f)
  const node = (n: FlowNode) => `  ${SHAPE[n.actor](n.id, mermaidLabel(n.text))}`
  const lines = ['flowchart TD', ...before.map(node), `  subgraph agent[${mermaidLabel('AI agent (language model)')}]`, '    direction LR', ...agent.map((n) => `  ${node(n)}`), '  end', ...after.map(node)]
  const chain = (ids: string[]) => ids.slice(1).map((id, i) => `  ${ids[i]} ${id === 'next' || ids[i] === 'from' ? '-.->' : '-->'} ${id}`)
  lines.push(...chain(before.map((n) => n.id)), `  ${before[before.length - 1].id} --> agent`, ...chain(agent.map((n) => n.id)), `  agent --> ${after[0].id}`, ...chain(after.map((n) => n.id)))
  lines.push(...ACTORS.map((a) => `  classDef ${a} fill:${PALETTE[a].fill},stroke:${PALETTE[a].stroke},color:${PALETTE[a].text}`))
  for (const a of ACTORS) {
    const ids = [...before, ...agent, ...after].filter((n) => n.actor === a).map((n) => n.id)
    if (ids.length) lines.push(`  class ${ids.join(',')} ${a}`)
  }
  lines.push(`  style agent fill:#ffffff,stroke:${PALETTE.model.stroke},stroke-dasharray:4 3`)
  return lines.join('\n')
}

/** The same flow as plain text lines, for the text version and screen readers (with the pipeline's name). */
export function flowText(f: AgentFlow): { actor: Actor; text: string }[] {
  const { before, agent, after } = flowNodes(f)
  const named = (n: FlowNode): FlowNode =>
    n.id === 'from' && f.from ? { ...n, text: `${n.text} (pipeline “${f.from.pipeline}”)` } : n.id === 'next' && f.next ? { ...n, text: `${n.text} (pipeline “${f.next.pipeline}”)` } : n
  return [...before.map(named), ...agent.map((n) => ({ ...n, text: `AI agent, step ${n.text}` })), ...after.map(named)].map(({ actor, text }) => ({ actor, text }))
}

export const ACTOR_LABEL: Record<Actor, string> = {
  model: 'AI model',
  tool: 'Tool (fixed rules, no AI)',
  person: 'You (a person)',
  data: 'Input or output',
}
