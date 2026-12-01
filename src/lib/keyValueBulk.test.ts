import { describe, expect, it } from "vitest";
import { parseKeyValueBulk, serializeKeyValueBulk } from "./keyValueBulk";

describe("keyValueBulk helpers", () => {
  it("round-trips active and inactive rows while preserving descriptions", () => {
    const original = [
      { key: "page", value: "1", active: true, description: "1-based page" },
      { key: "debug", value: "true", active: false, description: "Verbose logs" },
    ];

    const text = serializeKeyValueBulk(original);
    expect(text).toBe("page: 1\n# debug: true");

    const parsed = parseKeyValueBulk(`${text}\nlimit=25`, original);
    expect(parsed).toEqual([
      { key: "page", value: "1", active: true, description: "1-based page" },
      { key: "debug", value: "true", active: false, description: "Verbose logs" },
      { key: "limit", value: "25", active: true, description: "" },
    ]);
  });
});
