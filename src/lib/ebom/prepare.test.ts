import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classRows, decideElement, parseUpload } from './ebomJoin'
import { DECISIONS_HEADING, EXCLUDED_BY, REVIEW_HEADING, TOOL_COLUMNS, UNTIED_HEADING, prepareEbomUpload, toolColumns } from './prepare'

const SAMPLE = readFileSync(join(process.cwd(), 'data/tryitout-prompts/ifc-ebom-compiler/sample-ifc-elements.txt'), 'utf8')
const column = (text: string) => {
  const ls = text.split('\n')
  const i = ls.indexOf('## ELEMENTS')
  const head = ls[i + 1].split(',')
  const at = head.indexOf(EXCLUDED_BY)
  const rows = ls.slice(i + 2).filter((l) => /^E-\d+,/.test(l))
  return Object.fromEntries(rows.map((l) => [l.split(',')[0], l.split(',')[at]]))
}
const untied = (text: string) => {
  const ls = text.split('\n')
  const i = ls.indexOf(`## ${UNTIED_HEADING}`)
  return i < 0 ? null : section(text, UNTIED_HEADING)
}
/** The lines of a section up to the next heading, without `#` notes and blank lines. */
const section = (text: string, name: string) => {
  const ls = text.split('\n')
  const i = ls.indexOf(`## ${name}`)
  const end = ls.findIndex((l, j) => j > i && l.startsWith('## '))
  return ls.slice(i + 1, end < 0 ? undefined : end).filter((l) => l.trim() !== '' && !l.startsWith('#'))
}

describe('prepareEbomUpload', () => {
  it('the sample: excluded_by from the rules, the untied line in its own section, RULES unchanged', () => {
    const r = prepareEbomUpload(SAMPLE)!
    expect(column(r.text)).toMatchObject({ 'E-01': '-', 'E-05': 'rules:2', 'E-06': 'rules:1', 'E-07': '-', 'E-10': '-' })
    expect(untied(r.text)).toEqual(['rules:3: Insulation of cold-water pipes is billed by the insulation contractor'])
    expect(r.text).toContain('## RULES\nrules:1: system = SYN-SPRINKLER')
    expect(r.note).toBe(
      'tool step: excluded_by, block_known, catalogue_match and qty_source worked out for 11 elements from 2 rules (excluded: E-05 rules:2, E-06 rules:1); 1 not tied to data; 1 fact to check; class rows written for the model to copy: 3 bill, 2 exclude, 6 review',
    )
  })

  it('the hand-over from your run: every well-formed rule is applied first, whatever the later steps would say', () => {
    const rules = [
      'text:1: system = SYN-SPRINKLER -> exclude (S-1: Sprinkler piping is delivered by the sprinkler contractor.)',
      'text:2: type_name = Temporary duct -> exclude (S-2: Temporary ducts for site ventilation are not part of this contract.)',
      'text:3: system = SYN-SPRINKLER -> exclude (S-3: Insulation of cold-water pipes is billed by the insulation contractor.)',
      'text:4: ifc_class = IfcAirTerminal -> exclude (S-4: Exhaust valves in the basement storage rooms are supplied by the owner.)',
      'text:5: type_name = Round duct -> exclude (S-5: All round ducts must be spiral-seamed.)',
      'text:6: system = SYN-HOOD -> exclude (S-6: Kitchen hood ducts are delivered by the kitchen supplier.)',
    ]
    const upload = SAMPLE.replace(/## RULES\n[\s\S]*?(?=## ELEMENTS)/, `## RULES\n${rules.join('\n')}\n`)
    const r = prepareEbomUpload(upload)!
    expect(column(r.text)).toEqual({
      'E-01': 'text:5', 'E-02': 'text:5', 'E-03': '-', 'E-04': '-', 'E-05': 'text:2', 'E-06': 'text:1',
      'E-07': '-', 'E-08': '-', 'E-09': 'text:5', 'E-10': 'text:4', 'E-11': '-',
    })
    expect(untied(r.text)).toEqual(['none']) // text:3 and text:6 are well-formed: tied, they just add nothing
    // The column is the same answer as step 1 of the helper's own decision.
    const excluded = classRows(parseUpload(r.text)).filter((c) => c.outcome === 'exclude').map((c) => `${c.token} ${c.rule}`)
    expect(excluded).toEqual(['E-01 text:5', 'E-02 text:5', 'E-05 text:2', 'E-06 text:1', 'E-09 text:5', 'E-10 text:4'])
    // The model gets the finished row to copy: E-09 (no catalogue name) is excluded, not sent to review.
    expect(section(r.text, DECISIONS_HEADING)).toContain('| E-09 | IfcDuctSegment | exclude | K1 | - | - | - | text:5 |')
    expect(section(r.text, REVIEW_HEADING).join('\n')).not.toContain('E-09')
  })

  it('writes the class rows and review items exactly as the helper decides them, as the result tables', () => {
    const r = prepareEbomUpload(SAMPLE)!
    const rows = classRows(parseUpload(r.text))
    expect(section(r.text, DECISIONS_HEADING)).toEqual([
      '| token | ifc_class | outcome | block | designation | unit | qty | rule |',
      '|---|---|---|---|---|---|---|---|',
      ...rows.map((c) => `| ${[c.token, c.ifc_class, c.outcome, c.block, c.designation, c.unit, c.qty, c.rule].join(' | ')} |`),
    ])
    expect(section(r.text, REVIEW_HEADING)[0]).toBe('| where | members | kind | what |')
    expect(section(r.text, REVIEW_HEADING)).toHaveLength(2 + rows.filter((c) => c.outcome === 'review').length)
    const noReview = SAMPLE.replace(/\nE-0[4789],[^\n]*|\nE-1[01],[^\n]*/g, '')
    expect(section(prepareEbomUpload(noReview)!.text, REVIEW_HEADING)).toEqual(['none'])
  })

  it('never trusts an excluded_by column or an untied section the upload brought along; running it twice changes nothing', () => {
    const r = prepareEbomUpload(SAMPLE)!
    const forged = r.text
      .replace('E-01,IfcDuctSegment,Round duct,EXHAUST-2,250,straight,3.00,3.004,agree,K1,-,Y,SYN Round duct 250,stated', 'E-01,IfcDuctSegment,Round duct,EXHAUST-2,250,straight,3.00,3.004,agree,K1,rules:9,N,none,zero')
      .replace(`## ${UNTIED_HEADING}\n`, `## ${UNTIED_HEADING}\nrules:8: fake\n`)
      .replace('| E-05 | IfcDuctSegment | exclude | K2 | - | - | - | rules:2 |', '| E-05 | IfcDuctSegment | bill | K2 | SYN Round duct 250 | m | 4.00 | stated |')
    expect(forged).not.toBe(r.text)
    expect(prepareEbomUpload(forged)!.text).toBe(r.text)
    expect(prepareEbomUpload(r.text)!.text).toBe(r.text)
  })

  it('an upload the helper cannot read is left alone', () => {
    expect(prepareEbomUpload('just some text')).toBeNull()
    expect(prepareEbomUpload(SAMPLE.replace('## BLOCKS', '## NOTHING'))).toBeNull()
  })
})

describe('the four tool columns', () => {
  /** The SKILL.md table: read the columns top to bottom, the first row that fits decides. */
  function fromColumns(c: Record<string, string>): string {
    if (c.excluded_by !== '-') return `exclude ${c.excluded_by}`
    if (c.block_known === 'N') return 'review loc-review'
    if (c.catalogue_match === 'none') return 'review no-catalogue'
    if (c.catalogue_match === 'several') return 'review multi-catalogue'
    return { count: 'bill count', zero: 'review zero-qty', stated: 'bill stated', geom: 'bill measured:geom', unsettled: 'review length-unsettled' }[c.qty_source]!
  }

  it('read with the skill\'s table, they give exactly the helper\'s decision for every element', () => {
    const uploads = [
      SAMPLE,
      SAMPLE.replace('## RULES\n', '## RULES\ntext:5: type_name = Round duct -> exclude (S-6: x)\ntext:3: type_name = Exhaust valve -> exclude (S-4: y)\n'),
      readFileSync(join(process.cwd(), 'data/tryitout-prompts/scope-rule-drafter/sample-element-facts.txt'), 'utf8'),
    ]
    for (const t of uploads) {
      const u = parseUpload(t)
      for (const e of u.elements) {
        const d = decideElement(e, u)
        expect(fromColumns(toolColumns(e, u)), e.token).toBe(`${d.outcome} ${d.rule}`)
      }
    }
  })

  it('the columns are appended in a fixed order', () => {
    const header = prepareEbomUpload(SAMPLE)!.text.split('\n').find((l) => l.startsWith('token,'))!
    expect(header.endsWith(TOOL_COLUMNS.join(','))).toBe(true)
  })
})
