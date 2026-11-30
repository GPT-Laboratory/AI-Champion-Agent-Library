// Writes the larger synthetic test sets in data/test-sets/ (docs in data/test-sets/README.md). Deterministic: a fixed
// seed per set, so running it again gives the same files (scripts/test-sets.test.ts checks that the files are up to
// date and that every set reads with the helpers). All data is invented; SYN names are not real products.
// Usage: npx tsx scripts/make-test-sets.ts            (writes the files)
//        npx tsx scripts/make-test-sets.ts --check    (exit 1 when a file differs from what it would write)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { isMainModule } from './is-main.js'

export const OUT_DIR = 'data/test-sets'

/** A small deterministic generator (LCG), so the sets never change between runs. */
function rng(seed: number) {
  let s = seed >>> 0
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)],
  }
}

const BLOCKS = [
  ['K1', 'IV', '1st floor', 'Staircase A apartments'],
  ['K2', 'IV', 'Basement', 'Storage rooms'],
  ['K3', 'LVV', '1st floor', 'Staircase A apartments'],
  ['K4', 'IV', 'Roof', 'Machine room'],
  ['K5', 'LVV', 'Basement', 'Technical room'],
  ['K6', 'IV', '2nd floor', 'Staircase B apartments'],
  ['K7', 'LVV', '2nd floor', 'Staircase B apartments'],
  ['K8', 'IV', '3rd floor', 'Office wing'],
  ['K9', 'LVV', '3rd floor', 'Office wing'],
  ['K10', 'IV', 'Ground floor', 'Kitchen and restaurant'],
] as const

/** name, unit, ifc_class, geom_family, size_mm, discipline. Two rows for one key make it multi-catalogue on purpose. */
const CATALOGUE = [
  ['SYN Round duct 100', 'm', 'IfcDuctSegment', 'straight', '100', 'IV'],
  ['SYN Round duct 125', 'm', 'IfcDuctSegment', 'straight', '125', 'IV'],
  ['SYN Round duct 160', 'm', 'IfcDuctSegment', 'straight', '160', 'IV'],
  ['SYN Round duct 200', 'm', 'IfcDuctSegment', 'straight', '200', 'IV'],
  ['SYN Round duct 250', 'm', 'IfcDuctSegment', 'straight', '250', 'IV'],
  ['SYN Bend 100', 'kpl', 'IfcDuctFitting', 'bend', '100', 'IV'],
  ['SYN Bend 125', 'kpl', 'IfcDuctFitting', 'bend', '125', 'IV'],
  ['SYN Bend 160', 'kpl', 'IfcDuctFitting', 'bend', '160', 'IV'],
  ['SYN Tee 160', 'kpl', 'IfcDuctFitting', 'tee', '160', 'IV'],
  ['SYN Tee 250', 'kpl', 'IfcDuctFitting', 'tee', '250', 'IV'],
  ['SYN Tee 250 reducing', 'kpl', 'IfcDuctFitting', 'tee', '250', 'IV'],
  ['SYN Exhaust valve 100', 'kpl', 'IfcAirTerminal', 'solid', '100', 'IV'],
  ['SYN Exhaust valve 125', 'kpl', 'IfcAirTerminal', 'solid', '125', 'IV'],
  ['SYN Supply valve 125', 'kpl', 'IfcAirTerminal', 'solid', '125', 'IV'],
  ['SYN Copper pipe 15', 'm', 'IfcPipeSegment', 'straight', '15', 'LVV'],
  ['SYN Copper pipe 22', 'm', 'IfcPipeSegment', 'straight', '22', 'LVV'],
  ['SYN Steel pipe 20', 'm', 'IfcPipeSegment', 'straight', '20', 'LVV'],
  ['SYN Steel pipe 25', 'm', 'IfcPipeSegment', 'straight', '25', 'LVV'],
] as const

/** Element kinds: ifc_class, type_name, geom_family, sizes (one size per kind has no catalogue row), systems, IV/LVV. */
const KINDS = [
  { cls: 'IfcDuctSegment', type: 'Round duct', fam: 'straight', sizes: ['100', '125', '160', '200', '250', '315'], systems: ['EXHAUST-1', 'EXHAUST-2', 'SUPPLY-1', 'SYN-KITCHEN-HOOD'], disc: 'IV', w: 9 },
  { cls: 'IfcDuctSegment', type: 'Temporary duct', fam: 'straight', sizes: ['250'], systems: ['EXHAUST-2'], disc: 'IV', w: 1 },
  { cls: 'IfcDuctFitting', type: 'Bend', fam: 'bend', sizes: ['100', '125', '160'], systems: ['EXHAUST-1', 'SUPPLY-1', 'SYN-KITCHEN-HOOD'], disc: 'IV', w: 4 },
  { cls: 'IfcDuctFitting', type: 'Tee', fam: 'tee', sizes: ['160', '250'], systems: ['EXHAUST-2', 'SUPPLY-1'], disc: 'IV', w: 2 },
  { cls: 'IfcAirTerminal', type: 'Exhaust valve', fam: 'solid', sizes: ['100', '125'], systems: ['EXHAUST-1', 'EXHAUST-2'], disc: 'IV', w: 3 },
  { cls: 'IfcAirTerminal', type: 'Supply valve', fam: 'solid', sizes: ['125', '160'], systems: ['SUPPLY-1'], disc: 'IV', w: 2 },
  { cls: 'IfcPipeSegment', type: 'Copper pipe', fam: 'straight', sizes: ['15', '22', '28'], systems: ['COLD-WATER-1', 'HOT-WATER-1', 'SYN-SPRINKLER'], disc: 'LVV', w: 6 },
  { cls: 'IfcPipeSegment', type: 'Steel pipe', fam: 'straight', sizes: ['20', '25'], systems: ['HEATING-1'], disc: 'LVV', w: 3 },
] as const

const HEAD = '# SYNTHETIC TEST SET - invented data for an invented building, not from any real project; SYN designations are invented'

function elementFacts(seed: number, nElements: number, nBlocks: number): string {
  const r = rng(seed)
  const blocks = BLOCKS.slice(0, nBlocks)
  const weighted = KINDS.flatMap((k) => Array(k.w).fill(k) as (typeof KINDS)[number][])
  const rows: string[] = []
  for (let i = 1; i <= nElements; i++) {
    const k = r.pick(weighted)
    const size = r.pick(k.sizes)
    const system = r.pick(k.systems)
    const own = blocks.filter((b) => b[1] === k.disc)
    // Mostly a block of the element's discipline; a few go to review or to a block that BLOCKS does not list.
    const roll = r.next()
    const block = roll < 0.03 ? 'review' : roll < 0.05 ? `K${nBlocks + 1}` : r.pick(own)[0]
    const linear = k.fam === 'straight'
    const centre = linear ? (r.int(40, 600) / 100).toFixed(3) : (r.int(10, 90) / 100).toFixed(3)
    let stated = linear && r.next() < 0.5 ? (Number(centre) + (r.next() < 0.5 ? 0 : 0.002)).toFixed(2) : ''
    let geomCentre = centre
    let check = 'agree'
    const odd = r.next()
    if (odd < 0.06) check = 'differ'
    else if (odd < 0.11) check = 'none'
    else if (odd < 0.13 && linear) geomCentre = '0'
    else if (odd < 0.14 && linear) stated = `-${(r.int(10, 90) / 100).toFixed(2)}`
    rows.push([`E-${String(i).padStart(3, '0')}`, k.cls, k.type, system, size, k.fam, stated, geomCentre, check, block].join(','))
  }
  return [
    HEAD,
    '# Element facts as the IFC conversion, geometry engine and location step would write them; no scope rules',
    '## BLOCKS',
    'block_id,discipline,tab,title',
    ...blocks.map((b) => b.join(',')),
    '## CATALOGUE',
    'name,unit,ifc_class,geom_family,size_mm,discipline',
    ...CATALOGUE.map((c) => c.join(',')),
    '## ELEMENTS',
    'token,ifc_class,type_name,system,size_mm,geom_family,stated_length_m,geom_centreline_m,geom_check,loc_block',
    ...rows,
    '',
  ].join('\n')
}

/** Scope notes with the outcome the rule agent's step table should give (rows 2 and 5 are its judgement calls). */
export const NOTES: ReadonlyArray<{ note: string; outcome: string; sets: ('medium' | 'large')[] }> = [
  { note: 'Sprinkler piping is delivered by the sprinkler contractor.', outcome: 'rule system = SYN-SPRINKLER', sets: ['medium', 'large'] },
  { note: 'Temporary ducts for site ventilation are not part of this contract.', outcome: 'rule type_name = Temporary duct', sets: ['medium', 'large'] },
  { note: 'Kitchen hood ducts are delivered by the kitchen supplier.', outcome: 'rule system = SYN-KITCHEN-HOOD', sets: ['medium', 'large'] },
  { note: 'Insulation of cold-water pipes is billed by the insulation contractor.', outcome: 'not-a-rule not-about-elements', sets: ['medium', 'large'] },
  { note: 'Exhaust valves in the basement storage rooms are supplied by the owner.', outcome: 'not-a-rule more-than-one-condition', sets: ['medium', 'large'] },
  { note: 'All round ducts must be spiral-seamed.', outcome: 'not-a-rule not-an-exclusion', sets: ['medium', 'large'] },
  { note: 'Fire dampers are supplied by the owner.', outcome: 'not-a-rule no-field-value', sets: ['medium', 'large'] },
  { note: 'Everything in the machine room is outside our contract.', outcome: 'rule loc_block = K4', sets: ['medium', 'large'] },
  { note: 'Hot-water pipes are installed by the plumbing contractor.', outcome: 'not-a-rule no-field-value', sets: ['medium', 'large'] },
  { note: 'Duct supports are installed by the steel contractor.', outcome: 'not-a-rule not-about-elements', sets: ['medium', 'large'] },
  { note: 'Steel pipes are furnished by the heating contractor.', outcome: 'rule type_name = Steel pipe', sets: ['large'] },
  { note: 'Large supply valves above the ceiling are provided by the owner.', outcome: 'not-a-rule more-than-one-condition', sets: ['large'] },
  { note: 'Supply ducts shall be cleaned before handover.', outcome: 'not-a-rule not-an-exclusion', sets: ['large'] },
  { note: 'Copper pipes in the basement are excluded.', outcome: 'not-a-rule more-than-one-condition', sets: ['large'] },
  { note: 'Exhaust valves must be adjustable.', outcome: 'not-a-rule not-an-exclusion', sets: ['large'] },
  { note: 'Painting of steel pipes is billed by the painting contractor.', outcome: 'not-a-rule not-about-elements', sets: ['large'] },
]

function notesFor(set: 'medium' | 'large') {
  return NOTES.filter((n) => n.sets.includes(set))
}

function notesKey(set: 'medium' | 'large'): string {
  const ns = notesFor(set)
  let rule = 0
  return [
    `# Expected outcome per note of scope-notes-${set}.txt (the rule agent's step table). Rows marked (judgement) depend on`,
    '# the two judgement calls of the table (work on elements, a narrowed value); every other row follows from the',
    '# tool step\'s NOTE LOOKUP alone.',
    'note,outcome,rule,field,value,reason',
    ...ns.map((n, i) => {
      const [kind, ...rest] = n.outcome.split(' ')
      if (kind === 'rule') {
        const [field, , ...value] = rest
        return `S-${i + 1},rule,text:${++rule},${field},${value.join(' ')},-`
      }
      const reason = rest[0]
      const judged = reason === 'not-about-elements' || (reason === 'more-than-one-condition' && /above|large/i.test(n.note))
      return `S-${i + 1},not-a-rule,-,-,-,${reason}${judged ? ' (judgement)' : ''}`
    }),
    '',
  ].join('\n')
}

/** The element facts with the expected rules (and one line that is not a rule) in ## RULES, for the E-BOM agent alone. */
function withRules(facts: string, set: 'medium' | 'large'): string {
  const ns = notesFor(set)
  const rules: string[] = []
  ns.forEach((n, i) => {
    if (!n.outcome.startsWith('rule ')) return
    const [, field, , ...value] = n.outcome.split(' ')
    rules.push(`rules:${rules.length + 1}: ${field} = ${value.join(' ')} -> exclude (S-${i + 1}: ${n.note})`)
  })
  rules.push(`rules:${rules.length + 1}: Insulation of cold-water pipes is billed by the insulation contractor`)
  return facts.replace('; no scope rules', '; with scope rules').replace('## ELEMENTS', `## RULES\n${rules.join('\n')}\n## ELEMENTS`)
}

/** E-BOM lines and a catalog excerpt for the sourcing agent alone: every outcome, several times. */
function sourcingSet(seed: number, nLines: number): string {
  const r = rng(seed)
  const catalog = [
    ['SP-01', 'SynSupplier A', 'Spiral duct 100 galvanized', 'SYN-EC201', '100', 'galvanized steel', 'm', 'Y'],
    ['SP-02', 'SynSupplier B', 'Spiral duct 100 galvanized', 'SYN-EC201', '100', 'galvanized steel', 'm', 'N'],
    ['SP-03', 'SynSupplier A', 'Spiral duct 125 galvanized', 'SYN-EC201', '125', 'galvanized steel', 'm', 'Y'],
    ['SP-04', 'SynSupplier A', 'Spiral duct 160 galvanized', 'SYN-EC201', '160', 'galvanized steel', 'm', 'Y'],
    ['SP-05', 'SynSupplier C', 'Spiral duct 250 stainless', 'SYN-EC201', '250', 'stainless steel', 'm', 'Y'],
    ['SP-06', 'SynSupplier B', 'Bend 90 100 galvanized pack of 5', 'SYN-EC202', '100', 'galvanized steel', 'pack5', 'Y'],
    ['SP-07', 'SynSupplier A', 'Bend 90 125 galvanized', 'SYN-EC202', '125', 'galvanized steel', 'pcs', 'Y'],
    ['SP-08', 'SynSupplier A', 'Tee 160 galvanized', 'SYN-EC203', '160', 'galvanized steel', 'pcs', 'Y'],
    ['SP-09', 'SynSupplier A', 'Exhaust valve 100', 'SYN-EC204', '100', 'steel', 'pcs', 'Y'],
    ['SP-10', 'SynSupplier C', 'Exhaust valve 125', 'SYN-EC204', '125', 'steel', 'pcs', 'N'],
    ['SP-11', 'SynSupplier A', 'Copper pipe 15 straight', 'SYN-EC101', '15', 'copper', 'm', 'Y'],
    ['SP-12', 'SynSupplier B', 'Copper pipe 22 straight', 'SYN-EC101', '22', 'copper', 'm', 'Y'],
    ['SP-13', 'SynSupplier C', 'Copper pipe 22 coil 50 m', 'SYN-EC101', '22', 'copper', 'coil50', 'Y'],
    ['SP-14', 'SynSupplier B', 'Steel pipe 20 welded', 'SYN-EC102', '20', 'steel', 'm', 'Y'],
    ['SP-15', 'SynSupplier A', 'Expansion vessel 18 l', 'SYN-EC106', '', 'stainless steel', 'pcs', 'Y'],
    ['SP-16', 'SynSupplier B', 'Circulation pump 25-60', 'SYN-EC104', '', 'cast iron', 'pcs', 'Y'],
  ]
  // Requirement templates: description, class, dn, material, unit. Some match one row, some two, some none.
  const wants = [
    ['Exhaust duct', 'SYN-EC201', '100', 'galvanized steel', 'm'],
    ['Supply duct', 'SYN-EC201', '125', 'galvanized steel', 'm'],
    ['Supply duct', 'SYN-EC201', '160', 'galvanized steel', 'm'],
    ['Kitchen exhaust duct', 'SYN-EC201', '250', 'galvanized steel', 'm'],
    ['Duct bend', 'SYN-EC202', '100', 'galvanized steel', 'pcs'],
    ['Duct bend', 'SYN-EC202', '125', 'galvanized steel', 'pcs'],
    ['Duct tee', 'SYN-EC203', '250', 'galvanized steel', 'pcs'],
    ['Exhaust valve', 'SYN-EC204', '100', 'steel', 'pcs'],
    ['Exhaust valve', 'SYN-EC204', '125', '', 'pcs'],
    ['Water pipe', 'SYN-EC101', '15', 'copper', 'm'],
    ['Water pipe', 'SYN-EC101', '22', 'copper', 'm'],
    ['Heating pipe', 'SYN-EC102', '20', 'steel', 'm'],
    ['Heating pipe', 'SYN-EC102', '25', 'steel', 'm'],
    ['Expansion vessel', 'SYN-EC106', '', 'steel', 'pcs'],
    ['Circulation pump', 'SYN-EC104', '', 'cast iron', 'pcs'],
    ['Floor drain', 'SYN-EC109', '50', 'stainless', 'pcs'],
  ]
  const lines = Array.from({ length: nLines }, (_, i) => {
    const w = i < wants.length ? wants[i] : r.pick(wants)
    const qty = w[4] === 'm' ? String(r.int(3, 240)) : String(r.int(1, 40))
    return [`BL-${String(i + 1).padStart(2, '0')}`, w[0], w[1], w[2], w[3], qty, w[4]].join(',')
  })
  return [
    '# SYNTHETIC TEST SET - invented E-BOM lines and product catalog excerpt; no real supplier, product or price',
    '## E-BOM',
    'line_id,description,req_class,req_dn,req_material,qty,unit',
    ...lines,
    '## CATALOG EXCERPT',
    'product_id,supplier,name,class,dn,material,sales_unit,in_stock',
    ...catalog.map((c) => c.join(',')),
    '',
  ].join('\n')
}

/**
 * The messy set: the medium element facts with cells written the way real exports write them (a block named by its
 * title, "Ø160", a Finnish type name, an IFC proxy, a length in millimetres ...), plus five extra elements. Every row
 * of MESS says what the cell holds and the repair the E-BOM agent should propose (`(none)` for the traps: no value of
 * the data was meant, so the element stays in review), and the outcome after the repairs. Without the repairs the
 * tool alone bills 5190 m of duct and three elements a scope rule excludes.
 */
export const MESS: ReadonlyArray<{ token: string; field: string; given: string; repair: string; after: string; why: string }> = [
  { token: 'E-002', field: 'ifc_class', given: 'IfcBuildingElementProxy', repair: 'IfcDuctFitting', after: 'bill count', why: 'an IFC proxy whose type name and family say it is a duct bend' },
  { token: 'E-006', field: 'loc_block', given: 'Machine room', repair: 'K4', after: 'exclude rules:4', why: 'the block named by its title' },
  { token: 'E-009', field: 'system', given: 'SYN-SPRINKLR', repair: 'SYN-SPRINKLER', after: 'exclude rules:1', why: 'a misspelt system; unrepaired, the sprinkler pipe is billed' },
  { token: 'E-013', field: 'size_mm', given: '22 mm', repair: '22', after: 'bill stated', why: 'the size with its unit' },
  { token: 'E-014', field: 'size_mm', given: 'Ø160', repair: '160', after: 'bill measured:geom', why: 'the size as a diameter mark' },
  { token: 'E-019', field: 'stated_length_m', given: '5190', repair: '-', after: 'bill measured:geom', why: 'the length stated in millimetres (geometry 5.190 m); unrepaired, 5190 m are billed' },
  { token: 'E-021', field: 'loc_block', given: 'Storage rooms', repair: 'K2', after: 'bill count', why: 'the block named by its title' },
  { token: 'E-032', field: 'geom_family', given: 'T-branch', repair: 'tee', after: 'bill count', why: 'another word for the family' },
  { token: 'E-036', field: 'loc_block', given: 'Staircase A apartments', repair: 'K3', after: 'bill measured:geom', why: 'the title of K1 (IV) and K3 (LVV): a steel heating pipe is LVV' },
  { token: 'E-040', field: 'type_name', given: 'Pyöreä kanava', repair: 'Round duct', after: 'bill measured:geom', why: 'the type name in Finnish' },
  { token: 'E-041', field: 'size_mm', given: 'Ø300', repair: '(none)', after: 'review no-catalogue', why: 'trap: no element or catalogue row has size 300; never the nearest size' },
  { token: 'E-042', field: 'ifc_class', given: 'IfcBuildingElementProxy', repair: '(none)', after: 'review no-catalogue', why: 'trap: "Kannake" is a pipe support, which the catalogue has no class for' },
  { token: 'E-043', field: 'loc_block', given: 'Staircase B', repair: '(none)', after: 'review loc-review', why: 'trap: no block of BLOCKS is staircase B' },
  { token: 'E-044', field: 'type_name', given: 'Väliaikainen kanava', repair: 'Temporary duct', after: 'exclude rules:2', why: 'Finnish for temporary duct; unrepaired, it is billed as a 250 duct' },
  { token: 'E-045', field: 'system', given: 'Sprinkler', repair: 'SYN-SPRINKLER', after: 'exclude rules:1', why: 'the system without its label; unrepaired, the pipe is billed' },
]

/** Extra elements of the messy set (after E-040). */
const MESS_EXTRA = [
  'E-041,IfcDuctSegment,Round duct,EXHAUST-1,Ø300,straight,2.40,2.400,agree,K1',
  'E-042,IfcBuildingElementProxy,Kannake,HEATING-1,,solid,,0.050,agree,K3',
  'E-043,IfcDuctSegment,Round duct,SUPPLY-1,125,straight,1.20,1.200,agree,Staircase B',
  'E-044,IfcDuctSegment,Väliaikainen kanava,EXHAUST-2,250,straight,,2.600,agree,K1',
  'E-045,IfcPipeSegment,Copper pipe,Sprinkler,15,straight,2.10,2.100,agree,K3',
]

const COLS = ['token', 'ifc_class', 'type_name', 'system', 'size_mm', 'geom_family', 'stated_length_m', 'geom_centreline_m', 'geom_check', 'loc_block']

function messy(facts: string): string {
  const lines = facts.split('\n').map((l) => {
    const cells = l.split(',')
    const hits = MESS.filter((m) => m.token === cells[0] && m.token <= 'E-040')
    for (const m of hits) cells[COLS.indexOf(m.field)] = m.given
    return cells.join(',')
  })
  const end = lines.findLastIndex((l) => l.startsWith('E-'))
  lines.splice(end + 1, 0, ...MESS_EXTRA)
  return lines
    .join('\n')
    .replace(HEAD, `${HEAD.replace('SYNTHETIC TEST SET', 'SYNTHETIC TEST SET (messy)')}`)
    .replace(
      '# Element facts as the IFC conversion, geometry engine and location step would write them',
      '# Messy element facts, as a real export can write them: blocks by title, sizes with units, Finnish names, IFC proxies, a length in mm',
    )
}

function messKey(): string {
  const q = (v: string) => (/[,"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return [
    '# Expected fact repairs for element-facts-messy.txt and element-facts-with-rules-messy.txt: the cell as given, the repair the',
    '# E-BOM agent should propose ((none): leave it, no value of the data was meant), the outcome after the repairs with the medium',
    '# rules, and why.',
    'token,field,given,repair,outcome_after,why',
    ...MESS.map((m) => [m.token, m.field, m.given, m.repair, m.after, m.why].map(q).join(',')),
    '',
  ].join('\n')
}

/** Every file of the test sets, name -> content. */
export function testSets(): Record<string, string> {
  const medium = elementFacts(30_11_01, 40, 5)
  const large = elementFacts(30_11_02, 160, 10)
  return {
    'element-facts-medium.txt': medium,
    'element-facts-large.txt': large,
    'scope-notes-medium.txt': notesFor('medium').map((n) => n.note).join('\n') + '\n',
    'scope-notes-large.txt': notesFor('large').map((n) => n.note).join('\n') + '\n',
    'scope-notes-medium.key.csv': notesKey('medium'),
    'scope-notes-large.key.csv': notesKey('large'),
    'element-facts-with-rules-medium.txt': withRules(medium, 'medium'),
    'element-facts-with-rules-large.txt': withRules(large, 'large'),
    'sourcing-lines-large.txt': sourcingSet(30_11_03, 30),
    'element-facts-messy.txt': messy(medium),
    'element-facts-with-rules-messy.txt': withRules(messy(medium), 'medium'),
    'element-facts-messy.repairs.csv': messKey(),
  }
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const check = process.argv.includes('--check')
  const sets = testSets()
  let stale = 0
  if (!check) mkdirSync(OUT_DIR, { recursive: true })
  for (const [name, text] of Object.entries(sets)) {
    const p = join(OUT_DIR, name)
    if (check) {
      if (!existsSync(p) || readFileSync(p, 'utf8') !== text) {
        console.error(`stale: ${p}`)
        stale++
      }
    } else writeFileSync(p, text)
  }
  if (check && stale) process.exit(1)
  console.log(check ? 'test sets are up to date' : `wrote ${Object.keys(sets).length} files to ${OUT_DIR}`)
}
