import type {
  AuthConfig,
  AuthType,
  BodyMode,
  CollectionMeta,
  ExampleRequestOverrides,
  HistoryEntry,
  HttpResponseOutput,
  KeyValueItem,
  MultipartField,
  RequestBody,
  RequestSpec,
  SavedExample,
  ScratchpadState,
  WorkspaceDraftState,
  WorkspaceSnapshot,
} from "../types";

/**
 * Rust's `models.rs` uses `#[serde(skip_serializing_if = "...")]` on empty strings and empty
 * vectors so `.yaml` files committed to Git remain minimal. These normalizers hydrate any
 * omitted fields back into concrete `""` / `[]` defaults at the Tauri IPC boundary.
 */
export function normalizeKeyValueItem(raw: Partial<KeyValueItem> | undefined | null): KeyValueItem {
  return {
    key: typeof raw?.key === "string" ? raw.key : "",
    value: typeof raw?.value === "string" ? raw.value : "",
    active: typeof raw?.active === "boolean" ? raw.active : true,
    description: typeof raw?.description === "string" ? raw.description : "",
  };
}

export function normalizeAuthConfig(
  raw: Partial<AuthConfig> | undefined | null,
  fallbackType: AuthType = "none",
): AuthConfig {
  const validTypes: AuthType[] = ["inherit", "none", "bearer", "basic", "api_key"];
  const authType =
    raw?.type && validTypes.includes(raw.type) ? raw.type : fallbackType;

  return {
    type: authType,
    token: typeof raw?.token === "string" ? raw.token : "",
    username: typeof raw?.username === "string" ? raw.username : "",
    password: typeof raw?.password === "string" ? raw.password : "",
    key_name: typeof raw?.key_name === "string" ? raw.key_name : "",
    key_value: typeof raw?.key_value === "string" ? raw.key_value : "",
    add_to: raw?.add_to === "query" ? "query" : "header",
  };
}

export function normalizeMultipartField(
  raw: Partial<MultipartField> | undefined | null,
): MultipartField {
  return {
    key: typeof raw?.key === "string" ? raw.key : "",
    value: typeof raw?.value === "string" ? raw.value : "",
    field_type: raw?.field_type === "file" ? "file" : "text",
    active: typeof raw?.active === "boolean" ? raw.active : true,
    description: typeof raw?.description === "string" ? raw.description : "",
  };
}

export function normalizeRequestBody(
  raw: Partial<RequestBody> | undefined | null,
): RequestBody {
  const validModes: BodyMode[] = ["none", "json", "raw", "urlencoded", "multipart"];
  const mode = raw?.mode && validModes.includes(raw.mode) ? raw.mode : "none";

  return {
    mode,
    content: typeof raw?.content === "string" ? raw.content : "",
    form_fields: Array.isArray(raw?.form_fields)
      ? raw.form_fields.map(normalizeKeyValueItem)
      : [],
    multipart_fields: Array.isArray(raw?.multipart_fields)
      ? raw.multipart_fields.map(normalizeMultipartField)
      : [],
  };
}

export function normalizeExampleOverrides(
  raw: Partial<ExampleRequestOverrides> | undefined | null,
): ExampleRequestOverrides {
  return {
    query_params: Array.isArray(raw?.query_params)
      ? raw.query_params.map(normalizeKeyValueItem)
      : [],
    headers: Array.isArray(raw?.headers)
      ? raw.headers.map(normalizeKeyValueItem)
      : [],
    body: typeof raw?.body === "string" ? raw.body : "",
  };
}

export function normalizeSavedExample(
  raw: Partial<SavedExample> | undefined | null,
): SavedExample {
  return {
    name: typeof raw?.name === "string" && raw.name ? raw.name : "Example",
    status: typeof raw?.status === "number" ? raw.status : 200,
    status_text: typeof raw?.status_text === "string" ? raw.status_text : "",
    headers: Array.isArray(raw?.headers)
      ? raw.headers.map(normalizeKeyValueItem)
      : [],
    body: typeof raw?.body === "string" ? raw.body : "",
    request_overrides: normalizeExampleOverrides(raw?.request_overrides),
  };
}

export function normalizeRequestSpec(
  raw: Partial<RequestSpec> | undefined | null,
  fallbackAuthType: AuthType = "inherit",
): RequestSpec {
  return {
    name: typeof raw?.name === "string" && raw.name ? raw.name : "Untitled Request",
    method: typeof raw?.method === "string" && raw.method ? raw.method : "GET",
    url: typeof raw?.url === "string" ? raw.url : "",
    description: typeof raw?.description === "string" ? raw.description : "",
    auth: normalizeAuthConfig(raw?.auth, fallbackAuthType),
    path_params: Array.isArray(raw?.path_params)
      ? raw.path_params.map(normalizeKeyValueItem)
      : [],
    query_params: Array.isArray(raw?.query_params)
      ? raw.query_params.map(normalizeKeyValueItem)
      : [],
    headers: Array.isArray(raw?.headers)
      ? raw.headers.map(normalizeKeyValueItem)
      : [],
    body: normalizeRequestBody(raw?.body),
    settings: {
      verify_ssl:
        typeof raw?.settings?.verify_ssl === "boolean"
          ? raw.settings.verify_ssl
          : true,
      follow_redirects:
        typeof raw?.settings?.follow_redirects === "boolean"
          ? raw.settings.follow_redirects
          : true,
      timeout_ms:
        typeof raw?.settings?.timeout_ms === "number" && raw.settings.timeout_ms > 0
          ? raw.settings.timeout_ms
          : 30_000,
    },
    examples: Array.isArray(raw?.examples)
      ? raw.examples.map(normalizeSavedExample)
      : [],
  };
}

export function normalizeCollectionMeta(
  raw: Partial<CollectionMeta> | undefined | null,
  fallbackAuthType: AuthType = "none",
): CollectionMeta {
  return {
    name: typeof raw?.name === "string" && raw.name ? raw.name : "Collection",
    description: typeof raw?.description === "string" ? raw.description : "",
    auth: normalizeAuthConfig(raw?.auth, fallbackAuthType),
    headers: Array.isArray(raw?.headers)
      ? raw.headers.map(normalizeKeyValueItem)
      : [],
    order: Array.isArray(raw?.order) ? raw.order : [],
  };
}

export function normalizeWorkspaceSnapshot(
  raw: WorkspaceSnapshot,
): WorkspaceSnapshot {
  return {
    root_path: raw.root_path,
    is_scratchpad: Boolean(raw.is_scratchpad),
    is_local_collection: Boolean(raw.is_local_collection),
    collection: normalizeCollectionMeta(raw.collection, "none"),
    folders: Array.isArray(raw.folders)
      ? raw.folders.map((f) => ({
          rel_path: f.rel_path,
          meta: normalizeCollectionMeta(f.meta, "inherit"),
        }))
      : [],
    requests: Array.isArray(raw.requests)
      ? raw.requests.map((r) => ({
          rel_path: r.rel_path,
          spec: normalizeRequestSpec(r.spec, "inherit"),
        }))
      : [],
    environments: Array.isArray(raw.environments) ? raw.environments : [],
    dotenv_variables: raw.dotenv_variables ?? {},
  };
}

export function normalizeScratchpadState(raw: ScratchpadState): ScratchpadState {
  return {
    tabs: Array.isArray(raw?.tabs)
      ? raw.tabs.map((t) => ({
          id: t.id,
          spec: normalizeRequestSpec(t.spec, "none"),
        }))
      : [],
    active_tab_id: raw?.active_tab_id ?? null,
  };
}

export function normalizeWorkspaceDraftState(
  raw: WorkspaceDraftState,
): WorkspaceDraftState {
  return {
    tabs: Array.isArray(raw?.tabs)
      ? raw.tabs.map((t) => ({
          id: t.id,
          rel_path: t.rel_path ?? null,
          draft_spec: normalizeRequestSpec(t.draft_spec, "inherit"),
        }))
      : [],
    active_tab_id: raw?.active_tab_id ?? null,
  };
}

export function normalizeHttpResponseOutput(
  raw: Partial<HttpResponseOutput> | undefined | null,
): HttpResponseOutput {
  return {
    status: typeof raw?.status === "number" ? raw.status : 0,
    status_text: typeof raw?.status_text === "string" ? raw.status_text : "",
    elapsed_ms: typeof raw?.elapsed_ms === "number" ? raw.elapsed_ms : 0,
    size_bytes: typeof raw?.size_bytes === "number" ? raw.size_bytes : 0,
    headers: Array.isArray(raw?.headers)
      ? raw.headers.map(normalizeKeyValueItem)
      : [],
    body: typeof raw?.body === "string" ? raw.body : "",
    resolved_url: typeof raw?.resolved_url === "string" ? raw.resolved_url : "",
  };
}

export function normalizeHistoryEntry(raw: HistoryEntry): HistoryEntry {
  return {
    id: raw.id,
    timestamp: raw.timestamp,
    workspace_path: raw.workspace_path ?? "scratchpad",
    request: normalizeRequestSpec(raw.request, "none"),
    response: normalizeHttpResponseOutput(raw.response),
  };
}
