// @vitest-environment jsdom
// The pipelines link sits in the filter bar, right after Status, in the same shape as the filters.
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/svelte'
import FilterBar from './FilterBar.svelte'

const props = (extra: Record<string, unknown> = {}) => ({
  categories: ['design'],
  llms: ['gpt-4.1-mini'],
  maturityStatuses: ['draft'],
  selectedCategory: '',
  selectedLlm: '',
  selectedMaturity: '',
  onCategoryChange: vi.fn(),
  onLlmChange: vi.fn(),
  onMaturityChange: vi.fn(),
  onClear: vi.fn(),
  ...extra,
})

describe('FilterBar pipelines link', () => {
  it('comes right after the Status filter, links to the list, and has the filters\' height and border', () => {
    const { container, getByTestId } = render(FilterBar, props({ pipelinesHref: '/pipelines' }))
    const link = getByTestId('filter-pipelines') as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('/pipelines')
    expect(link.textContent).toContain('Agent pipelines')
    const groups = Array.from(container.querySelectorAll('[role="group"] > div'))
    const status = groups.findIndex((g) => g.querySelector('#filter-maturity'))
    expect(groups[status + 1].contains(link)).toBe(true)
    const select = container.querySelector('#filter-maturity')!
    for (const c of ['min-h-[44px]', 'rounded', 'border', 'border-gray-500', 'bg-white', 'px-3', 'py-2', 'text-sm']) {
      expect(select.classList.contains(c), c).toBe(true)
      expect(link.classList.contains(c), c).toBe(true)
    }
  })

  it('is absent without pipelinesHref', () => {
    const { queryByTestId } = render(FilterBar, props())
    expect(queryByTestId('filter-pipelines')).toBeNull()
  })
})
