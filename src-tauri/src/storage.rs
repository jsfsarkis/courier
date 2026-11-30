use std::fs;
use std::path::Path;

use serde::Serialize;
use uuid::Uuid;

use crate::models::{AuthConfig, HistoryEntry, RequestSpec, ScratchpadState, ScratchpadTab};

pub const MAX_HISTORY_ENTRIES: usize = 100;

const SCRATCHPAD_FILE: &str = "scratchpad.json";
const HISTORY_FILE: &str = "history.json";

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
    use crate::models::HttpResponseOutput;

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
}
