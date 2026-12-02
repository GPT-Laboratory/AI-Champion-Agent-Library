// cut-sheet-qa: the skill, the sample, the example key and the cut-sheet-check helper (src/lib/checks/cutSheet.ts)
// agree with each other. The key is written by the helper; the skill's worked lines are re-derived by its rules.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse as parseYaml } from 'yaml'
import { runCli } from './cut-sheet-check'
import { CUT_SHEET_SPEC, cutSheetLine } from '../src/lib/checks/cutSheet'
import { decide, type Requirement } from '../src/lib/checks/requirements'
import { checkLine } from '../src/lib/resultMarkdown'

const dir = 'data/tryitout-prompts/cut-sheet-qa'
const skill = readFileSync(`${dir}/SKILL.md`, 'utf8')
const example = parseYaml(readFileSync(`${dir}/example.yaml`, 'utf8'))
const sample = readFileSync(`${dir}/${example.file}`, 'utf8')
const KEY = readFileSync(`${dir}/example-result.md`, 'utf8')

// A live gpt-4.1-mini result on the sample (2026-12-01), as the model wrote it: check lines, a table without the outer
// pipes, its own open-item reasons.
const LIVE = `## Requirement checks
S-01 key=body_material test=eq req=brass - | cs_line="body_material: brass" cs_val=brass cs_unit=- | unit_same=Y | flag=Y | verdict=compliant
S-02 key=max_working_pressure test=ge req=10 bar | cs_line="max_working_pressure: 16 bar" cs_val=16 cs_unit=bar | unit_same=Y | flag=Y | verdict=compliant
S-03 key=max_temperature test=ge req=120 C | cs_line="max_temperature: 110 C" cs_val=110 cs_unit=C | unit_same=Y | flag=N | verdict=deviation
S-04 key=connection test=eq req=press - | cs_line="connection: compression" cs_val=compression cs_unit=- | unit_same=Y | flag=N | verdict=deviation
S-05 key=test_pressure test=ge req=1.6 MPa | cs_line="test_pressure: 25 bar" cs_val=25 cs_unit=bar | unit_same=N | flag=- | verdict=deviation
S-06 key=fire_class test=eq req=SYN-FR-1 - | cs_line=NONE cs_val=NONE cs_unit=- | unit_same=- | flag=- | verdict=not-stated

## Requirement rows
req_id | requirement | required | cut_sheet_line | verdict | review | note
S-01 | Body material | = brass | body_material: brass | compliant | NO | -
S-02 | Working pressure | >= 10 bar | max_working_pressure: 16 bar | compliant | NO | -
S-03 | Temperature rating | >= 120 C | max_temperature: 110 C | deviation | YES | -
S-04 | Connection type | = press | connection: compression | deviation | YES | -
S-05 | Test pressure | >= 1.6 MPa | test_pressure: 25 bar | deviation | YES | unit differs MPa vs bar, not converted
S-06 | Fire class | = SYN-FR-1 | NONE | not-stated | YES | not stated on cut sheet

## Open items for the engineer
S-03, deviation, flag N for test fail
S-04, deviation, flag N for test fail
S-05, deviation, unit differs, no conversion, no flag
S-06, not-stated, missing cut sheet line

Draft for engineer review. Verdicts come only from the supplied synthetic cut sheet and specification excerpt; no manufacturer data was looked up.
`

describe('cut-sheet-qa alignment', () => {
  it('the example key is what the helper writes for the sample, and it passes its own check', () => {
    expect(runCli(sample).out).toBe(KEY)
    expect(runCli(sample, KEY)).toMatchObject({ code: 0, out: 'result matches the helper on every checked line' })
    expect(example.result).toBe('example-result.md')
    expect(example.result_label).toMatch(/cut-sheet-check helper/)
    expect(example.result_label).toMatch(/not a model run/i)
  })

  it('the live model result passes (the table without outer pipes and free open-item reasons are fine)', () => {
    expect(runCli(sample, LIVE).problems).toEqual([])
  })

  it('every worked line of the skill is what the helper rules give', () => {
    const worked = [...skill.matchAll(/`(X-\d+ key=[^`]+)`/g)].map((m) => checkLine(m[1])!)
    expect(worked.length).toBeGreaterThanOrEqual(5)
    for (const w of worked) {
      const v = Object.fromEntries(w.pairs)
      const [required, unit] = [v.req.replace(/\s+\S+$/, ''), v.req.replace(/^.*\s/, '')]
      const req: Requirement = { id: w.id, requirement: '', key: v.key, test: v.test as Requirement['test'], required, unit: unit === '-' ? '' : unit }
      const found = v.cs_line === 'NONE' ? null : cutSheetLine(v.cs_line)!.source
      const d = decide(req, found)
      expect([d.unitSame, d.flag, d.verdict], w.id).toEqual([v.unit_same, v.flag, v.verdict])
      if (found) expect([found.value, found.unit || '-'], w.id).toEqual([v.cs_val, v.cs_unit])
    }
  })

  it('wrong lines are named with the reason; a missing section is one finding', () => {
    const wrongVerdict = runCli(sample, LIVE.replace('| deviation | YES | unit differs MPa vs bar', '| compliant | NO | unit differs MPa vs bar'))
    expect(wrongVerdict.problems).toEqual(['S-05: verdict is "compliant", helper says "deviation"', 'S-05: review is "NO", helper says "YES"'])
    const dropped = runCli(sample, LIVE.replace('S-06, not-stated, missing cut sheet line\n', ''))
    expect(dropped.problems).toEqual(['S-06 is missing from the open items: it needs review (not-stated)'])
    const flag = runCli(sample, LIVE.replace('unit_same=Y | flag=N | verdict=deviation\nS-04', 'unit_same=Y | flag=Y | verdict=compliant\nS-04'))
    expect(flag.problems).toEqual(['S-03 (Requirement checks): flag is "Y", helper says "N"', 'S-03 (Requirement checks): verdict is "compliant", helper says "deviation"'])
    expect(runCli(sample, LIVE.replace(/## Requirement checks[\s\S]*?(?=## Requirement rows)/, '')).problems).toEqual(['no `## Requirement checks` section'])
  })

  it('an unreadable input is exit 2', () => {
    expect(runCli(sample.replace('## CUT SHEET', '## SHEET')).code).toBe(2)
    expect(runCli(sample.replace('S-01,Body material,body_material,eq', 'S-01,Body material,body_material,lt')).code).toBe(2)
  })

  it('the skill names the sections, the table header and the closing line the helper uses', () => {
    for (const h of [CUT_SHEET_SPEC.checks, CUT_SHEET_SPEC.rows, CUT_SHEET_SPEC.open]) expect(skill).toContain(`## ${h}`)
    expect(skill).toContain(CUT_SHEET_SPEC.rowCols.join(' | '))
    expect(skill).toContain(CUT_SHEET_SPEC.closing)
  })
})
