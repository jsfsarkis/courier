export const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

export type AuthType = "inherit" | "none" | "bearer" | "basic" | "api_key";

export type BodyMode = "none" | "json" | "raw" | "urlencoded" | "multipart";

export type RequestSubTab = "params" | "headers" | "body" | "auth" | "settings";

export type ResponseSubTab = "pretty" | "raw" | "headers";

export interface KeyValueItem {
  key: string;
  value: string;
  active: boolean;
  description: string;
}

export interface AuthConfig {
  type: AuthType;
  token: string;
  username: string;
  password: string;
  key_name: string;
  key_value: string;
  add_to: "header" | "query";
}

export interface MultipartField {
  key: string;
  value: string;
  field_type: "text" | "file";
  active: boolean;
  description: string;
}

export interface RequestBody {
  mode: BodyMode;
  content: string;
  form_fields: KeyValueItem[];
  multipart_fields: MultipartField[];
}

export interface RequestSettings {
  verify_ssl: boolean;
  follow_redirects: boolean;
  timeout_ms: number;
}

export interface ExampleRequestOverrides {
  query_params: KeyValueItem[];
  headers: KeyValueItem[];
  body: string;
}

export interface SavedExample {
  name: string;
  status: number;
  status_text: string;
  headers: KeyValueItem[];
  body: string;
  request_overrides: ExampleRequestOverrides;
}

export interface RequestSpec {
  name: string;
  method: string;
  url: string;
  description: string;
  auth: AuthConfig;
  path_params: KeyValueItem[];
  query_params: KeyValueItem[];
  headers: KeyValueItem[];
  body: RequestBody;
  settings: RequestSettings;
  examples: SavedExample[];
}

export interface SendRequestInput {
  workspace_path: string;
  parent_folder_path: string;
  active_environment: string | null;
  request: RequestSpec;
}

export interface HttpResponseOutput {
  status: number;
  status_text: string;
  elapsed_ms: number;
  size_bytes: number;
  headers: KeyValueItem[];
  body: string;
  resolved_url: string;
}

export interface HistoryEntry {
  id: string;
  timestamp: string;
  workspace_path: string;
  request: RequestSpec;
  response: HttpResponseOutput;
}

export interface ScratchpadTab {
  id: string;
  spec: RequestSpec;
}

export interface ScratchpadState {
  tabs: ScratchpadTab[];
  active_tab_id: string | null;
}

export function createEmptyKeyValueItem(): KeyValueItem {
  return {
    key: "",
    value: "",
    active: true,
    description: "",
  };
}

export function createEmptyMultipartField(): MultipartField {
  return {
    key: "",
    value: "",
    field_type: "text",
    active: true,
    description: "",
  };
}

export function createDefaultRequestSpec(overrides?: Partial<RequestSpec>): RequestSpec {
  return {
    name: "Untitled Request",
    method: "GET",
    url: "",
    description: "",
    auth: {
      type: "none",
      token: "",
      username: "",
      password: "",
      key_name: "",
      key_value: "",
      add_to: "header",
    },
    path_params: [],
    query_params: [],
    headers: [],
    body: {
      mode: "none",
      content: "",
      form_fields: [],
      multipart_fields: [],
    },
    settings: {
      verify_ssl: true,
      follow_redirects: true,
      timeout_ms: 30_000,
    },
    examples: [],
    ...overrides,
  };
}
