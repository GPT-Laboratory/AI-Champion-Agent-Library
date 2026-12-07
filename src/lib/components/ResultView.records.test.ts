// @vitest-environment jsdom
// An RFI result in the result view: the index folded into a dropdown, each draft as a Field | Value table.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/svelte'
import ResultView from './ResultView.svelte'
import { RFI_RESULT } from '$lib/testing/rfiResult'
import { expectNoAxeViolations } from '$lib/testing/axe'

describe('ResultView: RFI drafts', () => {
  it('folds the index into a closed dropdown labelled with its row count, without a separate heading', () => {
    const { container } = render(ResultView, { text: RFI_RESULT, label: 'Result file result.md' })
    const folded = screen.getByTestId('result-folded-table') as HTMLDetailsElement
    expect(folded.open).toBe(false)
    expect(folded.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Index (3 rows)')
    expect(folded.querySelector('table')?.textContent).toContain('RFI-DRAFT-02')
    expect([...container.querySelectorAll('h3')].map((h) => h.textContent)).not.toContain('Index')
  })

  it('shows each draft as a table under its heading', async () => {
    const { container } = render(ResultView, { text: RFI_RESULT, label: 'Result file result.md' })
    expect(screen.getByRole('region', { name: 'RFI-DRAFT-01, 20 rows' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'RFI-DRAFT-03, 20 rows' }).textContent).toContain('Which rating applies?')
    expect([...container.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['RFI-DRAFT-01', 'RFI-DRAFT-02', 'RFI-DRAFT-03'])
    // The labels are row headers (no Field | Value header row), the record shows at full height.
    const rec = screen.getByRole('region', { name: 'RFI-DRAFT-02, 20 rows' })
    expect(rec.querySelector('thead')).toBeNull()
    expect(rec.querySelector('th[scope="row"]')?.textContent).toBe('Source finding')
    expect(rec.className).not.toContain('max-h')
    await expectNoAxeViolations(container)
  })
})
