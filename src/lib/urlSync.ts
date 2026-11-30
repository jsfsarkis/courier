import type { KeyValueItem } from "../types";

/**
 * Encodes query keys/values for URL bar display while preserving readable `{{var}}` and `<<var>>`
 * variable tokens instead of turning them into `%7B%7B...%7D%7D` or `%3C%3C...%3E%3E`.
 */
function encodeQueryPartPreservingVars(value: string): string {
  return encodeURIComponent(value)
    .replace(/%7B%7B/gi, "{{")
    .replace(/%7D%7D/gi, "}}")
    .replace(/%3C%3C/gi, "<<")
    .replace(/%3E%3E/gi, ">>")
    .replace(/%3A/gi, ":")
    .replace(/%2F/gi, "/");
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, "%20"));
  } catch {
    // Keep partial `%` sequences intact while the user is mid-keystroke.
    return value;
  }
}

/**
 * Combines `baseUrl` (stored without `?query`) and active `queryParams` into the display string
 * rendered inside the URL bar.
 */
export function buildDisplayUrl(baseUrl: string, queryParams: KeyValueItem[]): string {
  const hashIdx = baseUrl.indexOf("#");
  const withoutHash = hashIdx >= 0 ? baseUrl.slice(0, hashIdx) : baseUrl;
  const hashPart = hashIdx >= 0 ? baseUrl.slice(hashIdx) : "";

  const active = queryParams.filter((item) => item.active && item.key.trim().length > 0);
  if (active.length === 0) {
    return baseUrl;
  }

  const serialized = active
    .map((item) => {
      const k = encodeQueryPartPreservingVars(item.key.trim());
      const v = encodeQueryPartPreservingVars(item.value);
      return `${k}=${v}`;
    })
    .join("&");

  const separator = withoutHash.includes("?") ? "&" : "?";
  return `${withoutHash}${separator}${serialized}${hashPart}`;
}

/**
 * Parses an edited URL bar string back into `(baseUrl, queryParams)` while preserving any
 * inactive rows and existing parameter descriptions from `existingQueryParams`.
 */
export function parseDisplayUrl(
  displayUrl: string,
  existingQueryParams: KeyValueItem[],
): { baseUrl: string; queryParams: KeyValueItem[] } {
  const hashIdx = displayUrl.indexOf("#");
  const withoutHash = hashIdx >= 0 ? displayUrl.slice(0, hashIdx) : displayUrl;
  const hashPart = hashIdx >= 0 ? displayUrl.slice(hashIdx) : "";

  const qIdx = withoutHash.indexOf("?");
  const basePart = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  const rawQuery = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : "";

  const inactiveRows = existingQueryParams.filter((item) => !item.active);

  // Pool existing active descriptions by key so typing in the URL bar never wipes docs.
  const activeDescriptionBuckets = new Map<string, string[]>();
  for (const item of existingQueryParams) {
    if (item.active && item.description) {
      const list = activeDescriptionBuckets.get(item.key) ?? [];
      list.push(item.description);
      activeDescriptionBuckets.set(item.key, list);
    }
  }

  const parsedActive: KeyValueItem[] = [];
  if (rawQuery.length > 0) {
    for (const pair of rawQuery.split("&")) {
      if (pair.length === 0) {
        continue;
      }
      const eqIdx = pair.indexOf("=");
      const rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
      const rawVal = eqIdx >= 0 ? pair.slice(eqIdx + 1) : "";
      const key = safeDecodeURIComponent(rawKey);
      const value = safeDecodeURIComponent(rawVal);

      if (key.length === 0 && value.length === 0) {
        continue;
      }

      const descList = activeDescriptionBuckets.get(key);
      const description = descList && descList.length > 0 ? (descList.shift() ?? "") : "";

      parsedActive.push({
        key,
        value,
        active: true,
        description,
      });
    }
  }

  return {
    baseUrl: `${basePart}${hashPart}`,
    queryParams: [...parsedActive, ...inactiveRows],
  };
}

/**
 * Extracts `:param` segments from the URL path (ignoring `:port` in `host:8080` and scheme `://`),
 * preserving values, active states, and descriptions for parameters that remain in the path.
 */
export function syncPathParams(
  baseUrl: string,
  existingPathParams: KeyValueItem[],
): KeyValueItem[] {
  const pathPart = extractUrlPath(baseUrl);
  if (!pathPart) {
    return [];
  }

  const seen = new Set<string>();
  const names: string[] = [];

  for (const seg of pathPart.split("/")) {
    if (seg.startsWith(":") && seg.length > 1) {
      const paramName = seg.slice(1).trim();
      if (paramName && !seen.has(paramName)) {
        seen.add(paramName);
        names.push(paramName);
      }
    }
  }

  const byKey = new Map<string, KeyValueItem>();
  for (const item of existingPathParams) {
    const normalized = item.key.trim().replace(/^:/, "");
    if (normalized && !byKey.has(normalized)) {
      byKey.set(normalized, item);
    }
  }

  return names.map((name) => {
    const prev = byKey.get(name);
    return {
      key: name,
      value: prev?.value ?? "",
      active: prev?.active ?? true,
      description: prev?.description ?? "",
    };
  });
}

function extractUrlPath(urlStr: string): string {
  const trimmed = urlStr.trim();
  if (!trimmed) {
    return "";
  }

  let remainder = "";
  const schemeIdx = trimmed.indexOf("://");
  if (schemeIdx >= 0) {
    const afterScheme = trimmed.slice(schemeIdx + 3);
    const slashIdx = afterScheme.indexOf("/");
    if (slashIdx < 0) {
      return "";
    }
    remainder = afterScheme.slice(slashIdx);
  } else if (trimmed.startsWith("/")) {
    remainder = trimmed;
  } else {
    const slashIdx = trimmed.indexOf("/");
    if (slashIdx < 0) {
      return "";
    }
    remainder = trimmed.slice(slashIdx);
  }

  const qOrHashIdx = remainder.search(/[?#]/);
  return qOrHashIdx >= 0 ? remainder.slice(0, qOrHashIdx) : remainder;
}
