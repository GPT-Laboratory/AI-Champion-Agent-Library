// @vitest-environment jsdom
// The Customize button and the Customization Options box are hidden unless CUSTOMIZATION_UI is on (decided
// 2026-12-03: not to be implemented soon). Nothing is removed: with the flag on, both are there as before.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/svelte'
import Page from './[slug]/+page.svelte'
import { customizationUiData } from '$lib/pageFlags'

const agent = {
  slug: 'example-agent', title: 'Example Agent', summary: 'An example agent used for testing.', systemPrompt: 'You are a helpful assistant.',
  llmName: 'gpt-4o', llmTemperature: 0.7, llmMaxTokens: null, llmTopP: null, toolNames: [] as string[], requiresHumanApproval: false,
  category: null, githubUrl: null, maturityStatus: 'experimental', tags: [] as string[], specId: null, lastIngestedAt: '2026-08-18T00:00:00.000Z',
  tryItOutMode: 'none', tryItOutUrl: null, tryItOutTaskTemplate: null, customizableFields: ['llm.name'], fixedFields: ['tools'], fixedNote: null,
}
const page = (extra: Record<string, unknown> = {}) => render(Page, { props: { data: { agent, openTryOut: false, ...extra } as never } })

describe('customization UI', () => {
  it('flag off (no key): no Customize button and no Customization Options box', () => {
    const { container } = page()
    expect(screen.queryByRole('button', { name: /customize/i })).toBeNull()
    expect(container.textContent).not.toContain('Customization Options')
  })

  it('flag on: both are shown as before', () => {
    const { container } = page({ customizationUi: true })
    expect(screen.getByRole('button', { name: /customize/i })).toBeTruthy()
    expect(container.textContent).toContain('Customization Options')
  })

  it('the page data gets the key only when CUSTOMIZATION_UI is on', () => {
    expect(customizationUiData({})).toEqual({})
    expect(customizationUiData({ CUSTOMIZATION_UI: 'off' })).toEqual({})
    expect(customizationUiData({ CUSTOMIZATION_UI: '1' })).toEqual({ customizationUi: true })
    expect(customizationUiData({ CUSTOMIZATION_UI: 'on' })).toEqual({ customizationUi: true })
  })
})
