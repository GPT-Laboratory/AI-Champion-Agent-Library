// The post-run check of the check-line agents on the shared engine: summary, mismatch table, feed findings.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { HELPER_CHECKS, helperCheck } from './postRunCheck'

const run = (slug: string, sampleFile: string, result: string) => {
  const dir = `data/tryitout-prompts/${slug}`
  const spec = HELPER_CHECKS.find(([s]) => s === slug)![1]
  return helperCheck(spec)({ task: 't', upload: readFileSync(`${dir}/${sampleFile}`, 'utf8'), files: { 'result.md': new TextEncoder().encode(result) } })
}
const key = (slug: string) => readFileSync(`data/tryitout-prompts/${slug}/example-result.md`, 'utf8')

describe('post-run checks on the shared engine', () => {
  it('cut-sheet-qa: the key matches, with the counts the tool made', () => {
    const r = run('cut-sheet-qa', 'sample-cutsheet-spec.txt', key('cut-sheet-qa'))
    expect(r.status).toBe('match')
    expect(r.summary).toBe('helper check: every checked line matches the cut-sheet-check helper: 2 compliant, 3 deviation, 1 not-stated; 4 for review')
  })
  it('d2-code-validation: a wrong verdict is one table row and one feed finding', () => {
    const r = run('d2-code-validation', 'sample-ventilation-requirements.txt', key('d2-code-validation').replace('| R102,supply_air,12,l/s | deviation | YES |', '| R102,supply_air,12,l/s | compliant | YES |'))
    expect(r.status).toBe('differences')
    expect(r.findings).toEqual(['Q-03: verdict is "compliant", helper says "deviation"'])
    expect(r.text).toContain('| Q-03 | Requirement rows: verdict | ✓ deviation ✗ compliant |')
  })
})
