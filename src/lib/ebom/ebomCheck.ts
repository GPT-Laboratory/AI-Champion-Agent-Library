// The check of an ifc-ebom-compiler result against the deterministic helper (ebomJoin.ts), shared by the CLI
// (scripts/ebom-join.ts) and the app's post-run check (src/lib/server/tryitout/postRunCheck.ts). No I/O.
// - Without a result: the helper's own class rows (the SKILL.md step table), review items and E-BOM lines.
// - With a result: the agent's `## E-BOM class rows` checked against the contract (every element exactly one
//   outcome, catalogue names, positive quantities, known blocks), compared cell by cell with the helper, and the
//   E-BOM lines joined from the AGENT's billed rows.
import {
  EbomError,
  RESULT_COLS,
  checkOutcomes,
  classRows,
  compareRows,
  joinLines,
  sameCell,
  parseUpload,
  reviewItems,
  type ClassRow,
  type Line,
  type ResultRow,
} from './ebomJoin'
import { REPAIRS_HEADING, applyRepairs, checkRepairs, parseRepairTable, type Repair } from './repairs'

export class ParseError extends Error {}

export const ROWS_HEADING = /^##\s*E-BOM class rows\s*$/i

/** True when the text has a `## E-BOM class rows` heading line. */
export function hasResultTable(text: string): boolean {
  return text.split(/\r?\n/).some((l) => ROWS_HEADING.test(l.trim()))
}

/** The `## E-BOM class rows` table of an agent result. */
export function parseResultTable(text: string): ResultRow[] {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((l) => ROWS_HEADING.test(l.trim()))
  if (start < 0) throw new ParseError('no `## E-BOM class rows` section in the result')
  const rows: ResultRow[] = []
  let head: string[] | null = null
  for (const l of lines.slice(start + 1)) {
    const t = l.trim()
    if (/^##\s/.test(t)) break
    if (!t.startsWith('|')) continue
    const cells = t.replace(/^\||\|$/g, '').split('|').map((s) => s.trim())
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue
    if (!head) {
      head = cells
      continue
    }
    const rec: Record<string, string> = {}
    head.forEach((h, i) => (rec[h] = cells[i] ?? ''))
    rows.push(rec as ResultRow)
  }
  if (!head) throw new ParseError('no table found under `## E-BOM class rows`')
  const missing = RESULT_COLS.filter((c) => !head!.includes(c))
  if (missing.length) throw new ParseError(`result table lacks columns: ${missing.join(', ')}`)
  return rows
}

export const table = (cols: string[], rows: string[][]): string =>
  [`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n')

export function formatLines(lines: Line[]): string {
  if (lines.length === 0) return 'none'
  return table(
    ['block', 'designation', 'unit', 'measured', 'billed', 'elements', 'stick_rounded'],
    lines.map((l) => [l.block, l.designation, l.unit, l.measured, l.billed, String(l.elements), l.stick_rounded ? 'Y' : 'N']),
  )
}

/** A cell of the mismatch table where the helper and the agent differ: `✓ <helper value> ✗ <agent value>`. */
export const verdict = (helper: string, agent: string): string => `✓ ${helper || '(empty)'} ✗ ${agent || '(empty)'}`

/**
 * The mismatches as a table, one row per element the agent got wrong (in input order): a differing cell holds both
 * values (verdict), an agreeing cell the value. Elements missing from the result are not rows (they are findings).
 */
export function mismatchTable(expected: ResultRow[], got: ResultRow[]): { rows: string[][]; cells: number } {
  const byToken = new Map(got.map((g) => [g.token, g]))
  const rows: string[][] = []
  let cells = 0
  for (const e of expected) {
    const g = byToken.get(e.token)
    if (!g) continue
    const diff = RESULT_COLS.filter((c) => c !== 'token' && !sameCell(g[c] ?? '', e[c]))
    if (diff.length === 0) continue
    cells += diff.length
    rows.push(RESULT_COLS.map((c) => (diff.includes(c) ? verdict(e[c], g[c] ?? '') : e[c])))
  }
  return { rows, cells }
}

/** The report section for the mismatches: the findings that are not cells as a list, then the table. */
function mismatchSection(expected: ResultRow[], got: ResultRow[], diffs: string[]): string {
  const t = mismatchTable(expected, got)
  const other = diffs.filter((d) => !/^[^:]+: [a-z_]+ is "/.test(d))
  const out = [`## Mismatches with the helper (${diffs.length})`]
  if (other.length) out.push('', ...other.map((d) => `- ${d}`))
  if (t.rows.length) {
    out.push(
      '',
      `${t.cells} ${t.cells === 1 ? 'cell differs' : 'cells differ'} in ${t.rows.length} ${t.rows.length === 1 ? 'element' : 'elements'}, one row per element. Where a cell has two values, ✓ is the helper's (correct) value and ✗ the agent's; the other cells agree.`,
      '',
      table([...RESULT_COLS], t.rows),
    )
  }
  return out.join('\n')
}

export interface EbomCheck {
  /** 0 ok (no problems, no mismatches), 1 problems or mismatches found, 2 the upload or result could not be read. */
  code: 0 | 1 | 2
  /** The report text (the CLI prints it as is). */
  out: string
  problems: string[]
  diffs: string[]
  /** With a result that could be read: the agent's class rows. */
  rows?: ResultRow[]
  /** With a result that meets the contract: the E-BOM lines joined from the agent's billed rows. */
  lines?: Line[]
  /** The block titles of the upload (block_id -> title). */
  blockTitles?: Record<string, string>
  /** The agent's fact repairs, each with the tool's verdict (null = accepted and applied). */
  repairs?: { repair: Repair; problem: string | null }[]
  /** With at least one accepted repair: the helper's class rows on the repaired input. */
  afterRepairs?: ClassRow[]
}

const outcomeOf = (r: ResultRow) => `${r.outcome} ${r.rule}`

/** The report part on the fact repairs: each repair with its verdict, then what the accepted ones change. */
function repairSection(checked: { repair: Repair; problem: string | null }[], before: ClassRow[], after: ClassRow[] | undefined, stickM: string): string {
  if (checked.length === 0) return `## ${REPAIRS_HEADING} (checked by the tool)\nnone`
  const out = [
    `## ${REPAIRS_HEADING} (checked by the tool)`,
    'Each repair the agent proposed, checked against the values the data uses; the accepted ones are applied and the class rows worked out again.',
    '',
    table(
      ['token', 'field', 'given', 'proposed', 'reason', 'tool check'],
      checked.map(({ repair: r, problem }) => [r.token, r.field, r.given ?? '', r.value, r.reason ?? '', problem === null ? 'accepted' : `refused: ${problem}`]),
    ),
  ]
  if (after) {
    const was = new Map(before.map((r) => [r.token, r]))
    const changed = after.filter((r) => RESULT_COLS.some((c) => !sameCell(r[c], was.get(r.token)?.[c] ?? '')))
    out.push(
      '',
      '## Class rows after the accepted repairs (tool)',
      changed.length
        ? table(['token', 'before', 'after', 'block', 'designation', 'unit', 'qty'], changed.map((r) => [r.token, outcomeOf(was.get(r.token)!), outcomeOf(r), r.block, r.designation, r.unit, r.qty]))
        : 'no class row changes',
      '',
      `## E-BOM lines after the accepted repairs (tool, stick ${stickM} m)`,
      formatLines(joinLines(after, stickM)),
    )
  }
  return out.join('\n')
}

/** Runs the helper on the upload and, given a result, checks and compares it. Throws only on a bug. */
export function checkEbomResult(inputText: string, resultText?: string, stickM = '3'): EbomCheck {
  try {
    const upload = parseUpload(inputText)
    const ref = classRows(upload)
    if (resultText === undefined) {
      const review = reviewItems(ref)
      const out = [
        '## E-BOM class rows (helper)',
        table([...RESULT_COLS], ref.map((r) => RESULT_COLS.map((c) => r[c]))),
        '',
        '## Review items (helper)',
        review.length ? table(['where', 'members', 'kind', 'what'], review.map((i) => [i.where, i.members, i.kind, i.what])) : 'none',
        '',
        '## Rules not tied to data',
        upload.untiedRules.length ? upload.untiedRules.join('\n') : 'none',
        '',
        `## E-BOM lines (stick ${stickM} m)`,
        formatLines(joinLines(ref, stickM)),
      ]
      return { code: 0, out: out.join('\n'), problems: [], diffs: [] }
    }
    const got = parseResultTable(resultText)
    const problems = checkOutcomes(upload, got)
    const diffs = compareRows(ref, got)
    const out = [
      problems.length ? `CONTRACT PROBLEMS (${problems.length})\n${problems.join('\n')}` : 'contract: every element has exactly one valid outcome',
      diffs.length ? mismatchSection(ref, got, diffs) : 'result table matches the helper on every cell',
    ]
    const lines = problems.length === 0 ? joinLines(got, stickM) : undefined
    if (lines) out.push(`## E-BOM lines from the result (stick ${stickM} m)\n${formatLines(lines)}`)
    // The fact repairs: checked, the accepted ones applied, the class rows worked out again.
    const proposed = parseRepairTable(resultText)
    const repairs = checkRepairs(upload, proposed ?? [])
    const accepted = repairs.filter((r) => r.problem === null).map((r) => r.repair)
    const afterRepairs = accepted.length ? classRows(parseUpload(applyRepairs(inputText, accepted))) : undefined
    if (proposed === null) problems.push(`no \`## ${REPAIRS_HEADING}\` section (write none when no fact needs a repair)`)
    for (const { repair: r, problem } of repairs) if (problem) problems.push(`${r.token}: repair ${r.field} = ${r.value} refused: ${problem}`)
    out.push(proposed === null ? `## ${REPAIRS_HEADING} (checked by the tool)\nThe result has no \`## ${REPAIRS_HEADING}\` section.` : repairSection(repairs, ref, afterRepairs, stickM))
    const blockTitles = Object.fromEntries(upload.blocks.map((b) => [b.block_id, b.title]))
    return { code: problems.length || diffs.length ? 1 : 0, out: out.join('\n\n'), problems, diffs, rows: got, lines, blockTitles, repairs, afterRepairs }
  } catch (e) {
    if (e instanceof ParseError || e instanceof EbomError) return { code: 2, out: `error: ${e.message}`, problems: [], diffs: [] }
    throw e
  }
}
