import { useState } from "react";
import { X } from "lucide-react";
import type { CollectionMeta } from "../types";
import { AuthEditor } from "./AuthEditor";
import { KeyValueTable } from "./KeyValueTable";
import { MarkdownDocsEditor } from "./MarkdownDocsEditor";

interface CollectionSettingsModalProps {
  title: string;
  subtitle: string;
  initialMeta: CollectionMeta;
  allowInheritAuth: boolean;
  onSave: (meta: CollectionMeta) => Promise<void>;
  onClose: () => void;
}

export function CollectionSettingsModal({
  title,
  subtitle,
  initialMeta,
  allowInheritAuth,
  onSave,
  onClose,
}: CollectionSettingsModalProps) {
  const [draft, setDraft] = useState<CollectionMeta>(() => structuredClone(initialMeta));
  const [tab, setTab] = useState<"auth" | "headers" | "docs">("auth");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave({
        ...draft,
        name: draft.name.trim() || initialMeta.name,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
            <p className="font-mono text-[11px] text-zinc-500">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-zinc-800/80 px-4 py-3">
          <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Display Name
          </label>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="mt-1.5 h-8 w-full rounded-md border border-zinc-800 bg-zinc-900/70 px-2.5 text-xs text-zinc-100 focus:border-indigo-500/70 focus:outline-none"
          />
        </div>

        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-zinc-800/80 px-3">
          <button
            type="button"
            onClick={() => setTab("auth")}
            className={`relative h-9 px-2.5 text-xs font-medium ${
              tab === "auth" ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Shared Auth
            {tab === "auth" && (
              <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab("headers")}
            className={`relative h-9 px-2.5 text-xs font-medium ${
              tab === "headers" ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Shared Headers ({draft.headers.filter((h) => h.active && h.key.trim()).length})
            {tab === "headers" && (
              <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab("docs")}
            className={`relative flex items-center gap-1.5 h-9 px-2.5 text-xs font-medium ${
              tab === "docs" ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span>Docs</span>
            {draft.description.trim().length > 0 && (
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
            )}
            {tab === "docs" && (
              <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
            )}
          </button>
        </div>

        <div className="flex-1 min-h-72 overflow-y-auto">
          {tab === "auth" && (
            <AuthEditor
              auth={draft.auth}
              allowInherit={allowInheritAuth}
              onChange={(auth) => setDraft({ ...draft, auth })}
            />
          )}
          {tab === "headers" && (
            <div className="space-y-2 p-4">
              <p className="text-[11px] text-zinc-500">
                Active headers here cascade automatically to every child folder and request unless overridden.
              </p>
              <KeyValueTable
                items={draft.headers}
                onChange={(headers) => setDraft({ ...draft, headers })}
                keyPlaceholder="Shared header"
                valuePlaceholder="Value"
              />
            </div>
          )}
          {tab === "docs" && (
            <div className="h-72">
              <MarkdownDocsEditor
                value={draft.description}
                onChange={(description) => setDraft({ ...draft, description })}
                placeholder="Shared collection/folder overview, base conventions, and auth instructions..."
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-2.5 bg-zinc-900/30">
          <button
            type="button"
            onClick={onClose}
            className="h-7 rounded border border-zinc-800 px-3 text-xs text-zinc-300 hover:bg-zinc-900"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="h-7 rounded bg-indigo-600 px-3.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save YAML"}
          </button>
        </div>
      </div>
    </div>
  );
}
