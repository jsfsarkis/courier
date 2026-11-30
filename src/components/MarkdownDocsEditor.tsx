import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeEditor } from "./CodeEditor";

interface MarkdownDocsEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function MarkdownDocsEditor({
  value,
  onChange,
  placeholder = "Document endpoint behavior, auth expectations, edge cases, and payload rules in Markdown...",
}: MarkdownDocsEditorProps) {
  const [mode, setMode] = useState<"write" | "preview" | "split">(
    value.trim() ? "preview" : "write",
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-3 py-1.5">
        <div className="flex items-center gap-1">
          {(["write", "preview", "split"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                mode === m
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-zinc-500">GitHub-Flavored Markdown</span>
      </div>

      <div
        className={`flex-1 min-h-0 ${
          mode === "split" ? "grid grid-cols-2 divide-x divide-zinc-800/80" : "flex flex-col"
        }`}
      >
        {(mode === "write" || mode === "split") && (
          <div className="h-full min-h-0 overflow-hidden">
            <CodeEditor
              language="markdown"
              value={value}
              placeholder={placeholder}
              onChange={onChange}
            />
          </div>
        )}

        {(mode === "preview" || mode === "split") && (
          <div className="h-full min-h-0 overflow-y-auto p-4 selectable-text">
            {value.trim() ? (
              <div className="markdown-body space-y-3 text-xs leading-relaxed text-zinc-200 [&_h1]:text-base [&_h1]:font-semibold [&_h1]:text-zinc-100 [&_h2]:text-sm [&_h2]:font-semibold [&_h2]:text-zinc-100 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:text-zinc-200 [&_code]:rounded [&_code]:bg-zinc-900 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[11px] [&_code]:text-indigo-300 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:border-zinc-800 [&_pre]:bg-zinc-900/80 [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-zinc-200 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:border-indigo-500/60 [&_blockquote]:pl-3 [&_blockquote]:text-zinc-400 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-zinc-800 [&_th]:bg-zinc-900/70 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_td]:border [&_td]:border-zinc-800/80 [&_td]:px-2.5 [&_td]:py-1.5 [&_a]:text-indigo-400 [&_a]:underline">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{value}</ReactMarkdown>
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                No documentation written yet. Switch to <strong>Write</strong> to add Markdown notes.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
