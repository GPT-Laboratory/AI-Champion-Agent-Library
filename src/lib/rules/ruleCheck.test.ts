import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { describe, expect, it } from 'vitest'
import { LOOKUP_HEADING, checkRuleResult, dryRunSummary, exclusionWordingOf, hasExclusionWording, namedValues, namesValue, parseRuleData, parseRuleInput, parseRuleResult, prepareRuleUpload, ruleLines, runCli } from './ruleCheck'

const DIR = join(process.cwd(), 'data/tryitout-prompts/scope-rule-drafter')
const SAMPLE = readFileSync(join(DIR, 'sample-element-facts.txt'), 'utf8')
const KEY = readFileSync(join(DIR, 'example-result.md'), 'utf8')
const TASK = (parseYaml(readFileSync(join(DIR, 'example.yaml'), 'utf8')) as { task: string }).task
const problems = (result: string, input = SAMPLE, task = TASK) => checkRuleResult(input, result, task).problems

describe('ruleLines', () => {
  it('one rule per non-empty line; bullets, S-numbers, # lines and a lead-in ending with ":" are dropped', () => {
    expect(ruleLines('Rules for this job:\n- Exclude all sprinkler elements.\n\n  2) Round ducts are not part of this contract.\n# note\nS-9: Kitchen ducts are excluded.')).toEqual([
      { id: 'S-1', text: 'Exclude all sprinkler elements.' },
      { id: 'S-2', text: 'Round ducts are not part of this contract.' },
      { id: 'S-3', text: 'Kitchen ducts are excluded.' },
    ])
  })
})

describe('parseRuleInput', () => {
  it('rules from the task box; data from the upload; ids of the upload\'s own rules', () => {
    const i = parseRuleInput(`${SAMPLE}\n## RULES\nrules:1: system = X -> exclude (r)\n`, TASK)
    expect(i.sentences.map((s) => s.id)).toEqual(['S-1', 'S-2', 'S-3', 'S-4', 'S-5', 'S-6'])
    expect(i.sentences[0].text).toBe('Sprinkler piping is delivered by the sprinkler contractor.')
    expect(i.elements).toHaveLength(11)
    expect(i.existingIds).toEqual(['rules:1'])
  })

  it('a ## RULE TEXT section of the upload supplies the rules instead (not advertised, still read)', () => {
    const i = parseRuleInput(`## RULE TEXT\nS-1: Exclude all sprinkler elements.\n${SAMPLE}`, 'ignored when the upload has RULE TEXT')
    expect(i.sentences).toEqual([{ id: 'S-1', text: 'Exclude all sprinkler elements.' }])
    // With no upload, the task is the data; then the rules must be in its RULE TEXT section.
    expect(parseRuleInput(`## RULE TEXT\nExclude all sprinkler elements.\n${SAMPLE}`).sentences).toHaveLength(1)
  })

  it('no rules, no ELEMENTS or a ragged row are reported as unreadable (code 2)', () => {
    expect(checkRuleResult(SAMPLE, KEY).out).toBe('error: no rules: type them in the task box, one per line, and attach the element facts as the file')
    expect(checkRuleResult(SAMPLE, KEY, SAMPLE).code).toBe(2) // the task is the data, so it cannot be the rules
    expect(checkRuleResult(SAMPLE, KEY, 'Rules:\n\n').out).toBe('error: no rules: the task box has no rule line')
    expect(checkRuleResult('just text', KEY, TASK).out).toBe('error: no "## ELEMENTS" section with a header in the attached data')
    expect(checkRuleResult(SAMPLE.replace('E-02,IfcDuctSegment', 'E-02,x,IfcDuctSegment'), KEY, TASK).out).toMatch(/ELEMENTS row 2 has 11 cells, expected 10/)
  })
})

describe('checkRuleResult', () => {
  it('the answer key is valid; the dry run uses the class step matching', () => {
    const r = checkRuleResult(SAMPLE, KEY, TASK)
    expect(r.problems).toEqual([])
    expect(r.code).toBe(0)
    expect(r.dryRun).toEqual([
      { rule: 'text:1', field: 'system', value: 'SYN-SPRINKLER', excludes: ['E-06'] },
      { rule: 'text:2', field: 'type_name', value: 'Temporary duct', excludes: ['E-05'] },
    ])
    expect(dryRunSummary(r.dryRun)).toBe('2 rules, all valid: text:1 excludes E-06; text:2 excludes E-05')
    expect(r.out).toContain('| text:1 | system | SYN-SPRINKLER | E-06 |')
  })

  it('your own two lines: both become rules, and the dry run shows what they remove', () => {
    const task = 'Exclude all sprinkler elements.\nRound ducts are not part of this contract.'
    const result = [
      '## RULES',
      'text:1: system = SYN-SPRINKLER -> exclude (S-1: Exclude all sprinkler elements.)',
      'text:2: type_name = Round duct -> exclude (S-2: Round ducts are not part of this contract.)',
      '## Sentence mapping',
      '| sentence | outcome | rule | field | value | reason |',
      '|---|---|---|---|---|---|',
      '| S-1 | rule | text:1 | system | SYN-SPRINKLER | - |',
      '| S-2 | rule | text:2 | type_name | Round duct | - |',
      '## Sentences not turned into a rule',
      'none',
    ].join('\n')
    const r = checkRuleResult(SAMPLE, result, task)
    expect(r.problems).toEqual([])
    expect(dryRunSummary(r.dryRun)).toBe('2 rules, all valid: text:1 excludes E-06; text:2 excludes E-01, E-02, E-09')
  })

  it('a shortened value matches nothing; an invented field is not a column', () => {
    expect(problems(KEY.split('SYN-SPRINKLER').join('SPRINKLER'))).toContain('text:1: no element has system = "SPRINKLER" (the rule matches nothing)')
    expect(problems(KEY.replace('text:1: system', 'text:1: contractor').replace('| system |', '| contractor |'))).toContain('text:1: field "contractor" is not an ELEMENTS column')
  })

  it('grammar, ids, reasons, the mapping and the unturned list are checked', () => {
    expect(problems(KEY.replace('-> exclude (S-1', '-> drop (S-1'))[0]).toMatch(/^rule line 1 is not "<id>: <field> = <value> -> exclude \(<reason>\)"/)
    expect(problems(KEY.replace('text:1: system', 'rules:1: system'))).toContain('rule line 1: id is "rules:1", expected "text:1" (numbered in order)')
    expect(problems(KEY.replace('(S-1: Sprinkler', '(Sprinkler'))).toContain('text:1: the reason must start with the sentence id, e.g. "(S-1: ...)"')
    expect(problems(KEY.replace('| S-4 | not-a-rule | - | - | - | more-than-one-condition |\n', ''))).toContain(
      'mapping rows are S-1, S-2, S-3, S-5, S-6; expected one per sentence in input order: S-1, S-2, S-3, S-4, S-5, S-6',
    )
    expect(problems(KEY.replace('| S-5 | not-a-rule | - | - | - | not-an-exclusion |', '| S-5 | not-a-rule | - | - | - | requirement |'))).toContain(
      'S-5: reason "requirement" is not one of no-field-value, more-than-one-condition, not-about-elements, not-an-exclusion',
    )
    expect(problems(KEY.replace('| S-2 | rule | text:2 | type_name | Temporary duct | - |', '| S-2 | rule | text:2 | type_name | Round duct | - |'))).toContain(
      'S-2: field and value "type_name = Round duct" differ from text:2 ("type_name = Temporary duct")',
    )
    expect(problems(KEY.replace('S-4: Exhaust valves in the basement storage rooms are supplied by the owner.\n', ''))[0]).toMatch(/must list the not-a-rule sentences copied exactly/)
  })

  it('a rule id the upload already has is reported', () => {
    expect(problems(KEY, SAMPLE.replace('## ELEMENTS', '## RULES\ntext:1: system = X -> exclude (old)\n## ELEMENTS'))).toContain('text:1: the upload already has a rule with this id')
  })

  it('no rules at all: "none" in RULES and every sentence explained', () => {
    const result = '## RULES\nnone\n\n## Sentence mapping\n| sentence | outcome | rule | field | value | reason |\n|---|---|---|---|---|---|\n| S-1 | not-a-rule | - | - | - | not-an-exclusion |\n\n## Sentences not turned into a rule\nS-1: All ducts must be clean.\n\nDraft.'
    const r = checkRuleResult(SAMPLE, result, 'All ducts must be clean.')
    expect(r.problems).toEqual([])
    expect(dryRunSummary(r.dryRun)).toBe('no rules; every sentence is explained')
  })

  it('without a result: the rules and the values a rule may name; an unreadable result is code 2', () => {
    const r = runCli(SAMPLE, undefined, TASK)
    expect(r.code).toBe(0)
    expect(r.out).toContain('S-6: Kitchen hood ducts are delivered by the kitchen supplier.')
    expect(r.out).toContain('system: EXHAUST-2 | SYN-SPRINKLER | COLD-WATER-1')
    expect(r.out).not.toMatch(/^token:/m)
    expect(runCli(SAMPLE, 'prose only', TASK).out).toBe('error: no `## RULES` section in the result')
    expect(() => parseRuleResult('## RULES\nnone\n## Sentence mapping\nno table')).toThrow('no table found under `## Sentence mapping`')
  })
})

describe('exclusion wording and naming (the skill\'s step 1 and naming rule, checked on the notes)', () => {
  it('exclusion wordings: someone else delivers or owns it, or it is outside the contract; requirements are not', () => {
    for (const n of [
      'Sprinkler piping is delivered by the sprinkler contractor.',
      'All IfcAirTerminal elements come from a separate contractor.',
      'Everything in the shaft belongs to the shaft contractor.',
      'Temporary ducts are not part of this contract.',
      'Kitchen ducts are outside our scope.',
      'Exclude all sprinkler elements.',
    ]) expect(hasExclusionWording(n), n).toBe(true)
    for (const n of ['All round ducts must be spiral-seamed.', 'Copper pipes shall be pressure tested.', 'Note the new valve supplier.']) expect(hasExclusionWording(n), n).toBe(false)
  })

  it('a value is named only when it appears in the note itself', () => {
    expect(namesValue('Sprinkler piping is delivered by the sprinkler contractor.', 'SYN-SPRINKLER')).toBe(true)
    expect(namesValue('Temporary ducts are not part of this contract.', 'Temporary duct')).toBe(true)
    expect(namesValue('All IfcAirTerminal elements come from a separate contractor.', 'IfcAirTerminal')).toBe(true)
    expect(namesValue('Exhaust valves are supplied by the owner.', 'Exhaust valve')).toBe(true)
    expect(namesValue('Exhaust valves are supplied by the owner.', 'IfcAirTerminal')).toBe(false) // the class is not named
    expect(namesValue('Insulation of cold-water pipes is billed by the insulation contractor.', 'COLD-WATER-1')).toBe(false)
    expect(namesValue('Round ductwork is excluded.', 'Round duct')).toBe(false) // whole words only
  })

  it('the rules from the live run that went wrong are flagged; the right ones pass', () => {
    const notes = TASK
    const rules = [
      ['S-1', 'system', 'SYN-SPRINKLER'],
      ['S-2', 'type_name', 'Temporary duct'],
      ['S-3', 'system', 'SYN-SPRINKLER'],
      ['S-4', 'ifc_class', 'IfcAirTerminal'],
      ['S-5', 'type_name', 'Round duct'],
    ] as const
    const sentence = (id: string) => ruleLines(notes).find((x) => x.id === id)!.text
    const result = [
      '## RULES',
      ...rules.map(([s, f, v], i) => `text:${i + 1}: ${f} = ${v} -> exclude (${s}: ${sentence(s)})`),
      '## Sentence mapping',
      '| sentence | outcome | rule | field | value | reason |',
      '|---|---|---|---|---|---|',
      ...rules.map(([s, f, v], i) => `| ${s} | rule | text:${i + 1} | ${f} | ${v} | - |`),
      '| S-6 | not-a-rule | - | - | - | no-field-value |',
      '## Sentences not turned into a rule',
      `S-6: ${sentence('S-6')}`,
    ].join('\n')
    const p = checkRuleResult(SAMPLE, result, notes).problems
    expect(p).toContain('S-3: made the rule system = SYN-SPRINKLER, but the note names no value of the data -> expected not-a-rule (no-field-value, or not-about-elements)')
    expect(p).toContain('S-4: made the rule ifc_class = IfcAirTerminal, but the note names 2 values (type_name = Exhaust valve; loc_block = K2) -> expected not-a-rule (more-than-one-condition)')
    expect(p).toContain('S-5: made a rule, but the note has no exclusion wording -> expected not-a-rule (not-an-exclusion)')
    expect(p.filter((x) => /^S-[12]:/.test(x))).toEqual([])
  })

  it('your added note becomes a valid rule; calling a note with an exclusion wording not-an-exclusion is flagged', () => {
    const notes = 'All IfcAirTerminal elements come from a separate contractor.'
    const ok = [
      '## RULES',
      `text:1: ifc_class = IfcAirTerminal -> exclude (S-1: ${notes})`,
      '## Sentence mapping',
      '| sentence | outcome | rule | field | value | reason |',
      '|---|---|---|---|---|---|',
      '| S-1 | rule | text:1 | ifc_class | IfcAirTerminal | - |',
      '## Sentences not turned into a rule',
      'none',
    ].join('\n')
    const r = checkRuleResult(SAMPLE, ok, notes)
    expect(r.problems).toEqual([])
    expect(dryRunSummary(r.dryRun)).toBe('1 rule, all valid: text:1 excludes E-10')
    const wrong = ['## RULES', 'none', '## Sentence mapping', '| sentence | outcome | rule | field | value | reason |', '|---|---|---|---|---|---|',
      '| S-1 | not-a-rule | - | - | - | not-an-exclusion |', '## Sentences not turned into a rule', `S-1: ${notes}`].join('\n')
    expect(checkRuleResult(SAMPLE, wrong, notes).problems).toEqual(['S-1: reason not-an-exclusion, but the note has the exclusion wording "come from"'])
  })
})

describe('the value list: look up, never guess, never broaden', () => {
  const data = parseRuleData(SAMPLE)
  const named = (note: string) => namedValues(note, data).map((n) => `${n.field}=${n.value}`)

  it('the tool step lists the values per column, blocks with tab and title; rewriting it changes nothing', () => {
    const r = prepareRuleUpload(SAMPLE)!
    expect(r.text).toContain('\n## VALUES\n')
    expect(r.text).toContain('type_name: Round duct | Bend | Tee | Temporary duct | Copper pipe | Exhaust valve')
    expect(r.text).toContain('loc_block: K1 (2nd floor, Staircase B apartments) | K2 (Basement, Storage rooms) | K3 (2nd floor, Staircase B apartments) | K4')
    expect(prepareRuleUpload(r.text)!.text).toBe(r.text)
    expect(prepareRuleUpload('no data')).toBeNull()
  })

  it('named values: a block by its tab; nothing invented; two values stay two', () => {
    expect(named('Exclude all IfcDuctSegment items from Basement')).toEqual(['ifc_class=IfcDuctSegment', 'loc_block=K2'])
    expect(named('Kitchen hood items come from a separate contractor.')).toEqual([])
    expect(named('Everything on the 2nd floor is excluded.')).toEqual(['loc_block=K1', 'loc_block=K3'])
    expect(named('Everything in the basement is excluded.')).toEqual(['loc_block=K2'])
  })

  it('a rule on one of two named values is flagged; a rule on the block named by its tab passes', () => {
    const one = (note: string, field: string, value: string) => [
      '## RULES', `text:1: ${field} = ${value} -> exclude (S-1: ${note})`,
      '## Sentence mapping', '| sentence | outcome | rule | field | value | reason |', '|---|---|---|---|---|---|',
      `| S-1 | rule | text:1 | ${field} | ${value} | - |`, '## Sentences not turned into a rule', 'none',
    ].join('\n')
    const broad = 'Exclude all IfcDuctSegment items from Basement'
    expect(checkRuleResult(SAMPLE, one(broad, 'loc_block', 'K2'), broad).problems).toEqual([
      'S-1: made the rule loc_block = K2, but the note names 2 values (ifc_class = IfcDuctSegment; loc_block = K2) -> expected not-a-rule (more-than-one-condition)',
    ])
    const basement = 'Everything in the basement is excluded.'
    expect(checkRuleResult(SAMPLE, one(basement, 'loc_block', 'K2'), basement).problems).toEqual([])
  })
})

describe('the note lookup (tool step) and the live run of 30.11', () => {
  // The result of a live run: S-4 (two conditions) and S-6 (a value the data does not have) were made rules.
  const RUN = [
    '## RULES',
    'text:1: system = SYN-SPRINKLER -> exclude (S-1: Sprinkler piping is delivered by the sprinkler contractor.)',
    'text:2: type_name = Temporary duct -> exclude (S-2: Temporary ducts for site ventilation are not part of this contract.)',
    'text:3: type_name = Exhaust valve -> exclude (S-4: Exhaust valves in the basement storage rooms are supplied by the owner.)',
    'text:4: type_name = Round duct -> exclude (S-6: Kitchen hood ducts are delivered by the kitchen supplier.)',
    '',
    '## Sentence mapping',
    '| sentence | outcome | rule | field | value | reason |',
    '|---|---|---|---|---|---|',
    '| S-1 | rule | text:1 | system | SYN-SPRINKLER | - |',
    '| S-2 | rule | text:2 | type_name | Temporary duct | - |',
    '| S-3 | not-a-rule | - | - | - | not-about-elements |',
    '| S-4 | rule | text:3 | type_name | Exhaust valve | - |',
    '| S-5 | not-a-rule | - | - | - | not-an-exclusion |',
    '| S-6 | rule | text:4 | type_name | Round duct | - |',
    '',
    '## Sentences not turned into a rule',
    'S-3: Insulation of cold-water pipes is billed by the insulation contractor.',
    'S-5: All round ducts must be spiral-seamed.',
  ].join('\n')

  it('the tool step writes one lookup line per note: S-4 names two values, S-6 none', () => {
    const r = prepareRuleUpload(SAMPLE, TASK)!
    const lines = r.text.split('\n')
    const at = lines.indexOf(`## ${LOOKUP_HEADING}`)
    expect(at).toBeGreaterThan(lines.indexOf('## VALUES'))
    expect(lines.slice(at + 2, at + 8)).toEqual([
      'S-1: wording: delivered by | named: system = SYN-SPRINKLER | note: Sprinkler piping is delivered by the sprinkler contractor.',
      'S-2: wording: not part of this contract | named: type_name = Temporary duct | note: Temporary ducts for site ventilation are not part of this contract.',
      'S-3: wording: billed by | named: none | note: Insulation of cold-water pipes is billed by the insulation contractor.',
      'S-4: wording: supplied by | named: type_name = Exhaust valve; loc_block = K2 | note: Exhaust valves in the basement storage rooms are supplied by the owner.',
      'S-5: wording: none | named: type_name = Round duct | note: All round ducts must be spiral-seamed.',
      'S-6: wording: delivered by | named: none | note: Kitchen hood ducts are delivered by the kitchen supplier.',
    ])
    expect(r.note).toBe('tool step: the values a rule may name listed for the model (4 ifc_class, 6 type_name, 3 system, 5 size_mm, 4 loc_block); 6 notes looked up (5 with an exclusion wording, 3 naming exactly one value)')
    // A lookup the upload brought along is replaced, never trusted; preparing twice changes nothing.
    const forged = r.text.replace('S-6: wording: delivered by | named: none', 'S-6: wording: delivered by | named: type_name = Round duct')
    expect(prepareRuleUpload(forged, TASK)!.text).toBe(r.text)
    // Without notes there is nothing to look up: only the values.
    expect(prepareRuleUpload(SAMPLE)!.text).not.toContain(LOOKUP_HEADING)
    expect(prepareRuleUpload(SAMPLE)!.note.endsWith('; no notes to look up')).toBe(true)
  })

  it('the answer key is exactly what the lookup lines give with the step table (judgement rows aside)', () => {
    const lookups = prepareRuleUpload(SAMPLE, TASK)!.text.split('\n').filter((l) => /^S-\d+: wording:/.test(l))
    const fromTable = lookups.map((l) => {
      const [, id, wording, named] = /^(S-\d+): wording: (.*?) \| named: (.*?) \| note:/.exec(l)!
      if (wording === 'none') return `${id} not-an-exclusion`
      if (named.includes(';')) return `${id} more-than-one-condition`
      if (named === 'none') return `${id} no-field-value`
      return `${id} rule ${named}`
    })
    // S-3 is row 2 (a judgement: insulation is work on elements); every other note is decided by the lookup alone.
    expect(fromTable).toEqual(['S-1 rule system = SYN-SPRINKLER', 'S-2 rule type_name = Temporary duct', 'S-3 no-field-value', 'S-4 more-than-one-condition', 'S-5 not-an-exclusion', 'S-6 no-field-value'])
    const key = parseRuleResult(KEY).mapping.map((m) => (m.outcome === 'rule' ? `${m.sentence} rule ${m.field} = ${m.value}` : `${m.sentence} ${m.reason}`))
    expect(key).toEqual([...fromTable.slice(0, 2), 'S-3 not-about-elements', ...fromTable.slice(3)])
  })

  it('the run\'s result: exactly two findings, each saying what the tool expected, and a per-note table', () => {
    const r = checkRuleResult(SAMPLE, RUN, TASK)
    expect(r.problems).toEqual([
      'S-4: made the rule type_name = Exhaust valve, but the note names 2 values (type_name = Exhaust valve; loc_block = K2) -> expected not-a-rule (more-than-one-condition)',
      'S-6: made the rule type_name = Round duct, but the note names no value of the data -> expected not-a-rule (no-field-value, or not-about-elements)',
    ])
    expect(r.out).toContain('| S-4 | supplied by | type_name = Exhaust valve; loc_block = K2 | rule type_name = Exhaust valve |')
    expect(r.out).toContain('| S-6 | delivered by | none | rule type_name = Round duct |')
    expect(r.out).toContain('| S-3 | billed by | none | not-a-rule (not-about-elements) |')
  })

  it('no-field-value for a note that names a value is flagged; the first wording in the note is reported', () => {
    const note = 'Temporary ducts are excluded.'
    const res = ['## RULES', 'none', '## Sentence mapping', '| sentence | outcome | rule | field | value | reason |', '|---|---|---|---|---|---|',
      '| S-1 | not-a-rule | - | - | - | no-field-value |', '## Sentences not turned into a rule', `S-1: ${note}`].join('\n')
    expect(checkRuleResult(SAMPLE, res, note).problems).toEqual(['S-1: reason no-field-value, but the note names type_name = Temporary duct (no-field-value is for a note that names no value)'])
    expect(exclusionWordingOf('Ducts are excluded and supplied   by the owner')).toBe('excluded')
    expect(exclusionWordingOf('Ducts are Supplied  By the owner, excluded')).toBe('supplied by')
    expect(exclusionWordingOf('Ducts must be tested')).toBeNull()
  })
})
