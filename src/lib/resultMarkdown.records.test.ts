// Records in a result (one RFI draft, labelled lines) as Field | Value tables, and the folded index table. The text is
// the RFI skill's own worked blocks, so the test follows the layout the model is told to write.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseDocument, type Block } from './resultMarkdown'
import { RFI_RESULT } from './testing/rfiResult'

type Table = Extract<Block, { kind: 'table' }>
const tables = (text: string) => parseDocument(text).filter((b): b is Table => b.kind === 'table')

describe('records and folded index in a result', () => {
  it('each RFI draft is a Field | Value table titled with its draft id', () => {
    const recs = tables(RFI_RESULT).filter((t) => t.header.join() === 'Field,Value')
    expect(recs.map((t) => t.title)).toEqual(['RFI-DRAFT-01', 'RFI-DRAFT-02', 'RFI-DRAFT-03'])
    expect(recs.every((t) => t.record === true)).toBe(true)
    expect(recs[0].rows).toHaveLength(20)
    expect(recs[0].rows[0]).toEqual(['Source finding', 'X-1 (clash_ids: CL-90, CL-91)'])
    expect(recs[0].rows.find((r) => r[0] === 'Subject')?.[1]).toBe('Coordination: Ilmanvaihto, Rakenne, L2 grid A/1')
    expect(recs[1].rows.find((r) => r[0] === 'Question')?.[1]).toContain('(derived)')
  })

  it('the index table is folded; the record tables are not', () => {
    const t = tables(RFI_RESULT)
    expect(t[0]).toMatchObject({ title: 'Index', fold: true, header: ['draft_id', 'source_finding', 'priority', 'assigned_to'] })
    expect(t[0].rows).toHaveLength(3)
    expect(t.slice(1).every((x) => !x.fold)).toBe(true)
  })

  it('the checklist and the closing line stay text', () => {
    const lines = parseDocument(RFI_RESULT).filter((b) => b.kind === 'lines')
    expect(JSON.stringify(lines)).toContain('Checklist: X-1, X-2, X-3')
    expect(JSON.stringify(lines)).toContain('Draft for engineer review.')
  })

  it('fewer than three labelled lines, lines keyed by a row id, and input mode stay as they were', () => {
    expect(tables('Note: one\nAlso: two')).toEqual([])
    expect(tables('## Lines needing attention\nD-02: partial\nD-03: late\nD-04: missing')).toEqual([])
    expect(parseDocument('Status: DRAFT\nPriority: HIGH\nLocation: L2', 'input').some((b) => b.kind === 'table')).toBe(false)
  })

  it('no shipped example result changes: none has a record of labelled lines', () => {
    const dir = join(process.cwd(), 'data/tryitout-prompts')
    for (const d of readdirSync(dir)) {
      const f = join(dir, d, 'example-result.md')
      if (!existsSync(f)) continue
      expect(tables(readFileSync(f, 'utf8')).filter((t) => t.header.join() === 'Field,Value'), d).toEqual([])
    }
  })
})
