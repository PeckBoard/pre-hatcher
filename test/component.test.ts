// The component export `handle` over fake host functions
// (`setHostFunctionsForTesting`, see fakeHost.ts): the whole pre-hatch flow
// (intercept → opt-in → research → enrich proposal → approval delivery), the
// cancel path, the agent tool's caller check, and what a narrower grant does.

import { beforeEach, describe, expect, it } from "vitest";
import {
  docStore,
  hostCalls,
  resetHostFunctions,
  restrictHostFunctions,
  setHandlers,
} from "./fakeHost";
import { handle } from "../src/index";
import {
  APPROVE_SEND,
  BY_TEMP_COLLECTION,
  OPT_IN_YES,
  PENDING_COLLECTION,
} from "../src/hatch";

const CHAT = "chat-1";
const TEMP = "temp-1";
const TEXT = "Please refactor the session dispatcher";

function verdict(out: string): any {
  return JSON.parse(out);
}

function call(hook: string, payload: unknown): any {
  return verdict(handle(hook, JSON.stringify(payload)));
}

function messageBefore(): any {
  return call("session.message.before", {
    session_id: CHAT,
    text: TEXT,
    model: "mock:happy-path",
    effort: null,
    cheap_model: "mock:mcp",
    history: "",
    system_prompt: null,
    system_prompt_name: null,
  });
}

function calls(name: string): any[] {
  return hostCalls
    .filter((c) => c.name === `peckboard_${name}`)
    .map((c) => c.input);
}

let store: ReturnType<typeof docStore>;

function flowHandlers(
  extra: Record<string, (input: any) => unknown> = {},
): Record<string, (input: any) => unknown> {
  return {
    ...store.handlers,
    peckboard_create_session: () => ({ session: { id: TEMP } }),
    ...extra,
  };
}

beforeEach(() => {
  resetHostFunctions();
  store = docStore();
  setHandlers(flowHandlers());
});

describe("handle", () => {
  it("skips hooks it does not serve", () => {
    expect(verdict(handle("timer.tick", "{}"))).toEqual({ verdict: "skip" });
  });

  it("tolerates an empty or malformed payload", () => {
    expect(verdict(handle("mcp.tool.invoke", "")).verdict).toBe("cancel");
    expect(verdict(handle("session.message.before", "not json"))).toEqual({
      verdict: "skip",
    });
    expect(hostCalls).toEqual([]);
  });

  it("takes the turn: temp session, opt-in card, pending records", () => {
    const v = messageBefore();
    expect(v).toMatchObject({
      verdict: "cancel",
      data: { temp_session_id: TEMP, model: "mock:mcp" },
    });
    expect(calls("create_session")[0]).toMatchObject({
      model: "mock:mcp",
      effort: "low",
      is_expert: true,
      expert_kind: "pre-hatcher",
    });
    expect(calls("session_meta_set")[0]).toEqual({
      session_id: TEMP,
      data: { chat_session_id: CHAT, original_text: TEXT },
    });
    const ask = calls("ask_user")[0];
    expect(ask).toMatchObject({
      session_id: CHAT,
      redirect_session_id: TEMP,
      options: [OPT_IN_YES, "No, send as-is"],
    });
    expect(ask.token).toMatch(/^[0-9a-f-]{36}$/);
    expect(store.docs[`${PENDING_COLLECTION}/${CHAT}`]).toMatchObject({
      temp_session_id: TEMP,
      original_text: TEXT,
    });
    expect(store.docs[`${BY_TEMP_COLLECTION}/${TEMP}`]).toMatchObject({
      phase: "opt_in",
      token: ask.token,
    });
  });

  it("runs the accepted flow to an approved enriched delivery", () => {
    messageBefore();
    const optInToken = calls("ask_user")[0].token;

    // Opt-in accepted: research dispatched in code.
    let v = call("session.prehatch.answer", {
      chat_session_id: CHAT,
      temp_session_id: TEMP,
      token: optInToken,
      answer: OPT_IN_YES,
      rejected: false,
    });
    expect(v).toMatchObject({ verdict: "cancel", data: { dispatched: true } });
    const dispatch = calls("dispatch_capture")[0];
    expect(dispatch.session_id).toBe(TEMP);
    expect(dispatch.prompt).toContain(TEXT);

    // The research session proposes an enriched message.
    setHandlers(flowHandlers());
    v = call("mcp.tool.invoke", {
      tool: "pre_hatch_result",
      arguments: { action: "enrich", message: `${TEXT}\n\n## Context` },
      context: { sessionId: TEMP },
    });
    expect(v).toMatchObject({
      verdict: "allow",
      payload: { ok: true, status: "waiting_for_user" },
    });
    const approval = calls("ask_user")[0];
    expect(approval).toMatchObject({
      session_id: CHAT,
      redirect_session_id: TEMP,
      options: [APPROVE_SEND, "Send my original message"],
    });
    expect(calls("deliver_message")).toEqual([]);

    // Approved: the stored proposal is delivered, records cleared, agent
    // stopped.
    setHandlers(flowHandlers());
    v = call("session.prehatch.answer", {
      chat_session_id: CHAT,
      temp_session_id: TEMP,
      token: approval.token,
      answer: APPROVE_SEND,
      rejected: false,
    });
    expect(v).toMatchObject({
      verdict: "cancel",
      data: { delivered: "enriched" },
    });
    expect(calls("deliver_message")[0]).toMatchObject({
      session_id: CHAT,
      text: `${TEXT}\n\n## Context`,
      data: { pre_hatch: { original: TEXT, enriched: true } },
    });
    expect(calls("terminate_agent")).toEqual([{ session_id: TEMP }]);
    expect(store.docs).toEqual({});
  });

  it("delivers the original on a user cancel", () => {
    messageBefore();
    setHandlers(flowHandlers());
    const v = call("session.prehatch.cancel", {
      session_id: CHAT,
      temp_session_id: TEMP,
      text: TEXT,
    });
    expect(v).toMatchObject({
      verdict: "cancel",
      data: { delivered: "original" },
    });
    expect(calls("deliver_message")[0]).toMatchObject({
      session_id: CHAT,
      text: TEXT,
      data: { pre_hatch: { cancelled: true, enriched: false } },
    });
    expect(store.docs).toEqual({});
  });

  it("refuses the tool to a session that is not a research session", () => {
    const v = call("mcp.tool.invoke", {
      tool: "pre_hatch_result",
      arguments: { action: "pass" },
      context: { sessionId: "someone-else" },
    });
    expect(v.verdict).toBe("allow");
    expect(v.payload.error).toMatch(/no pre-hatch pending/);
  });

  it("cancels an unknown tool", () => {
    expect(call("mcp.tool.invoke", { tool: "nope" }).verdict).toBe("cancel");
  });

  it("lets the message through when the opt-in card is DENIED", () => {
    setHandlers(
      flowHandlers({
        peckboard_ask_user: () => {
          throw "denied: capability 'questions' is not granted";
        },
      }),
    );
    expect(messageBefore()).toEqual({ verdict: "skip" });
    expect(calls("ask_user")).toHaveLength(1);
    expect(calls("store_put")).toEqual([]);
    expect(store.docs).toEqual({});
  });

  it("still delivers when terminate_agent is outside the grant", () => {
    messageBefore();
    const optInToken = calls("ask_user")[0].token;
    restrictHostFunctions([
      "store_put",
      "store_get",
      "store_delete",
      "deliver_message",
    ]);
    setHandlers(flowHandlers());
    const v = call("session.prehatch.answer", {
      chat_session_id: CHAT,
      temp_session_id: TEMP,
      token: optInToken,
      answer: "No, send as-is",
      rejected: false,
    });
    expect(v).toMatchObject({
      verdict: "cancel",
      data: { delivered: "original" },
    });
    expect(calls("deliver_message")[0]).toMatchObject({
      session_id: CHAT,
      text: TEXT,
    });
    expect(calls("terminate_agent")).toEqual([]);
    expect(store.docs).toEqual({});
  });
});
