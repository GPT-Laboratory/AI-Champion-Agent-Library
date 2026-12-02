// d2-code-validation: the helper's records (data/tryitout-prompts/d2-code-validation/SKILL.md, docs/check-engine.md).
// The upload has `## DESIGN EXTRACT` (CSV room_id,key,value,unit) and `## REQUIREMENT ROWS` (CSV
// req_id,room_id,requirement,key,test,required,unit). A requirement row finds the first design line with the same
// room_id AND key (exact text); the unit and value play no role in finding it. No I/O.
import { ParseError, runCheck, sameText, type AgentCheck, type AgentSpec, type ItemRecord } from './engine'
import { csvSection, decide, noteOf, reasonOf, requiredText, requirementOf, sections } from './requirements'
import { sameNote } from './cutSheet'

export const HELPER = 'd2-check'
const NOT_STATED = 'not stated in design extract'
const DESIGN_COLS = ['room_id', 'key', 'value', 'unit'] as const
const REQ_COLS = ['req_id', 'room_id', 'requirement', 'key', 'test', 'required', 'unit'] as const

export function d2Records(upload: string): ItemRecord[] {
  const s = sections(upload)
  const design = csvSection(s, 'DESIGN EXTRACT', DESIGN_COLS)
  return csvSection(s, 'REQUIREMENT ROWS', REQ_COLS).map(({ rec }) => {
    const req = requirementOf(rec, 'req_id', ['eq', 'ge', 'le'])
    const room = rec.room_id
    const hit = design.find((d) => d.rec.room_id === room && d.rec.key === req.key)
    const found = hit ? { line: hit.line, value: hit.rec.value, unit: hit.rec.unit } : null
    const d = decide(req, found)
    return {
      id: req.id,
      check: [
        ['room', room],
        ['key', req.key],
        ['test', req.test],
        ['req', `${req.required} ${req.unit || '-'}`],
        ['dx_line', found ? found.line : 'NONE'],
        ['dx_val', found ? found.value : 'NONE'],
        ['dx_unit', found ? found.unit || '-' : '-'],
        ['unit_same', d.unitSame],
        ['flag', d.flag],
        ['verdict', d.verdict],
      ],
      row: {
        req_id: req.id,
        room_id: room,
        requirement: req.requirement,
        required: requiredText(req),
        design_line: found ? found.line : 'NONE',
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

export const D2_SPEC: AgentSpec = {
  checks: 'Requirement checks',
  rows: 'Requirement rows',
  open: 'Open items for the engineer',
  rowCols: ['req_id', 'room_id', 'requirement', 'required', 'design_line', 'verdict', 'review', 'note'],
  formatCheck: (r) => {
    const v = Object.fromEntries(r.check)
    const line = v.dx_line === 'NONE' ? 'dx_line=NONE' : `dx_line="${v.dx_line}"`
    return `${r.id} room=${v.room} key=${v.key} test=${v.test} req=${v.req} | ${line} dx_val=${v.dx_val} dx_unit=${v.dx_unit} | unit_same=${v.unit_same} | flag=${v.flag} | verdict=${v.verdict}`
  },
  closing: 'Draft for engineer review. Verdicts come only from the supplied extract and requirement rows (placeholders in the sample); no regulation text was looked up.',
  same: (where, col, want, got) => (where === 'row' && col === 'note' ? sameNote(want, got) : sameText(want, got)),
}

/** CLI shape (exit 0 / 1 MISMATCHES (n) / 2 unreadable): without a result, the expected result.md. */
export function runCli(upload: string, result?: string): AgentCheck {
  try {
    return runCheck(d2Records(upload), D2_SPEC, result)
  } catch (e) {
    if (e instanceof ParseError) return { code: 2, out: `error: ${e.message}`, problems: [], issues: [], general: [], records: [] }
    throw e
  }
}
