import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  createDefaultRequestSpec,
  type HistoryEntry,
  type ScratchpadState,
  type SendRequestInput,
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
  return invoke<HistoryEntry>("send_http_request", { input });
}

export async function loadScratchpad(): Promise<ScratchpadState> {
  if (!isTauriRuntime()) {
    const cached = localStorage.getItem(BROWSER_SCRATCHPAD_KEY);
    if (cached) {
      return JSON.parse(cached) as ScratchpadState;
    }
    const id = crypto.randomUUID();
    return {
      tabs: [{ id, spec: createDefaultRequestSpec() }],
      active_tab_id: id,
    };
  }
  return invoke<ScratchpadState>("load_scratchpad");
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
    return cached ? (JSON.parse(cached) as HistoryEntry[]) : [];
  }
  return invoke<HistoryEntry[]>("list_history");
}

export async function deleteHistoryEntry(id: string): Promise<HistoryEntry[]> {
  if (!isTauriRuntime()) {
    const next = (await listHistory()).filter((item) => item.id !== id);
    localStorage.setItem(BROWSER_HISTORY_KEY, JSON.stringify(next));
    return next;
  }
  return invoke<HistoryEntry[]>("delete_history_entry", { id });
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
