import { extractPostmanVariables } from "./environments";
import type { ImportedCollectionBundle } from "./hoppscotch";
import { parseDisplayUrl, syncPathParams } from "../urlSync";
import {
  createDefaultAuthConfig,
  createDefaultRequestSpec,
  type AuthConfig,
  type FolderEntry,
  type KeyValueItem,
  type MultipartField,
  type RequestBody,
  type RequestEntry,
  type RequestSpec,
  type SavedExample,
} from "../../types";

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

function extractPostmanDescription(desc: unknown): string {
  if (typeof desc === "string") {
    return desc;
  }
  if (desc && typeof desc === "object" && typeof (desc as Record<string, unknown>).content === "string") {
    return (desc as Record<string, unknown>).content as string;
  }
  return "";
}

function findAuthAttr(list: unknown, targetKey: string): string {
  if (!Array.isArray(list)) return "";
  for (const entry of list) {
    if (entry && typeof entry === "object") {
      const obj = entry as Record<string, unknown>;
      if (obj.key === targetKey && typeof obj.value === "string") {
        return obj.value;
      }
    }
  }
  return "";
}

function convertPostmanAuth(
  rawAuth: unknown,
  defaultWhenMissing: "inherit" | "none",
): AuthConfig {
  if (!rawAuth || typeof rawAuth !== "object") {
    return createDefaultAuthConfig(defaultWhenMissing);
  }
  const a = rawAuth as Record<string, unknown>;
  const type = typeof a.type === "string" ? a.type.toLowerCase() : "";

  if (type === "noauth") {
    return createDefaultAuthConfig("none");
  }
  if (type === "bearer") {
    return {
      ...createDefaultAuthConfig("bearer"),
      token: findAuthAttr(a.bearer, "token"),
    };
  }
  if (type === "basic") {
    return {
      ...createDefaultAuthConfig("basic"),
      username: findAuthAttr(a.basic, "username"),
      password: findAuthAttr(a.basic, "password"),
    };
  }
  if (type === "apikey") {
    const loc = findAuthAttr(a.apikey, "in").toLowerCase();
    return {
      ...createDefaultAuthConfig("api_key"),
      key_name: findAuthAttr(a.apikey, "key"),
      key_value: findAuthAttr(a.apikey, "value"),
      add_to: loc === "query" ? "query" : "header",
    };
  }

  return createDefaultAuthConfig(defaultWhenMissing);
}

function convertPostmanKeyValues(rawList: unknown): KeyValueItem[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
    .map((x) => ({
      key: typeof x.key === "string" ? x.key : "",
      value: typeof x.value === "string" ? x.value : String(x.value ?? ""),
      active: x.disabled === true ? false : true,
      description: extractPostmanDescription(x.description),
    }))
    .filter((kv) => kv.key.length > 0 || kv.value.length > 0);
}

function convertPostmanUrl(rawUrl: unknown): {
  baseUrl: string;
  queryParams: KeyValueItem[];
  pathParams: KeyValueItem[];
} {
  if (typeof rawUrl === "string") {
    const { baseUrl, queryParams } = parseDisplayUrl(rawUrl, []);
    return { baseUrl, queryParams, pathParams: syncPathParams(baseUrl, []) };
  }
  if (!rawUrl || typeof rawUrl !== "object") {
    return { baseUrl: "", queryParams: [], pathParams: [] };
  }

  const u = rawUrl as Record<string, unknown>;
  let rawStr = typeof u.raw === "string" ? u.raw : "";
  if (!rawStr) {
    const protocol = typeof u.protocol === "string" ? `${u.protocol}://` : "";
    const host = Array.isArray(u.host) ? u.host.join(".") : typeof u.host === "string" ? u.host : "";
    const path = Array.isArray(u.path) ? `/${u.path.join("/")}` : "";
    rawStr = `${protocol}${host}${path}`;
  }

  const baseUrl = rawStr.split("?")[0];
  const queryParams = Array.isArray(u.query)
    ? convertPostmanKeyValues(u.query)
    : parseDisplayUrl(rawStr, []).queryParams;
  const explicitVars = convertPostmanKeyValues(u.variable);
  const pathParams =
    explicitVars.length > 0 ? explicitVars : syncPathParams(baseUrl, []);

  return { baseUrl, queryParams, pathParams };
}

function convertPostmanBody(
  rawBody: unknown,
  headers: KeyValueItem[],
): RequestBody {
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
  const mode = typeof b.mode === "string" ? b.mode.toLowerCase() : "";

  if (mode === "raw") {
    const rawContent = typeof b.raw === "string" ? b.raw : "";
    const langHint =
      ((b.options as Record<string, unknown> | undefined)?.raw as Record<string, unknown> | undefined)
        ?.language ?? "";
    const ctHeader =
      headers.find((h) => h.key.toLowerCase() === "content-type")?.value.toLowerCase() ?? "";
    const isJson =
      langHint === "json" ||
      ctHeader.includes("json") ||
      rawContent.trim().startsWith("{") ||
      rawContent.trim().startsWith("[");

    return {
      ...empty,
      mode: isJson ? "json" : "raw",
      content: rawContent,
    };
  }

  if (mode === "urlencoded") {
    return {
      ...empty,
      mode: "urlencoded",
      form_fields: convertPostmanKeyValues(b.urlencoded),
    };
  }

  if (mode === "formdata") {
    const list = Array.isArray(b.formdata) ? b.formdata : [];
    const multipartFields: MultipartField[] = list
      .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === "object"))
      .map((f) => {
        const isFile = f.type === "file";
        const fileSrc =
          typeof f.src === "string"
            ? f.src
            : Array.isArray(f.src) && typeof f.src[0] === "string"
              ? f.src[0]
              : "";
        return {
          key: typeof f.key === "string" ? f.key : "",
          value: isFile
            ? fileSrc
            : typeof f.value === "string"
              ? f.value
              : "",
          field_type: isFile ? "file" : "text",
          active: f.disabled === true ? false : true,
          description: extractPostmanDescription(f.description),
        };
      });

    return {
      ...empty,
      mode: "multipart",
      multipart_fields: multipartFields,
    };
  }

  return empty;
}

function convertPostmanResponses(rawResponses: unknown): SavedExample[] {
  if (!Array.isArray(rawResponses)) return [];
  return rawResponses
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
    .map((r, idx) => ({
      name:
        typeof r.name === "string" && r.name.trim()
          ? r.name.trim()
          : `Example ${idx + 1}`,
      status: typeof r.code === "number" ? r.code : 200,
      status_text: typeof r.status === "string" ? r.status : "",
      headers: convertPostmanKeyValues(r.header),
      body: typeof r.body === "string" ? r.body : "",
      request_overrides: {
        query_params: [],
        headers: [],
        body: "",
      },
    }));
}

/**
 * Converts a Postman Collection v2.1 JSON export into Courier's YAML workspace bundle.
 */
export function parsePostmanJson(rawJson: string): ImportedCollectionBundle {
  const parsed: unknown = JSON.parse(rawJson);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid Postman Collection JSON.");
  }

  const root = parsed as Record<string, unknown>;
  const info = (root.info as Record<string, unknown> | undefined) ?? {};
  const collectionName =
    typeof info.name === "string" && info.name.trim()
      ? info.name.trim()
      : "Imported Postman Collection";

  const folders: FolderEntry[] = [];
  const requests: RequestEntry[] = [];

  const walkItems = (items: unknown, currentRelPath: string) => {
    if (!Array.isArray(items)) return;
    const usedFolderSlugs = new Set<string>();
    const usedRequestSlugs = new Set<string>();

    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== "object") continue;
      const item = rawItem as Record<string, unknown>;
      const itemName =
        typeof item.name === "string" && item.name.trim()
          ? item.name.trim()
          : "Untitled";

      // Folder node (`item` array present without `request`)
      if (Array.isArray(item.item)) {
        const slug = uniqueSlug(usedFolderSlugs, slugifySegment(itemName, "folder"));
        const subRelPath = currentRelPath ? `${currentRelPath}/${slug}` : slug;

        folders.push({
          rel_path: subRelPath,
          meta: {
            name: itemName,
            description: extractPostmanDescription(item.description),
            auth: convertPostmanAuth(item.auth, "inherit"),
            headers: [],
            order: [],
          },
        });

        walkItems(item.item, subRelPath);
        continue;
      }

      // Request leaf (`request` object present)
      if (item.request && typeof item.request === "object") {
        const reqObj = item.request as Record<string, unknown>;
        const headers = convertPostmanKeyValues(reqObj.header);
        const { baseUrl, queryParams, pathParams } = convertPostmanUrl(reqObj.url);

        const spec: RequestSpec = createDefaultRequestSpec({
          name: itemName,
          method:
            typeof reqObj.method === "string" && reqObj.method.trim()
              ? reqObj.method.trim().toUpperCase()
              : "GET",
          url: baseUrl,
          description:
            extractPostmanDescription(reqObj.description) ||
            extractPostmanDescription(item.description),
          auth: convertPostmanAuth(reqObj.auth, "inherit"),
          path_params: pathParams,
          query_params: queryParams,
          headers,
          body: convertPostmanBody(reqObj.body, headers),
          examples: convertPostmanResponses(item.response),
        });

        const slug = uniqueSlug(usedRequestSlugs, slugifySegment(itemName, "request"));
        const relPath = currentRelPath ? `${currentRelPath}/${slug}.yaml` : `${slug}.yaml`;
        requests.push({ rel_path: relPath, spec });
      }
    }
  };

  walkItems(root.item, "");

  const { variables, secrets } = extractPostmanVariables(root.variable);
  const hasVars =
    Object.keys(variables).length > 0 || Object.keys(secrets).length > 0;

  return {
    collection: {
      name: collectionName,
      description: extractPostmanDescription(info.description),
      auth: convertPostmanAuth(root.auth, "none"),
      headers: convertPostmanKeyValues(root.header),
      order: [],
    },
    folders,
    requests,
    environments: hasVars ? [{ name: collectionName, variables, secrets }] : [],
  };
}
