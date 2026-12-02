import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listPipelineCards, listPipelines, loadPipelineDef, loadPipelinePage, pipelinesOf } from './pipelines'

let root: string
beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'pipelines-'))))
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('pipeline definitions', () => {
  it('the shipped pipeline: three steps in order, its data files, and the step number on each agent page', async () => {
    const p = await loadPipelineDef('rules-to-mbom')
    expect(p?.steps).toEqual(['scope-rule-drafter', 'ifc-ebom-compiler', 'product-sourcing-mbom'])
    expect(p?.handovers).toEqual(['rules-into-facts', 'ebom-lines-for-sourcing'])
    expect(p?.files.map((f) => f.name)).toEqual(['designation-mapping.csv', 'catalog-excerpt.csv'])
    expect((await listPipelines()).map((x) => x.slug)).toEqual(['clashes-to-rfis', 'rules-to-mbom'])
    expect(await pipelinesOf('ifc-ebom-compiler')).toEqual([{ slug: 'rules-to-mbom', title: 'Plain-language rules to E-BOM to M-BOM', step: 2 }])
    expect(await pipelinesOf('qto-normalization')).toEqual([])
  })

  it('the clash pipeline: two agents, one hand-over, no data files; the example clash report is its starting data', async () => {
    const p = await loadPipelineDef('clashes-to-rfis')
    expect(p?.steps).toEqual(['clash-prioritization', 'rfi-generation-from-findings'])
    expect(p?.handovers).toEqual(['clash-findings-for-rfis'])
    expect(p?.files).toEqual([])
    expect(await pipelinesOf('rfi-generation-from-findings')).toEqual([{ slug: 'clashes-to-rfis', title: 'Clashes to RFIs', step: 2 }])
    const page = (await loadPipelinePage('clashes-to-rfis'))!
    expect(page.data.name).toBe('sample-clash-report.txt')
    expect(page.steps.map((s) => [s.slug, s.runnable])).toEqual([
      ['clash-prioritization', true],
      ['rfi-generation-from-findings', true],
    ])
    expect(page.steps[0].task).toBe('Prioritise the clashes in the attached report')
  })

  it('the list page: each pipeline with its steps\' agent titles; none when there are none', async () => {
    const cards = await listPipelineCards()
    expect(cards.map((c) => [c.slug, c.steps.map((s) => s.title)])).toEqual([
      ['clashes-to-rfis', ['Clash Prioritization', 'RFI Generation from Findings']],
      ['rules-to-mbom', ['Scope Rule Drafter', 'IFC EBOM Compiler', 'Product Sourcing MBOM']],
    ])
    expect(await listPipelineCards(root)).toEqual([])
  })

  it('no such pipeline, a bad slug or an invalid file', async () => {
    expect(await loadPipelineDef('nope')).toBeNull()
    expect(await loadPipelineDef('../etc')).toBeNull()
    mkdirSync(join(root, 'bad'))
    writeFileSync(join(root, 'bad', 'pipeline.yaml'), 'title: x\nsummary: y\nsteps: [a, b]\nmapping: m.csv\ncatalog: c.csv\n')
    await expect(loadPipelineDef('bad', root)).rejects.toThrow(/steps/)
    expect(await pipelinesOf('a', root)).toEqual([]) // a broken pipeline never breaks an agent page
  })

  it('the page data: titles, the agents\' example tasks, the element facts, mapping and catalog', async () => {
    const page = (await loadPipelinePage('rules-to-mbom'))!
    expect(page.steps.map((s) => [s.slug, s.runnable])).toEqual([
      ['scope-rule-drafter', true],
      ['ifc-ebom-compiler', true],
      ['product-sourcing-mbom', true],
    ])
    expect(page.steps[0].task.split('\n')[0]).toBe('Sprinkler piping is delivered by the sprinkler contractor.')
    expect(page.data.name).toBe('sample-element-facts.txt')
    expect(page.handovers).toEqual(['rules-into-facts', 'ebom-lines-for-sourcing'])
    expect(page.steps.map((s) => s.label)).toEqual(['model: notes to scope rules', 'model: E-BOM class step and fact repairs, checked by the ebom-join tool', 'model: E-BOM lines to M-BOM draft'])
    expect(page.steps[0].taskLabel).toBe('Scope notes in your own words, one per line')
    expect(page.files.find((f) => f.name === 'designation-mapping.csv')?.text).toContain('designation,req_class,req_dn,req_material')
    expect(page.files.find((f) => f.name === 'catalog-excerpt.csv')?.text).toContain('product_id,supplier,name,class,dn,material,sales_unit,in_stock')
  })

  it('a new pipeline is YAML: any agents with result-as-input; the loader refuses a wrong shape, an unknown or misplaced hand-over and a missing file', async () => {
    const write = (name: string, yaml: string) => {
      mkdirSync(join(root, name))
      writeFileSync(join(root, name, 'pipeline.yaml'), yaml)
    }
    write('two', 'title: Two\nsummary: s\nsteps:\n  - agent: clash-prioritization\n  - handover: result-as-input\n  - agent: rfi-generation-from-findings\n')
    expect(await loadPipelineDef('two', root)).toEqual({
      slug: 'two', title: 'Two', summary: 's',
      steps: ['clash-prioritization', 'rfi-generation-from-findings'], labels: [undefined, undefined], handovers: ['result-as-input'], files: [],
    })
    const bad = async (yaml: string) => {
      const name = `b${Math.random().toString(36).slice(2, 8)}`
      write(name, `title: x\nsummary: y\n${yaml}`)
      return loadPipelineDef(name, root).then(() => 'loaded', (e: Error) => e.message)
    }
    expect(await bad('steps:\n  - agent: a\n  - agent: b\n  - agent: c\n')).toMatch(/step 2 must be a handover/)
    expect(await bad('steps:\n  - agent: a\n  - handover: result-as-input\n  - agent: b\n  - handover: result-as-input\n')).toMatch(/step 4 must be an agent|the last step must be an agent/)
    expect(await bad('steps:\n  - agent: a\n  - handover: teleport\n  - agent: b\n')).toMatch(/unknown handover "teleport"/)
    expect(await bad('steps:\n  - agent: a\n  - handover: rules-into-facts\n  - agent: b\n')).toMatch(/follows scope-rule-drafter, not a/)
    expect(await bad('steps:\n  - agent: ifc-ebom-compiler\n  - handover: ebom-lines-for-sourcing\n  - agent: product-sourcing-mbom\n')).toMatch(/needs the file designation-mapping.csv/)
  })
})
