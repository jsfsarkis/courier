import { useState } from "react";
import { AlertTriangle, Columns3, FileCode2, Table2, Trash2 } from "lucide-react";
import { parseKeyValueBulk, serializeKeyValueBulk } from "../lib/keyValueBulk";
import { findUnresolvedInText, interpolateText } from "../lib/variables";
import {
  createEmptyKeyValueItem,
  type KeyValueItem,
  type ResolvedVariable,
} from "../types";

interface KeyValueTableProps {
  items: KeyValueItem[];
  onChange: (items: KeyValueItem[]) => void;
  sectionTitle?: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  descriptionPlaceholder?: string;
  /** Locks key editing for URL-driven `:path` parameters while allowing value/description edits. */
  readOnlyKeys?: boolean;
  /** Shows the `Description` column (enabled by default on request/collection tables). */
  showDescriptions?: boolean;
  /** Enables toggling between row table mode and `key: value` bulk text mode. */
  allowBulkEdit?: boolean;
  /** Optional active variable map to surface inline unresolved-variable indicators. */
  resolvedVariables?: Record<string, ResolvedVariable>;
}

export function KeyValueTable({
  items,
  onChange,
  sectionTitle,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  descriptionPlaceholder = "Note",
  readOnlyKeys = false,
  showDescriptions = true,
  allowBulkEdit = false,
  resolvedVariables,
}: KeyValueTableProps) {
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkDraft, setBulkDraft] = useState("");
  const [descriptionsExpanded, setDescriptionsExpanded] = useState(showDescriptions);

  const effectiveDescriptions = showDescriptions && descriptionsExpanded;

  const rows: KeyValueItem[] = readOnlyKeys
    ? items
    : [...items, createEmptyKeyValueItem()];

  const nonEmptyItems = items.filter(
    (item) => item.key.trim().length > 0 || item.value.trim().length > 0,
  );
  const allActive =
    nonEmptyItems.length > 0 && nonEmptyItems.every((item) => item.active);

  const toggleAllRows = (checked: boolean) => {
    onChange(items.map((item) => ({ ...item, active: checked })));
  };

  const enterBulkMode = () => {
    setBulkDraft(serializeKeyValueBulk(items));
    setBulkMode(true);
  };

  const exitBulkMode = () => {
    onChange(parseKeyValueBulk(bulkDraft, items));
    setBulkMode(false);
  };

  const updateRow = (index: number, patch: Partial<KeyValueItem>) => {
    if (!readOnlyKeys && index === items.length) {
      const created: KeyValueItem = {
        ...createEmptyKeyValueItem(),
        ...patch,
        active: patch.active ?? true,
      };
      onChange([...items, created]);
      return;
    }

    const next = items.map((item, idx) =>
      idx === index ? { ...item, ...patch } : item,
    );
    onChange(next);
  };

  const deleteRow = (index: number) => {
    onChange(items.filter((_, idx) => idx !== index));
  };

  // Prioritize `Value` column width over optional `Description` notes in side-by-side splits.
  const gridCols = effectiveDescriptions
    ? "grid-cols-[28px_1fr_1.45fr_0.8fr_28px]"
    : "grid-cols-[28px_1fr_1.5fr_28px]";

  const showHeaderToolbar = Boolean(sectionTitle) || allowBulkEdit;

  return (
    <div className="space-y-1.5">
      {showHeaderToolbar && (
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            {sectionTitle ?? ""}
          </span>

          <div className="flex items-center gap-1">
            {showDescriptions && !bulkMode && (
              <button
                type="button"
                onClick={() => setDescriptionsExpanded((v) => !v)}
                title={
                  effectiveDescriptions
                    ? "Hide Description column to widen Key/Value"
                    : "Show Description column"
                }
                className={`flex h-5 items-center gap-1 rounded px-1.5 text-[10px] transition-colors ${
                  effectiveDescriptions
                    ? "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
                    : "bg-zinc-800/80 text-zinc-200"
                }`}
              >
                <Columns3 className="h-3 w-3" />
                <span>{effectiveDescriptions ? "Hide Notes" : "Show Notes"}</span>
              </button>
            )}

            {allowBulkEdit && !readOnlyKeys && (
              <button
                type="button"
                onClick={() => (bulkMode ? exitBulkMode() : enterBulkMode())}
                className={`flex h-5 items-center gap-1 rounded px-1.5 text-[10px] font-medium transition-colors ${
                  bulkMode
                    ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40"
                    : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
                }`}
              >
                {bulkMode ? (
                  <>
                    <Table2 className="h-3 w-3" />
                    <span>Table View</span>
                  </>
                ) : (
                  <>
                    <FileCode2 className="h-3 w-3" />
                    <span>Bulk Edit</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {bulkMode ? (
        <div className="rounded-md border border-zinc-800/90 bg-surface-panel/70 overflow-hidden">
          <div className="flex items-center justify-between border-b border-zinc-800/80 bg-surface-panel px-2.5 py-1 text-[10px] text-zinc-500">
            <span>
              One <code className="text-zinc-300">key: value</code> per line (prefix with{" "}
              <code className="text-zinc-300">#</code> to disable)
            </span>
          </div>
          <textarea
            spellCheck={false}
            rows={Math.max(5, items.length + 2)}
            placeholder={"page: 1\nlimit: 25\n# debug: true"}
            value={bulkDraft}
            onChange={(e) => {
              const next = e.target.value;
              setBulkDraft(next);
              onChange(parseKeyValueBulk(next, items));
            }}
            className="w-full resize-y bg-transparent p-2.5 font-mono text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
        </div>
      ) : (
        <div className="w-full border border-zinc-800/90 rounded-md overflow-hidden bg-surface-panel/70">
          <div
            className={`grid ${gridCols} items-center border-b border-zinc-800/90 bg-surface-panel px-1 py-1.5 text-[11px] font-medium text-zinc-400`}
          >
            <div className="flex items-center justify-center">
              {!readOnlyKeys && nonEmptyItems.length > 0 && (
                <input
                  type="checkbox"
                  title={allActive ? "Disable all rows" : "Enable all rows"}
                  checked={allActive}
                  onChange={(e) => toggleAllRows(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-indigo-500 cursor-pointer"
                />
              )}
            </div>
            <span className="px-2">Key</span>
            <span className="px-2 border-l border-zinc-800/80">Value</span>
            {effectiveDescriptions && (
              <span className="px-2 border-l border-zinc-800/80">Description</span>
            )}
            <span />
          </div>

          <div className="divide-y divide-zinc-800/60">
            {rows.map((row, idx) => {
              const isGhost = !readOnlyKeys && idx === items.length;
              const unresolvedInRow =
                !isGhost && row.active && resolvedVariables
                  ? [
                      ...findUnresolvedInText(row.key, resolvedVariables),
                      ...findUnresolvedInText(row.value, resolvedVariables),
                    ]
                  : [];
              const resolvedValueHint =
                !isGhost && resolvedVariables && row.value
                  ? interpolateText(row.value, resolvedVariables)
                  : undefined;

              return (
                <div
                  key={readOnlyKeys ? row.key : idx}
                  className={`grid ${gridCols} items-center px-1 text-xs transition-colors hover:bg-zinc-900/50 ${
                    !row.active && !isGhost ? "opacity-50" : ""
                  }`}
                >
                  <div className="flex items-center justify-center">
                    {!isGhost && (
                      <input
                        type="checkbox"
                        checked={row.active}
                        onChange={(e) => updateRow(idx, { active: e.target.checked })}
                        className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-indigo-500 cursor-pointer"
                      />
                    )}
                  </div>

                  {readOnlyKeys ? (
                    <div className="px-2 py-1.5 font-mono text-xs text-sky-300 truncate">
                      :{row.key}
                    </div>
                  ) : (
                    <input
                      type="text"
                      spellCheck={false}
                      placeholder={isGhost ? `Add ${keyPlaceholder.toLowerCase()}...` : ""}
                      value={row.key}
                      onChange={(e) => updateRow(idx, { key: e.target.value })}
                      className="h-7 min-w-0 bg-transparent px-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                  )}

                  <div className="flex items-center border-l border-zinc-800/60 min-w-0">
                    <input
                      type="text"
                      spellCheck={false}
                      placeholder={readOnlyKeys ? valuePlaceholder : ""}
                      value={row.value}
                      title={
                        resolvedValueHint && resolvedValueHint !== row.value
                          ? `Resolves to: ${resolvedValueHint}`
                          : undefined
                      }
                      onChange={(e) => updateRow(idx, { value: e.target.value })}
                      className="h-7 flex-1 min-w-0 bg-transparent px-2 font-mono text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
                    />
                    {unresolvedInRow.length > 0 && (
                      <span
                        title={`Unresolved variable: ${unresolvedInRow.join(", ")}`}
                        className="pr-1.5 text-amber-400 shrink-0"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </div>

                  {effectiveDescriptions && (
                    <input
                      type="text"
                      placeholder={isGhost ? "" : descriptionPlaceholder}
                      value={row.description}
                      onChange={(e) => updateRow(idx, { description: e.target.value })}
                      className="h-7 min-w-0 border-l border-zinc-800/60 bg-transparent px-2 text-xs text-zinc-400 placeholder:text-zinc-600 focus:text-zinc-200 focus:outline-none"
                    />
                  )}

                  <div className="flex items-center justify-center">
                    {!isGhost && !readOnlyKeys && (
                      <button
                        type="button"
                        onClick={() => deleteRow(idx)}
                        title="Delete Row"
                        className="rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
