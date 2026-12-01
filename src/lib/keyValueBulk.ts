import type { KeyValueItem } from "../types";

/**
 * Serializes key-value rows into `key: value` lines (`# key: value` when inactive).
 */
export function serializeKeyValueBulk(items: KeyValueItem[]): string {
  return items
    .filter((item) => item.key.trim().length > 0 || item.value.trim().length > 0)
    .map((item) => {
      const line = `${item.key}: ${item.value}`;
      return item.active ? line : `# ${line}`;
    })
    .join("\n");
}

/**
 * Parses `key: value` (or `key=value`) bulk text back into `KeyValueItem[]` while
 * preserving per-key `description` metadata from `previousItems`.
 */
export function parseKeyValueBulk(
  raw: string,
  previousItems: KeyValueItem[] = [],
): KeyValueItem[] {
  const remainingDescriptions = new Map<string, string[]>();
  for (const prev of previousItems) {
    const norm = prev.key.trim().toLowerCase();
    if (!norm || !prev.description) continue;
    const list = remainingDescriptions.get(norm) ?? [];
    list.push(prev.description);
    remainingDescriptions.set(norm, list);
  }

  const out: KeyValueItem[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    let active = true;
    let body = rawLine;
    if (/^\s*(#|\/\/)/.test(rawLine)) {
      active = false;
      body = rawLine.replace(/^\s*(?:#|\/\/)\s?/, "");
    }

    const colonIdx = body.indexOf(":");
    const eqIdx = body.indexOf("=");
    const sepIdx =
      colonIdx >= 0 && (eqIdx < 0 || colonIdx < eqIdx) ? colonIdx : eqIdx;

    const key = sepIdx >= 0 ? body.slice(0, sepIdx).trim() : body.trim();
    const value = sepIdx >= 0 ? body.slice(sepIdx + 1).trim() : "";
    if (!key && !value) continue;

    const descQueue = remainingDescriptions.get(key.toLowerCase());
    const description = descQueue && descQueue.length > 0 ? descQueue.shift()! : "";

    out.push({ key, value, active, description });
  }

  return out;
}
