// @vitest-environment jsdom
// The ebom-join check's mismatch table: one row per element, a differing cell shows the tool's value (green) and the
// agent's (red), built from the report the check writes.
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/svelte'
import ResultView from './ResultView.svelte'
import { verdictCell } from '$lib/resultMarkdown'
import { checkEbomResult } from '$lib/ebom/ebomCheck'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expectNoAxeViolations } from '$lib/testing/axe'

const DIR = join(process.cwd(), 'data/tryitout-prompts/ifc-ebom-compiler')
const SAMPLE = readFileSync(join(DIR, 'sample-ifc-elements.txt'), 'utf8')
const KEY = readFileSync(join(DIR, 'example-result.md'), 'utf8')

describe('verdictCell', () => {
  it('reads "✓ tool ✗ agent" and nothing else', () => {
    expect(verdictCell('✓ exclude ✗ review')).toEqual({ want: 'exclude', got: 'review' })
    expect(verdictCell('✓ SYN Round duct 250 ✗ (empty)')).toEqual({ want: 'SYN Round duct 250', got: '(empty)' })
    expect(verdictCell('exclude')).toBeNull()
    expect(verdictCell('✓ ok')).toBeNull()
  })
})

describe('ResultView with the ebom-join mismatch table', () => {
  // The agent billed E-05 (excluded by rules:2) and sent E-01 to review.
  const wrong = KEY.replace('| E-05 | IfcDuctSegment | exclude | K2 | - | - | - | rules:2 |', '| E-05 | IfcDuctSegment | bill | K2 | SYN Round duct 250 | m | 4.00 | stated |').replace(
    '| E-01 | IfcDuctSegment | bill | K1 | SYN Round duct 250 | m | 3.00 | stated |',
    '| E-01 | IfcDuctSegment | review | K1 | - | - | - | no-catalogue |',
  )
  const report = checkEbomResult(SAMPLE, wrong).out

  it('the report has one row per wrong element with both values in the differing cells', () => {
    expect(report).toContain('## Mismatches with the helper (10)')
    expect(report).toContain('10 cells differ in 2 elements')
    expect(report).toContain('| E-01 | IfcDuctSegment | ✓ bill ✗ review | K1 | ✓ SYN Round duct 250 ✗ - | ✓ m ✗ - | ✓ 3.00 ✗ - | ✓ stated ✗ no-catalogue |')
    expect(report).toContain('| E-05 | IfcDuctSegment | ✓ exclude ✗ bill | K2 | ✓ - ✗ SYN Round duct 250 | ✓ - ✗ m | ✓ - ✗ 4.00 | ✓ rules:2 ✗ stated |')
  })

  it('renders the tool value as a green chip and the agent value as a red chip; agreeing cells stay plain', async () => {
    const { container } = render(ResultView, { props: { text: report, label: 'Result file ebom-join-check.md' } })
    const row = Array.from(container.querySelectorAll('tbody tr')).find((tr) => tr.textContent?.includes('E-05'))!
    const cells = Array.from(row.querySelectorAll('td'))
    expect(cells[0].textContent?.trim()).toBe('E-05')
    expect(cells[3].textContent?.trim()).toBe('K2')
    const chips = Array.from(cells[2].querySelectorAll(':scope > span'))
    expect(chips.map((c) => c.textContent?.trim())).toEqual(['tool: exclude', 'agent: bill'])
    expect(chips[0].className).toContain('bg-green-100')
    expect(chips[1].className).toContain('bg-red-100')
    await expectNoAxeViolations(container)
  })

  it('5.18 against 5.180 is no mismatch', () => {
    expect(checkEbomResult(SAMPLE, KEY.replace('| m | 2.275 | measured:geom |', '| m | 2.2750 | measured:geom |')).code).toBe(0)
  })
})
