import { useCallback, useState } from "react";
import { isAppLanguage, type AppLanguage } from "../lib/i18n";

export type ViewModeSetting = "flat" | "tree";

export type SvnDepth = "infinity" | "immediates" | "files" | "empty";

export type LayoutStyle = "mission" | "flat" | "modern";

export interface AppSettings {
  autoRefresh: boolean;
  refreshIntervalMs: number;
  defaultViewMode: ViewModeSetting;
  language: AppLanguage;
  svnDepth: SvnDepth;
  layoutStyle: LayoutStyle;
}

const SETTINGS_KEY = "gvmt-settings";
const LAYOUT_VERSION_KEY = "gvmt-layout-version";
const LAYOUT_VERSION = "2";

const VALID_DEPTHS: SvnDepth[] = ["infinity", "immediates", "files", "empty"];
const VALID_LAYOUTS: LayoutStyle[] = ["mission", "flat", "modern"];

function readStoredSettings(): AppSettings {
  const needsLayoutMigration = localStorage.getItem(LAYOUT_VERSION_KEY) !== LAYOUT_VERSION;
  let settings: AppSettings = {
    autoRefresh: true,
    refreshIntervalMs: 12000,
    defaultViewMode: "flat",
    language: "zh-CN",
    svnDepth: "infinity",
    layoutStyle: "mission",
  };

  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      settings = {
        autoRefresh: parsed.autoRefresh ?? true,
        refreshIntervalMs: parsed.refreshIntervalMs ?? 12000,
        defaultViewMode: parsed.defaultViewMode === "tree" ? "tree" : "flat",
        language: isAppLanguage(parsed.language) ? parsed.language : "zh-CN",
        svnDepth: VALID_DEPTHS.includes(parsed.svnDepth) ? parsed.svnDepth : "infinity",
        layoutStyle: VALID_LAYOUTS.includes(parsed.layoutStyle) ? parsed.layoutStyle : "mission",
      };
    }
  } catch {
    // ignore corrupt data
  }

  if (needsLayoutMigration) {
    // Never overwrite an explicitly saved layout during version upgrades.
    localStorage.setItem(LAYOUT_VERSION_KEY, LAYOUT_VERSION);
    writeSettings(settings);
  }

  return settings;
}

function writeSettings(settings: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function useSettings() {
  const [settings, setSettingsState] = useState<AppSettings>(readStoredSettings);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettingsState((current) => {
      const next = { ...current, ...patch };
      writeSettings(next);
      return next;
    });
  }, []);

  return { settings, updateSettings };
}
