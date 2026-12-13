import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The component build imports only the host functions of the capabilities
// manifest.json requests. A call to a function outside them compiles fine
// and then fails at runtime ("not available") — silently, because the
// best-effort call sites swallow it (v0.5.0 shipped with
// peckboard_terminate_agent dead this way). Guard the capability list
// against the calls actually made in src/.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");

// Host function → capability (plan: "Capability → imports"); null = always
// allowed.
const CAPABILITY: Record<string, string | null> = {
  store_put: "store",
  store_get: "store",
  store_delete: "store",
  caller_scope: null,
  log: null,
  create_session: "sessions-write",
  session_meta_set: "sessions-write",
  dispatch_capture: "sessions-write",
  deliver_message: "sessions-write",
  terminate_agent: "sessions-control",
  ask_user: "questions",
  get_answer: "questions",
};

function calledHostFns(): Set<string> {
  const names = new Set<string>();
  for (const file of readdirSync(SRC)) {
    if (!file.endsWith(".ts")) continue;
    const src = readFileSync(path.join(SRC, file), "utf8");
    for (const m of src.matchAll(
      /hostCall\(\s*"(?:peckboard_)?([A-Za-z0-9_]+)"/g,
    )) {
      names.add(m[1]);
    }
  }
  return names;
}

describe("host functions and capabilities", () => {
  it("requests the capability of every host function the plugin calls", () => {
    const manifest = JSON.parse(
      readFileSync(path.join(ROOT, "manifest.json"), "utf8"),
    );
    const called = calledHostFns();
    expect(called.size).toBeGreaterThan(0);
    const unknown = [...called].filter((n) => !(n in CAPABILITY));
    expect(unknown, `add to CAPABILITY: ${unknown.join(", ")}`).toEqual([]);
    const missing = [...called].filter((n) => {
      const cap = CAPABILITY[n];
      return cap !== null && !manifest.capabilities.includes(cap);
    });
    expect(
      missing,
      `capability not requested for: ${missing.join(", ")}`,
    ).toEqual([]);
  });
});
