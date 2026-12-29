import { useEffect } from "react";

interface ShortcutDef {
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  action: () => void;
  enabled?: boolean;
  inEditor?: boolean;
}

export function useKeyboardShortcuts(shortcuts: ShortcutDef[]) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented) return;
      for (const s of shortcuts) {
        if (s.enabled === false) continue;
        if (event.key.toLowerCase() !== s.key.toLowerCase()) continue;
        if ((s.ctrl ?? false) !== (event.ctrlKey || event.metaKey)) continue;
        if ((s.shift ?? false) !== event.shiftKey || (s.alt ?? false) !== event.altKey) continue;
        // Dialogs and menus own keyboard focus. Never navigate under an open confirmation.
        if (document.querySelector('[role="dialog"], [role="menu"]')) {
          if (s.ctrl || s.alt || s.key === "F5") event.preventDefault();
          return;
        }

        // Don't trigger when typing in input/textarea
        const tag = (event.target as HTMLElement)?.tagName;
        if (!s.inEditor && (tag === "INPUT" || tag === "TEXTAREA")) continue;

        event.preventDefault();
        s.action();
        return;
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [shortcuts]);
}
