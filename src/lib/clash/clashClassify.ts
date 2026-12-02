// The per-clash rows of clash-prioritization, worked out by the skill's own rules (data/tryitout-prompts/
// clash-prioritization/SKILL.md): status, the four tests T1-T4, the priority from the truth table, and the resolution
// type and responsible discipline from the pair lookup. Own code, deterministic, no I/O. The pipeline "Clashes to
// RFIs" hands over these rows unless the visitor picks the agent's (src/lib/pipeline/clashesToRfis.ts);
// scripts/clash-classify.test.ts checks the lookup and the worked rows against SKILL.md.
import { CLOSED_STATUSES, ClashParseError, parseClassifiedTable, type ClashRow, type Classified } from './clashPatterns'

/** The 14 columns of `## Per-clash rows`, in the skill's order. */
export const CLASS_COLS = [
  'clash_id', 'status', 'type', 'pen', 'disc_a', 'disc_b', 'T1', 'T2', 'T3', 'T4', 'priority', 'resolution_type', 'responsible_discipline', 'flag',
] as const
export type ClassRow = Record<(typeof CLASS_COLS)[number], string>

export const CLOSING =
  'Draft for engineer review. Priorities, resolution types and responsible disciplines are proposals from the report columns only; the model was not consulted.'

export const TBD = 'TO BE DECIDED BY COORDINATOR'

/** The skill's pair lookup, line for line (`disc_a + disc_b -> resolution_type | responsible_discipline`). */
export const PAIR_LOOKUP = `Rakenne + Rakenne -> ROUTE_AROUND | Rakenne
Rakenne + Arkkitehti -> ROUTE_AROUND | Arkkitehti
Rakenne + Ilmanvaihto -> ROUTE_AROUND | Ilmanvaihto
Rakenne + Putkisto -> ROUTE_AROUND | Putkisto
Rakenne + Sähkö -> ROUTE_AROUND | Sähkö
Rakenne + Sprinkler -> ROUTE_AROUND | Sprinkler
Arkkitehti + Rakenne -> ROUTE_AROUND | Arkkitehti
Arkkitehti + Arkkitehti -> ROUTE_AROUND | Arkkitehti
Arkkitehti + Ilmanvaihto -> ROUTE_AROUND | Ilmanvaihto
Arkkitehti + Putkisto -> ROUTE_AROUND | Putkisto
Arkkitehti + Sähkö -> ROUTE_AROUND | Sähkö
Arkkitehti + Sprinkler -> ROUTE_AROUND | Sprinkler
Ilmanvaihto + Rakenne -> ROUTE_AROUND | Ilmanvaihto
Ilmanvaihto + Arkkitehti -> ROUTE_AROUND | Ilmanvaihto
Ilmanvaihto + Ilmanvaihto -> RESIZE | Ilmanvaihto
Ilmanvaihto + Putkisto -> ROUTE_AROUND | Putkisto
Ilmanvaihto + Sähkö -> RAISE_LOWER | Sähkö
Ilmanvaihto + Sprinkler -> ROUTE_AROUND | Sprinkler
Putkisto + Rakenne -> ROUTE_AROUND | Putkisto
Putkisto + Arkkitehti -> ROUTE_AROUND | Putkisto
Putkisto + Ilmanvaihto -> ROUTE_AROUND | Putkisto
Putkisto + Putkisto -> ROUTE_AROUND | Putkisto
Putkisto + Sähkö -> ROUTE_AROUND | Sähkö
Putkisto + Sprinkler -> ROUTE_AROUND | Sprinkler
Sähkö + Rakenne -> ROUTE_AROUND | Sähkö
Sähkö + Arkkitehti -> ROUTE_AROUND | Sähkö
Sähkö + Ilmanvaihto -> RAISE_LOWER | Sähkö
Sähkö + Putkisto -> ROUTE_AROUND | Sähkö
Sähkö + Sähkö -> ROUTE_AROUND | Sähkö
Sähkö + Sprinkler -> ROUTE_AROUND | Sprinkler
Sprinkler + Rakenne -> ROUTE_AROUND | Sprinkler
Sprinkler + Arkkitehti -> ROUTE_AROUND | Sprinkler
Sprinkler + Ilmanvaihto -> ROUTE_AROUND | Sprinkler
Sprinkler + Putkisto -> ROUTE_AROUND | Sprinkler
Sprinkler + Sähkö -> ROUTE_AROUND | Sprinkler
Sprinkler + Sprinkler -> ROUTE_AROUND | Sprinkler`

const PAIRS = new Map(
  PAIR_LOOKUP.split('\n').map((l) => {
    const [, a, b, res, resp] = /^(.+?) \+ (.+?) -> (\S+) \| (.+)$/.exec(l)!
    return [`${a}+${b}`, [res, resp] as const]
  }),
)

const NUMBER = /^-?\d+(\.\d+)?$/

/** One clash's row by the skill's method (copy, four tests, truth table, pair lookup). */
export function classifyClash(r: ClashRow): ClassRow {
  const status = r.status === 'open' ? 'new' : r.status
  const pen = r.penetration_mm === '' ? 'unknown' : r.penetration_mm
  const base = { clash_id: r.clash_id, status, type: r.clash_type, pen, disc_a: r.discipline_a, disc_b: r.discipline_b }
  if (CLOSED_STATUSES.includes(r.status)) {
    return { ...base, T1: '-', T2: '-', T3: '-', T4: '-', priority: 'not ranked', resolution_type: '-', responsible_discipline: '-', flag: 'closed' }
  }
  const yn = (b: boolean) => (b ? 'Y' : 'N')
  const hard = r.clash_type === 'hard'
  const has = (d: string) => r.discipline_a === d || r.discipline_b === d
  const t1 = hard && has('Rakenne')
  const t2 = hard && NUMBER.test(pen) && Number(pen) > 100
  const t3 = !has('Rakenne') && !has('Arkkitehti')
  const t4 = r.clash_type === 'soft'
  const priority = t1 ? 'CRITICAL' : t2 ? 'HIGH' : t3 ? 'MEDIUM' : t4 ? 'LOW' : 'MEDIUM'
  const [resolution_type, responsible_discipline] = PAIRS.get(`${r.discipline_a}+${r.discipline_b}`) ?? ['ROUTE_AROUND', TBD]
  return { ...base, T1: yn(t1), T2: yn(t2), T3: yn(t3), T4: yn(t4), priority, resolution_type, responsible_discipline, flag: pen === 'unknown' ? 'penetration missing' : '-' }
}

/** The result the skill asks for: `## Per-clash rows`, the header, one row per clash in input order, the closing line. */
export function referenceResult(rows: ClashRow[]): string {
  return ['## Per-clash rows', CLASS_COLS.join(' | '), ...rows.map((r) => CLASS_COLS.map((c) => classifyClash(r)[c]).join(' | ')), '', CLOSING, ''].join('\n')
}

/** The tool's rows in the shape the clash-patterns helper reads. */
export const toolClassified = (rows: ClashRow[]): Classified[] =>
  rows.map((r) => {
    const c = classifyClash(r)
    return { clash_id: c.clash_id, status: c.status, priority: c.priority, resolution_type: c.resolution_type, responsible_discipline: c.responsible_discipline }
  })

/**
 * The clashes whose agent row differs from the tool's in status, priority, resolution type or responsible discipline
 * (the cells the findings are made of), in input order; null when the agent's table cannot be read or does not have
 * one row per clash in input order.
 */
export function differingClashes(rows: ClashRow[], resultText: string): string[] | null {
  let agent: Classified[]
  try {
    agent = parseClassifiedTable(resultText)
  } catch (e) {
    if (e instanceof ClashParseError) return null
    throw e
  }
  if (agent.length !== rows.length || agent.some((a, i) => a.clash_id !== rows[i].clash_id)) return null
  const tool = toolClassified(rows)
  const keys = ['status', 'priority', 'resolution_type', 'responsible_discipline'] as const
  return tool.filter((t, i) => keys.some((k) => t[k] !== agent[i][k])).map((t) => t.clash_id)
}
