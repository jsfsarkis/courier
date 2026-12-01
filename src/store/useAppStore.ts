import { create } from "zustand";
import type { ImportedCollectionBundle } from "../lib/converters/hoppscotch";
import { areRequestSpecsEqual, parentFolderFromRelPath } from "../lib/inheritance";
import {
  clearHistory,
  createLocalCollectionWorkspace,
  createWorkspaceFolder,
  createWorkspaceRequest,
  deleteEnvironment,
  deleteHistoryEntry,
  deleteWorkspaceFolder,
  deleteWorkspaceRequest,
  getAppState,
  getEnvironmentBundle,
  getWorkspaceGitStatus,
  gitCommitAndPushWorkspace,
  gitInitWorkspace,
  gitPullWorkspace,
  importCollectionIntoWorkspace,
  importEnvironments,
  listHistory,
  loadDotenvSecrets,
  loadScratchpad,
  loadWorkspaceDrafts,
  pickWorkspaceDirectory,
  reloadWorkspace,
  removeWorkspace,
  renameWorkspaceFolder,
  renameWorkspaceRequest,
  saveCollectionMetadata,
  saveDotenvSecrets,
  saveEnvironment,
  saveFolderMetadata,
  saveScratchpad,
  saveWorkspaceDrafts,
  saveWorkspaceRequest,
  sendHttpRequest,
  setActiveEnvironment,
  setActiveWorkspace,
  setAppTheme,
} from "../lib/ipc";
import { parseDisplayUrl, syncPathParams } from "../lib/urlSync";
import {
  createDefaultAuthConfig,
  createDefaultRequestSpec,
  type AppTheme,
  type AuthConfig,
  type CollectionMeta,
  type EnvironmentBundle,
  type EnvironmentFile,
  type GitStatusInfo,
  type GitSyncResult,
  type HistoryEntry,
  type HttpMethod,
  type HttpResponseOutput,
  type ImportedEnvironment,
  type KeyValueItem,
  type OpenTab,
  type RecentWorkspace,
  type RequestBody,
  type RequestSettings,
  type RequestSpec,
  type RequestSubTab,
  type ResponseSubTab,
  type WorkspaceSnapshot,
} from "../types";

export type SplitDirection = "horizontal" | "vertical";
export type SidebarTab = "collection" | "history";
export type EnvModalTab = "environments" | "secrets" | "effective";
export type ExportTargetKind = "md-request" | "md-collection" | "curl" | "hoppscotch-json";
export type ImportDestinationOptions =
  | { kind: "local" }
  | { kind: "current"; targetSubfolder?: string }
  | { kind: "custom"; folderPath: string; targetSubfolder?: string };

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSaveFn: (() => Promise<void>) | null = null;

function flushPendingSave(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (pendingSaveFn) {
    const fn = pendingSaveFn;
    pendingSaveFn = null;
    return fn();
  }
  return Promise.resolve();
}

function scheduleTabsPersist(
  workspacePath: string | null,
  tabs: OpenTab[],
  activeTabId: string,
) {
  if (saveTimer) {
    clearTimeout(saveTimer);
  }
  pendingSaveFn = async () => {
    if (workspacePath) {
      await saveWorkspaceDrafts(workspacePath, {
        tabs: tabs.map((t) => ({
          id: t.id,
          rel_path: t.relPath,
          draft_spec: t.spec,
        })),
        active_tab_id: activeTabId,
      });
    } else {
      await saveScratchpad({
        tabs: tabs.map((t) => ({ id: t.id, spec: t.spec })),
        active_tab_id: activeTabId,
      });
    }
  };

  saveTimer = setTimeout(() => {
    const fn = pendingSaveFn;
    pendingSaveFn = null;
    saveTimer = null;
    if (fn) {
      void fn();
    }
  }, 250);
}

function makeFreshTab(isTeamWorkspace: boolean, overrides?: Partial<RequestSpec>): OpenTab {
  return {
    id: crypto.randomUUID(),
    relPath: null,
    savedSpec: null,
    spec: createDefaultRequestSpec({
      auth: createDefaultAuthConfig(isTeamWorkspace ? "inherit" : "none"),
      ...overrides,
    }),
  };
}

/** True when `tab` is an unedited `Untitled Request` placeholder safe to replace on first sidebar click. */
function isUntouchedBlankTab(tab: OpenTab, hasLiveResponse: boolean): boolean {
  if (tab.relPath !== null || tab.savedSpec !== null || hasLiveResponse) {
    return false;
  }
  const baseline = createDefaultRequestSpec({ auth: tab.spec.auth });
  return (
    (tab.spec.auth.type === "none" || tab.spec.auth.type === "inherit") &&
    areRequestSpecsEqual(tab.spec, baseline)
  );
}

const EMPTY_ENV_BUNDLE: EnvironmentBundle = {
  active_environment: null,
  environments: [],
  resolved_variables: {},
};

function applyThemeClass(theme: AppTheme) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.classList.toggle("light", theme === "light");
}

interface AppStoreState {
  initialized: boolean;
  theme: AppTheme;
  activeWorkspacePath: string | null;
  workspaceSnapshot: WorkspaceSnapshot | null;
  recentWorkspaces: RecentWorkspace[];
  sidebarTab: SidebarTab;

  gitStatus: GitStatusInfo | null;
  gitSyncing: boolean;
  lastGitResult: GitSyncResult | null;
  gitPopoverOpen: boolean;
  commandPaletteOpen: boolean;

  environmentBundle: EnvironmentBundle;
  envModalOpen: boolean;
  envModalTab: EnvModalTab;

  importModalOpen: boolean;
  exportModalOpen: boolean;
  exportInitialKind: ExportTargetKind;
  /** `"live"` or integer index into `activeTab.spec.examples` per tab. */
  selectedExampleByTab: Record<string, "live" | number>;

  tabs: OpenTab[];
  activeTabId: string;
  requestSubTabByTab: Record<string, RequestSubTab>;
  responseSubTabByTab: Record<string, ResponseSubTab>;
  sendingByTab: Record<string, boolean>;
  responseByTab: Record<string, HttpResponseOutput | undefined>;
  errorByTab: Record<string, string | undefined>;
  history: HistoryEntry[];
  sidebarOpen: boolean;
  splitDirection: SplitDirection;

  hydrate: () => Promise<void>;
  switchWorkspace: (
    workspacePath: string | null,
    options?: { openFirstRequest?: boolean },
  ) => Promise<void>;
  removeWorkspaceAction: (workspacePath: string) => Promise<void>;
  createLocalCollectionAction: (name: string) => Promise<void>;
  openTeamFolderDialog: () => Promise<void>;
  reloadActiveWorkspace: () => Promise<void>;
  setSidebarTab: (tab: SidebarTab) => void;

  openEnvModal: (initialTab?: EnvModalTab) => void;
  closeEnvModal: () => void;
  selectEnvironmentAction: (envName: string | null) => Promise<void>;
  saveEnvironmentAction: (
    previousName: string | null,
    env: EnvironmentFile,
    selectAfterSave: boolean,
  ) => Promise<void>;
  deleteEnvironmentAction: (name: string) => Promise<void>;
  loadSecretsAction: (envName: string | null) => Promise<Record<string, string>>;
  saveSecretsAction: (
    envName: string | null,
    variablesMap: Record<string, string>,
  ) => Promise<void>;
  importEnvironmentsAction: (environments: ImportedEnvironment[]) => Promise<void>;

  newTab: (initialSpec?: Partial<RequestSpec>) => void;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (keepTabId: string) => void;
  closeAllTabs: () => void;
  selectTab: (tabId: string) => void;
  renameTab: (tabId: string, name: string) => Promise<void>;
  openWorkspaceRequest: (relPath: string) => void;
  saveActiveTab: (targetFolderRelPath?: string) => Promise<void>;
  revertActiveTab: () => void;

  createFolderAction: (parentRelPath: string, name: string) => Promise<void>;
  renameFolderAction: (folderRelPath: string, newName: string) => Promise<void>;
  deleteFolderAction: (folderRelPath: string) => Promise<void>;
  createRequestAction: (
    folderRelPath: string,
    name: string,
    method?: HttpMethod,
  ) => Promise<void>;
  renameRequestAction: (relPath: string, newName: string) => Promise<void>;
  deleteRequestAction: (relPath: string) => Promise<void>;
  saveCollectionMetaAction: (meta: CollectionMeta) => Promise<void>;
  saveFolderMetaAction: (folderRelPath: string, meta: CollectionMeta) => Promise<void>;

  setRequestSubTab: (tabId: string, subTab: RequestSubTab) => void;
  setResponseSubTab: (tabId: string, subTab: ResponseSubTab) => void;
  setSelectedExample: (tabId: string, selection: "live" | number) => void;
  openImportModal: () => void;
  closeImportModal: () => void;
  openExportModal: (initialKind?: ExportTargetKind) => void;
  closeExportModal: () => void;
  toggleTheme: () => Promise<void>;
  setGitPopoverOpen: (open: boolean) => void;
  refreshGitStatus: () => Promise<void>;
  initGitRepoAction: () => Promise<void>;
  pullGitAction: () => Promise<void>;
  commitAndPushGitAction: (message: string, push: boolean) => Promise<void>;
  openCommandPalette: () => void;
  closeCommandPalette: () => void;
  toggleCommandPalette: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  toggleSplitDirection: () => void;

  setMethod: (method: HttpMethod) => void;
  setUrlFromBar: (displayUrl: string) => void;
  setDescription: (description: string) => void;
  setQueryParams: (items: KeyValueItem[]) => void;
  setPathParams: (items: KeyValueItem[]) => void;
  setHeaders: (items: KeyValueItem[]) => void;
  setBody: (body: RequestBody) => void;
  setAuth: (auth: AuthConfig) => void;
  setSettings: (settings: RequestSettings) => void;
  applyImportedRequestToTab: (spec: RequestSpec) => void;
  importCollectionAction: (
    bundle: ImportedCollectionBundle,
    destination?: ImportDestinationOptions,
  ) => Promise<void>;

  saveLiveResponseAsExample: (exampleName: string) => void;
  renameSavedExample: (exampleIndex: number, name: string) => void;
  deleteSavedExample: (exampleIndex: number) => void;
  applyExampleOverrides: (exampleIndex: number) => void;

  sendActiveRequest: () => Promise<void>;
  openHistoryEntry: (entry: HistoryEntry) => void;
  removeHistoryItem: (id: string) => Promise<void>;
  clearAllHistory: () => Promise<void>;
}

function updateActiveTabSpec(
  state: AppStoreState,
  updater: (spec: RequestSpec) => RequestSpec,
): Partial<AppStoreState> {
  const nextTabs = state.tabs.map((tab) =>
    tab.id === state.activeTabId ? { ...tab, spec: updater(tab.spec) } : tab,
  );
  scheduleTabsPersist(state.activeWorkspacePath, nextTabs, state.activeTabId);
  return { tabs: nextTabs };
}

const initialTabId = "initial-tab";

export const useAppStore = create<AppStoreState>((set, get) => ({
  initialized: false,
  theme: "dark",
  activeWorkspacePath: null,
  workspaceSnapshot: null,
  recentWorkspaces: [],
  sidebarTab: "collection",

  gitStatus: null,
  gitSyncing: false,
  lastGitResult: null,
  gitPopoverOpen: false,
  commandPaletteOpen: false,

  environmentBundle: EMPTY_ENV_BUNDLE,
  envModalOpen: false,
  envModalTab: "environments",

  importModalOpen: false,
  exportModalOpen: false,
  exportInitialKind: "md-request",
  selectedExampleByTab: {},

  tabs: [{ id: initialTabId, relPath: null, savedSpec: null, spec: createDefaultRequestSpec() }],
  activeTabId: initialTabId,
  requestSubTabByTab: {},
  responseSubTabByTab: {},
  sendingByTab: {},
  responseByTab: {},
  errorByTab: {},
  history: [],
  sidebarOpen: true,
  splitDirection: "horizontal",

  hydrate: async () => {
    const [appState, history] = await Promise.all([getAppState(), listHistory()]);
    const initialTheme: AppTheme = appState.theme === "light" ? "light" : "dark";
    applyThemeClass(initialTheme);
    set({
      theme: initialTheme,
      recentWorkspaces: appState.recent_workspaces,
      history,
    });

    if (appState.active_workspace_path) {
      try {
        await get().switchWorkspace(appState.active_workspace_path);
        set({ initialized: true });
        return;
      } catch {
        // Fall back to Scratchpad if a previously open folder was moved or deleted externally.
      }
    }

    await get().switchWorkspace(null);
    set({ initialized: true });
  },

  switchWorkspace: async (workspacePath, options) => {
    const openFirstRequest = options?.openFirstRequest ?? true;
    await flushPendingSave();

    if (!workspacePath) {
      await setActiveWorkspace(null);
      const [scratchpad, envBundle] = await Promise.all([
        loadScratchpad(),
        getEnvironmentBundle(null),
      ]);
      const tabs: OpenTab[] =
        scratchpad.tabs.length > 0
          ? scratchpad.tabs.map((t) => ({
              id: t.id,
              relPath: null,
              savedSpec: null,
              spec: t.spec,
            }))
          : [makeFreshTab(false)];
      const activeTabId =
        scratchpad.active_tab_id && tabs.some((t) => t.id === scratchpad.active_tab_id)
          ? scratchpad.active_tab_id
          : tabs[0].id;

      set({
        activeWorkspacePath: null,
        workspaceSnapshot: null,
        gitStatus: null,
        lastGitResult: null,
        gitPopoverOpen: false,
        environmentBundle: envBundle,
        tabs,
        activeTabId,
        sidebarTab: "history",
      });
      return;
    }

    const snapshot = await setActiveWorkspace(workspacePath);
    const [draftState, appState, envBundle, gitStatus] = await Promise.all([
      loadWorkspaceDrafts(workspacePath),
      getAppState(),
      getEnvironmentBundle(workspacePath),
      getWorkspaceGitStatus(workspacePath),
    ]);

    const diskByPath = new Map(
      (snapshot?.requests ?? []).map((r) => [r.rel_path, r.spec] as const),
    );

    const reconciledTabs: OpenTab[] = [];
    for (const draft of draftState.tabs) {
      if (draft.rel_path) {
        const saved = diskByPath.get(draft.rel_path);
        if (!saved) {
          continue;
        }
        reconciledTabs.push({
          id: draft.id,
          relPath: draft.rel_path,
          savedSpec: structuredClone(saved),
          spec: draft.draft_spec,
        });
      } else {
        reconciledTabs.push({
          id: draft.id,
          relPath: null,
          savedSpec: null,
          spec: draft.draft_spec,
        });
      }
    }

    if (reconciledTabs.length === 0) {
      const firstEntry = openFirstRequest ? snapshot?.requests[0] : undefined;
      if (firstEntry) {
        reconciledTabs.push({
          id: crypto.randomUUID(),
          relPath: firstEntry.rel_path,
          savedSpec: structuredClone(firstEntry.spec),
          spec: structuredClone(firstEntry.spec),
        });
      } else {
        reconciledTabs.push(makeFreshTab(true));
      }
    }

    const activeTabId =
      draftState.active_tab_id &&
      reconciledTabs.some((t) => t.id === draftState.active_tab_id)
        ? draftState.active_tab_id
        : reconciledTabs[0].id;

    set({
      activeWorkspacePath: workspacePath,
      workspaceSnapshot: snapshot,
      gitStatus,
      lastGitResult: null,
      gitPopoverOpen: false,
      environmentBundle: envBundle,
      recentWorkspaces: appState.recent_workspaces,
      tabs: reconciledTabs,
      activeTabId,
      sidebarTab: "collection",
    });
    scheduleTabsPersist(workspacePath, reconciledTabs, activeTabId);
  },

  removeWorkspaceAction: async (workspacePath) => {
    const wasActive = get().activeWorkspacePath === workspacePath;
    if (wasActive) {
      await flushPendingSave();
    }
    const updatedState = await removeWorkspace(workspacePath);
    if (wasActive) {
      await get().switchWorkspace(null);
      set({ recentWorkspaces: updatedState.recent_workspaces });
    } else {
      set({ recentWorkspaces: updatedState.recent_workspaces });
    }
  },

  openTeamFolderDialog: async () => {
    const dir = await pickWorkspaceDirectory();
    if (dir) {
      await get().switchWorkspace(dir);
    }
  },

  reloadActiveWorkspace: async () => {
    const { activeWorkspacePath, tabs, activeTabId } = get();
    if (!activeWorkspacePath) {
      return;
    }

    const [snapshot, envBundle, gitStatus] = await Promise.all([
      reloadWorkspace(activeWorkspacePath),
      getEnvironmentBundle(activeWorkspacePath),
      getWorkspaceGitStatus(activeWorkspacePath),
    ]);
    const diskByPath = new Map(
      snapshot.requests.map((r) => [r.rel_path, r.spec] as const),
    );

    const nextTabs = tabs.map((tab) => {
      if (!tab.relPath) {
        return tab;
      }
      const diskSpec = diskByPath.get(tab.relPath);
      if (!diskSpec) {
        return { ...tab, relPath: null, savedSpec: null };
      }
      const wasClean =
        tab.savedSpec !== null && areRequestSpecsEqual(tab.spec, tab.savedSpec);
      return {
        ...tab,
        savedSpec: structuredClone(diskSpec),
        spec: wasClean ? structuredClone(diskSpec) : tab.spec,
      };
    });

    set({
      workspaceSnapshot: snapshot,
      environmentBundle: envBundle,
      gitStatus,
      tabs: nextTabs,
    });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, activeTabId);
  },

  setSidebarTab: (sidebarTab) => set({ sidebarTab }),

  openEnvModal: (initialTab = "environments") =>
    set({ envModalOpen: true, envModalTab: initialTab }),

  closeEnvModal: () => set({ envModalOpen: false }),

  selectEnvironmentAction: async (envName) => {
    const { activeWorkspacePath } = get();
    const bundle = await setActiveEnvironment(activeWorkspacePath, envName);
    set({ environmentBundle: bundle });
  },

  saveEnvironmentAction: async (previousName, env, selectAfterSave) => {
    const { activeWorkspacePath } = get();
    const bundle = await saveEnvironment(
      activeWorkspacePath,
      previousName,
      env,
      selectAfterSave,
    );
    set({ environmentBundle: bundle });
  },

  deleteEnvironmentAction: async (name) => {
    const { activeWorkspacePath } = get();
    const bundle = await deleteEnvironment(activeWorkspacePath, name);
    set({ environmentBundle: bundle });
  },

  loadSecretsAction: async (envName) => {
    const { activeWorkspacePath } = get();
    return loadDotenvSecrets(activeWorkspacePath, envName);
  },

  saveSecretsAction: async (envName, variablesMap) => {
    const { activeWorkspacePath } = get();
    const bundle = await saveDotenvSecrets(
      activeWorkspacePath,
      envName,
      variablesMap,
    );
    set({ environmentBundle: bundle });
  },

  importEnvironmentsAction: async (environments) => {
    const { activeWorkspacePath } = get();
    const envBundle = await importEnvironments(activeWorkspacePath, environments);
    if (activeWorkspacePath) {
      const [snapshot, gitStatus] = await Promise.all([
        reloadWorkspace(activeWorkspacePath),
        getWorkspaceGitStatus(activeWorkspacePath),
      ]);
      set({
        environmentBundle: envBundle,
        workspaceSnapshot: snapshot,
        gitStatus,
      });
    } else {
      set({ environmentBundle: envBundle });
    }
  },

  newTab: (initialSpec) => {
    const { activeWorkspacePath, tabs } = get();
    const nextTab = makeFreshTab(Boolean(activeWorkspacePath), initialSpec);
    const nextTabs = [...tabs, nextTab];
    set({ tabs: nextTabs, activeTabId: nextTab.id });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, nextTab.id);
  },

  closeTab: (tabId) => {
    const { tabs, activeTabId, activeWorkspacePath } = get();
    if (tabs.length <= 1) {
      const fresh = makeFreshTab(Boolean(activeWorkspacePath));
      const freshTabs = [fresh];
      set({
        tabs: freshTabs,
        activeTabId: fresh.id,
        responseByTab: {},
        errorByTab: {},
      });
      scheduleTabsPersist(activeWorkspacePath, freshTabs, fresh.id);
      return;
    }

    const idx = tabs.findIndex((t) => t.id === tabId);
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    const nextActiveId =
      activeTabId === tabId
        ? nextTabs[Math.min(idx, nextTabs.length - 1)].id
        : activeTabId;

    set({ tabs: nextTabs, activeTabId: nextActiveId });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, nextActiveId);
  },

  closeOtherTabs: (keepTabId) => {
    const { tabs, activeWorkspacePath, responseByTab, errorByTab } = get();
    const kept = tabs.find((t) => t.id === keepTabId);
    if (!kept) {
      return;
    }
    const nextTabs = [kept];
    set({
      tabs: nextTabs,
      activeTabId: kept.id,
      responseByTab: responseByTab[kept.id]
        ? { [kept.id]: responseByTab[kept.id] }
        : {},
      errorByTab: errorByTab[kept.id] ? { [kept.id]: errorByTab[kept.id] } : {},
    });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, kept.id);
  },

  closeAllTabs: () => {
    const { activeWorkspacePath } = get();
    const fresh = makeFreshTab(Boolean(activeWorkspacePath));
    const freshTabs = [fresh];
    set({
      tabs: freshTabs,
      activeTabId: fresh.id,
      responseByTab: {},
      errorByTab: {},
    });
    scheduleTabsPersist(activeWorkspacePath, freshTabs, fresh.id);
  },

  selectTab: (tabId) => {
    const { tabs, activeWorkspacePath } = get();
    if (!tabs.some((t) => t.id === tabId)) {
      return;
    }
    set({ activeTabId: tabId });
    scheduleTabsPersist(activeWorkspacePath, tabs, tabId);
  },

  renameTab: async (tabId, name) => {
    const trimmed = name.trim() || "Untitled Request";
    const { tabs, activeWorkspacePath, activeTabId } = get();
    const target = tabs.find((t) => t.id === tabId);
    if (!target) {
      return;
    }

    const nextTabs = tabs.map((tab) =>
      tab.id === tabId ? { ...tab, spec: { ...tab.spec, name: trimmed } } : tab,
    );
    set({ tabs: nextTabs });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, activeTabId);
  },

  openWorkspaceRequest: (relPath) => {
    const { tabs, workspaceSnapshot, activeWorkspacePath, responseByTab } = get();
    const existing = tabs.find((t) => t.relPath === relPath);
    if (existing) {
      set({ activeTabId: existing.id });
      scheduleTabsPersist(activeWorkspacePath, tabs, existing.id);
      return;
    }

    const entry = workspaceSnapshot?.requests.find((r) => r.rel_path === relPath);
    if (!entry) {
      return;
    }

    const created: OpenTab = {
      id: crypto.randomUUID(),
      relPath: entry.rel_path,
      savedSpec: structuredClone(entry.spec),
      spec: structuredClone(entry.spec),
    };
    const replaceSinglePlaceholder =
      tabs.length === 1 &&
      isUntouchedBlankTab(tabs[0], Boolean(responseByTab[tabs[0].id]));
    const nextTabs = replaceSinglePlaceholder ? [created] : [...tabs, created];
    set({ tabs: nextTabs, activeTabId: created.id });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, created.id);
  },

  saveActiveTab: async (targetFolderRelPath = "") => {
    const { activeWorkspacePath, tabs, activeTabId } = get();
    if (!activeWorkspacePath) {
      return;
    }
    const activeTab = tabs.find((t) => t.id === activeTabId);
    if (!activeTab) {
      return;
    }

    let finalRelPath = activeTab.relPath;
    if (!finalRelPath) {
      const created = await createWorkspaceRequest(
        activeWorkspacePath,
        targetFolderRelPath,
        activeTab.spec.name,
        activeTab.spec.method,
      );
      finalRelPath = created.rel_path;
    }

    await saveWorkspaceRequest(activeWorkspacePath, finalRelPath, activeTab.spec);
    const [snapshot, gitStatus] = await Promise.all([
      reloadWorkspace(activeWorkspacePath),
      getWorkspaceGitStatus(activeWorkspacePath),
    ]);

    const savedClone = structuredClone(activeTab.spec);
    const nextTabs = get().tabs.map((t) =>
      t.id === activeTabId
        ? { ...t, relPath: finalRelPath, savedSpec: savedClone, spec: savedClone }
        : t,
    );

    set({
      workspaceSnapshot: snapshot,
      gitStatus,
      tabs: nextTabs,
    });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, activeTabId);
  },

  revertActiveTab: () => {
    const { tabs, activeTabId, activeWorkspacePath } = get();
    const activeTab = tabs.find((t) => t.id === activeTabId);
    if (!activeTab?.savedSpec) {
      return;
    }
    const nextTabs = tabs.map((t) =>
      t.id === activeTabId ? { ...t, spec: structuredClone(activeTab.savedSpec!) } : t,
    );
    set({ tabs: nextTabs });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, activeTabId);
  },

  createFolderAction: async (parentRelPath, name) => {
    const { activeWorkspacePath } = get();
    if (!activeWorkspacePath) return;
    await createWorkspaceFolder(activeWorkspacePath, parentRelPath, name);
    await get().reloadActiveWorkspace();
  },

  renameFolderAction: async (folderRelPath, newName) => {
    const { activeWorkspacePath, tabs, activeTabId } = get();
    if (!activeWorkspacePath) return;
    const newRelPath = await renameWorkspaceFolder(
      activeWorkspacePath,
      folderRelPath,
      newName,
    );
    const oldPrefix = `${folderRelPath}/`;
    const nextTabs = tabs.map((t) => {
      if (t.relPath && t.relPath.startsWith(oldPrefix)) {
        return {
          ...t,
          relPath: `${newRelPath}/${t.relPath.slice(oldPrefix.length)}`,
        };
      }
      return t;
    });
    set({ tabs: nextTabs });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, activeTabId);
    await get().reloadActiveWorkspace();
  },

  deleteFolderAction: async (folderRelPath) => {
    const { activeWorkspacePath, tabs, activeTabId } = get();
    if (!activeWorkspacePath) return;
    await deleteWorkspaceFolder(activeWorkspacePath, folderRelPath);
    const prefix = `${folderRelPath}/`;
    const remaining = tabs.filter((t) => !t.relPath || !t.relPath.startsWith(prefix));
    const nextTabs = remaining.length > 0 ? remaining : [makeFreshTab(true)];
    const nextActive = nextTabs.some((t) => t.id === activeTabId)
      ? activeTabId
      : nextTabs[0].id;
    set({ tabs: nextTabs, activeTabId: nextActive });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, nextActive);
    await get().reloadActiveWorkspace();
  },

  createRequestAction: async (folderRelPath, name, method = "GET") => {
    const { activeWorkspacePath } = get();
    if (!activeWorkspacePath) return;
    const created = await createWorkspaceRequest(
      activeWorkspacePath,
      folderRelPath,
      name,
      method,
    );
    const snapshot = await reloadWorkspace(activeWorkspacePath);
    const newOpenTab: OpenTab = {
      id: crypto.randomUUID(),
      relPath: created.rel_path,
      savedSpec: structuredClone(created.spec),
      spec: structuredClone(created.spec),
    };
    const nextTabs = [...get().tabs, newOpenTab];
    set({
      workspaceSnapshot: snapshot,
      tabs: nextTabs,
      activeTabId: newOpenTab.id,
    });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, newOpenTab.id);
  },

  renameRequestAction: async (relPath, newName) => {
    const { activeWorkspacePath, tabs, activeTabId } = get();
    if (!activeWorkspacePath) return;
    const updated = await renameWorkspaceRequest(activeWorkspacePath, relPath, newName);
    const nextTabs = tabs.map((t) =>
      t.relPath === relPath
        ? {
            ...t,
            relPath: updated.rel_path,
            savedSpec: structuredClone(updated.spec),
            spec: { ...t.spec, name: updated.spec.name },
          }
        : t,
    );
    set({ tabs: nextTabs });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, activeTabId);
    await get().reloadActiveWorkspace();
  },

  deleteRequestAction: async (relPath) => {
    const { activeWorkspacePath, tabs, activeTabId } = get();
    if (!activeWorkspacePath) return;
    await deleteWorkspaceRequest(activeWorkspacePath, relPath);
    const remaining = tabs.filter((t) => t.relPath !== relPath);
    const nextTabs = remaining.length > 0 ? remaining : [makeFreshTab(true)];
    const nextActive = nextTabs.some((t) => t.id === activeTabId)
      ? activeTabId
      : nextTabs[0].id;
    set({ tabs: nextTabs, activeTabId: nextActive });
    scheduleTabsPersist(activeWorkspacePath, nextTabs, nextActive);
    await get().reloadActiveWorkspace();
  },

  saveCollectionMetaAction: async (meta) => {
    const { activeWorkspacePath } = get();
    if (!activeWorkspacePath) return;
    const [snapshot, appState] = await Promise.all([
      saveCollectionMetadata(activeWorkspacePath, meta),
      getAppState(),
    ]);
    set({
      workspaceSnapshot: snapshot,
      recentWorkspaces: appState.recent_workspaces,
    });
  },

  saveFolderMetaAction: async (folderRelPath, meta) => {
    const { activeWorkspacePath } = get();
    if (!activeWorkspacePath) return;
    const snapshot = await saveFolderMetadata(activeWorkspacePath, folderRelPath, meta);
    set({ workspaceSnapshot: snapshot });
  },

  setRequestSubTab: (tabId, subTab) =>
    set((s) => ({
      requestSubTabByTab: { ...s.requestSubTabByTab, [tabId]: subTab },
    })),

  setResponseSubTab: (tabId, subTab) =>
    set((s) => ({
      responseSubTabByTab: { ...s.responseSubTabByTab, [tabId]: subTab },
    })),

  setSelectedExample: (tabId, selection) =>
    set((s) => ({
      selectedExampleByTab: { ...s.selectedExampleByTab, [tabId]: selection },
    })),

  openImportModal: () => set({ importModalOpen: true, exportModalOpen: false }),
  closeImportModal: () => set({ importModalOpen: false }),

  openExportModal: (initialKind = "md-request") =>
    set({ exportModalOpen: true, importModalOpen: false, exportInitialKind: initialKind }),
  closeExportModal: () => set({ exportModalOpen: false }),

  toggleTheme: async () => {
    const next: AppTheme = get().theme === "dark" ? "light" : "dark";
    applyThemeClass(next);
    set({ theme: next });
    await setAppTheme(next);
  },

  setGitPopoverOpen: (open) => set({ gitPopoverOpen: open }),

  refreshGitStatus: async () => {
    const { activeWorkspacePath } = get();
    if (!activeWorkspacePath) {
      set({ gitStatus: null });
      return;
    }
    const gitStatus = await getWorkspaceGitStatus(activeWorkspacePath);
    set({ gitStatus });
  },

  initGitRepoAction: async () => {
    const { activeWorkspacePath } = get();
    if (!activeWorkspacePath) return;
    set({ gitSyncing: true });
    try {
      const res = await gitInitWorkspace(activeWorkspacePath);
      set({ lastGitResult: res, gitStatus: res.status });
    } finally {
      set({ gitSyncing: false });
    }
  },

  pullGitAction: async () => {
    const { activeWorkspacePath } = get();
    if (!activeWorkspacePath) return;
    set({ gitSyncing: true });
    try {
      const res = await gitPullWorkspace(activeWorkspacePath);
      set({ lastGitResult: res, gitStatus: res.status });
      await get().reloadActiveWorkspace();
    } catch (err) {
      set({
        lastGitResult: {
          ok: false,
          summary: err instanceof Error ? err.message : String(err),
          details: "",
          status: get().gitStatus ?? {
            is_repo: false,
            branch: "",
            dirty_files: [],
            ahead: 0,
            behind: 0,
            has_upstream: false,
          },
        },
      });
    } finally {
      set({ gitSyncing: false });
    }
  },

  commitAndPushGitAction: async (message, push) => {
    const { activeWorkspacePath } = get();
    if (!activeWorkspacePath) return;
    set({ gitSyncing: true });
    try {
      const res = await gitCommitAndPushWorkspace(activeWorkspacePath, message, push);
      set({ lastGitResult: res, gitStatus: res.status });
    } catch (err) {
      set({
        lastGitResult: {
          ok: false,
          summary: err instanceof Error ? err.message : String(err),
          details: "",
          status: get().gitStatus ?? {
            is_repo: false,
            branch: "",
            dirty_files: [],
            ahead: 0,
            behind: 0,
            has_upstream: false,
          },
        },
      });
    } finally {
      set({ gitSyncing: false });
    }
  },

  openCommandPalette: () => set({ commandPaletteOpen: true }),
  closeCommandPalette: () => set({ commandPaletteOpen: false }),
  toggleCommandPalette: () =>
    set((s) => ({ commandPaletteOpen: !s.commandPaletteOpen })),

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleSplitDirection: () =>
    set((s) => ({
      splitDirection: s.splitDirection === "horizontal" ? "vertical" : "horizontal",
    })),

  setMethod: (method) => set((s) => updateActiveTabSpec(s, (spec) => ({ ...spec, method }))),

  setUrlFromBar: (displayUrl) =>
    set((s) =>
      updateActiveTabSpec(s, (spec) => {
        const { baseUrl, queryParams } = parseDisplayUrl(displayUrl, spec.query_params);
        const pathParams = syncPathParams(baseUrl, spec.path_params);
        return {
          ...spec,
          url: baseUrl,
          query_params: queryParams,
          path_params: pathParams,
        };
      }),
    ),

  setDescription: (description) =>
    set((s) => updateActiveTabSpec(s, (spec) => ({ ...spec, description }))),

  setQueryParams: (items) =>
    set((s) => updateActiveTabSpec(s, (spec) => ({ ...spec, query_params: items }))),

  setPathParams: (items) =>
    set((s) => updateActiveTabSpec(s, (spec) => ({ ...spec, path_params: items }))),

  setHeaders: (items) =>
    set((s) => updateActiveTabSpec(s, (spec) => ({ ...spec, headers: items }))),

  setBody: (body) =>
    set((s) => updateActiveTabSpec(s, (spec) => ({ ...spec, body }))),

  setAuth: (auth) =>
    set((s) => updateActiveTabSpec(s, (spec) => ({ ...spec, auth }))),

  setSettings: (settings) =>
    set((s) => updateActiveTabSpec(s, (spec) => ({ ...spec, settings }))),

  applyImportedRequestToTab: (importedSpec) =>
    set((s) =>
      updateActiveTabSpec(s, () =>
        structuredClone({
          ...importedSpec,
          auth:
            s.activeWorkspacePath && importedSpec.auth.type === "none"
              ? { ...importedSpec.auth, type: "inherit" }
              : importedSpec.auth,
        }),
      ),
    ),

  createLocalCollectionAction: async (name) => {
    const cleanName = name.trim() || "New Collection";
    const created = await createLocalCollectionWorkspace({
      collection: {
        name: cleanName,
        description: "",
        auth: createDefaultAuthConfig("none"),
        headers: [],
        order: [],
      },
      folders: [],
      requests: [],
    });
    await get().switchWorkspace(created.root_path, { openFirstRequest: false });
    set({ sidebarOpen: true, sidebarTab: "collection" });
  },

  importCollectionAction: async (bundle, destination) => {
    const { activeWorkspacePath, workspaceSnapshot } = get();
    const effectiveDest: ImportDestinationOptions =
      destination ??
      (activeWorkspacePath && !workspaceSnapshot?.is_local_collection
        ? { kind: "current" }
        : { kind: "local" });

    // Create an isolated local collection workspace in app data instead of opening endpoints as tabs.
    if (
      effectiveDest.kind === "local" ||
      (effectiveDest.kind === "current" && !activeWorkspacePath)
    ) {
      const created = await createLocalCollectionWorkspace(bundle);
      await get().switchWorkspace(created.root_path, { openFirstRequest: false });
      set({ sidebarOpen: true, sidebarTab: "collection" });
      return;
    }

    const targetWorkspacePath =
      effectiveDest.kind === "custom"
        ? effectiveDest.folderPath.trim()
        : activeWorkspacePath!;
    const targetSubfolder = effectiveDest.targetSubfolder?.trim() ?? "";

    if (targetWorkspacePath === activeWorkspacePath) {
      const snapshot = await importCollectionIntoWorkspace(
        targetWorkspacePath,
        targetSubfolder,
        bundle,
      );
      const [appState, envBundle, gitStatus] = await Promise.all([
        getAppState(),
        getEnvironmentBundle(targetWorkspacePath),
        getWorkspaceGitStatus(targetWorkspacePath),
      ]);
      set({
        workspaceSnapshot: snapshot,
        environmentBundle: envBundle,
        gitStatus,
        recentWorkspaces: appState.recent_workspaces,
        sidebarOpen: true,
        sidebarTab: "collection",
      });
      return;
    }

    await importCollectionIntoWorkspace(targetWorkspacePath, targetSubfolder, bundle);
    await get().switchWorkspace(targetWorkspacePath, { openFirstRequest: false });
    set({ sidebarOpen: true, sidebarTab: "collection" });
  },

  saveLiveResponseAsExample: (exampleName) => {
    const { tabs, activeTabId, responseByTab } = get();
    const activeTab = tabs.find((t) => t.id === activeTabId);
    const liveResp = responseByTab[activeTabId];
    if (!activeTab || !liveResp) {
      return;
    }

    const cleanName =
      exampleName.trim() ||
      `${liveResp.status}${liveResp.status_text ? ` ${liveResp.status_text}` : ""}`;

    // Capture any active parameter/header/body overrides relative to `savedSpec` if backed by YAML.
    const baseSpec = activeTab.savedSpec;
    const diffQuery = baseSpec
      ? activeTab.spec.query_params.filter((q) => {
          if (!q.active || !q.key.trim()) return false;
          const prev = baseSpec.query_params.find(
            (p) => p.active && p.key.toLowerCase() === q.key.toLowerCase(),
          );
          return !prev || prev.value !== q.value;
        })
      : [];
    const diffHeaders = baseSpec
      ? activeTab.spec.headers.filter((h) => {
          if (!h.active || !h.key.trim()) return false;
          const prev = baseSpec.headers.find(
            (p) => p.active && p.key.toLowerCase() === h.key.toLowerCase(),
          );
          return !prev || prev.value !== h.value;
        })
      : [];
    const diffBody =
      baseSpec &&
      activeTab.spec.body.content &&
      activeTab.spec.body.content !== baseSpec.body.content
        ? activeTab.spec.body.content
        : "";

    const newIndex = activeTab.spec.examples.length;
    set((s) => ({
      ...updateActiveTabSpec(s, (spec) => ({
        ...spec,
        examples: [
          ...spec.examples,
          {
            name: cleanName,
            status: liveResp.status,
            status_text: liveResp.status_text,
            headers: structuredClone(liveResp.headers),
            body: liveResp.body,
            request_overrides: {
              query_params: structuredClone(diffQuery),
              headers: structuredClone(diffHeaders),
              body: diffBody,
            },
          },
        ],
      })),
      selectedExampleByTab: { ...s.selectedExampleByTab, [activeTabId]: newIndex },
    }));
  },

  renameSavedExample: (exampleIndex, name) => {
    const clean = name.trim();
    if (!clean) return;
    set((s) =>
      updateActiveTabSpec(s, (spec) => ({
        ...spec,
        examples: spec.examples.map((ex, i) =>
          i === exampleIndex ? { ...ex, name: clean } : ex,
        ),
      })),
    );
  },

  deleteSavedExample: (exampleIndex) => {
    const { activeTabId } = get();
    set((s) => ({
      ...updateActiveTabSpec(s, (spec) => ({
        ...spec,
        examples: spec.examples.filter((_, i) => i !== exampleIndex),
      })),
      selectedExampleByTab: { ...s.selectedExampleByTab, [activeTabId]: "live" },
    }));
  },

  applyExampleOverrides: (exampleIndex) => {
    const { tabs, activeTabId } = get();
    const activeTab = tabs.find((t) => t.id === activeTabId);
    const ex = activeTab?.spec.examples[exampleIndex];
    if (!activeTab || !ex) return;

    set((s) =>
      updateActiveTabSpec(s, (spec) => {
        const nextQuery = [...spec.query_params];
        for (const oq of ex.request_overrides.query_params) {
          const idx = nextQuery.findIndex(
            (q) => q.key.toLowerCase() === oq.key.toLowerCase(),
          );
          if (idx >= 0) nextQuery[idx] = { ...nextQuery[idx], value: oq.value, active: true };
          else nextQuery.push(structuredClone(oq));
        }

        const nextHeaders = [...spec.headers];
        for (const oh of ex.request_overrides.headers) {
          const idx = nextHeaders.findIndex(
            (h) => h.key.toLowerCase() === oh.key.toLowerCase(),
          );
          if (idx >= 0) nextHeaders[idx] = { ...nextHeaders[idx], value: oh.value, active: true };
          else nextHeaders.push(structuredClone(oh));
        }

        const nextBody = ex.request_overrides.body
          ? {
              ...spec.body,
              mode: spec.body.mode === "none" ? ("json" as const) : spec.body.mode,
              content: ex.request_overrides.body,
            }
          : spec.body;

        return {
          ...spec,
          query_params: nextQuery,
          headers: nextHeaders,
          body: nextBody,
        };
      }),
    );
  },

  sendActiveRequest: async () => {
    const {
      tabs,
      activeTabId,
      sendingByTab,
      activeWorkspacePath,
      environmentBundle,
    } = get();
    if (sendingByTab[activeTabId]) {
      return;
    }
    const activeTab = tabs.find((t) => t.id === activeTabId);
    if (!activeTab) {
      return;
    }

    set((s) => ({
      sendingByTab: { ...s.sendingByTab, [activeTabId]: true },
      errorByTab: { ...s.errorByTab, [activeTabId]: undefined },
    }));

    try {
      const entry = await sendHttpRequest({
        workspace_path: activeWorkspacePath ?? "scratchpad",
        parent_folder_path: parentFolderFromRelPath(activeTab.relPath),
        active_environment: environmentBundle.active_environment,
        request: activeTab.spec,
      });

      set((s) => ({
        sendingByTab: { ...s.sendingByTab, [activeTabId]: false },
        responseByTab: { ...s.responseByTab, [activeTabId]: entry.response },
        selectedExampleByTab: { ...s.selectedExampleByTab, [activeTabId]: "live" },
        history: [entry, ...s.history].slice(0, 100),
      }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set((s) => ({
        sendingByTab: { ...s.sendingByTab, [activeTabId]: false },
        errorByTab: { ...s.errorByTab, [activeTabId]: message },
      }));
    }
  },

  openHistoryEntry: (entry) => {
    const { activeWorkspacePath, tabs } = get();
    const id = crypto.randomUUID();
    const clonedSpec: RequestSpec = structuredClone(entry.request);
    const nextTabs: OpenTab[] = [
      ...tabs,
      { id, relPath: null, savedSpec: null, spec: clonedSpec },
    ];
    set((s) => ({
      tabs: nextTabs,
      activeTabId: id,
      responseByTab: { ...s.responseByTab, [id]: structuredClone(entry.response) },
      errorByTab: { ...s.errorByTab, [id]: undefined },
    }));
    scheduleTabsPersist(activeWorkspacePath, nextTabs, id);
  },

  removeHistoryItem: async (id) => {
    const updated = await deleteHistoryEntry(id);
    set({ history: updated });
  },

  clearAllHistory: async () => {
    await clearHistory();
    set({ history: [] });
  },
}));
