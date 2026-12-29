import { useSyncExternalStore } from "react";

// Keep inline and full-screen previews, and drafts edited while a command runs, in sync.
const changes = new EventTarget();

function subscribe(notify: () => void) {
  changes.addEventListener("change", notify);
  window.addEventListener("storage", notify);
  return () => {
    changes.removeEventListener("change", notify);
    window.removeEventListener("storage", notify);
  };
}

export function usePreference(key: string) {
  const value = useSyncExternalStore(subscribe, () => localStorage.getItem(key) ?? "");
  function write(next: string, onlyIfUnchanged = false) {
    if (onlyIfUnchanged && (localStorage.getItem(key) ?? "") !== value) return;
    if (next) localStorage.setItem(key, next);
    else localStorage.removeItem(key);
    changes.dispatchEvent(new Event("change"));
  }
  return [value, write] as const;
}
