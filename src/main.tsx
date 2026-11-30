import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "./styles.css";

interface ErrorBoundaryState {
  error: Error | null;
}

/** Catches any unexpected UI render error so the desktop window never fails silently. */
class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-zinc-950 p-6 text-zinc-200">
          <div className="max-w-xl rounded-lg border border-rose-500/40 bg-rose-950/20 p-4 space-y-2">
            <h1 className="text-sm font-semibold text-rose-400">
              Courier encountered an unexpected UI error
            </h1>
            <pre className="overflow-auto font-mono text-xs text-zinc-300 whitespace-pre-wrap selectable-text">
              {this.state.error.stack || this.state.error.message}
            </pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </React.StrictMode>,
);
