// runJob answers the agent's unchanged example from its saved result: no container, no model call; the tool check
// still runs. A changed input, or `model=always`, runs the agent as before.
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { parse as parseYaml } from 'yaml'

const { container } = vi.hoisted(() => ({ container: vi.fn() }))
vi.mock('./tryitout/piRunner', () => ({ runJobInContainer: container }))

const DIR = join(process.cwd(), 'data/tryitout-prompts/ifc-ebom-compiler')
const EX = parseYaml(readFileSync(join(DIR, 'example.yaml'), 'utf8'))
const SAMPLE = readFileSync(join(DIR, EX.file), 'utf8')
const KEY = readFileSync(join(DIR, 'example-result.md'), 'utf8')

let tmpDir: string
let jobsMod: typeof import('./tryItOutJobs')
let runJob: typeof import('./tryItOutRunner').runJob

beforeAll(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), 'tryitout-saved-example-test-'))
  process.env.TRYITOUT_WORK_DIR = tmpDir
  jobsMod = await import('./tryItOutJobs')
  ;({ runJob } = await import('./tryItOutRunner'))
})
afterAll(async () => {
  delete process.env.TRYITOUT_WORK_DIR
  await rm(tmpDir, { recursive: true, force: true })
})
beforeEach(() => {
  jobsMod.__resetJobs()
  container.mockImplementation(async (jobId: string) => jobsMod.setStatus(jobId, 'succeeded'))
})
afterEach(() => {
  vi.clearAllMocks()
  delete process.env.TRYITOUT_EXAMPLE_SHORTCUT
})

async function submit(task: string, upload: string, opts: { modelAlways?: boolean } = {}) {
  const job = jobsMod.createJob('ifc-ebom-compiler', task, new File(['x'], 'in.txt'), null, opts)
  const p = jobsMod.inputFilePath(job.jobId)
  await mkdir(dirname(p), { recursive: true })
  await writeFile(p, upload, 'utf-8')
  await runJob(job.jobId)
  return jobsMod.getJob(job.jobId)!
}

describe('runJob and the saved example', () => {
  it('the unchanged example: the saved result and its tool check, no container', async () => {
    const j = await submit(EX.task, SAMPLE)
    expect(container).not.toHaveBeenCalled()
    expect(j.status).toBe('succeeded')
    expect(j.events.map((e) => e.summary)).toEqual([
      'example input unchanged: showing the saved example result (no model call, no tokens used)',
      'helper check: the class rows match the ebom-join helper on every cell',
      'agent settled (clean exit)',
    ])
    expect(j.check?.status).toBe('match')
    const zip = unzipSync(new Uint8Array(await readFile(jobsMod.artifactZipPath(j.jobId))))
    expect(strFromU8(zip['result.md'])).toBe(KEY)
    expect(Object.keys(zip).sort()).toEqual(['ebom-join-check.md', 'ebom.xlsx', 'result.md'])
  })
  it('a changed input, model=always or the shortcut off: the agent runs', async () => {
    await submit(`${EX.task} now`, SAMPLE)
    await submit(EX.task, SAMPLE, { modelAlways: true })
    process.env.TRYITOUT_EXAMPLE_SHORTCUT = 'off'
    await submit(EX.task, SAMPLE)
    expect(container).toHaveBeenCalledTimes(3)
  })
})
