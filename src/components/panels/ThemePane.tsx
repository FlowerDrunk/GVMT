import { useEffect, useRef, useState } from "react";
import type { LayoutStyle } from "../../hooks/useSettings";
import type { Translator } from "../../lib/i18n";
import {
  DEFAULT_CUSTOM_THEME_JSON,
  FOREST_THEME_JSON,
  useTheme,
  type FontPreference,
} from "../../lib/theme";
import { Button } from "../ui/button";
import { Modal, ModalHeading } from "../shared/Modal";
import { ThemedSelect } from "../shared/ThemedSelect";

interface ThemePaneProps {
  open: boolean;
  onClose: () => void;
  layoutStyle: LayoutStyle;
  onLayoutStyleChange: (style: LayoutStyle) => void;
  t: Translator;
}

/* ── saved themes persistence ── */

const SAVED_THEMES_KEY = "gvmt-saved-themes";

const FONT_OPTIONS: Array<{ value: FontPreference; label: string; sample?: string }> = [
  { value: "theme", label: "跟随主题" },
  { value: "system", label: "系统默认（Segoe UI）", sample: '"Segoe UI Variable", "Segoe UI", "Microsoft YaHei", sans-serif' },
  { value: "sans", label: "无衬线（思源黑体 / 苹方）", sample: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif' },
  { value: "serif", label: "衬线（宋体 / Noto Serif）", sample: '"Noto Serif SC", "Songti SC", "SimSun", serif' },
  { value: "kai", label: "楷体", sample: '"KaiTi", "Kaiti SC", "STKaiti", serif' },
  { value: "fangsong", label: "仿宋", sample: '"FangSong", "STFangsong", serif' },
  { value: "dengxian", label: "等线", sample: '"DengXian", "Microsoft YaHei", sans-serif' },
  { value: "youyuan", label: "幼圆", sample: '"YouYuan", "Yuanti SC", "Microsoft YaHei", sans-serif' },
  { value: "simhei", label: "黑体", sample: '"SimHei", "Heiti SC", "Microsoft YaHei", sans-serif' },
  { value: "lishu", label: "隶书", sample: '"LiSu", "STLiti", serif' },
  { value: "xingkai", label: "行楷", sample: '"STXingkai", "KaiTi", serif' },
  { value: "mono", label: "等宽（Cascadia / Consolas）", sample: '"Cascadia Code", "JetBrains Mono", Consolas, monospace' },
];

interface SavedTheme {
  name: string;
  json: string;
  color: string;
  bgColor: string;
}

function loadSavedThemes(): SavedTheme[] {
  try {
    const raw = localStorage.getItem(SAVED_THEMES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveSavedThemes(themes: SavedTheme[]) {
  localStorage.setItem(SAVED_THEMES_KEY, JSON.stringify(themes));
}

function extractPrimaryColor(json: string): string {
  try {
    const parsed = JSON.parse(json);
    return parsed?.token?.colorPrimary || parsed?.token?.buttonPrimaryBg || "#888";
  } catch {
    return "#888";
  }
}

function extractBgColor(json: string): string {
  try {
    const parsed = JSON.parse(json);
    return parsed?.token?.colorPrimaryBg || parsed?.token?.colorBgBase || "#eee";
  } catch {
    return "#eee";
  }
}

/* ── presets ── */

interface Preset {
  name: string;
  label: string;
  json: string;
  color: string;
  bgColor: string;
}

const THEME_PRESETS: Preset[] = [
  {
    name: "default",
    label: "默认",
    color: "#4f46e5",
    bgColor: "#faf7f2",
    json: DEFAULT_CUSTOM_THEME_JSON,
  },
  {
    name: "journal",
    label: "期刊",
    color: "#B8342E",
    bgColor: "#FCFAF8",
    json: JSON.stringify({
      algorithm: "light",
      token: {
        presetName: "journal",
        colorPrimary: "#B8342E",
        colorPrimaryHover: "#8B2A25",
        colorPrimaryActive: "#6E211D",
        colorPrimaryBg: "#F7ECE9",
        colorPrimaryBgHover: "#F0DFDB",
        colorPrimaryBorder: "#D9A39D",
        colorPrimaryBorderHover: "#C97F77",
        colorSuccess: "#4F7A4A",
        colorError: "#B8342E",
        colorErrorBg: "#F9E8E6",
        colorErrorBorder: "#E3B7B2",
        colorWarning: "#B7791F",
        colorTextBase: "#2B2420",
        colorTextSecondary: "#6B5F55",
        colorTextTertiary: "#8C8075",
        colorBgBase: "#FCFAF8",
        colorBgContainer: "#FFFDF9",
        colorBgElevated: "#FFFDF9",
        colorBgMuted: "#F4EEE5",
        colorBgSoft: "#F8F3EB",
        colorRail: "#F7F1E8",
        colorBgGlass: "#FFFDF9",
        colorBorder: "#E8E0D5",
        colorBorderSecondary: "#F0E9DF",
        borderRadius: 8,
        borderRadiusSM: 6,
        borderRadiusLG: 14,
        borderRadiusPill: 999,
        boxShadow: "0 1px 2px rgba(66, 50, 35, 0.06)",
        fontFamily: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
        fontFamilyDisplay:
          "'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', 'SimSun', Georgia, serif",
        fontFamilyCode: "'Cascadia Code', Consolas, monospace",
        buttonPrimaryBg: "#B8342E",
        buttonPrimaryHoverBg: "#8B2A25",
        buttonSecondaryBg: "#FCFAF8",
        buttonSecondaryColor: "#B8342E",
        buttonSecondaryBorderColor: "#D9A39D",
        buttonBorderRadius: 8,
      },
    }),
  },
  {
    name: "8bit",
    label: "8bit游戏像素",
    color: "#FF3D81",
    bgColor: "#080B14",
    json: JSON.stringify({
      algorithm: "dark",
      token: {
        presetName: "8bit",
        colorPrimary: "#FF3D81",
        colorPrimaryHover: "#FF6AA0",
        colorPrimaryActive: "#E02468",
        colorPrimaryBg: "#261226",
        colorPrimaryBgHover: "#35162F",
        colorPrimaryBorder: "#7A2B5A",
        colorPrimaryBorderHover: "#FF6AA0",
        colorSuccess: "#39FF88",
        colorError: "#FF4D6D",
        colorErrorBg: "#3A0A18",
        colorErrorBorder: "#7A1F36",
        colorWarning: "#FFD166",
        colorTextBase: "#EAF6FF",
        colorTextSecondary: "#9FB3C8",
        colorTextTertiary: "#6F8199",
        colorBgBase: "#080B14",
        colorBgContainer: "#0E1424",
        colorBgElevated: "#121A2C",
        colorBgMuted: "#141C30",
        colorBgSoft: "#101828",
        colorRail: "#050812",
        colorBgGlass: "#0E1424",
        colorBorder: "#2A3A5A",
        colorBorderSecondary: "#1D2942",
        borderRadius: 0,
        borderRadiusXS: 0,
        borderRadiusSM: 0,
        borderRadiusLG: 0,
        borderRadiusPill: 0,
        boxShadow: "2px 2px 0 rgba(0, 229, 255, 0.22)",
        fontFamily: "'Courier New', 'Lucida Console', monospace",
        fontFamilyDisplay: "'Courier New', 'Lucida Console', monospace",
        fontFamilyCode: "'Courier New', 'Lucida Console', monospace",
        buttonPrimaryBg: "#FF3D81",
        buttonPrimaryHoverBg: "#FF6AA0",
        buttonSecondaryBg: "#121A2C",
        buttonSecondaryColor: "#EAF6FF",
        buttonSecondaryBorderColor: "#2A3A5A",
        buttonBorderRadius: 0,
      },
    }),
  },
  {
    name: "candy",
    label: "糖果粉",
    color: "#ff6b9d",
    bgColor: "#fff0f5",
    json: JSON.stringify({ algorithm: "light", token: { colorPrimary: "#ff6b9d", colorPrimaryHover: "#f8578f", colorPrimaryActive: "#e84a82", colorPrimaryBg: "#fff0f5", colorPrimaryBgHover: "#ffe0ec", colorPrimaryBorder: "#ffb3cc", colorPrimaryBorderHover: "#ff8cb2", colorSuccess: "#51cf66", colorError: "#ff6b6b", colorErrorBg: "#fff0f0", colorErrorBorder: "#ffc9c9", colorTextBase: "#2d2d2d", colorBgBase: "#fcf7f0", colorBgContainer: "#ffffff", colorBorder: "#f0d5b8", colorBorderSecondary: "#f5e0cc", borderRadius: 8, borderRadiusSM: 6, borderRadiusLG: 12, buttonPrimaryBg: "#ff6b9d", buttonPrimaryHoverBg: "#f8578f", buttonSecondaryBg: "#fff0f5", buttonSecondaryColor: "#ff6b9d", buttonSecondaryBorderColor: "#ffb3cc", buttonBorderRadius: 8 } }),
  },
  {
    name: "forest",
    label: "森林绿",
    color: "#2b9348",
    bgColor: "#edf7f0",
    json: FOREST_THEME_JSON,
  },
  {
    name: "ocean",
    label: "深海蓝",
    color: "#0a58ca",
    bgColor: "#e8f0fe",
    json: JSON.stringify({ algorithm: "light", token: { colorPrimary: "#0a58ca", colorPrimaryHover: "#084298", colorPrimaryActive: "#063170", colorPrimaryBg: "#e8f0fe", colorPrimaryBgHover: "#d2e2fc", colorPrimaryBorder: "#9ac1f0", colorPrimaryBorderHover: "#6ba3e8", colorSuccess: "#0f973d", colorError: "#dc3545", colorErrorBg: "#fce4e8", colorErrorBorder: "#f3b7c0", colorTextBase: "#0a1e2f", colorBgBase: "#f0f4f8", colorBgContainer: "#ffffff", colorBorder: "#c8d8e8", colorBorderSecondary: "#dce6f0", borderRadius: 6, borderRadiusSM: 4, borderRadiusLG: 10, buttonPrimaryBg: "#0a58ca", buttonPrimaryHoverBg: "#084298", buttonSecondaryBg: "#e8f0fe", buttonSecondaryColor: "#0a58ca", buttonSecondaryBorderColor: "#9ac1f0", buttonBorderRadius: 6 } }),
  },
  {
    name: "sunset",
    label: "日落橙",
    color: "#e8590c",
    bgColor: "#fff4e6",
    json: JSON.stringify({ algorithm: "light", token: { colorPrimary: "#e8590c", colorPrimaryHover: "#d9480f", colorPrimaryActive: "#c73a0a", colorPrimaryBg: "#fff4e6", colorPrimaryBgHover: "#ffe8cc", colorPrimaryBorder: "#ffc078", colorPrimaryBorderHover: "#ffa94d", colorSuccess: "#2f9e44", colorError: "#e03131", colorErrorBg: "#ffe0e0", colorErrorBorder: "#ffb3b3", colorTextBase: "#2e1a0a", colorBgBase: "#fef9f2", colorBgContainer: "#ffffff", colorBorder: "#f0d5b8", colorBorderSecondary: "#f5e0cc", borderRadius: 8, borderRadiusSM: 6, borderRadiusLG: 12, buttonPrimaryBg: "#e8590c", buttonPrimaryHoverBg: "#d9480f", buttonSecondaryBg: "#fff4e6", buttonSecondaryColor: "#e8590c", buttonSecondaryBorderColor: "#ffc078", buttonBorderRadius: 8 } }),
  },
  {
    name: "eva",
    label: "EVA",
    color: "#8a2be2",
    bgColor: "#1a0a2e",
    json: JSON.stringify({ algorithm: "dark", token: { colorPrimary: "#8a2be2", colorPrimaryHover: "#9d4edd", colorPrimaryActive: "#7b2d8e", colorPrimaryBg: "#1a0a2e", colorPrimaryBgHover: "#2d1b4e", colorPrimaryBorder: "#6a1b9a", colorPrimaryBorderHover: "#8a2be2", colorSuccess: "#00e676", colorError: "#ff1744", colorErrorBg: "#2a0a0a", colorErrorBorder: "#5f0f0f", colorTextBase: "#e0e0e0", colorBgBase: "#0d0d0d", colorBgContainer: "#1a1a2e", colorBgElevated: "#16213e", colorBorder: "#2a2a4a", colorBorderSecondary: "#1f1f3a", borderRadius: 6, borderRadiusSM: 4, borderRadiusLG: 10, boxShadow: "0 2px 8px rgba(138, 43, 226, 0.3)", buttonPrimaryBg: "#8a2be2", buttonPrimaryHoverBg: "#9d4edd", buttonSecondaryBg: "#1a0a2e", buttonSecondaryColor: "#8a2be2", buttonSecondaryBorderColor: "#6a1b9a", buttonBorderRadius: 6 } }),
  },
  {
    name: "vscode",
    label: "VSCode",
    color: "#007acc",
    bgColor: "#1e1e1e",
    json: JSON.stringify({ algorithm: "dark", token: { colorPrimary: "#007acc", colorPrimaryHover: "#1a8ad4", colorPrimaryActive: "#0062a3", colorPrimaryBg: "#1e1e1e", colorPrimaryBgHover: "#252526", colorPrimaryBorder: "#007acc", colorPrimaryBorderHover: "#1a8ad4", colorSuccess: "#4ec9b0", colorError: "#f44747", colorErrorBg: "#2d0a0a", colorErrorBorder: "#5a1d1d", colorTextBase: "#cccccc", colorBgBase: "#252526", colorBgContainer: "#1e1e1e", colorBgElevated: "#2d2d2d", colorBorder: "#3c3c3c", colorBorderSecondary: "#333333", borderRadius: 4, borderRadiusSM: 3, borderRadiusLG: 6, boxShadow: "0 2px 8px rgba(0, 0, 0, 0.4)", buttonPrimaryBg: "#0e639c", buttonPrimaryHoverBg: "#1177bb", buttonSecondaryBg: "#3c3c3c", buttonSecondaryColor: "#cccccc", buttonSecondaryBorderColor: "#5a5a5a", buttonBorderRadius: 4 } }),
  },
  {
    name: "github",
    label: "GitHub",
    color: "#0969da",
    bgColor: "#f6f8fa",
    json: JSON.stringify({ algorithm: "light", token: { colorPrimary: "#0969da", colorPrimaryHover: "#0550ae", colorPrimaryActive: "#044289", colorPrimaryBg: "#ddf4ff", colorPrimaryBgHover: "#b6e3ff", colorPrimaryBorder: "#80ccff", colorPrimaryBorderHover: "#54aeff", colorSuccess: "#1a7f37", colorError: "#cf222e", colorErrorBg: "#ffebe9", colorErrorBorder: "#ffaba8", colorTextBase: "#1f2328", colorBgBase: "#f6f8fa", colorBgContainer: "#ffffff", colorBgElevated: "#ffffff", colorBorder: "#d0d7de", colorBorderSecondary: "#d8dee4", borderRadius: 6, borderRadiusSM: 4, borderRadiusLG: 8, boxShadow: "0 1px 3px rgba(31,35,40,0.12)", buttonPrimaryBg: "#1f883d", buttonPrimaryHoverBg: "#1a7f37", buttonSecondaryBg: "#f6f8fa", buttonSecondaryColor: "#24292f", buttonSecondaryBorderColor: "#d0d7de", buttonBorderRadius: 6 } }),
  },
  {
    name: "github-dark",
    label: "GitHub Dark",
    color: "#58a6ff",
    bgColor: "#0d1117",
    json: JSON.stringify({ algorithm: "dark", token: { colorPrimary: "#58a6ff", colorPrimaryHover: "#79c0ff", colorPrimaryActive: "#1f6feb", colorPrimaryBg: "#0d1117", colorPrimaryBgHover: "#161b22", colorPrimaryBorder: "#30363d", colorPrimaryBorderHover: "#58a6ff", colorSuccess: "#3fb950", colorError: "#f85149", colorErrorBg: "#290a0a", colorErrorBorder: "#581a1a", colorTextBase: "#c9d1d9", colorBgBase: "#0d1117", colorBgContainer: "#161b22", colorBgElevated: "#1c2128", colorBorder: "#30363d", colorBorderSecondary: "#21262d", borderRadius: 6, borderRadiusSM: 4, borderRadiusLG: 8, boxShadow: "0 1px 3px rgba(1,4,9,0.4)", buttonPrimaryBg: "#238636", buttonPrimaryHoverBg: "#2ea043", buttonSecondaryBg: "#21262d", buttonSecondaryColor: "#c9d1d9", buttonSecondaryBorderColor: "#30363d", buttonBorderRadius: 6 } }),
  },
  {
    name: "monokai",
    label: "Monokai",
    color: "#a6e22e",
    bgColor: "#272822",
    json: JSON.stringify({ algorithm: "dark", token: { colorPrimary: "#a6e22e", colorPrimaryHover: "#b6f040", colorPrimaryActive: "#8fca1a", colorPrimaryBg: "#272822", colorPrimaryBgHover: "#3e3d32", colorPrimaryBorder: "#4a4a3d", colorPrimaryBorderHover: "#a6e22e", colorSuccess: "#66d9ef", colorError: "#f92672", colorErrorBg: "#2a0a1a", colorErrorBorder: "#5a1535", colorTextBase: "#f8f8f2", colorBgBase: "#272822", colorBgContainer: "#1e1f1c", colorBgElevated: "#3e3d32", colorBorder: "#4a4a3d", colorBorderSecondary: "#3e3d32", borderRadius: 4, borderRadiusSM: 2, borderRadiusLG: 6, boxShadow: "0 2px 8px rgba(0,0,0,0.5)", buttonPrimaryBg: "#a6e22e", buttonPrimaryHoverBg: "#b6f040", buttonSecondaryBg: "#3e3d32", buttonSecondaryColor: "#f8f8f2", buttonSecondaryBorderColor: "#5a5a4a", buttonBorderRadius: 4 } }),
  },
  {
    name: "dracula",
    label: "Dracula",
    color: "#bd93f9",
    bgColor: "#282a36",
    json: JSON.stringify({ algorithm: "dark", token: { colorPrimary: "#bd93f9", colorPrimaryHover: "#caa9fa", colorPrimaryActive: "#a679f2", colorPrimaryBg: "#282a36", colorPrimaryBgHover: "#3a3c4a", colorPrimaryBorder: "#6272a4", colorPrimaryBorderHover: "#bd93f9", colorSuccess: "#50fa7b", colorError: "#ff5555", colorErrorBg: "#2a1010", colorErrorBorder: "#5a2020", colorTextBase: "#f8f8f2", colorBgBase: "#282a36", colorBgContainer: "#1e1f2b", colorBgElevated: "#343746", colorBorder: "#44475a", colorBorderSecondary: "#3a3c4e", borderRadius: 6, borderRadiusSM: 4, borderRadiusLG: 8, boxShadow: "0 2px 8px rgba(0,0,0,0.4)", buttonPrimaryBg: "#bd93f9", buttonPrimaryHoverBg: "#caa9fa", buttonSecondaryBg: "#343746", buttonSecondaryColor: "#f8f8f2", buttonSecondaryBorderColor: "#6272a4", buttonBorderRadius: 6 } }),
  },
  {
    name: "nord",
    label: "Nord",
    color: "#88c0d0",
    bgColor: "#2e3440",
    json: JSON.stringify({ algorithm: "dark", token: { colorPrimary: "#88c0d0", colorPrimaryHover: "#a3d6e5", colorPrimaryActive: "#6ca8b8", colorPrimaryBg: "#2e3440", colorPrimaryBgHover: "#3b4252", colorPrimaryBorder: "#4c566a", colorPrimaryBorderHover: "#88c0d0", colorSuccess: "#a3be8c", colorError: "#bf616a", colorErrorBg: "#2a1518", colorErrorBorder: "#5a2a30", colorTextBase: "#eceff4", colorBgBase: "#2e3440", colorBgContainer: "#242933", colorBgElevated: "#3b4252", colorBorder: "#4c566a", colorBorderSecondary: "#434c5e", borderRadius: 6, borderRadiusSM: 4, borderRadiusLG: 8, boxShadow: "0 2px 8px rgba(0,0,0,0.3)", buttonPrimaryBg: "#5e81ac", buttonPrimaryHoverBg: "#7ba0c4", buttonSecondaryBg: "#3b4252", buttonSecondaryColor: "#eceff4", buttonSecondaryBorderColor: "#4c566a", buttonBorderRadius: 6 } }),
  },
  {
    name: "solarized",
    label: "Solarized",
    color: "#268bd2",
    bgColor: "#002b36",
    json: JSON.stringify({ algorithm: "dark", token: { colorPrimary: "#268bd2", colorPrimaryHover: "#3a9ad9", colorPrimaryActive: "#1a7ab8", colorPrimaryBg: "#002b36", colorPrimaryBgHover: "#073642", colorPrimaryBorder: "#586e75", colorPrimaryBorderHover: "#268bd2", colorSuccess: "#859900", colorError: "#dc322f", colorErrorBg: "#1a0a0a", colorErrorBorder: "#4a1a18", colorTextBase: "#839496", colorBgBase: "#002b36", colorBgContainer: "#073642", colorBgElevated: "#094050", colorBorder: "#586e75", colorBorderSecondary: "#475b62", borderRadius: 4, borderRadiusSM: 2, borderRadiusLG: 6, boxShadow: "0 2px 6px rgba(0,0,0,0.4)", buttonPrimaryBg: "#268bd2", buttonPrimaryHoverBg: "#3a9ad9", buttonSecondaryBg: "#073642", buttonSecondaryColor: "#839496", buttonSecondaryBorderColor: "#586e75", buttonBorderRadius: 4 } }),
  },
];

/* ── helpers used by JSX ── */

function getTokenValue(json: string, key: string, fallback: string): string {
  try {
    const parsed = JSON.parse(json);
    const val = parsed?.token?.[key];
    return typeof val === "string" ? val : fallback;
  } catch {
    return fallback;
  }
}

function getNumericToken(json: string, key: string, fallback: number): number {
  try {
    const parsed = JSON.parse(json);
    const val = parsed?.token?.[key];
    return typeof val === "number" ? val : fallback;
  } catch {
    return fallback;
  }
}

function updateToken(json: string, key: string, value: string | number): string {
  try {
    const parsed = json.trim() ? JSON.parse(json) : {};
    if (!parsed.token) parsed.token = {};
    parsed.token[key] = value;
    return JSON.stringify(parsed, null, 2);
  } catch {
    return json;
  }
}

function LayoutIcon({ layout }: {layout: LayoutStyle}) {
  return (
    <svg className="layout-icon" viewBox="0 0 40 30" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="38" height="28" rx="3" stroke="currentColor" strokeWidth="1.4"/>
      <path d="M1 7H39M8 7V29" stroke="currentColor" strokeWidth="1.2"/>
      <path d="M4 4H9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
      {layout === "modern" ? <>
        <path d="M21 7V29M8 21H21" stroke="currentColor" />
        <path d="M11 11H18M11 15H16M25 12H35M25 16H32M25 20H34" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
        <rect x="10" y="23" width="9" height="4" rx="1" fill="currentColor" opacity=".5"/>
      </> : layout === "flat" ?
        <path d="M12 12H35M12 18H35M12 24H30" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/> :
        <>
          <rect x="11" y="10" width="11" height="7" rx="1" fill="currentColor" opacity=".5"/>
          <rect x="25" y="10" width="11" height="7" rx="1" fill="currentColor" opacity=".5"/>
          <path d="M12 21H35M12 25H27" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </>}
    </svg>
  );
}

/* ── component ── */

export function ThemeDialog({ open, onClose, layoutStyle, onLayoutStyleChange, t }: ThemePaneProps) {
  const { customThemeJson, customThemeError, font, setFont, setCustomThemeJson, resetCustomTheme, previewTheme } = useTheme();
  const selectedFontOption = FONT_OPTIONS.find((option) => option.value === font);

  // The initial "applied" JSON — user's last saved theme, or "" = no custom theme
  const [appliedJson, setAppliedJson] = useState(customThemeJson || "");
  // The working draft — tracks unsaved changes
  const [themeDraft, setThemeDraft] = useState(appliedJson);
  const themeDraftRef = useRef(themeDraft);
  themeDraftRef.current = themeDraft;
  const [themeDraftError, setThemeDraftError] = useState<string | null>(customThemeError);
  const [savedThemes, setSavedThemes] = useState<SavedTheme[]>(loadSavedThemes);
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [saveName, setSaveName] = useState("");

  // Has the draft diverged from what's applied?
  const hasUnsavedChanges = themeDraft !== appliedJson;

  const activePresetName = (() => {
    if (!appliedJson) return "default";
    try {
      return JSON.parse(appliedJson)?.token?.presetName ?? "";
    } catch {
      return "";
    }
  })();

  // Revert preview when dialog closes without applying
  useEffect(() => {
    if (!open) {
      previewTheme(appliedJson);
    }
  }, [open, appliedJson, previewTheme]);

  /** Persist to localStorage + apply to CSS */
  function applyJson(json: string) {
    const result = setCustomThemeJson(json);
    setAppliedJson(json);
    setThemeDraft(json);
    themeDraftRef.current = json;
    setThemeDraftError(result.ok ? null : result.error ?? "Invalid theme JSON.");
  }

  /** Preview changes in CSS without persisting */
  function previewJson(json: string) {
    setThemeDraft(json);
    themeDraftRef.current = json;
    setThemeDraftError(null);
    previewTheme(json);
  }

  function handleApply() {
    applyJson(themeDraft);
  }

  /** Reset draft back to the last-applied JSON (undo all unsaved changes) */
  function handleResetDraft() {
    setThemeDraft(appliedJson);
    themeDraftRef.current = appliedJson;
    setThemeDraftError(null);
    previewTheme(appliedJson);
  }

  /** Full reset: clear custom theme, revert to CSS :root defaults */
  function handleResetAll() {
    resetCustomTheme();
    setAppliedJson("");
    setThemeDraft("");
    themeDraftRef.current = "";
    setThemeDraftError(null);
  }

  function handleSelectPreset(preset: Preset) {
    applyJson(preset.json);
  }

  function handleSelectSavedTheme(theme: SavedTheme) {
    applyJson(theme.json);
  }

  function handleSaveCustomTheme() {
    const name = saveName.trim();
    if (!name) return;
    const color = extractPrimaryColor(themeDraft);
    const bgColor = extractBgColor(themeDraft);
    const updated: SavedTheme[] = [...savedThemes.filter((t) => t.name !== name), { name, json: themeDraft, color, bgColor }];
    setSavedThemes(updated);
    saveSavedThemes(updated);
    setSaveName("");
    setShowSaveInput(false);
    applyJson(themeDraft);
  }

  function handleDeleteSavedTheme(name: string, e: React.MouseEvent) {
    e.stopPropagation();
    const updated = savedThemes.filter((t) => t.name !== name);
    setSavedThemes(updated);
    saveSavedThemes(updated);
  }

  return (
    <Modal open={open} onClose={onClose} className="theme-dialog">
      <ModalHeading
        eyebrow="Appearance"
        title="主题设置"
        titleId="theme-dialog-title"
        onClose={onClose}
        t={t}
      />
      <div className="theme-dialog-body">
        {/* ── 字体 ── */}
        <section className="theme-dialog-section">
          <div className="section-title"><span>字体</span><span className="theme-section-hint">下拉选择 · 实时生效</span></div>
          <div className="font-select-row">
            <ThemedSelect
              className="font-select"
              value={font}
              options={FONT_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
              onChange={(value) => setFont(value as FontPreference)}
              ariaLabel="字体"
            />
            <span
              className="font-preview"
              style={selectedFontOption?.sample ? { fontFamily: selectedFontOption.sample } : undefined}
            >
              Aa 字体预览 0123
            </span>
          </div>
        </section>

        {/* ── 界面布局 ── */}
        <section className="theme-dialog-section">
          <div className="section-title"><span>界面布局</span></div>
          <div className="layout-choice-grid">
            {([
              { value: "mission", label: "任务流", hint: "任务卡 + 活动时间线" },
              { value: "flat", label: "极简", hint: "单条工具栏 + 连续卡片" },
              { value: "modern", label: "现代工作台", hint: "项目总览 + 三栏差异预览" },
            ] as const).map((option) => (
              <button
                key={option.value}
                type="button"
                className={`layout-choice ${layoutStyle === option.value ? "active" : ""}`}
                aria-pressed={layoutStyle === option.value}
                onClick={() => onLayoutStyleChange(option.value)}
              >
                <LayoutIcon layout={option.value} />
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
        </section>

        {/* ── 预设主题 ── */}
        <section className="theme-dialog-section">
          <div className="section-title"><span>预设主题</span></div>
          <div className="theme-preset-grid">
            {THEME_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                className={`theme-preset-card ${(preset.name === "default" ? !appliedJson : activePresetName === preset.name) ? "active" : ""}`}
                onClick={() => handleSelectPreset(preset)}
                title={preset.label}
                aria-pressed={preset.name === "default" ? !appliedJson : activePresetName === preset.name}
              >
                <span
                  className="theme-preset-swatch"
                  style={{
                    background: `linear-gradient(135deg, ${preset.color} 0 55%, ${preset.bgColor} 55% 100%)`,
                  }}
                />
                <span className="theme-preset-label">{preset.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* ── 已保存的主题 ── */}
        {savedThemes.length > 0 ? (
          <section className="theme-dialog-section">
            <div className="section-title"><span>已保存</span></div>
            <div className="theme-preset-grid">
              {savedThemes.map((theme) => (
                <div className="saved-theme-option" key={theme.name}>
                  <button
                    type="button"
                    className={`theme-preset-card ${theme.json === appliedJson ? "active" : ""}`}
                    onClick={() => handleSelectSavedTheme(theme)}
                    title={theme.name}
                    aria-pressed={theme.json === appliedJson}
                  >
                    <span
                      className="theme-preset-swatch"
                      style={{
                        background: `linear-gradient(135deg, ${theme.color} 0 55%, ${theme.bgColor} 55% 100%)`,
                      }}
                    />
                    <span className="theme-preset-label">{theme.name}</span>
                  </button>
                  <button
                    type="button"
                    className="theme-preset-card-delete"
                    title="删除" aria-label={"删除主题 " + theme.name}
                    onClick={(e) => handleDeleteSavedTheme(theme.name, e)}
                  >
                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 6 6 18" /><path d="m6 6 12 12" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <details className="theme-dialog-section theme-advanced">
          <summary className="theme-advanced-summary">自定义调整</summary>
          <div className="theme-advanced-body">
            <div className="theme-visual-row">
              <label className="theme-visual-label">
                <span>主色调</span>
                <div className="theme-color-picker-row">
                  <input type="color" className="theme-color-input"
                    value={getTokenValue(themeDraft, "colorPrimary", "#4f46e5")}
                    onChange={(e) => { previewJson(updateToken(themeDraftRef.current, "colorPrimary", e.target.value)); }} />
                  <span className="theme-color-hex">{getTokenValue(themeDraft, "colorPrimary", "#4f46e5")}</span>
                </div>
              </label>
            </div>

            <div className="theme-visual-row">
              <label className="theme-visual-label">
                <span>主色悬停</span>
                <div className="theme-color-picker-row">
                  <input type="color" className="theme-color-input"
                    value={getTokenValue(themeDraft, "colorPrimaryHover", "#4338ca")}
                    onChange={(e) => { previewJson(updateToken(themeDraftRef.current, "colorPrimaryHover", e.target.value)); }} />
                  <span className="theme-color-hex">{getTokenValue(themeDraft, "colorPrimaryHover", "#4338ca")}</span>
                </div>
              </label>
            </div>

            <div className="theme-visual-row">
              <label className="theme-visual-label">
                <span>背景色</span>
                <div className="theme-color-picker-row">
                  <input type="color" className="theme-color-input"
                    value={getTokenValue(themeDraft, "colorBgBase", "#faf7f2")}
                    onChange={(e) => { previewJson(updateToken(themeDraftRef.current, "colorBgBase", e.target.value)); }} />
                  <span className="theme-color-hex">{getTokenValue(themeDraft, "colorBgBase", "#faf7f2")}</span>
                </div>
              </label>
            </div>

            <div className="theme-visual-row">
              <label className="theme-visual-label">
                <span>卡片背景</span>
                <div className="theme-color-picker-row">
                  <input type="color" className="theme-color-input"
                    value={getTokenValue(themeDraft, "colorBgContainer", "#fffdf9")}
                    onChange={(e) => { previewJson(updateToken(themeDraftRef.current, "colorBgContainer", e.target.value)); }} />
                  <span className="theme-color-hex">{getTokenValue(themeDraft, "colorBgContainer", "#fffdf9")}</span>
                </div>
              </label>
            </div>

            <div className="theme-visual-row">
              <label className="theme-visual-label">
                <span>边框色</span>
                <div className="theme-color-picker-row">
                  <input type="color" className="theme-color-input"
                    value={getTokenValue(themeDraft, "colorBorder", "#e9e1d6")}
                    onChange={(e) => { previewJson(updateToken(themeDraftRef.current, "colorBorder", e.target.value)); }} />
                  <span className="theme-color-hex">{getTokenValue(themeDraft, "colorBorder", "#e9e1d6")}</span>
                </div>
              </label>
            </div>

            <div className="theme-visual-row">
              <label className="theme-visual-label">
                <span>圆角</span>
                <input type="range" className="theme-range-input" min="0" max="24" step="1"
                  value={getNumericToken(themeDraft, "borderRadius", 10)}
                  onChange={(e) => { previewJson(updateToken(themeDraftRef.current, "borderRadius", Number(e.target.value))); }} />
                <span className="theme-range-value">{getNumericToken(themeDraft, "borderRadius", 10)}px</span>
              </label>
            </div>

            <div className="theme-visual-row">
              <label className="theme-visual-label">
                <span>按钮圆角</span>
                <input type="range" className="theme-range-input" min="0" max="20" step="1"
                  value={getNumericToken(themeDraft, "buttonBorderRadius", 8)}
                  onChange={(e) => { previewJson(updateToken(themeDraftRef.current, "buttonBorderRadius", Number(e.target.value))); }} />
                <span className="theme-range-value">{getNumericToken(themeDraft, "buttonBorderRadius", 8)}px</span>
              </label>
            </div>

            <div className="theme-visual-actions">
              <div className={`theme-unsaved-badge ${hasUnsavedChanges ? "visible" : ""}`}>
                有未保存的修改
              </div>
              <div className="theme-visual-buttons">
                <Button variant="default" size="sm" type="button" onClick={handleApply} disabled={!hasUnsavedChanges}>
                  应用修改
                </Button>
                <Button variant="ghost" size="sm" type="button" onClick={handleResetDraft} disabled={!hasUnsavedChanges}>
                  撤销修改
                </Button>
              </div>
            </div>

            <div className="theme-save-row">
              <Button variant="secondary" size="sm" type="button" onClick={() => { handleApply(); setShowSaveInput(!showSaveInput); setSaveName(""); }}>
                {showSaveInput ? "取消" : "保存为新主题"}
              </Button>
            </div>
            {showSaveInput ? (
              <div className="theme-save-form">
                <input
                  className="theme-save-input" type="text"
                  placeholder="输入主题名称..."
                  value={saveName}
                  onChange={(e) => setSaveName(e.currentTarget.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") handleSaveCustomTheme(); }}
                  autoFocus
                />
                <Button variant="default" type="button" size="sm" onClick={handleSaveCustomTheme} disabled={!saveName.trim()}>
                  保存
                </Button>
              </div>
            ) : null}
          </div>
        </details>

      </div>
    </Modal>
  );
}

