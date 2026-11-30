import { useMemo } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";
import { useAppStore } from "../store/useAppStore";

interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: "json" | "markdown" | "text";
  readOnly?: boolean;
  placeholder?: string;
}

const darkSurfaceTheme = EditorView.theme(
  {
    "&": {
      backgroundColor: "transparent",
      color: "#e4e4e7",
    },
    ".cm-gutters": {
      backgroundColor: "rgba(24, 24, 27, 0.6)",
      color: "#52525b",
      borderRight: "1px solid rgba(39, 39, 42, 0.8)",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "rgba(39, 39, 42, 0.5)",
      color: "#a1a1aa",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(39, 39, 42, 0.35)",
    },
    ".cm-content": {
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      padding: "8px 0",
    },
  },
  { dark: true },
);

const lightSurfaceTheme = EditorView.theme(
  {
    "&": {
      backgroundColor: "transparent",
      color: "#18181b",
    },
    ".cm-gutters": {
      backgroundColor: "#f4f4f6",
      color: "#71717a",
      borderRight: "1px solid #e4e4e7",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "#e4e4e7",
      color: "#27272a",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(228, 228, 231, 0.45)",
    },
    ".cm-content": {
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      padding: "8px 0",
    },
  },
  { dark: false },
);

export function CodeEditor({
  value,
  onChange,
  language = "json",
  readOnly = false,
  placeholder,
}: CodeEditorProps) {
  const theme = useAppStore((s) => s.theme);

  const extensions = useMemo(() => {
    const base = [
      EditorView.lineWrapping,
      theme === "light" ? lightSurfaceTheme : darkSurfaceTheme,
    ];
    if (language === "json") {
      base.push(json());
    } else if (language === "markdown") {
      base.push(markdown());
    }
    return base;
  }, [language, theme]);

  return (
    <div className="h-full w-full overflow-hidden">
      <CodeMirror
        value={value}
        height="100%"
        theme={theme}
        readOnly={readOnly}
        editable={!readOnly}
        placeholder={placeholder}
        extensions={extensions}
        onChange={onChange}
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          highlightActiveLine: !readOnly,
          highlightActiveLineGutter: !readOnly,
          autocompletion: false,
        }}
      />
    </div>
  );
}
