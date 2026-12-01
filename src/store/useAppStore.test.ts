import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePostmanJson } from "../lib/converters/postman";
import type { WorkspaceSnapshot } from "../types";

const ipcMocks = vi.hoisted(() => ({
  createLocalCollectionWorkspace: vi.fn(),
  importCollectionIntoWorkspace: vi.fn(),
  setActiveWorkspace: vi.fn(),
  loadWorkspaceDrafts: vi.fn(),
  saveWorkspaceDrafts: vi.fn(),
  saveScratchpad: vi.fn(),
  getAppState: vi.fn(),
  getEnvironmentBundle: vi.fn(),
  getWorkspaceGitStatus: vi.fn(),
}));

vi.mock("../lib/ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/ipc")>();
  return {
    ...actual,
    ...ipcMocks,
  };
});

import { useAppStore } from "./useAppStore";

describe("useAppStore collection import & tab management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ipcMocks.loadWorkspaceDrafts.mockResolvedValue({ tabs: [], active_tab_id: null });
    ipcMocks.saveWorkspaceDrafts.mockResolvedValue(undefined);
    ipcMocks.saveScratchpad.mockResolvedValue(undefined);
    ipcMocks.getEnvironmentBundle.mockResolvedValue({
      active_environment: null,
      environments: [],
      resolved_variables: {},
    });
    ipcMocks.getWorkspaceGitStatus.mockResolvedValue({
      is_repo: false,
      branch: "",
      dirty_files: [],
      ahead: 0,
      behind: 0,
      has_upstream: false,
    });
  });

  it("imports a Postman collection in Scratchpad into a local workspace without opening endpoint tabs", async () => {
    const postmanJson = JSON.stringify({
      info: {
        name: "Billing Service",
        schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
      },
      item: [
        { name: "List Invoices", request: { method: "GET", url: "https://api.example.com/invoices" } },
        { name: "Create Invoice", request: { method: "POST", url: "https://api.example.com/invoices" } },
        { name: "Void Invoice", request: { method: "DELETE", url: "https://api.example.com/invoices/1" } },
      ],
    });
    const bundle = parsePostmanJson(postmanJson);

    const fakeSnapshot: WorkspaceSnapshot = {
      root_path: "/mock/app-data/collections/billing-service",
      is_scratchpad: false,
      is_local_collection: true,
      collection: bundle.collection,
      folders: bundle.folders,
      requests: bundle.requests,
      environments: [],
      dotenv_variables: {},
    };

    ipcMocks.createLocalCollectionWorkspace.mockResolvedValue(fakeSnapshot);
    ipcMocks.setActiveWorkspace.mockResolvedValue(fakeSnapshot);
    ipcMocks.getAppState.mockResolvedValue({
      active_workspace_path: fakeSnapshot.root_path,
      active_environment: null,
      recent_workspaces: [
        {
          path: fakeSnapshot.root_path,
          name: "Billing Service",
          is_local_collection: true,
        },
      ],
    });

    await useAppStore.getState().importCollectionAction(bundle);

    const state = useAppStore.getState();
    expect(state.activeWorkspacePath).toBe(fakeSnapshot.root_path);
    expect(state.sidebarOpen).toBe(true);
    expect(state.sidebarTab).toBe("collection");
    expect(state.workspaceSnapshot?.requests).toHaveLength(3);

    // Zero imported endpoints are opened as tabs; only a single blank placeholder tab exists.
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].relPath).toBeNull();
    expect(state.tabs[0].spec.name).toBe("Untitled Request");

    // Clicking the first endpoint replaces the untouched placeholder tab cleanly.
    state.openWorkspaceRequest(bundle.requests[0].rel_path);
    expect(useAppStore.getState().tabs).toHaveLength(1);
    expect(useAppStore.getState().tabs[0].relPath).toBe(bundle.requests[0].rel_path);

    // Clicking a second endpoint opens a second tab.
    useAppStore.getState().openWorkspaceRequest(bundle.requests[1].rel_path);
    expect(useAppStore.getState().tabs).toHaveLength(2);
  });

  it("closes other tabs and all tabs cleanly", () => {
    const store = useAppStore.getState();
    store.closeAllTabs();
    store.newTab({ name: "Tab Two", url: "https://example.com/2" });
    store.newTab({ name: "Tab Three", url: "https://example.com/3" });

    expect(useAppStore.getState().tabs).toHaveLength(3);
    const keepId = useAppStore.getState().tabs[1].id;

    useAppStore.getState().closeOtherTabs(keepId);
    expect(useAppStore.getState().tabs).toHaveLength(1);
    expect(useAppStore.getState().tabs[0].spec.name).toBe("Tab Two");

    useAppStore.getState().closeAllTabs();
    expect(useAppStore.getState().tabs).toHaveLength(1);
    expect(useAppStore.getState().tabs[0].spec.name).toBe("Untitled Request");
  });
});
