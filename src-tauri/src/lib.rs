pub mod git_sync;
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
    AppPersistentState, CollectionMeta, EnvironmentBundle, EnvironmentFile, FolderEntry,
    GitStatusInfo, GitSyncResult, HistoryEntry, ImportedCollectionPayload,
    ImportedEnvironmentPayload, RequestEntry, RequestSpec, ScratchpadState, SendRequestInput,
    WorkspaceDraftState, WorkspaceSnapshot,
};
use crate::watcher::WorkspaceWatcherState;

const SCRATCHPAD_KEY: &str = "scratchpad";
const SCRATCHPAD_ENV_SUBDIR: &str = "scratchpad_workspace";

/// Serializes local JSON file reads/writes across concurrent IPC invocations.
#[derive(Default)]
pub struct StorageLock(Mutex<()>);

fn resolve_app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Failed resolving OS app data directory: {e}"))
}

/// Maps `None` / `"scratchpad"` to an app-data directory (`(path, is_team_repo = false)`)
/// and Team Workspace paths to `(PathBuf::from(ws), is_team_repo = true)`.
fn resolve_environment_root(
    app: &AppHandle,
    workspace_path: Option<&str>,
) -> Result<(PathBuf, String, bool), String> {
    match workspace_path.map(str::trim).filter(|s| !s.is_empty() && *s != SCRATCHPAD_KEY) {
        Some(team_path) => Ok((PathBuf::from(team_path), team_path.to_string(), true)),
        None => {
            let data_dir = resolve_app_data_dir(app)?;
            Ok((
                data_dir.join(SCRATCHPAD_ENV_SUBDIR),
                SCRATCHPAD_KEY.to_string(),
                false,
            ))
        }
    }
}

#[tauri::command]
async fn send_http_request(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    input: SendRequestInput,
) -> Result<HistoryEntry, String> {
    let is_team_workspace =
        !input.workspace_path.trim().is_empty() && input.workspace_path != SCRATCHPAD_KEY;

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
        let (scratch_root, _, _) = resolve_environment_root(&app, None)?;
        let scratch_envs = variables::list_environment_files(&scratch_root)?;
        let var_map = variables::build_variable_map(
            &scratch_envs,
            input.active_environment.as_deref(),
            &scratch_root,
        );
        (input.request.clone(), var_map)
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
async fn set_app_theme(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    theme: String,
) -> Result<AppPersistentState, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let _guard = lock.0.lock().await;
    storage::set_theme_in_dir(&data_dir, &theme)
}

#[tauri::command]
async fn get_workspace_git_status(workspace_path: String) -> Result<GitStatusInfo, String> {
    tokio::task::spawn_blocking(move || git_sync::get_git_status(Path::new(&workspace_path)))
        .await
        .map_err(|e| format!("Git status task failed: {e}"))
}

#[tauri::command]
async fn git_init_workspace(workspace_path: String) -> Result<GitSyncResult, String> {
    tokio::task::spawn_blocking(move || git_sync::git_init(Path::new(&workspace_path)))
        .await
        .map_err(|e| format!("Git init task failed: {e}"))?
}

#[tauri::command]
async fn git_pull_workspace(workspace_path: String) -> Result<GitSyncResult, String> {
    tokio::task::spawn_blocking(move || git_sync::git_pull(Path::new(&workspace_path)))
        .await
        .map_err(|e| format!("Git pull task failed: {e}"))?
}

#[tauri::command]
async fn git_commit_and_push_workspace(
    workspace_path: String,
    message: String,
    push: bool,
) -> Result<GitSyncResult, String> {
    tokio::task::spawn_blocking(move || {
        git_sync::git_commit_and_push(Path::new(&workspace_path), &message, push)
    })
    .await
    .map_err(|e| format!("Git commit/push task failed: {e}"))?
}

#[tauri::command]
async fn get_environment_bundle(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: Option<String>,
) -> Result<EnvironmentBundle, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let (env_root, ws_key, _) = resolve_environment_root(&app, workspace_path.as_deref())?;
    let stored_active = {
        let _guard = lock.0.lock().await;
        storage::get_active_environment_in_dir(&data_dir, &ws_key)?
    };
    variables::build_environment_bundle(&env_root, stored_active.as_deref())
}

#[tauri::command]
async fn set_active_environment(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: Option<String>,
    env_name: Option<String>,
) -> Result<EnvironmentBundle, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let (env_root, ws_key, _) = resolve_environment_root(&app, workspace_path.as_deref())?;
    let normalized = env_name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

    {
        let _guard = lock.0.lock().await;
        storage::set_active_environment_in_dir(&data_dir, &ws_key, normalized.clone())?;
    }

    variables::build_environment_bundle(&env_root, normalized.as_deref())
}

#[tauri::command]
async fn save_environment(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: Option<String>,
    previous_name: Option<String>,
    environment: EnvironmentFile,
    select_after_save: bool,
) -> Result<EnvironmentBundle, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let (env_root, ws_key, _) = resolve_environment_root(&app, workspace_path.as_deref())?;

    variables::save_environment_file(&env_root, previous_name.as_deref(), &environment)?;

    let next_active = {
        let _guard = lock.0.lock().await;
        let current = storage::get_active_environment_in_dir(&data_dir, &ws_key)?;
        let should_update = select_after_save
            || current
                .as_deref()
                .zip(previous_name.as_deref())
                .map(|(cur, prev)| cur.eq_ignore_ascii_case(prev))
                .unwrap_or(false);

        if should_update {
            let clean = Some(environment.name.trim().to_string());
            storage::set_active_environment_in_dir(&data_dir, &ws_key, clean.clone())?;
            clean
        } else {
            current
        }
    };

    variables::build_environment_bundle(&env_root, next_active.as_deref())
}

#[tauri::command]
async fn delete_environment(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: Option<String>,
    name: String,
) -> Result<EnvironmentBundle, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let (env_root, ws_key, _) = resolve_environment_root(&app, workspace_path.as_deref())?;

    variables::delete_environment_file(&env_root, &name)?;

    let next_active = {
        let _guard = lock.0.lock().await;
        let current = storage::get_active_environment_in_dir(&data_dir, &ws_key)?;
        if current
            .as_deref()
            .map(|c| c.eq_ignore_ascii_case(name.trim()))
            .unwrap_or(false)
        {
            storage::set_active_environment_in_dir(&data_dir, &ws_key, None)?;
            None
        } else {
            current
        }
    };

    variables::build_environment_bundle(&env_root, next_active.as_deref())
}

#[tauri::command]
async fn load_dotenv_secrets(
    app: AppHandle,
    workspace_path: Option<String>,
    env_name: Option<String>,
) -> Result<BTreeMap<String, String>, String> {
    let (env_root, _, _) = resolve_environment_root(&app, workspace_path.as_deref())?;
    Ok(variables::load_dotenv_secret_file(
        &env_root,
        env_name.as_deref(),
    ))
}

#[tauri::command]
async fn save_dotenv_secrets(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: Option<String>,
    env_name: Option<String>,
    variables_map: BTreeMap<String, String>,
) -> Result<EnvironmentBundle, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let (env_root, ws_key, is_team_repo) =
        resolve_environment_root(&app, workspace_path.as_deref())?;

    variables::save_dotenv_secret_file(
        &env_root,
        env_name.as_deref(),
        &variables_map,
        is_team_repo,
    )?;

    let active = {
        let _guard = lock.0.lock().await;
        storage::get_active_environment_in_dir(&data_dir, &ws_key)?
    };
    variables::build_environment_bundle(&env_root, active.as_deref())
}

fn with_locality_flag(data_dir: &Path, mut snapshot: WorkspaceSnapshot) -> WorkspaceSnapshot {
    snapshot.is_local_collection = storage::is_local_collection_path(data_dir, &snapshot.root_path);
    snapshot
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
            let snapshot = with_locality_flag(&data_dir, workspace::load_workspace(root)?);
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
async fn reload_workspace(
    app: AppHandle,
    workspace_path: String,
) -> Result<WorkspaceSnapshot, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    Ok(with_locality_flag(
        &data_dir,
        workspace::load_workspace(Path::new(&workspace_path))?,
    ))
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

    let data_dir = resolve_app_data_dir(&app)?;
    let snapshot = with_locality_flag(&data_dir, workspace::load_workspace(root)?);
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
    app: AppHandle,
    workspace_path: String,
    folder_rel_path: String,
    meta: CollectionMeta,
) -> Result<WorkspaceSnapshot, String> {
    let root = Path::new(&workspace_path);
    workspace::save_folder_meta(root, &folder_rel_path, &meta)?;
    let data_dir = resolve_app_data_dir(&app)?;
    Ok(with_locality_flag(&data_dir, workspace::load_workspace(root)?))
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
async fn import_collection_into_workspace(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: String,
    target_subfolder: String,
    bundle: ImportedCollectionPayload,
) -> Result<WorkspaceSnapshot, String> {
    let root = Path::new(&workspace_path);
    let data_dir = resolve_app_data_dir(&app)?;
    let snapshot = with_locality_flag(
        &data_dir,
        workspace::import_collection_bundle(root, &target_subfolder, &bundle)?,
    );

    let _guard = lock.0.lock().await;
    storage::update_active_workspace_in_dir(
        &data_dir,
        Some((&snapshot.root_path, &snapshot.collection.name)),
    )?;

    if let Some(first_env) = bundle.environments.first() {
        let clean = first_env.name.trim();
        if !clean.is_empty() {
            let stored = storage::get_active_environment_in_dir(&data_dir, &snapshot.root_path)?;
            let has_valid_active = stored.as_deref().is_some_and(|cur| {
                snapshot
                    .environments
                    .iter()
                    .any(|e| e.name.eq_ignore_ascii_case(cur))
            });
            if !has_valid_active {
                storage::set_active_environment_in_dir(
                    &data_dir,
                    &snapshot.root_path,
                    Some(clean.to_string()),
                )?;
            }
        }
    }

    Ok(snapshot)
}

#[tauri::command]
async fn create_local_collection_workspace(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    bundle: ImportedCollectionPayload,
) -> Result<WorkspaceSnapshot, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let collections_dir = data_dir.join(storage::LOCAL_COLLECTIONS_SUBDIR);
    let snapshot = workspace::create_local_collection_workspace(&collections_dir, &bundle)?;

    let _guard = lock.0.lock().await;
    storage::update_active_workspace_in_dir(
        &data_dir,
        Some((&snapshot.root_path, &snapshot.collection.name)),
    )?;

    if let Some(first_env) = snapshot.environments.first() {
        storage::set_active_environment_in_dir(
            &data_dir,
            &snapshot.root_path,
            Some(first_env.name.clone()),
        )?;
    }

    Ok(snapshot)
}

#[tauri::command]
async fn import_environments(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    workspace_path: Option<String>,
    environments: Vec<ImportedEnvironmentPayload>,
) -> Result<EnvironmentBundle, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let (env_root, ws_key, is_team_repo) =
        resolve_environment_root(&app, workspace_path.as_deref())?;
    let guard_gitignore = is_team_repo && !storage::is_local_collection_path(&data_dir, &ws_key);

    let first_imported =
        variables::import_environments_into_root(&env_root, &environments, guard_gitignore)?;

    let next_active = {
        let _guard = lock.0.lock().await;
        if let Some(imported_name) = first_imported {
            storage::set_active_environment_in_dir(&data_dir, &ws_key, Some(imported_name.clone()))?;
            Some(imported_name)
        } else {
            storage::get_active_environment_in_dir(&data_dir, &ws_key)?
        }
    };

    variables::build_environment_bundle(&env_root, next_active.as_deref())
}

#[tauri::command]
async fn remove_workspace(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    watcher_state: State<'_, WorkspaceWatcherState>,
    workspace_path: String,
) -> Result<AppPersistentState, String> {
    let data_dir = resolve_app_data_dir(&app)?;
    let current_active = {
        let _guard = lock.0.lock().await;
        storage::load_app_state_from_dir(&data_dir)?
            .active_workspace_path
    };
    if current_active.as_deref() == Some(workspace_path.as_str()) {
        watcher::watch_workspace(&app, &watcher_state, None)?;
    }
    let _guard = lock.0.lock().await;
    storage::remove_workspace_from_dir(&data_dir, &workspace_path)
}

#[tauri::command]
async fn export_yaml_bundle_to_folder(
    dest_path: String,
    bundle: ImportedCollectionPayload,
) -> Result<(), String> {
    workspace::export_bundle_to_yaml_dir(Path::new(&dest_path), &bundle)
}

#[tauri::command]
async fn read_local_text_file(path: String) -> Result<String, String> {
    tokio::fs::read_to_string(&path)
        .await
        .map_err(|e| format!("Failed reading '{path}': {e}"))
}

#[tauri::command]
async fn write_local_text_file(path: String, contents: String) -> Result<(), String> {
    tokio::fs::write(&path, contents)
        .await
        .map_err(|e| format!("Failed writing '{path}': {e}"))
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
            set_app_theme,
            get_workspace_git_status,
            git_init_workspace,
            git_pull_workspace,
            git_commit_and_push_workspace,
            get_environment_bundle,
            set_active_environment,
            save_environment,
            delete_environment,
            load_dotenv_secrets,
            save_dotenv_secrets,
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
            import_collection_into_workspace,
            create_local_collection_workspace,
            import_environments,
            remove_workspace,
            export_yaml_bundle_to_folder,
            read_local_text_file,
            write_local_text_file,
            load_scratchpad,
            save_scratchpad,
            list_history,
            delete_history_entry,
            clear_history,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Courier application");
}
