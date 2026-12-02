// Every catalog agent with a skill gets a valid card template; the version follows the skill.
import { describe, expect, it } from 'vitest'
import { cpSync, mkdtempSync, readdirSync, rmSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { loadAgentCard, providerOf } from './agentCard'
import { skillBundle } from './skillBundle'
import { PROMPTS_DIR } from './tryItOutPrompts'
import { isTemplate, missingRequired } from '$lib/a2a/agentCard'

const ORIGIN = 'https://library.example.org'
const slugs = readdirSync(PROMPTS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)

describe('loadAgentCard', () => {
  it('every agent with a skill: a complete 1.0 card template named after the agent', async () => {
    expect(slugs.length).toBeGreaterThan(15)
    for (const slug of slugs) {
      const card = await loadAgentCard(slug, ORIGIN)
      expect(card, slug).not.toBeNull()
      expect(missingRequired(card), slug).toEqual([])
      expect(card!.skills[0].id).toBe(slug)
      expect(isTemplate(card!)).toBe(true)
      expect(card!.version).toMatch(/^skill-[0-9a-f]{12}$/)
    }
  })

  it('no such agent or a bad slug: null', async () => {
    expect(await loadAgentCard('no-such-agent', ORIGIN)).toBeNull()
    expect(await loadAgentCard('../etc', ORIGIN)).toBeNull()
  })

  it('the version is stable and changes with the skill', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'card-'))
    try {
      cpSync(join(PROMPTS_DIR, 'cut-sheet-qa'), join(dir, 'cut-sheet-qa'), { recursive: true })
      const a = (await loadAgentCard('cut-sheet-qa', ORIGIN, dir))!.version
      expect((await loadAgentCard('cut-sheet-qa', ORIGIN, dir))!.version).toBe(a)
      appendFileSync(join(dir, 'cut-sheet-qa', 'SKILL.md'), '\nchanged\n')
      expect((await loadAgentCard('cut-sheet-qa', ORIGIN, dir))!.version).not.toBe(a)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('the provider comes from the environment, the site by default', () => {
    expect(providerOf({})).toEqual({ organization: 'AIC Agent Library (AI Champion project)' })
    expect(providerOf({ A2A_PROVIDER_ORG: 'Acme', A2A_PROVIDER_URL: 'https://acme.test' })).toEqual({ organization: 'Acme', url: 'https://acme.test' })
  })
})

describe('the skill zip carries the card', () => {
  it('agent-card.json next to SKILL.md, and the README says how to serve it', async () => {
    const card = (await loadAgentCard('cut-sheet-qa', ORIGIN))!
    const zip = unzipSync((await skillBundle('cut-sheet-qa', 'Cut-sheet QA', undefined, undefined, card))!.bytes)
    expect(JSON.parse(strFromU8(zip['cut-sheet-qa/agent-card.json']))).toEqual(card)
    const readme = strFromU8(zip['cut-sheet-qa/README.md'])
    expect(readme).toContain('## Serving it as an A2A agent')
    expect(readme).toContain('your-a2a-host.example')
    const without = unzipSync((await skillBundle('cut-sheet-qa', 'Cut-sheet QA'))!.bytes)
    expect(Object.keys(without)).not.toContain('cut-sheet-qa/agent-card.json')
    expect(strFromU8(without['cut-sheet-qa/README.md'])).not.toContain('A2A')
  })
})
