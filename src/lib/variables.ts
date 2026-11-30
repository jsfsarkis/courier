import type { InheritedContextPreview } from "./inheritance";
import type { AuthConfig, RequestSpec, ResolvedVariable } from "../types";

const MUSTACHE_REGEX = /\{\{\s*([^{}\s][^{}]*?)\s*\}\}/g;
const HOPPSCOTCH_REGEX = /<<\s*([^<>\s][^<>]*?)\s*>>/g;

/**
 * Extracts unique variable names referenced via `{{var}}` or `<<var>>` in order of appearance.
 */
export function extractVariableTokens(input: string): string[] {
  if (!input) {
    return [];
  }
  const seen = new Set<string>();
  const ordered: string[] = [];

  for (const regex of [MUSTACHE_REGEX, HOPPSCOTCH_REGEX]) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      const name = match[1].trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        ordered.push(name);
      }
    }
  }
  return ordered;
}

/**
 * Resolves `{{var}}` and `<<var>>` tokens against `resolvedVars`, leaving unresolved tokens intact.
 */
export function interpolateText(
  input: string,
  resolvedVars: Record<string, ResolvedVariable>,
): string {
  if (!input) {
    return "";
  }
  const afterMustache = input.replace(MUSTACHE_REGEX, (full, rawKey: string) => {
    const entry = resolvedVars[rawKey.trim()];
    return entry !== undefined ? entry.value : full;
  });
  return afterMustache.replace(HOPPSCOTCH_REGEX, (full, rawKey: string) => {
    const entry = resolvedVars[rawKey.trim()];
    return entry !== undefined ? entry.value : full;
  });
}

export function findUnresolvedInText(
  input: string,
  resolvedVars: Record<string, ResolvedVariable>,
): string[] {
  return extractVariableTokens(input).filter((name) => !(name in resolvedVars));
}

function substitutePathParamsPreview(
  urlStr: string,
  pathParams: RequestSpec["path_params"],
  resolvedVars: Record<string, ResolvedVariable>,
): string {
  if (pathParams.length === 0) {
    return urlStr;
  }

  const map = new Map<string, string>();
  for (const item of pathParams) {
    if (item.active && item.key.trim()) {
      map.set(
        item.key.trim().replace(/^:/, ""),
        interpolateText(item.value, resolvedVars),
      );
    }
  }
  if (map.size === 0) {
    return urlStr;
  }

  let prefix = "";
  let remainder = "";
  const schemeIdx = urlStr.indexOf("://");
  if (schemeIdx >= 0) {
    const afterScheme = urlStr.slice(schemeIdx + 3);
    const slashIdx = afterScheme.indexOf("/");
    if (slashIdx < 0) {
      return urlStr;
    }
    const splitAt = schemeIdx + 3 + slashIdx;
    prefix = urlStr.slice(0, splitAt);
    remainder = urlStr.slice(splitAt);
  } else if (urlStr.startsWith("/")) {
    remainder = urlStr;
  } else {
    const slashIdx = urlStr.indexOf("/");
    if (slashIdx < 0) {
      return urlStr;
    }
    prefix = urlStr.slice(0, slashIdx);
    remainder = urlStr.slice(slashIdx);
  }

  const qOrHashIdx = remainder.search(/[?#]/);
  const pathPart = qOrHashIdx >= 0 ? remainder.slice(0, qOrHashIdx) : remainder;
  const tail = qOrHashIdx >= 0 ? remainder.slice(qOrHashIdx) : "";

  const replaced = pathPart
    .split("/")
    .map((seg) => {
      if (seg.startsWith(":") && seg.length > 1) {
        const val = map.get(seg.slice(1));
        if (val) {
          return encodeURIComponent(val);
        }
      }
      return seg;
    })
    .join("/");

  return `${prefix}${replaced}${tail}`;
}

function collectAuthFields(auth: AuthConfig): string[] {
  switch (auth.type) {
    case "bearer":
      return [auth.token];
    case "basic":
      return [auth.username, auth.password];
    case "api_key":
      return [auth.key_name, auth.key_value];
    default:
      return [];
  }
}

export interface RequestVariableAnalysis {
  referencedVariables: string[];
  unresolvedVariables: string[];
  resolvedUrlPreview: string;
  hasDynamicUrl: boolean;
}

/**
 * Scans every active field of `spec` (plus inherited parent Auth & Headers) to surface unresolved
 * `{{var}}` / `<<var>>` tokens and compute an immediate live resolved URL preview.
 */
export function analyzeRequestVariables(
  spec: RequestSpec,
  inheritedContext: InheritedContextPreview | null,
  resolvedVars: Record<string, ResolvedVariable>,
): RequestVariableAnalysis {
  const fieldsToScan: string[] = [spec.url];

  for (const p of spec.path_params) {
    if (p.active && p.key.trim()) {
      fieldsToScan.push(p.value);
    }
  }
  for (const q of spec.query_params) {
    if (q.active && q.key.trim()) {
      fieldsToScan.push(q.key, q.value);
    }
  }
  for (const h of spec.headers) {
    if (h.active && h.key.trim()) {
      fieldsToScan.push(h.key, h.value);
    }
  }
  if (inheritedContext) {
    for (const ih of inheritedContext.inheritedHeaders) {
      if (!ih.overriddenByRequest) {
        fieldsToScan.push(ih.key, ih.value);
      }
    }
  }

  const effectiveAuth =
    spec.auth.type === "inherit" && inheritedContext
      ? inheritedContext.inheritedAuth.auth
      : spec.auth;
  fieldsToScan.push(...collectAuthFields(effectiveAuth));

  if (spec.body.mode === "json" || spec.body.mode === "raw") {
    fieldsToScan.push(spec.body.content);
  } else if (spec.body.mode === "urlencoded") {
    for (const f of spec.body.form_fields) {
      if (f.active && f.key.trim()) {
        fieldsToScan.push(f.key, f.value);
      }
    }
  } else if (spec.body.mode === "multipart") {
    for (const m of spec.body.multipart_fields) {
      if (m.active && m.key.trim()) {
        fieldsToScan.push(m.key, m.value);
      }
    }
  }

  const seen = new Set<string>();
  const referencedVariables: string[] = [];
  for (const text of fieldsToScan) {
    for (const token of extractVariableTokens(text)) {
      if (!seen.has(token)) {
        seen.add(token);
        referencedVariables.push(token);
      }
    }
  }

  const unresolvedVariables = referencedVariables.filter(
    (name) => !(name in resolvedVars),
  );

  // Build live resolved URL preview (base URL + `:path` params + active query params + API key query).
  const interpolatedBase = interpolateText(spec.url.trim(), resolvedVars);
  const withPaths = substitutePathParamsPreview(
    interpolatedBase,
    spec.path_params,
    resolvedVars,
  );

  const queryPairs: string[] = [];
  for (const q of spec.query_params) {
    if (q.active && q.key.trim()) {
      const k = interpolateText(q.key.trim(), resolvedVars);
      const v = interpolateText(q.value, resolvedVars);
      queryPairs.push(`${k}=${v}`);
    }
  }
  if (effectiveAuth.type === "api_key" && effectiveAuth.add_to === "query") {
    const k = interpolateText(effectiveAuth.key_name.trim(), resolvedVars);
    if (k) {
      const v = interpolateText(effectiveAuth.key_value, resolvedVars);
      queryPairs.push(`${k}=${v}`);
    }
  }

  const resolvedUrlPreview =
    queryPairs.length > 0
      ? `${withPaths}${withPaths.includes("?") ? "&" : "?"}${queryPairs.join("&")}`
      : withPaths;

  const urlRelatedTokens = [
    ...extractVariableTokens(spec.url),
    ...spec.path_params.flatMap((p) => (p.active ? extractVariableTokens(p.value) : [])),
    ...spec.query_params.flatMap((q) =>
      q.active ? [...extractVariableTokens(q.key), ...extractVariableTokens(q.value)] : [],
    ),
  ];
  const hasActivePathParamValue = spec.path_params.some(
    (p) => p.active && p.value.trim().length > 0,
  );
  const hasDynamicUrl =
    spec.url.trim().length > 0 &&
    (urlRelatedTokens.length > 0 || hasActivePathParamValue);

  return {
    referencedVariables,
    unresolvedVariables,
    resolvedUrlPreview,
    hasDynamicUrl,
  };
}
