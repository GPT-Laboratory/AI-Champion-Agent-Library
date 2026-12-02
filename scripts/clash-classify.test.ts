// The clash-classify tool (src/lib/clash/clashClassify.ts) against the clash-prioritization skill: the same pair
// lookup, every worked row of SKILL.md reproduced, and the answer key written by the tool.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { CLASS_COLS, CLOSING, PAIR_LOOKUP, classifyClash, differingClashes, referenceResult } from '../src/lib/clash/clashClassify'
import { parseClashCsv, type ClashRow } from '../src/lib/clash/clashPatterns'

const DIR = 'data/tryitout-prompts/clash-prioritization'
const SKILL = readFileSync(`${DIR}/SKILL.md`, 'utf8')
const SAMPLE = readFileSync(`${DIR}/sample-clash-report.txt`, 'utf8')
const KEY = readFileSync(`${DIR}/example-result.md`, 'utf8')
const ROWS = parseClashCsv(SAMPLE)
const line = (r: ClashRow) => CLASS_COLS.map((c) => classifyClash(r)[c]).join(' | ')

describe('clash-classify against the skill', () => {
  it('the pair lookup is the skill’s, line for line', () => {
    const skillPairs = SKILL.split('\n').filter((l) => /^- \S+ \+ \S+ -> /.test(l)).map((l) => l.slice(2))
    expect(skillPairs).toEqual(PAIR_LOOKUP.split('\n'))
    expect(SKILL).toContain('Any label not in the six above (either side): `ROUTE_AROUND | TO BE DECIDED BY COORDINATOR`')
  })

  it('reproduces every worked row of the skill from the report columns it copies', () => {
    const block = SKILL.split('Worked rows')[1].split('```')[1]
    const worked = block.trim().split('\n')
    expect(worked).toHaveLength(9)
    for (const w of worked) {
      const c = w.split('|').map((s) => s.trim())
      const row: ClashRow = {
        clash_id: c[0], status: c[1] === 'new' ? 'open' : c[1], clash_type: c[2], penetration_mm: c[3] === 'unknown' ? '' : c[3],
        discipline_a: c[4], discipline_b: c[5], element_a: 'a', element_b: 'b', level: 'L1', grid: 'A/1',
      }
      expect(line(row)).toBe(w)
    }
  })

  it('the skill names the columns and the closing line the tool writes', () => {
    expect(SKILL).toContain(CLASS_COLS.join(' | '))
    expect(SKILL).toContain(`End with: \`${CLOSING}\``)
  })

  it('a label outside the six is never guessed; 100 mm is not above 100', () => {
    const r = (over: Partial<ClashRow>): ClashRow => ({ ...ROWS[0], ...over })
    expect(classifyClash(r({ discipline_b: 'Kylmälaite' })).responsible_discipline).toBe('TO BE DECIDED BY COORDINATOR')
    expect(classifyClash(r({ discipline_a: 'Putkisto', discipline_b: 'Sähkö', penetration_mm: '100' })).priority).toBe('MEDIUM')
    expect(classifyClash(r({ discipline_a: 'Putkisto', discipline_b: 'Sähkö', penetration_mm: '101' })).priority).toBe('HIGH')
  })
})

describe('the answer key', () => {
  it('is the tool’s result for the sample', () => {
    expect(KEY).toBe(referenceResult(ROWS))
    expect(KEY).toContain('CL-007 | new | hard | unknown | Sähkö | Rakenne | Y | N | N | N | CRITICAL | ROUTE_AROUND | Sähkö | penetration missing')
  })

  it('differingClashes: none for the key; a slip is named; an unreadable table or a missing row is null', () => {
    expect(differingClashes(ROWS, KEY)).toEqual([])
    expect(differingClashes(ROWS, KEY.replace('| LOW | ROUTE_AROUND | Ilmanvaihto |', '| MEDIUM | ROUTE_AROUND | Ilmanvaihto |'))).toEqual(['CL-003'])
    expect(differingClashes(ROWS, KEY.replace(/\| Y \| N \| N \| N \| CRITICAL \| ROUTE_AROUND \| Sähkö \|/, '| Y | N | N | N | CRITICAL | ROUTE_AROUND | Rakenne |'))).toEqual(['CL-007'])
    expect(differingClashes(ROWS, 'no table here')).toBeNull()
    expect(differingClashes(ROWS, KEY.replace(/^CL-008.*\n/m, ''))).toBeNull()
  })
})
