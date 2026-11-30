export interface PaletteActionItem {
  id: string;
  category:
    | "Endpoint"
    | "Tab"
    | "Request"
    | "Environment"
    | "Workspace"
    | "Converter"
    | "Git"
    | "View";
  label: string;
  subtitle?: string;
  shortcut?: string;
  methodBadge?: string;
  keywords?: string;
  run: () => void | Promise<void>;
}

/**
 * Multi-token case-insensitive matcher for the `Mod+K` Command Palette.
 * Ranks title prefix and title substring hits ahead of subtitle/category matches.
 */
export function filterPaletteItems(
  items: PaletteActionItem[],
  rawQuery: string,
): PaletteActionItem[] {
  const tokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) {
    return items;
  }

  const scored: { item: PaletteActionItem; score: number }[] = [];

  for (const item of items) {
    const labelLower = item.label.toLowerCase();
    const haystack = [
      item.category,
      item.label,
      item.subtitle ?? "",
      item.methodBadge ?? "",
      item.keywords ?? "",
    ]
      .join(" ")
      .toLowerCase();

    if (!tokens.every((tok) => haystack.includes(tok))) {
      continue;
    }

    let score = 0;
    const joined = tokens.join(" ");
    if (labelLower.startsWith(joined)) {
      score += 30;
    } else if (labelLower.includes(joined)) {
      score += 15;
    }
    if (tokens.every((tok) => labelLower.includes(tok))) {
      score += 10;
    }

    scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}
