import { create } from "zustand";
import {
  clearHistory,
  deleteHistoryEntry,
  listHistory,
  loadScratchpad,
  saveScratchpad,
  sendHttpRequest,
} from "../lib/ipc";
import { parseDisplayUrl, syncPathParams } from "../lib/urlSync";
import {
  createDefaultRequestSpec,
  type AuthConfig,
  type HistoryEntry,
  type HttpMethod,
  type HttpResponseOutput,
  type KeyValueItem,
  type RequestBody,
  type RequestSettings,
  type RequestSpec,
  type RequestSubTab,
  type ResponseSubTab,
  type ScratchpadTab,
} from "../types";

export type SplitDirection = "horizontal" | "vertical";

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleScratchpadPersist(tabs: ScratchpadTab[], activeTabId: string) {
  if (saveTimer) {
    clearTimeout(saveTimer);
  }
  saveTimer = setTimeout(() => {
    void saveScratchpad({
      tabs,
      active_tab_id: activeTabId,
    });
  }, 250);
}

interface AppStoreState {
  initialized: boolean;
  tabs: ScratchpadTab[];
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
  newTab: (initialSpec?: Partial<RequestSpec>) => void;
  closeTab: (tabId: string) => void;
  selectTab: (tabId: string) => void;
  renameTab: (tabId: string, name: string) => void;

  setRequestSubTab: (tabId: string, subTab: RequestSubTab) => void;
  setResponseSubTab: (tabId: string, subTab: ResponseSubTab) => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  toggleSplitDirection: () => void;

  setMethod: (method: HttpMethod) => void;
  setUrlFromBar: (displayUrl: string) => void;
  setQueryParams: (items: KeyValueItem[]) => void;
  setPathParams: (items: KeyValueItem[]) => void;
  setHeaders: (items: KeyValueItem[]) => void;
  setBody: (body: RequestBody) => void;
  setAuth: (auth: AuthConfig) => void;
  setSettings: (settings: RequestSettings) => void;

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
  scheduleScratchpadPersist(nextTabs, state.activeTabId);
  return { tabs: nextTabs };
}

const initialTabId = "initial-tab";

export const useAppStore = create<AppStoreState>((set, get) => ({
  initialized: false,
  tabs: [{ id: initialTabId, spec: createDefaultRequestSpec() }],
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
    const [scratchpad, history] = await Promise.all([loadScratchpad(), listHistory()]);
    const tabs =
      scratchpad.tabs.length > 0
        ? scratchpad.tabs
        : [{ id: crypto.randomUUID(), spec: createDefaultRequestSpec() }];
    const activeTabId =
      scratchpad.active_tab_id && tabs.some((t) => t.id === scratchpad.active_tab_id)
        ? scratchpad.active_tab_id
        : tabs[0].id;

    set({
      initialized: true,
      tabs,
      activeTabId,
      history,
    });
  },

  newTab: (initialSpec) => {
    const id = crypto.randomUUID();
    const nextTab: ScratchpadTab = {
      id,
      spec: createDefaultRequestSpec(initialSpec),
    };
    const nextTabs = [...get().tabs, nextTab];
    set({ tabs: nextTabs, activeTabId: id });
    scheduleScratchpadPersist(nextTabs, id);
  },

  closeTab: (tabId) => {
    const { tabs, activeTabId } = get();
    if (tabs.length <= 1) {
      // Closing the last tab resets it to a fresh request rather than leaving zero tabs.
      const freshId = crypto.randomUUID();
      const freshTabs = [{ id: freshId, spec: createDefaultRequestSpec() }];
      set({
        tabs: freshTabs,
        activeTabId: freshId,
        responseByTab: {},
        errorByTab: {},
      });
      scheduleScratchpadPersist(freshTabs, freshId);
      return;
    }

    const idx = tabs.findIndex((t) => t.id === tabId);
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    const nextActiveId =
      activeTabId === tabId
        ? nextTabs[Math.min(idx, nextTabs.length - 1)].id
        : activeTabId;

    set({ tabs: nextTabs, activeTabId: nextActiveId });
    scheduleScratchpadPersist(nextTabs, nextActiveId);
  },

  selectTab: (tabId) => {
    const { tabs } = get();
    if (!tabs.some((t) => t.id === tabId)) {
      return;
    }
    set({ activeTabId: tabId });
    scheduleScratchpadPersist(tabs, tabId);
  },

  renameTab: (tabId, name) => {
    const trimmed = name.trim() || "Untitled Request";
    const nextTabs = get().tabs.map((tab) =>
      tab.id === tabId ? { ...tab, spec: { ...tab.spec, name: trimmed } } : tab,
    );
    set({ tabs: nextTabs });
    scheduleScratchpadPersist(nextTabs, get().activeTabId);
  },

  setRequestSubTab: (tabId, subTab) =>
    set((s) => ({
      requestSubTabByTab: { ...s.requestSubTabByTab, [tabId]: subTab },
    })),

  setResponseSubTab: (tabId, subTab) =>
    set((s) => ({
      responseSubTabByTab: { ...s.responseSubTabByTab, [tabId]: subTab },
    })),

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

  sendActiveRequest: async () => {
    const { tabs, activeTabId, sendingByTab } = get();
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
        workspace_path: "scratchpad",
        parent_folder_path: "",
        active_environment: null,
        request: activeTab.spec,
      });

      set((s) => ({
        sendingByTab: { ...s.sendingByTab, [activeTabId]: false },
        responseByTab: { ...s.responseByTab, [activeTabId]: entry.response },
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
    const id = crypto.randomUUID();
    const clonedSpec: RequestSpec = structuredClone(entry.request);
    const nextTabs = [...get().tabs, { id, spec: clonedSpec }];
    set((s) => ({
      tabs: nextTabs,
      activeTabId: id,
      responseByTab: { ...s.responseByTab, [id]: structuredClone(entry.response) },
      errorByTab: { ...s.errorByTab, [id]: undefined },
    }));
    scheduleScratchpadPersist(nextTabs, id);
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
