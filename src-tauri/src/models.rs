use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct KeyValueItem {
    pub key: String,
    pub value: String,
    #[serde(default = "default_true")]
    pub active: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
}

fn default_true() -> bool {
    true
}

fn default_timeout_ms() -> u64 {
    30_000
}

fn default_auth_inherit() -> String {
    "inherit".to_string()
}

fn default_body_none() -> String {
    "none".to_string()
}

fn default_api_key_in() -> String {
    "header".to_string()
}

/// Auth configuration shared across collections, folders, and individual requests.
/// Child items use `auth_type = "inherit"` to walk up to their parent folder/collection.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AuthConfig {
    #[serde(rename = "type", default = "default_auth_inherit")]
    pub auth_type: String, // "inherit" | "none" | "bearer" | "basic" | "api_key"
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub token: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub username: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub password: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub key_name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub key_value: String,
    #[serde(default = "default_api_key_in", skip_serializing_if = "is_header_loc")]
    pub add_to: String, // "header" | "query"
}

fn is_header_loc(s: &String) -> bool {
    s.is_empty() || s == "header"
}

impl Default for AuthConfig {
    fn default() -> Self {
        Self {
            auth_type: "inherit".to_string(),
            token: String::new(),
            username: String::new(),
            password: String::new(),
            key_name: String::new(),
            key_value: String::new(),
            add_to: "header".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct MultipartField {
    pub key: String,
    pub value: String, // Text value or local filesystem path when field_type == "file"
    #[serde(default = "default_text_kind")]
    pub field_type: String, // "text" | "file"
    #[serde(default = "default_true")]
    pub active: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
}

fn default_text_kind() -> String {
    "text".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RequestBody {
    #[serde(default = "default_body_none")]
    pub mode: String, // "none" | "json" | "raw" | "urlencoded" | "multipart"
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub content: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub form_fields: Vec<KeyValueItem>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub multipart_fields: Vec<MultipartField>,
}

impl Default for RequestBody {
    fn default() -> Self {
        Self {
            mode: "none".to_string(),
            content: String::new(),
            form_fields: Vec::new(),
            multipart_fields: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RequestSettings {
    #[serde(default = "default_true")]
    pub verify_ssl: bool,
    #[serde(default = "default_true")]
    pub follow_redirects: bool,
    #[serde(default = "default_timeout_ms")]
    pub timeout_ms: u64,
}

impl Default for RequestSettings {
    fn default() -> Self {
        Self {
            verify_ssl: true,
            follow_redirects: true,
            timeout_ms: 30_000,
        }
    }
}

/// Optional request-level overrides captured alongside a saved response example
/// (e.g. a guest JWT header vs. an authenticated listener JWT header).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct ExampleRequestOverrides {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub query_params: Vec<KeyValueItem>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub headers: Vec<KeyValueItem>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub body: String,
}

impl ExampleRequestOverrides {
    pub fn is_empty(&self) -> bool {
        self.query_params.is_empty() && self.headers.is_empty() && self.body.is_empty()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct SavedExample {
    pub name: String,
    pub status: u16,
    #[serde(default)]
    pub status_text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub headers: Vec<KeyValueItem>,
    #[serde(default)]
    pub body: String,
    #[serde(default, skip_serializing_if = "ExampleRequestOverrides::is_empty")]
    pub request_overrides: ExampleRequestOverrides,
}

/// On-disk schema for `<request>.yaml`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RequestSpec {
    pub name: String,
    pub method: String,
    pub url: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub path_params: Vec<KeyValueItem>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub query_params: Vec<KeyValueItem>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub headers: Vec<KeyValueItem>,
    #[serde(default)]
    pub body: RequestBody,
    #[serde(default)]
    pub settings: RequestSettings,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub examples: Vec<SavedExample>,
}

impl Default for RequestSpec {
    fn default() -> Self {
        Self {
            name: "Untitled Request".to_string(),
            method: "GET".to_string(),
            url: String::new(),
            description: String::new(),
            auth: AuthConfig::default(),
            path_params: Vec::new(),
            query_params: Vec::new(),
            headers: Vec::new(),
            body: RequestBody::default(),
            settings: RequestSettings::default(),
            examples: Vec::new(),
        }
    }
}

/// Metadata stored in `collection.yaml` (workspace root) and `_folder.yaml` (subfolders).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CollectionMeta {
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub headers: Vec<KeyValueItem>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub order: Vec<String>,
}

impl Default for CollectionMeta {
    fn default() -> Self {
        Self {
            name: "Collection".to_string(),
            description: String::new(),
            auth: AuthConfig {
                auth_type: "none".to_string(),
                ..Default::default()
            },
            headers: Vec::new(),
            order: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct EnvironmentFile {
    pub name: String,
    #[serde(default)]
    pub variables: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ResolvedVariable {
    pub value: String,
    pub source: String,
    pub is_secret: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct EnvironmentBundle {
    pub active_environment: Option<String>,
    pub environments: Vec<EnvironmentFile>,
    pub resolved_variables: BTreeMap<String, ResolvedVariable>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RequestEntry {
    /// Relative POSIX path from workspace root (e.g. `curations/discover.yaml`).
    pub rel_path: String,
    pub spec: RequestSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderEntry {
    /// Relative POSIX path from workspace root (e.g. `curations`).
    pub rel_path: String,
    pub meta: CollectionMeta,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceSnapshot {
    pub root_path: String,
    pub is_scratchpad: bool,
    /// True when `root_path` lives inside Courier's managed app-data `collections/` directory.
    #[serde(default)]
    pub is_local_collection: bool,
    pub collection: CollectionMeta,
    pub folders: Vec<FolderEntry>,
    pub requests: Vec<RequestEntry>,
    pub environments: Vec<EnvironmentFile>,
    /// Merged secret/local variables loaded from `.env` and `.env*.local`.
    pub dotenv_variables: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct ImportedEnvironmentPayload {
    pub name: String,
    #[serde(default)]
    pub variables: BTreeMap<String, String>,
    #[serde(default)]
    pub secrets: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportedCollectionPayload {
    pub collection: CollectionMeta,
    pub folders: Vec<FolderEntry>,
    pub requests: Vec<RequestEntry>,
    #[serde(default)]
    pub environments: Vec<ImportedEnvironmentPayload>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecentWorkspace {
    pub path: String,
    pub name: String,
    #[serde(default)]
    pub is_local_collection: bool,
}

fn default_dark_theme() -> String {
    "dark".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppPersistentState {
    pub active_workspace_path: Option<String>,
    pub active_environment: Option<String>,
    pub recent_workspaces: Vec<RecentWorkspace>,
    #[serde(default)]
    pub active_env_by_workspace: BTreeMap<String, Option<String>>,
    #[serde(default = "default_dark_theme")]
    pub theme: String,
}

impl Default for AppPersistentState {
    fn default() -> Self {
        Self {
            active_workspace_path: None,
            active_environment: None,
            recent_workspaces: Vec::new(),
            active_env_by_workspace: BTreeMap::new(),
            theme: default_dark_theme(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendRequestInput {
    pub workspace_path: String,
    /// Relative folder path of the request (`""` for root or scratchpad) used for parent inheritance.
    pub parent_folder_path: String,
    pub active_environment: Option<String>,
    pub request: RequestSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HttpResponseOutput {
    pub status: u16,
    pub status_text: String,
    pub elapsed_ms: u64,
    pub size_bytes: usize,
    pub headers: Vec<KeyValueItem>,
    pub body: String,
    pub resolved_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HistoryEntry {
    pub id: String,
    pub timestamp: String,
    pub workspace_path: String,
    pub request: RequestSpec,
    pub response: HttpResponseOutput,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScratchpadTab {
    pub id: String,
    pub spec: RequestSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct ScratchpadState {
    pub tabs: Vec<ScratchpadTab>,
    pub active_tab_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WorkspaceTabDraft {
    pub id: String,
    /// Relative POSIX path of `<request>.yaml` (`None` for an unsaved ad-hoc tab).
    pub rel_path: Option<String>,
    /// Local draft edited in the UI without modifying `.yaml` on disk until `Mod+S`.
    pub draft_spec: RequestSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct WorkspaceDraftState {
    pub tabs: Vec<WorkspaceTabDraft>,
    pub active_tab_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct GitStatusInfo {
    pub is_repo: bool,
    pub branch: String,
    pub dirty_files: Vec<String>,
    pub ahead: u32,
    pub behind: u32,
    pub has_upstream: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitSyncResult {
    pub ok: bool,
    pub summary: String,
    pub details: String,
    pub status: GitStatusInfo,
}
