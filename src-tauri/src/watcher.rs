use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};

pub const WORKSPACE_CHANGED_EVENT: &str = "workspace:files-changed";

/// Holds the active filesystem watcher so switching workspaces drops the previous watcher cleanly.
#[derive(Default)]
pub struct WorkspaceWatcherState(Mutex<Option<RecommendedWatcher>>);

pub fn watch_workspace(
    app: &AppHandle,
    state: &WorkspaceWatcherState,
    workspace_root: Option<&Path>,
) -> Result<(), String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "Workspace watcher lock poisoned".to_string())?;

    // Drop any previous watcher immediately.
    *guard = None;

    let Some(root) = workspace_root else {
        return Ok(());
    };
    if !root.is_dir() {
        return Ok(());
    }

    let root_buf: PathBuf = root.to_path_buf();
    let root_str = root_buf.to_string_lossy().to_string();
    let app_handle = app.clone();
    let debounce_seq = Arc::new(AtomicU64::new(0));

    let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        let Ok(event) = res else {
            return;
        };
        if !event.paths.iter().any(|p| is_relevant_workspace_path(p)) {
            return;
        }

        let seq = debounce_seq.fetch_add(1, Ordering::SeqCst) + 1;
        let seq_ref = Arc::clone(&debounce_seq);
        let emit_app = app_handle.clone();
        let emit_root = root_str.clone();

        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(250)).await;
            if seq_ref.load(Ordering::SeqCst) == seq {
                let _ = emit_app.emit(WORKSPACE_CHANGED_EVENT, &emit_root);
            }
        });
    })
    .map_err(|e| format!("Failed starting workspace file watcher: {e}"))?;

    watcher
        .watch(&root_buf, RecursiveMode::Recursive)
        .map_err(|e| format!("Failed watching {}: {e}", root_buf.display()))?;

    *guard = Some(watcher);
    Ok(())
}

/// Filters `notify` events so `.git/` internals, atomic `.tmp` writes, and build folders never spam reloads.
pub fn is_relevant_workspace_path(path: &Path) -> bool {
    for comp in path.components() {
        let part = comp.as_os_str().to_string_lossy();
        if matches!(
            part.as_ref(),
            ".git" | "node_modules" | "target" | "dist" | ".DS_Store"
        ) {
            return false;
        }
    }

    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let lower = name.to_lowercase();
    if lower.ends_with(".tmp") || lower.ends_with(".swp") || lower.ends_with('~') {
        return false;
    }

    lower.ends_with(".yaml")
        || lower.ends_with(".yml")
        || lower == ".env"
        || lower.starts_with(".env.")
        || !name.contains('.')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_workspace_watcher_paths_cleanly() {
        assert!(is_relevant_workspace_path(Path::new("/repo/curations/discover.yaml")));
        assert!(is_relevant_workspace_path(Path::new("/repo/.env.local")));
        assert!(!is_relevant_workspace_path(Path::new("/repo/.git/index.lock")));
        assert!(!is_relevant_workspace_path(Path::new("/repo/curations/discover.yaml.tmp")));
    }
}
