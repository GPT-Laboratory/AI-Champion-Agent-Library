<script lang="ts">
  // Runs any agent pipeline (docs/pipelines.md, docs/adding-a-pipeline.md) in the browser: each agent step is an
  // ordinary Try It Out job (src/lib/tryItOut.ts, unchanged), and between two agents a hand-over of
  // src/lib/pipeline/handovers.ts: a tool step whose fields the visitor reviews and may edit before approving it.
  // Nothing runs without a click. The page draws the fields from the hand-over's description; it knows no agent.
  import { untrack } from 'svelte'
  import { submitJob, subscribeProgress, type JobEvent, type JobStatus } from '$lib/tryItOut'
  import { fetchJobCheck, fetchResultFiles, saveBytes, type ResultBundle } from '$lib/tryItOutResult'
  import type { JobCheck } from '$lib/tryItOutCheck'
  import { XLSX_MIME } from '$lib/xlsx'
  import ResultView from './ResultView.svelte'
  import PipelineFlowchart from './PipelineFlowchart.svelte'
  import { pipelineFlow } from '$lib/pipeline/pipelineFlow'
  import { HANDOVERS, initialValues, setField, type Built, type GateContext, type GateField, type HandOver, type Messages, type Values } from '$lib/pipeline/handovers'

  interface Step {
    slug: string
    title: string
    label: string
    task: string
    taskLabel?: string
    fileLabel?: string
    runnable: boolean
  }
  interface Props {
    pipeline: {
      steps: Step[]
      handovers: string[]
      taskHint?: string
      data: { name: string; text: string }
      files: { name: string; label: string; text: string }[]
    }
  }
  let { pipeline }: Props = $props()
  const p = untrack(() => pipeline)
  const gates: HandOver[] = p.handovers.map((id) => {
    const h = HANDOVERS.get(id)
    if (!h) throw new Error(`unknown hand-over ${id}`)
    return h
  })
  const fileMap: Record<string, string> = Object.fromEntries(p.files.map((f) => [f.name, f.text]))
  const startFields: GateField[] = gates.flatMap((g) => g.startFields ?? [])

  type RunStatus = JobStatus | 'waiting' | 'skipped'
  interface Run {
    status: RunStatus
    jobId: string | null
    events: JobEvent[]
    error: string | null
    files: ResultBundle | 'loading' | 'unavailable' | null
    check: JobCheck | null
  }
  interface Input {
    fileName: string
    text: string
    task: string
  }
  const blank = (): Run => ({ status: 'waiting', jobId: null, events: [], error: null, files: null, check: null })
  const blanks = <T,>(n: number, f: () => T): T[] => Array.from({ length: n }, f)

  // Inputs
  let task = $state(p.steps[0].task)
  let useExample = $state(true)
  let ownFile = $state<{ name: string; text: string } | null>(null)
  let data = $derived(useExample || !ownFile ? p.data : ownFile)
  const startCtx = (start: Values): GateContext => ({ data: data.text, start, files: fileMap, prev: { slug: '', task: '', input: '', result: '', skipped: false } })
  let startValues = $state<Values>(initialValues(startFields, untrack(() => startCtx({}))))

  // Progress
  type Phase = 'input' | 'running' | 'gate' | 'done' | 'stopped'
  let phase = $state<Phase>('input')
  let gateAt = $state<number | null>(null)
  let runs = $state<Run[]>(blanks(p.steps.length, blank))
  let inputs = $state<(Input | null)[]>(blanks(p.steps.length, () => null))
  let values = $state<Values[]>(blanks(gates.length, () => ({})))
  let passed = $state<(Built | null)[]>(blanks(gates.length, () => null))
  let stopReason = $state<string | null>(null)
  let unsubscribe: (() => void) | null = null

  const allRunnable = p.steps.every((s) => s.runnable)
  const STATUS_TEXT: Record<RunStatus, string> = {
    waiting: 'Not started',
    skipped: 'Skipped',
    queued: 'Queued',
    running: 'Running',
    succeeded: 'Done',
    failed: 'Failed',
  }
  const CHECK_LABEL: Record<JobCheck['status'], string> = {
    match: 'Checked by tool: matches',
    differences: 'Checked by tool: differences found',
    'not-checked': 'Not checked by tool',
  }
  const CHECK_STYLE: Record<JobCheck['status'], string> = {
    match: 'border-green-200 bg-green-50 text-green-900',
    differences: 'border-yellow-200 bg-yellow-50 text-yellow-900',
    'not-checked': 'border-gray-200 bg-gray-50 text-gray-800',
  }

  function mainResult(r: Run): string | null {
    if (!r.files || typeof r.files !== 'object') return null
    return r.files.texts.find((t) => /^result\.(md|txt)$/i.test(t.name))?.text ?? null
  }

  /** What hand-over g sees: the pipeline's data and start fields, the agent step before it, the data files. */
  function ctxFor(g: number): GateContext {
    const r = runs[g]
    const inp = inputs[g]
    return {
      data: data.text,
      start: startValues,
      files: fileMap,
      prev: { slug: p.steps[g].slug, task: inp?.task ?? '', input: inp?.text ?? '', result: r.status === 'skipped' ? '' : (mainResult(r) ?? ''), skipped: r.status === 'skipped' },
    }
  }
  let gateBuilt: Built | null = $derived(gateAt === null ? null : gates[gateAt].build(ctxFor(gateAt), values[gateAt]))
  let skipsFirst = $derived(gates[0]?.skipsPrevious?.(startCtx(startValues)) ?? false)

  // The live flowchart beside the steps (docs/pipelines.md, "Live flowchart"): every stage with where the run is now.
  let flowStages = $derived(
    pipelineFlow({
      steps: p.steps,
      gates: gates.map((g) => g.title),
      phase,
      runs: runs.map((r) => ({ status: r.status, check: r.check?.status ?? null })),
      gateAt,
      passed: passed.map(Boolean),
      stopReason,
    }),
  )

  /** One agent step as a Try It Out job: submit, follow it to the end, then load its files and tool check. */
  async function runStep(i: number): Promise<boolean> {
    const inp = inputs[i]!
    runs[i] = { ...blank(), status: 'queued' }
    let jobId: string
    try {
      jobId = (await submitJob(p.steps[i].slug, inp.task, new File([inp.text], inp.fileName, { type: 'text/plain' }))).jobId
    } catch (err) {
      runs[i] = { ...runs[i], status: 'failed', error: err instanceof Error ? err.message : 'the job could not be started' }
      return false
    }
    runs[i].jobId = jobId
    await new Promise<void>((resolve) => {
      let done = false
      unsubscribe = subscribeProgress(jobId, (u) => {
        if (done) return
        runs[i].status = u.status
        runs[i].events = u.events
        runs[i].error = u.error
        if (u.status === 'succeeded' || u.status === 'failed') {
          done = true
          queueMicrotask(() => {
            unsubscribe?.()
            unsubscribe = null
          })
          resolve()
        }
      })
    })
    if (runs[i].status !== 'succeeded') return false
    runs[i].files = 'loading'
    const [files, check] = await Promise.all([fetchResultFiles(jobId), fetchJobCheck(jobId)])
    runs[i].files = files ?? 'unavailable'
    runs[i].check = check
    return mainResult(runs[i]) !== null
  }

  /** Hand-over g approved (or passed): its build is the next agent's input. */
  function pass(g: number, b: Built) {
    passed[g] = b
    inputs[g + 1] = { fileName: b.fileName, text: b.text, task: p.steps[g + 1].task }
  }

  /** Runs agent k and the steps after it until a gate waits for the visitor, a step fails, or the pipeline is done. */
  async function runFrom(k: number) {
    phase = 'running'
    for (;;) {
      const gate = gates[k] as HandOver | undefined
      const skip = gate?.skipsPrevious?.(ctxFor(k)) ?? false
      if (skip) runs[k] = { ...blank(), status: 'skipped' }
      else if (!(await runStep(k))) {
        phase = 'stopped'
        return
      }
      if (!gate) {
        phase = 'done'
        return
      }
      values[k] = initialValues(gate.fields, ctxFor(k))
      if (!skip) {
        gateAt = k
        phase = 'gate'
        return
      }
      const b = gate.build(ctxFor(k), values[k])
      if (!b.text) {
        stopReason = b.problems.join('; ') || 'nothing to hand over'
        phase = 'stopped'
        return
      }
      pass(k, b)
      k++
    }
  }

  function start() {
    inputs[0] = { fileName: data.name, text: data.text, task }
    void runFrom(0)
  }

  async function approve() {
    const g = gateAt
    if (g === null || !gateBuilt?.text) return
    pass(g, gateBuilt)
    gateAt = null
    await runFrom(g + 1)
  }

  function startOver() {
    unsubscribe?.()
    unsubscribe = null
    runs = blanks(p.steps.length, blank)
    inputs = blanks(p.steps.length, () => null)
    values = blanks(gates.length, () => ({}))
    passed = blanks(gates.length, () => null)
    gateAt = null
    stopReason = null
    phase = 'input'
  }

  async function pickFile(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0]
    if (!f) return
    ownFile = { name: f.name, text: await f.text() }
    useExample = false
  }

  $effect(() => () => unsubscribe?.())

  // A view marked `open` starts open; after that the visitor's own open/close is kept while the view follows the edits.
  function openAtFirst(node: HTMLDetailsElement, open: boolean | undefined) {
    if (open) node.open = true
  }
</script>

{#snippet messages(m: Messages, testid: string)}
  {#each m.info ?? [] as t}<p class="mt-2">{t}</p>{/each}
  {#if m.list && m.list.length > 0}
    <ul class="mt-2 list-disc pl-5 font-mono text-xs">{#each m.list as t}<li>{t}</li>{/each}</ul>
  {/if}
  {#if m.warnings && m.warnings.length > 0}
    <ul class="mt-1 list-disc pl-5 text-xs text-red-700" data-testid={testid}>{#each m.warnings as t}<li>{t}</li>{/each}</ul>
  {/if}
{/snippet}

{#snippet field(f: GateField, ctx: GateContext, v: Values, disabled: boolean, set: (id: string, value: string) => void)}
  {#if !f.show || f.show(ctx, v)}
    {#if f.kind === 'choice'}
      <fieldset class="mt-3" {disabled}>
        <legend class="text-xs font-semibold text-gray-700" data-testid={`pipeline-${f.id}-label`}>{f.label(ctx, v)}</legend>
        {#each f.options ?? [] as o}
          <label class="mt-1 flex items-center gap-2 text-sm text-gray-900">
            <input type="radio" name={`pipeline-${f.id}`} checked={v[f.id] === o.value} onchange={() => set(f.id, o.value)} />
            {o.label}
          </label>
        {/each}
      </fieldset>
    {:else}
      <label for={`pipeline-${f.id}`} class="mt-3 block text-xs font-semibold text-gray-700">{f.label(ctx, v)}</label>
      <textarea
        id={`pipeline-${f.id}`}
        rows={Math.max(3, (v[f.id] ?? '').split('\n').length + 1)}
        {disabled}
        placeholder={f.placeholder}
        class="mt-1 w-full rounded border border-gray-500 bg-white px-3 py-2 font-mono text-xs text-gray-900 focus-visible:ring-2 focus-visible:ring-indigo-600"
        value={v[f.id] ?? ''}
        oninput={(e) => set(f.id, e.currentTarget.value)}
      ></textarea>
    {/if}
    {#if f.messages}{@render messages(f.messages(ctx, v), `pipeline-${f.id}-warnings`)}{/if}
  {/if}
{/snippet}

{#snippet stepCard(i: number)}
  {@const r = runs[i]}
  {@const s = p.steps[i]}
  <section class="rounded-xl border border-gray-200 bg-white p-5" aria-labelledby={`step-${i}-heading`}>
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id={`step-${i}-heading`} class="font-semibold text-gray-900">
        {i + 1}. <a href={`/agents/${s.slug}`} class="text-indigo-600 hover:underline">{s.title}</a>
        <span class="ml-1 text-sm font-normal text-gray-600">({s.label})</span>
      </h2>
      <p class="text-sm text-gray-700" data-testid={`step-${i}-status`}>{STATUS_TEXT[r.status]}</p>
    </div>
    {#if r.events.length > 0}
      <ul class="mt-3 space-y-0.5 font-mono text-xs text-gray-700">
        {#each r.events.slice(-4) as e}
          <li><span class="text-gray-500">{e.ts}</span> {e.summary}</li>
        {/each}
      </ul>
    {/if}
    {#if r.status === 'failed'}
      <p class="mt-3 text-sm text-red-700" role="alert">{r.error ?? 'The step failed.'}</p>
    {/if}
    {#if r.check}
      <div class={`mt-3 rounded border p-3 text-sm ${CHECK_STYLE[r.check.status]}`}>
        <p class="font-semibold">{CHECK_LABEL[r.check.status]}</p>
        <p class="mt-1">{r.check.summary}</p>
      </div>
    {/if}
    {#if r.files === 'loading'}
      <p class="mt-3 text-sm text-gray-600">Loading the result…</p>
    {:else if r.files === 'unavailable'}
      <p class="mt-3 text-sm text-gray-600">The result cannot be shown here.</p>
    {:else if r.files}
      {#each r.files.sheets as sh (sh.name)}
        <button
          type="button"
          onclick={() => saveBytes(sh.name, sh.bytes, XLSX_MIME)}
          class="mt-3 mr-2 inline-flex min-h-[44px] items-center rounded border border-indigo-600 bg-white px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          Download {sh.name}
        </button>
      {/each}
      {#each r.files.texts as f, fi (f.name)}
        <details class="mt-3" open={fi === 0}>
          <summary class="cursor-pointer text-sm font-medium text-indigo-600">{f.name}</summary>
          <ResultView text={f.text} label={`Step ${i + 1} file ${f.name}`} />
        </details>
      {/each}
    {/if}
  </section>
{/snippet}

{#snippet gateCard(g: number)}
  {@const h = gates[g]}
  {#if gateAt === g && gateBuilt}
    {@const ctx = ctxFor(g)}
    {@const v = values[g]}
    <section class="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4 text-sm text-gray-800" aria-labelledby={`gate-${g}-heading`}>
      <h2 id={`gate-${g}-heading`} class="font-semibold text-gray-900">{h.title}</h2>
      {#if h.notes}{@render messages(h.notes(ctx, v), `pipeline-gate-${g}-warnings`)}{/if}
      {#each h.fields as f (f.id)}
        {@render field(f, ctx, v, false, (id, value) => (values[g] = setField(h.fields, ctx, values[g], id, value)))}
      {/each}
      {#each gateBuilt.views ?? [] as view (view.label)}
        <details class="mt-2" use:openAtFirst={view.open}>
          <summary class="cursor-pointer text-sm font-medium text-indigo-600">{view.label}</summary>
          <ResultView text={view.text} mode="input" label={view.label.replace(/^View /, '')} />
        </details>
      {/each}
      {#if gateBuilt.problems.length > 0}
        <p class="mt-2 text-sm text-red-700" role="alert">{gateBuilt.problems.join('; ')}</p>
      {/if}
      {#if gateBuilt.text}
        <button
          type="button"
          onclick={approve}
          class="mt-3 inline-flex min-h-[44px] items-center rounded bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          Approve and continue <span aria-hidden="true" class="ml-1">→</span>
        </button>
      {/if}
    </section>
  {:else if passed[g]}
    {@const b = passed[g]!}
    <section class="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4 text-sm text-gray-800" aria-labelledby={`gate-${g}-heading`}>
      <h2 id={`gate-${g}-heading`} class="font-semibold text-gray-900">{h.title}</h2>
      <details class="mt-2">
        <summary class="cursor-pointer text-sm font-medium text-indigo-600">View the {p.steps[g + 1].title} input the tool handed over</summary>
        <ResultView text={b.text} mode="input" label={`${p.steps[g + 1].title} input handed over`} />
      </details>
    </section>
  {/if}
{/snippet}

<!-- The steps on the left; on wide screens the live flowchart stays in view on the right (below the steps on narrow ones). -->
<div class="lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start lg:gap-6">
<div class="space-y-4">
  {#if !allRunnable}
    <p class="rounded border border-yellow-200 bg-yellow-50 p-3 text-sm text-yellow-900" role="alert">
      Not every agent of this pipeline can run here, so the pipeline cannot run.
    </p>
  {/if}

  <!-- Inputs: the data first, then the task that applies to it. -->
  <section class="rounded-xl border border-gray-200 bg-white p-5" aria-labelledby="pipeline-inputs-heading">
    <h2 id="pipeline-inputs-heading" class="font-semibold text-gray-900">Inputs</h2>
    <fieldset class="mt-3" disabled={phase !== 'input'}>
      <legend class="text-xs font-semibold text-gray-700">{p.steps[0].fileLabel ?? `Input file for ${p.steps[0].title}`}</legend>
      <label class="mt-2 flex items-center gap-2 text-sm text-gray-900">
        <input type="radio" name="pipeline-data" checked={useExample} onchange={() => (useExample = true)} />
        Example data (<span class="font-mono">{p.data.name}</span>)
      </label>
      <label class="mt-1 flex items-center gap-2 text-sm text-gray-900">
        <input type="radio" name="pipeline-data" checked={!useExample} disabled={!ownFile} onchange={() => (useExample = false)} />
        My own file{ownFile ? ` (${ownFile.name})` : ''}
      </label>
      <label for="pipeline-file" class="mt-2 block text-xs text-gray-700">Attach your own file (same format as the example)</label>
      <input
        id="pipeline-file"
        type="file"
        onchange={pickFile}
        class="mt-1 block w-full rounded border border-gray-500 bg-white px-3 py-2 text-sm text-gray-600 focus-visible:ring-2 focus-visible:ring-indigo-600"
      />
      <details class="mt-2">
        <summary class="cursor-pointer text-sm font-medium text-indigo-600">View the data ({data.name})</summary>
        <ResultView text={data.text} mode="input" label="Pipeline input data" />
      </details>
    </fieldset>

    <label for="pipeline-task" class="mt-5 block text-xs font-semibold text-gray-700">{p.steps[0].taskLabel ?? `Task for ${p.steps[0].title}`}</label>
    <textarea
      id="pipeline-task"
      rows="7"
      disabled={phase !== 'input'}
      class="mt-1 w-full rounded border border-gray-500 bg-white px-3 py-2 text-sm text-gray-900 focus-visible:ring-2 focus-visible:ring-indigo-600"
      value={task}
      oninput={(e) => (task = e.currentTarget.value)}
    ></textarea>
    {#if p.taskHint}<p class="mt-1 text-xs text-gray-600">{p.taskHint}</p>{/if}

    {#each startFields as f (f.id)}
      {@render field(f, startCtx(startValues), startValues, phase !== 'input', (id, value) => (startValues = setField(startFields, startCtx(startValues), startValues, id, value)))}
    {/each}

    {#each p.files as f (f.name)}
      <details class="mt-4">
        <summary class="cursor-pointer text-sm font-medium text-indigo-600">View {f.label}</summary>
        <ResultView text={f.text} mode="input" label={`Pipeline file ${f.name}`} />
      </details>
    {/each}

    <div class="mt-5 flex flex-wrap gap-3">
      <button
        type="button"
        onclick={start}
        disabled={phase !== 'input' || !allRunnable || (task.trim() === '' && !skipsFirst)}
        class="inline-flex min-h-[44px] items-center rounded bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400"
      >
        Run the pipeline
      </button>
      {#if phase !== 'input'}
        <button
          type="button"
          onclick={startOver}
          disabled={phase === 'running'}
          class="inline-flex min-h-[44px] items-center rounded border border-gray-500 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:cursor-not-allowed disabled:text-gray-400"
        >
          Start over
        </button>
      {/if}
    </div>
  </section>

  <p class="sr-only" role="status" aria-live="polite">
    {phase === 'gate' && gateAt !== null ? `Step ${gateAt + 1} done: review the hand-over.` : phase === 'done' ? 'The pipeline is done.' : ''}
  </p>

  {#each p.steps as _, i}
    {@render stepCard(i)}
    {#if i < gates.length}{@render gateCard(i)}{/if}
  {/each}

  {#if phase === 'stopped' && stopReason}
    <p class="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">The pipeline stopped: {stopReason}</p>
  {/if}
  {#if phase === 'done'}
    <p class="rounded border border-green-200 bg-green-50 p-3 text-sm text-green-900">
      The pipeline is done. Every result above is a draft for expert review.
    </p>
  {/if}
</div>

<aside class="mt-6 lg:sticky lg:top-4 lg:mt-0 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
  <PipelineFlowchart stages={flowStages} />
</aside>
</div>
