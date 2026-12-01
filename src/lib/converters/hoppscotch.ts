import { syncPathParams } from "../urlSync";
import { extractHoppscotchVariables } from "./environments";
import {
  createDefaultAuthConfig,
  createDefaultRequestSpec,
  type AuthConfig,
  type CollectionMeta,
  type ExampleRequestOverrides,
  type FolderEntry,
  type ImportedEnvironment,
  type KeyValueItem,
  type MultipartField,
  type RequestBody,
  type RequestEntry,
  type RequestSpec,
  type SavedExample,
  type WorkspaceSnapshot,
} from "../../types";

export interface ImportedCollectionBundle {
  collection: CollectionMeta;
  folders: FolderEntry[];
  requests: RequestEntry[];
  environments?: ImportedEnvironment[];
}

function slugifySegment(name: string, fallback = "item"): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug || slug === "collection" || slug === "_folder") {
    return fallback;
  }
  return slug;
}

function uniqueSlug(used: Set<string>, desired: string): string {
  if (!used.has(desired)) {
    used.add(desired);
    return desired;
  }
  let idx = 2;
  while (used.has(`${desired}-${idx}`)) {
    idx += 1;
  }
  const candidate = `${desired}-${idx}`;
  used.add(candidate);
  return candidate;
}

function normalizeHoppKeyValues(rawList: unknown): KeyValueItem[] {
  if (!Array.isArray(rawList)) {
    return [];
  }
  return rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      key: typeof item.key === "string" ? item.key : "",
      value: typeof item.value === "string" ? item.value : String(item.value ?? ""),
      active: typeof item.active === "boolean" ? item.active : true,
      description: typeof item.description === "string" ? item.description : "",
    }))
    .filter((kv) => kv.key.length > 0 || kv.value.length > 0);
}

function convertHoppAuth(
  rawAuth: unknown,
  defaultWhenMissing: "inherit" | "none",
): AuthConfig {
  if (!rawAuth || typeof rawAuth !== "object") {
    return createDefaultAuthConfig(defaultWhenMissing);
  }
  const a = rawAuth as Record<string, unknown>;
  if (a.authActive === false) {
    return createDefaultAuthConfig("none");
  }

  const rawType = typeof a.authType === "string" ? a.authType.toLowerCase() : "";
  if (rawType === "inherit") {
    return createDefaultAuthConfig("inherit");
  }
  if (rawType === "none" || rawType === "") {
    return createDefaultAuthConfig("none");
  }
  if (rawType === "bearer") {
    return {
      ...createDefaultAuthConfig("bearer"),
      token: typeof a.token === "string" ? a.token : "",
    };
  }
  if (rawType === "basic") {
    return {
      ...createDefaultAuthConfig("basic"),
      username: typeof a.username === "string" ? a.username : "",
      password: typeof a.password === "string" ? a.password : "",
    };
  }
  if (rawType === "api-key" || rawType === "apikey" || rawType === "api_key") {
    const rawAddTo =
      typeof a.addTo === "string"
        ? a.addTo.toLowerCase()
        : typeof a.in === "string"
          ? a.in.toLowerCase()
          : "header";
    return {
      ...createDefaultAuthConfig("api_key"),
      key_name: typeof a.key === "string" ? a.key : "",
      key_value: typeof a.value === "string" ? a.value : "",
      add_to: rawAddTo.includes("query") ? "query" : "header",
    };
  }

  return createDefaultAuthConfig(defaultWhenMissing);
}

function convertHoppBody(rawBody: unknown): RequestBody {
  const empty: RequestBody = {
    mode: "none",
    content: "",
    form_fields: [],
    multipart_fields: [],
  };
  if (!rawBody || typeof rawBody !== "object") {
    return empty;
  }

  const b = rawBody as Record<string, unknown>;
  const contentType =
    typeof b.contentType === "string" ? b.contentType.toLowerCase() : "";
  if (!contentType) {
    return empty;
  }

  if (contentType.includes("json")) {
    return {
      ...empty,
      mode: "json",
      content: typeof b.body === "string" ? b.body : "",
    };
  }

  if (contentType.includes("x-www-form-urlencoded")) {
    let formFields: KeyValueItem[] = [];
    if (Array.isArray(b.body)) {
      formFields = normalizeHoppKeyValues(b.body);
    } else if (typeof b.body === "string" && b.body.trim()) {
      // Hoppscotch stores urlencoded rows as newline-delimited `key: value` strings.
      formFields = b.body
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const active = !line.startsWith("#");
          const clean = active ? line : line.slice(1).trim();
          const sep = clean.includes(":") ? clean.indexOf(":") : clean.indexOf("=");
          return {
            key: sep >= 0 ? clean.slice(0, sep).trim() : clean,
            value: sep >= 0 ? clean.slice(sep + 1).trim() : "",
            active,
            description: "",
          };
        });
    }
    return {
      ...empty,
      mode: "urlencoded",
      form_fields: formFields,
    };
  }

  if (contentType.includes("multipart/form-data")) {
    const rawList = Array.isArray(b.body) ? b.body : [];
    const multipartFields: MultipartField[] = rawList
      .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === "object"))
      .map((f) => {
        const isFile = Boolean(f.isFile);
        let value = "";
        if (typeof f.value === "string") {
          value = f.value;
        } else if (Array.isArray(f.value) && typeof f.value[0] === "string") {
          value = f.value[0];
        }
        return {
          key: typeof f.key === "string" ? f.key : "",
          value,
          field_type: isFile ? "file" : "text",
          active: typeof f.active === "boolean" ? f.active : true,
          description: typeof f.description === "string" ? f.description : "",
        };
      });
    return {
      ...empty,
      mode: "multipart",
      multipart_fields: multipartFields,
    };
  }

  return {
    ...empty,
    mode: "raw",
    content: typeof b.body === "string" ? b.body : "",
  };
}

/**
 * Computes minimal `ExampleRequestOverrides` by diffing a Hoppscotch saved response's
 * `originalRequest` against the parent `RequestSpec` so overrides like guest vs listener
 * `fa-token` headers or `page: 999` query params are preserved cleanly.
 */
function extractExampleOverrides(
  parentSpec: RequestSpec,
  originalReq: unknown,
): ExampleRequestOverrides {
  const empty: ExampleRequestOverrides = {
    query_params: [],
    headers: [],
    body: "",
  };
  if (!originalReq || typeof originalReq !== "object") {
    return empty;
  }

  const orig = originalReq as Record<string, unknown>;
  const origParams = normalizeHoppKeyValues(orig.params);
  const origHeaders = normalizeHoppKeyValues(orig.headers);
  const origBody = convertHoppBody(orig.body);

  const parentParamMap = new Map(
    parentSpec.query_params.map((p) => [`${p.key.toLowerCase()}:${p.active}`, p.value]),
  );
  const diffParams = origParams.filter((p) => {
    if (!p.active || !p.key.trim()) return false;
    return parentParamMap.get(`${p.key.toLowerCase()}:${p.active}`) !== p.value;
  });

  const parentHeaderMap = new Map(
    parentSpec.headers.map((h) => [`${h.key.toLowerCase()}:${h.active}`, h.value]),
  );
  const diffHeaders = origHeaders.filter((h) => {
    if (!h.active || !h.key.trim()) return false;
    return parentHeaderMap.get(`${h.key.toLowerCase()}:${h.active}`) !== h.value;
  });

  const diffBody =
    origBody.content && origBody.content !== parentSpec.body.content
      ? origBody.content
      : "";

  return {
    query_params: diffParams,
    headers: diffHeaders,
    body: diffBody,
  };
}

/**
 * Recovers the exact source-file key order of every `"responses": { ... }` map in raw JSON
 * before V8's `JSON.parse` hoists numeric status keys like `"401"` and `"500"` ahead of `"200 Guest"`.
 */
function extractResponsesKeyOrders(rawJson: string): string[][] {
  const results: string[][] = [];
  let i = 0;
  const n = rawJson.length;

  const skipWhitespace = () => {
    while (i < n && /\s/.test(rawJson[i])) i += 1;
  };

  const readJsonString = (): string | null => {
    if (rawJson[i] !== '"') return null;
    const start = i;
    i += 1;
    while (i < n) {
      const ch = rawJson[i];
      if (ch === "\\") {
        i += 2;
      } else if (ch === '"') {
        i += 1;
        try {
          return JSON.parse(rawJson.slice(start, i)) as string;
        } catch {
          return null;
        }
      } else {
        i += 1;
      }
    }
    return null;
  };

  const skipValue = () => {
    skipWhitespace();
    if (i >= n) return;
    if (rawJson[i] === '"') {
      readJsonString();
      return;
    }
    if (rawJson[i] === "{" || rawJson[i] === "[") {
      let depth = 0;
      while (i < n) {
        const ch = rawJson[i];
        if (ch === '"') {
          readJsonString();
          continue;
        }
        if (ch === "{" || ch === "[") depth += 1;
        else if (ch === "}" || ch === "]") {
          depth -= 1;
          if (depth === 0) {
            i += 1;
            return;
          }
        }
        i += 1;
      }
      return;
    }
    while (i < n && !/[,}\]\s]/.test(rawJson[i])) i += 1;
  };

  while (i < n) {
    if (rawJson[i] === '"') {
      const key = readJsonString();
      skipWhitespace();
      if (key === "responses" && rawJson[i] === ":") {
        i += 1;
        skipWhitespace();
        if (rawJson[i] === "{") {
          i += 1;
          const orderedKeys: string[] = [];
          while (i < n) {
            skipWhitespace();
            if (rawJson[i] === "}") {
              i += 1;
              break;
            }
            const respKey = readJsonString();
            skipWhitespace();
            if (respKey !== null && rawJson[i] === ":") {
              orderedKeys.push(respKey);
              i += 1;
              skipValue();
              skipWhitespace();
              if (rawJson[i] === ",") i += 1;
            } else {
              i += 1;
            }
          }
          results.push(orderedKeys);
          continue;
        }
      }
    } else {
      i += 1;
    }
  }

  return results;
}

function convertHoppSavedExamples(
  parentSpec: RequestSpec,
  rawResponses: unknown,
  sourceKeyOrder?: string[],
): SavedExample[] {
  if (!rawResponses || typeof rawResponses !== "object") {
    return [];
  }

  let entries: [string, Record<string, unknown>][];
  if (Array.isArray(rawResponses)) {
    entries = rawResponses
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item, idx) => [
        typeof item.name === "string" && item.name ? item.name : `Example ${idx + 1}`,
        item,
      ]);
  } else {
    const obj = rawResponses as Record<string, unknown>;
    entries = Object.entries(obj).filter(
      (pair): pair is [string, Record<string, unknown>] =>
        Boolean(pair[1] && typeof pair[1] === "object"),
    );
    if (sourceKeyOrder && sourceKeyOrder.length > 0) {
      const rank = new Map(sourceKeyOrder.map((k, idx) => [k, idx]));
      entries.sort(
        (a, b) => (rank.get(a[0]) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b[0]) ?? Number.MAX_SAFE_INTEGER),
      );
    }
  }

  return entries.map(([mapKey, val]) => {
    const name =
      typeof val.name === "string" && val.name.trim() ? val.name.trim() : mapKey;
    const status =
      typeof val.code === "number"
        ? val.code
        : typeof val.status === "number"
          ? val.status
          : 200;
    const statusText =
      typeof val.status === "string"
        ? val.status
        : typeof val.statusText === "string"
          ? val.statusText
          : "";

    return {
      name,
      status,
      status_text: statusText,
      headers: normalizeHoppKeyValues(val.headers),
      body: typeof val.body === "string" ? val.body : JSON.stringify(val.body ?? "", null, 2),
      request_overrides: extractExampleOverrides(parentSpec, val.originalRequest),
    };
  });
}

function convertHoppRequest(
  rawReq: Record<string, unknown>,
  responsesOrderQueue: string[][],
): RequestSpec {
  const endpoint =
    typeof rawReq.endpoint === "string"
      ? rawReq.endpoint
      : typeof rawReq.url === "string"
        ? rawReq.url
        : "";
  const explicitPathVars = normalizeHoppKeyValues(rawReq.requestVariables);
  const pathParams =
    explicitPathVars.length > 0
      ? explicitPathVars
      : syncPathParams(endpoint, []);

  const baseSpec = createDefaultRequestSpec({
    name:
      typeof rawReq.name === "string" && rawReq.name.trim()
        ? rawReq.name.trim()
        : "Untitled Request",
    method:
      typeof rawReq.method === "string" && rawReq.method.trim()
        ? rawReq.method.trim().toUpperCase()
        : "GET",
    url: endpoint,
    description: typeof rawReq.description === "string" ? rawReq.description : "",
    auth: convertHoppAuth(rawReq.auth, "inherit"),
    path_params: pathParams,
    query_params: normalizeHoppKeyValues(rawReq.params),
    headers: normalizeHoppKeyValues(rawReq.headers),
    body: convertHoppBody(rawReq.body),
  });

  const sourceOrder =
    rawReq.responses &&
    typeof rawReq.responses === "object" &&
    !Array.isArray(rawReq.responses)
      ? responsesOrderQueue.shift()
      : undefined;

  baseSpec.examples = convertHoppSavedExamples(
    baseSpec,
    rawReq.responses,
    sourceOrder,
  );
  return baseSpec;
}

/**
 * Imports a Hoppscotch JSON export (`v1`–`v17`), supporting single collection objects,
 * exported collection arrays (`[collection, ...]`), or standalone request JSON objects.
 */
export function parseHoppscotchJson(rawJson: string): ImportedCollectionBundle {
  const parsed: unknown = JSON.parse(rawJson);
  const responsesOrderQueue = extractResponsesKeyOrders(rawJson);

  const folders: FolderEntry[] = [];
  const requests: RequestEntry[] = [];

  const walkFolder = (
    rawNode: Record<string, unknown>,
    currentRelPath: string,
  ) => {
    const usedFolderSlugs = new Set<string>();
    const usedRequestSlugs = new Set<string>();

    const childFolders = Array.isArray(rawNode.folders) ? rawNode.folders : [];
    for (const sub of childFolders) {
      if (!sub || typeof sub !== "object") continue;
      const subObj = sub as Record<string, unknown>;
      const folderName =
        typeof subObj.name === "string" && subObj.name.trim()
          ? subObj.name.trim()
          : "Folder";
      const slug = uniqueSlug(usedFolderSlugs, slugifySegment(folderName, "folder"));
      const subRelPath = currentRelPath ? `${currentRelPath}/${slug}` : slug;

      folders.push({
        rel_path: subRelPath,
        meta: {
          name: folderName,
          description: typeof subObj.description === "string" ? subObj.description : "",
          auth: convertHoppAuth(subObj.auth, "inherit"),
          headers: normalizeHoppKeyValues(subObj.headers),
          order: [],
        },
      });

      walkFolder(subObj, subRelPath);
    }

    const childRequests = Array.isArray(rawNode.requests) ? rawNode.requests : [];
    for (const r of childRequests) {
      if (!r || typeof r !== "object") continue;
      const spec = convertHoppRequest(
        r as Record<string, unknown>,
        responsesOrderQueue,
      );
      const slug = uniqueSlug(usedRequestSlugs, slugifySegment(spec.name, "request"));
      const relPath = currentRelPath ? `${currentRelPath}/${slug}.yaml` : `${slug}.yaml`;
      requests.push({ rel_path: relPath, spec });
    }
  };

  // Case 1: Array of Hoppscotch collections (`[ { v, name, folders, requests }, ... ]`).
  if (Array.isArray(parsed)) {
    const validCols = parsed.filter(
      (c): c is Record<string, unknown> => Boolean(c && typeof c === "object"),
    );
    if (validCols.length === 0) {
      throw new Error("Hoppscotch JSON array is empty.");
    }
    if (validCols.length === 1) {
      const root = validCols[0];
      const colName =
        typeof root.name === "string" && root.name.trim()
          ? root.name.trim()
          : "Imported Collection";
      walkFolder(root, "");
      const { variables, secrets } = extractHoppscotchVariables(root.variables);
      const hasVars =
        Object.keys(variables).length > 0 || Object.keys(secrets).length > 0;
      return {
        collection: {
          name: colName,
          description: typeof root.description === "string" ? root.description : "",
          auth: convertHoppAuth(root.auth, "none"),
          headers: normalizeHoppKeyValues(root.headers),
          order: [],
        },
        folders,
        requests,
        environments: hasVars ? [{ name: colName, variables, secrets }] : [],
      };
    }

    // Multiple collections in array -> place each top-level collection into its own subfolder.
    walkFolder({ folders: validCols, requests: [] }, "");
    const envs: ImportedEnvironment[] = [];
    validCols.forEach((col, idx) => {
      const { variables, secrets } = extractHoppscotchVariables(col.variables);
      if (Object.keys(variables).length > 0 || Object.keys(secrets).length > 0) {
        const colName =
          typeof col.name === "string" && col.name.trim()
            ? col.name.trim()
            : `Collection ${idx + 1}`;
        envs.push({ name: colName, variables, secrets });
      }
    });
    return {
      collection: {
        name: "Imported Hoppscotch Workspace",
        description: "",
        auth: createDefaultAuthConfig("none"),
        headers: [],
        order: [],
      },
      folders,
      requests,
      environments: envs,
    };
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid Hoppscotch JSON payload.");
  }

  const obj = parsed as Record<string, unknown>;

  // Case 2: Single standalone Hoppscotch request (`endpoint` + `method` present, no `requests` array).
  if (
    (typeof obj.endpoint === "string" || typeof obj.url === "string") &&
    typeof obj.method === "string" &&
    !Array.isArray(obj.requests)
  ) {
    const spec = convertHoppRequest(obj, responsesOrderQueue);
    return {
      collection: {
        name: spec.name,
        description: "",
        auth: createDefaultAuthConfig("none"),
        headers: [],
        order: [],
      },
      folders: [],
      requests: [{ rel_path: `${slugifySegment(spec.name, "request")}.yaml`, spec }],
      environments: [],
    };
  }

  // Case 3: Single Hoppscotch collection object.
  const colName =
    typeof obj.name === "string" && obj.name.trim()
      ? obj.name.trim()
      : "Imported Collection";
  walkFolder(obj, "");
  const { variables, secrets } = extractHoppscotchVariables(obj.variables);
  const hasVars =
    Object.keys(variables).length > 0 || Object.keys(secrets).length > 0;
  return {
    collection: {
      name: colName,
      description: typeof obj.description === "string" ? obj.description : "",
      auth: convertHoppAuth(obj.auth, "none"),
      headers: normalizeHoppKeyValues(obj.headers),
      order: [],
    },
    folders,
    requests,
    environments: hasVars ? [{ name: colName, variables, secrets }] : [],
  };
}

function toHoppAuth(auth: AuthConfig): Record<string, unknown> {
  switch (auth.type) {
    case "inherit":
      return { authType: "inherit", authActive: true };
    case "bearer":
      return { authType: "bearer", authActive: true, token: auth.token };
    case "basic":
      return {
        authType: "basic",
        authActive: true,
        username: auth.username,
        password: auth.password,
      };
    case "api_key":
      return {
        authType: "api-key",
        authActive: true,
        key: auth.key_name,
        value: auth.key_value,
        addTo: auth.add_to === "query" ? "QUERY_PARAMS" : "HEADERS",
      };
    default:
      return { authType: "none", authActive: true };
  }
}

function toHoppRequest(spec: RequestSpec): Record<string, unknown> {
  let hoppBody: Record<string, unknown> = { contentType: null, body: null };
  if (spec.body.mode === "json") {
    hoppBody = { contentType: "application/json", body: spec.body.content };
  } else if (spec.body.mode === "raw") {
    hoppBody = { contentType: "text/plain", body: spec.body.content };
  } else if (spec.body.mode === "urlencoded") {
    hoppBody = {
      contentType: "application/x-www-form-urlencoded",
      body: spec.body.form_fields
        .map((f) => `${f.active ? "" : "# "}${f.key}: ${f.value}`)
        .join("\n"),
    };
  } else if (spec.body.mode === "multipart") {
    hoppBody = {
      contentType: "multipart/form-data",
      body: spec.body.multipart_fields.map((m) => ({
        key: m.key,
        value: m.field_type === "file" ? [m.value] : m.value,
        isFile: m.field_type === "file",
        active: m.active,
        description: m.description,
      })),
    };
  }

  const responses: Record<string, unknown> = {};
  for (const ex of spec.examples) {
    const mergedHeaders = [...spec.headers];
    for (const oh of ex.request_overrides.headers) {
      const idx = mergedHeaders.findIndex(
        (h) => h.key.toLowerCase() === oh.key.toLowerCase(),
      );
      if (idx >= 0) mergedHeaders[idx] = oh;
      else mergedHeaders.push(oh);
    }

    const mergedParams = [...spec.query_params];
    for (const op of ex.request_overrides.query_params) {
      const idx = mergedParams.findIndex(
        (p) => p.key.toLowerCase() === op.key.toLowerCase(),
      );
      if (idx >= 0) mergedParams[idx] = op;
      else mergedParams.push(op);
    }

    responses[ex.name] = {
      name: ex.name,
      status: ex.status_text || "OK",
      code: ex.status,
      headers: ex.headers.map((h) => ({ key: h.key, value: h.value })),
      body: ex.body,
      originalRequest: {
        v: "6",
        name: spec.name,
        method: spec.method,
        endpoint: spec.url,
        params: mergedParams,
        headers: mergedHeaders,
        auth: toHoppAuth(spec.auth),
        body: ex.request_overrides.body
          ? { contentType: "application/json", body: ex.request_overrides.body }
          : hoppBody,
        requestVariables: spec.path_params,
      },
    };
  }

  return {
    v: "17",
    name: spec.name,
    method: spec.method,
    endpoint: spec.url,
    description: spec.description || null,
    params: spec.query_params,
    headers: spec.headers,
    auth: toHoppAuth(spec.auth),
    body: hoppBody,
    requestVariables: spec.path_params,
    responses,
    preRequestScript: "",
    testScript: "",
  };
}

export function exportToHoppscotchJson(
  snapshot: Pick<WorkspaceSnapshot, "collection" | "folders" | "requests">,
): string {
  interface HoppFolderOut {
    v: number;
    name: string;
    description: string | null;
    folders: HoppFolderOut[];
    requests: Record<string, unknown>[];
    auth: Record<string, unknown>;
    headers: KeyValueItem[];
  }

  const folderOutByPath = new Map<string, HoppFolderOut>();
  for (const f of snapshot.folders) {
    folderOutByPath.set(f.rel_path, {
      v: 11,
      name: f.meta.name,
      description: f.meta.description || null,
      folders: [],
      requests: [],
      auth: toHoppAuth(f.meta.auth),
      headers: f.meta.headers,
    });
  }

  const rootFolders: HoppFolderOut[] = [];
  for (const f of snapshot.folders) {
    const current = folderOutByPath.get(f.rel_path)!;
    const slashIdx = f.rel_path.lastIndexOf("/");
    const parentPath = slashIdx >= 0 ? f.rel_path.slice(0, slashIdx) : "";
    const parent = parentPath ? folderOutByPath.get(parentPath) : undefined;
    if (parent) {
      parent.folders.push(current);
    } else {
      rootFolders.push(current);
    }
  }

  const rootRequests: Record<string, unknown>[] = [];
  for (const r of snapshot.requests) {
    const converted = toHoppRequest(r.spec);
    const slashIdx = r.rel_path.lastIndexOf("/");
    const parentPath = slashIdx >= 0 ? r.rel_path.slice(0, slashIdx) : "";
    const parent = parentPath ? folderOutByPath.get(parentPath) : undefined;
    if (parent) {
      parent.requests.push(converted);
    } else {
      rootRequests.push(converted);
    }
  }

  const rootObj: HoppFolderOut = {
    v: 11,
    name: snapshot.collection.name,
    description: snapshot.collection.description || null,
    folders: rootFolders,
    requests: rootRequests,
    auth: toHoppAuth(snapshot.collection.auth),
    headers: snapshot.collection.headers,
  };

  return JSON.stringify(rootObj, null, 2);
}
