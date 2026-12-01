import { describe, expect, it } from "vitest";
import {
  analyzeRequestVariables,
  extractVariableTokens,
  interpolateText,
  tokenizeUrlForHighlight,
} from "./variables";
import { createDefaultRequestSpec, type ResolvedVariable } from "../types";

describe("frontend variable resolution & diagnostics", () => {
  const stagingVars: Record<string, ResolvedVariable> = {
    base_url: {
      value: "https://staging.example.com",
      source: "environments/staging.yaml",
      is_secret: false,
    },
    api_key: {
      value: "staging-secret-jwt",
      source: ".env.local",
      is_secret: true,
    },
  };

  const prodVars: Record<string, ResolvedVariable> = {
    base_url: {
      value: "https://api.example.com",
      source: "environments/production.yaml",
      is_secret: false,
    },
    api_key: {
      value: "prod-secret-jwt",
      source: ".env.production.local",
      is_secret: true,
    },
  };

  it("extracts and interpolates both {{var}} and <<var>> tokens", () => {
    const raw = "<<base_url>>/v2/{{ endpoint }}?token=<<api_key>>";
    expect(extractVariableTokens(raw)).toEqual([
      "endpoint",
      "base_url",
      "api_key",
    ]);
    expect(interpolateText(raw, stagingVars)).toBe(
      "https://staging.example.com/v2/{{ endpoint }}?token=staging-secret-jwt",
    );
  });

  it("updates resolved URL preview immediately on environment switch and flags unresolved variables", () => {
    const spec = createDefaultRequestSpec({
      url: "<<base_url>>/api/:version/users",
      path_params: [{ key: "version", value: "v2", active: true, description: "" }],
      query_params: [{ key: "page", value: "{{page_num}}", active: true, description: "" }],
      headers: [{ key: "x-api-key", value: "<<api_key>>", active: true, description: "" }],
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
      "https://staging.example.com/api/v2/users?page={{page_num}}",
    );
    expect(stagingDiag.unresolvedVariables).toEqual(["page_num", "missing_cursor"]);

    const prodDiag = analyzeRequestVariables(spec, null, prodVars);
    expect(prodDiag.resolvedUrlPreview).toBe(
      "https://api.example.com/api/v2/users?page={{page_num}}",
    );
  });

  it("tokenizes display URLs character-for-character for inline variable and path highlights", () => {
    const raw = "<<base_url>>:8080/api/:version/users?key={{missing_key}}";
    const tokens = tokenizeUrlForHighlight(raw, stagingVars, [
      { key: "version", value: "v2", active: true, description: "" },
    ]);
    expect(tokens.map((t) => t.raw).join("")).toBe(raw);
    expect(tokens.find((t) => t.raw === "<<base_url>>")?.kind).toBe("var-resolved");
    expect(tokens.find((t) => t.raw === ":version")?.kind).toBe("path-param-set");
    expect(tokens.find((t) => t.raw === "{{missing_key}}")?.kind).toBe("var-unresolved");
  });
});
