// The saved-example shortcut: the agent's example, unchanged, is answered from its saved result (no model call).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { normalised, savedExampleFor, shortcutEnabled } from './savedExample'

const DIR = join(process.cwd(), 'data/tryitout-prompts')
const example = (slug: string) => {
  const y = parseYaml(readFileSync(join(DIR, slug, 'example.yaml'), 'utf8'))
  return { task: y.task as string, file: y.file ? readFileSync(join(DIR, slug, y.file), 'utf8') : null, result: y.result ? readFileSync(join(DIR, slug, y.result), 'utf8') : null }
}

describe('savedExampleFor', () => {
  const ifc = example('ifc-ebom-compiler')
  it('the unchanged example: the saved result', async () => {
    expect(await savedExampleFor('ifc-ebom-compiler', ifc.task, ifc.file)).toMatchObject({ text: ifc.result })
  })
  it('line endings, trailing spaces and blank lines at the ends do not count as a change', async () => {
    const crlf = `\n${ifc.file!.replace(/\n/g, '  \r\n')}\n\n`
    expect(await savedExampleFor('ifc-ebom-compiler', `${ifc.task}  \n`, crlf)).not.toBeNull()
  })
  it('any other change, a missing or extra file, or an agent without a saved result: null', async () => {
    expect(await savedExampleFor('ifc-ebom-compiler', `${ifc.task} please`, ifc.file)).toBeNull()
    expect(await savedExampleFor('ifc-ebom-compiler', ifc.task, ifc.file!.replace('E-01,', 'E-1,'))).toBeNull()
    expect(await savedExampleFor('ifc-ebom-compiler', ifc.task, null)).toBeNull()
    const punch = example('punch-list-closure-check')
    expect(punch.result).toBeNull()
    expect(await savedExampleFor('punch-list-closure-check', punch.task, punch.file)).toBeNull()
    expect(await savedExampleFor('no-such-agent', 'x', null)).toBeNull()
  })
  it('the rule agent: its notes are the task, so changing one note runs the model', async () => {
    const r = example('scope-rule-drafter')
    expect(await savedExampleFor('scope-rule-drafter', r.task, r.file)).not.toBeNull()
    expect(await savedExampleFor('scope-rule-drafter', r.task.replace('Sprinkler', 'Sprinkler main'), r.file)).toBeNull()
  })
  it('every agent with a saved result answers its own unchanged example', async () => {
    const { readdirSync } = await import('node:fs')
    let n = 0
    for (const slug of readdirSync(DIR)) {
      const ex = (() => {
        try {
          return example(slug)
        } catch {
          return null
        }
      })()
      if (!ex?.result) continue
      n++
      expect((await savedExampleFor(slug, ex.task, ex.file))?.text, slug).toBe(ex.result)
    }
    expect(n).toBeGreaterThanOrEqual(9)
  })
})

describe('switches', () => {
  it('normalised', () => {
    expect(normalised('\r\n a \r\nb  \n\n')).toBe('a\nb')
  })
  it('on by default; TRYITOUT_EXAMPLE_SHORTCUT=off turns it off', () => {
    expect(shortcutEnabled({})).toBe(true)
    for (const v of ['off', 'OFF', '0', 'false', 'no']) expect(shortcutEnabled({ TRYITOUT_EXAMPLE_SHORTCUT: v })).toBe(false)
    expect(shortcutEnabled({ TRYITOUT_EXAMPLE_SHORTCUT: 'on' })).toBe(true)
  })
})
