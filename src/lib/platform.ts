/** True on macOS builds running inside Tauri where traffic lights overlay the top-left header. */
export function isMacOverlayWindow(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const inTauri = "__TAURI_INTERNALS__" in window;
  return inTauri && /Mac/.test(navigator.platform);
}

export function isApplePlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
}
