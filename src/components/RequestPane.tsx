import type { RefObject } from "react";
import { useAppStore } from "../store/useAppStore";
import type { RequestSubTab } from "../types";
import { AuthEditor } from "./AuthEditor";
import { BodyEditor } from "./BodyEditor";
import { KeyValueTable } from "./KeyValueTable";
import { SettingsEditor } from "./SettingsEditor";
import { UrlBar } from "./UrlBar";

interface RequestPaneProps {
  urlInputRef?: RefObject<HTMLInputElement | null>;
}

export function RequestPane({ urlInputRef }: RequestPaneProps) {
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const requestSubTabByTab = useAppStore((s) => s.requestSubTabByTab);
  const setRequestSubTab = useAppStore((s) => s.setRequestSubTab);
  const setQueryParams = useAppStore((s) => s.setQueryParams);
  const setPathParams = useAppStore((s) => s.setPathParams);
  const setHeaders = useAppStore((s) => s.setHeaders);
  const setBody = useAppStore((s) => s.setBody);
  const setAuth = useAppStore((s) => s.setAuth);
  const setSettings = useAppStore((s) => s.setSettings);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const { spec } = activeTab;
  const subTab: RequestSubTab = requestSubTabByTab[activeTab.id] ?? "params";

  const activeParamCount =
    spec.query_params.filter((p) => p.active && p.key.trim()).length +
    spec.path_params.filter((p) => p.active && p.key.trim()).length;
  const activeHeaderCount = spec.headers.filter((h) => h.active && h.key.trim()).length;
  const hasBody = spec.body.mode !== "none";
  const hasAuth = spec.auth.type !== "none" && spec.auth.type !== "inherit";

  const navItems: { id: RequestSubTab; label: string; count?: number; dot?: boolean }[] = [
    { id: "params", label: "Params", count: activeParamCount },
    { id: "headers", label: "Headers", count: activeHeaderCount },
    { id: "body", label: "Body", dot: hasBody },
    { id: "auth", label: "Auth", dot: hasAuth },
    { id: "settings", label: "Settings" },
  ];

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-zinc-950">
      <UrlBar urlInputRef={urlInputRef} />

      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-zinc-800/90 px-3">
        {navItems.map((item) => {
          const isCurrent = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setRequestSubTab(activeTab.id, item.id)}
              className={`relative flex h-9 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors ${
                isCurrent ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <span>{item.label}</span>
              {typeof item.count === "number" && item.count > 0 && (
                <span className="rounded-full bg-zinc-800 px-1.5 py-0.2 font-mono text-[10px] text-zinc-300">
                  {item.count}
                </span>
              )}
              {item.dot && (
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
              )}
              {isCurrent && (
                <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
              )}
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {subTab === "params" && (
          <div className="space-y-4 p-3">
            {spec.path_params.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 px-0.5">
                  Path Variables
                </div>
                <KeyValueTable
                  items={spec.path_params}
                  onChange={setPathParams}
                  valuePlaceholder="Path segment value"
                  readOnlyKeys
                />
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 px-0.5">
                Query Parameters
              </div>
              <KeyValueTable
                items={spec.query_params}
                onChange={setQueryParams}
                keyPlaceholder="Parameter"
                valuePlaceholder="Value"
              />
            </div>
          </div>
        )}

        {subTab === "headers" && (
          <div className="p-3">
            <KeyValueTable
              items={spec.headers}
              onChange={setHeaders}
              keyPlaceholder="Header"
              valuePlaceholder="Value"
            />
          </div>
        )}

        {subTab === "body" && <BodyEditor body={spec.body} onChange={setBody} />}

        {subTab === "auth" && <AuthEditor auth={spec.auth} onChange={setAuth} />}

        {subTab === "settings" && (
          <SettingsEditor settings={spec.settings} onChange={setSettings} />
        )}
      </div>
    </div>
  );
}
