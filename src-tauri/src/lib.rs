pub mod http_client;
pub mod models;
pub mod storage;
pub mod variables;
pub mod workspace;

use std::collections::BTreeMap;
use std::path::PathBuf;

use chrono::Utc;
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::models::{HistoryEntry, ScratchpadState, SendRequestInput};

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
    let vars = BTreeMap::new();
    let response = http_client::execute_request(&input.request, &vars).await?;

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
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            send_http_request,
            load_scratchpad,
            save_scratchpad,
            list_history,
            delete_history_entry,
            clear_history,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Courier application");
}
