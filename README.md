# Peckboard pre-hatcher plugin

Pre-warms interactive chat messages **before** they reach the main (expensive)
model. Each intercepted message first gets a plain opt-in question card (no AI
involved); on acceptance a temp session on a cheaper model (the provider's
cheapest priced one, or the model picked in Settings → Pre-hatcher) gathers
repository context, optionally asks the user one clarifying question, and then
delivers the enriched — or untouched — message to the chat session.

## Flow

1. **Intercept** — core fires `session.message.before` for every interactive
   chat message (never workers/experts, never turns with attachments), with
   the session's resolved model and the pre-hatch model (`cheap_model`: the
   Settings override when set, otherwise the provider's cheapest priced
   model, ranked by `AgentProvider::model_price`). The plugin skips when
   there is no cheaper model, the message is trivially short, or a
   pre-hatch is already in flight for that chat; otherwise it creates a temp
   research session (`is_expert`, kind `pre-hatcher`) on the cheap model —
   idle, NOT dispatched — raises the plugin-authored opt-in question on the
   chat session ("Expand this message with repository context…?"), redirected
   to the temp session, and cancels the hook with `data: {temp_session_id,
   model}`. Core parks the message as a `pre-hatch` placeholder event carrying
   that data — the UI renders the user's text with a live feed of the temp
   session's actions.
2. **Opt-in (decided in code)** — when the user answers, core fires
   `session.prehatch.answer` (the question redirects to a pre-hatcher session,
   so core hands the answer to the plugin instead of resuming the model). The
   plugin resolves it in its own code — never by handing the yes/no to the
   cheap model. "No, send as-is" (or a dismissal) delivers the original
   message untouched, no research spend; "Yes, expand it" dispatches the
   read-only research prompt to the temp session. Either way it returns
   `cancel`, so core does not also resume the temp agent with the raw answer.
3. **Research** — on acceptance the temp agent reads the repo (outline/search/targeted
   reads only) and reports through the `pre_hatch_result` MCP tool:
   - `pass` — the message is fine as-is;
   - `enrich` — propose `message`: the original message verbatim plus a
     distilled `## Context (pre-gathered)` section (≤ ~400 words);
   - `ask` — raise ONE clarifying question on the chat session. Its answer is
     the one case still routed to the model: `session.prehatch.answer` returns
     `skip`, so core resumes the temp session with the answer and the agent
     finishes with `enrich`/`pass`.
4. **Approve (decided in code)** — an enrich proposal is never delivered
   directly: the plugin stores it and raises a second plugin-authored question
   card on the chat session showing the expanded text ("Send expanded message"
   / "Send my original message"), redirected to the temp session. When the
   user answers, `session.prehatch.answer` fires again and the plugin delivers
   in code, strictly from the recorded answer core passes in the hook payload
   — the agent can neither forge approval nor alter the delivered text —
   sending the stored expanded message on approval, the original otherwise,
   then terminating the temp agent. There is no `finalize` round-trip.
5. **Deliver** — `peckboard_deliver_message` persists the final `user` event
   (data carries `pre_hatch: {original, enriched}` so the UI swaps the
   placeholder for the final message, original expandable), broadcasts it,
   and resumes the chat session so the main model runs on the enriched text.

There is **no timeout**: an accepted pre-hatch waits as long as the research
takes. A pending record older than 30 minutes is treated as dead (crashed temp
agent, or a question the user typed past — typing a new message dismisses the
card without resuming the temp agent, leaving the parked message undelivered)
and replaced on the next message; enrichment failures always fall back to
sending the original message untouched.

An in-flight pre-hatch can also be **cancelled** from the parked bubble
(`POST /api/sessions/:id/prehatch-cancel`): core terminates the temp research
agent and dismisses any question card, then fires `session.prehatch.cancel` —
the plugin clears its pending records and delivers the original message
untouched through its normal path (a `cancel` verdict; `skip` makes core
deliver the original itself so the message is never lost).

## Hooks and Capabilities

| Hook | Why |
| --- | --- |
| `session.message.before` | Intercept chat messages pre-dispatch (scoped user-authority context). |
| `session.prehatch.cancel` | Clean up + deliver the original when the user cancels a pre-hatch. |
| `mcp.tool.invoke` | Serve `pre_hatch_result` to the temp research agent. |
| `session.prehatch.answer` | Resolve the opt-in / approval answer in code (deliver, or dispatch the research turn); returns `skip` only to let core resume a clarifying-question turn. |

Capabilities (`manifest.json`):

| Capability | Why |
| --- | --- |
| `store` | Pending-flow records (`pending` by chat, `by_temp` by research session). |
| `sessions-read` | The `session.message.before` payload (message, model, transcript). |
| `sessions-write` | Take the turn; create and tag the research session (`create_session`, `session_meta_set`), dispatch the research turn (`dispatch_capture`), deliver the final message (`deliver_message`). |
| `sessions-control` | Stop the research agent after a code-driven delivery (`terminate_agent`). |
| `questions` | The opt-in, approval and clarifying question cards (`ask_user`). |
| `user-authority` | The session hooks carry no tool invocation; the scoped and session-dispatch host functions act under the user's scope only for a plugin granted this. |

The MCP tool `pre_hatch_result` is a manifest declaration.

## Layout

```
manifest.json    component manifest (capabilities, hooks, tool)
src/index.ts     component export `handle`
src/lib.ts       hook dispatch
src/hatch.ts     the pre-hatch flow (pure helpers vitest-covered)
src/host.ts      typed host-function wrappers over the SDK's hostCall
src/verdict.ts   verdict envelopes
test/            vitest: pure logic, and `handle` over fake host functions
```

## Build

```
npm ci
npm test        # vitest
npm run build   # peck-plugin-build → dist/pre-hatcher.wasm
```

Built with the Peckboard component SDK (`peckboard-plugin-sdk`, release
`plugin-sdk-v1.0.0-rc.4`); `peck-plugin-build` needs the `peck-plugin` tool
(`PECK_PLUGIN` or on PATH). Install the component from the plugin registry and
approve its capabilities in Settings; the plugin is inert until approved.
