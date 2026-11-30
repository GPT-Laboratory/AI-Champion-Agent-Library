// The larger synthetic test sets in data/test-sets/ (scripts/make-test-sets.ts) are up to date, read with every
// helper, and their keys agree with the tools: the scope-note key with the rule agent's note lookup, the rules with
// the E-BOM helper, and the whole chain with the pipeline's hand-overs.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { MESS, OUT_DIR, testSets } from './make-test-sets'
import { RESULT_COLS, classRows, parseUpload, sameCell } from '../src/lib/ebom/ebomJoin'
import { applyRepairs, checkRepair, checkRepairs, factsToCheck } from '../src/lib/ebom/repairs'
import { checkRuleResult, noteLookups, parseRuleInput } from '../src/lib/rules/ruleCheck'
import { spliceRules } from '../src/lib/rules/splice'
import { matchLines, parseSourcingInput, prepareSourcingUpload } from '../src/lib/sourcing/mbomCheck'
import { sourcingInput } from '../src/lib/pipeline/rulesToMbom'

const read = (f: string) => readFileSync(join(OUT_DIR, f), 'utf8')
const SETS = ['medium', 'large'] as const
const keyRows = (set: string) =>
  read(`scope-notes-${set}.key.csv`)
    .split('\n')
    .filter((l) => /^S-\d+,/.test(l))
    .map((l) => {
      const [note, outcome, rule, field, value, reason] = l.split(',')
      return { note, outcome, rule, field, value, reason: reason.replace(' (judgement)', ''), judged: reason.endsWith('(judgement)') }
    })
/** The E-BOM agent's result table as the helper would write it. */
const ebomResult = (upload: string) => {
  const rows = classRows(parseUpload(upload))
  return ['## E-BOM class rows', `| ${RESULT_COLS.join(' | ')} |`, `|${RESULT_COLS.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${RESULT_COLS.map((c) => r[c]).join(' | ')} |`)].join('\n')
}

describe('data/test-sets', () => {
  it('the files are exactly what the generator writes (run scripts/make-test-sets.ts after changing it)', () => {
    const sets = testSets()
    expect(readdirSync(OUT_DIR).filter((f) => f !== 'README.md').sort()).toEqual(Object.keys(sets).sort())
    for (const [name, text] of Object.entries(sets)) expect(read(name), name).toBe(text)
  })

  it('the large element facts give every E-BOM outcome; the medium ones the common ones', () => {
    const kinds = (set: string) => new Set(classRows(parseUpload(read(`element-facts-with-rules-${set}.txt`))).map((r) => `${r.outcome} ${r.outcome === 'exclude' ? '' : r.rule}`.trim()))
    expect([...kinds('large')].sort()).toEqual([
      'bill count', 'bill measured:geom', 'bill stated', 'exclude',
      'review length-unsettled', 'review loc-review', 'review multi-catalogue', 'review no-catalogue', 'review zero-qty',
    ])
    for (const k of ['bill count', 'bill stated', 'exclude', 'review multi-catalogue', 'review no-catalogue', 'review loc-review']) expect(kinds('medium')).toContain(k)
    expect(parseUpload(read('element-facts-with-rules-large.txt')).untiedRules).toHaveLength(1)
  })

  for (const set of SETS) {
    it(`${set}: the scope-note key agrees with the tool's note lookup on every row the tool decides`, () => {
      const lookups = noteLookups(parseRuleInput(read(`element-facts-${set}.txt`), read(`scope-notes-${set}.txt`)))
      const key = keyRows(set)
      expect(key.map((k) => k.note)).toEqual(lookups.map((l) => l.id))
      for (const [i, k] of key.entries()) {
        const l = lookups[i]
        const named = l.named.map((n) => `${n.field} = ${n.value}`)
        if (k.judged) expect(l.wording, k.note).not.toBeNull()
        else if (k.reason === 'not-an-exclusion') expect(l.wording, k.note).toBeNull()
        else if (k.reason === 'more-than-one-condition') expect(named.length, k.note).toBeGreaterThan(1)
        else if (k.reason === 'no-field-value') expect(named, k.note).toEqual([])
        else expect(named, k.note).toEqual([`${k.field} = ${k.value}`])
      }
    })

    it(`${set}: a result written from the key passes the rule check, and its rules are the with-rules file's`, () => {
      const facts = read(`element-facts-${set}.txt`)
      const notes = read(`scope-notes-${set}.txt`).trimEnd().split('\n')
      const key = keyRows(set)
      const rules = key.filter((k) => k.outcome === 'rule').map((k) => `${k.rule}: ${k.field} = ${k.value} -> exclude (${k.note}: ${notes[Number(k.note.slice(2)) - 1]})`)
      const notTurned = key.filter((k) => k.outcome !== 'rule').map((k) => `${k.note}: ${notes[Number(k.note.slice(2)) - 1]}`)
      const result = [
        '## RULES', ...rules, '',
        '## Sentence mapping', '| sentence | outcome | rule | field | value | reason |', '|---|---|---|---|---|---|',
        ...key.map((k) => `| ${k.note} | ${k.outcome} | ${k.rule} | ${k.field} | ${k.value} | ${k.reason} |`), '',
        '## Sentences not turned into a rule', ...notTurned,
      ].join('\n')
      expect(checkRuleResult(facts, result, notes.join('\n')).problems).toEqual([])
      // Spliced into the facts, the key's rules exclude exactly what the with-rules file's rules exclude.
      const spliced = classRows(parseUpload(spliceRules(facts, rules, 'add')))
      const given = classRows(parseUpload(read(`element-facts-with-rules-${set}.txt`)))
      expect(spliced.map((r) => `${r.token} ${r.outcome} ${r.rule.replace(/^text:/, 'rules:')}`)).toEqual(given.map((r) => `${r.token} ${r.outcome} ${r.rule}`))
    })
  }

  it('the pipeline: every billed designation of the large set has a product mapping, and the M-BOM step gets every outcome', () => {
    const upload = read('element-facts-with-rules-large.txt')
    const h = sourcingInput(upload, ebomResult(upload), readFileSync('data/pipelines/rules-to-mbom/designation-mapping.csv', 'utf8'), readFileSync('data/pipelines/rules-to-mbom/catalog-excerpt.csv', 'utf8'))
    expect(h.problems).toEqual([])
    expect(h.unmapped).toEqual([])
    const statuses = new Set(matchLines(parseSourcingInput(h.text)).map((r) => r.status))
    expect([...statuses].sort()).toEqual(['ambiguous', 'matched', 'no-match'])
    expect(h.lines.length).toBeGreaterThan(20)
  })

  it('the sourcing set alone: 30 lines, every status, and the tool step reads it', () => {
    const text = read('sourcing-lines-large.txt')
    const r = matchLines(parseSourcingInput(text))
    expect(r).toHaveLength(30)
    expect(new Set(r.map((x) => x.status))).toEqual(new Set(['matched', 'ambiguous', 'no-match']))
    expect(prepareSourcingUpload(text)!.note).toMatch(/^tool step: 30 E-BOM lines matched against 16 catalog rows/)
  })
})

describe('the messy set: fact repairs are what the E-BOM agent is for', () => {
  const sets = testSets()
  const messy = parseUpload(sets['element-facts-with-rules-messy.txt'])
  const medium = classRows(parseUpload(sets['element-facts-with-rules-medium.txt']))
  const repairs = MESS.filter((m) => m.repair !== '(none)').map((m) => ({ token: m.token, field: m.field, given: m.given, value: m.repair }))

  it('without repairs the tool alone bills 5190 m and three elements a rule excludes', () => {
    const raw = new Map(classRows(messy).map((r) => [r.token, r]))
    expect(raw.get('E-019')).toMatchObject({ outcome: 'bill', qty: '5190' })
    for (const t of ['E-009', 'E-044', 'E-045']) expect(raw.get(t)?.outcome, t).toBe('bill')
  })

  it('the tool flags every cell a lookup can tell is unreadable; type and system variants are left to the agent', () => {
    const flagged = factsToCheck(messy).map((f) => `${f.token} ${f.field}`)
    const lookup = MESS.filter((m) => !['type_name', 'system'].includes(m.field)).map((m) => `${m.token} ${m.field}`)
    expect(flagged).toEqual(expect.arrayContaining(lookup))
    expect(flagged).toContain('E-042 size_mm') // the support has no size at all
    for (const m of MESS.filter((x) => ['type_name', 'system'].includes(x.field))) expect(flagged).not.toContain(`${m.token} ${m.field}`)
  })

  it('every key repair passes the check; a nearest-looking or invented value is refused', () => {
    expect(checkRepairs(messy, repairs).filter((r) => r.problem !== null)).toEqual([])
    expect(checkRepair(messy, { token: 'E-041', field: 'size_mm', value: '300' })).toMatch(/not a size_mm the data uses/)
    expect(checkRepair(messy, { token: 'E-043', field: 'loc_block', value: 'K6' })).toMatch(/not a loc_block the data uses/)
    expect(checkRepair(messy, { token: 'E-019', field: 'stated_length_m', value: '5.19' })).toMatch(/can only be cleared/)
    expect(checkRepair(messy, { token: 'E-002', field: 'ifc_class', given: 'IfcDuctFitting', value: 'IfcDuctFitting' })).toMatch(/the cell is/)
  })

  it('after the key repairs: the outcome of the key for every row, and the medium rows back for E-001 to E-040', () => {
    const after = classRows(parseUpload(applyRepairs(sets['element-facts-with-rules-messy.txt'], repairs)))
    const byToken = new Map(after.map((r) => [r.token, r]))
    for (const m of MESS) expect(`${byToken.get(m.token)?.outcome} ${byToken.get(m.token)?.rule}`, m.token).toBe(m.after)
    for (const want of medium) {
      const got = byToken.get(want.token)!
      if (want.token === 'E-019') expect([got.outcome, got.designation, sameCell(got.qty, want.qty)]).toEqual([want.outcome, want.designation, true])
      else expect(got, want.token).toEqual(want)
    }
  })

  it('the key file lists the MESS rows', () => {
    expect(sets['element-facts-messy.repairs.csv'].split('\n').filter((l) => /^E-\d+,/.test(l))).toHaveLength(MESS.length)
  })
})
