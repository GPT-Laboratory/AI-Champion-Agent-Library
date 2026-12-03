// @vitest-environment jsdom
// The pipeline "Clashes to RFIs" on the generic runner (docs/pipelines.md): the clash agent, the findings gate, the RFI agent.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent } from '@testing-library/svelte'
import { tick } from 'svelte'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import PipelineRunner from './PipelineRunner.svelte'
import { installFakeJobApi, type InstalledFakeJobApi } from '$lib/testing/fakeJobApi'
import { expectNoAxeViolations } from '$lib/testing/axe'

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

let clashAnswer = KEY
let api: InstalledFakeJobApi | undefined
let submitted: { agentId: string; text: string }[] = []

beforeEach(() => {
  vi.useFakeTimers()
  api = installFakeJobApi()
  submitted = []
  clashAnswer = KEY
  const inner = globalThis.fetch
  const agentOf = new Map<string, string>()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (init?.method === 'POST' && /\/api\/tryitout\/jobs$/.test(url)) {
      const form = init.body as FormData
      const sub = { agentId: String(form.get('agentId')), text: await (form.get('file') as File).text() }
      submitted.push(sub)
      const res = await inner(input, init)
      agentOf.set((await res.clone().json()).jobId, sub.agentId)
      return res
    }
    const art = /\/jobs\/([^/]+)\/artifact$/.exec(url)
    if (art) {
      const result = agentOf.get(art[1]) === 'clash-prioritization' ? clashAnswer : '## Index\ndraft_id | source_finding | priority | assigned_to\n'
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

describe('PipelineRunner: clashes to RFIs', () => {
  it('ranks the clashes, hands the findings over with the coordinator’s questions, drafts the RFIs', async () => {
    const { container } = render(PipelineRunner, { props: { pipeline } })
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    expect(submitted).toEqual([{ agentId: 'clash-prioritization', text: REPORT }])
    expect(container.textContent).toContain('The agent’s per-clash rows match the tool’s on every clash.')
    expect(container.textContent).toContain('F-01: CL-001, CL-002, CL-003 share Supply duct SD-12 (CRITICAL)')
    expect(container.textContent).toContain('Closed clashes are not handed over: CL-006.')
    const findings = container.querySelector('#pipeline-findings') as HTMLTextAreaElement
    expect(findings.value.split('\n')).toHaveLength(5)
    expect(container.querySelector('[data-testid="pipeline-findings-warnings"]')?.textContent).toContain('F-01: no question yet')
    // The coordinator writes F-01's question and deletes F-04.
    const edited = findings.value
      .replace(/^(F-01 \|.*\| )none$/m, '$1Can the beams be notched or must duct SD-12 be rerouted?')
      .split('\n')
      .filter((l) => !l.startsWith('F-04'))
      .join('\n')
    await fireEvent.input(findings, { target: { value: edited } })
    expect(container.querySelector('[data-testid="pipeline-findings-warnings"]')?.textContent).not.toContain('F-01')
    await fireEvent.click(button(container, 'Approve and continue')!)
    await finishJob()
    expect(submitted[1].agentId).toBe('rfi-generation-from-findings')
    expect(submitted[1].text).toContain('F-01 | CL-001, CL-002, CL-003 | CRITICAL | Ilmanvaihto, Rakenne | various |')
    expect(submitted[1].text).toContain('| Can the beams be notched or must duct SD-12 be rerouted?')
    expect(submitted[1].text).not.toContain('F-04')
    expect(container.textContent).toContain('The pipeline is done.')
  })

  it('an agent slip is named and the tool’s rows are handed over unless the agent’s are picked; a broken edit stops', async () => {
    clashAnswer = KEY.replace(/^(CL-007 \|.*\| )CRITICAL( \|.*)$/m, '$1LOW$2')
    const { container } = render(PipelineRunner, { props: { pipeline } })
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    expect(container.querySelector('[data-testid="pipeline-clash-rows-label"]')?.textContent).toContain('differ from the tool’s on 1 clash (CL-007)')
    const value = () => (container.querySelector('#pipeline-findings') as HTMLTextAreaElement).value
    expect(value()).toMatch(/^F-03 \| CL-007 \| CRITICAL/m)
    await fireEvent.click(Array.from(container.querySelectorAll('input[name="pipeline-clash-rows"]'))[1])
    expect(value()).toMatch(/^F-03 \| CL-007 \| LOW/m)
    await fireEvent.click(Array.from(container.querySelectorAll('input[name="pipeline-clash-rows"]'))[0])
    await fireEvent.input(container.querySelector('#pipeline-findings')!, { target: { value: 'finding_id | priority' } })
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/the first line must be the header/)
    expect(button(container, 'Approve and continue')).toBeUndefined()
  })

  it('the findings view is open and follows every edit; the visitor\u2019s open or closed choice is kept', async () => {
    const { container } = render(PipelineRunner, { props: { pipeline } })
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    const view = () => Array.from(container.querySelectorAll('details')).find((d) => d.textContent?.includes('View the findings as they will be handed over'))!
    expect(view().open).toBe(true)
    expect(view().textContent).toContain('Nothing yet: these are the findings as the clash-patterns tool wrote them.')
    const findings = container.querySelector('#pipeline-findings') as HTMLTextAreaElement
    const edited = findings.value.replace(/^(F-02 \|.*\| )none$/m, '$1Can riser RS-3 move 200 mm east?').split('\n').filter((l) => !l.startsWith('F-01')).join('\n')
    await fireEvent.input(findings, { target: { value: edited } })
    const cells = Array.from(view().querySelectorAll('td')).map((td) => td.textContent?.trim())
    expect(cells).toContain('Can riser RS-3 move 200 mm east?')
    expect(cells).toContain('deleted')
    expect(view().textContent).not.toContain('Nothing yet')
    expect(container.textContent).toContain('F-01 (deleted here): CL-001, CL-002, CL-003 share Supply duct SD-12')
    // Closed by the visitor, it stays closed while the edits go on, and still follows them.
    view().open = false
    await fireEvent.input(findings, { target: { value: edited.replace('200 mm', '300 mm') } })
    expect(view().open).toBe(false)
    expect(view().textContent).toContain('Can riser RS-3 move 300 mm east?')
  })

  it('has no axe violations at the gate', async () => {
    const { container } = render(PipelineRunner, { props: { pipeline } })
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    vi.useRealTimers()
    await expectNoAxeViolations(container)
  })
})
