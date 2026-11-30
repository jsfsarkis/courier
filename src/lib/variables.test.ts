import { describe, expect, it } from "vitest";
import {
  analyzeRequestVariables,
  extractVariableTokens,
  interpolateText,
} from "./variables";
import { createDefaultRequestSpec, type ResolvedVariable } from "../types";

describe("frontend variable resolution & diagnostics", () => {
  const stagingVars: Record<string, ResolvedVariable> = {
    url_listener: {
      value: "https://staging.podeo.co",
      source: "environments/staging.yaml",
      is_secret: false,
    },
    fa_token: {
      value: "staging-secret-jwt",
      source: ".env.local",
      is_secret: true,
    },
  };

  const prodVars: Record<string, ResolvedVariable> = {
    url_listener: {
      value: "https://api.podeo.co",
      source: "environments/production.yaml",
      is_secret: false,
    },
    fa_token: {
      value: "prod-secret-jwt",
      source: ".env.production.local",
      is_secret: true,
    },
  };

  it("extracts and interpolates both {{var}} and <<var>> tokens", () => {
    const raw = "<<url_listener>>/v6/{{ endpoint }}?token=<<fa_token>>";
    expect(extractVariableTokens(raw)).toEqual([
      "endpoint",
      "url_listener",
      "fa_token",
    ]);
    expect(interpolateText(raw, stagingVars)).toBe(
      "https://staging.podeo.co/v6/{{ endpoint }}?token=staging-secret-jwt",
    );
  });

  it("updates resolved URL preview immediately on environment switch and flags unresolved variables", () => {
    const spec = createDefaultRequestSpec({
      url: "<<url_listener>>/api/curations/:version/discover",
      path_params: [{ key: "version", value: "v6", active: true, description: "" }],
      query_params: [{ key: "page", value: "{{page_num}}", active: true, description: "" }],
      headers: [{ key: "fa-token", value: "<<fa_token>>", active: true, description: "" }],
      body: {
        mode: "json",
        content: '{"cursor": "{{missing_cursor}}"}',
        form_fields: [],
        multipart_fields: [],
      },
    });

    const stagingDiag = analyzeRequestVariables(spec, null, stagingVars);
    expect(stagingDiag.hasDynamicUrl).toBe(true);
    expect(stagingDiag.resolvedUrlPreview).toBe(
      "https://staging.podeo.co/api/curations/v6/discover?page={{page_num}}",
    );
    expect(stagingDiag.unresolvedVariables).toEqual(["page_num", "missing_cursor"]);

    const prodDiag = analyzeRequestVariables(spec, null, prodVars);
    expect(prodDiag.resolvedUrlPreview).toBe(
      "https://api.podeo.co/api/curations/v6/discover?page={{page_num}}",
    );
  });
});
