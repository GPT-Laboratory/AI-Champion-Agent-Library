<script lang="ts">
  // The pipeline's live flowchart (docs/pipelines.md, "Live flowchart"): the stages of the run top to bottom, coloured by
  // who does them (the agent flowchart's PALETTE), with the current stage marked. Plain HTML, not Mermaid, so it follows
  // every change of the run at once and needs no drawing step. Like the agent flowchart it sits on a white card in both
  // site themes, so the fixed colours stay readable. Each stage links to its part of the page while that part is shown.
  import { ACTORS, ACTOR_LABEL, PALETTE, type Actor } from '$lib/agentFlow'
  import { currentStage, type FlowStage } from '$lib/pipeline/pipelineFlow'

  let { stages }: { stages: FlowStage[] } = $props()

  let now = $derived(currentStage(stages))
  const LEGEND_LABEL: Record<Actor, string> = { ...ACTOR_LABEL, tool: 'Tool, then your approval' }
  const FAILED = '#b91c1c'
  // U+FE0E keeps the arrow a text glyph (browsers otherwise draw ▶ as an emoji).
  const MARK: Record<FlowStage['state'], string> = { todo: '', active: '▶︎', done: '✓', failed: '✗', skipped: '–' }

  function boxStyle(s: FlowStage): string {
    const c = PALETTE[s.actor]
    const border = s.state === 'failed' ? FAILED : c.stroke
    const parts = [`background-color:${c.fill}`, `color:${c.text}`, `border-color:${border}`]
    if (s.state === 'active') parts.push('border-width:3px', `box-shadow:0 0 0 3px ${c.stroke}33`)
    else parts.push('border-width:1px')
    if (s.state === 'skipped') parts.push('border-style:dashed')
    if (s.state === 'todo' || s.state === 'skipped') parts.push('opacity:0.6')
    return parts.join(';')
  }
</script>

<nav aria-label="Pipeline progress" class="rounded-lg border border-gray-200 p-3" style="background-color:#ffffff;color:#111827" data-testid="pipeline-flowchart">
  <h2 class="text-sm font-semibold" style="color:#111827">Where the run is</h2>
  <p class="mb-3 text-xs" style="color:#4b5563" data-testid="pipeline-flow-now">
    {#if now}Now: <span class="font-medium">{now.title}</span> ({now.status.toLowerCase()}){/if}
  </p>

  <ol>
    {#each stages as s, i (s.id)}
      <li aria-current={s.state === 'active' ? 'step' : undefined} data-testid={`flow-${s.id}`} data-state={s.state}>
        {#if i > 0}<p aria-hidden="true" class="py-0.5 text-center text-xs leading-none" style="color:#6b7280">↓</p>{/if}
        <div class="rounded-md border px-2.5 py-1.5 text-xs" style={boxStyle(s)}>
          <p class="flex items-start gap-1.5 font-semibold">
            {#if MARK[s.state]}<span aria-hidden="true" style={s.state === 'failed' ? `color:${FAILED}` : ''}>{MARK[s.state]}</span>{/if}
            {#if s.anchor}
              <a href={`#${s.anchor}`} class="hover:underline" style="color:inherit">{s.title}</a>
            {:else}
              <span>{s.title}</span>
            {/if}
          </p>
          <p class="mt-0.5" style="opacity:0.85">{s.detail}</p>
          <p class="mt-0.5 font-medium" style={s.state === 'failed' ? `color:${FAILED}` : ''}>
            <span class="sr-only">Status: </span>{s.status}{#if s.check}<span> · {s.check}</span>{/if}
          </p>
        </div>
      </li>
    {/each}
  </ol>

  <ul class="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs" style="color:#374151" aria-label="Legend">
    {#each ACTORS as a}
      <li class="flex items-center gap-1.5">
        <span class="inline-block h-3 w-4 rounded-sm border" style={`background-color:${PALETTE[a].fill};border-color:${PALETTE[a].stroke}`} aria-hidden="true"></span>{LEGEND_LABEL[a]}
      </li>
    {/each}
  </ul>
</nav>
