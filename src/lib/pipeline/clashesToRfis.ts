// The hand-over of the pipeline "Clashes to RFIs" (docs/pipelines.md): the per-clash rows of clash-prioritization
// (the tool's by default, src/lib/clash/clashClassify.ts) go through the clash-patterns helper, which groups open
// clashes sharing an element into findings; the findings table, reviewed and edited at the gate, is the input of
// rfi-generation-from-findings. Pure, client-safe, no I/O.
import {
  ClashParseError,
  FINDINGS_HEADER,
  PRIORITIES,
  buildFindings,
  parseClashCsv,
  parseClassifiedTable,
  type ClashRow,
  type Finding,
  type PatternGroup,
} from '../clash/clashPatterns'
import { TBD, toolClassified } from '../clash/clashClassify'

export type ClashRowsSource = 'tool' | 'agent'

export interface ClashFindings {
  rows: ClashRow[]
  groups: PatternGroup[]
  findings: Finding[]
  /** Why there are no findings (the report or the agent's table cannot be read); empty when there are. */
  problems: string[]
}

/** The findings of the clash-patterns helper from the clash report and the chosen per-clash rows. */
export function clashFindings(report: string, result: string, source: ClashRowsSource): ClashFindings {
  let rows: ClashRow[] = []
  try {
    rows = parseClashCsv(report)
    const classified = source === 'tool' ? toolClassified(rows) : parseClassifiedTable(result)
    return { rows, ...buildFindings(rows, classified), problems: [] }
  } catch (e) {
    if (!(e instanceof ClashParseError)) throw e
    return { rows, groups: [], findings: [], problems: [e.message] }
  }
}

const COLS = FINDINGS_HEADER.split('|').map((s) => s.trim())
const cells = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((s) => s.trim())

/** The findings table the RFI agent reads: the header and one row per finding. */
export const findingsTable = (findings: Finding[]): string =>
  [
    FINDINGS_HEADER,
    ...findings.map((f) =>
      [f.finding_id, f.clash_ids.join(', '), f.priority, f.disciplines.join(', '), f.location, f.description, f.suggested_owner, f.open_question].join(' | '),
    ),
  ].join('\n')

/** A findings row by column. */
export type FindingRow = Record<string, string>

/** The (edited) findings table as the RFI agent's skill reads it, with what keeps it from being read. */
export function readFindings(text: string): { rows: FindingRow[]; problems: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'))
  if (lines.length === 0) return { rows: [], problems: ['the findings table is empty'] }
  if (cells(lines[0]).join('|') !== COLS.join('|')) return { rows: [], problems: [`the first line must be the header ${FINDINGS_HEADER}`] }
  const problems: string[] = []
  const rows: FindingRow[] = []
  const seen = new Set<string>()
  lines.slice(1).forEach((l, i) => {
    const c = cells(l)
    if (c.length !== COLS.length) return void problems.push(`row ${i + 1} has ${c.length} cells, expected ${COLS.length}`)
    const row = Object.fromEntries(COLS.map((k, j) => [k, c[j]]))
    if (!row.finding_id) return void problems.push(`row ${i + 1} has no finding_id`)
    if (seen.has(row.finding_id)) return void problems.push(`${row.finding_id} appears twice`)
    seen.add(row.finding_id)
    if (!(PRIORITIES as readonly string[]).includes(row.priority)) problems.push(`${row.finding_id}: priority "${row.priority}" is not ${PRIORITIES.join(', ')}`)
    rows.push(row)
  })
  if (rows.length === 0 && problems.length === 0) problems.push('the findings table has no rows')
  return { rows, problems }
}

/** The rows the coordinator still has to complete: no owner, or no question (the RFI agent then writes a derived one). */
export function toComplete(rows: FindingRow[]): string[] {
  return rows.flatMap((r) => {
    const out: string[] = []
    if (!r.suggested_owner || r.suggested_owner === TBD || r.suggested_owner.toLowerCase() === 'unclear') out.push(`${r.finding_id}: no owner yet; the RFI will be addressed to ${TBD}`)
    if (!r.open_question || r.open_question === 'none') out.push(`${r.finding_id}: no question yet; the RFI agent will write a general one marked (derived)`)
    else if (!r.open_question.endsWith('?')) out.push(`${r.finding_id}: "${r.open_question}" is a note, not a question; the RFI copies it as the question`)
    return out
  })
}

export const RFI_INPUT_LABEL = '# Findings table written by the clash-patterns tool from the clash report and the per-clash rows; reviewed at the pipeline gate'

/** The RFI agent's input file from the (edited) findings table, or the problems that stop the hand-over. */
export function rfiUpload(text: string): { text: string; problems: string[] } {
  const r = readFindings(text)
  if (r.problems.length) return { text: '', problems: r.problems.map((p) => `The findings cannot be read: ${p}`) }
  return { text: [RFI_INPUT_LABEL, FINDINGS_HEADER, ...r.rows.map((x) => COLS.map((k) => x[k]).join(' | ')), ''].join('\n'), problems: [] }
}
