import { FileUp, Sparkles, Trash2 } from "lucide-react";
import { pickFileForUpload } from "../lib/ipc";
import {
  createEmptyMultipartField,
  type BodyMode,
  type MultipartField,
  type RequestBody,
} from "../types";
import { CodeEditor } from "./CodeEditor";
import { KeyValueTable } from "./KeyValueTable";

interface BodyEditorProps {
  body: RequestBody;
  onChange: (body: RequestBody) => void;
}

const BODY_MODES: { id: BodyMode; label: string }[] = [
  { id: "none", label: "None" },
  { id: "json", label: "JSON" },
  { id: "raw", label: "Raw Text" },
  { id: "urlencoded", label: "Form URL-Encoded" },
  { id: "multipart", label: "Multipart Form" },
];

function fileBasename(pathStr: string): string {
  const parts = pathStr.split(/[/\\]/);
  return parts[parts.length - 1] || pathStr;
}

export function BodyEditor({ body, onChange }: BodyEditorProps) {
  const isInvalidJson = (() => {
    if (body.mode !== "json" || !body.content.trim()) {
      return false;
    }
    try {
      JSON.parse(body.content);
      return false;
    } catch {
      return true;
    }
  })();

  const prettifyJson = () => {
    if (!body.content.trim()) {
      return;
    }
    try {
      const formatted = JSON.stringify(JSON.parse(body.content), null, 2);
      onChange({ ...body, content: formatted });
    } catch {
      // Keep user input untouched when invalid JSON cannot be parsed.
    }
  };

  const multipartRows: MultipartField[] = [
    ...body.multipart_fields,
    createEmptyMultipartField(),
  ];

  const updateMultipartRow = (idx: number, patch: Partial<MultipartField>) => {
    if (idx === body.multipart_fields.length) {
      const created: MultipartField = {
        ...createEmptyMultipartField(),
        ...patch,
        active: patch.active ?? true,
      };
      onChange({
        ...body,
        multipart_fields: [...body.multipart_fields, created],
      });
      return;
    }
    onChange({
      ...body,
      multipart_fields: body.multipart_fields.map((item, i) =>
        i === idx ? { ...item, ...patch } : item,
      ),
    });
  };

  const deleteMultipartRow = (idx: number) => {
    onChange({
      ...body,
      multipart_fields: body.multipart_fields.filter((_, i) => i !== idx),
    });
  };

  const chooseMultipartFile = async (idx: number) => {
    const selected = await pickFileForUpload();
    if (selected) {
      updateMultipartRow(idx, { field_type: "file", value: selected });
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {BODY_MODES.map((m) => {
            const active = body.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChange({ ...body, mode: m.id })}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {body.mode === "json" && (
          <div className="flex items-center gap-2">
            {isInvalidJson && (
              <span className="text-[11px] text-amber-400">Invalid JSON</span>
            )}
            <button
              type="button"
              onClick={prettifyJson}
              disabled={isInvalidJson || !body.content.trim()}
              className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 transition-colors hover:bg-zinc-800 disabled:opacity-40"
            >
              <Sparkles className="h-3 w-3 text-indigo-400" />
              <span>Prettify</span>
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {body.mode === "none" && (
          <div className="flex h-full items-center justify-center text-xs text-zinc-500">
            This request does not carry a body payload.
          </div>
        )}

        {body.mode === "json" && (
          <CodeEditor
            language="json"
            value={body.content}
            placeholder={'{\n  "key": "value"\n}'}
            onChange={(content) => onChange({ ...body, content })}
          />
        )}

        {body.mode === "raw" && (
          <CodeEditor
            language="text"
            value={body.content}
            placeholder="Raw request payload..."
            onChange={(content) => onChange({ ...body, content })}
          />
        )}

        {body.mode === "urlencoded" && (
          <div className="p-3">
            <KeyValueTable
              sectionTitle="URL-Encoded Form Fields"
              items={body.form_fields}
              onChange={(form_fields) => onChange({ ...body, form_fields })}
              keyPlaceholder="Field name"
              valuePlaceholder="Field value"
              allowBulkEdit
            />
          </div>
        )}

        {body.mode === "multipart" && (
          <div className="p-3">
            <div className="w-full border border-zinc-800/80 rounded-md overflow-hidden bg-zinc-900/30">
              <div className="grid grid-cols-[32px_1fr_80px_1.3fr_1fr_32px] items-center border-b border-zinc-800/80 bg-zinc-900/70 px-1 py-1.5 text-[11px] font-medium text-zinc-500">
                <span />
                <span className="px-2">Field</span>
                <span className="px-2 border-l border-zinc-800/80">Type</span>
                <span className="px-2 border-l border-zinc-800/80">Value / File</span>
                <span className="px-2 border-l border-zinc-800/80">Description</span>
                <span />
              </div>

              <div className="divide-y divide-zinc-800/60">
                {multipartRows.map((row, idx) => {
                  const isGhost = idx === body.multipart_fields.length;
                  return (
                    <div
                      key={idx}
                      className={`grid grid-cols-[32px_1fr_80px_1.3fr_1fr_32px] items-center px-1 text-xs hover:bg-zinc-900/50 ${
                        !row.active && !isGhost ? "opacity-50" : ""
                      }`}
                    >
                      <div className="flex items-center justify-center">
                        {!isGhost && (
                          <input
                            type="checkbox"
                            checked={row.active}
                            onChange={(e) =>
                              updateMultipartRow(idx, { active: e.target.checked })
                            }
                            className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-indigo-500 cursor-pointer"
                          />
                        )}
                      </div>

                      <input
                        type="text"
                        spellCheck={false}
                        placeholder={isGhost ? "Field name..." : "Field name"}
                        value={row.key}
                        onChange={(e) => updateMultipartRow(idx, { key: e.target.value })}
                        className="h-8 bg-transparent px-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                      />

                      <div className="border-l border-zinc-800/60 px-1.5">
                        <select
                          value={row.field_type}
                          onChange={(e) =>
                            updateMultipartRow(idx, {
                              field_type: e.target.value as "text" | "file",
                              value: "",
                            })
                          }
                          className="h-7 w-full bg-transparent text-xs text-zinc-300 focus:outline-none cursor-pointer"
                        >
                          <option value="text" className="bg-zinc-900">
                            Text
                          </option>
                          <option value="file" className="bg-zinc-900">
                            File
                          </option>
                        </select>
                      </div>

                      <div className="flex items-center gap-1.5 border-l border-zinc-800/60 px-2 py-1 min-w-0">
                        {row.field_type === "file" ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void chooseMultipartFile(idx)}
                              className="flex shrink-0 items-center gap-1 rounded border border-zinc-700/80 bg-zinc-800/80 px-2 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
                            >
                              <FileUp className="h-3 w-3" />
                              <span>Choose File</span>
                            </button>
                            <span
                              title={row.value || "No file chosen"}
                              className="truncate font-mono text-[11px] text-zinc-400"
                            >
                              {row.value ? fileBasename(row.value) : "No file selected"}
                            </span>
                          </>
                        ) : (
                          <input
                            type="text"
                            spellCheck={false}
                            placeholder={isGhost ? "Value..." : "Value"}
                            value={row.value}
                            onChange={(e) =>
                              updateMultipartRow(idx, { value: e.target.value })
                            }
                            className="h-6 w-full bg-transparent font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                          />
                        )}
                      </div>

                      <input
                        type="text"
                        placeholder={isGhost ? "Description..." : "Description"}
                        value={row.description}
                        onChange={(e) =>
                          updateMultipartRow(idx, { description: e.target.value })
                        }
                        className="h-8 min-w-0 border-l border-zinc-800/60 bg-transparent px-2 text-xs text-zinc-400 placeholder:text-zinc-600 focus:text-zinc-200 focus:outline-none"
                      />

                      <div className="flex items-center justify-center">
                        {!isGhost && (
                          <button
                            type="button"
                            onClick={() => deleteMultipartRow(idx)}
                            title="Delete Multipart Field"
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
          </div>
        )}
      </div>
    </div>
  );
}
