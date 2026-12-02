// The shared check engine (docs/check-engine.md) on a minimal agent spec.
import { describe, expect, it } from 'vitest'
import { mismatchReport, readTable, referenceResult, runCheck, sameNumber, sameText, sectionLines, verdictSummary, type AgentSpec, type ItemRecord } from './engine'

const rec = (id: string, verdict: string, review: boolean): ItemRecord => ({
  id,
  check: [['val', id === 'A-1' ? '5' : '7'], ['verdict', verdict]],
  row: { id, verdict, review: review ? 'YES' : 'NO' },
  verdict,
  review,
  reason: `why ${id}`,
})
const RECORDS = [rec('A-1', 'ok', false), rec('A-2', 'late', true), rec('A-3', 'missing', true)]
const SPEC: AgentSpec = {
  checks: 'Checks',
  rows: 'Rows',
  open: 'Open items',
  rowCols: ['id', 'verdict', 'review'],
  formatCheck: (r) => `${r.id} ${r.check.map(([k, v]) => `${k}=${v}`).join(' | ')}`,
  closing: 'Draft.',
}
const KEY = referenceResult(SPEC, RECORDS)

describe('engine', () => {
  it('the reference result: check lines, a table, the open items and the closing line', () => {
    expect(KEY).toBe(
      '## Checks\nA-1 val=5 | verdict=ok\nA-2 val=7 | verdict=late\nA-3 val=7 | verdict=missing\n\n## Rows\n| id | verdict | review |\n|---|---|---|\n| A-1 | ok | NO |\n| A-2 | late | YES |\n| A-3 | missing | YES |\n\n## Open items\nA-2, late, why A-2\nA-3, missing, why A-3\n\nDraft.\n',
    )
    expect(runCheck(RECORDS, SPEC, KEY).code).toBe(0)
  })

  it('a dropped, a repeated and an extra line are findings of their own; order only when the lines are right', () => {
    const dropped = KEY.replace('A-2 val=7 | verdict=late\n', '')
    expect(runCheck(RECORDS, SPEC, dropped).problems).toEqual(['A-2 has no line in Checks'])
    expect(runCheck(RECORDS, SPEC, KEY.replace('| A-3 | missing | YES |', '| A-3 | missing | YES |\n| A-3 | missing | YES |\n| B-9 | ok | NO |')).problems).toEqual([
      'A-3 appears 2 times in Rows',
      'B-9 in Rows is not an item of the input',
    ])
    expect(runCheck(RECORDS, SPEC, KEY.replace('A-2, late, why A-2\nA-3, missing, why A-3', 'A-3, missing, x\nA-2, late, x')).problems).toEqual([
      'the open items: the lines are not in input order (expected A-2, A-3)',
    ])
  })

  it('numbers by value, spaces and quotes do not count; the issues make the mismatch table', () => {
    expect(runCheck(RECORDS, SPEC, KEY.replace('A-1 val=5 |', 'A-1 val=5.0 |')).code).toBe(0)
    const r = runCheck(RECORDS, SPEC, KEY.replace('| A-2 | late | YES |', '| A-2 | ok | NO |'))
    expect(mismatchReport(r)).toContain('| A-2 | Rows: verdict | ✓ late ✗ ok |')
    expect(mismatchReport(runCheck(RECORDS, SPEC, KEY))).toBeNull()
    expect(verdictSummary('x-check', RECORDS)).toBe('every checked line matches the x-check helper: 1 ok, 1 late, 1 missing; 2 for review')
  })

  it('helpers', () => {
    expect([sameNumber('5.18', '5.180'), sameNumber('5', 'five'), sameText(' "a  b" ', 'a b')]).toEqual([true, false, true])
    expect(sectionLines('## A\nx\n\n## B\ny', 'a')).toEqual(['x'])
    expect(readTable(['id | v', 'X | 1'], ['id', 'v'], 'T')).toEqual([{ id: 'X', v: '1' }])
    expect(() => readTable(['no table'], ['id'], 'T')).toThrow(/no table/)
  })
})
