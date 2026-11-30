import { parseDisplayUrl, syncPathParams } from "../urlSync";
import { interpolateText } from "../variables";
import {
  createDefaultAuthConfig,
  createDefaultRequestSpec,
  type KeyValueItem,
  type MultipartField,
  type RequestSpec,
  type ResolvedVariable,
} from "../../types";

export function isCurlCommand(text: string): boolean {
  const trimmed = text.trimStart();
  return /^curl(?:\s|$)/i.test(trimmed);
}

/**
 * Tokenizes a POSIX shell `curl` command, handling line continuations (`\\\n`),
 * single quotes, double quotes, and ANSI-C `$'...'` strings.
 */
function tokenizeShellCommand(raw: string): string[] {
  const normalized = raw.replace(/\\\r?\n/g, " ");
  const tokens: string[] = [];
  let current = "";
  let inToken = false;
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];

    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = "";
        inToken = false;
      }
      i += 1;
      continue;
    }

    inToken = true;

    if (ch === "$" && normalized[i + 1] === "'") {
      i += 2;
      while (i < normalized.length && normalized[i] !== "'") {
        if (normalized[i] === "\\" && i + 1 < normalized.length) {
          const next = normalized[i + 1];
          if (next === "n") current += "\n";
          else if (next === "r") current += "\r";
          else if (next === "t") current += "\t";
          else current += next;
          i += 2;
        } else {
          current += normalized[i];
          i += 1;
        }
      }
      i += 1;
    } else if (ch === "'") {
      i += 1;
      while (i < normalized.length && normalized[i] !== "'") {
        current += normalized[i];
        i += 1;
      }
      i += 1;
    } else if (ch === '"') {
      i += 1;
      while (i < normalized.length && normalized[i] !== '"') {
        if (normalized[i] === "\\" && i + 1 < normalized.length) {
          const next = normalized[i + 1];
          if (next === "n") current += "\n";
          else if (next === "t") current += "\t";
          else current += next;
          i += 2;
        } else {
          current += normalized[i];
          i += 1;
        }
      }
      i += 1;
    } else if (ch === "\\" && i + 1 < normalized.length) {
      current += normalized[i + 1];
      i += 2;
    } else {
      current += ch;
      i += 1;
    }
  }

  if (inToken) {
    tokens.push(current);
  }
  return tokens;
}

export function parseCurlCommand(rawCurl: string): RequestSpec {
  const tokens = tokenizeShellCommand(rawCurl);
  if (tokens.length === 0 || tokens[0].toLowerCase() !== "curl") {
    throw new Error("Input does not start with a `curl` command.");
  }

  let explicitMethod: string | null = null;
  let forceGet = false;
  let rawUrl = "";
  const headers: KeyValueItem[] = [];
  const dataParts: string[] = [];
  const multipartFields: MultipartField[] = [];
  let basicUserPass: string | null = null;
  let verifySsl = true;
  let followRedirects = true;
  let forcedJson = false;

  let i = 1;
  while (i < tokens.length) {
    const tok = tokens[i];
    const next = () => {
      i += 1;
      return tokens[i] ?? "";
    };

    if (tok === "-X" || tok === "--request") {
      explicitMethod = next().toUpperCase();
    } else if (tok.startsWith("-X") && tok.length > 2) {
      explicitMethod = tok.slice(2).toUpperCase();
    } else if (tok === "--url") {
      rawUrl = next();
    } else if (tok === "-H" || tok === "--header") {
      const h = next();
      const colonIdx = h.indexOf(":");
      if (colonIdx > 0) {
        headers.push({
          key: h.slice(0, colonIdx).trim(),
          value: h.slice(colonIdx + 1).trim(),
          active: true,
          description: "",
        });
      }
    } else if (
      tok === "-d" ||
      tok === "--data" ||
      tok === "--data-raw" ||
      tok === "--data-binary" ||
      tok === "--data-urlencode"
    ) {
      dataParts.push(next());
    } else if (tok === "--json") {
      dataParts.push(next());
      forcedJson = true;
    } else if (tok === "-F" || tok === "--form") {
      const formExpr = next();
      const eqIdx = formExpr.indexOf("=");
      if (eqIdx > 0) {
        const key = formExpr.slice(0, eqIdx).trim();
        let val = formExpr.slice(eqIdx + 1).trim();
        let fieldType: "text" | "file" = "text";
        if (val.startsWith("@")) {
          fieldType = "file";
          val = val.slice(1).split(";")[0];
        }
        multipartFields.push({
          key,
          value: val,
          field_type: fieldType,
          active: true,
          description: "",
        });
      }
    } else if (tok === "-u" || tok === "--user") {
      basicUserPass = next();
    } else if (tok === "-k" || tok === "--insecure") {
      verifySsl = false;
    } else if (tok === "-L" || tok === "--location") {
      followRedirects = true;
    } else if (tok === "-G" || tok === "--get") {
      forceGet = true;
    } else if (tok === "-I" || tok === "--head") {
      explicitMethod = "HEAD";
    } else if (tok.startsWith("-")) {
      // Skip value-bearing common flags such as `-o file` or `--connect-timeout 5`.
      if (
        matchesFlagWithArg(tok) &&
        i + 1 < tokens.length &&
        !tokens[i + 1].startsWith("-")
      ) {
        i += 1;
      }
    } else if (!rawUrl) {
      rawUrl = tok;
    }

    i += 1;
  }

  if (!rawUrl) {
    throw new Error("Could not find a target URL in the cURL command.");
  }

  // Extract Bearer/Basic auth headers into structured AuthConfig when present.
  let auth = createDefaultAuthConfig("none");
  const remainingHeaders: KeyValueItem[] = [];

  for (const h of headers) {
    if (h.key.toLowerCase() === "authorization") {
      if (/^bearer\s+/i.test(h.value)) {
        auth = {
          ...createDefaultAuthConfig("bearer"),
          token: h.value.replace(/^bearer\s+/i, "").trim(),
        };
        continue;
      }
      if (/^basic\s+/i.test(h.value)) {
        try {
          const decoded = atob(h.value.replace(/^basic\s+/i, "").trim());
          const sep = decoded.indexOf(":");
          auth = {
            ...createDefaultAuthConfig("basic"),
            username: sep >= 0 ? decoded.slice(0, sep) : decoded,
            password: sep >= 0 ? decoded.slice(sep + 1) : "",
          };
          continue;
        } catch {
          // Keep raw Authorization header if token is a `{{var}}` placeholder rather than base64.
        }
      }
    }
    remainingHeaders.push(h);
  }

  if (basicUserPass !== null) {
    const sep = basicUserPass.indexOf(":");
    auth = {
      ...createDefaultAuthConfig("basic"),
      username: sep >= 0 ? basicUserPass.slice(0, sep) : basicUserPass,
      password: sep >= 0 ? basicUserPass.slice(sep + 1) : "",
    };
  }

  const contentTypeHeader =
    remainingHeaders
      .find((h) => h.key.toLowerCase() === "content-type")
      ?.value.toLowerCase() ?? "";

  const { baseUrl, queryParams } = parseDisplayUrl(rawUrl, []);
  const pathParams = syncPathParams(baseUrl, []);

  let method = explicitMethod;
  if (!method) {
    if (forceGet) {
      method = "GET";
    } else if (dataParts.length > 0 || multipartFields.length > 0) {
      method = "POST";
    } else {
      method = "GET";
    }
  }

  const spec = createDefaultRequestSpec({
    name: deriveRequestNameFromUrl(baseUrl),
    method,
    url: baseUrl,
    path_params: pathParams,
    query_params: queryParams,
    headers: remainingHeaders,
    auth,
    settings: {
      verify_ssl: verifySsl,
      follow_redirects: followRedirects,
      timeout_ms: 30_000,
    },
  });

  if (multipartFields.length > 0) {
    spec.body = {
      mode: "multipart",
      content: "",
      form_fields: [],
      multipart_fields: multipartFields,
    };
  } else if (dataParts.length > 0 && forceGet) {
    for (const part of dataParts) {
      const extra = parseDisplayUrl(`?${part}`, []).queryParams;
      spec.query_params.push(...extra);
    }
  } else if (dataParts.length > 0) {
    const joined = dataParts.join("&");
    const looksJson =
      forcedJson ||
      contentTypeHeader.includes("json") ||
      isLikelyJsonPayload(joined);

    if (looksJson) {
      spec.body = {
        mode: "json",
        content: prettifyIfValidJson(joined),
        form_fields: [],
        multipart_fields: [],
      };
    } else if (contentTypeHeader.includes("x-www-form-urlencoded")) {
      spec.body = {
        mode: "urlencoded",
        content: "",
        form_fields: parseDisplayUrl(`?${joined}`, []).queryParams,
        multipart_fields: [],
      };
    } else {
      spec.body = {
        mode: "raw",
        content: joined,
        form_fields: [],
        multipart_fields: [],
      };
    }
  }

  return spec;
}

function matchesFlagWithArg(flag: string): boolean {
  return [
    "-o",
    "--output",
    "-A",
    "--user-agent",
    "-e",
    "--referer",
    "-b",
    "--cookie",
    "-c",
    "--cookie-jar",
    "--connect-timeout",
    "-m",
    "--max-time",
    "-x",
    "--proxy",
  ].includes(flag);
}

function isLikelyJsonPayload(text: string): boolean {
  const t = text.trim();
  if (!(t.startsWith("{") || t.startsWith("["))) {
    return false;
  }
  try {
    JSON.parse(t);
    return true;
  } catch {
    return t.startsWith("{") && t.endsWith("}");
  }
}

function prettifyIfValidJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function deriveRequestNameFromUrl(baseUrl: string): string {
  const withoutVars = baseUrl.replace(/^https?:\/\/[^/]+/i, "");
  const segments = withoutVars
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith("<<") && !s.startsWith("{{"));
  const last = segments[segments.length - 1];
  return last ? last : "Imported cURL";
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Generates a formatted multiline POSIX `curl` command from `spec`, optionally interpolating
 * active environment variables (`resolvedVars`).
 */
export function toCurlCommand(
  spec: RequestSpec,
  resolvedVars: Record<string, ResolvedVariable> = {},
): string {
  const sub = (val: string) => interpolateText(val, resolvedVars);

  let url = sub(spec.url.trim());
  for (const p of spec.path_params) {
    if (p.active && p.key.trim() && p.value) {
      const k = p.key.trim().replace(/^:/, "");
      url = url.replace(
        new RegExp(`:${k}(?=/|\\?|#|$)`, "g"),
        encodeURIComponent(sub(p.value)),
      );
    }
  }

  const queryParts: string[] = [];
  for (const q of spec.query_params) {
    if (q.active && q.key.trim()) {
      queryParts.push(
        `${encodeURIComponent(sub(q.key.trim()))}=${encodeURIComponent(sub(q.value))}`,
      );
    }
  }
  if (spec.auth.type === "api_key" && spec.auth.add_to === "query" && spec.auth.key_name.trim()) {
    queryParts.push(
      `${encodeURIComponent(sub(spec.auth.key_name.trim()))}=${encodeURIComponent(
        sub(spec.auth.key_value),
      )}`,
    );
  }
  if (queryParts.length > 0) {
    url = `${url}${url.includes("?") ? "&" : "?"}${queryParts.join("&")}`;
  }

  const lines: string[] = [`curl -X ${spec.method.toUpperCase()} ${shellSingleQuote(url)}`];

  if (!spec.settings.verify_ssl) {
    lines.push("  --insecure");
  }
  if (spec.settings.follow_redirects) {
    lines.push("  --location");
  }

  const seenHeaders = new Set<string>();
  for (const h of spec.headers) {
    if (h.active && h.key.trim()) {
      seenHeaders.add(h.key.trim().toLowerCase());
      lines.push(`  -H ${shellSingleQuote(`${sub(h.key.trim())}: ${sub(h.value)}`)}`);
    }
  }

  if (!seenHeaders.has("authorization")) {
    if (spec.auth.type === "bearer" && spec.auth.token.trim()) {
      lines.push(`  -H ${shellSingleQuote(`Authorization: Bearer ${sub(spec.auth.token.trim())}`)}`);
    } else if (spec.auth.type === "basic" && (spec.auth.username || spec.auth.password)) {
      lines.push(
        `  -u ${shellSingleQuote(`${sub(spec.auth.username)}:${sub(spec.auth.password)}`)}`,
      );
    } else if (
      spec.auth.type === "api_key" &&
      spec.auth.add_to !== "query" &&
      spec.auth.key_name.trim()
    ) {
      lines.push(
        `  -H ${shellSingleQuote(`${sub(spec.auth.key_name.trim())}: ${sub(spec.auth.key_value)}`)}`,
      );
    }
  }

  if (spec.body.mode === "json") {
    if (!seenHeaders.has("content-type")) {
      lines.push("  -H 'Content-Type: application/json'");
    }
    if (spec.body.content) {
      lines.push(`  --data-raw ${shellSingleQuote(sub(spec.body.content))}`);
    }
  } else if (spec.body.mode === "raw" && spec.body.content) {
    if (!seenHeaders.has("content-type")) {
      lines.push("  -H 'Content-Type: text/plain'");
    }
    lines.push(`  --data-raw ${shellSingleQuote(sub(spec.body.content))}`);
  } else if (spec.body.mode === "urlencoded") {
    if (!seenHeaders.has("content-type")) {
      lines.push("  -H 'Content-Type: application/x-www-form-urlencoded'");
    }
    const encoded = spec.body.form_fields
      .filter((f) => f.active && f.key.trim())
      .map(
        (f) =>
          `${encodeURIComponent(sub(f.key.trim()))}=${encodeURIComponent(sub(f.value))}`,
      )
      .join("&");
    lines.push(`  --data-raw ${shellSingleQuote(encoded)}`);
  } else if (spec.body.mode === "multipart") {
    for (const m of spec.body.multipart_fields) {
      if (!m.active || !m.key.trim()) continue;
      const val =
        m.field_type === "file" ? `@${sub(m.value)}` : sub(m.value);
      lines.push(`  -F ${shellSingleQuote(`${sub(m.key.trim())}=${val}`)}`);
    }
  }

  return lines.join(" \\\n");
}
