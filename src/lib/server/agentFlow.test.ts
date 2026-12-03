// @vitest-environment jsdom
// Every agent's flow.yaml against the tool steps the app runs, and every chart through Mermaid's own parser.
import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import mermaid from 'mermaid'
import { loadAgentFlow, parseFlow, toolSteps } from './agentFlow'
import { flowMermaid } from '$lib/agentFlow'

const DIR = 'data/tryitout-prompts'
const SLUGS = readdirSync(DIR).filter((s) => readdirSync(join(DIR, s)).includes('SKILL.md'))
const flowFile = (s: string) => readFileSync(join(DIR, s, 'flow.yaml'), 'utf8')

describe('the shipped flows', () => {
  it('every agent with a skill has a flow', () => {
    expect(SLUGS.length).toBeGreaterThanOrEqual(22)
    for (const s of SLUGS) expect(readdirSync(join(DIR, s)), s).toContain('flow.yaml')
  })

  it.each(SLUGS)('%s: the flow names exactly the tool steps the app runs, and Mermaid reads the chart', async (slug) => {
    const f = parseFlow(slug, flowFile(slug))
    const t = toolSteps(slug)
    expect(Boolean(f.toolBefore)).toBe(t.before)
    expect(Boolean(f.toolCheck)).toBe(t.check)
    expect(Boolean(f.toolAfter)).toBe(t.after)
    await expect(mermaid.parse(flowMermaid(f))).resolves.toBeTruthy()
  })

  it('the tool steps come from the code: a pre-run step, a post-run check, a helper that is not the check', () => {
    expect(toolSteps('ifc-ebom-compiler')).toEqual({ before: true, check: true, after: false })
    expect(toolSteps('warranty-register-check')).toEqual({ before: true, check: true, after: false })
    expect(toolSteps('clash-prioritization')).toEqual({ before: false, check: false, after: true })
    expect(toolSteps('rfi-generation-from-findings')).toEqual({ before: false, check: false, after: false })
  })

  it('pipeline neighbours: the clash agent leads to the RFI agent and the RFI agent comes from it', async () => {
    const title = (s: string) => ({ 'clash-prioritization': 'Clash Prioritization', 'rfi-generation-from-findings': 'RFI Generation from Findings' })[s] ?? s
    expect((await loadAgentFlow('clash-prioritization', title))?.next).toEqual({ agent: 'RFI Generation from Findings', pipeline: 'Clashes to RFIs' })
    expect((await loadAgentFlow('rfi-generation-from-findings', title))?.from).toEqual({ agent: 'Clash Prioritization', pipeline: 'Clashes to RFIs' })
    expect((await loadAgentFlow('qto-normalization'))?.from).toBeUndefined()
  })
})

describe('a flow file that does not fit', () => {
  const ok = 'input: Clash report\nsteps:\n  - one step\n  - two step\noutput: A list\ntool_after: groups clashes\nreview: The coordinator decides\n'
  it('is refused with the reason: a missing or an invented tool step, a wrong shape', () => {
    expect(() => parseFlow('clash-prioritization', ok)).not.toThrow()
    expect(() => parseFlow('clash-prioritization', ok.replace('tool_after: groups clashes\n', ''))).toThrow(/tool_after is missing: the agent has a tool that works on the result/)
    expect(() => parseFlow('clash-prioritization', `${ok}tool_check: checks\n`)).toThrow(/tool_check must go: the agent has no tool check/)
    expect(() => parseFlow('clash-prioritization', ok.replace('  - two step\n', ''))).toThrow(/steps/)
    expect(() => parseFlow('clash-prioritization', `${ok}colour: red\n`)).toThrow(/colour/)
    expect(() => parseFlow('clash-prioritization', ok.replace('A list', 'x'.repeat(91)))).toThrow(/output/)
  })

  it('no flow file: no chart; a bad slug is never read', async () => {
    const root = mkdtempSync(join(tmpdir(), 'flows-'))
    mkdirSync(join(root, 'x'))
    writeFileSync(join(root, 'x', 'SKILL.md'), '# x')
    expect(await loadAgentFlow('x', undefined, root)).toBeNull()
    expect(await loadAgentFlow('../etc', undefined, root)).toBeNull()
  })
})
