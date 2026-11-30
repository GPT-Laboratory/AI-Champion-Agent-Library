import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MBOM_COLS, PER_LINE_COLS, STAGE_COLS, STAGES_TEXT, TOOL_DECISIONS, TOOL_STAGES, checkSourcingResult, issueTable, matchLines, parseSourcingInput, prepareSourcingUpload, referenceResult, runCli, sourcingSummary } from './mbomCheck'
import { sourcingInput } from '$lib/pipeline/rulesToMbom'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const DIR = 'data/tryitout-prompts/product-sourcing-mbom'
const SAMPLE = read(`${DIR}/sample-ebom-catalog.txt`)
const KEY = read(`${DIR}/example-result.md`)
const SKILL = read(`${DIR}/SKILL.md`)
const problems = (result: string) => checkSourcingResult(SAMPLE, result).problems

describe('the skill\'s equality rules on the sample', () => {
  it('statuses, units, near misses and review, as the skill\'s own examples say', () => {
    const r = matchLines(parseSourcingInput(SAMPLE))
    expect(r.map((x) => `${x.line.line_id} ${x.status} ${x.review ? 'YES' : 'NO'}`)).toEqual([
      'BL-01 matched NO',
      'BL-02 ambiguous YES',
      'BL-03 no-match YES',
      'BL-04 no-match YES',
      'BL-05 matched YES',
      'BL-06 matched YES',
    ])
    expect(r[4].note).toBe('unit E-BOM pcs vs sales_unit pack10')
    expect(r[5].note).toBe('underspecified')
    // The skill's output headers are the helper's columns, and the stages sentence is the helper's.
    const header = (cols: readonly string[]) => `| ${cols.join(' | ')} |\n|${cols.map(() => '---').join('|')}|`
    for (const cols of [STAGE_COLS, PER_LINE_COLS, MBOM_COLS]) expect(SKILL).toContain(header(cols))
    expect(referenceResult(parseSourcingInput(SAMPLE))).toContain(STAGES_TEXT)
  })

  it('the saved example result is the helper\'s reference and passes its check', () => {
    expect(KEY.trimEnd()).toBe(runCli(SAMPLE).out.trimEnd())
    expect(checkSourcingResult(SAMPLE, KEY).problems).toEqual([])
    expect(sourcingSummary(checkSourcingResult(SAMPLE, KEY).results)).toBe(
      'every checked cell matches the sourcing-match helper: 3 matched, 1 ambiguous, 2 no-match; 5 for review',
    )
  })
})

describe('checking a result', () => {
  it('a wrong status, a chosen candidate, a missing M-BOM row and a dropped open item are found', () => {
    expect(problems(KEY.replace('| BL-02 | Radiator valve | 20 | pcs | CP-02,CP-03 | ambiguous |', '| BL-02 | Radiator valve | 20 | pcs | CP-02 | matched |'))).toEqual(
      expect.arrayContaining(['BL-02: candidates is "CP-02", helper says "CP-02,CP-03"', 'BL-02: status is "matched", helper says "ambiguous"']),
    )
    expect(problems(KEY.replace('| BL-05 | CP-04 | SynSupplier B | 100 | pcs | pack10 |\n', ''))).toEqual([
      'BL-05 is missing from the M-BOM draft: it is matched to CP-04',
    ])
    expect(problems(KEY.replace('BL-04, no-match, no catalog row of this class\n', ''))).toEqual([
      'BL-04 is missing from the open items: it needs review because the catalog has no row of class SYN-EC109',
    ])
    expect(problems(KEY.replace('| BL-01 | CP-01 | SynSupplier A | 120 | m | m |', '| BL-01 | CP-01 | SynSupplier B | 120 | m | m |'))).toEqual([
      'BL-01 (M-BOM): supplier is "SynSupplier B", helper says "SynSupplier A"',
    ])
  })

  it('each wrong line of a list is named with the reason; the order only when the lines are right', () => {
    // The live-run case: a matched line sold in other units left out of the open items.
    expect(problems(KEY.replace('BL-05, matched, unit E-BOM pcs vs sales_unit pack10\n', ''))).toEqual([
      'BL-05 is missing from the open items: it needs review because it is matched to CP-04, but its unit pcs differs from the sales unit pack10 of CP-04',
    ])
    expect(problems(KEY.replace('BL-06, matched, underspecified\n', 'BL-06, matched, underspecified\nBL-01, matched, -\n'))).toEqual([
      'BL-01 should not be in the open items: it is matched to CP-01 with the same unit, a size and a material, so it needs no review',
    ])
    expect(problems(KEY.replace('| BL-01 | CP-01 | SynSupplier A | 120 | m | m |', '| BL-01 | CP-01 | SynSupplier A | 120 | m | m |\n| BL-02 | CP-02 | SynSupplier A | 20 | pcs | pcs |'))).toEqual([
      'BL-02 should not be in the M-BOM draft: it is ambiguous (CP-02, CP-03); only matched lines are drafted, the engineer decides the others',
    ])
    const swapped = KEY.replace('BL-02, ambiguous, candidates CP-02,CP-03\nBL-03, no-match, near miss CP-05\n', 'BL-03, no-match, near miss CP-05\nBL-02, ambiguous, candidates CP-02,CP-03\n')
    expect(problems(swapped)).toEqual(['the open items: the lines are not in E-BOM order (expected BL-02, BL-03, BL-04, BL-05, BL-06)'])
    expect(problems(KEY.replace('| BL-06 | Circulation pump | 2 | pcs | CP-06 | matched | Y | - | YES |', '| BL-06 | Circulation pump | 2 | pcs | CP-06 | matched | Y | - | NO |'))).toEqual([
      'BL-06: review is "NO", helper says "YES" (it is matched to CP-06, but it gives no size (underspecified))',
    ])
  })

  it('the issues as a table: one row per mismatch, the tool value and the agent value', () => {
    const r = checkSourcingResult(SAMPLE, KEY.replace('BL-05, matched, unit E-BOM pcs vs sales_unit pack10\n', '').replace('| BL-01 | CP-01 | SynSupplier A |', '| BL-01 | CP-01 | SynSupplier B |'))
    expect(issueTable(r)!.split('\n')).toEqual([
      '| line_id | where | tool ✓ / agent ✗ |',
      '|---|---|---|',
      '| BL-01 | M-BOM draft: supplier | ✓ SynSupplier A ✗ SynSupplier B |',
      '| BL-05 | Open items | ✓ listed: it is matched to CP-04, but its unit pcs differs from the sales unit pack10 of CP-04 ✗ not listed |',
    ])
    expect(issueTable(checkSourcingResult(SAMPLE, KEY))).toBeNull()
  })

  it('id lists may be written with commas, spaces or "none"; the note and the reasons are free text', () => {
    const relaxed = KEY.replace('| CP-02,CP-03 |', '| CP-02, CP-03 |').replace('| underspecified |\n| BL-04', '| (underspecified) |\n| BL-04')
    expect(problems(relaxed)).toEqual([])
  })

  it('an unreadable input is code 2; a result without the sections gets one finding per missing section', () => {
    expect(runCli('no sections', KEY).code).toBe(2)
    expect(checkSourcingResult(SAMPLE, 'prose').problems).toEqual([
      'no `## Matching stages` section',
      'no `## Per-line rows` section',
      'no `## M-BOM draft` section',
      'no `## Open items for the engineer` section',
    ])
  })

  it('an M-BOM draft that is not a table is one finding; the other sections are still checked (the pipeline run)', () => {
    const csvDraft = KEY.replace(
      /## M-BOM draft\n[\s\S]*?\n\n/,
      '## M-BOM draft\nline_id,product_id,supplier,qty,unit,sales_unit\nBL-01,CP-01,SynSupplier A,120,m,m\n\n',
    )
    const r = checkSourcingResult(SAMPLE, csvDraft)
    expect(r.code).toBe(1)
    expect(r.problems).toEqual(['M-BOM draft: no table under `## M-BOM draft` (write a markdown table with the header | line_id | product_id | supplier | qty | unit | sales_unit |, or none)'])
    // A table without the outer pipes is read as a table.
    const bare = KEY.replace(/^\| (BL-0\d \| CP-0\d .*) \|$/gm, '$1').replace('| line_id | product_id | supplier | qty | unit | sales_unit |', 'line_id | product_id | supplier | qty | unit | sales_unit')
    expect(bare).not.toBe(KEY)
    expect(checkSourcingResult(SAMPLE, bare).problems).toEqual([])
  })

  it('the matching stages are checked per stage; notes in parentheses are free text', () => {
    expect(problems(KEY.replace('| BL-02 | Radiator valve | CP-02, CP-03 | CP-02, CP-03 | CP-02, CP-03 | ambiguous: CP-02, CP-03 |', '| BL-02 | Radiator valve | CP-02, CP-03 | CP-02 | CP-02 | matched: CP-02 |'))).toEqual([
      'BL-02 (Matching stages): + same size is "CP-02", helper says "CP-02, CP-03"',
      'BL-02 (Matching stages): + same material is "CP-02", helper says "CP-02, CP-03"',
      'BL-02 (Matching stages): status is "matched: CP-02", helper says "ambiguous: CP-02, CP-03"',
    ])
    expect(problems(KEY.replace('none (steel wanted)', 'none').replace('CP-06 (any size)', 'CP-06'))).toEqual([])
  })
})

describe('in the pipeline', () => {
  it('the E-BOM lines handed over by the pipeline: one clean match, one unit mismatch, one ambiguous line', () => {
    const h = sourcingInput(
      read('data/tryitout-prompts/ifc-ebom-compiler/sample-ifc-elements.txt'),
      read('data/tryitout-prompts/ifc-ebom-compiler/example-result.md'),
      read('data/pipelines/rules-to-mbom/designation-mapping.csv'),
      read('data/pipelines/rules-to-mbom/catalog-excerpt.csv'),
    )
    const r = matchLines(parseSourcingInput(h.text))
    expect(r.map((x) => `${x.line.line_id} ${x.status} ${x.unitSame} ${x.review ? 'YES' : 'NO'}`)).toEqual([
      'EB-01 matched false YES',
      'EB-02 matched true NO',
      'EB-03 ambiguous null YES',
    ])
    expect(r[2].note).toBe('stock=N for SP-03')
  })
})

describe('the tool step before the run', () => {
  /** The table rows under `## <h>` (header and separator included). */
  const section = (t: string, h: string) => {
    const ls = t.split('\n')
    const i = ls.indexOf(`## ${h}`)
    const end = ls.findIndex((l, j) => j > i && l.startsWith('## '))
    return ls.slice(i + 1, end < 0 ? undefined : end).filter((l) => l.startsWith('|'))
  }

  it('writes the stages and the per-line decisions; the result copies them; given sections are replaced', () => {
    const p = prepareSourcingUpload(SAMPLE)!
    expect(p.note).toBe('tool step: 6 E-BOM lines matched against 6 catalog rows (3 matched, 1 ambiguous, 2 no-match)')
    // The key's two tables are exactly the tool's: the model only copies.
    expect(section(p.text, TOOL_STAGES)).toEqual(section(KEY, 'Matching stages'))
    expect(section(p.text, TOOL_DECISIONS)).toEqual(section(KEY, 'Per-line rows'))
    expect(p.text.startsWith(SAMPLE.trimEnd())).toBe(true)
    // Forged sections are dropped and rewritten; preparing twice changes nothing; the check reads the prepared upload.
    const forged = p.text.replace('| BL-04 | Floor drain | none (no row of class SYN-EC109) | - | - | no-match |', '| BL-04 | Floor drain | CP-01 | CP-01 | CP-01 | matched: CP-01 |')
    expect(forged).not.toBe(p.text)
    expect(prepareSourcingUpload(forged)!.text).toBe(p.text)
    expect(checkSourcingResult(p.text, KEY).problems).toEqual([])
    expect(prepareSourcingUpload('no sections')).toBeNull()
  })

  it('the pipeline hand-over: the stages show why EB-03 has two candidates', () => {
    const h = sourcingInput(
      read('data/tryitout-prompts/ifc-ebom-compiler/sample-ifc-elements.txt'),
      read('data/tryitout-prompts/ifc-ebom-compiler/example-result.md'),
      read('data/pipelines/rules-to-mbom/designation-mapping.csv'),
      read('data/pipelines/rules-to-mbom/catalog-excerpt.csv'),
    )
    expect(section(prepareSourcingUpload(h.text)!.text, TOOL_STAGES).slice(2)).toEqual([
      '| EB-01 | SYN Bend 100 in K1 | SP-04, SP-09 | SP-04 | SP-04 | matched: SP-04 |',
      '| EB-02 | SYN Round duct 250 in K1 | SP-01, SP-02, SP-03, SP-07, SP-08 | SP-01 | SP-01 | matched: SP-01 |',
      '| EB-03 | SYN Round duct 100 in K2 | SP-01, SP-02, SP-03, SP-07, SP-08 | SP-02, SP-03 | SP-02, SP-03 | ambiguous: SP-02, SP-03 |',
    ])
  })
})

describe('quantities are compared by value (one number, one form)', () => {
  it('sameCell', async () => {
    const { sameCell } = await import('./mbomCheck')
    expect(sameCell('5.18', '5.180')).toBe(true)
    expect(sameCell('6', '6.0')).toBe(true)
    expect(sameCell('06', '6')).toBe(true)
    expect(sameCell('5.18', '5.181')).toBe(false)
    expect(sameCell('-0', '0')).toBe(true)
    expect(sameCell('pcs', 'pcs')).toBe(true)
    expect(sameCell('5,18', '5.18')).toBe(false)
  })
})
