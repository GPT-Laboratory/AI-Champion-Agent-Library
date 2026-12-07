// @vitest-environment jsdom
// The live flowchart beside a real run of "Clashes to RFIs" on the generic runner: it follows the run stage by stage.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent } from '@testing-library/svelte'
import { tick } from 'svelte'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import PipelineRunner from './PipelineRunner.svelte'
import { installFakeJobApi, type InstalledFakeJobApi } from '$lib/testing/fakeJobApi'

vi.mock('$app/navigation', () => ({ replaceState: vi.fn(), goto: vi.fn() }))

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const REPORT = read('data/tryitout-prompts/clash-prioritization/sample-clash-report.txt')
const KEY = read('data/tryitout-prompts/clash-prioritization/example-result.md')
const pipeline = {
  steps: [
    { slug: 'clash-prioritization', title: 'Clash Prioritization', label: 'model: rank each clash', task: 'Prioritise the clashes in the attached report', runnable: true },
    { slug: 'rfi-generation-from-findings', title: 'RFI Generation from Findings', label: 'model: one RFI draft per finding', task: 'Draft one RFI per finding in the attached table', runnable: true },
  ],
  handovers: ['clash-findings-for-rfis'],
  data: { name: 'sample-clash-report.txt', text: REPORT },
  files: [],
}

let api: InstalledFakeJobApi | undefined
beforeEach(() => {
  vi.useFakeTimers()
  api = installFakeJobApi()
  const inner = globalThis.fetch
  const agentOf = new Map<string, string>()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (init?.method === 'POST' && /\/api\/tryitout\/jobs$/.test(url)) {
      const agentId = String((init.body as FormData).get('agentId'))
      const res = await inner(input, init)
      agentOf.set((await res.clone().json()).jobId, agentId)
      return res
    }
    const art = /\/jobs\/([^/]+)\/artifact$/.exec(url)
    if (art) {
      const result = agentOf.get(art[1]) === 'clash-prioritization' ? KEY : '## Index\ndraft_id | source_finding | priority | assigned_to\n'
      return new Response(zipSync({ 'result.md': strToU8(result) }) as unknown as BodyInit)
    }
    if (/\/check$/.test(url)) return new Response(JSON.stringify({ check: null }))
    return inner(input, init)
  })
})
afterEach(() => {
  api?.uninstall()
  api = undefined
  vi.useRealTimers()
})

const button = (c: HTMLElement, text: string) => Array.from(c.querySelectorAll('button')).find((b) => b.textContent?.replace(/\s+/g, ' ').trim().startsWith(text))
async function finishJob() {
  for (const ms of [4400, 0, 0]) {
    await vi.advanceTimersByTimeAsync(ms)
    await tick()
  }
}
const current = (c: HTMLElement) => c.querySelector('[data-testid="pipeline-flowchart"] [aria-current="step"]')?.getAttribute('data-testid')

describe('PipelineRunner: live flowchart', () => {
  it('follows the run: inputs, step 1, the gate, step 2, the drafts', async () => {
    const { container } = render(PipelineRunner, { props: { pipeline } })
    expect(current(container)).toBe('flow-inputs')
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await tick()
    expect(current(container)).toBe('flow-step-0')
    await finishJob()
    expect(current(container)).toBe('flow-gate-0')
    expect(container.querySelector('[data-testid="flow-step-0"]')?.getAttribute('data-state')).toBe('done')
    await fireEvent.click(button(container, 'Approve and continue')!)
    await tick()
    expect(current(container)).toBe('flow-step-1')
    expect(container.querySelector('[data-testid="flow-gate-0"]')?.getAttribute('data-state')).toBe('done')
    await finishJob()
    expect(container.textContent).toContain('The pipeline is done.')
    expect(current(container)).toBe('flow-drafts')
    await fireEvent.click(button(container, 'Start over')!)
    expect(current(container)).toBe('flow-inputs')
  })
})
