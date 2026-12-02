// d2-code-validation: the skill, the sample, the example key and the d2-check helper (src/lib/checks/d2.ts) agree.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse as parseYaml } from 'yaml'
import { runCli } from './d2-check'
import { D2_SPEC } from '../src/lib/checks/d2'
import { decide, type Requirement } from '../src/lib/checks/requirements'
import { checkLine, splitCsvLine } from '../src/lib/resultMarkdown'

const dir = 'data/tryitout-prompts/d2-code-validation'
const skill = readFileSync(`${dir}/SKILL.md`, 'utf8')
const example = parseYaml(readFileSync(`${dir}/example.yaml`, 'utf8'))
const sample = readFileSync(`${dir}/${example.file}`, 'utf8')
const KEY = readFileSync(`${dir}/example-result.md`, 'utf8')

describe('d2-code-validation alignment', () => {
  it('the example key is what the helper writes for the sample, and it passes its own check', () => {
    expect(runCli(sample).out).toBe(KEY)
    expect(runCli(sample, KEY).code).toBe(0)
    expect(example.result_label).toMatch(/d2-check helper/)
    expect(example.result_label).toMatch(/not a model run/i)
  })

  it('the sample covers every branch: ge and le pass and fail, units differ, not stated', () => {
    expect(KEY).toContain('test=le req=2.0 kW/(m3/s) | dx_line="R101,sfp,1.8,kW/(m3/s)"')
    for (const v of ['flag=Y | verdict=compliant', 'flag=N | verdict=deviation', 'unit_same=N | flag=- | verdict=deviation', 'verdict=not-stated']) expect(KEY).toContain(v)
  })

  it('every worked line of the skill is what the helper rules give (room and key find the line; the unit never does)', () => {
    const worked = [...skill.matchAll(/`(X-\d+ room=[^`]+)`/g)].map((m) => checkLine(m[1])!)
    expect(worked.length).toBeGreaterThanOrEqual(8)
    for (const w of worked) {
      const v = Object.fromEntries(w.pairs)
      const [required, unit] = [v.req.replace(/\s+\S+$/, ''), v.req.replace(/^.*\s/, '')]
      const req: Requirement = { id: w.id, requirement: '', key: v.key, test: v.test as Requirement['test'], required, unit: unit === '-' ? '' : unit }
      const cells = v.dx_line === 'NONE' ? null : splitCsvLine(v.dx_line)
      const found = cells ? { line: v.dx_line, value: cells[2], unit: cells[3] } : null
      expect([decide(req, found).unitSame, decide(req, found).flag, decide(req, found).verdict], w.id).toEqual([v.unit_same, v.flag, v.verdict])
    }
  })

  it('a line of another room never counts', () => {
    const other = sample.replace('Q-06,R103,SYN-REQ Noise level,noise_level', 'Q-06,R104,SYN-REQ Supply air,supply_air').replace(',le,35,dB', ',ge,10,l/s')
    const out = runCli(other).out
    expect(out).toContain('Q-06 room=R104 key=supply_air test=ge req=10 l/s | dx_line="R104,supply_air,8,l/s"')
    const missing = sample.replace('R104,supply_air,8,l/s', 'R105,supply_air,8,l/s').replace('Q-06,R103,SYN-REQ Noise level,noise_level,le,35,dB', 'Q-06,R104,SYN-REQ Supply air,supply_air,ge,10,l/s')
    expect(runCli(missing).out).toContain('Q-06 room=R104 key=supply_air test=ge req=10 l/s | dx_line=NONE')
  })

  it('the skill names the sections, the table header and the closing line the helper uses', () => {
    for (const h of [D2_SPEC.checks, D2_SPEC.rows, D2_SPEC.open]) expect(skill).toContain(`## ${h}`)
    expect(skill).toContain(D2_SPEC.rowCols.join(' | '))
    expect(skill).toContain(D2_SPEC.closing)
  })
})
