// The Peckboard host functions this plugin calls, through the component SDK,
// and the small id/time helpers the logic module reaches through.
// `hostCall` throws `HostError` on a capability denial (`denied: …`), a failed
// operation or an `{"error": …}` reply. Host calls stay LAZY (inside
// functions) so the pure helpers load under vitest; tests install fake host
// functions with `setHostFunctionsForTesting`.
//
// Capabilities (manifest.json): store, sessions-write (create_session,
// session_meta_set, dispatch_capture, deliver_message), sessions-control
// (terminate_agent), questions (ask_user, get_answer).

import { hostCall } from "peckboard-plugin-sdk";

export { hostCall };

// ── Typed wrappers for each peckboard_* host function ──────────────────

export function createSession(input: {
  name: string;
  model?: string;
  effort?: string;
  is_expert?: boolean;
  expert_kind?: string;
  system_prompt?: string;
  system_prompt_name?: string;
}): any {
  return hostCall("peckboard_create_session", input);
}

export function sessionMetaSet(input: { session_id: string; data: unknown }): any {
  return hostCall("peckboard_session_meta_set", input);
}

export function dispatchCapture(input: { session_id: string; prompt: string }): any {
  return hostCall("peckboard_dispatch_capture", input);
}

/// Persist a `user` event (with `data`) on the target session, broadcast it,
/// and resume the session with `text` — the transcript-writing twin of
/// resume_session. This is how the final (enriched or original) chat message
/// lands.
export function deliverMessage(input: {
  session_id: string;
  text: string;
  data?: unknown;
}): any {
  return hostCall("peckboard_deliver_message", input);
}

/// Emit a question card on `session_id`. `redirect_session_id` makes the
/// user's answer resume THAT session instead of the asker — the pre-hatcher
/// asks on the chat session and receives the answer on its temp session.
export function askUser(input: {
  session_id: string;
  question: string;
  options?: string[];
  token: string;
  redirect_session_id?: string;
}): any {
  return hostCall("peckboard_ask_user", input);
}

/// Read the user's REAL answer to a plugin-emitted question (`token`) from
/// the target session's event log — core is the source of truth, so an
/// agent cannot forge an approval. Returns
/// `{status: "pending"|"answered"|"unknown", answer?, rejected?}`.
export function getAnswer(input: { token: string; session_id?: string }): any {
  return hostCall("peckboard_get_answer", input);
}
export function storePut(input: { collection: string; key: string; data: unknown }): any {
  return hostCall("peckboard_store_put", input);
}

export function storeGet(input: { collection: string; key: string }): any {
  return hostCall("peckboard_store_get", input);
}

export function storeDelete(input: { collection: string; key: string }): any {
  return hostCall("peckboard_store_delete", input);
}

// ── IDs / time (sandbox-provided; no WASI needed) ─────────────────────

/// A random opaque correlation id (question tokens).
export function genId(): string {
  return crypto.randomUUID();
}

/// Current realtime clock in milliseconds.
export function nowMs(): number {
  return Date.now();
}

export function terminateAgent(input: { session_id: string }): any {
  return hostCall("peckboard_terminate_agent", input);
}
