// @vitest-environment jsdom
// The pipeline page's runner (docs/pipelines.md): three Try It Out jobs with tool hand-overs and two approval gates.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent } from '@testing-library/svelte'
import { tick } from 'svelte'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import PipelineRunner from './PipelineRunner.svelte'
import { installFakeJobApi, type InstalledFakeJobApi } from '$lib/testing/fakeJobApi'
import { expectNoAxeViolations } from '$lib/testing/axe'
import { RESULT_COLS, classRows, parseUpload } from '$lib/ebom/ebomJoin'
import { table } from '$lib/ebom/ebomCheck'

vi.mock('$app/navigation', () => ({ replaceState: vi.fn(), goto: vi.fn() }))

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const RULE_DATA = read('data/tryitout-prompts/scope-rule-drafter/sample-element-facts.txt')
const RULE_KEY = read('data/tryitout-prompts/scope-rule-drafter/example-result.md')
const IFC_SAMPLE = read('data/tryitout-prompts/ifc-ebom-compiler/sample-ifc-elements.txt')
const pipeline = (data = { name: 'sample-element-facts.txt', text: RULE_DATA }) => ({
  steps: [
    { slug: 'scope-rule-drafter', title: 'Scope Rule Drafter', label: 'model: notes to scope rules', task: 'Sprinkler piping is delivered by the sprinkler contractor.', runnable: true },
    { slug: 'ifc-ebom-compiler', title: 'IFC EBOM Compiler', label: 'model: E-BOM', task: 'Compile the attached upload', runnable: true },
    { slug: 'product-sourcing-mbom', title: 'Product Sourcing MBOM', label: 'model: M-BOM', task: 'Match each E-BOM line', runnable: true },
  ],
  handovers: ['rules-into-facts', 'ebom-lines-for-sourcing'],
  data,
  files: [
    { name: 'designation-mapping.csv', label: 'the designation mapping', text: read('data/pipelines/rules-to-mbom/designation-mapping.csv') },
    { name: 'catalog-excerpt.csv', label: 'the catalog excerpt step 3 matches against', text: read('data/pipelines/rules-to-mbom/catalog-excerpt.csv') },
  ],
})

/** The E-BOM agent's answer for an upload: the tool's own class rows, so the contract holds. */
const ebomResult = (upload: string) =>
  `## E-BOM class rows\n${table([...RESULT_COLS], classRows(parseUpload(upload)).map((r) => RESULT_COLS.map((c) => r[c])))}\n`

/** How the fake E-BOM agent answers: the tool's rows by default; a test can make it slip. */
let ebomAnswer = ebomResult
let api: InstalledFakeJobApi | undefined
let submitted: { agentId: string; text: string }[] = []

beforeEach(() => {
  vi.useFakeTimers()
  api = installFakeJobApi()
  submitted = []
  ebomAnswer = ebomResult
  const inner = globalThis.fetch
  const agentOf = new Map<string, { agentId: string; text: string }>()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (init?.method === 'POST' && /\/api\/tryitout\/jobs$/.test(url)) {
      const form = init.body as FormData
      const file = form.get('file') as File
      const sub = { agentId: String(form.get('agentId')), text: await file.text() }
      submitted.push(sub)
      const res = await inner(input, init)
      agentOf.set((await res.clone().json()).jobId, sub)
      return res
    }
    const art = /\/jobs\/([^/]+)\/artifact$/.exec(url)
    if (art) {
      const job = agentOf.get(art[1])!
      const result = job.agentId === 'scope-rule-drafter' ? RULE_KEY : job.agentId === 'ifc-ebom-compiler' ? ebomAnswer(job.text) : '## M-BOM draft\nok'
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
  await vi.advanceTimersByTimeAsync(4400)
  await tick()
  await vi.advanceTimersByTimeAsync(0)
  await tick()
  await vi.advanceTimersByTimeAsync(0)
  await tick()
}

describe('PipelineRunner', () => {
  it('runs the three steps with the tool hand-overs and an approval at each gate', async () => {
    const { container } = render(PipelineRunner, { props: { pipeline: pipeline() } })
    expect(button(container, 'Approve and continue')).toBeUndefined()
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()

    // Gate 1: the rules of step 1, editable; nothing else ran yet.
    expect(submitted.map((s) => s.agentId)).toEqual(['scope-rule-drafter'])
    expect(submitted[0].text).toBe(RULE_DATA)
    const rules = container.querySelector('#pipeline-rules-edit') as HTMLTextAreaElement
    expect(rules.value.split('\n')).toHaveLength(2)
    await fireEvent.click(button(container, 'Approve and continue')!)
    await finishJob()

    // Step 2 got the element facts with the rules spliced in; gate 2 shows the lines the tool joined.
    expect(submitted[1].agentId).toBe('ifc-ebom-compiler')
    expect(submitted[1].text).toContain('## RULES\ntext:1: system = SYN-SPRINKLER')
    expect(container.textContent).toContain('EB-03: SYN Round duct 100 in K2, 3 m (measured 2.275 m)')
    expect(container.textContent).toContain('The agent’s E-BOM class rows match the tool’s on every cell.')
    await fireEvent.click(button(container, 'Approve and continue')!)
    await finishJob()

    // Step 3 got the E-BOM lines and the catalog in the sourcing format.
    expect(submitted[2].agentId).toBe('product-sourcing-mbom')
    expect(submitted[2].text).toContain('## E-BOM\nline_id,description,req_class,req_dn,req_material,qty,unit\nEB-01,SYN Bend 100 in K1')
    expect(submitted[2].text).toContain('## CATALOG EXCERPT')
    expect(container.textContent).toContain('The pipeline is done.')
    expect(Array.from({ length: 3 }, (_, i) => container.querySelector(`[data-testid="step-${i}-status"]`)?.textContent)).toEqual(['Done', 'Done', 'Done'])
  })

  it('gate 2: an agent slip is named, the tool\u2019s class rows are handed over by default, the agent\u2019s on request', async () => {
    // The live-run slip: an element excluded by a rule (E-05, text:2) billed by the agent anyway.
    ebomAnswer = (upload) =>
      ebomResult(upload).replace('| E-05 | IfcDuctSegment | exclude | K2 | - | - | - | text:2 |', '| E-05 | IfcDuctSegment | bill | K2 | SYN Round duct 250 | m | 4.00 | stated |')
    const { container } = render(PipelineRunner, { props: { pipeline: pipeline() } })
    expect(container.textContent).toContain('View the catalog excerpt step 3 matches against')
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    await fireEvent.click(button(container, 'Approve and continue')!)
    await finishJob()
    expect(container.querySelector('[data-testid="pipeline-rows-label"]')?.textContent).toContain('differ from the tool’s on 1 element (E-05)')
    expect(container.textContent).not.toContain('SYN Round duct 250 in K2')
    expect(container.textContent).toContain('View the Product Sourcing input: these lines and the catalog excerpt they are matched against')
    await fireEvent.click(Array.from(container.querySelectorAll('input[name="pipeline-rows"]'))[1])
    expect(container.textContent).toContain('SYN Round duct 250 in K2')
    await fireEvent.click(Array.from(container.querySelectorAll('input[name="pipeline-rows"]'))[0])
    await fireEvent.click(button(container, 'Approve and continue')!)
    await finishJob()
    expect(submitted[2].text).not.toContain('SYN Round duct 250 in K2')
    expect(submitted[2].text).toContain("joined by the ebom-join tool from the tool's own class rows")
  })

  it('gate 2 on messy data: the agent\u2019s fact repairs are checked and applied, the E-BOM lines are editable', async () => {
    const MESSY = read('data/test-sets/element-facts-messy.txt')
    ebomAnswer = (upload) =>
      `${ebomResult(upload)}\n## Fact repairs\n${table(['token', 'field', 'given', 'proposed', 'reason'], [
        ['E-019', 'stated_length_m', '5190', '-', 'stated in millimetres'],
        ['E-009', 'system', 'SYN-SPRINKLR', 'SYN-SPRINKLER', 'misspelt system'],
        ['E-043', 'loc_block', 'Staircase B', 'K6', 'a guess'],
      ])}\n`
    const { container } = render(PipelineRunner, { props: { pipeline: pipeline({ name: 'element-facts-messy.txt', text: MESSY }) } })
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    await fireEvent.click(button(container, 'Approve and continue')!)
    await finishJob()
    const repairs = container.querySelector('#pipeline-repairs') as HTMLTextAreaElement
    expect(repairs.value.split('\n')).toEqual([
      'E-019: stated_length_m = - (stated in millimetres)',
      'E-009: system = SYN-SPRINKLER (misspelt system)',
      'E-043: loc_block = K6 (a guess)',
    ])
    expect(container.querySelector('[data-testid="pipeline-repairs-warnings"]')?.textContent).toContain('E-043: loc_block = K6 (a guess): "K6" is not a loc_block the data uses')
    const lines = container.querySelector('#pipeline-lines') as HTMLTextAreaElement
    expect(lines.value).toContain('SYN Round duct 100 in K2,SYN-EC201,100,galvanized steel,6,m')
    expect(lines.value).not.toContain('5190')
    // Without the repairs, the tool's rows bill 5190 m.
    await fireEvent.input(repairs, { target: { value: '' } })
    expect((container.querySelector('#pipeline-lines') as HTMLTextAreaElement).value).toContain('SYN Round duct 100 in K2,SYN-EC201,100,galvanized steel,5190,m')
    await fireEvent.input(repairs, { target: { value: 'E-019: stated_length_m = -' } })
    const repaired = (container.querySelector('#pipeline-lines') as HTMLTextAreaElement).value
    // An edit that cannot be read stops the hand-over; a good edit is what step 3 gets.
    await fireEvent.input(container.querySelector('#pipeline-lines')!, { target: { value: 'line_id,description\nEB-01,x' } })
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/cannot be read/)
    expect(button(container, 'Approve and continue')).toBeUndefined()
    const edited = repaired.replace(/(SYN Round duct 100 in K2,[^\n]*),6,m/, '$1,9,m')
    expect(edited).not.toBe(repaired)
    await fireEvent.input(container.querySelector('#pipeline-lines')!, { target: { value: edited } })
    await fireEvent.click(button(container, 'Approve and continue')!)
    await finishJob()
    expect(submitted[2].text).toContain(edited.split('\n').find((l) => l.includes(',9,m'))!)
  })

  it('edited rules are what the E-BOM step gets', async () => {
    const { container } = render(PipelineRunner, { props: { pipeline: pipeline() } })
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    await fireEvent.input(container.querySelector('#pipeline-rules-edit')!, { target: { value: 'text:1: type_name = Bend -> exclude (S-1: bends are supplied by the owner)' } })
    await fireEvent.click(button(container, 'Approve and continue')!)
    await finishJob()
    expect(submitted[1].text).toContain('## RULES\ntext:1: type_name = Bend -> exclude')
    expect(submitted[1].text).not.toContain('SYN-SPRINKLER ->')
  })

  it('data with its own rules: the choice appears, and "use only them" skips step 1', async () => {
    const { container } = render(PipelineRunner, { props: { pipeline: pipeline({ name: 'own.txt', text: IFC_SAMPLE }) } })
    expect(container.textContent).toContain('The data already has 3 scope rules')
    await fireEvent.click(Array.from(container.querySelectorAll('input[name="pipeline-rules"]'))[2])
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    expect(submitted.map((s) => s.agentId)).toEqual(['ifc-ebom-compiler'])
    expect(submitted[0].text).toBe(IFC_SAMPLE)
    expect(container.querySelector('[data-testid="step-0-status"]')?.textContent).toBe('Skipped')
  })

  it('a failed step stops the pipeline; Start over returns to the inputs', async () => {
    const { container } = render(PipelineRunner, { props: { pipeline: pipeline() } })
    await fireEvent.input(container.querySelector('#pipeline-task')!, { target: { value: 'please fail now' } })
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    expect(container.querySelector('[data-testid="step-0-status"]')?.textContent).toBe('Failed')
    expect(container.querySelector('[role="alert"]')?.textContent).toBeTruthy()
    expect(button(container, 'Approve and continue')).toBeUndefined()
    await fireEvent.click(button(container, 'Start over')!)
    expect((button(container, 'Run the pipeline') as HTMLButtonElement).disabled).toBe(false)
  })

  it('any two agents with the generic result-as-input hand-over: the result, edited, is the next input', async () => {
    const two = {
      steps: [
        { slug: 'clash-prioritization', title: 'Clash Prioritization', label: 'model', task: 'Rank the clashes', taskLabel: 'What to rank', runnable: true },
        { slug: 'rfi-generation-from-findings', title: 'RFI Generation', label: 'model', task: 'Draft RFIs', runnable: true },
      ],
      handovers: ['result-as-input'],
      data: { name: 'clashes.txt', text: '## CLASHES\nid,a,b\nC-1,x,y\n' },
      files: [],
    }
    const { container } = render(PipelineRunner, { props: { pipeline: two } })
    expect(container.textContent).toContain('What to rank')
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    expect(submitted).toEqual([{ agentId: 'clash-prioritization', text: two.data.text }])
    const handed = container.querySelector('#pipeline-result-text') as HTMLTextAreaElement
    expect(handed.value).toBe('## M-BOM draft\nok') // the fake agent's result
    await fireEvent.input(handed, { target: { value: '## Ranked clashes\nC-1 first' } })
    await fireEvent.click(button(container, 'Approve and continue')!)
    await finishJob()
    expect(submitted[1]).toEqual({ agentId: 'rfi-generation-from-findings', text: '## Ranked clashes\nC-1 first\n' })
    expect(container.textContent).toContain('View the RFI Generation input the tool handed over')
    expect(container.textContent).toContain('The pipeline is done.')
  })

  it('cannot run when a step is not runnable here', () => {
    const p = pipeline()
    p.steps[2].runnable = false
    const { container } = render(PipelineRunner, { props: { pipeline: p } })
    expect(container.textContent).toContain('Not every agent of this pipeline can run here')
    expect((button(container, 'Run the pipeline') as HTMLButtonElement).disabled).toBe(true)
  })

  it('has no axe violations at a gate', async () => {
    const { container } = render(PipelineRunner, { props: { pipeline: pipeline() } })
    await fireEvent.click(button(container, 'Run the pipeline')!)
    await finishJob()
    vi.useRealTimers()
    await expectNoAxeViolations(container)
  })
})
