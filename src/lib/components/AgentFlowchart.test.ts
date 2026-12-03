// @vitest-environment jsdom
// The "How this agent works" section (docs/agent-flowcharts.md); Mermaid itself is mocked (jsdom cannot lay out SVG).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/svelte'
import { tick } from 'svelte'
import AgentFlowchart from './AgentFlowchart.svelte'
import { expectNoAxeViolations } from '$lib/testing/axe'
import type { AgentFlow } from '$lib/agentFlow'

const m = vi.hoisted(() => ({ render: vi.fn(), initialize: vi.fn() }))
vi.mock('mermaid', () => ({ default: m }))

const flow: AgentFlow = { input: 'Clash report', toolCheck: 'checks every cell', steps: ['Answers four tests', 'Reads the priority'], output: 'A list', review: 'The coordinator decides' }
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 0))
    await tick()
  }
}

beforeEach(() => {
  m.render.mockReset()
  m.initialize.mockReset()
})

describe('AgentFlowchart', () => {
  it('draws the chart with Mermaid in strict mode and keeps a text version', async () => {
    m.render.mockResolvedValue({ svg: '<svg data-testid="svg"><text>chart</text></svg>' })
    const { container } = render(AgentFlowchart, { props: { flow, title: 'Clash Prioritization' } })
    await settle()
    expect(m.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict', startOnLoad: false }))
    expect(m.render.mock.calls[0][1]).toContain('chk[["Tool check: checks every cell"]]')
    const chart = container.querySelector('[data-testid="agent-flowchart"]')!
    expect(chart.getAttribute('aria-busy')).toBe('false')
    expect(chart.getAttribute('role')).toBe('img')
    expect(chart.getAttribute('aria-label')).toBe('Flowchart of how Clash Prioritization works. The text version below lists the same steps.')
    expect(chart.querySelector('svg')).not.toBeNull()
    const text = Array.from(container.querySelectorAll('[data-testid="agent-flow-text"] li')).map((li) => li.textContent?.replace(/\s+/g, ' ').trim())
    expect(text).toEqual([
      'Input or output: In: Clash report',
      'AI model: AI agent, step 1. Answers four tests',
      'AI model: AI agent, step 2. Reads the priority',
      'Tool (fixed rules, no AI): Tool check: checks every cell',
      'Input or output: Out (draft): A list',
      'You (a person): Review: The coordinator decides',
    ])
    expect(container.querySelector('details')?.textContent).toContain('Text version')
    expect(container.textContent).toContain('Tool (fixed rules, no AI)')
  })

  it('when the chart cannot be drawn, the steps are shown as text', async () => {
    m.render.mockRejectedValue(new Error('no layout'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { container } = render(AgentFlowchart, { props: { flow, title: 'X' } })
    await settle()
    expect((container.querySelector('[data-testid="agent-flowchart"]')!.parentElement as HTMLElement).hidden).toBe(true)
    expect(container.querySelector('details')).toBeNull()
    expect(container.querySelectorAll('[data-testid="agent-flow-text"] li')).toHaveLength(6)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('has no axe violations', async () => {
    m.render.mockResolvedValue({ svg: '<svg><text>chart</text></svg>' })
    const { container } = render(AgentFlowchart, { props: { flow, title: 'X' } })
    await settle()
    await expectNoAxeViolations(container)
  })
})
