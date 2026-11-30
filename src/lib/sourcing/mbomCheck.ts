// The deterministic helper of product-sourcing-mbom (own design, no I/O). Shared by the CLI (scripts/sourcing-match.ts)
// and the app's post-run check (src/lib/server/tryitout/postRunCheck.ts).
// It applies the skill's equality rules (data/tryitout-prompts/product-sourcing-mbom/SKILL.md) to the E-BOM lines and
// the catalog excerpt: a catalog row is a candidate when its class equals the line's req_class and its dn and material
// equal req_dn and req_material (an empty requirement, written `any`, matches anything). From the candidates follow
// the status (0 no-match, 1 matched, 2+ ambiguous), the unit check, the near misses, the review flag, the M-BOM rows
// and the open items. Without a result it writes the whole reference result; with one, it compares the agent's
// `## Matching stages`, `## Per-line rows`, `## M-BOM draft` and `## Open items for the engineer` with it.
// prepareSourcingUpload is the tool step before the run (src/lib/server/tryitout/preRunStep.ts): it writes the
// matching stages and the per-line decisions into the upload, so the model copies them instead of matching itself.
export class ParseError extends Error {}

export const LINE_COLS = ['line_id', 'description', 'req_class', 'req_dn', 'req_material', 'qty', 'unit'] as const
export const CATALOG_COLS = ['product_id', 'supplier', 'name', 'class', 'dn', 'material', 'sales_unit', 'in_stock'] as const
export const PER_LINE_COLS = ['line_id', 'description', 'qty', 'unit', 'candidates', 'status', 'unit_same', 'near_miss', 'review', 'note'] as const
export const MBOM_COLS = ['line_id', 'product_id', 'supplier', 'qty', 'unit', 'sales_unit'] as const
export const STAGE_COLS = ['line_id', 'description', 'same class', '+ same size', '+ same material', 'status'] as const
export const STAGES_HEADING = 'Matching stages'
export const STAGES_TEXT = 'Catalog rows left after each test, read left to right: same class, then same size, then same material. A size or material the E-BOM line leaves empty accepts any.'
export const TOOL_STAGES = 'MATCHING STAGES'
export const TOOL_DECISIONS = 'LINE DECISIONS'
export const OPEN_HEADING = 'Open items for the engineer'
export const CLOSING_LINE = 'Draft for engineer review. Candidates come only from the supplied synthetic catalog excerpt; no catalog lookup was made.'

/** Two cells are the same: the same text, or two decimal numbers of the same value (5.18 = 5.180). */
export function sameCell(a: string, b: string): boolean {
  const x = a.trim()
  const y = b.trim()
  if (x === y) return true
  const num = /^-?\d+(\.\d+)?$/
  if (!num.test(x) || !num.test(y)) return false
  const norm = (v: string) => {
    const neg = v.startsWith('-')
    const [i, f = ''] = (neg ? v.slice(1) : v).split('.')
    const int = i.replace(/^0+(?=\d)/, '')
    const frac = f.replace(/0+$/, '')
    const body = frac ? `${int}.${frac}` : int
    return neg && body !== '0' ? `-${body}` : body
  }
  return norm(x) === norm(y)
}

type Row = Record<string, string>
export type Status = 'no-match' | 'matched' | 'ambiguous'

export interface SourcingInput {
  lines: Row[]
  catalog: Row[]
}

export interface LineResult {
  line: Row
  hits: Row[]
  sameClass: Row[]
  status: Status
  /** Y when req_dn or req_material is empty (written `any`). */
  underspecified: boolean
  /** For a matched line: the E-BOM unit equals the hit's sales_unit. */
  unitSame: boolean | null
  review: boolean
  note: string
}

/** `## NAME` sections, `#` label lines and blank lines dropped. */
function sections(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  let cur: string[] | null = null
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim()
    if (/^##\s/.test(t)) {
      cur = []
      out.set(t.replace(/^##\s+/, '').trim().toUpperCase(), cur)
    } else if (t !== '' && !/^#(\s|$)/.test(t) && cur) cur.push(t)
  }
  return out
}

function csv(name: string, lines: string[] | undefined, cols: readonly string[]): Row[] {
  if (!lines || lines.length === 0) throw new ParseError(`no "## ${name}" section with a header`)
  const head = lines[0].split(',').map((c) => c.trim())
  const absent = cols.filter((c) => !head.includes(c))
  if (absent.length) throw new ParseError(`${name} lacks columns: ${absent.join(', ')}`)
  return lines.slice(1).map((l, n) => {
    const cells = l.split(',').map((c) => c.trim())
    if (cells.length !== head.length) throw new ParseError(`${name} row ${n + 1} has ${cells.length} cells, expected ${head.length}`)
    return Object.fromEntries(head.map((h, i) => [h, cells[i]]))
  })
}

export function parseSourcingInput(text: string): SourcingInput {
  const s = sections(text)
  const lines = csv('E-BOM', s.get('E-BOM'), LINE_COLS)
  const catalog = csv('CATALOG EXCERPT', s.get('CATALOG EXCERPT'), CATALOG_COLS)
  const ids = new Set<string>()
  for (const l of lines) {
    if (ids.has(l.line_id)) throw new ParseError(`E-BOM: line_id ${l.line_id} appears twice`)
    ids.add(l.line_id)
  }
  return { lines, catalog }
}

const eq = (req: string, cat: string) => req === '' || req === cat

/** The skill's decision for every E-BOM line. */
export function matchLines(input: SourcingInput): LineResult[] {
  return input.lines.map((line) => {
    const sameClass = input.catalog.filter((c) => c.class === line.req_class)
    const hits = sameClass.filter((c) => eq(line.req_dn, c.dn) && eq(line.req_material, c.material))
    const status: Status = hits.length === 0 ? 'no-match' : hits.length === 1 ? 'matched' : 'ambiguous'
    const underspecified = line.req_dn === '' || line.req_material === ''
    const unitSame = status === 'matched' ? line.unit === hits[0].sales_unit : null
    const review = !(status === 'matched' && unitSame === true && !underspecified)
    const facts = [
      ...(underspecified ? ['underspecified'] : []),
      ...(unitSame === false ? [`unit E-BOM ${line.unit} vs sales_unit ${hits[0].sales_unit}`] : []),
      ...hits.filter((h) => h.in_stock === 'N').map((h) => `stock=N for ${h.product_id}`),
    ]
    return { line, hits, sameClass, status, underspecified, unitSame, review, note: facts.join('; ') || '-' }
  })
}

const ids = (rows: Row[]) => rows.map((r) => r.product_id).join(',')
const table = (cols: readonly string[], rows: string[][]) =>
  [`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n')

/** The open-item reason the reference result writes: the note, or for no-match `near miss <ids>` / the status. */
function reason(r: LineResult): string {
  if (r.status === 'ambiguous') return `candidates ${ids(r.hits)}`
  if (r.status === 'no-match') return r.sameClass.length ? `near miss ${ids(r.sameClass)}` : 'no catalog row of this class'
  return r.note
}

const shown = (rows: Row[]) => rows.map((r) => r.product_id).join(', ') || 'none'

/** One row of the matching stages: the catalog rows left after each test; `-` once nothing is left. */
export function stageRow(r: LineResult): string[] {
  const l = r.line
  const size = r.sameClass.filter((c) => eq(l.req_dn, c.dn))
  // The note in parentheses says why a stage is empty, or that the line accepts any value; it is free text.
  const cell = (prev: Row[], now: Row[], given: string, what: string, wanted: string) => {
    if (prev.length === 0) return '-'
    if (given === '') return `${shown(now)} (any ${what})`
    return now.length ? shown(now) : `none (${wanted} wanted)`
  }
  const status = r.status === 'no-match' ? 'no-match' : `${r.status}: ${shown(r.hits)}`
  const cls = r.sameClass.length ? shown(r.sameClass) : `none (no row of class ${l.req_class})`
  return [l.line_id, l.description, cls, cell(r.sameClass, size, l.req_dn, 'size', `size ${l.req_dn}`), cell(size, r.hits, l.req_material, 'material', l.req_material), status]
}

function perLineRows(results: LineResult[]): string[][] {
  return results.map((r) => [
    r.line.line_id,
    r.line.description,
    r.line.qty,
    r.line.unit,
    ids(r.hits) || '-',
    r.status,
    r.unitSame === null ? '-' : r.unitSame ? 'Y' : 'N',
    r.status === 'no-match' && r.sameClass.length ? ids(r.sameClass) : '-',
    r.review ? 'YES' : 'NO',
    r.note,
  ])
}

/** The whole result as the skill asks for it, worked out by the helper. */
export function referenceResult(input: SourcingInput): string {
  const results = matchLines(input)
  const perLine = perLineRows(results)
  const matched = results.filter((r) => r.status === 'matched')
  const open = results.filter((r) => r.review)
  return [
    `## ${STAGES_HEADING}`,
    STAGES_TEXT,
    '',
    table(STAGE_COLS, results.map(stageRow)),
    '',
    '## Per-line rows',
    table(PER_LINE_COLS, perLine),
    '',
    '## M-BOM draft',
    matched.length
      ? table(MBOM_COLS, matched.map((r) => [r.line.line_id, r.hits[0].product_id, r.hits[0].supplier, r.line.qty, r.line.unit, r.hits[0].sales_unit]))
      : 'none',
    '',
    `## ${OPEN_HEADING}`,
    ...(open.length ? open.map((r) => `${r.line.line_id}, ${r.status}, ${reason(r)}`) : ['none']),
    '',
    CLOSING_LINE,
    '',
  ].join('\n')
}

// ------------------------------------------------------------------ the tool step before the run

const headingOf = (l: string): string | null => (/^##\s/.test(l.trim()) ? l.trim().replace(/^##\s+/, '').trim().toUpperCase() : null)

/**
 * The upload with `## MATCHING STAGES` (the stages table, for the result's `## Matching stages`) and
 * `## LINE DECISIONS` (the per-line rows, for the result's `## Per-line rows`) (re)written after it, worked out by
 * matchLines. Sections of those names the upload brought along are replaced, never trusted. Null when the upload
 * cannot be read.
 */
export function prepareSourcingUpload(text: string): { text: string; note: string } | null {
  const kept: string[] = []
  let skipping = false
  for (const l of text.replace(/\r\n?/g, '\n').split('\n')) {
    const h = headingOf(l)
    if (h !== null) skipping = h === TOOL_STAGES || h === TOOL_DECISIONS
    if (!skipping) kept.push(l)
  }
  let input: SourcingInput
  try {
    input = parseSourcingInput(kept.join('\n'))
  } catch (e) {
    if (e instanceof ParseError) return null
    throw e
  }
  while (kept.length && kept[kept.length - 1].trim() === '') kept.pop()
  const results = matchLines(input)
  const out = [
    ...kept,
    `## ${TOOL_STAGES}`,
    `# Written by a tool before the run. Copy the next sentence and the table, unchanged, into the result under ## ${STAGES_HEADING}.`,
    STAGES_TEXT,
    '',
    table(STAGE_COLS, results.map(stageRow)),
    `## ${TOOL_DECISIONS}`,
    '# Written by a tool before the run: the decision for every E-BOM line. Copy the table, unchanged, into the result under ## Per-line rows.',
    table(PER_LINE_COLS, perLineRows(results)),
  ]
  const n = (st: Status) => results.filter((r) => r.status === st).length
  return {
    text: `${out.join('\n')}\n`,
    note: `tool step: ${results.length} E-BOM lines matched against ${input.catalog.length} catalog rows (${n('matched')} matched, ${n('ambiguous')} ambiguous, ${n('no-match')} no-match)`,
  }
}

// ------------------------------------------------------------------ reading and comparing a result

/** The lines under `## <name>` (blank lines dropped), or null when the result has no such heading. */
function section(text: string, name: string): string[] | null {
  const ls = text.split(/\r?\n/)
  const i = ls.findIndex((l) => l.trim().toLowerCase() === `## ${name}`.toLowerCase())
  if (i < 0) return null
  const end = ls.findIndex((l, j) => j > i && /^##\s/.test(l.trim()))
  return ls.slice(i + 1, end < 0 ? undefined : end).map((l) => l.trim()).filter((l) => l !== '')
}

function readTable(lines: string[], cols: readonly string[], name: string): Row[] {
  let head: string[] | null = null
  const rows: Row[] = []
  for (const l of lines) {
    // A markdown table; the outer pipes may be left out (`line_id | product_id | ...`).
    if (!l.includes('|')) continue
    const cells = l.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue
    if (!head) {
      head = cells
      continue
    }
    rows.push(Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ''])))
  }
  if (!head) throw new ParseError(`no table under \`## ${name}\``)
  const missing = cols.filter((c) => !head!.includes(c))
  if (missing.length) throw new ParseError(`${name} table lacks columns: ${missing.join(', ')}`)
  return rows
}

/** A list of ids in any of the forms a model writes (`SP-02,SP-03`, `SP-02, SP-03`, `SP-02 SP-03`); `-`/`none` is empty. */
const idList = (v: string) => v.split(/[\s,;]+/).filter((x) => x !== '' && x !== '-' && x.toLowerCase() !== 'none').join(',')

export interface SourcingCheck {
  code: 0 | 1 | 2
  out: string
  problems: string[]
  results: LineResult[]
  /** The problems that concern one E-BOM line, as table rows: what the tool says and what the agent wrote. */
  issues?: Issue[]
  /** The problems that concern no single line (a missing section, an unreadable table, the order). */
  general?: string[]
}

/** One mismatch of one line: where, the tool's value (correct) and the agent's. */
export interface Issue {
  line: string
  where: string
  tool: string
  agent: string
}

/** Why the tool sends a line to review, in words. */
export function reviewWhy(r: LineResult): string {
  if (r.status === 'ambiguous') return `it is ambiguous: ${r.hits.length} catalog rows fit (${r.hits.map((h) => h.product_id).join(', ')}) and the engineer chooses`
  if (r.status === 'no-match')
    return r.sameClass.length
      ? `no catalog row matches (near miss ${r.sameClass.map((h) => h.product_id).join(', ')})`
      : `the catalog has no row of class ${r.line.req_class}`
  const why: string[] = []
  if (r.unitSame === false) why.push(`its unit ${r.line.unit} differs from the sales unit ${r.hits[0].sales_unit} of ${r.hits[0].product_id}`)
  const open = [r.line.req_dn === '' ? 'size' : '', r.line.req_material === '' ? 'material' : ''].filter(Boolean)
  if (open.length) why.push(`it gives no ${open.join(' and no ')} (underspecified)`)
  if (r.hits.some((h) => h.in_stock === 'N')) why.push(`${r.hits[0].product_id} is not in stock`)
  return `it is matched to ${r.hits[0].product_id}, but ${why.join(', and ')}`
}

/** The report's mismatch part: the table of line mismatches, then the findings that concern no single line. */
export function sourcingMismatchReport(check: SourcingCheck): string | null {
  const t = issueTable(check)
  const general = check.general ?? []
  if (!t && general.length === 0) return null
  const out = ['## Mismatches by line']
  if (t) out.push("One row per mismatch. ✓ is the tool's value (correct), ✗ what the agent wrote.", '', t)
  else out.push('none')
  if (general.length) out.push('', '## Other findings', ...general.map((g) => `- ${g}`))
  return out.join('\n')
}

const statusWords = (r: LineResult) =>
  r.status === 'matched' ? `matched to ${r.hits[0].product_id}` : r.status === 'ambiguous' ? `ambiguous (${r.hits.map((h) => h.product_id).join(', ')})` : 'no-match'

/** The issues as a markdown table, one row per mismatch in line order, the cell `✓ tool ✗ agent`; null when none. */
export function issueTable(check: SourcingCheck): string | null {
  const issues = check.issues ?? []
  if (issues.length === 0) return null
  const order = new Map(check.results.map((r, i) => [r.line.line_id, i]))
  const rows = [...issues].sort((a, b) => (order.get(a.line) ?? 1e9) - (order.get(b.line) ?? 1e9))
  return table(['line_id', 'where', 'tool ✓ / agent ✗'], rows.map((x) => [x.line, x.where, `✓ ${x.tool || '(empty)'} ✗ ${x.agent || '(empty)'}`]))
}

export function checkSourcingResult(inputText: string, resultText?: string): SourcingCheck {
  let input: SourcingInput
  try {
    input = parseSourcingInput(inputText)
  } catch (e) {
    if (e instanceof ParseError) return { code: 2, out: `error: ${e.message}`, problems: [], results: [] }
    throw e
  }
  const results = matchLines(input)
  if (resultText === undefined) return { code: 0, out: referenceResult(input), problems: [], results }

  const problems: string[] = []
  const issues: Issue[] = []
  const general: string[] = []
  const add = (sentence: string, issue?: Issue) => {
    problems.push(sentence)
    if (issue) issues.push(issue)
    else general.push(sentence)
  }
  const byId = new Map(results.map((r) => [r.line.line_id, r]))
  /**
   * The lines a section lists against the lines it should list: each missing, extra or repeated line is a finding of
   * its own, with the reason from `missing` / `extra`; the order is a finding only when the lines are otherwise right.
   */
  const compareIds = (where: string, got: string[], want: string[], missing: (id: string) => [string, Issue], extra: (id: string) => [string, Issue]) => {
    let wrong = false
    for (const id of new Set(got)) {
      const n = got.filter((g) => g === id).length
      if (n > 1) {
        wrong = true
        add(`${id} appears ${n} times in ${where}`, { line: id, where, tool: 'once', agent: `${n} times` })
      }
    }
    for (const id of want) if (!got.includes(id)) ((wrong = true), add(...missing(id)))
    for (const id of new Set(got)) if (!want.includes(id)) ((wrong = true), add(...extra(id)))
    if (!wrong && got.join(',') !== want.join(',')) add(`${where}: the lines are not in E-BOM order (expected ${want.join(', ')})`)
  }
  const notALine = (where: string) => (id: string): [string, Issue] => [`${id} in ${where} is not an E-BOM line`, { line: id, where, tool: 'no row: not an E-BOM line', agent: 'a row' }]
  const noRow = (where: string) => (id: string): [string, Issue] => [`${id} has no row in ${where}`, { line: id, where, tool: 'a row', agent: 'no row' }]
  // A missing or unreadable section is a finding of its own; the other sections are still checked.
  const tableOf = (name: string, cols: readonly string[], noneOk: boolean): Row[] | null => {
    const lines = section(resultText, name)
    if (!lines) return void add(`no \`## ${name}\` section`), null
    if (noneOk && lines.length >= 1 && /^none\b/i.test(lines[0]) && !lines.some((l) => l.includes('|'))) return []
    try {
      return readTable(lines, cols, name)
    } catch (e) {
      if (!(e instanceof ParseError)) throw e
      add(`${name}: ${e.message}${e.message.startsWith('no table') ? ` (write a markdown table with the header | ${cols.join(' | ')} |${noneOk ? ', or none' : ''})` : ''}`)
      return null
    }
  }
  const stages = tableOf(STAGES_HEADING, STAGE_COLS, false)
  const perLine = tableOf('Per-line rows', PER_LINE_COLS, false)
  const mbom = tableOf('M-BOM draft', MBOM_COLS, true)

  // Matching stages: one row per E-BOM line, in order, each stage the catalog rows the tool leaves (notes in
  // parentheses, such as "(any size)", are free text).
  if (stages) {
    const sGot = stages.map((r) => r.line_id)
    const sWant = results.map((r) => r.line.line_id)
    compareIds(STAGES_HEADING, sGot, sWant, noRow(STAGES_HEADING), notALine(STAGES_HEADING))
    for (const r of results) {
      const row = stages.find((x) => x.line_id === r.line.line_id)
      if (!row) continue
      const want = stageRow(r)
      for (const [i, col] of STAGE_COLS.entries()) {
        if (col === 'line_id' || col === 'description') continue
        const norm = (v: string) => (col === 'status' ? `${v.split(':')[0].trim()} ${idList(v.split(':')[1] ?? '')}` : idList(v.replace(/\([^)]*\)/g, '')))
        if (norm(row[col] ?? '') !== norm(want[i]))
          add(`${r.line.line_id} (${STAGES_HEADING}): ${col} is "${row[col] ?? ''}", helper says "${want[i]}"`, { line: r.line.line_id, where: `${STAGES_HEADING}: ${col}`, tool: want[i], agent: row[col] ?? '' })
      }
    }
  }

  // Per-line rows: one per E-BOM line, in order; the copied cells and every derived cell (the note is free text).
  const want = results.map((r) => r.line.line_id)
  const got = (perLine ?? []).map((r) => r.line_id)
  if (perLine) compareIds('Per-line rows', got, want, noRow('Per-line rows'), notALine('Per-line rows'))
  for (const r of results) {
    const row = perLine?.find((x) => x.line_id === r.line.line_id)
    if (!row) continue
    const id = r.line.line_id
    const expect: Record<string, string> = {
      description: r.line.description,
      qty: r.line.qty,
      unit: r.line.unit,
      candidates: ids(r.hits),
      status: r.status,
      unit_same: r.unitSame === null ? '-' : r.unitSame ? 'Y' : 'N',
      near_miss: r.status === 'no-match' ? ids(r.sameClass) : '',
      review: r.review ? 'YES' : 'NO',
    }
    for (const [col, v] of Object.entries(expect)) {
      const cell = col === 'candidates' || col === 'near_miss' ? idList(row[col] ?? '') : (row[col] ?? '')
      if (col === 'qty' ? !sameCell(cell, v) : cell !== v)
        add(`${id}: ${col} is "${row[col] ?? ''}", helper says "${v || '-'}"${col === 'review' && r.review ? ` (${reviewWhy(r)})` : ''}`, {
          line: id,
          where: `Per-line rows: ${col}`,
          tool: `${v || '-'}${col === 'review' && r.review ? `: ${reviewWhy(r)}` : ''}`,
          agent: row[col] ?? '',
        })
    }
  }

  // M-BOM draft: exactly the matched lines, with the hit's supplier and sales unit and the E-BOM qty and unit.
  const matched = results.filter((r) => r.status === 'matched')
  const mGot = (mbom ?? []).map((r) => r.line_id)
  const mWant = matched.map((r) => r.line.line_id)
  if (mbom)
    compareIds(
      'the M-BOM draft',
      mGot,
      mWant,
      (id) => [`${id} is missing from the M-BOM draft: it is ${statusWords(byId.get(id)!)}`, { line: id, where: 'M-BOM draft', tool: `a row: ${statusWords(byId.get(id)!)}`, agent: 'no row' }],
      (id) => {
        const r = byId.get(id)
        if (!r) return notALine('the M-BOM draft')(id)
        const why = `it is ${statusWords(r)}; only matched lines are drafted, the engineer decides the others`
        return [`${id} should not be in the M-BOM draft: ${why}`, { line: id, where: 'M-BOM draft', tool: `no row: ${statusWords(r)}`, agent: 'a row' }]
      },
    )
  for (const r of matched) {
    const row = (mbom ?? []).find((x) => x.line_id === r.line.line_id)
    if (!row) continue
    const expect = { product_id: r.hits[0].product_id, supplier: r.hits[0].supplier, qty: r.line.qty, unit: r.line.unit, sales_unit: r.hits[0].sales_unit }
    for (const [col, v] of Object.entries(expect))
      if (col === 'qty' ? !sameCell(row[col] ?? '', v) : (row[col] ?? '') !== v)
        add(`${r.line.line_id} (M-BOM): ${col} is "${row[col] ?? ''}", helper says "${v}"`, { line: r.line.line_id, where: `M-BOM draft: ${col}`, tool: v, agent: row[col] ?? '' })
  }

  // Open items: one line per review=YES row, in order (the reason is free text).
  const open = section(resultText, OPEN_HEADING)
  const oGot = (open ?? []).filter((l) => l.toLowerCase() !== 'none' && !l.startsWith('Draft for')).map((l) => l.replace(/^[-*]\s*/, '').split(/[,\s]/)[0])
  const oWant = results.filter((r) => r.review).map((r) => r.line.line_id)
  if (open === null) add(`no \`## ${OPEN_HEADING}\` section`)
  else
    compareIds(
      'the open items',
      oGot,
      oWant,
      (id) => [`${id} is missing from the open items: it needs review because ${reviewWhy(byId.get(id)!)}`, { line: id, where: 'Open items', tool: `listed: ${reviewWhy(byId.get(id)!)}`, agent: 'not listed' }],
      (id) => {
        const r = byId.get(id)
        if (!r) return notALine('the open items')(id)
        const why = `it is ${statusWords(r)} with the same unit, a size and a material, so it needs no review`
        return [`${id} should not be in the open items: ${why}`, { line: id, where: 'Open items', tool: `not listed: ${why}`, agent: 'listed' }]
      },
    )

  const out = problems.length ? `MISMATCHES (${problems.length})\n${problems.join('\n')}` : 'result tables match the helper on every checked cell'
  return { code: problems.length ? 1 : 0, out, problems, results, issues, general }
}

/** One line for the badge, with the counts a tool may make (the agent never counts). */
export function sourcingSummary(results: LineResult[]): string {
  const n = (s: Status) => results.filter((r) => r.status === s).length
  const review = results.filter((r) => r.review).length
  return `every checked cell matches the sourcing-match helper: ${n('matched')} matched, ${n('ambiguous')} ambiguous, ${n('no-match')} no-match; ${review} for review`
}

/** CLI shape shared with the other helpers (exit 0 ok, 1 problems listed after MISMATCHES (n), 2 unreadable). */
export function runCli(inputText: string, resultText?: string): { code: number; out: string } {
  const r = checkSourcingResult(inputText, resultText)
  return { code: r.code, out: r.out }
}
