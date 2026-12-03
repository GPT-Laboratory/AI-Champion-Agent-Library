// The hand-overs of the agent pipelines (docs/adding-a-pipeline.md). Client-safe, pure, no I/O. A pipeline
// (data/pipelines/<slug>/pipeline.yaml) is agents with one hand-over between each pair; a hand-over is a tool step plus
// a human gate, described here as data so the generic runner (src/lib/components/PipelineRunner.svelte) can show it:
// - `fields`: what the visitor reviews and may edit at the gate (text boxes and choices), each with a default worked
//   out from the step just run; changing a field resets the fields after it to their defaults;
// - `build`: the next agent's input file from the field values, or the problems that stop the hand-over;
// - optional `startFields` (shown with the pipeline's inputs) and `skipsPrevious` (the agent before the gate is
//   skipped and the gate passes at once, e.g. when the data already has the rules step 1 would write).
// A new hand-over is one entry of HANDOVERS; `result-as-input` needs no code at all.
import { parseUpload } from '../ebom/ebomJoin'
import { applyRepairs, checkRepairs, parseRepairLines, parseRepairTable, repairLine, type Repair } from '../ebom/repairs'
import {
  differingTokens,
  ebomLinesCsv,
  ebomUpload,
  existingRules,
  rulesOfResult,
  sourcingInput,
  sourcingUpload,
  type RulesChoice,
  type RowsSource,
  type SourcingHandOver,
} from './rulesToMbom'
import { clashFindings, findingsTable, findingsView, readFindings, rfiUpload, toComplete, type ClashRowsSource } from './clashesToRfis'
import { differingClashes } from '../clash/clashClassify'
import { parseClashCsv } from '../clash/clashPatterns'

/** What a hand-over sees: the pipeline's data, the start fields, the step just run and the pipeline's data files. */
export interface GateContext {
  /** The first agent's input file as the visitor chose it (example or own file). */
  data: string
  /** Values of the start fields (by field id). */
  start: Record<string, string>
  /** The agent step just run (before this gate). */
  prev: {
    slug: string
    task: string
    /** The input file it got. */
    input: string
    /** Its main result file (result.md), '' when it was skipped or wrote none. */
    result: string
    skipped: boolean
  }
  /** The pipeline's data files (pipeline.yaml `files`), name -> text. */
  files: Record<string, string>
}

export type Values = Record<string, string>

/** Text shown with a field or a gate: paragraphs, a monospace list, and warnings (red, not blocking). */
export interface Messages {
  info?: string[]
  list?: string[]
  warnings?: string[]
}

export interface GateField {
  /** Unique within the pipeline; the page uses `pipeline-<id>` as the element id and the radio name. */
  id: string
  kind: 'text' | 'choice'
  label: (ctx: GateContext, v: Values) => string
  /** For kind 'choice'. */
  options?: { value: string; label: string }[]
  /** The default, from the context and the fields before this one. */
  initial: (ctx: GateContext, v: Values) => string
  /** Hidden fields keep their value but are not shown (default: shown). */
  show?: (ctx: GateContext, v: Values) => boolean
  messages?: (ctx: GateContext, v: Values) => Messages
  placeholder?: string
}

/** The next agent's input, or why there is none. */
export interface Built {
  fileName: string
  /** '' when nothing can be handed over (then `problems` says why and the gate cannot be approved). */
  text: string
  problems: string[]
  /**
   * Files to view at the gate, e.g. the next agent's input with its reference data. Collapsed unless `open`; worked out
   * again on every edit like the rest of `build`, so a view of the edited fields follows the edits.
   */
  views?: { label: string; text: string; open?: boolean }[]
}

export interface HandOver {
  id: string
  /** The gate's heading, e.g. "Tool: rules into the element facts". */
  title: string
  /** Data files of the pipeline it reads (pipeline.yaml `files`); the loader refuses a pipeline without them. */
  needs?: string[]
  /** Agents it can follow and precede; the loader refuses another order. Omitted: any agent. */
  from?: string
  to?: string
  /** Fields shown with the pipeline's inputs (ctx.prev is empty there). */
  startFields?: GateField[]
  /** True when the agent before this gate is skipped; the gate then passes with its defaults. */
  skipsPrevious?: (ctx: GateContext) => boolean
  /** Shown at the top of the gate. */
  notes?: (ctx: GateContext, v: Values) => Messages
  fields: GateField[]
  build: (ctx: GateContext, v: Values) => Built
}

/** The defaults of fields in order (each may read the ones before it). */
export function initialValues(fields: GateField[], ctx: GateContext, given: Values = {}): Values {
  const v: Values = { ...given }
  for (const f of fields) v[f.id] = f.initial(ctx, v)
  return v
}

/** `v` with field `id` set and every field after it back to its default. */
export function setField(fields: GateField[], ctx: GateContext, v: Values, id: string, value: string): Values {
  const at = fields.findIndex((f) => f.id === id)
  const out: Values = { ...v, [id]: value }
  for (const f of fields.slice(at + 1)) out[f.id] = f.initial(ctx, out)
  return out
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// ------------------------------------------------------------------ generic: the result as the next input

/** The previous agent's result, editable, as the next agent's input file. Works between any two agents. */
export const resultAsInput: HandOver = {
  id: 'result-as-input',
  title: 'Tool: the result handed on as the next input',
  fields: [
    {
      id: 'result-text',
      kind: 'text',
      label: () => 'The result of the step above, handed to the next agent as its input file; edit if needed',
      initial: (ctx) => ctx.prev.result,
    },
  ],
  build: (_ctx, v) =>
    v['result-text'].trim() === ''
      ? { fileName: 'previous-result.md', text: '', problems: ['the result is empty: nothing to hand over'] }
      : { fileName: 'previous-result.md', text: v['result-text'].endsWith('\n') ? v['result-text'] : `${v['result-text']}\n`, problems: [] },
}

// ------------------------------------------------------------------ rules-to-mbom, gate 1: rules into the facts

const rulesChoice = (ctx: GateContext): RulesChoice => (existingRules(ctx.data).length > 0 ? ((ctx.start['rules'] as RulesChoice) ?? 'add') : 'add')

/** Scope Rule Drafter -> IFC EBOM Compiler: the (edited) `## RULES` lines spliced into the element facts. */
export const rulesIntoFacts: HandOver = {
  id: 'rules-into-facts',
  title: 'Tool: rules into the element facts',
  from: 'scope-rule-drafter',
  to: 'ifc-ebom-compiler',
  startFields: [
    {
      id: 'rules',
      kind: 'choice',
      show: (ctx) => existingRules(ctx.data).length > 0,
      label: (ctx) => {
        const n = existingRules(ctx.data).length
        return `The data already has ${n} scope ${n === 1 ? 'rule' : 'rules'}`
      },
      options: [
        { value: 'add', label: 'Keep them and add the new ones' },
        { value: 'replace', label: 'Replace them with the new ones' },
        { value: 'mine', label: 'Use only them (skip step 1)' },
      ],
      initial: () => 'add',
    },
  ],
  skipsPrevious: (ctx) => rulesChoice(ctx) === 'mine',
  fields: [
    {
      id: 'rules-edit',
      kind: 'text',
      label: (ctx) => {
        const c = rulesChoice(ctx)
        return `Scope rules for the E-BOM (${c === 'replace' ? 'they replace the data’s own rules' : existingRules(ctx.data).length ? 'added to the data’s own rules' : 'added to the data'}); edit if needed, one per line`
      },
      initial: (ctx) => (ctx.prev.skipped ? '' : rulesOfResult(ctx.prev.result).join('\n')),
      messages: (_ctx, v) => ({
        info: [
          v['rules-edit'].trim() === ''
            ? 'No rules: the E-BOM agent runs on the data as it is.'
            : 'The tool puts these lines into the ## RULES section of the element facts; a tool step before the next run works out which elements they exclude.',
        ],
      }),
    },
  ],
  build: (ctx, v) => ({ fileName: 'element-facts-with-rules.txt', text: ebomUpload(ctx.data, v['rules-edit'].split('\n'), rulesChoice(ctx)), problems: [] }),
}

// ------------------------------------------------------------------ rules-to-mbom, gate 2: E-BOM lines for sourcing

export const MAPPING_FILE = 'designation-mapping.csv'
export const CATALOG_FILE = 'catalog-excerpt.csv'

/** The repair lines checked against the E-BOM input: the accepted repairs and the refused lines with the reason. */
function repairCheck(ctx: GateContext, v: Values): { accepted: Repair[]; refused: string[] } {
  const { repairs, problems } = parseRepairLines(v['repairs'] ?? '')
  try {
    const checked = checkRepairs(parseUpload(ctx.prev.input), repairs)
    return {
      accepted: checked.filter((c) => c.problem === null).map((c) => c.repair),
      refused: [...problems, ...checked.filter((c) => c.problem !== null).map((c) => `${repairLine(c.repair)}: ${c.problem}`)],
    }
  } catch {
    return { accepted: [], refused: ['the E-BOM input cannot be read'] }
  }
}

/** The lines the ebom-join tool joins with the chosen rows (and, with the tool's rows, the accepted repairs). */
function joined(ctx: GateContext, v: Values): SourcingHandOver {
  const rows = (v['rows'] as RowsSource) ?? 'tool'
  const input = rows === 'tool' ? applyRepairs(ctx.prev.input, repairCheck(ctx, v).accepted) : ctx.prev.input
  return sourcingInput(input, ctx.prev.result, ctx.files[MAPPING_FILE] ?? '', ctx.files[CATALOG_FILE] ?? '', '3', rows)
}

/** IFC EBOM Compiler -> Product Sourcing: class rows (the tool's, with the agent's fact repairs) joined into E-BOM lines. */
export const ebomLinesForSourcing: HandOver = {
  id: 'ebom-lines-for-sourcing',
  title: 'Tool: E-BOM lines for sourcing',
  from: 'ifc-ebom-compiler',
  to: 'product-sourcing-mbom',
  needs: [MAPPING_FILE, CATALOG_FILE],
  notes: (ctx) => {
    const d = differingTokens(ctx.prev.input, ctx.prev.result)
    return d !== null && d.length === 0 ? { info: ['The agent’s E-BOM class rows match the tool’s on every cell.'] } : {}
  },
  fields: [
    {
      id: 'rows',
      kind: 'choice',
      show: (ctx) => {
        const d = differingTokens(ctx.prev.input, ctx.prev.result)
        return d === null || d.length > 0
      },
      label: (ctx) => {
        const d = differingTokens(ctx.prev.input, ctx.prev.result)
        return d === null
          ? 'The agent’s E-BOM class rows cannot be read.'
          : `The agent’s E-BOM class rows differ from the tool’s on ${plural(d.length, 'element')} (${d.join(', ')}); see the tool check above.`
      },
      options: [
        { value: 'tool', label: 'Hand over the tool’s class rows (recommended)' },
        { value: 'agent', label: 'Hand over the agent’s class rows as they are' },
      ],
      initial: () => 'tool',
    },
    {
      id: 'repairs',
      kind: 'text',
      show: (_ctx, v) => v['rows'] === 'tool',
      label: (ctx, v) =>
        `Fact repairs proposed by the E-BOM agent (${repairCheck(ctx, v).accepted.length} accepted by the tool), applied before the tool works out its class rows; edit or delete lines, one per line`,
      placeholder: 'No repairs. Shape: E-006: loc_block = K4 (block named by its title)',
      initial: (ctx) => (parseRepairTable(ctx.prev.result) ?? []).map(repairLine).join('\n'),
      messages: (ctx, v) => ({ warnings: repairCheck(ctx, v).refused.map((r) => `Not applied: ${r}`) }),
    },
    {
      id: 'lines',
      kind: 'text',
      show: (ctx, v) => joined(ctx, v).text !== '',
      label: () => 'E-BOM lines for Product Sourcing (CSV); edit if needed (changing the fields above resets them)',
      initial: (ctx, v) => {
        const h = joined(ctx, v)
        return h.text ? ebomLinesCsv(h.lines) : ''
      },
      messages: (ctx, v) => {
        const h = joined(ctx, v)
        if (h.problems.length) return {}
        return {
          info: [
            `The ebom-join tool joined the ${v['rows'] === 'agent' ? 'agent’s' : 'tool’s'} E-BOM class rows into ${plural(h.lines.length, 'line')} (block and designation, metres rounded up to whole 3 m sticks) and mapped each to a product class, size and material.`,
          ],
          list: h.lines.map(
            (l) => `${l.line_id}: ${l.designation} in ${l.block}, ${l.qty} ${l.unit}${l.stickRounded ? ` (measured ${l.measured} m)` : ''} → ${l.req_class}, DN ${l.req_dn}, ${l.req_material}`,
          ),
          warnings: h.unmapped.length ? [`Not handed over (no product mapping): ${h.unmapped.join(', ')}`] : [],
        }
      },
    },
  ],
  build: (ctx, v) => {
    const h = joined(ctx, v)
    if (h.problems.length) return { fileName: '', text: '', problems: [`Nothing can be handed over: ${h.problems.join('; ')}`] }
    const up = sourcingUpload(v['lines'], ctx.files[CATALOG_FILE] ?? '', h.text.split('\n')[0])
    return {
      fileName: 'ebom-lines-and-catalog.txt',
      text: up.text,
      problems: up.problems,
      views: [
        { label: 'View the Product Sourcing input: these lines and the catalog excerpt they are matched against', text: up.text || h.text },
        { label: 'View the designation mapping (designation to product class, size and material)', text: `## DESIGNATION MAPPING\n${(ctx.files[MAPPING_FILE] ?? '').trim()}` },
      ],
    }
  },
}

// ------------------------------------------------------------------ clashes-to-rfis: findings for the RFI agent

const clashDiff = (ctx: GateContext): string[] | null => {
  try {
    return differingClashes(parseClashCsv(ctx.prev.input), ctx.prev.result)
  } catch {
    return null
  }
}
const clashSource = (v: Values): ClashRowsSource => (v['clash-rows'] as ClashRowsSource) ?? 'tool'

/** Clash Prioritization -> RFI Generation: the per-clash rows (the tool's by default) grouped into findings. */
export const clashFindingsForRfis: HandOver = {
  id: 'clash-findings-for-rfis',
  title: 'Tool: clash findings for the RFIs',
  from: 'clash-prioritization',
  to: 'rfi-generation-from-findings',
  notes: (ctx) => {
    const d = clashDiff(ctx)
    return d !== null && d.length === 0 ? { info: ['The agent’s per-clash rows match the tool’s on every clash.'] } : {}
  },
  fields: [
    {
      id: 'clash-rows',
      kind: 'choice',
      show: (ctx) => {
        const d = clashDiff(ctx)
        return d === null || d.length > 0
      },
      label: (ctx) => {
        const d = clashDiff(ctx)
        return d === null
          ? 'The agent’s per-clash rows cannot be read (one row per clash, in report order).'
          : `The agent’s per-clash rows differ from the tool’s on ${plural(d.length, 'clash', 'clashes')} (${d.join(', ')}): status, priority, resolution type or responsible discipline.`
      },
      options: [
        { value: 'tool', label: 'Use the tool’s rows (recommended)' },
        { value: 'agent', label: 'Use the agent’s rows as they are' },
      ],
      initial: () => 'tool',
    },
    {
      id: 'findings',
      kind: 'text',
      show: (ctx, v) => clashFindings(ctx.prev.input, ctx.prev.result, clashSource(v)).problems.length === 0,
      label: () =>
        'Findings for the RFI agent, one per line. Write the open questions and owners where the tool could not; edit or delete rows. Changing the choice above resets this table.',
      initial: (ctx, v) => {
        const f = clashFindings(ctx.prev.input, ctx.prev.result, clashSource(v))
        return f.problems.length ? '' : findingsTable(f.findings)
      },
      messages: (ctx, v) => {
        const f = clashFindings(ctx.prev.input, ctx.prev.result, clashSource(v))
        if (f.problems.length) return {}
        const open = f.findings.flatMap((x) => x.clash_ids)
        const closed = f.rows.filter((r) => !open.includes(r.clash_id)).map((r) => r.clash_id)
        const kept = new Set(readFindings(v['findings'] ?? '').rows.map((r) => r.finding_id))
        const findingOf = (ids: string[]) => {
          const id = f.findings.find((x) => x.clash_ids.join() === ids.join())?.finding_id ?? '?'
          return kept.has(id) ? id : `${id} (deleted here)`
        }
        return {
          info: [
            `The clash-patterns tool grouped the ${plural(open.length, 'open clash', 'open clashes')} of the ${clashSource(v) === 'agent' ? 'agent’s' : 'tool’s'} rows into ${plural(f.findings.length, 'finding')}: open clashes that share an element are one finding, with the highest priority among them.${closed.length ? ` Closed clashes are not handed over: ${closed.join(', ')}.` : ''}`,
          ],
          list: f.groups.map((g) => `${findingOf(g.clash_ids)}: ${g.clash_ids.join(', ')} share ${g.shared_element} (${g.priority})`),
          warnings: toComplete(readFindings(v['findings'] ?? '').rows),
        }
      },
    },
  ],
  build: (ctx, v) => {
    const f = clashFindings(ctx.prev.input, ctx.prev.result, clashSource(v))
    if (f.problems.length) return { fileName: '', text: '', problems: [`Nothing can be handed over: ${f.problems.join('; ')}`] }
    const up = rfiUpload(v['findings'] ?? '')
    return {
      fileName: 'findings.txt',
      text: up.text,
      problems: up.problems,
      views: [{ label: 'View the findings as they will be handed over, what you changed, and the pattern groups', text: findingsView(f, v['findings'] ?? ''), open: true }],
    }
  },
}

/** Every hand-over a pipeline.yaml may name, by id. A Map, so an id such as "constructor" never reaches a prototype. */
export const HANDOVERS: ReadonlyMap<string, HandOver> = new Map([resultAsInput, rulesIntoFacts, ebomLinesForSourcing, clashFindingsForRfis].map((h) => [h.id, h]))
