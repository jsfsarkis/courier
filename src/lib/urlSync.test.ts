import { describe, expect, it } from "vitest";
import { buildDisplayUrl, parseDisplayUrl, syncPathParams } from "./urlSync";
import type { KeyValueItem } from "../types";

describe("urlSync", () => {
  it("builds display URL with active params while preserving {{var}} and <<var>> syntax", () => {
    const params: KeyValueItem[] = [
      { key: "page", value: "1", active: true, description: "Page number" },
      { key: "token", value: "<<fa_token>>", active: true, description: "" },
      { key: "filter", value: "{{kind}}", active: true, description: "" },
      { key: "debug", value: "true", active: false, description: "Disabled" },
    ];

    const display = buildDisplayUrl("<<url_listener>>/api/v6/discover", params);
    expect(display).toBe("<<url_listener>>/api/v6/discover?page=1&token=<<fa_token>>&filter={{kind}}");
  });

  it("parses display URL while keeping inactive rows and existing descriptions", () => {
    const existing: KeyValueItem[] = [
      { key: "page", value: "1", active: true, description: "1-based page index" },
      { key: "debug", value: "1", active: false, description: "Verbose server logs" },
    ];

    const { baseUrl, queryParams } = parseDisplayUrl(
      "https://api.example.com/v6/discover?page=3&limit=25",
      existing,
    );

    expect(baseUrl).toBe("https://api.example.com/v6/discover");
    expect(queryParams).toEqual([
      { key: "page", value: "3", active: true, description: "1-based page index" },
      { key: "limit", value: "25", active: true, description: "" },
      { key: "debug", value: "1", active: false, description: "Verbose server logs" },
    ]);
  });

  it("extracts :path params without matching localhost :port or scheme", () => {
    const prev: KeyValueItem[] = [
      { key: "id", value: "42", active: true, description: "Podcast ID" },
      { key: "removed", value: "old", active: true, description: "" },
    ];

    const synced = syncPathParams(
      "http://localhost:8080/api/podcasts/:id/episodes/:episodeId",
      prev,
    );

    expect(synced).toEqual([
      { key: "id", value: "42", active: true, description: "Podcast ID" },
      { key: "episodeId", value: "", active: true, description: "" },
    ]);
  });
});
