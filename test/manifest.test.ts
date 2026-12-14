import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// manifest.json is static (embedded into the component by `peck-plugin
// pack`); these tests keep it in step with the code it describes.
const manifest = JSON.parse(
  readFileSync(new URL("../manifest.json", import.meta.url), "utf8"),
);
const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

describe("manifest", () => {
  it("carries the required identity fields", () => {
    expect(manifest.id).toBe("pre-hatcher");
    expect(manifest.name).toBeTruthy();
    expect(manifest.description).toBeTruthy();
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.concurrency).toBe(1);
  });

  it("subscribes to the pre-hatch hooks and the tool hook", () => {
    expect(manifest.hooks).toEqual([
      "session.message.before",
      "session.prehatch.answer",
      "session.prehatch.cancel",
      "mcp.tool.invoke",
    ]);
  });

  it("requests exactly the capabilities the code uses", () => {
    expect([...manifest.capabilities].sort()).toEqual(
      [
        "store", // pending / by_temp flow records
        "sessions-read", // session.message.before payload (hooks_only)
        "sessions-write", // temp session, meta, research dispatch, delivery; take the turn
        "sessions-control", // stop the temp agent
        "questions", // opt-in, approval and clarifying cards
        "user-authority", // the session hooks act under the user's scope
      ].sort(),
    );
    expect(manifest.network).toBeUndefined();
    expect(manifest.settings).toBeUndefined();
    expect(manifest.routes).toBeUndefined();
    expect(manifest.ui).toBeUndefined();
  });
  it("marks sessions-read hooks_only: it calls none of its functions", () => {
    expect(manifest.hooks_only).toEqual(["sessions-read"]);
  });

  it("declares the research tool", () => {
    expect(manifest.mcp_tools.map((t: any) => t.name)).toEqual([
      "pre_hatch_result",
    ]);
    const tool = manifest.mcp_tools[0];
    expect(tool.input_schema.required).toEqual(["action"]);
    expect(tool.input_schema.properties.action.enum).toEqual([
      "pass",
      "enrich",
      "ask",
    ]);
  });
});

// The registry compares its version against what the LOADED component's
// manifest reports; a lagging manifest keeps the upgrade chip up forever.
describe("manifest version source", () => {
  it("matches package.json exactly", () => {
    expect(manifest.version).toBe(pkg.version);
  });
});
