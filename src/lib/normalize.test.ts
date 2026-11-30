import { describe, expect, it } from "vitest";
import { normalizeRequestSpec, normalizeScratchpadState } from "./normalize";
import type { ScratchpadState } from "../types";

describe("IPC serde skip_serializing_if normalizers", () => {
  it("hydrates omitted empty Vec and String fields from Rust serde_json payloads", () => {
    // Exact sparse JSON produced by Rust's `serde_json::to_string(&default_scratchpad_state())`
    const sparseFromRust = JSON.parse(`{
      "tabs": [
        {
          "id": "tab-1",
          "spec": {
            "name": "Untitled Request",
            "method": "GET",
            "url": "",
            "auth": { "type": "none" },
            "body": { "mode": "none" },
            "settings": {
              "verify_ssl": true,
              "follow_redirects": true,
              "timeout_ms": 30000
            }
          }
        }
      ],
      "active_tab_id": "tab-1"
    }`) as ScratchpadState;

    const normalized = normalizeScratchpadState(sparseFromRust);
    const spec = normalized.tabs[0].spec;

    expect(spec.description).toBe("");
    expect(spec.query_params).toEqual([]);
    expect(spec.path_params).toEqual([]);
    expect(spec.headers).toEqual([]);
    expect(spec.examples).toEqual([]);
    expect(spec.body.content).toBe("");
    expect(spec.body.form_fields).toEqual([]);
    expect(spec.body.multipart_fields).toEqual([]);
    expect(spec.auth.token).toBe("");
    expect(spec.auth.add_to).toBe("header");
  });

  it("normalizes saved examples whose request_overrides were skipped when empty", () => {
    const sparseReq = JSON.parse(`{
      "name": "Discover",
      "method": "GET",
      "url": "https://example.com",
      "examples": [
        {
          "name": "401",
          "status": 401,
          "status_text": "Unauthorized",
          "body": "{}"
        }
      ]
    }`);

    const spec = normalizeRequestSpec(sparseReq);
    expect(spec.examples[0].headers).toEqual([]);
    expect(spec.examples[0].request_overrides).toEqual({
      query_params: [],
      headers: [],
      body: "",
    });
  });
});
