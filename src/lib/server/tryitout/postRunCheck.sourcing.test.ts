// The sourcing-match check report: the mismatches as a table by line (tool value ✓, agent value ✗) with the reason.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HELPER_CHECKS, helperCheck } from './postRunCheck'

const DIR = join(process.cwd(), 'data/tryitout-prompts/product-sourcing-mbom')
const SAMPLE = readFileSync(join(DIR, 'sample-ebom-catalog.txt'), 'utf8')
const KEY = readFileSync(join(DIR, 'example-result.md'), 'utf8')
const check = helperCheck(HELPER_CHECKS.find(([slug]) => slug === 'product-sourcing-mbom')![1])
const run = (result: string) => check({ task: 't', upload: SAMPLE, files: { 'result.md': new TextEncoder().encode(result) } })

describe('sourcing-match report', () => {
  it('a line left out of the open items: one table row with the reason, and the finding in the feed', () => {
    const r = run(KEY.replace('BL-05, matched, unit E-BOM pcs vs sales_unit pack10\n', ''))
    expect(r.status).toBe('differences')
    expect(r.findings).toEqual(['BL-05 is missing from the open items: it needs review because it is matched to CP-04, but its unit pcs differs from the sales unit pack10 of CP-04'])
    expect(r.text).toContain('## Mismatches by line')
    expect(r.text).toContain('| BL-05 | Open items | ✓ listed: it is matched to CP-04, but its unit pcs differs from the sales unit pack10 of CP-04 ✗ not listed |')
    expect(r.text).not.toContain('## Mismatches\n')
  })

  it('a missing section is listed under Other findings', () => {
    const r = run(KEY.replace(/## Open items for the engineer[\s\S]*?(?=\nDraft for)/, ''))
    expect(r.text).toContain('## Other findings\n- no `## Open items for the engineer` section')
  })

  it('a clean result has no mismatch part', () => {
    const r = run(KEY)
    expect(r.status).toBe('match')
    expect(r.text).not.toContain('Mismatches')
  })
})
