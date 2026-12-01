// The result formats of the agents without a helper table: check lines ("write this first") and pipe tables without
// the outer pipes become tables, so every agent's result shows as tables with coloured status chips.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { cellTone, checkLine, parseDocument, toneColumns } from './resultMarkdown'

// A live cut-sheet-qa result, as written by the model.
const CUT_SHEET = [
  '## Requirement checks',
  'S-01 key=body_material test=eq req=brass - | cs_line="body_material: brass" cs_val=brass cs_unit=- | unit_same=Y | flag=Y | verdict=compliant',
  'S-05 key=test_pressure test=ge req=1.6 MPa | cs_line="test_pressure: 25 bar" cs_val=25 cs_unit=bar | unit_same=N | flag=- | verdict=deviation',
  'S-06 key=fire_class test=eq req=SYN-FR-1 - | cs_line=NONE cs_val=NONE cs_unit=- | unit_same=- | flag=- | verdict=not-stated',
  '',
  '## Requirement rows',
  'req_id | requirement | required | cut_sheet_line | verdict | review | note',
  'S-01 | Body material | = brass | body_material: brass | compliant | NO | -',
  'S-05 | Test pressure | >= 1.6 MPa | test_pressure: 25 bar | deviation | YES | unit differs MPa vs bar, not converted',
  '',
  '## Open items for the engineer',
  'S-05, deviation, unit differs, no conversion, no flag',
  '',
  'Draft for engineer review.',
].join('\n')

describe('checkLine', () => {
  it('reads the id and every key=value pair; quotes dropped, a value runs to the next key or bar', () => {
    expect(checkLine('S-02 key=max_working_pressure test=ge req=10 bar | cs_line="max_working_pressure: 16 bar" cs_val=16 cs_unit=bar | flag=Y')).toEqual({
      id: 'S-02',
      pairs: [['key', 'max_working_pressure'], ['test', 'ge'], ['req', '10 bar'], ['cs_line', 'max_working_pressure: 16 bar'], ['cs_val', '16'], ['cs_unit', 'bar'], ['flag', 'Y']],
    })
    expect(checkLine('- `X-1 date=2026-01-10 trade=roofing`')?.id).toBe('X-1')
  })
  it('is not a check line: prose, a rule line, a single pair, a line without an id', () => {
    for (const l of ['The rule system = SYN-HOOD excludes', 'rules:1: system = SYN-HOOD -> exclude (x)', 'S-01 verdict=ok', 'key=a test=b', 'S-01, deviation, flag N']) expect(checkLine(l), l).toBeNull()
  })
})

describe('parseDocument on the cut-sheet result', () => {
  const blocks = parseDocument(CUT_SHEET)
  const tables = blocks.filter((b) => b.kind === 'table') as Extract<(typeof blocks)[number], { kind: 'table' }>[]
  it('both sections are tables; the open items and the closing line stay text', () => {
    expect(tables.map((t) => [t.title, t.header.length, t.rows.length])).toEqual([
      ['Requirement checks', 10, 3],
      ['Requirement rows', 7, 2],
    ])
    expect(tables[0].header).toEqual(['id', 'key', 'test', 'req', 'cs_line', 'cs_val', 'cs_unit', 'unit_same', 'flag', 'verdict'])
    expect(tables[0].rows[2]).toEqual(['S-06', 'fire_class', 'eq', 'SYN-FR-1 -', 'NONE', 'NONE', '-', '-', '-', 'not-stated'])
    expect(blocks.filter((b) => b.kind === 'lines')).toHaveLength(2)
  })
  it('the verdict columns get chips: compliant green, deviation red, not-stated amber', () => {
    expect(toneColumns(tables[0].rows, 10)[9]).toBe(true)
    expect(['compliant', 'deviation', 'not-stated'].map(cellTone)).toEqual(['good', 'bad', 'warn'])
  })
  it('a lone line with bars, or rows of another width, is not a table', () => {
    expect(parseDocument('Totals: A | B\n').some((b) => b.kind === 'table')).toBe(false)
    const mixed = parseDocument('a | b\nc | d\ne | f | g\n').filter((b) => b.kind === 'table')
    expect(mixed).toHaveLength(1)
  })
})

describe('every agent', () => {
  it("the check lines and bare tables in each skill's own examples read as tables", () => {
    const dir = join(process.cwd(), 'data/tryitout-prompts')
    for (const slug of readdirSync(dir)) {
      const skill = readFileSync(join(dir, slug, 'SKILL.md'), 'utf8')
      const checks = [...skill.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]).filter((t) => checkLine(t))
      if (checks.length >= 2) {
        const t = parseDocument(checks.join('\n')).filter((b) => b.kind === 'table')
        expect(t, slug).toHaveLength(1)
      }
    }
  })
})
