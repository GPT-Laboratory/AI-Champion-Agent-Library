// @vitest-environment jsdom
// The panel says when a run is the unchanged example (answered from the saved result, no model call).
import { describe, it, expect } from 'vitest'
import { render, fireEvent } from '@testing-library/svelte'
import TryItOutPanel from './TryItOutPanel.svelte'
import type { TryItOutExample } from '$lib/tryItOutExample'

const withResult: TryItOutExample = {
  task: 'Compile the attached upload',
  file: { name: 'sample.txt', text: '## BLOCKS\n' },
  result: { label: 'Expected result. Not a model run.', text: '## E-BOM class rows\n' },
}
const note = (c: HTMLElement) => c.querySelector('[data-testid="tryitout-saved-note"]')

describe('TryItOutPanel: unchanged example note', () => {
  it('shown while task and file are the example; gone after an edit or without a saved result', async () => {
    const { container } = render(TryItOutPanel, { props: { agentId: 'ifc-ebom-compiler', example: withResult } })
    expect(note(container)?.textContent).toContain('without a model call')
    await fireEvent.input(container.querySelector('#tryitout-task')!, { target: { value: 'Compile it differently' } })
    expect(note(container)).toBeNull()
    const other = render(TryItOutPanel, { props: { agentId: 'cut-sheet-qa', example: { ...withResult, result: null } } })
    expect(note(other.container)).toBeNull()
  })
})
