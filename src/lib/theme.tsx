import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export type ThemeAlgorithm = "light" | "dark" | "system";
export type ThemeTokenValue = string | number;

export interface CustomThemeConfig {
  algorithm?: ThemeAlgorithm;
  token?: Record<string, ThemeTokenValue>;
}

interface ThemeValidationResult {
  config: CustomThemeConfig | null;
  error: string | null;
}

interface SetCustomThemeResult {
  ok: boolean;
  error?: string;
}

const STORAGE_KEY = "gvmt-theme";
const CUSTOM_THEME_STORAGE_KEY = "gvmt-custom-theme";

const THEME_STYLE_PROPS = [
  "--body-bg",
  "--body-gradient-start",
  "--body-gradient-end",
  "--font-ui",
  "--font-display",
  "--font-mono",
  "--surface",
  "--surface-strong",
  "--surface-muted",
  "--surface-soft",
  "--surface-glass",
  "--surface-glass-strong",
  "--rail",
  "--backdrop",
  "--line",
  "--line-strong",
  "--line-alpha",
  "--line-strong-alpha",
  "--tree-line",
  "--text",
  "--text-soft",
  "--muted",
  "--subtle",
  "--disabled",
  "--text-on-accent",
  "--accent",
  "--accent-hover",
  "--accent-active",
  "--accent-soft",
  "--accent-soft-hover",
  "--accent-border",
  "--accent-focus-border",
  "--accent-ring",
  "--hover-bg",
  "--hover-border",
  "--success",
  "--success-hover",
  "--success-active",
  "--success-soft",
  "--success-border",
  "--warning",
  "--warning-hover",
  "--warning-active",
  "--warning-soft",
  "--warning-border",
  "--mixed",
  "--mixed-soft",
  "--danger",
  "--danger-fg",
  "--danger-hover",
  "--danger-active",
  "--danger-soft",
  "--danger-border",
  "--danger-hover-bg",
  "--info",
  "--info-soft",
  "--diff-added-bg",
  "--diff-added-fg",
  "--diff-deleted-bg",
  "--diff-deleted-fg",
  "--diff-hunk-bg",
  "--diff-hunk-fg",
  "--diff-meta-fg",
  "--syntax-comment",
  "--syntax-keyword",
  "--syntax-string",
  "--syntax-number",
  "--syntax-property",
  "--syntax-tag",
  "--syntax-gutter",
  "--scrollbar-thumb",
  "--scrollbar-track",
  "--radius-xs",
  "--radius-sm",
  "--radius-md",
  "--radius-lg",
  "--radius-xl",
  "--radius-pill",
  "--space-xs",
  "--space-sm",
  "--space-md",
  "--space-lg",
  "--space-xl",
  "--control-height-sm",
  "--control-height-md",
  "--control-padding-x",
  "--button-height-sm",
  "--button-height-md",
  "--button-padding-x",
  "--button-radius",
  "--button-shadow",
  "--button-default-bg",
  "--button-default-color",
  "--button-default-border",
  "--button-default-hover-bg",
  "--button-default-hover-color",
  "--button-default-hover-border",
  "--button-default-active-bg",
  "--button-default-active-border",
  "--shadow",
  "--shadow-secondary",
  "--shadow-elevated",
] as const;

const TOKEN_TO_CSS_VAR: Record<string, string[]> = {
  colorPrimary: ["--accent"],
  colorPrimaryHover: ["--accent-hover"],
  colorPrimaryActive: ["--accent-active"],
  colorPrimaryText: ["--accent"],
  colorPrimaryTextHover: ["--accent-hover"],
  colorPrimaryTextActive: ["--accent-active"],
  colorPrimaryBg: ["--accent-soft", "--hover-bg"],
  colorPrimaryBgHover: ["--accent-soft-hover", "--hover-bg"],
  colorPrimaryBorder: ["--accent-border"],
  colorPrimaryBorderHover: ["--accent-focus-border", "--hover-border"],
  colorSuccess: ["--success"],
  colorSuccessText: ["--success"],
  colorSuccessTextHover: ["--success-hover"],
  colorSuccessTextActive: ["--success-active"],
  colorSuccessBg: ["--success-soft"],
  colorSuccessBgHover: ["--success-soft"],
  colorSuccessBorder: ["--success-border"],
  colorSuccessBorderHover: ["--success-hover"],
  colorWarning: ["--warning"],
  colorWarningText: ["--warning"],
  colorWarningTextHover: ["--warning-hover"],
  colorWarningTextActive: ["--warning-active"],
  colorWarningBg: ["--warning-soft"],
  colorWarningBgHover: ["--warning-soft"],
  colorWarningBorder: ["--warning-border"],
  colorWarningBorderHover: ["--warning-hover"],
  colorError: ["--danger", "--danger-fg"],
  colorErrorText: ["--danger-fg"],
  colorErrorTextHover: ["--danger-hover"],
  colorErrorTextActive: ["--danger-active"],
  colorErrorBg: ["--danger-soft"],
  colorErrorBgHover: ["--danger-hover-bg"],
  colorErrorBorder: ["--danger-border"],
  colorErrorBorderHover: ["--danger-hover"],
  colorInfo: ["--info", "--accent"],
  colorInfoText: ["--info", "--accent"],
  colorInfoTextHover: ["--accent-hover"],
  colorInfoTextActive: ["--accent-active"],
  colorInfoBg: ["--info-soft", "--accent-soft"],
  colorInfoBgHover: ["--accent-soft-hover"],
  colorInfoBorder: ["--accent-border"],
  colorInfoBorderHover: ["--accent-focus-border"],
  colorTextBase: ["--text"],
  colorText: ["--text"],
  colorTextSecondary: ["--muted"],
  colorTextTertiary: ["--subtle"],
  colorTextQuaternary: ["--subtle"],
  colorTextDisabled: ["--disabled"],
  colorBgBase: ["--body-bg", "--rail"],
  colorBgLayout: ["--body-bg", "--body-gradient-end", "--rail"],
  colorBgContainer: ["--surface", "--surface-muted", "--surface-glass"],
  colorBgElevated: ["--surface-strong", "--surface-glass-strong"],
  colorBgSpotlight: ["--backdrop"],
  colorBgMask: ["--backdrop"],
  colorBgMuted: ["--surface-muted", "--hover-bg"],
  colorBgSoft: ["--surface-soft"],
  colorRail: ["--rail"],
  colorBgGlass: ["--surface-glass", "--surface-glass-strong"],
  fontFamily: ["--font-ui"],
  fontFamilyDisplay: ["--font-display"],
  fontFamilyCode: ["--font-mono"],
  colorBorder: ["--line-strong", "--tree-line"],
  colorBorderSecondary: ["--line", "--line-alpha", "--line-strong-alpha"],
  borderRadius: ["--radius-md", "--radius-lg", "--radius-xl"],
  borderRadiusXS: ["--radius-xs"],
  borderRadiusSM: ["--radius-sm"],
  borderRadiusLG: ["--radius-lg"],
  borderRadiusPill: ["--radius-pill"],
  padding: ["--space-md", "--control-padding-x"],
  paddingSM: ["--space-sm"],
  paddingLG: ["--space-lg"],
  margin: ["--space-md"],
  marginSM: ["--space-sm"],
  marginLG: ["--space-lg"],
  boxShadow: ["--shadow", "--shadow-elevated"],
  boxShadowSecondary: ["--shadow-secondary"],
  buttonBg: ["--button-default-bg"],
  buttonColor: ["--button-default-color"],
  buttonBorderColor: ["--button-default-border"],
  buttonBorderRadius: ["--button-radius"],
  buttonPadding: ["--button-padding-x"],
  buttonShadow: ["--button-shadow"],
  buttonHoverBg: ["--button-default-hover-bg"],
  buttonHoverColor: ["--button-default-hover-color"],
  buttonHoverBorderColor: ["--button-default-hover-border"],
  buttonPrimaryBg: ["--accent"],
  buttonPrimaryColor: ["--text-on-accent"],
  buttonPrimaryBorderColor: ["--accent"],
  buttonPrimaryHoverBg: ["--accent-hover"],
  buttonPrimaryHoverColor: ["--text-on-accent"],
  buttonPrimaryHoverBorderColor: ["--accent-hover"],
  buttonSecondaryBg: ["--button-default-bg"],
  buttonSecondaryColor: ["--button-default-color"],
  buttonSecondaryBorderColor: ["--button-default-border"],
  buttonSecondaryHoverBg: ["--button-default-hover-bg"],
  buttonSecondaryHoverColor: ["--button-default-hover-color"],
  buttonSecondaryHoverBorderColor: ["--button-default-hover-border"],
  buttonDangerBg: ["--danger-soft"],
  buttonDangerColor: ["--danger-fg"],
  buttonDangerBorderColor: ["--danger-border"],
  buttonGhostBg: ["transparent"],
  buttonGhostColor: ["--accent"],
  buttonGhostBorderColor: ["transparent"],
};

export const DEFAULT_CUSTOM_THEME_JSON = "";

export const FOREST_THEME_JSON = JSON.stringify({
  algorithm: "light",
  token: {
    presetName: "forest",
    colorPrimary: "#2b9348",
    colorPrimaryHover: "#1a7a36",
    colorPrimaryActive: "#0f5d27",
    colorPrimaryBg: "#edf7f0",
    colorPrimaryBgHover: "#d8efe0",
    colorPrimaryBorder: "#a3d9b1",
    colorPrimaryBorderHover: "#6cbd84",
    colorSuccess: "#38b000",
    colorError: "#e63946",
    colorErrorBg: "#fce4e6",
    colorErrorBorder: "#f5b7bd",
    colorTextBase: "#1a3320",
    colorBgBase: "#f5faf6",
    colorBgContainer: "#ffffff",
    colorBorder: "#c8e0cf",
    colorBorderSecondary: "#dcebe1",
    borderRadius: 8,
    borderRadiusSM: 6,
    borderRadiusLG: 12,
    buttonPrimaryBg: "#2b9348",
    buttonPrimaryHoverBg: "#1a7a36",
    buttonSecondaryBg: "#edf7f0",
    buttonSecondaryColor: "#2b9348",
    buttonSecondaryBorderColor: "#a3d9b1",
    buttonBorderRadius: 8,
  },
});

function readStoredTheme(): ThemeMode {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "light" || stored === "dark" || stored === "system") return stored;
  return "light";
}

function readStoredCustomTheme(): string {
  const stored = localStorage.getItem(CUSTOM_THEME_STORAGE_KEY);
  if (stored !== null) return stored;
  localStorage.setItem(CUSTOM_THEME_STORAGE_KEY, FOREST_THEME_JSON);
  return FOREST_THEME_JSON;
}

export type FontPreference =
  | "theme"
  | "system"
  | "sans"
  | "serif"
  | "kai"
  | "fangsong"
  | "dengxian"
  | "youyuan"
  | "simhei"
  | "lishu"
  | "xingkai"
  | "mono";

const FONT_STORAGE_KEY = "gvmt-font";

const FONT_STACKS: Record<Exclude<FontPreference, "theme">, string> = {
  system: '"Segoe UI Variable", "Segoe UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif',
  sans: '"Noto Sans SC", "Source Han Sans SC", "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif',
  serif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", Georgia, "Times New Roman", serif',
  kai: '"KaiTi", "Kaiti SC", "STKaiti", "楷体", serif',
  fangsong: '"FangSong", "STFangsong", "仿宋", serif',
  dengxian: '"DengXian", "等线", "Microsoft YaHei", sans-serif',
  youyuan: '"YouYuan", "幼圆", "Yuanti SC", "Microsoft YaHei", sans-serif',
  simhei: '"SimHei", "黑体", "Heiti SC", "Microsoft YaHei", sans-serif',
  lishu: '"LiSu", "隶书", "STLiti", serif',
  xingkai: '"STXingkai", "华文行楷", "KaiTi", serif',
  mono: '"Cascadia Code", "JetBrains Mono", "Fira Code", Consolas, "Courier New", monospace',
};

const FONT_PREFERENCES: FontPreference[] = [
  "theme",
  "system",
  "sans",
  "serif",
  "kai",
  "fangsong",
  "dengxian",
  "youyuan",
  "simhei",
  "lishu",
  "xingkai",
  "mono",
];

function readStoredFont(): FontPreference {
  const stored = localStorage.getItem(FONT_STORAGE_KEY) as FontPreference | null;
  return stored && FONT_PREFERENCES.includes(stored) ? stored : "theme";
}

function applyUnifiedFonts() {
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--font-display", "var(--font-ui)");
  rootStyle.setProperty("--font-mono", "var(--font-ui)");
}

function applyFontOverride(font: FontPreference) {
  const rootStyle = document.documentElement.style;
  if (font !== "theme") {
    rootStyle.setProperty("--font-ui", FONT_STACKS[font]);
  }
  applyUnifiedFonts();
}

function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === "system") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return mode;
}

function isThemeAlgorithm(value: unknown): value is ThemeAlgorithm {
  return value === "light" || value === "dark" || value === "system";
}

function toTitlebarHex(value: string, fallback: string): string {
  const trimmed = value.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3) {
      return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
    }
    return `#${hex}`;
  }

  const rgbMatch = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(trimmed);
  if (rgbMatch) {
    const channel = (raw: string) =>
      Math.max(0, Math.min(255, Math.round(Number(raw)))).toString(16).padStart(2, "0");
    return `#${channel(rgbMatch[1])}${channel(rgbMatch[2])}${channel(rgbMatch[3])}`;
  }

  return fallback;
}

function normalizeTokenValue(value: ThemeTokenValue, tokenName: string): string {
  if (typeof value === "number") {
    if (
      tokenName.startsWith("borderRadius") ||
      tokenName.startsWith("padding") ||
      tokenName.startsWith("margin") ||
      tokenName === "buttonPadding" ||
      tokenName === "buttonBorderRadius"
    ) {
      return `${value}px`;
    }
    return String(value);
  }
  return value.trim();
}

function toCssCustomPropertyName(tokenName: string): string {
  return `--theme-token-${tokenName.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`)}`;
}

function parseCustomTheme(json: string): ThemeValidationResult {
  const trimmed = json.trim();
  if (!trimmed) return { config: null, error: null };

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { config: null, error: "Theme JSON must be an object." };
    }

    const input = parsed as { algorithm?: unknown; token?: unknown };
    if (input.algorithm !== undefined && !isThemeAlgorithm(input.algorithm)) {
      return { config: null, error: 'algorithm must be "light", "dark", or "system".' };
    }

    if (input.token !== undefined && (!input.token || typeof input.token !== "object" || Array.isArray(input.token))) {
      return { config: null, error: "token must be an object." };
    }

    const token: Record<string, ThemeTokenValue> = {};
    if (input.token && typeof input.token === "object" && !Array.isArray(input.token)) {
      for (const [key, value] of Object.entries(input.token)) {
        if (typeof value !== "string" && typeof value !== "number") {
          return { config: null, error: `token.${key} must be a string or number.` };
        }
        token[key] = value;
      }
    }

    return {
      config: {
        algorithm: input.algorithm,
        token,
      },
      error: null,
    };
  } catch (error) {
    return {
      config: null,
      error: error instanceof Error ? error.message : "Invalid JSON.",
    };
  }
}

function applyPresetAttribute(config: CustomThemeConfig | null) {
  const presetName = config?.token?.presetName;
  if (typeof presetName === "string" && presetName.trim()) {
    document.documentElement.setAttribute("data-theme-preset", presetName.trim());
  } else {
    document.documentElement.removeAttribute("data-theme-preset");
  }
}

function clearCustomThemeVariables() {
  const rootStyle = document.documentElement.style;
  document.documentElement.removeAttribute("data-theme-preset");
  for (const property of THEME_STYLE_PROPS) {
    rootStyle.removeProperty(property);
  }
  const customProperties: string[] = [];
  for (let index = 0; index < rootStyle.length; index += 1) {
    customProperties.push(rootStyle.item(index));
  }
  for (const property of customProperties) {
    if (property.startsWith("--theme-token-")) {
      rootStyle.removeProperty(property);
    }
  }
}

function applyCustomThemeVariables(config: CustomThemeConfig | null) {
  clearCustomThemeVariables();
  if (!config?.token) return;

  const rootStyle = document.documentElement.style;
  for (const [tokenName, rawValue] of Object.entries(config.token)) {
    const value = normalizeTokenValue(rawValue, tokenName);
    const mappedProperties = TOKEN_TO_CSS_VAR[tokenName] ?? [];

    for (const property of mappedProperties) {
      rootStyle.setProperty(property, value);
    }

    rootStyle.setProperty(toCssCustomPropertyName(tokenName), value);
  }
  applyPresetAttribute(config);
}

function previewCustomThemeVariables(config: CustomThemeConfig | null) {
  clearCustomThemeVariables();
  if (!config?.token) return;
  const rootStyle = document.documentElement.style;
  for (const [tokenName, rawValue] of Object.entries(config.token)) {
    const value = normalizeTokenValue(rawValue, tokenName);
    const mappedProperties = TOKEN_TO_CSS_VAR[tokenName] ?? [];
    for (const property of mappedProperties) {
      rootStyle.setProperty(property, value);
    }
    rootStyle.setProperty(toCssCustomPropertyName(tokenName), value);
  }
  applyPresetAttribute(config);
}

function applyThemeAttributesForPreview(config: CustomThemeConfig | null) {
  const algorithm = config?.algorithm;
  const effectiveMode =
    algorithm === "light" || algorithm === "dark" || algorithm === "system"
      ? algorithm
      : readStoredTheme();
  document.documentElement.setAttribute("data-theme", effectiveMode);
  document.documentElement.setAttribute("data-theme-resolved", resolveTheme(effectiveMode));
  document.documentElement.toggleAttribute("data-custom-theme", Boolean(config?.token));
  previewCustomThemeVariables(config);
  applyFontOverride(readStoredFont());
}

function resolveModeForAttributes(mode: ThemeMode, customTheme: CustomThemeConfig | null): ThemeMode {
  if (customTheme?.algorithm === "light" || customTheme?.algorithm === "dark" || customTheme?.algorithm === "system") {
    return customTheme.algorithm;
  }
  return mode;
}

function applyThemeAttributes(mode: ThemeMode, customTheme: CustomThemeConfig | null) {
  const effectiveMode = resolveModeForAttributes(mode, customTheme);
  document.documentElement.setAttribute("data-theme", effectiveMode);
  document.documentElement.setAttribute("data-theme-resolved", resolveTheme(effectiveMode));
  document.documentElement.toggleAttribute("data-custom-theme", Boolean(customTheme?.token));
  applyCustomThemeVariables(customTheme);
  applyFontOverride(readStoredFont());
}

interface ThemeContextValue {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  customThemeJson: string;
  customThemeError: string | null;
  font: FontPreference;
  setMode: (mode: ThemeMode) => void;
  setFont: (font: FontPreference) => void;
  setCustomThemeJson: (json: string) => SetCustomThemeResult;
  resetCustomTheme: () => void;
  previewTheme: (json: string) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readStoredTheme);
  const [font, setFontState] = useState<FontPreference>(readStoredFont);
  const [customThemeJson, setCustomThemeJsonState] = useState(readStoredCustomTheme);
  const [{ config: customThemeConfig, error: customThemeError }, setCustomThemeValidation] =
    useState<ThemeValidationResult>(() => parseCustomTheme(readStoredCustomTheme()));
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    resolveTheme(resolveModeForAttributes(mode, customThemeConfig)),
  );

  const setMode = useCallback(
    (nextMode: ThemeMode) => {
      localStorage.setItem(STORAGE_KEY, nextMode);
      applyThemeAttributes(nextMode, customThemeConfig);
      setModeState(nextMode);
      setResolved(resolveTheme(resolveModeForAttributes(nextMode, customThemeConfig)));
    },
    [customThemeConfig],
  );

  const setFont = useCallback(
    (nextFont: FontPreference) => {
      localStorage.setItem(FONT_STORAGE_KEY, nextFont);
      setFontState(nextFont);
      applyThemeAttributes(mode, customThemeConfig);
      applyFontOverride(nextFont);
    },
    [mode, customThemeConfig],
  );

  const setCustomThemeJson = useCallback(
    (json: string): SetCustomThemeResult => {
      const validation = parseCustomTheme(json);
      if (validation.error) {
        setCustomThemeValidation(validation);
        return { ok: false, error: validation.error };
      }

      const normalizedJson = json.trim();
      // Absence means first launch (Forest). An empty string is the user's explicit default.
      localStorage.setItem(CUSTOM_THEME_STORAGE_KEY, normalizedJson);

      setCustomThemeJsonState(normalizedJson);
      setCustomThemeValidation(validation);
      applyThemeAttributes(mode, validation.config);
      setResolved(resolveTheme(resolveModeForAttributes(mode, validation.config)));
      return { ok: true };
    },
    [mode],
  );

  const resetCustomTheme = useCallback(() => {
    localStorage.setItem(CUSTOM_THEME_STORAGE_KEY, "");
    setCustomThemeJsonState("");
    setCustomThemeValidation({ config: null, error: null });
    applyThemeAttributes(mode, null);
    setResolved(resolveTheme(mode));
  }, [mode]);

  const previewTheme = useCallback(
    (json: string) => {
      const validation = parseCustomTheme(json);
      if (validation.error) return;
      applyThemeAttributesForPreview(validation.config);
    },
    [],
  );

  useEffect(() => {
    applyThemeAttributes(mode, customThemeConfig);
    setResolved(resolveTheme(resolveModeForAttributes(mode, customThemeConfig)));

    const effectiveMode = resolveModeForAttributes(mode, customThemeConfig);
    if (effectiveMode !== "system") return;

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    function handleChange() {
      const next = resolveTheme("system");
      document.documentElement.setAttribute("data-theme-resolved", next);
      setResolved(next);
    }
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, [mode, customThemeConfig]);

  useEffect(() => {
    if (font !== "theme") {
      applyFontOverride(font);
    }
  }, [font, mode, customThemeJson]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      resolved,
      customThemeJson,
      customThemeError,
      font,
      setMode,
      setFont,
      setCustomThemeJson,
      resetCustomTheme,
      previewTheme,
    }),
    [customThemeError, customThemeJson, font, mode, previewTheme, resetCustomTheme, resolved, setCustomThemeJson, setFont, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}

// Run after the active layout (including any lazy-loaded CSS) mounts.
export function useNativeTitlebar() {
  const { customThemeJson, mode, resolved } = useTheme();
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    const frame = window.requestAnimationFrame(() => {
      const computed = getComputedStyle(document.documentElement);
      const fallbackCaption = resolved === "dark" ? "#18181b" : "#faf7f2";
      const fallbackText = resolved === "dark" ? "#f4f4f5" : "#23211e";
      const caption = toTitlebarHex(computed.getPropertyValue("--body-bg"), fallbackCaption);
      const text = toTitlebarHex(computed.getPropertyValue("--text"), fallbackText);
      const border = toTitlebarHex(computed.getPropertyValue("--line-strong"), caption);
      void invoke("set_native_titlebar_theme", {
        dark: resolved === "dark",
        captionColor: caption,
        textColor: text,
        borderColor: border,
      }).catch(() => {});
    });
    return () => window.cancelAnimationFrame(frame);
  }, [customThemeJson, mode, resolved]);
}
