// @vitest-environment jsdom
// The whole catalog card opens the agent page: the "View details" link is stretched over the card with ::after
// (jsdom has no layout, so this pins the structure; the click itself was checked in a browser). "Try out" and
// "Compare" stay above it and keep their own actions; there is still exactly one link to the agent page.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/svelte'
import AgentCard from './AgentCard.svelte'

const agent = (o: Record<string, unknown> = {}) => ({
  slug: 'demo',
  title: 'Demo Agent',
  summary: 'Does demo things.',
  category: 'ops',
  maturityStatus: 'beta',
  tags: ['a'],
  tryItOutMode: 'runnable',
  tryItOutUrl: null,
  ...o,
})

describe('AgentCard: the whole card is clickable', () => {
  it('stretches the View details link over the card', () => {
    const { container } = render(AgentCard, { agent: agent() })
    const article = container.querySelector('article')!
    expect(article.classList.contains('relative')).toBe(true)
    const details = screen.getByRole('link', { name: 'View details: Demo Agent' })
    expect(details.getAttribute('href')).toBe('/agents/demo')
    for (const c of ['after:absolute', 'after:inset-0']) expect(details.classList.contains(c)).toBe(true)
    expect(container.querySelectorAll('a[href="/agents/demo"]').length).toBe(1)
    expect(container.querySelector('a a')).toBeNull()
  })

  it('keeps Try out (runnable and external) and Compare above the card link', () => {
    for (const a of [agent(), agent({ tryItOutMode: 'external', tryItOutUrl: 'https://example.com/x' })]) {
      const { unmount } = render(AgentCard, { agent: a, compare: { checked: false, disabled: false, onchange: () => {} } })
      const tryOut = screen.getByRole('link', { name: /^Try out Demo Agent/ })
      expect(tryOut.classList.contains('relative') && tryOut.classList.contains('z-10')).toBe(true)
      const label = screen.getByRole('checkbox').closest('label')!
      expect(label.classList.contains('relative') && label.classList.contains('z-10')).toBe(true)
      unmount()
    }
  })
})
