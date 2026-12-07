// The empty input template derived from an agent's example input (src/lib/inputTemplate.ts, docs/tryitout-example.md).
import { describe, it, expect } from 'vitest'
import { readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { inputTemplate, inputTemplateName, TEMPLATE_NOTE } from './inputTemplate'
import { loadTryItOutExample } from './server/tryItOutExample'

const PROMPTS = join(process.cwd(), 'data', 'tryitout-prompts')

describe('inputTemplate', () => {
  it('keeps headings and header rows, drops the data rows and the example notes', () => {
    const text = '# SYNTHETIC SAMPLE - invented\n## POINTS\nid,name,unit\nP-1,Fan,rpm\nP-2,Pump,kPa\n## ASSETS\nid | kind\nA-1 | equipment\n'
    expect(inputTemplate(text)).toBe(`${TEMPLATE_NOTE}\n## POINTS\nid,name,unit\n## ASSETS\nid | kind\n`)
  })

  it('keeps the keys of settings before a header row with empty values', () => {
    const text = 'as_of=2026-05-01\n## QUOTE A\nsupplier: SynSupplier A\nvat: included 25.5 percent\nrfq_line,unit_price\nR-01,9.80\n'
    expect(inputTemplate(text)).toBe(`${TEMPLATE_NOTE}\nas_of=\n## QUOTE A\nsupplier: \nvat: \nrfq_line,unit_price\n`)
  })

  it('keeps the first id of numbered lines with an empty text, to show their format', () => {
    const text = '## RULES\nrules:1: system = X -> exclude (r)\nrules:2: type_name = Y -> exclude\n## ELEMENTS\ntoken,ifc_class\nE-01,IfcDuctSegment\n'
    expect(inputTemplate(text)).toBe(`${TEMPLATE_NOTE}\n## RULES\nrules:1: \n## ELEMENTS\ntoken,ifc_class\n`)
  })

  it('collapses blank lines and leaves none at the start or end; CRLF input works', () => {
    const text = '# note\r\n\r\n## A\r\nx,y\r\n1,2\r\n\r\n\r\n## B\r\nz,w\r\n\r\n'
    expect(inputTemplate(text)).toBe(`${TEMPLATE_NOTE}\n## A\nx,y\n\n## B\nz,w\n`)
  })

  it('is stable: the template of a template is itself', () => {
    const t = inputTemplate('# n\nk: v\n## S\na,b\n1,2\n## R\nrules:1: r\n')
    expect(inputTemplate(t)).toBe(t)
  })

  it('names the download after the agent', () => {
    expect(inputTemplateName('quote-comparison')).toBe('quote-comparison-input-template.txt')
  })
})

describe('the shipped agents’ input templates', () => {
  const slugs = readdirSync(PROMPTS).filter((s) => existsSync(join(PROMPTS, s, 'example.yaml')))

  it('every shipped example has an input file', async () => {
    expect(slugs.length).toBeGreaterThan(20)
    for (const slug of slugs) expect((await loadTryItOutExample(slug))?.file, slug).toBeTruthy()
  })

  it.each(slugs)('%s: every section and header row of the example, none of its data', async (slug) => {
    const text = (await loadTryItOutExample(slug))!.file!.text
    const template = inputTemplate(text)
    const kept = new Set(template.split('\n'))
    const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd())

    // Every ## heading, and the first delimited line of each section (its header row), is in the template.
    let headerSeen = false
    const dataRows: string[] = []
    for (const line of lines) {
      if (/^##(?!#)/.test(line)) {
        expect(kept.has(line), `${slug}: heading ${line}`).toBe(true)
        headerSeen = false
      } else if (/^#/.test(line) || line === '') {
        continue
      } else if (headerSeen) {
        dataRows.push(line)
      } else if (/,| \| /.test(line) && !/^[A-Za-z_][A-Za-z0-9_ ]*:\s/.test(line)) {
        expect(kept.has(line), `${slug}: header row ${line}`).toBe(true)
        headerSeen = true
      }
    }
    // No data row, no example note and no setting value is left.
    for (const row of dataRows) expect(kept.has(row), `${slug}: data row ${row}`).toBe(false)
    expect(template).not.toMatch(/SYNTHETIC SAMPLE/)
    for (const line of template.split('\n')) expect(line, `${slug}: ${line}`).not.toMatch(/^[A-Za-z_][\w ]*:\s+\S|^[A-Za-z_][\w.-]*=\S/)
    expect(template.startsWith(TEMPLATE_NOTE)).toBe(true)
  })
})
