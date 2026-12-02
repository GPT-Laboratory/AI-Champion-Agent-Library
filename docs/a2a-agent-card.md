# A2A Agent Card (template)

Every agent with a skill has an **A2A Agent Card template**. The card is offered on the agent page ("Download A2A
agent card (template, .json)", `GET /agents/<slug>/agent-card.json`) and is included in the skill zip as
`<slug>/agent-card.json`.

An Agent Card is the JSON a server publishes under the Agent2Agent (A2A) protocol so other agents can find and call
an agent. It describes a **running service**. The library does not run an A2A endpoint, so the card is a template
for whoever hosts the skill: the agent is described as the library knows it, and the endpoint is left to be filled
in.

Shape: A2A protocol **1.0.0**, message `AgentCard` of the normative `specification/a2a.proto` (package `lf.a2a.v1`),
in its proto3 JSON mapping (camelCase). Checked 2026-12-01.

## What the card holds

| Card field | Filled from | Note |
|---|---|---|
| `name` | catalog title | |
| `description` | catalog summary + "Every result is a draft for expert review; the examples are synthetic." | For agents that take a file, it also says how to send it |
| `supportedInterfaces[0]` | `https://your-a2a-host.example/a2a/<slug>`, `HTTP+JSON`, protocol version `1.0` | **Template.** `.example` is a reserved name that never resolves; replace it with the real endpoint |
| `provider` | `A2A_PROVIDER_ORG` / `A2A_PROVIDER_URL` | Default: "AIC Agent Library (AI Champion project)" and the site's address |
| `version` | `skill-<12 hex>`: a hash of the skill, summary, tags and example task | Changes whenever the agent does |
| `documentationUrl` | the agent page `/agents/<slug>` | |
| `capabilities` | streaming, push notifications and extended card all `false` | Accurate for a basic server |
| `securitySchemes`, `securityRequirements` | one bearer-token scheme, required | Every call spends model budget, so a hosted agent should never be open |
| `defaultInputModes`, `defaultOutputModes` | `text/plain`, `text/markdown` | The task and the input data are text; the skill writes `result.md` |
| `skills[0]` | `id` slug, `name`, `description` (the summary), `tags` (the slug if there are none), `examples` (the Try It Out example task, at most 300 characters) | One skill per agent |

Not included: `signatures` (JWS needs a signing key; whoever publishes the card signs it) and `iconUrl`.

Code:
- `src/lib/a2a/agentCard.ts` builds the card (pure) and checks the proto's REQUIRED fields (`missingRequired`);
- `src/lib/server/agentCard.ts` loads the inputs;
- `src/routes/agents/[slug]/agent-card.json/+server.ts` serves it;
- `src/lib/server/skillBundle.ts` puts it in the zip, with a README section "Serving it as an A2A agent".

Tests: `src/lib/a2a/agentCard.test.ts` and `src/lib/server/agentCard.test.ts`. The second loads every agent's card and
requires all REQUIRED fields.

## What it takes to use the card

The card is only usable with a live A2A server behind its URL. To host a skill as an A2A agent:

1. Run an A2A server with the HTTP+JSON binding. It must implement at least SendMessage and GetTask:
   - the task text and the input file arrive as message parts;
   - the task states are SUBMITTED, WORKING, COMPLETED and FAILED;
   - `result.md` goes back as an artifact.
   Run the helper's steps around the skill as the skill's README says.
2. Replace `supportedInterfaces[0].url` with the endpoint (an absolute HTTPS URL).
3. Issue tokens for the bearer scheme, with a budget per caller.
4. Publish the card at `https://<host>/.well-known/agent-card.json`, or give it to the clients directly.

## Not done here (level 2)

The library itself as an A2A server: per-agent interfaces over the Try It Out runner, a catalog card at
`/.well-known/agent-card.json`, API keys with budgets, and conformance tests. That waits on a hosting decision:
whether outside callers may run the agents, under which auth, and on whose model budget (see
`docs/agent-hosting-decision-memo.md`).
