// @vitest-environment jsdom
// The "Download empty template" link beside the attached example input (src/lib/inputTemplate.ts,
// docs/tryitout-example.md). A new file, so the existing TryItOutPanel tests stay unmodified.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent } from '@testing-library/svelte'
import TryItOutPanel from './TryItOutPanel.svelte'
import { installFakeJobApi, type InstalledFakeJobApi } from '$lib/testing/fakeJobApi'
import { inputTemplate } from '$lib/inputTemplate'

vi.mock('$app/navigation', () => ({
  replaceState: (url: string | URL) => {
    const target = url instanceof URL ? url : new URL(url, window.location.origin)
    window.history.replaceState({}, '', target)
  },
}))

let api: InstalledFakeJobApi | undefined

beforeEach(() => {
  api = installFakeJobApi()
})

afterEach(() => {
  api?.uninstall()
  api = undefined
  window.history.replaceState({}, '', '/')
})

const example = {
  task: 'Compare the quotes',
  file: { name: 'sample-quotes.txt', text: '# SYNTHETIC SAMPLE\n## RFQ\nrfq_line,qty\nR-01,120\n## QUOTE A\nsupplier: A\nrfq_line,unit_price\nR-01,9.80\n' },
  result: null,
}

function link(container: HTMLElement): HTMLAnchorElement | null {
  return container.querySelector('[data-testid=tryitout-input-template]')
}

describe('TryItOutPanel input template', () => {
  it('offers the empty template beside the attached example file', () => {
    const { container } = render(TryItOutPanel, { props: { agentId: 'quote-comparison', example } })
    const a = link(container)!
    expect(a.textContent?.trim()).toBe('Download empty template')
    expect(a.getAttribute('download')).toBe('quote-comparison-input-template.txt')
    const line = a.closest('p')!
    expect(line.textContent).toContain('Attached: sample-quotes.txt (example input)')
    expect(line.textContent).toContain('Remove')

    const href = a.getAttribute('href')!
    expect(href.startsWith('data:text/plain;charset=utf-8,')).toBe(true)
    const text = decodeURIComponent(href.slice(href.indexOf(',') + 1))
    expect(text).toBe(inputTemplate(example.file.text))
    expect(text).toContain('## QUOTE A\nsupplier: \nrfq_line,unit_price\n')
    expect(text).not.toContain('R-01')
  })

  it('stays after the example file is removed', async () => {
    const { container } = render(TryItOutPanel, { props: { agentId: 'quote-comparison', example } })
    const remove = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Remove')!
    await fireEvent.click(remove)
    expect(container.textContent).not.toContain('Attached: sample-quotes.txt')
    expect(link(container)).not.toBeNull()
  })

  it('without an example file there is no template link', () => {
    const { container } = render(TryItOutPanel, { props: { agentId: 'demo', example: { ...example, file: null } } })
    expect(link(container)).toBeNull()
    const { container: none } = render(TryItOutPanel, { props: { agentId: 'demo' } })
    expect(link(none)).toBeNull()
  })
})
