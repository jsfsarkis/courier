pub mod http_client;
pub mod models;
pub mod storage;
pub mod variables;
pub mod watcher;
pub mod workspace;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use chrono::Utc;
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::models::{
    AppPersistentState, CollectionMeta, FolderEntry, HistoryEntry, RequestEntry, RequestSpec,
    ScratchpadState, SendRequestInput, WorkspaceDraftState, WorkspaceSnapshot,
};
use crate::watcher::WorkspaceWatcherState;

/// Serializes local JSON file reads/writes across concurrent IPC invocations.
#[derive(Default)]
pub struct StorageLock(Mutex<()>);

fn resolve_app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Failed resolving OS app data directory: {e}"))
}

#[tauri::command]
async fn send_http_request(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    input: SendRequestInput,
) -> Result<HistoryEntry, String> {
    let is_team_workspace =
        !input.workspace_path.trim().is_empty() && input.workspace_path != "scratchpad";

    let (effective_spec, vars) = if is_team_workspace {
        let ws_root = Path::new(&input.workspace_path);
        let snapshot = workspace::load_workspace(ws_root)?;
        let resolved = workspace::resolve_effective_request(
            &snapshot,
            &input.parent_folder_path,
            &input.request,
        );
        let var_map = variables::build_variable_map(
            &snapshot.environments,
            input.active_environment.as_deref(),
            ws_root,
        );
        (resolved, var_map)
    } else {
        (input.request.clone(), BTreeMap::new())
    };

    let response = http_client::execute_request(&effective_spec, &vars).await?;

    let entry = HistoryEntry {
        id: Uuid::new_v4().to_string(),
        timestamp: Utc::now().to_rfc3339(),
        workspace_path: input.workspace_path,
        request: input.request,
        response,
    };

    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::append_history_in_dir(&data_dir, entry.clone())?;

    Ok(entry)
}

#[tauri::command]
async fn get_app_state(
    app: AppHandle,
    lock: State<'_, StorageLock>,
) -> Result<AppPersistentState, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::load_app_state_from_dir(&data_dir)
}

#[tauri::command]
async fn set_active_workspace(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    watcher_state: State<'_, WorkspaceWatcherState>,
    workspace_path: Option<String>,
) -> Result<Option<WorkspaceSnapshot>, String> {
    let data_dir = resolve_app_data_dir(&app)?;

    match workspace_path {
        None => {
            watcher::watch_workspace(&app, &watcher_state, None)?;
            let _guard = lock.0.lock().await;
            storage::update_active_workspace_in_dir(&data_dir, None)?;
            Ok(None)
        }
        Some(path_str) => {
            let root = Path::new(&path_str);
            let snapshot = workspace::load_workspace(root)?;
            watcher::watch_workspace(&app, &watcher_state, Some(root))?;
            let _guard = lock.0.lock().await;
            storage::update_active_workspace_in_dir(
                &data_dir,
                Some((&snapshot.root_path, &snapshot.collection.name)),
            )?;
            Ok(Some(snapshot))
        }
    }
}

#[tauri::command]
async fn reload_workspace(workspace_path: String) -> Result<WorkspaceSnapshot, String> {
    workspace::load_workspace(Path::new(&workspace_path))
}

#[tauri::command]
async fn load_workspace_drafts(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: String,
) -> Result<WorkspaceDraftState, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::load_workspace_drafts_from_dir(&data_dir, &workspace_path)
}

#[tauri::command]
async fn save_workspace_drafts(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: String,
    state: WorkspaceDraftState,
) -> Result<(), String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::save_workspace_drafts_to_dir(&data_dir, &workspace_path, &state)
}

#[tauri::command]
async fn save_collection_metadata(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: String,
    meta: CollectionMeta,
) -> Result<WorkspaceSnapshot, String> {
    let root = Path::new(&workspace_path);
    workspace::save_collection_meta(root, &meta)?;
    let snapshot = workspace::load_workspace(root)?;

    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::update_active_workspace_in_dir(
        &data_dir,
        Some((&snapshot.root_path, &snapshot.collection.name)),
    )?;

    Ok(snapshot)
}

#[tauri::command]
async fn create_workspace_folder(
    workspace_path: String,
    parent_rel_path: String,
    name: String,
) -> Result<FolderEntry, String> {
    workspace::create_folder(Path::new(&workspace_path), &parent_rel_path, &name)
}

#[tauri::command]
async fn save_folder_metadata(
    workspace_path: String,
    folder_rel_path: String,
    meta: CollectionMeta,
) -> Result<WorkspaceSnapshot, String> {
    let root = Path::new(&workspace_path);
    workspace::save_folder_meta(root, &folder_rel_path, &meta)?;
    workspace::load_workspace(root)
}

#[tauri::command]
async fn rename_workspace_folder(
    workspace_path: String,
    folder_rel_path: String,
    new_name: String,
) -> Result<String, String> {
    workspace::rename_folder(Path::new(&workspace_path), &folder_rel_path, &new_name)
}

#[tauri::command]
async fn delete_workspace_folder(
    workspace_path: String,
    folder_rel_path: String,
) -> Result<(), String> {
    workspace::delete_folder(Path::new(&workspace_path), &folder_rel_path)
}

#[tauri::command]
async fn create_workspace_request(
    workspace_path: String,
    folder_rel_path: String,
    name: String,
    method: String,
) -> Result<RequestEntry, String> {
    workspace::create_request(Path::new(&workspace_path), &folder_rel_path, &name, &method)
}

#[tauri::command]
async fn save_workspace_request(
    workspace_path: String,
    rel_path: String,
    spec: RequestSpec,
) -> Result<(), String> {
    workspace::save_request(Path::new(&workspace_path), &rel_path, &spec)
}

#[tauri::command]
async fn rename_workspace_request(
    workspace_path: String,
    rel_path: String,
    new_name: String,
) -> Result<RequestEntry, String> {
    workspace::rename_request(Path::new(&workspace_path), &rel_path, &new_name)
}

#[tauri::command]
async fn delete_workspace_request(workspace_path: String, rel_path: String) -> Result<(), String> {
    workspace::delete_request(Path::new(&workspace_path), &rel_path)
}

#[tauri::command]
async fn load_scratchpad(
    app: AppHandle,
    lock: State<'_, StorageLock>,
) -> Result<ScratchpadState, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::load_scratchpad_from_dir(&data_dir)
}

#[tauri::command]
async fn save_scratchpad(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    state: ScratchpadState,
) -> Result<(), String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::save_scratchpad_to_dir(&data_dir, &state)
}

#[tauri::command]
async fn list_history(
    app: AppHandle,
    lock: State<'_, StorageLock>,
) -> Result<Vec<HistoryEntry>, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::load_history_from_dir(&data_dir)
}

#[tauri::command]
async fn delete_history_entry(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    id: String,
) -> Result<Vec<HistoryEntry>, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::delete_history_in_dir(&data_dir, &id)
}

#[tauri::command]
async fn clear_history(app: AppHandle, lock: State<'_, StorageLock>) -> Result<(), String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::clear_history_in_dir(&data_dir)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(StorageLock::default())
        .manage(WorkspaceWatcherState::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            send_http_request,
            get_app_state,
            set_active_workspace,
            reload_workspace,
            load_workspace_drafts,
            save_workspace_drafts,
            save_collection_metadata,
            create_workspace_folder,
            save_folder_metadata,
            rename_workspace_folder,
            delete_workspace_folder,
            create_workspace_request,
            save_workspace_request,
            rename_workspace_request,
            delete_workspace_request,
            load_scratchpad,
            save_scratchpad,
            list_history,
            delete_history_entry,
            clear_history,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Courier application");
}
