use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde::Serialize;
use uuid::Uuid;

use crate::models::{
    AppPersistentState, AuthConfig, HistoryEntry, RecentWorkspace, RequestSpec, ScratchpadState,
    ScratchpadTab, WorkspaceDraftState,
};

pub const MAX_HISTORY_ENTRIES: usize = 100;
pub const LOCAL_COLLECTIONS_SUBDIR: &str = "collections";
const MAX_RECENT_WORKSPACES: usize = 15;

const SCRATCHPAD_FILE: &str = "scratchpad.json";
const HISTORY_FILE: &str = "history.json";
const APP_STATE_FILE: &str = "app_state.json";
const WORKSPACE_DRAFTS_FILE: &str = "workspace_drafts.json";

/// Returns true when `workspace_path` is strictly nested inside `<data_dir>/collections/`.
pub fn is_local_collection_path(data_dir: &Path, workspace_path: &str) -> bool {
    let collections_root = data_dir.join(LOCAL_COLLECTIONS_SUBDIR);
    let candidate = Path::new(workspace_path);
    candidate != collections_root && candidate.starts_with(&collections_root)
}

pub fn default_scratchpad_state() -> ScratchpadState {
    let tab_id = Uuid::new_v4().to_string();
    let spec = RequestSpec {
        name: "Untitled Request".to_string(),
        method: "GET".to_string(),
        url: String::new(),
        auth: AuthConfig {
            auth_type: "none".to_string(),
            ..Default::default()
        },
        ..Default::default()
    };
    ScratchpadState {
        tabs: vec![ScratchpadTab { id: tab_id.clone(), spec }],
        active_tab_id: Some(tab_id),
    }
}

pub fn load_scratchpad_from_dir(data_dir: &Path) -> Result<ScratchpadState, String> {
    let path = data_dir.join(SCRATCHPAD_FILE);
    if !path.is_file() {
        return Ok(default_scratchpad_state());
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
    let mut state: ScratchpadState = serde_json::from_str(&raw)
        .map_err(|e| format!("Failed parsing {}: {e}", path.display()))?;

    if state.tabs.is_empty() {
        return Ok(default_scratchpad_state());
    }
    if state.active_tab_id.is_none()
        || !state
            .tabs
            .iter()
            .any(|t| Some(&t.id) == state.active_tab_id.as_ref())
    {
        state.active_tab_id = state.tabs.first().map(|t| t.id.clone());
    }
    Ok(state)
}

pub fn save_scratchpad_to_dir(data_dir: &Path, state: &ScratchpadState) -> Result<(), String> {
    write_json_atomic(data_dir, SCRATCHPAD_FILE, state)
}

pub fn load_app_state_from_dir(data_dir: &Path) -> Result<AppPersistentState, String> {
    let path = data_dir.join(APP_STATE_FILE);
    if !path.is_file() {
        return Ok(AppPersistentState::default());
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
    let mut state: AppPersistentState =
        serde_json::from_str(&raw).map_err(|e| format!("Failed parsing {}: {e}", path.display()))?;
    for ws in &mut state.recent_workspaces {
        ws.is_local_collection = is_local_collection_path(data_dir, &ws.path);
    }
    Ok(state)
}

pub fn save_app_state_to_dir(data_dir: &Path, state: &AppPersistentState) -> Result<(), String> {
    write_json_atomic(data_dir, APP_STATE_FILE, state)
}

pub fn get_active_environment_in_dir(
    data_dir: &Path,
    workspace_key: &str,
) -> Result<Option<String>, String> {
    let state = load_app_state_from_dir(data_dir).unwrap_or_default();
    if let Some(entry) = state.active_env_by_workspace.get(workspace_key) {
        return Ok(entry.clone());
    }
    Ok(state.active_environment)
}

pub fn set_active_environment_in_dir(
    data_dir: &Path,
    workspace_key: &str,
    env_name: Option<String>,
) -> Result<AppPersistentState, String> {
    let mut state = load_app_state_from_dir(data_dir).unwrap_or_default();
    state
        .active_env_by_workspace
        .insert(workspace_key.to_string(), env_name.clone());
    state.active_environment = env_name;
    save_app_state_to_dir(data_dir, &state)?;
    Ok(state)
}

pub fn set_theme_in_dir(data_dir: &Path, theme: &str) -> Result<AppPersistentState, String> {
    let mut state = load_app_state_from_dir(data_dir).unwrap_or_default();
    state.theme = if theme == "light" {
        "light".to_string()
    } else {
        "dark".to_string()
    };
    save_app_state_to_dir(data_dir, &state)?;
    Ok(state)
}

/// Updates `active_workspace_path` (`None` for Scratchpad) and bumps workspaces to the top of `recent_workspaces`.
pub fn update_active_workspace_in_dir(
    data_dir: &Path,
    workspace_path: Option<(&str, &str)>,
) -> Result<AppPersistentState, String> {
    let mut state = load_app_state_from_dir(data_dir).unwrap_or_default();
    match workspace_path {
        None => {
            state.active_workspace_path = None;
        }
        Some((path, name)) => {
            state.active_workspace_path = Some(path.to_string());
            state.recent_workspaces.retain(|w| w.path != path);
            state.recent_workspaces.insert(
                0,
                RecentWorkspace {
                    path: path.to_string(),
                    name: name.to_string(),
                    is_local_collection: is_local_collection_path(data_dir, path),
                },
            );
            if state.recent_workspaces.len() > MAX_RECENT_WORKSPACES {
                state.recent_workspaces.truncate(MAX_RECENT_WORKSPACES);
            }
        }
    }
    save_app_state_to_dir(data_dir, &state)?;
    Ok(state)
}

/// Removes `workspace_path` from `recent_workspaces` and saved drafts, deleting its directory only
/// if it lives inside Courier's managed `<data_dir>/collections/` folder (never external team repos).
pub fn remove_workspace_from_dir(
    data_dir: &Path,
    workspace_path: &str,
) -> Result<AppPersistentState, String> {
    let mut state = load_app_state_from_dir(data_dir).unwrap_or_default();
    state.recent_workspaces.retain(|w| w.path != workspace_path);
    state.active_env_by_workspace.remove(workspace_path);
    if state.active_workspace_path.as_deref() == Some(workspace_path) {
        state.active_workspace_path = None;
    }
    save_app_state_to_dir(data_dir, &state)?;

    let mut all_drafts = load_all_workspace_drafts(data_dir).unwrap_or_default();
    if all_drafts.remove(workspace_path).is_some() {
        write_json_atomic(data_dir, WORKSPACE_DRAFTS_FILE, &all_drafts)?;
    }

    if is_local_collection_path(data_dir, workspace_path) {
        let target = Path::new(workspace_path);
        if target.is_dir() {
            fs::remove_dir_all(target)
                .map_err(|e| format!("Failed deleting local collection {}: {e}", target.display()))?;
        }
    }

    Ok(state)
}

fn load_all_workspace_drafts(
    data_dir: &Path,
) -> Result<BTreeMap<String, WorkspaceDraftState>, String> {
    let path = data_dir.join(WORKSPACE_DRAFTS_FILE);
    if !path.is_file() {
        return Ok(BTreeMap::new());
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
    serde_json::from_str(&raw).map_err(|e| format!("Failed parsing {}: {e}", path.display()))
}

pub fn load_workspace_drafts_from_dir(
    data_dir: &Path,
    workspace_path: &str,
) -> Result<WorkspaceDraftState, String> {
    let all = load_all_workspace_drafts(data_dir)?;
    Ok(all.get(workspace_path).cloned().unwrap_or_default())
}

pub fn save_workspace_drafts_to_dir(
    data_dir: &Path,
    workspace_path: &str,
    draft_state: &WorkspaceDraftState,
) -> Result<(), String> {
    let mut all = load_all_workspace_drafts(data_dir).unwrap_or_default();
    all.insert(workspace_path.to_string(), draft_state.clone());
    write_json_atomic(data_dir, WORKSPACE_DRAFTS_FILE, &all)
}

pub fn load_history_from_dir(data_dir: &Path) -> Result<Vec<HistoryEntry>, String> {
    let path = data_dir.join(HISTORY_FILE);
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
    serde_json::from_str(&raw).map_err(|e| format!("Failed parsing {}: {e}", path.display()))
}

/// Inserts `entry` at the front of `history.json` (newest first) and enforces `MAX_HISTORY_ENTRIES`.
pub fn append_history_in_dir(
    data_dir: &Path,
    entry: HistoryEntry,
) -> Result<Vec<HistoryEntry>, String> {
    let mut entries = load_history_from_dir(data_dir).unwrap_or_default();
    entries.insert(0, entry);
    if entries.len() > MAX_HISTORY_ENTRIES {
        entries.truncate(MAX_HISTORY_ENTRIES);
    }
    write_json_atomic(data_dir, HISTORY_FILE, &entries)?;
    Ok(entries)
}

pub fn delete_history_in_dir(data_dir: &Path, id: &str) -> Result<Vec<HistoryEntry>, String> {
    let mut entries = load_history_from_dir(data_dir).unwrap_or_default();
    entries.retain(|item| item.id != id);
    write_json_atomic(data_dir, HISTORY_FILE, &entries)?;
    Ok(entries)
}

pub fn clear_history_in_dir(data_dir: &Path) -> Result<(), String> {
    let empty: Vec<HistoryEntry> = Vec::new();
    write_json_atomic(data_dir, HISTORY_FILE, &empty)
}

/// Writes JSON via a sibling `.tmp` file before renaming so partial writes never corrupt local state.
fn write_json_atomic<T: Serialize>(data_dir: &Path, filename: &str, value: &T) -> Result<(), String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("Failed creating data directory {}: {e}", data_dir.display()))?;
    let target = data_dir.join(filename);
    let tmp = data_dir.join(format!("{filename}.tmp"));
    let payload = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Failed serializing {filename}: {e}"))?;
    fs::write(&tmp, payload).map_err(|e| format!("Failed writing {}: {e}", tmp.display()))?;
    fs::rename(&tmp, &target).map_err(|e| format!("Failed finalizing {}: {e}", target.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{HttpResponseOutput, WorkspaceTabDraft};

    fn make_temp_dir(label: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("courier_storage_{label}_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_history_entry(idx: usize) -> HistoryEntry {
        HistoryEntry {
            id: format!("entry-{idx}"),
            timestamp: "2026-11-30T00:00:00Z".to_string(),
            workspace_path: "scratchpad".to_string(),
            request: RequestSpec {
                name: format!("Req {idx}"),
                method: "GET".to_string(),
                url: format!("https://example.com/{idx}"),
                ..Default::default()
            },
            response: HttpResponseOutput {
                status: 200,
                status_text: "OK".to_string(),
                elapsed_ms: 12,
                size_bytes: 2,
                headers: Vec::new(),
                body: "{}".to_string(),
                resolved_url: format!("https://example.com/{idx}"),
            },
        }
    }

    #[test]
    fn scratchpad_defaults_and_roundtrips() {
        let dir = make_temp_dir("scratchpad");
        let initial = load_scratchpad_from_dir(&dir).unwrap();
        assert_eq!(initial.tabs.len(), 1);
        assert_eq!(initial.active_tab_id.as_deref(), Some(initial.tabs[0].id.as_str()));

        let custom = ScratchpadState {
            tabs: vec![
                ScratchpadTab {
                    id: "tab-1".into(),
                    spec: RequestSpec {
                        name: "Users".into(),
                        method: "POST".into(),
                        url: "https://api.example.com/users".into(),
                        ..Default::default()
                    },
                },
                ScratchpadTab {
                    id: "tab-2".into(),
                    spec: RequestSpec::default(),
                },
            ],
            active_tab_id: Some("tab-2".into()),
        };

        save_scratchpad_to_dir(&dir, &custom).unwrap();
        let reloaded = load_scratchpad_from_dir(&dir).unwrap();
        assert_eq!(reloaded, custom);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn history_caps_at_100_newest_first_and_supports_deletion() {
        let dir = make_temp_dir("history");

        for i in 0..105 {
            append_history_in_dir(&dir, sample_history_entry(i)).unwrap();
        }

        let loaded = load_history_from_dir(&dir).unwrap();
        assert_eq!(loaded.len(), MAX_HISTORY_ENTRIES);
        assert_eq!(loaded[0].id, "entry-104");
        assert_eq!(loaded[99].id, "entry-5");

        let after_del = delete_history_in_dir(&dir, "entry-104").unwrap();
        assert_eq!(after_del.len(), 99);
        assert_eq!(after_del[0].id, "entry-103");

        clear_history_in_dir(&dir).unwrap();
        assert!(load_history_from_dir(&dir).unwrap().is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn workspace_recents_and_local_drafts_persist_per_workspace() {
        let dir = make_temp_dir("ws_drafts");

        update_active_workspace_in_dir(&dir, Some(("/tmp/team-a", "Team A"))).unwrap();
        update_active_workspace_in_dir(&dir, Some(("/tmp/team-b", "Team B"))).unwrap();
        let state = update_active_workspace_in_dir(&dir, Some(("/tmp/team-a", "Team A"))).unwrap();

        assert_eq!(state.active_workspace_path.as_deref(), Some("/tmp/team-a"));
        assert_eq!(state.recent_workspaces.len(), 2);
        assert_eq!(state.recent_workspaces[0].path, "/tmp/team-a");
        assert_eq!(state.recent_workspaces[1].path, "/tmp/team-b");

        let drafts_a = WorkspaceDraftState {
            tabs: vec![WorkspaceTabDraft {
                id: "t1".into(),
                rel_path: Some("users/list-users.yaml".into()),
                draft_spec: RequestSpec {
                    name: "List Users".into(),
                    method: "GET".into(),
                    url: "https://example.com/dirty".into(),
                    ..Default::default()
                },
            }],
            active_tab_id: Some("t1".into()),
        };
        save_workspace_drafts_to_dir(&dir, "/tmp/team-a", &drafts_a).unwrap();

        assert_eq!(
            load_workspace_drafts_from_dir(&dir, "/tmp/team-a").unwrap(),
            drafts_a
        );
        assert!(
            load_workspace_drafts_from_dir(&dir, "/tmp/team-b")
                .unwrap()
                .tabs
                .is_empty()
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn local_collections_are_tagged_and_cleaned_up_without_touching_external_repos() {
        let dir = make_temp_dir("local_col");
        let local_col = dir.join(LOCAL_COLLECTIONS_SUBDIR).join("my-api");
        let ext_repo = make_temp_dir("ext_repo");
        fs::create_dir_all(&local_col).unwrap();
        fs::write(local_col.join("collection.yaml"), "name: My API\n").unwrap();
        fs::write(ext_repo.join("collection.yaml"), "name: Ext Repo\n").unwrap();

        let local_str = local_col.to_string_lossy().to_string();
        let ext_str = ext_repo.to_string_lossy().to_string();

        update_active_workspace_in_dir(&dir, Some((&ext_str, "Ext Repo"))).unwrap();
        let state = update_active_workspace_in_dir(&dir, Some((&local_str, "My API"))).unwrap();

        assert!(state.recent_workspaces[0].is_local_collection);
        assert!(!state.recent_workspaces[1].is_local_collection);

        // Removing a managed local collection deletes its directory inside `collections/`.
        let after_local = remove_workspace_from_dir(&dir, &local_str).unwrap();
        assert_eq!(after_local.active_workspace_path, None);
        assert!(!local_col.exists());

        // Removing an external repo only unlinks it from recents without deleting user files.
        let after_ext = remove_workspace_from_dir(&dir, &ext_str).unwrap();
        assert!(after_ext.recent_workspaces.is_empty());
        assert!(ext_repo.join("collection.yaml").is_file());

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&ext_repo);
    }
}
