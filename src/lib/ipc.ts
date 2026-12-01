import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { ImportedCollectionBundle } from "./converters/hoppscotch";
import {
  normalizeHistoryEntry,
  normalizeRequestSpec,
  normalizeScratchpadState,
  normalizeWorkspaceDraftState,
  normalizeWorkspaceSnapshot,
} from "./normalize";
import {
  createDefaultRequestSpec,
  type AppPersistentState,
  type AppTheme,
  type CollectionMeta,
  type EnvironmentBundle,
  type EnvironmentFile,
  type FolderEntry,
  type GitStatusInfo,
  type GitSyncResult,
  type HistoryEntry,
  type ImportedEnvironment,
  type RequestEntry,
  type RequestSpec,
  type ScratchpadState,
  type SendRequestInput,
  type WorkspaceDraftState,
  type WorkspaceSnapshot,
} from "../types";

const BROWSER_SCRATCHPAD_KEY = "courier.scratchpad.v1";
const BROWSER_HISTORY_KEY = "courier.history.v1";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function sendHttpRequest(input: SendRequestInput): Promise<HistoryEntry> {
  if (!isTauriRuntime()) {
    throw new Error("HTTP execution requires the Tauri desktop runtime (`npm run tauri dev`).");
  }
  const raw = await invoke<HistoryEntry>("send_http_request", { input });
  return normalizeHistoryEntry(raw);
}

export async function getAppState(): Promise<AppPersistentState> {
  if (!isTauriRuntime()) {
    const savedTheme = (localStorage.getItem("courier.theme") as AppTheme | null) ?? "dark";
    return {
      active_workspace_path: null,
      active_environment: null,
      recent_workspaces: [],
      theme: savedTheme,
    };
  }
  return invoke<AppPersistentState>("get_app_state");
}

export async function setAppTheme(theme: AppTheme): Promise<AppPersistentState> {
  if (!isTauriRuntime()) {
    localStorage.setItem("courier.theme", theme);
    return getAppState();
  }
  return invoke<AppPersistentState>("set_app_theme", { theme });
}

export async function getWorkspaceGitStatus(
  workspacePath: string,
): Promise<GitStatusInfo> {
  if (!isTauriRuntime()) {
    return {
      is_repo: false,
      branch: "",
      dirty_files: [],
      ahead: 0,
      behind: 0,
      has_upstream: false,
    };
  }
  return invoke<GitStatusInfo>("get_workspace_git_status", { workspacePath });
}

export async function gitInitWorkspace(workspacePath: string): Promise<GitSyncResult> {
  return invoke<GitSyncResult>("git_init_workspace", { workspacePath });
}

export async function gitPullWorkspace(workspacePath: string): Promise<GitSyncResult> {
  return invoke<GitSyncResult>("git_pull_workspace", { workspacePath });
}

export async function gitCommitAndPushWorkspace(
  workspacePath: string,
  message: string,
  push: boolean,
): Promise<GitSyncResult> {
  return invoke<GitSyncResult>("git_commit_and_push_workspace", {
    workspacePath,
    message,
    push,
  });
}

export async function getEnvironmentBundle(
  workspacePath: string | null,
): Promise<EnvironmentBundle> {
  if (!isTauriRuntime()) {
    return {
      active_environment: null,
      environments: [],
      resolved_variables: {},
    };
  }
  return invoke<EnvironmentBundle>("get_environment_bundle", { workspacePath });
}

export async function setActiveEnvironment(
  workspacePath: string | null,
  envName: string | null,
): Promise<EnvironmentBundle> {
  if (!isTauriRuntime()) {
    return {
      active_environment: envName,
      environments: [],
      resolved_variables: {},
    };
  }
  return invoke<EnvironmentBundle>("set_active_environment", {
    workspacePath,
    envName,
  });
}

export async function saveEnvironment(
  workspacePath: string | null,
  previousName: string | null,
  environment: EnvironmentFile,
  selectAfterSave: boolean,
): Promise<EnvironmentBundle> {
  return invoke<EnvironmentBundle>("save_environment", {
    workspacePath,
    previousName,
    environment,
    selectAfterSave,
  });
}

export async function deleteEnvironment(
  workspacePath: string | null,
  name: string,
): Promise<EnvironmentBundle> {
  return invoke<EnvironmentBundle>("delete_environment", {
    workspacePath,
    name,
  });
}

export async function importEnvironments(
  workspacePath: string | null,
  environments: ImportedEnvironment[],
): Promise<EnvironmentBundle> {
  return invoke<EnvironmentBundle>("import_environments", {
    workspacePath,
    environments,
  });
}

export async function loadDotenvSecrets(
  workspacePath: string | null,
  envName: string | null,
): Promise<Record<string, string>> {
  if (!isTauriRuntime()) {
    return {};
  }
  return invoke<Record<string, string>>("load_dotenv_secrets", {
    workspacePath,
    envName,
  });
}

export async function saveDotenvSecrets(
  workspacePath: string | null,
  envName: string | null,
  variablesMap: Record<string, string>,
): Promise<EnvironmentBundle> {
  return invoke<EnvironmentBundle>("save_dotenv_secrets", {
    workspacePath,
    envName,
    variablesMap,
  });
}

export async function setActiveWorkspace(
  workspacePath: string | null,
): Promise<WorkspaceSnapshot | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const raw = await invoke<WorkspaceSnapshot | null>("set_active_workspace", {
    workspacePath,
  });
  return raw ? normalizeWorkspaceSnapshot(raw) : null;
}

export async function reloadWorkspace(workspacePath: string): Promise<WorkspaceSnapshot> {
  const raw = await invoke<WorkspaceSnapshot>("reload_workspace", { workspacePath });
  return normalizeWorkspaceSnapshot(raw);
}

export async function loadWorkspaceDrafts(
  workspacePath: string,
): Promise<WorkspaceDraftState> {
  if (!isTauriRuntime()) {
    return { tabs: [], active_tab_id: null };
  }
  const raw = await invoke<WorkspaceDraftState>("load_workspace_drafts", {
    workspacePath,
  });
  return normalizeWorkspaceDraftState(raw);
}

export async function saveWorkspaceDrafts(
  workspacePath: string,
  state: WorkspaceDraftState,
): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke("save_workspace_drafts", { workspacePath, state });
}

export async function saveCollectionMetadata(
  workspacePath: string,
  meta: CollectionMeta,
): Promise<WorkspaceSnapshot> {
  const raw = await invoke<WorkspaceSnapshot>("save_collection_metadata", {
    workspacePath,
    meta,
  });
  return normalizeWorkspaceSnapshot(raw);
}

export async function createWorkspaceFolder(
  workspacePath: string,
  parentRelPath: string,
  name: string,
): Promise<FolderEntry> {
  return invoke<FolderEntry>("create_workspace_folder", {
    workspacePath,
    parentRelPath,
    name,
  });
}

export async function saveFolderMetadata(
  workspacePath: string,
  folderRelPath: string,
  meta: CollectionMeta,
): Promise<WorkspaceSnapshot> {
  const raw = await invoke<WorkspaceSnapshot>("save_folder_metadata", {
    workspacePath,
    folderRelPath,
    meta,
  });
  return normalizeWorkspaceSnapshot(raw);
}

export async function renameWorkspaceFolder(
  workspacePath: string,
  folderRelPath: string,
  newName: string,
): Promise<string> {
  return invoke<string>("rename_workspace_folder", {
    workspacePath,
    folderRelPath,
    newName,
  });
}

export async function deleteWorkspaceFolder(
  workspacePath: string,
  folderRelPath: string,
): Promise<void> {
  await invoke("delete_workspace_folder", { workspacePath, folderRelPath });
}

export async function createWorkspaceRequest(
  workspacePath: string,
  folderRelPath: string,
  name: string,
  method: string,
): Promise<RequestEntry> {
  const raw = await invoke<RequestEntry>("create_workspace_request", {
    workspacePath,
    folderRelPath,
    name,
    method,
  });
  return { rel_path: raw.rel_path, spec: normalizeRequestSpec(raw.spec, "inherit") };
}

export async function saveWorkspaceRequest(
  workspacePath: string,
  relPath: string,
  spec: RequestSpec,
): Promise<void> {
  await invoke("save_workspace_request", { workspacePath, relPath, spec });
}

export async function renameWorkspaceRequest(
  workspacePath: string,
  relPath: string,
  newName: string,
): Promise<RequestEntry> {
  const raw = await invoke<RequestEntry>("rename_workspace_request", {
    workspacePath,
    relPath,
    newName,
  });
  return { rel_path: raw.rel_path, spec: normalizeRequestSpec(raw.spec, "inherit") };
}

export async function deleteWorkspaceRequest(
  workspacePath: string,
  relPath: string,
): Promise<void> {
  await invoke("delete_workspace_request", { workspacePath, relPath });
}

export async function importCollectionIntoWorkspace(
  workspacePath: string,
  targetSubfolder: string,
  bundle: ImportedCollectionBundle,
): Promise<WorkspaceSnapshot> {
  const raw = await invoke<WorkspaceSnapshot>("import_collection_into_workspace", {
    workspacePath,
    targetSubfolder,
    bundle,
  });
  return normalizeWorkspaceSnapshot(raw);
}

export async function createLocalCollectionWorkspace(
  bundle: ImportedCollectionBundle,
): Promise<WorkspaceSnapshot> {
  const raw = await invoke<WorkspaceSnapshot>("create_local_collection_workspace", {
    bundle,
  });
  return normalizeWorkspaceSnapshot(raw);
}

export async function removeWorkspace(
  workspacePath: string,
): Promise<AppPersistentState> {
  if (!isTauriRuntime()) {
    return getAppState();
  }
  return invoke<AppPersistentState>("remove_workspace", { workspacePath });
}

export async function exportYamlBundleToFolder(
  destPath: string,
  bundle: ImportedCollectionBundle,
): Promise<void> {
  await invoke("export_yaml_bundle_to_folder", { destPath, bundle });
}

export async function pickJsonFileAndRead(): Promise<{
  path: string;
  contents: string;
} | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "JSON Collections", extensions: ["json"] }],
  });
  if (typeof selected !== "string") {
    return null;
  }
  const contents = await invoke<string>("read_local_text_file", { path: selected });
  return { path: selected, contents };
}

export async function pickSavePathAndWrite(
  defaultFileName: string,
  contents: string,
): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const ext = defaultFileName.endsWith(".md") ? "md" : "json";
  const dest = await save({
    defaultPath: defaultFileName,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (typeof dest !== "string") {
    return null;
  }
  await invoke("write_local_text_file", { path: dest, contents });
  return dest;
}

export async function loadScratchpad(): Promise<ScratchpadState> {
  if (!isTauriRuntime()) {
    const cached = localStorage.getItem(BROWSER_SCRATCHPAD_KEY);
    if (cached) {
      return normalizeScratchpadState(JSON.parse(cached) as ScratchpadState);
    }
    const id = crypto.randomUUID();
    return {
      tabs: [{ id, spec: createDefaultRequestSpec() }],
      active_tab_id: id,
    };
  }
  const raw = await invoke<ScratchpadState>("load_scratchpad");
  return normalizeScratchpadState(raw);
}

export async function saveScratchpad(state: ScratchpadState): Promise<void> {
  if (!isTauriRuntime()) {
    localStorage.setItem(BROWSER_SCRATCHPAD_KEY, JSON.stringify(state));
    return;
  }
  await invoke("save_scratchpad", { state });
}

export async function listHistory(): Promise<HistoryEntry[]> {
  if (!isTauriRuntime()) {
    const cached = localStorage.getItem(BROWSER_HISTORY_KEY);
    return cached
      ? (JSON.parse(cached) as HistoryEntry[]).map(normalizeHistoryEntry)
      : [];
  }
  const raw = await invoke<HistoryEntry[]>("list_history");
  return Array.isArray(raw) ? raw.map(normalizeHistoryEntry) : [];
}

export async function deleteHistoryEntry(id: string): Promise<HistoryEntry[]> {
  if (!isTauriRuntime()) {
    const next = (await listHistory()).filter((item) => item.id !== id);
    localStorage.setItem(BROWSER_HISTORY_KEY, JSON.stringify(next));
    return next;
  }
  const raw = await invoke<HistoryEntry[]>("delete_history_entry", { id });
  return Array.isArray(raw) ? raw.map(normalizeHistoryEntry) : [];
}

export async function clearHistory(): Promise<void> {
  if (!isTauriRuntime()) {
    localStorage.removeItem(BROWSER_HISTORY_KEY);
    return;
  }
  await invoke("clear_history");
}

export async function pickFileForUpload(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const selected = await open({
    multiple: false,
    directory: false,
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickWorkspaceDirectory(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const selected = await open({
    multiple: false,
    directory: true,
    title: "Open or Create Courier YAML Workspace Folder",
  });
  return typeof selected === "string" ? selected : null;
}

export async function onWorkspaceFilesChanged(
  handler: (workspacePath: string) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  const unlisten = await listen<string>("workspace:files-changed", (event) => {
    handler(event.payload);
  });
  return unlisten;
}
