// The hand-over of the pipeline "Clashes to RFIs", and the whole chain run with tools only.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clashFindings, findingsChanges, findingsTable, findingsView, readFindings, rfiUpload, toComplete } from './clashesToRfis'
import { FINDINGS_HEADER } from '../clash/clashPatterns'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const REPORT = read('data/tryitout-prompts/clash-prioritization/sample-clash-report.txt')
const KEY = read('data/tryitout-prompts/clash-prioritization/example-result.md')
const RFI_SAMPLE = read('data/tryitout-prompts/rfi-generation-from-findings/sample-findings.txt')

describe('clash findings', () => {
  it('the example report through the tool’s rows and the clash-patterns helper: four findings, the closed clash left out', () => {
    const f = clashFindings(REPORT, '', 'tool')
    expect(f.problems).toEqual([])
    expect(f.findings.map((x) => [x.finding_id, x.clash_ids.join(', '), x.priority, x.suggested_owner, x.open_question])).toEqual([
      ['F-01', 'CL-001, CL-002, CL-003', 'CRITICAL', 'Ilmanvaihto', 'none'],
      ['F-02', 'CL-004, CL-005', 'HIGH', 'Sähkö', 'none'],
      ['F-03', 'CL-007', 'CRITICAL', 'Sähkö', 'penetration missing for CL-007'],
      ['F-04', 'CL-008', 'MEDIUM', 'Sprinkler', 'none'],
    ])
    expect(f.groups.map((g) => g.shared_element)).toEqual(['Supply duct SD-12', 'Riser RS-3'])
    // The agent's rows give the same findings when they are the key.
    expect(clashFindings(REPORT, KEY, 'agent').findings).toEqual(f.findings)
  })

  it('the agent’s rows are read as they are, and a slip changes the findings; an unreadable table stops', () => {
    const slip = KEY.replace(/^(CL-001 \|.*\| )CRITICAL( \|.*)$/m, '$1LOW$2').replace(/^(CL-002 \|.*\| )CRITICAL( \|.*)$/m, '$1LOW$2')
    expect(clashFindings(REPORT, slip, 'agent').findings[0].priority).toBe('LOW')
    expect(clashFindings(REPORT, slip, 'tool').findings[0].priority).toBe('CRITICAL')
    expect(clashFindings(REPORT, 'nothing', 'agent').problems[0]).toMatch(/no pipe table with a clash_id column/)
    expect(clashFindings('not,a,report', KEY, 'tool').problems[0]).toMatch(/lacks column/)
  })
})

describe('the RFI input', () => {
  const table = findingsTable(clashFindings(REPORT, '', 'tool').findings)

  it('is the findings table the RFI skill reads, with a label line', () => {
    const up = rfiUpload(table)
    expect(up.problems).toEqual([])
    expect(up.text.split('\n')[0]).toMatch(/^# /)
    expect(up.text.split('\n')[1]).toBe(FINDINGS_HEADER)
    expect(up.text.split('\n')).toHaveLength(7) // label, header, 4 findings, final newline
    // The RFI agent's own sample reads with the same reader.
    expect(readFindings(RFI_SAMPLE).problems).toEqual([])
    expect(readFindings(RFI_SAMPLE).rows).toHaveLength(6)
  })

  it('names what the coordinator still has to write; a completed row has nothing to name', () => {
    expect(toComplete(readFindings(table).rows)).toEqual([
      'F-01: no question yet; the RFI agent will write a general one marked (derived)',
      'F-02: no question yet; the RFI agent will write a general one marked (derived)',
      'F-03: "penetration missing for CL-007" is a note, not a question; the RFI copies it as the question',
      'F-04: no question yet; the RFI agent will write a general one marked (derived)',
    ])
    const done = table.replace(/\| Ilmanvaihto \| none$/m, '| Ilmanvaihto | Can the beams be notched or must duct SD-12 be rerouted?')
    expect(toComplete(readFindings(done).rows)[0]).toMatch(/^F-02/)
    expect(toComplete(readFindings(table.replace(/\| Sprinkler \| none$/m, '| TO BE DECIDED BY COORDINATOR | Who moves the main?')).rows)).toContain(
      'F-04: no owner yet; the RFI will be addressed to TO BE DECIDED BY COORDINATOR',
    )
  })

  it('an edit the RFI agent cannot read stops the hand-over', () => {
    expect(rfiUpload('').problems).toEqual(['The findings cannot be read: the findings table is empty'])
    expect(rfiUpload('finding_id | priority\nF-01 | HIGH').problems[0]).toMatch(/the first line must be the header/)
    expect(rfiUpload(`${FINDINGS_HEADER}\nF-01 | CL-1 | URGENT | a | b | c | d | e`).problems[0]).toMatch(/priority "URGENT"/)
    expect(rfiUpload(`${FINDINGS_HEADER}\nF-01 | CL-1 | HIGH | a | b | c`).problems[0]).toMatch(/row 1 has 6 cells, expected 8/)
    expect(rfiUpload(`${FINDINGS_HEADER}\nF-01 | CL-1 | HIGH | a | b | c | d | e\nF-01 | CL-2 | LOW | a | b | c | d | e`).problems[0]).toMatch(/F-01 appears twice/)
    expect(rfiUpload(FINDINGS_HEADER).problems).toEqual(['The findings cannot be read: the findings table has no rows'])
    // Deleting a finding is the coordinator's call: the rest is handed over.
    expect(rfiUpload(table.split('\n').filter((l) => !l.startsWith('F-02')).join('\n')).text).not.toContain('F-02')
  })
})

describe('the gate view follows the edits', () => {
  const f = clashFindings(REPORT, '', 'tool')
  const table = findingsTable(f.findings)
  const edited = table
    .replace(/^(F-01 \|.*\| )none$/m, '$1Can the beams be notched?')
    .split('\n')
    .filter((l) => !l.startsWith('F-04'))
    .concat('F-05 | - | LOW | Arkkitehti | L1 | Door without rating | Arkkitehti | Which rating?')
    .join('\n')

  it('names every changed cell, deleted and added finding against the tool\'s', () => {
    expect(findingsChanges(f.findings, readFindings(table).rows)).toEqual([])
    expect(findingsChanges(f.findings, readFindings(edited).rows)).toEqual([
      { finding_id: 'F-01', column: 'open_question', tool: 'none', yours: 'Can the beams be notched?' },
      { finding_id: 'F-04', column: '(whole row)', tool: 'listed', yours: 'deleted' },
      { finding_id: 'F-05', column: '(whole row)', tool: 'not a tool finding', yours: 'added' },
    ])
  })

  it('shows the table as it will be handed over, the changes and the tool\'s pattern groups', () => {
    const view = findingsView(f, edited)
    expect(view).toContain('## Findings as they will be handed over\n' + FINDINGS_HEADER)
    expect(view).toContain('| Can the beams be notched?')
    expect(view.split('## Changed at this gate')[0]).not.toMatch(/^F-04 \|/m)
    expect(view).toContain('F-01 | open_question | none | Can the beams be notched?')
    expect(view).toContain('PAT-CL-001 | CL-001, CL-002, CL-003 | Supply duct SD-12 | CRITICAL | ROUTE_AROUND')
    expect(findingsView(f, table)).toContain('Nothing yet: these are the findings as the clash-patterns tool wrote them.')
    expect(findingsView(f, 'garbage')).toMatch(/The edited table cannot be read: the first line must be the header/)
  })
})
