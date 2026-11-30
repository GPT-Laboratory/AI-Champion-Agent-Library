// The tool step in front of the ifc-ebom-compiler (own design, deterministic, no I/O). Run by the app before every
// Try It Out job of that agent (src/lib/server/tryitout/preRunStep.ts), so the model decides nothing a lookup can
// decide. ELEMENTS gets four columns, each the answer of one part of the SKILL.md step table, worked out with the same
// rules as decideElement in ./ebomJoin:
// - `excluded_by`: the id of the first scope rule whose field holds exactly its value on that row, or `-` (step 1);
// - `block_known`: Y when loc_block is a block id of BLOCKS, N when it is `review` or unknown (step 2);
// - `catalogue_match`: the one CATALOGUE name with the same ifc_class, geom_family and size_mm, `none` or `several`
//   (steps 3 and 4);
// - `qty_source`: for a single match, `count` (unit kpl), `stated` or `geom` (the length to copy), `zero` (zero or
//   negative) or `unsettled` (no stated length, readings do not agree); `-` without a single match (steps 5 to 10).
// A section `## RULES NOT TIED TO DATA` lists the rule lines that are not in the rule shape or name no ELEMENTS column
// (or `none`); a well-formed rule that matches no element is tied, it just excludes nothing.
// Then the whole answer, for the model to copy (live runs showed a small model overruling the columns, e.g. billing or
// reviewing an element whose excluded_by holds a rule id): `## CLASS DECISIONS`, the class row of every element as
// the result table, and `## REVIEW ITEMS`, the review table (or `none`), both from classRows/reviewItems.
// For the model's own work, the fact repairs (./repairs.ts): `## FACTS TO CHECK`, the cells a lookup can tell are not
// in the form the data uses (or `none`), and `## KNOWN VALUES`, the values a repair may name.
// `## RULES` is left as it is. Tool columns or tool sections already in the upload are replaced, never trusted.
// An upload the helper cannot read is returned unchanged (null).
import { EbomError, RESULT_COLS, classRows, parseUpload, reviewItems, toMicro, type ElementRow, type Upload } from './ebomJoin'
import { factsToCheck, flagLine, knownValueLines } from './repairs'

export const EXCLUDED_BY = 'excluded_by'
export const TOOL_COLUMNS = [EXCLUDED_BY, 'block_known', 'catalogue_match', 'qty_source'] as const
export const UNTIED_HEADING = 'RULES NOT TIED TO DATA'
export const DECISIONS_HEADING = 'CLASS DECISIONS'
export const REVIEW_HEADING = 'REVIEW ITEMS'
export const FLAGS_HEADING = 'FACTS TO CHECK'
export const KNOWN_HEADING = 'KNOWN VALUES'
const TOOL_SECTIONS = [UNTIED_HEADING, FLAGS_HEADING, KNOWN_HEADING, DECISIONS_HEADING, REVIEW_HEADING]

const mdTable = (cols: readonly string[], rows: string[][]): string[] => [
  `| ${cols.join(' | ')} |`,
  `|${cols.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${r.join(' | ')} |`),
]

export interface PreparedUpload {
  text: string
  /** One line for the progress feed. */
  note: string
}

const heading = (l: string): string | null => (/^##\s/.test(l.trim()) ? l.trim().replace(/^##\s+/, '').trim().toUpperCase() : null)

/** The four tool columns of one element. */
export function toolColumns(e: ElementRow, u: Upload): Record<(typeof TOOL_COLUMNS)[number], string> {
  const excluded = u.rules.find((r) => e[r.field as keyof ElementRow] === r.value)?.id ?? '-'
  const blockKnown = e.loc_block !== 'review' && u.blocks.some((b) => b.block_id === e.loc_block) ? 'Y' : 'N'
  const hits = u.catalogue.filter((c) => c.ifc_class === e.ifc_class && c.geom_family === e.geom_family && c.size_mm === e.size_mm)
  const match = hits.length === 0 ? 'none' : hits.length > 1 ? 'several' : hits[0].name
  let qty = '-'
  if (hits.length === 1) {
    if (hits[0].unit === 'kpl') qty = 'count'
    else if (e.stated_length_m !== '') qty = toMicro(e.stated_length_m) <= 0n ? 'zero' : 'stated'
    else if (e.geom_check === 'agree') qty = toMicro(e.geom_centreline_m || '0') <= 0n ? 'zero' : 'geom'
    else qty = 'unsettled'
  }
  return { excluded_by: excluded, block_known: blockKnown, catalogue_match: match, qty_source: qty }
}

export function prepareEbomUpload(text: string): PreparedUpload | null {
  const src = text.replace(/\r\n?/g, '\n').split('\n')
  // Drop tool sections the upload brought along, so the helper reads the upload as it will be sent.
  const kept: string[] = []
  let skipping = false
  for (const l of src) {
    const h = heading(l)
    if (h !== null) skipping = TOOL_SECTIONS.includes(h)
    if (!skipping) kept.push(l)
  }
  let u: Upload
  try {
    u = parseUpload(kept.join('\n'))
  } catch (e) {
    if (e instanceof EbomError) return null
    throw e
  }
  const byToken = new Map(u.elements.map((e) => [e.token, toolColumns(e, u)]))
  const rows = classRows(u)
  const review = reviewItems(rows)
  const flags = factsToCheck(u)
  const untied = () => [
    `## ${UNTIED_HEADING}`,
    ...(u.untiedRules.length ? u.untiedRules : ['none']),
    `## ${FLAGS_HEADING}`,
    '# Written by a tool before the run: cells not in the form the data uses. Your work: see Fact repairs in the skill.',
    ...(flags.length ? flags.map(flagLine) : ['none']),
    `## ${KNOWN_HEADING}`,
    '# Written by a tool before the run: the only values a fact repair may name.',
    ...knownValueLines(u),
    `## ${DECISIONS_HEADING}`,
    '# Written by a tool before the run: the class row of every element (the step table, worked out). Copy the table, unchanged, into the result under ## E-BOM class rows.',
    ...mdTable(RESULT_COLS, rows.map((r) => RESULT_COLS.map((c) => r[c]))),
    `## ${REVIEW_HEADING}`,
    '# Written by a tool before the run. Copy it, unchanged, into the result under ## Review items.',
    ...(review.length ? mdTable(['where', 'members', 'kind', 'what'], review.map((i) => [i.where, i.members, i.kind, i.what])) : ['none']),
  ]

  const out: string[] = []
  let section: string | null = null
  let header: string[] | null = null
  let drop: number[] = []
  for (const l of kept) {
    const h = heading(l)
    if (h !== null) {
      if (section === 'ELEMENTS') out.push(...untied())
      out.push(l)
      section = h
      continue
    }
    if (section !== 'ELEMENTS' || l.trim() === '' || l.trim().startsWith('#')) {
      out.push(l)
      continue
    }
    const cells = l.split(',').map((c) => c.trim())
    if (!header) {
      header = cells
      drop = header.flatMap((c, i) => ((TOOL_COLUMNS as readonly string[]).includes(c) ? [i] : []))
      out.push([...header.filter((_, i) => !drop.includes(i)), ...TOOL_COLUMNS].join(','))
      continue
    }
    const tool = byToken.get(cells[header.indexOf('token')])
    out.push([...cells.filter((_, i) => !drop.includes(i)), ...TOOL_COLUMNS.map((c) => tool?.[c] ?? '-')].join(','))
  }
  if (section === 'ELEMENTS') {
    while (out.length && out[out.length - 1].trim() === '') out.pop()
    out.push(...untied())
  }
  const excluded = u.elements.filter((e) => byToken.get(e.token)!.excluded_by !== '-').map((e) => `${e.token} ${byToken.get(e.token)!.excluded_by}`)
  const note =
    `tool step: excluded_by, block_known, catalogue_match and qty_source worked out for ${u.elements.length} elements from ${u.rules.length} ${u.rules.length === 1 ? 'rule' : 'rules'}` +
    `${excluded.length ? ` (excluded: ${excluded.join(', ')})` : ' (none excluded)'}; ${u.untiedRules.length} not tied to data; ` +
    `${flags.length} ${flags.length === 1 ? 'fact' : 'facts'} to check; class rows written for the model to copy: ${(['bill', 'exclude', 'review'] as const).map((o) => `${rows.filter((r) => r.outcome === o).length} ${o}`).join(', ')}`
  return { text: out.join('\n') + (text.endsWith('\n') ? '\n' : ''), note }
}
