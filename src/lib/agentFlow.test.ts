// The flowchart text of an agent page (docs/agent-flowcharts.md).
import { describe, expect, it } from 'vitest'
import { flowMermaid, flowNodes, flowText, mermaidLabel, type AgentFlow } from './agentFlow'

const base: AgentFlow = { input: 'Clash report (CSV)', steps: ['Answers four tests', 'Reads the priority'], output: 'Prioritised list', review: 'The coordinator confirms' }

describe('agent flow', () => {
  it('input, the model’s steps in one box, output and review, in that order', () => {
    const m = flowMermaid(base)
    expect(m.split('\n')[0]).toBe('flowchart TD')
    expect(m).toContain('in("In: Clash report (CSV)")')
    expect(m).toContain('subgraph agent["AI agent (language model)"]')
    expect(m).toContain('s1["1. Answers four tests"]')
    expect(m).toContain('out("Out (draft): Prioritised list")')
    expect(m).toContain('direction LR')
    expect(m).toContain('rev(["Review: The coordinator confirms"])')
    expect(m).toContain('in --> agent')
    expect(m).toContain('s1 --> s2')
    expect(m).toContain('agent --> out')
    expect(m).toContain('out --> rev')
    expect(m).toContain('class s1,s2 model')
    expect(m).not.toContain('Tool')
  })

  it('tool steps appear only when given, as tool boxes in their place; pipeline neighbours are dashed', () => {
    const f: AgentFlow = { ...base, toolBefore: 'works out dates', toolCheck: 'checks every cell', toolAfter: 'groups findings', from: { agent: 'A', pipeline: 'P' }, next: { agent: 'B', pipeline: 'P' } }
    expect(flowNodes(f).before.map((n) => n.id)).toEqual(['from', 'in', 'pre'])
    expect(flowNodes(f).after.map((n) => n.id)).toEqual(['chk', 'out', 'post', 'rev', 'next'])
    const m = flowMermaid(f)
    expect(m).toContain('pre[["Tool: works out dates"]]')
    expect(m).toContain('pre --> agent')
    expect(m).toContain('agent --> chk')
    expect(m).toContain('from -.-> in')
    expect(m).toContain('rev -.-> next')
    expect(m).toContain('class pre,chk,post tool')
    expect(flowText(f).map((l) => l.actor)).toEqual(['data', 'data', 'tool', 'model', 'model', 'tool', 'data', 'tool', 'person', 'data'])
    expect(flowText(f)[3].text).toBe('AI agent, step 1. Answers four tests')
    expect(m).toContain('from("Comes from: A")')
    expect(m).toContain('next("Goes on to: B")')
    expect(flowText(f)[0].text).toBe('Comes from: A (pipeline “P”)')
    expect(flowText(f).at(-1)!.text).toBe('Goes on to: B (pipeline “P”)')
  })

  it('labels cannot break out of their quotes', () => {
    expect(mermaidLabel('a "b" <c> & d\ne')).toBe('"a #quot;b#quot; #lt;c#gt; #amp; d e"')
  })
})
