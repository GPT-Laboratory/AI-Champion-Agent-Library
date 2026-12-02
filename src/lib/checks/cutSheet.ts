// cut-sheet-qa: the helper's records (data/tryitout-prompts/cut-sheet-qa/SKILL.md, docs/check-engine.md). The upload has
// `## CUT SHEET` (`key: value` lines) and `## SPECIFICATION EXCERPT` (CSV req_id,requirement,key,test,required,unit).
// A requirement finds the first cut-sheet line whose key (the text before the colon) equals its key exactly; the value
// is the number at the start of the text after the colon with the rest as its unit, or the whole text without a unit.
// No I/O.
import { ParseError, runCheck, sameText, type AgentCheck, type AgentSpec, type ItemRecord } from './engine'
import { csvSection, decide, noteOf, reasonOf, requiredText, requirementOf, sections, type SourceLine } from './requirements'

export const HELPER = 'cut-sheet-check'
const NOT_STATED = 'not stated on cut sheet'
const SPEC_COLS = ['req_id', 'requirement', 'key', 'test', 'required', 'unit'] as const

/** A cut-sheet line's key, value and unit. */
export function cutSheetLine(line: string): { key: string; source: SourceLine } | null {
  const at = line.indexOf(':')
  if (at < 0) return null
  const text = line.slice(at + 1).trim()
  const m = /^(-?\d+(?:\.\d+)?)(?:\s+(.*))?$/.exec(text)
  return { key: line.slice(0, at).trim(), source: { line: line.trim(), value: m ? m[1] : text, unit: m ? (m[2] ?? '').trim() : '' } }
}

export function cutSheetRecords(upload: string): ItemRecord[] {
  const s = sections(upload)
  const sheet = s.get('CUT SHEET')
  if (!sheet) throw new ParseError('no "## CUT SHEET" section')
  const lines = sheet.map(cutSheetLine).filter((x): x is NonNullable<typeof x> => x !== null)
  return csvSection(s, 'SPECIFICATION EXCERPT', SPEC_COLS).map(({ rec }) => {
    const req = requirementOf(rec, 'req_id', ['eq', 'ge'])
    const found = lines.find((l) => l.key === req.key)?.source ?? null
    const d = decide(req, found)
    return {
      id: req.id,
      check: [
        ['key', req.key],
        ['test', req.test],
        ['req', `${req.required} ${req.unit || '-'}`],
        ['cs_line', found ? found.line : 'NONE'],
        ['cs_val', found ? found.value : 'NONE'],
        ['cs_unit', found ? found.unit || '-' : '-'],
        ['unit_same', d.unitSame],
        ['flag', d.flag],
        ['verdict', d.verdict],
      ],
      row: {
        req_id: req.id,
        requirement: req.requirement,
        required: requiredText(req),
        cut_sheet_line: found ? found.line : 'NONE',
        verdict: d.verdict,
        review: d.verdict === 'compliant' ? 'NO' : 'YES',
        note: noteOf(req, d, NOT_STATED),
      },
      verdict: d.verdict,
      review: d.verdict !== 'compliant',
      reason: reasonOf(req, d, NOT_STATED),
    }
  })
}

/** The note is checked by its kind: `-`, a unit difference naming both units, or "not stated". */
export function sameNote(want: string, got: string): boolean {
  const g = got.trim().toLowerCase()
  if (want === '-') return g === '-' || g === ''
  if (want.startsWith('unit differs')) {
    const [, a, b] = /^unit differs (\S+) vs (\S+)/.exec(want) ?? []
    return g.includes('unit') && g.includes(a.toLowerCase()) && g.includes(b.toLowerCase())
  }
  return g.includes('not stated')
}

export const CUT_SHEET_SPEC: AgentSpec = {
  checks: 'Requirement checks',
  rows: 'Requirement rows',
  open: 'Open items for the engineer',
  rowCols: ['req_id', 'requirement', 'required', 'cut_sheet_line', 'verdict', 'review', 'note'],
  formatCheck: (r) => {
    const v = Object.fromEntries(r.check)
    const line = v.cs_line === 'NONE' ? 'cs_line=NONE' : `cs_line="${v.cs_line}"`
    return `${r.id} key=${v.key} test=${v.test} req=${v.req} | ${line} cs_val=${v.cs_val} cs_unit=${v.cs_unit} | unit_same=${v.unit_same} | flag=${v.flag} | verdict=${v.verdict}`
  },
  closing: 'Draft for engineer review. Verdicts come only from the supplied synthetic cut sheet and specification excerpt; no manufacturer data was looked up.',
  same: (where, col, want, got) => (where === 'row' && col === 'note' ? sameNote(want, got) : sameText(want, got)),
}

/** CLI shape (exit 0 / 1 MISMATCHES (n) / 2 unreadable): without a result, the expected result.md. */
export function runCli(upload: string, result?: string): AgentCheck {
  try {
    return runCheck(cutSheetRecords(upload), CUT_SHEET_SPEC, result)
  } catch (e) {
    if (e instanceof ParseError) return { code: 2, out: `error: ${e.message}`, problems: [], issues: [], general: [], records: [] }
    throw e
  }
}
