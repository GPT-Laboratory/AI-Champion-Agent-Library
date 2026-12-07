// @vitest-environment jsdom
// The pipeline's live flowchart (docs/pipelines.md, "Live flowchart"): stages in order, the current one marked.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/svelte'
import PipelineFlowchart from './PipelineFlowchart.svelte'
import { pipelineFlow, type FlowInput } from '$lib/pipeline/pipelineFlow'
import { expectNoAxeViolations } from '$lib/testing/axe'

const input: FlowInput = {
  steps: [
    { title: 'Clash Prioritization', label: 'model: rank each clash' },
    { title: 'RFI Generation from Findings', label: 'model: one RFI draft per finding' },
  ],
  gates: ['Tool: clash findings for the RFIs'],
  phase: 'gate',
  runs: [{ status: 'succeeded', check: 'differences' }, { status: 'waiting' }],
  gateAt: 0,
  passed: [false],
  stopReason: null,
}

describe('PipelineFlowchart', () => {
  it('marks the current stage (aria-current) and says where the run is', () => {
    render(PipelineFlowchart, { stages: pipelineFlow(input) })
    const items = screen.getByTestId('pipeline-flowchart').querySelectorAll('ol > li')
    expect(items).toHaveLength(5)
    const current = Array.from(items).filter((li) => li.getAttribute('aria-current') === 'step')
    expect(current.map((li) => li.getAttribute('data-testid'))).toEqual(['flow-gate-0'])
    expect(screen.getByTestId('pipeline-flow-now').textContent).toContain('Now: clash findings for the RFIs (waiting for your approval)')
    expect(screen.getByTestId('flow-step-0').textContent).toContain('Tool check: differences')
    expect(screen.getByTestId('flow-step-1').getAttribute('data-state')).toBe('todo')
  })

  it('links a stage to its part of the page only while that part is shown', () => {
    render(PipelineFlowchart, { stages: pipelineFlow(input) })
    expect(screen.getByRole('link', { name: '1. Clash Prioritization' }).getAttribute('href')).toBe('#step-0-heading')
    expect(screen.getByRole('link', { name: 'clash findings for the RFIs' }).getAttribute('href')).toBe('#gate-0-heading')
    expect(screen.queryByRole('link', { name: 'Drafts for your review' })).toBeNull()
  })

  it('has no buttons (the runner finds its buttons by text) and no axe violations', async () => {
    const { container } = render(PipelineFlowchart, { stages: pipelineFlow({ ...input, phase: 'input', gateAt: null, runs: [{ status: 'waiting' }, { status: 'waiting' }] }) })
    expect(container.querySelectorAll('button')).toHaveLength(0)
    await expectNoAxeViolations(container)
  })
})
