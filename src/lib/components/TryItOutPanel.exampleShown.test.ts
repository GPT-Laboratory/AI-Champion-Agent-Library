// @vitest-environment jsdom
// After a run of the unchanged example (answered from its saved result), "Show example result" is hidden: the same
// result is already shown as the run's result. Any other run keeps it.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/svelte'
import { tick } from 'svelte'
import { SAVED_EXAMPLE_EVENT, type TryItOutExample } from '$lib/tryItOutExample'

type Update = { status: string; events: { ts: string; type: 'info'; summary: string }[]; error: string | null }
const api = vi.hoisted(() => ({ emit: null as null | ((u: Update) => void) }))
vi.mock('$lib/tryItOut', () => ({
  submitJob: vi.fn(async () => ({ jobId: 'job-1', status: 'queued' })),
  subscribeProgress: vi.fn((_id: string, cb: (u: Update) => void) => {
    api.emit = cb
    return () => {}
  }),
  downloadArtifact: vi.fn(),
}))
vi.mock('$lib/tryItOutResult', async (orig) => ({
  ...(await orig<typeof import('$lib/tryItOutResult')>()),
  fetchResultFiles: vi.fn(async () => ({ texts: [{ name: 'result.md', text: '## E-BOM class rows\n' }], sheets: [] })),
  fetchJobCheck: vi.fn(async () => null),
}))
const { default: TryItOutPanel } = await import('./TryItOutPanel.svelte')

const example: TryItOutExample = {
  task: 'Compile the attached upload',
  file: { name: 'sample.txt', text: '## BLOCKS\n' },
  result: { label: 'Expected result. Not a model run.', text: '## E-BOM class rows\n' },
}
const shown = (c: HTMLElement) => c.querySelector('[data-testid="tryitout-example-result"]') !== null
const ev = (summary: string) => ({ ts: '10:00:00', type: 'info' as const, summary })
const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 0))
    await tick()
  }
}
const run = async (c: HTMLElement) => {
  await fireEvent.click(Array.from(c.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Run')!)
  await settle()
}

beforeEach(() => {
  api.emit = null
  window.history.replaceState(null, '', '/')
})

describe('TryItOutPanel: example result after an unchanged-example run', () => {
  it('hidden from the start of the run while its saved result is the result shown', async () => {
    const { container } = render(TryItOutPanel, { props: { agentId: 'ifc-ebom-compiler', example } })
    expect(shown(container)).toBe(true)
    await run(container)
    expect(shown(container)).toBe(false) // in flight, unchanged example
    api.emit!({ status: 'succeeded', events: [ev(SAVED_EXAMPLE_EVENT), ev('agent settled (clean exit)')], error: null })
    await settle()
    expect(shown(container)).toBe(false)
    // Editing the task afterwards does not bring it back while that result is still shown.
    await fireEvent.input(container.querySelector('#tryitout-task')!, { target: { value: 'Something else' } })
    expect(shown(container)).toBe(false)
  })

  it('a model run (changed task) keeps it, also after it succeeds', async () => {
    const { container } = render(TryItOutPanel, { props: { agentId: 'ifc-ebom-compiler', example } })
    await fireEvent.input(container.querySelector('#tryitout-task')!, { target: { value: 'Compile it my way' } })
    await run(container)
    expect(shown(container)).toBe(true)
    api.emit!({ status: 'succeeded', events: [ev('calling model…'), ev('agent settled (clean exit)')], error: null })
    await settle()
    expect(shown(container)).toBe(true)
  })

  it('the unchanged example that the server ran on the model anyway (shortcut off) keeps it once the feed shows it', async () => {
    const { container } = render(TryItOutPanel, { props: { agentId: 'ifc-ebom-compiler', example } })
    await run(container)
    api.emit!({ status: 'succeeded', events: [ev('calling model…'), ev('agent settled (clean exit)')], error: null })
    await settle()
    expect(shown(container)).toBe(true)
  })
})
