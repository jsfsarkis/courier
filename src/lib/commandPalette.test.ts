import { describe, expect, it } from "vitest";
import { filterPaletteItems, type PaletteActionItem } from "./commandPalette";

describe("Mod+K command palette filtering", () => {
  const noop = () => {};
  const sample: PaletteActionItem[] = [
    {
      id: "ep-1",
      category: "Endpoint",
      label: "Discover",
      subtitle: "curations/discover.yaml",
      methodBadge: "GET",
      run: noop,
    },
    {
      id: "git-pull",
      category: "Git",
      label: "Git Pull (--rebase --autostash)",
      keywords: "sync fetch remote",
      run: noop,
    },
    {
      id: "env-staging",
      category: "Environment",
      label: "Switch Environment: Staging",
      run: noop,
    },
  ];

  it("matches multi-word queries across method badge, category, title, and path", () => {
    expect(filterPaletteItems(sample, "get curations").map((i) => i.id)).toEqual(["ep-1"]);
    expect(filterPaletteItems(sample, "git sync").map((i) => i.id)).toEqual(["git-pull"]);
    expect(filterPaletteItems(sample, "staging").map((i) => i.id)).toEqual(["env-staging"]);
    expect(filterPaletteItems(sample, "")).toHaveLength(3);
  });
});
