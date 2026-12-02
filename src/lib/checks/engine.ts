// The shared check engine of the "check line" agents (docs/check-engine.md). Own code, deterministic, no I/O.
// These agents write the same three sections: `## <checks>` (one check line per item: `<id> key=value ... | ...`),
// `## <rows>` (a table, with or without the outer pipes) and `## <open items>` (`<id>, <verdict>, <reason>` per item
// that needs review). An agent module works out the expected record of every item from the input (its rules); this
// engine writes the reference result from the records and checks an agent's result against them, line by line,
// naming each wrong line with what the tool expects. Used by the helper CLIs and the app's post-run check.
import { checkLine, splitPipeRow } from '../resultMarkdown'

export class ParseError extends Error {}

/** The expected result for one item (one requirement, one log row, ...). */
export interface ItemRecord {
  id: string
  /** The check line's values by key, in the order the line is written (the id is not a key). */
  check: [string, string][]
  /** The table row by column (the id column included). */
  row: Record<string, string>
  verdict: string
  review: boolean
  /** The open item's reason (free text in a result: only its presence is checked). */
  reason: string
}

export interface AgentSpec {
  /** Section headings, as the skill names them (without `## `). */
  checks: string
  rows: string
  open: string
  /** The table columns; the first is the item id. */
  rowCols: readonly string[]
  /** How one check line is written (the skill's line format). */
  formatCheck: (r: ItemRecord) => string
  closing: string
  /** Whether a cell the agent wrote counts as the tool's value (default: sameText). */
  same?: (where: 'check' | 'row', col: string, want: string, got: string) => boolean
}

/** One wrong cell or line of one item: where, the tool's value (correct) and what the agent wrote. */
export interface Issue {
  line: string
  where: string
  tool: string
  agent: string
}

export interface AgentCheck {
  /** 0 everything matches, 1 findings, 2 the input could not be read. */
  code: 0 | 1 | 2
  /** The CLI text: the reference result (no result given), or `MISMATCHES (n)` and n lines, or the match line. */
  out: string
  problems: string[]
  issues: Issue[]
  /** Findings that concern no single item (a missing section, the order). */
  general: string[]
  records: ItemRecord[]
}

const NUM = /^-?\d+(\.\d+)?$/

/** Two decimal numbers of the same value (5.18 = 5.180); false when either is not a plain number. */
export function sameNumber(a: string, b: string): boolean {
  const x = a.trim()
  const y = b.trim()
  if (!NUM.test(x) || !NUM.test(y)) return false
  const norm = (v: string) => {
    const neg = v.startsWith('-')
    const [i, f = ''] = (neg ? v.slice(1) : v).split('.')
    const body = `${i.replace(/^0+(?=\d)/, '')}${f.replace(/0+$/, '') ? `.${f.replace(/0+$/, '')}` : ''}`
    return neg && body !== '0' ? `-${body}` : body
  }
  return norm(x) === norm(y)
}

const squash = (s: string) =>
  s
    .trim()
    .replace(/^[`"']|[`"']$/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** The default cell comparison: the same text with spaces collapsed and outer quotes dropped, or the same number. */
export const sameText = (want: string, got: string): boolean => squash(want) === squash(got) || sameNumber(squash(want), squash(got))

/** The lines under `## <name>` (blank lines dropped), or null when there is no such heading. */
export function sectionLines(text: string, name: string): string[] | null {
  const ls = text.split(/\r?\n/)
  const i = ls.findIndex((l) => l.trim().replace(/^##\s+/, '## ').toLowerCase() === `## ${name}`.toLowerCase())
  if (i < 0) return null
  const end = ls.findIndex((l, j) => j > i && /^##\s/.test(l.trim()))
  return ls.slice(i + 1, end < 0 ? undefined : end).map((l) => l.trim()).filter((l) => l !== '')
}

/** A table under a heading, with or without the outer pipes; separator rows skipped. Throws when there is none. */
export function readTable(lines: string[], cols: readonly string[], name: string): Record<string, string>[] {
  let head: string[] | null = null
  const rows: Record<string, string>[] = []
  for (const l of lines) {
    if (!l.includes('|')) continue
    const cells = splitPipeRow(l, true)
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue
    if (!head) {
      head = cells
      continue
    }
    rows.push(Object.fromEntries(head.map((h, j) => [h, cells[j] ?? ''])))
  }
  if (!head) throw new ParseError(`no table under \`## ${name}\``)
  const missing = cols.filter((c) => !head!.includes(c))
  if (missing.length) throw new ParseError(`the ${name} table lacks columns: ${missing.join(', ')}`)
  return rows
}

/** The reference result the skill asks for, from the records. */
export function referenceResult(spec: AgentSpec, records: ItemRecord[]): string {
  const open = records.filter((r) => r.review)
  return [
    `## ${spec.checks}`,
    ...records.map(spec.formatCheck),
    '',
    `## ${spec.rows}`,
    `| ${spec.rowCols.join(' | ')} |`,
    `|${spec.rowCols.map(() => '---').join('|')}|`,
    ...records.map((r) => `| ${spec.rowCols.map((c) => r.row[c] ?? '').join(' | ')} |`),
    '',
    `## ${spec.open}`,
    ...(open.length ? open.map((r) => `${r.id}, ${r.verdict}, ${r.reason}`) : ['none']),
    '',
    spec.closing,
    '',
  ].join('\n')
}

/** Checks an agent's result against the records; every wrong item is a finding of its own, with what the tool expects. */
export function checkAgainst(spec: AgentSpec, records: ItemRecord[], resultText: string): Omit<AgentCheck, 'out' | 'code' | 'records'> {
  const problems: string[] = []
  const issues: Issue[] = []
  const general: string[] = []
  const add = (sentence: string, issue?: Issue) => {
    problems.push(sentence)
    if (issue) issues.push(issue)
    else general.push(sentence)
  }
  const same = (where: 'check' | 'row', col: string, want: string, got: string) => (spec.same ?? ((_w, _c, a, b) => sameText(a, b)))(where, col, want, got)
  const want = records.map((r) => r.id)
  const byId = new Map(records.map((r) => [r.id, r]))

  const compareIds = (where: string, got: string[], missing: (id: string) => [string, Issue], extra: (id: string) => [string, Issue], expected = want) => {
    let wrong = false
    for (const id of new Set(got)) {
      const n = got.filter((g) => g === id).length
      if (n > 1) {
        wrong = true
        add(`${id} appears ${n} times in ${where}`, { line: id, where, tool: 'once', agent: `${n} times` })
      }
    }
    for (const id of expected) if (!got.includes(id)) ((wrong = true), add(...missing(id)))
    for (const id of new Set(got)) if (!expected.includes(id)) ((wrong = true), add(...extra(id)))
    if (!wrong && got.join(',') !== expected.join(',')) add(`${where}: the lines are not in input order (expected ${expected.join(', ')})`)
  }
  const noLine = (where: string) => (id: string): [string, Issue] => [`${id} has no line in ${where}`, { line: id, where, tool: 'a line', agent: 'no line' }]
  const notAnItem = (where: string) => (id: string): [string, Issue] => [`${id} in ${where} is not an item of the input`, { line: id, where, tool: 'no line: not in the input', agent: 'a line' }]

  // Check lines.
  const checkSec = sectionLines(resultText, spec.checks)
  if (!checkSec) add(`no \`## ${spec.checks}\` section`)
  else {
    const parsed = checkSec.map((l) => ({ l, c: checkLine(l) }))
    for (const p of parsed) if (!p.c) add(`${spec.checks}: "${p.l.slice(0, 80)}" is not a check line (<id> key=value ... | key=value ...)`)
    const lines = parsed.flatMap((p) => (p.c ? [p.c] : []))
    compareIds(spec.checks, lines.map((c) => c.id), noLine(spec.checks), notAnItem(spec.checks))
    for (const r of records) {
      const got = lines.find((c) => c.id === r.id)
      if (!got) continue
      const values = new Map(got.pairs)
      for (const [k, v] of r.check) {
        const g = values.get(k)
        if (g === undefined) add(`${r.id} (${spec.checks}): no ${k}=, helper says "${v}"`, { line: r.id, where: `${spec.checks}: ${k}`, tool: v, agent: '(missing)' })
        else if (!same('check', k, v, g)) add(`${r.id} (${spec.checks}): ${k} is "${g}", helper says "${v}"`, { line: r.id, where: `${spec.checks}: ${k}`, tool: v, agent: g })
      }
    }
  }

  // The table.
  const rowSec = sectionLines(resultText, spec.rows)
  let rows: Record<string, string>[] | null = null
  if (!rowSec) add(`no \`## ${spec.rows}\` section`)
  else {
    try {
      rows = readTable(rowSec, spec.rowCols, spec.rows)
    } catch (e) {
      if (!(e instanceof ParseError)) throw e
      add(`${spec.rows}: ${e.message} (write a table with the header ${spec.rowCols.join(' | ')})`)
    }
  }
  if (rows) {
    const idCol = spec.rowCols[0]
    compareIds(spec.rows, rows.map((r) => r[idCol]), noLine(spec.rows), notAnItem(spec.rows))
    for (const r of records) {
      const got = rows.find((x) => x[idCol] === r.id)
      if (!got) continue
      for (const c of spec.rowCols.slice(1)) {
        const v = r.row[c] ?? ''
        if (!same('row', c, v, got[c] ?? '')) add(`${r.id}: ${c} is "${got[c] ?? ''}", helper says "${v}"`, { line: r.id, where: `${spec.rows}: ${c}`, tool: v, agent: got[c] ?? '' })
      }
    }
  }

  // Open items: one per item with review, in order, with its verdict (the reason is free text).
  const openSec = sectionLines(resultText, spec.open)
  if (!openSec) add(`no \`## ${spec.open}\` section`)
  else {
    const items = openSec
      .filter((l) => l.toLowerCase() !== 'none' && l !== spec.closing && !/^draft\b/i.test(l))
      .map((l) => l.replace(/^[-*]\s*/, '').split(',').map((s) => s.trim()))
      .filter((c) => c[0] !== '')
    const wantOpen = records.filter((r) => r.review).map((r) => r.id)
    compareIds(
      'the open items',
      items.map((c) => c[0]),
      (id) => [`${id} is missing from the open items: it needs review (${byId.get(id)!.verdict})`, { line: id, where: 'Open items', tool: `listed: ${byId.get(id)!.verdict}`, agent: 'not listed' }],
      (id) => {
        const r = byId.get(id)
        if (!r) return notAnItem('the open items')(id)
        return [`${id} should not be in the open items: ${r.verdict}, needs no review`, { line: id, where: 'Open items', tool: `not listed: ${r.verdict}`, agent: 'listed' }]
      },
      wantOpen,
    )
    for (const c of items) {
      const r = byId.get(c[0])
      if (r?.review && c[1] !== undefined && !sameText(r.verdict, c[1])) add(`${r.id} (open items): verdict is "${c[1]}", helper says "${r.verdict}"`, { line: r.id, where: 'Open items: verdict', tool: r.verdict, agent: c[1] })
    }
  }
  return { problems, issues, general }
}

/** The CLI shape shared with the other helpers: reference result without a result; MISMATCHES (n) + n lines with one. */
export function runCheck(records: ItemRecord[], spec: AgentSpec, resultText?: string): AgentCheck {
  if (resultText === undefined) return { code: 0, out: referenceResult(spec, records), problems: [], issues: [], general: [], records }
  const r = checkAgainst(spec, records, resultText)
  const out = r.problems.length ? `MISMATCHES (${r.problems.length})\n${r.problems.join('\n')}` : 'result matches the helper on every checked line'
  return { code: r.problems.length ? 1 : 0, out, ...r, records }
}

/** The report's mismatch part: a table by item (tool value ✓, agent value ✗), then the findings of no single item. */
export function mismatchReport(check: AgentCheck): string | null {
  if (check.issues.length === 0 && check.general.length === 0) return null
  const order = new Map(check.records.map((r, i) => [r.id, i]))
  const rows = [...check.issues].sort((a, b) => (order.get(a.line) ?? 1e9) - (order.get(b.line) ?? 1e9))
  const out = ['## Mismatches by line']
  if (rows.length) {
    out.push(
      "One row per mismatch. ✓ is the tool's value (correct), ✗ what the agent wrote.",
      '',
      '| line | where | tool ✓ / agent ✗ |',
      '|---|---|---|',
      ...rows.map((x) => `| ${x.line} | ${x.where} | ✓ ${x.tool || '(empty)'} ✗ ${x.agent || '(empty)'} |`),
    )
  } else out.push('none')
  if (check.general.length) out.push('', '## Other findings', ...check.general.map((g) => `- ${g}`))
  return out.join('\n')
}

/** One line for the badge: the verdict counts the tool made (the agent never counts). */
export function verdictSummary(helper: string, records: ItemRecord[]): string {
  const counts = new Map<string, number>()
  for (const r of records) counts.set(r.verdict, (counts.get(r.verdict) ?? 0) + 1)
  const review = records.filter((r) => r.review).length
  return `every checked line matches the ${helper} helper: ${[...counts].map(([v, n]) => `${n} ${v}`).join(', ')}; ${review} for review`
}
