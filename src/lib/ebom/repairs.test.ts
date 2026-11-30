// Fact repairs: the E-BOM agent's own work on messy element facts (data/test-sets/element-facts-*-messy.txt),
// checked against the values the data uses and applied by the tool.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RESULT_COLS, classRows, parseUpload } from './ebomJoin'
import { checkEbomResult, table } from './ebomCheck'
import { applyRepairs, parseRepairLines, parseRepairTable, repairLine, REPAIR_COLS } from './repairs'
import { prepareEbomUpload } from './prepare'

const read = (f: string) => readFileSync(join(process.cwd(), 'data/test-sets', f), 'utf8')
const MESSY = read('element-facts-with-rules-messy.txt')
const KEY = read('element-facts-messy.repairs.csv')
  .split('\n')
  .filter((l) => /^E-\d+,/.test(l))
  .map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')))
  .filter((c) => c[3] !== '(none)')

/** What the agent should write: the tool's class rows copied, and the key's repairs. */
function agentResult(repairRows: string[][]): string {
  const rows = classRows(parseUpload(MESSY))
  return [
    '## E-BOM class rows',
    table([...RESULT_COLS], rows.map((r) => RESULT_COLS.map((c) => r[c]))),
    '',
    '## Fact repairs',
    repairRows.length ? table([...REPAIR_COLS], repairRows) : 'none',
    '',
  ].join('\n')
}
const KEY_ROWS = KEY.map((k) => [k[0], k[1], k[2], k[3], k[5]])

describe('the tool step on the messy set', () => {
  it('lists the facts to check and the known values the repairs may name', () => {
    const p = prepareEbomUpload(MESSY)!
    expect(p.text).toContain('## FACTS TO CHECK\n')
    expect(p.text).toContain('E-006: loc_block "Machine room" is not a block_id of BLOCKS')
    expect(p.text).toContain('E-019: stated_length_m "5190" is about 1000 times the geometry reading 5.190 m (millimetres?)')
    expect(p.text).toMatch(/type_name \(elements using it\): [^\n]*Väliaikainen kanava \(1\)/)
    expect(p.note).toMatch(/; 12 facts to check;/)
  })
})

describe('checkEbomResult with fact repairs', () => {
  it('the key repairs are accepted and applied: the report shows what they change, and the check matches', () => {
    const r = checkEbomResult(MESSY, agentResult(KEY_ROWS))
    expect(r.problems).toEqual([])
    expect(r.code).toBe(0)
    expect(r.repairs!.every((x) => x.problem === null)).toBe(true)
    expect(r.out).toContain('| E-019 | stated_length_m | 5190 | - | ')
    expect(r.out).toContain('| E-019 | bill stated | bill measured:geom | K2 | SYN Round duct 100 | m | 5.190 |')
    expect(r.out).toContain('| E-009 | bill stated | exclude rules:1 |')
    expect(r.out).toContain('## E-BOM lines after the accepted repairs (tool, stick 3 m)')
    const after = new Map(r.afterRepairs!.map((x) => [x.token, x]))
    expect(after.get('E-044')?.outcome).toBe('exclude')
  })

  it('a refused repair is a finding with the reason; the rest are still applied', () => {
    // 315 is a size the data uses, so the tool accepts it: only judgement (the key, a reviewer) can tell it is wrong.
    expect(checkEbomResult(MESSY, agentResult([...KEY_ROWS, ['E-041', 'size_mm', 'Ø300', '315', 'nearest size']])).problems).toEqual([])
    const wrong = checkEbomResult(MESSY, agentResult([...KEY_ROWS, ['E-043', 'loc_block', 'Staircase B', 'K6', 'staircase B']]))
    expect(wrong.problems).toEqual(['E-043: repair loc_block = K6 refused: "K6" is not a loc_block the data uses (K1, K2, K3, K4, K5)'])
    expect(wrong.out).toContain('refused: "K6" is not a loc_block the data uses')
    expect(wrong.afterRepairs!.find((x) => x.token === 'E-006')?.outcome).toBe('exclude')
  })

  it('no repairs: none is fine, a missing section is a finding', () => {
    expect(checkEbomResult(MESSY, agentResult([])).problems).toEqual([])
    expect(checkEbomResult(MESSY, agentResult([]).replace('## Fact repairs\nnone\n', '')).problems).toEqual([
      'no `## Fact repairs` section (write none when no fact needs a repair)',
    ])
  })
})

describe('repair lines (gate 2) and tables', () => {
  it('round trip: table -> lines -> repairs; a line in another shape is a problem', () => {
    const repairs = parseRepairTable(agentResult(KEY_ROWS))!
    expect(repairs).toHaveLength(KEY_ROWS.length)
    const text = repairs.map(repairLine).join('\n')
    expect(text.split('\n')[0]).toBe('E-002: ifc_class = IfcDuctFitting (an IFC proxy whose type name and family say it is a duct bend)')
    const back = parseRepairLines(`${text}\n# a note\n\nE-006 loc_block K4`)
    expect(back.repairs.map((r) => [r.token, r.field, r.value])).toEqual(repairs.map((r) => [r.token, r.field, r.value]))
    expect(back.problems).toEqual(['"E-006 loc_block K4" is not in the shape <token>: <field> = <value> (<reason>)'])
    expect(parseRepairTable('## E-BOM class rows\n')).toBeNull()
  })

  it('applyRepairs changes only the repaired cells', () => {
    const out = applyRepairs(MESSY, [{ token: 'E-019', field: 'stated_length_m', value: '-' }, { token: 'E-006', field: 'loc_block', value: 'K4' }])
    const diff = MESSY.split('\n').map((l, i) => [l, out.split('\n')[i]]).filter(([a, b]) => a !== b)
    expect(diff).toEqual([
      ['E-006,IfcDuctSegment,Round duct,EXHAUST-1,100,straight,5.97,5.970,agree,Machine room', 'E-006,IfcDuctSegment,Round duct,EXHAUST-1,100,straight,5.97,5.970,agree,K4'],
      ['E-019,IfcDuctSegment,Round duct,EXHAUST-1,100,straight,5190,5.190,agree,K2', 'E-019,IfcDuctSegment,Round duct,EXHAUST-1,100,straight,,5.190,agree,K2'],
    ])
  })
})
