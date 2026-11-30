import { useMemo } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";

interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: "json" | "markdown" | "text";
  readOnly?: boolean;
  placeholder?: string;
}

const courierEditorTheme = EditorView.theme(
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

export function CodeEditor({
  value,
  onChange,
  language = "json",
  readOnly = false,
  placeholder,
}: CodeEditorProps) {
  const extensions = useMemo(() => {
    const base = [EditorView.lineWrapping, courierEditorTheme];
    if (language === "json") {
      base.push(json());
    } else if (language === "markdown") {
      base.push(markdown());
    }
    return base;
  }, [language]);

  return (
    <div className="h-full w-full overflow-hidden">
      <CodeMirror
        value={value}
        height="100%"
        theme="dark"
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
