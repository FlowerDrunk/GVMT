import { useEffect, useRef, useState } from "react";
import {
  BookMarked,
  CornerDownLeft,
  Files,
  Folders,
  GitPullRequest,
  History,
  LayoutDashboard,
  ListChecks,
  Palette,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Page } from "./model";
import { Modal } from "../shared/Modal";
import { DialogTitle } from "../ui/dialog";
import "./controls.css";

export const pages = [
  ["home", "工作台", LayoutDashboard],
  ["repo", "仓库", Folders],
  ["history", "历史", History],
  ["quality", "质量检查", ShieldCheck],
  ["pr", "PR/CI", GitPullRequest],
] as const;

export function ActivityRail({
  children,
  page,
  go,
  onSettings,
  onTheme,
}: {
  children: ReactNode;
  page: Page;
  go: (page: Page) => void;
  onSettings: () => void;
  onTheme: () => void;
}) {
  return (
    <nav
      className="wb-rail"
      aria-label="主导航"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>(".wb-pages button, .wb-preferences button"),
        );
        const i = items.indexOf(event.target as HTMLButtonElement);
        if (i < 0) return;
        const positions: Record<string, number> = {
          ArrowUp: i - 1,
          ArrowDown: i + 1,
          Home: 0,
          End: items.length - 1,
        };
        const next = positions[event.key];
        if (next === undefined) return;
        event.preventDefault();
        items[(next + items.length) % items.length].focus();
      }}
    >
      <div className="wb-pages">
        {pages.map(([id, title, Icon], index) => (
          <button
            key={id}
            title={title + " (Ctrl+" + (index + 1) + ")"}
            aria-keyshortcuts={"Control+" + (index + 1)}
            aria-current={page === id ? "page" : undefined}
            onClick={() => go(id)}
          >
            <Icon />
            <span>{title}</span>
          </button>
        ))}
      </div>
      {children}
      <div className="wb-preferences">
        <button onClick={onSettings}>
          <Settings />
          <span>设置</span>
        </button>
        <button onClick={onTheme}>
          <Palette />
          <span>主题</span>
        </button>
      </div>
    </nav>
  );
}

type Option = {
  label: string;
  hint: string;
  action: () => void;
  kind?: "repo" | "command";
};
const commandIcons = new Map<string, typeof Terminal>([
  ...pages.map(([, title, Icon]) => [title, Icon] as const),
  ["刷新", RefreshCw],
  ["文件浏览", Files],
  ["显示任务中心", ListChecks],
  ["主题与布局", Palette],
  ["设置", Settings],
]);
const isRepo = (o: Option) => (o.kind ? o.kind === "repo" : /^(?:[A-Za-z]:[\\/]|[\\/])/.test(o.hint));
export function PaletteDialog({ options, close }: { options: Option[]; close: () => void }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const commandsOnly = query.trimStart().startsWith(">");
  const terms = query.trim().replace(/^>\s*/, "").toLowerCase().split(/\s+/);
  const results = options.filter((o) => {
    if (commandsOnly && isRepo(o)) return false;
    const text = (o.label + " " + o.hint).toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const selected = Math.min(index, results.length - 1);
  const choose = (o?: Option) => {
    if (o) {
      close();
      o.action();
    }
  };
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => active.current?.scrollIntoView({ block: "nearest" }), [selected, query]);
  return (
    <Modal open onClose={close} labelledBy="wb-find" className="wb-dialog wb-palette">
      <DialogTitle className="sr-only">
        <span id="wb-find">快速查找</span>
      </DialogTitle>
      <div className="wb-palette-head">
        <label className="wb-search">
          {commandsOnly ? <Terminal /> : <Search />}
          <input
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="wb-results"
            aria-activedescendant={selected < 0 ? undefined : "wb-option-" + selected}
            autoComplete="off"
            value={query}
            placeholder="查找仓库或常用命令"
            aria-label="查找仓库或常用命令"
            onChange={(e) => {
              setIndex(0);
              setQuery(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                choose(results[selected]);
              }
              if (results.length && ["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(e.key)) {
                e.preventDefault();
                const delta = e.key.startsWith("Page") ? 6 : 1;
                setIndex(
                  Math.max(0, Math.min(results.length - 1, selected + (e.key.endsWith("Down") ? delta : -delta))),
                );
              }
            }}
          />
        </label>
        <small role="status">{results.length} 项</small>
        <button type="button" className="wb-close-find" aria-label="关闭快速查找" onClick={close}>
          <X />
        </button>
      </div>
      <div id="wb-results" role="listbox" aria-label="搜索结果" className="wb-scroll">
        {results.map((o, i) => {
          const repo = isRepo(o);
          const Icon = repo ? BookMarked : (commandIcons.get(o.label) ?? Terminal);
          const shortcut = !repo && /^Ctrl\s/.test(o.hint);
          return (
            <button
              key={o.hint + i}
              id={"wb-option-" + i}
              role="option"
              data-kind={repo ? "repo" : "command"}
              tabIndex={-1}
              title={o.hint}
              ref={selected === i ? active : null}
              aria-selected={selected === i}
              aria-current={selected === i}
              onClick={() => choose(o)}
            >
              <Icon />
              <strong className="wb-ellipsis">{o.label}</strong>
              {shortcut ? (
                <kbd>{o.hint}</kbd>
              ) : (
                <small className="wb-ellipsis" title={o.hint}>
                  {o.hint}
                </small>
              )}
              <CornerDownLeft className="wb-return" />
            </button>
          );
        })}
        {!results.length && <p className="wb-no-options">没有匹配的仓库或命令</p>}
      </div>
      <div className="wb-palette-keys" aria-hidden="true">
        <span>
          <kbd>&gt;</kbd> 仅命令
        </span>
        <span>
          <kbd>↑ ↓</kbd> 选择
        </span>
        <span>
          <kbd>Enter</kbd> 打开
        </span>
        <span>
          <kbd>Esc</kbd> 关闭
        </span>
      </div>
    </Modal>
  );
}

export function useWidths() {
  const [width, setWidth] = useState(window.innerWidth);
  const defaults = width < 1100 ? [Math.floor(width * 0.2), Math.floor(width * 0.34)] : [224, 370];
  const [sizes, setSizes] = useState(() =>
    defaults.map((_, i) => Number(localStorage.getItem("gvmt-panel-" + i)) || null),
  );
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const min = [136, 270];
  const max = [Math.min(440, Math.floor(width * 0.24)), Math.min(760, Math.floor(width * 0.4))];
  const clamp = (i: number, value: number) => Math.max(min[i], Math.min(max[i], value));
  const actual = sizes.map((v, i) => clamp(i, v ?? defaults[i]));
  function separator(i: number) {
    const move = (x: number | null) => {
      const value = x === null ? null : clamp(i, x);
      if (value === null) localStorage.removeItem("gvmt-panel-" + i);
      else localStorage.setItem("gvmt-panel-" + i, String(value));
      setSizes((prev) => prev.map((v, k) => (k === i ? value : v)));
    };
    return (
      <div
        className="wb-divider"
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={i ? "变更栏宽度" : "仓库栏宽度"}
        aria-valuenow={actual[i]}
        aria-valuemin={min[i]}
        aria-valuemax={max[i]}
        title="拖动或按左右键调整宽度，双击恢复默认"
        onDoubleClick={() => move(null)}
        onKeyDown={(e) => {
          if (e.key === "Home" || e.key === "End") {
            e.preventDefault();
            move(e.key === "Home" ? min[i] : max[i]);
          }
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            move(actual[i] + (e.key === "ArrowLeft" ? -12 : 12));
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const el = e.currentTarget;
          const start = e.clientX;
          el.setPointerCapture(e.pointerId);
          el.onpointermove = (ev) => move(actual[i] + ev.clientX - start);
          el.onlostpointercapture = () => {
            el.onpointermove = null;
          };
        }}
      />
    );
  }
  return { left: actual[0], middle: actual[1], separator };
}
