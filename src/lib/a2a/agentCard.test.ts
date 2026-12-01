// The A2A Agent Card template (A2A 1.0, specification/a2a.proto AgentCard in its proto3 JSON mapping).
import { describe, expect, it } from 'vitest'
import { A2A_PROTOCOL_VERSION, CARD_CAVEAT, TEMPLATE_URL_PREFIX, agentCard, isTemplate, missingRequired, type CardInput } from './agentCard'

const input: CardInput = {
  slug: 'cut-sheet-qa',
  title: 'Cut-sheet QA',
  summary: 'Checks a product cut sheet against a specification excerpt. Output is a draft.',
  tags: ['manufacturing', 'qa'],
  exampleTask: 'Check the attached cut sheet\nagainst the specification excerpt.',
  takesFile: true,
  version: 'skill-0123456789ab',
  origin: 'https://library.example.org/',
  provider: { organization: 'AIC Agent Library (AI Champion project)' },
}

describe('agentCard', () => {
  const card = agentCard(input)
  it('has every field the 1.0 proto marks REQUIRED, in camelCase; no 0.3 top-level fields', () => {
    expect(missingRequired(card)).toEqual([])
    const json = JSON.stringify(card)
    expect(json).not.toMatch(/"[a-z]+_[a-z_]+":/) // proto3 JSON names, never snake_case
    for (const old of ['url', 'preferredTransport', 'protocolVersion', 'additionalInterfaces']) expect(card).not.toHaveProperty(old)
    expect(card.supportedInterfaces).toEqual([{ url: `${TEMPLATE_URL_PREFIX}cut-sheet-qa`, protocolBinding: 'HTTP+JSON', protocolVersion: A2A_PROTOCOL_VERSION }])
  })
  it('describes the agent: one skill, its tags and example, the caveat, the provider and the documentation page', () => {
    expect(card.skills).toEqual([
      {
        id: 'cut-sheet-qa',
        name: 'Cut-sheet QA',
        description: input.summary,
        tags: ['manufacturing', 'qa'],
        examples: ['Check the attached cut sheet against the specification excerpt.'],
        inputModes: ['text/plain'],
        outputModes: ['text/markdown'],
      },
    ])
    expect(card.description).toBe(`Checks a product cut sheet against a specification excerpt. ${CARD_CAVEAT} Send the task as a text part and the input data as a second text part (or a text/plain file part).`)
    expect(card.description).toContain('second text part')
    expect(card.provider).toEqual({ organization: 'AIC Agent Library (AI Champion project)', url: 'https://library.example.org' })
    expect(card.documentationUrl).toBe('https://library.example.org/agents/cut-sheet-qa')
    expect(card.capabilities).toEqual({ streaming: false, pushNotifications: false, extendedAgentCard: false })
    expect(card.securityRequirements).toEqual([{ schemes: { bearer: { list: [] } } }])
    expect(card.securitySchemes?.bearer.httpAuthSecurityScheme?.scheme).toBe('Bearer')
  })
  it('is a template until its interface URL is replaced', () => {
    expect(isTemplate(card)).toBe(true)
    expect(isTemplate({ ...card, supportedInterfaces: [{ ...card.supportedInterfaces[0], url: 'https://agents.acme.test/a2a/cut-sheet-qa' }] })).toBe(false)
  })
  it('no tags: the slug stands in (tags are REQUIRED); a long example is cut; no example, no examples field', () => {
    const c = agentCard({ ...input, tags: [], exampleTask: 'x'.repeat(400), takesFile: false })
    expect(c.skills[0].tags).toEqual(['cut-sheet-qa'])
    expect(c.skills[0].examples![0]).toHaveLength(300)
    expect(c.description).not.toContain('second text part')
    expect(agentCard({ ...input, exampleTask: null }).skills[0]).not.toHaveProperty('examples')
  })
  it('missingRequired names what a broken card lacks', () => {
    expect(missingRequired({})).toEqual(['name', 'description', 'version', 'capabilities', 'defaultInputModes', 'defaultOutputModes', 'supportedInterfaces', 'skills'])
    expect(missingRequired({ ...card, supportedInterfaces: [{ url: '' }], skills: [{ id: 'x', name: 'x', description: 'x', tags: [] }] })).toEqual([
      'supportedInterfaces[0].url',
      'supportedInterfaces[0].protocolBinding',
      'supportedInterfaces[0].protocolVersion',
      'skills[0].tags',
    ])
  })
})
