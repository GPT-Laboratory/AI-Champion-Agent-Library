// The hand-over descriptions the generic pipeline runner draws (docs/adding-a-pipeline.md).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HANDOVERS, initialValues, setField, type GateContext, type GateField } from './handovers'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const IFC_SAMPLE = read('data/tryitout-prompts/ifc-ebom-compiler/sample-ifc-elements.txt')
const RULE_DATA = read('data/tryitout-prompts/scope-rule-drafter/sample-element-facts.txt')
const RULE_KEY = read('data/tryitout-prompts/scope-rule-drafter/example-result.md')
const ctx = (over: Partial<GateContext> = {}, prev: Partial<GateContext['prev']> = {}): GateContext => ({
  data: RULE_DATA,
  start: {},
  files: {},
  ...over,
  prev: { slug: 'x', task: '', input: '', result: '', skipped: false, ...prev },
})

describe('fields', () => {
  const fields: GateField[] = [
    { id: 'a', kind: 'text', label: () => 'a', initial: () => 'A' },
    { id: 'b', kind: 'text', label: () => 'b', initial: (_c, v) => `${v.a}+B` },
    { id: 'c', kind: 'text', label: () => 'c', initial: (_c, v) => `${v.b}+C` },
  ]
  it('defaults are worked out in order; a change resets only the fields after it', () => {
    const v = initialValues(fields, ctx())
    expect(v).toEqual({ a: 'A', b: 'A+B', c: 'A+B+C' })
    expect(setField(fields, ctx(), { ...v, c: 'edited' }, 'b', 'x')).toEqual({ a: 'A', b: 'x', c: 'x+C' })
    expect(setField(fields, ctx(), v, 'c', 'mine')).toEqual({ a: 'A', b: 'A+B', c: 'mine' })
  })
})

describe('the registry', () => {
  it('has the generic and the pipelines\' hand-overs, every field id unique', () => {
    expect([...HANDOVERS.keys()]).toEqual(['result-as-input', 'rules-into-facts', 'ebom-lines-for-sourcing', 'clash-findings-for-rfis'])
    const ids = [...HANDOVERS.values()].flatMap((h) => [...(h.startFields ?? []), ...h.fields].map((f) => f.id))
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]*$/)
  })

  it('result-as-input hands the (edited) result on; an empty one stops', () => {
    const h = HANDOVERS.get('result-as-input')!
    const v = initialValues(h.fields, ctx({}, { result: '## R\nok' }))
    expect(h.build(ctx(), v)).toEqual({ fileName: 'previous-result.md', text: '## R\nok\n', problems: [] })
    expect(h.build(ctx(), { 'result-text': '  ' }).problems).toEqual(['the result is empty: nothing to hand over'])
  })

  it('rules-into-facts: the rules of the result spliced in; with the data\'s own rules and "mine", step 1 is skipped', () => {
    const h = HANDOVERS.get('rules-into-facts')!
    const c = ctx({}, { result: RULE_KEY })
    const v = initialValues(h.fields, c)
    expect(v['rules-edit'].split('\n')).toHaveLength(2)
    expect(h.build(c, v).text).toContain('## RULES\ntext:1: system = SYN-SPRINKLER')
    expect(h.startFields![0].show!(ctx(), {})).toBe(false) // the example data has no rules
    const own = ctx({ data: IFC_SAMPLE, start: { rules: 'mine' } })
    expect(h.startFields![0].show!(own, {})).toBe(true)
    expect(h.skipsPrevious!(own)).toBe(true)
    expect(h.skipsPrevious!(ctx({ start: { rules: 'mine' } }))).toBe(false) // no own rules: nothing to skip to
    expect(h.build({ ...own, prev: { ...own.prev, skipped: true } }, initialValues(h.fields, { ...own, prev: { ...own.prev, skipped: true } })).text).toBe(IFC_SAMPLE)
  })

  it('clash-findings-for-rfis: the tool\'s rows grouped into findings; an agent slip is named and the tool\'s rows are the default', () => {
    const h = HANDOVERS.get('clash-findings-for-rfis')!
    const report = read('data/tryitout-prompts/clash-prioritization/sample-clash-report.txt')
    const key = read('data/tryitout-prompts/clash-prioritization/example-result.md')
    const c = ctx({ data: report }, { input: report, result: key })
    expect(h.fields[0].show!(c, {})).toBe(false)
    expect(h.notes!(c, {}).info).toEqual(['The agent’s per-clash rows match the tool’s on every clash.'])
    const v = initialValues(h.fields, c)
    expect(v['findings'].split('\n')).toHaveLength(5)
    const built = h.build(c, v)
    expect(built.fileName).toBe('findings.txt')
    expect(built.text).toContain('F-01 | CL-001, CL-002, CL-003 | CRITICAL')
    expect(built.views?.[0].text).toContain('## Pattern groups')
    const slip = ctx({ data: report }, { input: report, result: key.replace('| LOW | ROUTE_AROUND | Ilmanvaihto |', '| CRITICAL | ROUTE_AROUND | Ilmanvaihto |') })
    expect(h.fields[0].show!(slip, {})).toBe(true)
    expect(h.fields[0].label(slip, {})).toContain('differ from the tool’s on 1 clash (CL-003)')
    expect(h.build(slip, initialValues(h.fields, slip)).text).toBe(built.text)
    const unreadable = ctx({ data: report }, { input: report, result: 'no table' })
    expect(h.fields[0].label(unreadable, {})).toMatch(/cannot be read/)
    expect(h.build(unreadable, { 'clash-rows': 'agent', findings: '' }).problems[0]).toMatch(/^Nothing can be handed over: no pipe table/)
    expect(h.build(c, { ...v, findings: 'garbage' }).problems[0]).toMatch(/the first line must be the header/)
  })
})
