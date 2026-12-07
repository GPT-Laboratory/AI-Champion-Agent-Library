// The stages of the pipeline's live flowchart and their states (docs/pipelines.md, "Live flowchart").
import { describe, it, expect } from 'vitest'
import { currentStage, pipelineFlow, type FlowInput } from './pipelineFlow'

const base: FlowInput = {
  steps: [
    { title: 'Clash Prioritization', label: 'model: rank each clash' },
    { title: 'RFI Generation from Findings', label: 'model: one RFI draft per finding' },
  ],
  gates: ['Tool: clash findings for the RFIs'],
  phase: 'input',
  runs: [{ status: 'waiting' }, { status: 'waiting' }],
  gateAt: null,
  passed: [false],
  stopReason: null,
}
const states = (f: FlowInput) => Object.fromEntries(pipelineFlow(f).map((s) => [s.id, s.state]))

describe('pipelineFlow', () => {
  it('lists inputs, each step, the hand-over between them and the drafts, in order', () => {
    const st = pipelineFlow(base)
    expect(st.map((s) => s.id)).toEqual(['inputs', 'step-0', 'gate-0', 'step-1', 'drafts'])
    expect(st.map((s) => s.actor)).toEqual(['data', 'model', 'tool', 'model', 'person'])
    expect(st[1]).toMatchObject({ title: '1. Clash Prioritization', detail: 'rank each clash', anchor: 'step-0-heading' })
    expect(st[2]).toMatchObject({ title: 'clash findings for the RFIs', detail: 'Tool, then you review and approve' })
    expect(st[2].anchor).toBeUndefined()
  })

  it('before the run: the inputs are the current stage', () => {
    expect(states(base)).toEqual({ inputs: 'active', 'step-0': 'todo', 'gate-0': 'todo', 'step-1': 'todo', drafts: 'todo' })
    expect(currentStage(pipelineFlow(base))?.id).toBe('inputs')
  })

  it('step 1 running, then waiting at the gate with its tool check', () => {
    expect(states({ ...base, phase: 'running', runs: [{ status: 'running' }, { status: 'waiting' }] })).toMatchObject({ inputs: 'done', 'step-0': 'active' })
    const atGate = pipelineFlow({ ...base, phase: 'gate', gateAt: 0, runs: [{ status: 'succeeded', check: 'match' }, { status: 'waiting' }] })
    expect(atGate.find((s) => s.id === 'step-0')).toMatchObject({ state: 'done', check: 'Tool check: matches' })
    expect(atGate.find((s) => s.id === 'gate-0')).toMatchObject({ state: 'active', status: 'Waiting for your approval', anchor: 'gate-0-heading' })
    expect(currentStage(atGate)?.id).toBe('gate-0')
  })

  it('approved and step 2 running; at the end the drafts are the current stage', () => {
    expect(states({ ...base, phase: 'running', passed: [true], runs: [{ status: 'succeeded' }, { status: 'queued' }] })).toMatchObject({ 'gate-0': 'done', 'step-1': 'active' })
    const done = pipelineFlow({ ...base, phase: 'done', passed: [true], runs: [{ status: 'succeeded' }, { status: 'succeeded' }] })
    expect(done.find((s) => s.id === 'drafts')).toMatchObject({ state: 'active', status: 'Ready for your review' })
    expect(currentStage(done)?.id).toBe('drafts')
  })

  it('a failed step is marked failed and is the current stage', () => {
    const f = pipelineFlow({ ...base, phase: 'stopped', runs: [{ status: 'failed' }, { status: 'waiting' }] })
    expect(f.find((s) => s.id === 'step-0')?.state).toBe('failed')
    expect(f.find((s) => s.id === 'gate-0')?.state).toBe('todo')
    expect(currentStage(f)?.id).toBe('step-0')
  })

  it('a hand-over with nothing to hand on is where the run stopped; a skipped step passes its hand-over on', () => {
    const stopped = pipelineFlow({ ...base, phase: 'stopped', stopReason: 'nothing to hand over', runs: [{ status: 'skipped' }, { status: 'waiting' }] })
    expect(stopped.find((s) => s.id === 'gate-0')).toMatchObject({ state: 'failed', status: 'Stopped: nothing to hand over' })
    const skipped = pipelineFlow({ ...base, phase: 'running', passed: [true], runs: [{ status: 'skipped' }, { status: 'running' }] })
    expect(skipped.find((s) => s.id === 'step-0')?.state).toBe('skipped')
    expect(skipped.find((s) => s.id === 'gate-0')).toMatchObject({ state: 'done', status: 'Passed on (step skipped)' })
  })
})
