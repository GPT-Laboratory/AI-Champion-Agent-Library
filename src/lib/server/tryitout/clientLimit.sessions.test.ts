// The new-session cap counts sessions, not calls: one visitor's page views and runs never use up the cap, also when
// no container lease exists (engine down, or jobs answered from the saved example). New file: the pre-existing
// limiter and service tests stay unmodified (src/lib/mcptest/criteria.test.ts).
import { describe, expect, it } from 'vitest'
import { createClientLimiter } from './clientLimit'
import { createTryItOutService } from './service'
import { createFakeRuntime } from './runtimeFake'
import { parseRunnerConfig } from './runnerConfig'

describe('createClientLimiter with session keys', () => {
  it('a session admitted once passes again without counting; new sessions are capped', () => {
    let t = 0
    const l = createClientLimiter({ max: 2, windowMs: 1000, now: () => t })
    for (let i = 0; i < 20; i++) expect(l.tryAdmit('ip', 'anon:a')).toBe(true)
    expect(l.tryAdmit('ip', 'anon:b')).toBe(true)
    expect(l.tryAdmit('ip', 'anon:c')).toBe(false)
    expect(l.tryAdmit('ip', 'anon:a')).toBe(true) // still admitted
    expect(l.tryAdmit('other-ip', 'anon:c')).toBe(true)
    t += 1001
    expect(l.tryAdmit('ip', 'anon:c')).toBe(true) // the window has passed
  })
  it('without a session key every call counts, as before', () => {
    const l = createClientLimiter({ max: 2, windowMs: 1000, now: () => 0 })
    expect([l.tryAdmit('ip'), l.tryAdmit('ip'), l.tryAdmit('ip')]).toEqual([true, true, false])
  })
})

describe('admitSession without any container lease (the local case: engine down)', () => {
  it('one anonymous session may view pages and run as often as it likes; the sixth new session is refused', () => {
    const svc = createTryItOutService({ runtime: createFakeRuntime(), config: parseRunnerConfig({}), instanceId: 'i', now: () => 0 })
    for (let i = 0; i < 30; i++) expect(svc.admitSession('anon:visitor', '127.0.0.1')).toBe(true)
    for (const s of ['b', 'c', 'd', 'e']) expect(svc.admitSession(`anon:${s}`, '127.0.0.1')).toBe(true)
    expect(svc.admitSession('anon:f', '127.0.0.1')).toBe(false)
    expect(svc.admitSession('anon:visitor', '127.0.0.1')).toBe(true)
  })
})
