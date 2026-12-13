// Component entry: `peck-plugin-build` wraps this export into the
// `peckboard:plugin` world (`handle`; no `setup` / `shutdown` needed). The
// manifest is the static `manifest.json` at the repository root. The hook
// dispatch lives in `lib.ts` and returns the verdict as a JSON string, which
// the SDK passes through unchanged.

import { dispatch } from "./lib";

export function handle(hook: string, payload: string): string {
  let parsed: any = {};
  try {
    parsed = payload ? JSON.parse(payload) : {};
  } catch {
    parsed = {};
  }
  return dispatch(hook, parsed ?? {});
}
