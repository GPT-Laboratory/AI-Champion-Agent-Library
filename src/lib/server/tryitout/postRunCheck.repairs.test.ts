// The ebom-join check on the messy test set: the agent's fact repairs are named in the summary and the workbook.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { RESULT_COLS, classRows, parseUpload } from '$lib/ebom/ebomJoin'
import { table } from '$lib/ebom/ebomCheck'
import { ebomJoinCheck } from './postRunCheck'

const MESSY = readFileSync(join(process.cwd(), 'data/test-sets/element-facts-with-rules-messy.txt'), 'utf8')
const rows = classRows(parseUpload(MESSY))
const result = [
  '## E-BOM class rows',
  table([...RESULT_COLS], rows.map((r) => RESULT_COLS.map((c) => r[c]))),
  '',
  '## Fact repairs',
  table(['token', 'field', 'given', 'proposed', 'reason'], [
    ['E-019', 'stated_length_m', '5190', '-', 'stated in millimetres'],
    ['E-009', 'system', 'SYN-SPRINKLR', 'SYN-SPRINKLER', 'misspelt'],
    ['E-043', 'loc_block', 'Staircase B', 'K6', 'guess'],
  ]),
  '',
].join('\n')

describe('ebomJoinCheck with fact repairs', () => {
  it('summary, findings and the workbook name the repairs', () => {
    const r = ebomJoinCheck({ task: 't', upload: MESSY, files: { 'result.md': new TextEncoder().encode(result) } })
    expect(r.summary).toBe('helper check: 1 refused fact repair (details in ebom-join-check.md); 3 fact repairs proposed, 2 accepted and applied by the tool')
    expect(r.findings).toEqual([expect.stringMatching(/^E-043: repair loc_block = K6 refused: /)])
    const xlsx = r.attachments!.find((a) => a.name === 'ebom.xlsx')!
    const workbook = strFromU8(unzipSync(xlsx.bytes)['xl/workbook.xml'])
    expect(workbook).toContain('name="Fact repairs"')
    expect(workbook).toContain('name="E-BOM after repairs"')
  })
})
