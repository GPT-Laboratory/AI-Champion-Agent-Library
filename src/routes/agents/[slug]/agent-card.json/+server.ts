// GET /agents/:slug/agent-card.json — the agent's A2A Agent Card TEMPLATE (docs/a2a-agent-card.md): the agent as the
// library describes it, for whoever hosts its skill; the interface URL must be replaced with the real endpoint.
import { error } from '@sveltejs/kit'
import type { RequestHandler } from './$types'
import { loadAgentCard } from '$lib/server/agentCard'

export const GET: RequestHandler = async ({ params, url }) => {
  const card = await loadAgentCard(params.slug, url.origin)
  if (!card) error(404, `no agent card for agent: ${params.slug}`)
  return new Response(`${JSON.stringify(card, null, 2)}\n`, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // The slug was validated by loadAgentCard (AgentIdSchema).
      'Content-Disposition': `attachment; filename="${params.slug}-agent-card.json"`,
    },
  })
}
