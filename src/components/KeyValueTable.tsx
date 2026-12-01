import { AlertTriangle, Trash2 } from "lucide-react";
import { findUnresolvedInText, interpolateText } from "../lib/variables";
import {
  createEmptyKeyValueItem,
  type KeyValueItem,
  type ResolvedVariable,
} from "../types";

interface KeyValueTableProps {
  items: KeyValueItem[];
  onChange: (items: KeyValueItem[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  descriptionPlaceholder?: string;
  /** Locks key editing for URL-driven `:path` parameters while allowing value/description edits. */
  readOnlyKeys?: boolean;
  /** Shows the Phase 4 `Description` column (enabled by default on request/collection tables). */
  showDescriptions?: boolean;
  /** Optional active variable map to surface inline unresolved-variable indicators. */
  resolvedVariables?: Record<string, ResolvedVariable>;
}

export function KeyValueTable({
  items,
  onChange,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  descriptionPlaceholder = "Description",
  readOnlyKeys = false,
  showDescriptions = true,
  resolvedVariables,
}: KeyValueTableProps) {
  const rows: KeyValueItem[] = readOnlyKeys
    ? items
    : [...items, createEmptyKeyValueItem()];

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

  const gridCols = showDescriptions
    ? "grid-cols-[32px_1fr_1fr_1.1fr_32px]"
    : "grid-cols-[32px_1fr_1fr_32px]";

  return (
    <div className="w-full border border-zinc-800/90 rounded-md overflow-hidden bg-surface-panel/70">
      <div
        className={`grid ${gridCols} items-center border-b border-zinc-800/90 bg-surface-panel px-1 py-1.5 text-[11px] font-medium text-zinc-400`}
      >
        <span />
        <span className="px-2">Key</span>
        <span className="px-2 border-l border-zinc-800/80">Value</span>
        {showDescriptions && (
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
                <div className="px-2 py-1.5 font-mono text-xs text-indigo-300 truncate">
                  :{row.key}
                </div>
              ) : (
                <input
                  type="text"
                  spellCheck={false}
                  placeholder={isGhost ? `${keyPlaceholder}...` : keyPlaceholder}
                  value={row.key}
                  onChange={(e) => updateRow(idx, { key: e.target.value })}
                  className="h-7 min-w-0 bg-transparent px-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />
              )}

              <div className="flex items-center border-l border-zinc-800/60 min-w-0">
                <input
                  type="text"
                  spellCheck={false}
                  placeholder={isGhost ? `${valuePlaceholder}...` : valuePlaceholder}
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

              {showDescriptions && (
                <input
                  type="text"
                  placeholder={isGhost ? `${descriptionPlaceholder}...` : descriptionPlaceholder}
                  value={row.description}
                  onChange={(e) => updateRow(idx, { description: e.target.value })}
                  className="h-7 min-w-0 border-l border-zinc-800/60 bg-transparent px-2 text-xs text-zinc-400 placeholder:text-zinc-500 focus:text-zinc-200 focus:outline-none"
                />
              )}

              <div className="flex items-center justify-center">
                {!isGhost && !readOnlyKeys && (
                  <button
                    type="button"
                    onClick={() => deleteRow(idx)}
                    title="Delete Row"
                    className="rounded p-1 text-zinc-600 transition-colors hover:bg-zinc-800 hover:text-rose-400"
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
  );
}
