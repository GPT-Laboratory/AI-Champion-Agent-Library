// The pipeline's live flowchart (docs/pipelines.md, "Live flowchart"): every stage of a pipeline run in order (inputs,
// each agent step, the tool and approval between two steps, the drafts at the end) with where the run is now. Pure and
// client-safe: src/lib/components/PipelineRunner.svelte passes its run state in, src/lib/components/PipelineFlowchart.svelte
// draws the result. Colours follow the agent flowchart (PALETTE in src/lib/agentFlow.ts) by who does the stage.
import type { Actor } from '$lib/agentFlow'

/** Where a stage is: not reached, the current one, finished, failed or stopped there, or left out by the run. */
export type StageState = 'todo' | 'active' | 'done' | 'failed' | 'skipped'

export interface FlowStage {
  id: string
  /** Who does the stage: the model (an agent step), a tool with your approval (a hand-over), or data in and out. */
  actor: Actor
  title: string
  /** A short second line: what the stage does. */
  detail: string
  state: StageState
  /** What the state means here, e.g. "Running", "Waiting for your approval". */
  status: string
  /** The tool check of a finished agent step, when there is one. */
  check?: string
  /** The heading on the page to jump to, when that part of the page is shown. */
  anchor?: string
}

export type RunPhase = 'input' | 'running' | 'gate' | 'done' | 'stopped'
export type StepStatus = 'waiting' | 'skipped' | 'queued' | 'running' | 'succeeded' | 'failed'

export interface FlowInput {
  steps: { title: string; label: string }[]
  /** The hand-over titles between the steps (one fewer than steps), e.g. "Tool: clash findings for the RFIs". */
  gates: string[]
  phase: RunPhase
  runs: { status: StepStatus; check?: 'match' | 'differences' | 'not-checked' | null }[]
  /** The hand-over waiting for the visitor, if any. */
  gateAt: number | null
  /** Which hand-overs have been approved (or passed on their own). */
  passed: boolean[]
  /** Why the run stopped outside an agent step (a hand-over with nothing to hand on). */
  stopReason: string | null
}

const STEP_STATUS: Record<StepStatus, [StageState, string]> = {
  waiting: ['todo', 'Not started'],
  skipped: ['skipped', 'Skipped'],
  queued: ['active', 'Starting'],
  running: ['active', 'Running'],
  succeeded: ['done', 'Done'],
  failed: ['failed', 'Failed'],
}

const CHECK_TEXT = { match: 'Tool check: matches', differences: 'Tool check: differences', 'not-checked': 'Not checked by a tool' } as const

/** The stages of the run, in order, each with its state. */
export function pipelineFlow(f: FlowInput): FlowStage[] {
  const out: FlowStage[] = []
  out.push({
    id: 'inputs',
    actor: 'data',
    title: 'Inputs',
    detail: 'The data and the task',
    ...(f.phase === 'input' ? { state: 'active' as const, status: 'Choose and run' } : { state: 'done' as const, status: 'Given' }),
    anchor: 'pipeline-inputs-heading',
  })
  f.steps.forEach((s, i) => {
    const r = f.runs[i] ?? { status: 'waiting' as const }
    const [state, status] = STEP_STATUS[r.status]
    out.push({
      id: `step-${i}`,
      actor: 'model',
      title: `${i + 1}. ${s.title}`,
      detail: s.label.replace(/^model:\s*/i, ''),
      state,
      status,
      ...(r.check && r.status === 'succeeded' ? { check: CHECK_TEXT[r.check] } : {}),
      anchor: `step-${i}-heading`,
    })
    if (i >= f.gates.length) return
    const waiting = f.phase === 'gate' && f.gateAt === i
    const before = f.runs[i]?.status
    // A hand-over stopped the run: its step finished (or was skipped), it was not passed, and no gate is open.
    const stoppedHere = f.phase === 'stopped' && f.stopReason !== null && !f.passed[i] && (before === 'succeeded' || before === 'skipped')
    const [gState, gStatus]: [StageState, string] = waiting
      ? ['active', 'Waiting for your approval']
      : f.passed[i]
        ? ['done', before === 'skipped' ? 'Passed on (step skipped)' : 'Approved']
        : stoppedHere
          ? ['failed', 'Stopped: nothing to hand over']
          : ['todo', 'Not started']
    out.push({
      id: `gate-${i}`,
      actor: 'tool',
      title: f.gates[i].replace(/^Tool:\s*/i, ''),
      detail: 'Tool, then you review and approve',
      state: gState,
      status: gStatus,
      // The gate's card (and heading) is on the page while it waits and after it was passed.
      ...(waiting || f.passed[i] ? { anchor: `gate-${i}-heading` } : {}),
    })
  })
  out.push({
    id: 'drafts',
    actor: 'person',
    title: 'Drafts for your review',
    detail: 'Every result is a draft for expert review',
    // At the end the drafts are the current stage: it is the person's turn.
    ...(f.phase === 'done' ? { state: 'active' as const, status: 'Ready for your review' } : { state: 'todo' as const, status: 'Not yet' }),
  })
  return out
}

/** The stage the run is at now: the active one, else the failed one (always one of them while the page shows a run). */
export function currentStage(stages: FlowStage[]): FlowStage | null {
  return stages.find((s) => s.state === 'active') ?? stages.find((s) => s.state === 'failed') ?? null
}
