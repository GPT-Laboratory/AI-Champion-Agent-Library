// Fact repairs for the ifc-ebom-compiler (own design, deterministic, no I/O). The part of the E-BOM step a lookup
// cannot do: element facts written in a form the data does not use (a block named by its title, a size written
// "Ø160", a Finnish type name, an IFC proxy whose name says what it is, a length stated in millimetres). The model
// proposes which known value was meant; this module
// - flags the cells a lookup can tell are unreadable (factsToCheck) and lists the values the data does use
//   (knownValues), for the tool step before the run (prepare.ts);
// - checks every proposed repair against those values (checkRepair): a repair can only name a value the data
//   already has, so it can never invent a block, class, size, type, system or length;
// - applies the accepted repairs to the upload (applyRepairs), so the class rows can be worked out again by the
//   helper (ebomJoin.classRows) after the run and at the pipeline's gate 2.
import { toMicro, type Upload } from './ebomJoin'

export const REPAIRABLE = ['ifc_class', 'type_name', 'system', 'size_mm', 'geom_family', 'stated_length_m', 'loc_block'] as const
export type RepairField = (typeof REPAIRABLE)[number]
export const REPAIRS_HEADING = 'Fact repairs'
export const REPAIR_COLS = ['token', 'field', 'given', 'proposed', 'reason'] as const
/** The proposed value that clears a stated length (the geometry reading is used instead). */
export const CLEAR = '-'

export interface Repair {
  token: string
  field: string
  /** The cell as the model read it (checked against the upload when given). */
  given?: string
  value: string
  reason?: string
}

export interface Flag {
  token: string
  field: RepairField
  given: string
  why: string
}

const isRepairField = (f: string): f is RepairField => (REPAIRABLE as readonly string[]).includes(f)
const distinct = (xs: string[]) => [...new Set(xs)]
const WHOLE = /^\d+$/

/** Cells a lookup can tell are not in the form the data uses, in element order. */
export function factsToCheck(u: Upload): Flag[] {
  const classes = new Set(u.catalogue.map((c) => c.ifc_class))
  const families = new Set(u.catalogue.map((c) => c.geom_family))
  const blocks = new Set(u.blocks.map((b) => b.block_id))
  const out: Flag[] = []
  for (const e of u.elements) {
    const flag = (field: RepairField, why: string) => out.push({ token: e.token, field, given: e[field], why })
    if (!classes.has(e.ifc_class)) flag('ifc_class', 'not an ifc_class of the catalogue')
    if (!WHOLE.test(e.size_mm)) flag('size_mm', 'not a whole number of millimetres')
    if (!families.has(e.geom_family)) flag('geom_family', 'not a geom_family of the catalogue')
    if (e.loc_block !== 'review' && !blocks.has(e.loc_block)) flag('loc_block', 'not a block_id of BLOCKS')
    if (e.stated_length_m !== '' && e.geom_check === 'agree' && e.geom_centreline_m !== '') {
      const s = toMicro(e.stated_length_m)
      const g = toMicro(e.geom_centreline_m)
      if (g > 0n && s >= g * 500n && s <= g * 2000n) flag('stated_length_m', `about 1000 times the geometry reading ${e.geom_centreline_m} m (millimetres?)`)
    }
  }
  return out
}

/** The values a repair of `field` may name: those the data itself uses (see checkRepair). */
export function knownValues(u: Upload, field: RepairField, exceptToken?: string): string[] {
  const others = u.elements.filter((e) => e.token !== exceptToken)
  const ruleValues = u.rules.filter((r) => r.field === field).map((r) => r.value)
  switch (field) {
    case 'loc_block':
      return u.blocks.map((b) => b.block_id)
    case 'ifc_class':
    case 'geom_family':
      return distinct(u.catalogue.map((c) => c[field]))
    case 'size_mm':
      return distinct([...u.catalogue.map((c) => c.size_mm), ...others.map((e) => e.size_mm)].filter((v) => WHOLE.test(v))).sort((a, b) => Number(a) - Number(b))
    case 'type_name':
    case 'system':
      return distinct([...ruleValues, ...others.map((e) => e[field])]).filter((v) => v !== '')
    case 'stated_length_m':
      return [CLEAR]
  }
}

/** Why a repair cannot be applied, or null when it can. */
export function checkRepair(u: Upload, r: Repair): string | null {
  const e = u.elements.find((x) => x.token === r.token)
  if (!e) return `${r.token} is not an element of the input`
  if (!isRepairField(r.field)) return `${r.field} is not a field that can be repaired (${REPAIRABLE.join(', ')})`
  const cell = e[r.field]
  if (r.given !== undefined && r.given !== cell && !(r.given === '-' && cell === '')) return `the cell is "${cell}", not "${r.given}"`
  if (r.field === 'stated_length_m') {
    if (r.value !== CLEAR) return `a stated length can only be cleared (${CLEAR}), so that the geometry reading is used; never recomputed`
    if (cell === '') return 'there is no stated length to clear'
    return null
  }
  if (r.value === cell) return 'the proposed value is the value already there'
  const known = knownValues(u, r.field, r.token)
  if (!known.includes(r.value)) return `"${r.value}" is not a ${r.field} the data uses (${known.slice(0, 12).join(', ')}${known.length > 12 ? ', ...' : ''})`
  return null
}

/** Every repair with its problem (null = accepted); a second repair of the same cell is refused. */
export function checkRepairs(u: Upload, repairs: Repair[]): { repair: Repair; problem: string | null }[] {
  const seen = new Set<string>()
  return repairs.map((r) => {
    const key = `${r.token}\u0000${r.field}`
    const problem = seen.has(key) ? 'a second repair of the same cell' : checkRepair(u, r)
    seen.add(key)
    return { repair: r, problem }
  })
}

const cellsOf = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())

/** The `## Fact repairs` table of a result: [] for `none`, null when the result has no such section. */
export function parseRepairTable(text: string): Repair[] | null {
  const ls = text.split(/\r?\n/)
  const i = ls.findIndex((l) => l.trim().toLowerCase() === `## ${REPAIRS_HEADING}`.toLowerCase())
  if (i < 0) return null
  const out: Repair[] = []
  let head: string[] | null = null
  for (const l of ls.slice(i + 1)) {
    const t = l.trim()
    if (/^##\s/.test(t)) break
    if (!t.includes('|')) continue
    const cells = cellsOf(t)
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue
    if (!head) {
      head = cells
      continue
    }
    const rec = Object.fromEntries(head.map((h, j) => [h, cells[j] ?? '']))
    out.push({ token: rec.token ?? '', field: rec.field ?? '', given: rec.given, value: rec.proposed ?? '', reason: rec.reason })
  }
  return out
}

/** One editable line per repair, as gate 2 shows them: `<token>: <field> = <value> (<reason>)`. */
export const repairLine = (r: Repair): string => `${r.token}: ${r.field} = ${r.value}${r.reason ? ` (${r.reason})` : ''}`

/** The repair lines of gate 2: blank and `#` lines skipped; a line not in the shape is a problem, not a repair. */
export function parseRepairLines(text: string): { repairs: Repair[]; problems: string[] } {
  const repairs: Repair[] = []
  const problems: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim()
    if (l === '' || l.startsWith('#')) continue
    const m = /^([^:\s]+):\s*([a-z_]+)\s*=\s*(.*?)\s*(?:\((.*)\))?$/.exec(l)
    if (!m || m[3] === '') problems.push(`"${l}" is not in the shape <token>: <field> = <value> (<reason>)`)
    else repairs.push({ token: m[1], field: m[2], value: m[3], reason: m[4] })
  }
  return { repairs, problems }
}

/** The upload with the repairs written into its ELEMENTS cells (other lines unchanged). Repairs must be checked. */
export function applyRepairs(text: string, repairs: Repair[]): string {
  if (repairs.length === 0) return text
  const byToken = new Map<string, Repair[]>()
  for (const r of repairs) byToken.set(r.token, [...(byToken.get(r.token) ?? []), r])
  let section = ''
  let header: string[] | null = null
  return text
    .split('\n')
    .map((line) => {
      const t = line.trim()
      if (/^##\s/.test(t)) {
        section = t.replace(/^##\s+/, '').toUpperCase()
        header = null
        return line
      }
      if (section !== 'ELEMENTS' || t === '' || t.startsWith('#')) return line
      const cells = line.replace(/\r$/, '').split(',')
      if (!header) {
        header = cells.map((c) => c.trim())
        return line
      }
      const rs = byToken.get(cells[header.indexOf('token')]?.trim() ?? '')
      if (!rs) return line
      for (const r of rs) {
        const at = header.indexOf(r.field)
        if (at >= 0) cells[at] = r.field === 'stated_length_m' && r.value === CLEAR ? '' : r.value
      }
      return cells.join(',') + (line.endsWith('\r') ? '\r' : '')
    })
    .join('\n')
}

/** Lines of the tool step's `## FACTS TO CHECK` section. */
export const flagLine = (f: Flag): string => `${f.token}: ${f.field} "${f.given}" is ${f.why}`

/** Lines of the tool step's `## KNOWN VALUES` section: the values a repair may name, per field. */
export function knownValueLines(u: Upload): string[] {
  const count = (field: 'type_name' | 'system', v: string) => u.elements.filter((e) => e[field] === v).length
  const withCounts = (field: 'type_name' | 'system') =>
    knownValues(u, field)
      .map((v) => `${v} (${count(field, v)})`)
      .join(', ')
  return [
    `loc_block: ${knownValues(u, 'loc_block').join(', ')} (the blocks of BLOCKS: see their discipline, tab and title)`,
    `ifc_class: ${knownValues(u, 'ifc_class').join(', ')}`,
    `geom_family: ${knownValues(u, 'geom_family').join(', ')}`,
    `size_mm: ${knownValues(u, 'size_mm').join(', ')}`,
    `type_name (elements using it): ${withCounts('type_name')}`,
    `system (elements using it): ${withCounts('system')}`,
    `stated_length_m: ${CLEAR} (clear it, so the geometry reading is used)`,
  ]
}
