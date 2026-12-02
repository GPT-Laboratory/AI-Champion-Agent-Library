// Requirement checks shared by cut-sheet-qa and d2-code-validation (docs/check-engine.md): a requirement names a key,
// a test (eq, ge, le), a required value and a unit; the source line with that key gives a value and a unit. The rules
// are the skills' "How to fill" and verdict lookup, word for word:
// - unit_same: Y when the two unit texts are equal (both empty counts as Y), N when they differ, - without a line;
// - flag: eq Y when the two value texts are identical; ge / le compare the two numbers; - without a line or when the
//   units differ; a ge or le on a value that is not a plain number is N (nothing is converted or derived);
// - verdict: no line not-stated; units differ deviation; flag Y compliant; flag N deviation.
// No I/O.
import { ParseError } from './engine'
import { splitCsvLine } from '../resultMarkdown'

export type Test = 'eq' | 'ge' | 'le'
export type Verdict = 'compliant' | 'deviation' | 'not-stated'

export interface Requirement {
  id: string
  requirement: string
  key: string
  test: Test
  required: string
  /** '' when the requirement has no unit. */
  unit: string
}

/** The source line a requirement found: the line as written, its value and unit ('' when none). */
export interface SourceLine {
  line: string
  value: string
  unit: string
}

export interface Decision {
  found: SourceLine | null
  unitSame: 'Y' | 'N' | '-'
  flag: 'Y' | 'N' | '-'
  verdict: Verdict
}

const NUMBER = /^-?\d+(\.\d+)?$/
const num = (s: string) => (NUMBER.test(s.trim()) ? Number(s.trim()) : null)

export function decide(req: Requirement, found: SourceLine | null): Decision {
  if (!found) return { found, unitSame: '-', flag: '-', verdict: 'not-stated' }
  if (req.unit.trim() !== found.unit.trim()) return { found, unitSame: 'N', flag: '-', verdict: 'deviation' }
  let ok: boolean
  if (req.test === 'eq') ok = found.value.trim() === req.required.trim()
  else {
    const a = num(found.value)
    const b = num(req.required)
    ok = a !== null && b !== null && (req.test === 'ge' ? a >= b : a <= b)
  }
  return { found, unitSame: 'Y', flag: ok ? 'Y' : 'N', verdict: ok ? 'compliant' : 'deviation' }
}

/** The `required` cell: the test sign, the value and the unit (`>= 10 bar`, `<= 2.0 kW/(m3/s)`, `= brass`). */
export const requiredText = (r: Requirement): string => `${{ eq: '=', ge: '>=', le: '<=' }[r.test]} ${r.required}${r.unit ? ` ${r.unit}` : ''}`

/** The `note` cell: the unit difference, the missing line, or `-`. */
export function noteOf(r: Requirement, d: Decision, notStated: string): string {
  if (d.unitSame === 'N') return `unit differs ${r.unit || '-'} vs ${d.found!.unit || '-'}, not converted`
  if (!d.found) return notStated
  return '-'
}

/** The open item's reason (free text in a result). */
export function reasonOf(r: Requirement, d: Decision, notStated: string): string {
  if (d.verdict === 'not-stated') return notStated
  if (d.unitSame === 'N') return `unit differs ${r.unit || '-'} vs ${d.found!.unit || '-'}, not converted`
  return `${d.found!.value}${d.found!.unit ? ` ${d.found!.unit}` : ''} against ${requiredText(r)}`
}

/** `## NAME` sections of an upload: lines trimmed, blank lines and `#` labels dropped. */
export function sections(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  let cur: string[] | null = null
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim()
    if (/^##\s/.test(l)) {
      cur = []
      out.set(l.replace(/^##\s+/, '').trim().toUpperCase(), cur)
    } else if (l === '' || l.startsWith('#')) continue
    else if (cur) cur.push(l)
  }
  return out
}

/** A CSV section with the given columns; rows as records, with the line as written. */
export function csvSection(s: Map<string, string[]>, name: string, cols: readonly string[]): { rec: Record<string, string>; line: string }[] {
  const lines = s.get(name)
  if (!lines || lines.length === 0) throw new ParseError(`no "## ${name}" section with a header`)
  const head = splitCsvLine(lines[0])
  const absent = cols.filter((c) => !head.includes(c))
  if (absent.length) throw new ParseError(`${name} lacks columns: ${absent.join(', ')}`)
  return lines.slice(1).map((line, n) => {
    const cells = splitCsvLine(line)
    if (cells.length !== head.length) throw new ParseError(`${name} row ${n + 1} has ${cells.length} cells, expected ${head.length}`)
    return { rec: Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ''])), line }
  })
}

/** The requirement fields of a CSV record; a test other than eq, ge or le is refused. */
export function requirementOf(rec: Record<string, string>, idCol: string, tests: readonly Test[]): Requirement {
  const test = rec.test.trim() as Test
  if (!tests.includes(test)) throw new ParseError(`${rec[idCol]}: test "${rec.test}" is not ${tests.join(' or ')}`)
  if (!rec[idCol]) throw new ParseError(`a requirement has no ${idCol}`)
  return { id: rec[idCol], requirement: rec.requirement, key: rec.key, test, required: rec.required, unit: rec.unit ?? '' }
}
