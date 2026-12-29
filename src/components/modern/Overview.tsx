import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  BookMarked,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  FileEdit,
  Folder,
  FolderGit2,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  Plus,
  RefreshCw,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Repository } from "../../lib/api";
import { ContextMenu, ContextMenuItem } from "../shared/ContextMenu";
import type { ExplorerActions } from "../panels/ExplorerPane";
import { problem, project, unavailable, vcs, type Snapshot } from "./model";
import "./overview.css";

const metrics = [
  ["local", "本地变更", FileEdit],
  ["behind", "待更新", ArrowDown],
  ["ahead", "待推送", ArrowUp],
  ["conflict", "冲突", TriangleAlert],
  ["error", "异常", AlertCircle],
] as const;
export type Issue = (typeof metrics)[number][0];
type Sort = Issue | "name" | "vcsType" | "branchOrRevision";

const compare = new Intl.Collator("zh", { numeric: true }).compare;

function useProjects<T extends Repository>(rows: T[], query: string, filterProject?: string) {
  const [closed, setClosed] = useState<string[]>([]);
  useLayoutEffect(() => {
    if (filterProject) setClosed((old) => old.filter((name) => name !== filterProject));
  }, [filterProject]);
  const groups = new Map<string, T[]>();
  const terms = query.trim().toLowerCase().split(/\s+/);
  for (const r of rows) {
    const text = [r.name, r.tags, r.path, r.branchOrRevision].join(" ").toLowerCase();
    if (!terms.every((term) => text.includes(term))) continue;
    const name = project(r);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(r);
  }
  const projects = [...groups].sort(([a], [b]) => compare(a, b));
  function toggle(name: string, collapse = !closed.includes(name)) {
    setClosed((old) => (collapse ? [...old, name] : old.filter((item) => item !== name)));
  }
  return { projects, closed, toggle, expand: () => setClosed([]) };
}

function moveFocus(event: KeyboardEvent<HTMLElement>, selector: string) {
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(selector));
  const index = items.indexOf(event.target as HTMLElement);
  if (index < 0) return;
  const keys: Record<string, number> = {
    ArrowUp: index - 1,
    ArrowDown: index + 1,
    Home: 0,
    End: items.length - 1,
  };
  if (keys[event.key] === undefined) return;
  event.preventDefault();
  items[keys[event.key]]?.focus();
}

function values(r: Repository, snap?: Snapshot) {
  const remote = snap?.remote;
  return {
    local: snap?.status?.summary.total ?? 0,
    behind: remote?.hasUpdates ? remote.behind || 1 : 0,
    ahead: remote?.ahead ?? 0,
    conflict: snap?.status?.summary.conflicted ?? 0,
    error: Number(!!problem(r, snap)),
  };
}

export function Badge({ repo }: { repo: Repository }) {
  return <span className={"wb-vcs " + repo.vcsType}>{vcs[repo.vcsType]}</span>;
}

function ProjectLabel({ name, count, collapsed }: { name: string; count: number; collapsed: boolean }) {
  const Icon = collapsed ? Folder : FolderOpen;
  return (
    <>
      {collapsed ? <ChevronRight /> : <ChevronDown />}
      <Icon className="wb-project-icon" />
      <span className="wb-ellipsis">{name}</span>
      <small aria-label={count + " 个仓库"}>{count}</small>
    </>
  );
}

type Shared = {
  repos: Repository[];
  data: Record<number, Snapshot>;
  open: (r: Repository, issue?: Issue) => void;
  actions: ExplorerActions;
};

export function Overview({
  repos,
  data,
  open,
  actions,
  update,
  busy,
  refresh,
  filterProject,
}: Shared & {
  filterProject?: string;
  update: (r: Repository) => void;
  busy: (id: number) => boolean;
  refresh: () => void;
}) {
  const [filter, setFilter] = useState<Issue | "">("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [selected, select] = useState(new Set<number>());
  const anchor = useRef<number | null>(null);
  const table = useRef<HTMLTableElement>(null);
  const [sort, setSort] = useState<Sort>("name");
  const [direction, setDirection] = useState(1);
  const rows = repos
    .filter((r) => !filterProject || project(r) === filterProject)
    .map((repo) => ({ ...repo, ...values(repo, data[repo.id]) }));
  const { projects, closed, toggle, expand } = useProjects(
    rows.filter((r) => (!filter || r[filter] > 0) && (!kind || r.vcsType === kind)),
    query,
    filterProject,
  );
  for (const [, list] of projects) {
    list.sort((a, b) => direction * compare(String(a[sort] ?? ""), String(b[sort] ?? "")));
  }
  const visible = projects.flatMap(([name, list]) => (closed.includes(name) ? [] : list));
  const checked = visible.filter((r) => selected.has(r.id));
  const all = visible.length > 0 && checked.length === visible.length;
  const hidden = repos.filter((r) => selected.has(r.id)).length - checked.length;
  const reason = (r: (typeof rows)[number]) =>
    unavailable(r, data[r.id]) ||
    (busy(r.id) ? "任务运行中" : !r.remoteUrl ? "未配置远端" : r.conflict ? "请先解决冲突" : "");
  const blocked = checked.find(reason);
  const pending = rows.filter((r) => data[r.id]?.reading || data[r.id]?.checkingRemote).length;
  function mark(list: Repository[], value: boolean) {
    const next = new Set(selected);
    for (const r of list) {
      if (value) next.add(r.id);
      else next.delete(r.id);
    }
    select(next);
  }
  function choose(row: (typeof rows)[number], shift: boolean) {
    const index = visible.indexOf(row);
    const start = shift ? visible.findIndex((r) => r.id === anchor.current) : -1;
    if (start === -1) anchor.current = row.id;
    mark(
      start < 0 ? [row] : visible.slice(Math.min(start, index), Math.max(start, index) + 1),
      !selected.has(row.id),
    );
  }
  const header = (key: Sort, title: string) => (
    <th key={key} scope="col" aria-sort={sort !== key ? "none" : direction === 1 ? "ascending" : "descending"}>
      <button
        title={"按" + title + (key === sort && direction === 1 ? "降序排列" : "升序排列")}
        onClick={() => {
          setDirection(key === sort ? -direction : 1);
          setSort(key);
        }}
      >
        <span>
          {title}
          {sort === key ? direction === 1 ? <ArrowUp /> : <ArrowDown /> : <ArrowDownUp />}
        </span>
      </button>
    </th>
  );

  const addButton = (
    <button className="wb-btn primary" aria-haspopup="dialog" onClick={actions.add}>
      <Plus />
      添加仓库
    </button>
  );
  if (!repos.length) {
    return (
      <section className="wb-home wb-start" aria-labelledby="wb-start-title">
        <FolderGit2 />
        <h2 id="wb-start-title">添加第一个仓库</h2>
        <p>选择本地 Git 或 SVN 工作副本，或从远程地址克隆。</p>
        {addButton}
      </section>
    );
  }

  return (
    <section className="wb-home">
      <div className="wb-metrics" role="group" aria-label="按仓库状态筛选">
        {metrics.map(([key, label, Icon]) => {
          const count = rows.filter((r) => r[key] > 0).length;
          return (
            <button
              key={key}
              data-empty={!count}
              data-tone={key}
              title={filter === key ? "取消状态筛选" : "仅显示" + label + "的仓库"}
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(filter === key ? "" : key);
                expand();
              }}
            >
              <Icon />
              <span>{label}</span>
              <b>{count}</b>
            </button>
          );
        })}
      </div>
      <div className="wb-tools">
        <label className="wb-search">
          <Search />
          <input
            type="search"
            aria-label="搜索项目或仓库"
            placeholder="搜索项目、仓库或路径"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              expand();
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                table.current?.querySelector<HTMLButtonElement>(".wb-name")?.focus();
              }
              if (e.key === "Enter" && visible.length === 1) open(visible[0]);
            }}
          />
        </label>
        <select
          aria-label="版本控制类型"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            expand();
          }}
        >
          <option value="">全部类型</option>
          {Object.entries(vcs).map(([key, title]) => (
            <option key={key} value={key}>
              {title}
            </option>
          ))}
        </select>
        {(filter || kind || query) && (
          <button
            className="wb-link"
            onClick={() => {
              setFilter("");
              setKind("");
              setQuery("");
              expand();
            }}
          >
            清除筛选
          </button>
        )}
        <span className="wb-grow wb-ellipsis" role="status">
          {pending ? "检测中 · " + pending : visible.length + " 个仓库"}
        </span>
        {(checked.length > 0 || hidden > 0) && (
          <button
            className="wb-clear-marks"
            aria-label="取消全部勾选"
            title="取消全部勾选，包含隐藏的仓库"
            onClick={() => {
              select(new Set());
              anchor.current = null;
            }}
          >
            {hidden > 0 && <small title="隐藏的仓库不参与批量更新">{hidden} 项已隐藏</small>}
            <X />
          </button>
        )}
        <button
          className="wb-btn"
          disabled={!checked.length || !!blocked}
          title={blocked ? blocked.name + " · " + reason(blocked) : "更新当前筛选中勾选的仓库"}
          onClick={() => checked.forEach(update)}
        >
          <ArrowDown />
          批量更新{checked.length ? " (" + checked.length + ")" : ""}
        </button>
        <button className="wb-btn wb-reload" onClick={refresh} aria-label="刷新" title="刷新">
          <RefreshCw className={pending ? "wb-spin" : ""} />
          <span>刷新</span>
        </button>
        {addButton}
      </div>
      <div className="wb-table-scroll">
        <table
          aria-label="项目仓库"
          ref={table}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
              e.preventDefault();
              mark(visible, true);
            } else {
              moveFocus(e, e.target instanceof HTMLInputElement ? "tbody input" : ".wb-name");
            }
          }}
        >
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="全选可见仓库"
                  checked={all}
                  ref={(node) => {
                    if (node) node.indeterminate = !all && checked.length > 0;
                  }}
                  disabled={!visible.length}
                  onChange={() => {
                    mark(visible, !all);
                    anchor.current = null;
                  }}
                />
              </th>
              {header("name", "仓库")}
              {header("vcsType", "类型")}
              {header("branchOrRevision", "分支 / 版本")}
              {metrics.map(([key, label]) => header(key, label))}
            </tr>
          </thead>
          <tbody>
            {projects.map(([name, list]) => (
              <Fragment key={name}>
                <tr className="wb-group">
                  <th colSpan={9}>
                    <button aria-expanded={!closed.includes(name)} title={name} onClick={() => toggle(name)}>
                      <ProjectLabel name={name} count={list.length} collapsed={closed.includes(name)} />
                    </button>
                  </th>
                </tr>
                {!closed.includes(name) &&
                  list.map((r) => (
                    <tr
                      key={r.id}
                      data-selected={selected.has(r.id)}
                      data-repo={r.id}
                      onDoubleClick={(e) => {
                        if (!(e.target as Element).closest("button, input, td:first-child")) open(r);
                      }}
                    >
                      <td>
                        <input
                          type="checkbox"
                          aria-label={"选择 " + r.name}
                          checked={selected.has(r.id)}
                          title="按住 Shift 连选"
                          onChange={(e) => choose(r, (e.nativeEvent as MouseEvent).shiftKey)}
                        />
                      </td>
                      <td>
                        <ContextMenu
                          trigger={
                            <button
                              className="wb-name"
                              title={r.path}
                              onClick={(e) =>
                                e.ctrlKey || e.metaKey || e.shiftKey ? choose(r, e.shiftKey) : open(r)
                              }
                              onKeyDown={(e) => {
                                if (e.key !== " ") return;
                                e.preventDefault();
                                if (!e.repeat) choose(r, e.shiftKey);
                              }}
                            >
                              <BookMarked className="wb-repo-icon" />
                              <span className="wb-ellipsis">{r.name}</span>
                            </button>
                          }
                        >
                          <ContextMenuItem onSelect={() => actions.edit(r)}>编辑仓库</ContextMenuItem>
                          <ContextMenuItem onSelect={() => actions.tags(r)}>编辑项目标签</ContextMenuItem>
                        </ContextMenu>
                      </td>
                      <td>
                        <Badge repo={r} />
                      </td>
                      <td title={r.branchOrRevision ?? ""}>
                        <span className="wb-revision">
                          {r.vcsType === "svn" ? <GitCommitHorizontal /> : <GitBranch />}
                          <span className="wb-ellipsis">{r.branchOrRevision ?? "—"}</span>
                        </span>
                      </td>
                      {metrics.map(([key, label]) => {
                        const unknown = key === "ahead" && r.vcsType !== "svn" && data[r.id]?.remote?.ahead == null;
                        const reason = key === "error" ? problem(r, data[r.id]) : undefined;
                        return (
                          <td key={key} data-tone={key}>
                            {r[key] ? (
                              <button
                                className="wb-count"
                                title={reason || label}
                                aria-label={r.name + " " + label}
                                aria-description={
                                  reason ||
                                  (key === "behind" && !data[r.id]?.remote?.behind ? "有更新" : String(r[key]))
                                }
                                onClick={() => open(r, key)}
                              >
                                {reason ? (
                                  <>
                                    <AlertCircle />
                                    详情
                                  </>
                                ) : key === "behind" && !data[r.id]?.remote?.behind ? (
                                  "有更新"
                                ) : (
                                  r[key]
                                )}
                              </button>
                            ) : unknown ? (
                              <span title="未取得上游跟踪信息" aria-label="未取得上游跟踪信息">
                                ?
                              </span>
                            ) : key === "error" && data[r.id]?.status && !data[r.id]?.checkingRemote ? (
                              <CircleCheck className="wb-ok" aria-label="正常" />
                            ) : null}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
        {!projects.length && <p className="wb-empty">没有匹配的仓库</p>}
      </div>
    </section>
  );
}

export function ProjectTree({
  repos,
  actions,
  open,
  data,
  current,
  remove,
}: Shared & {
  current?: number;
  remove: (r: Repository) => void;
}) {
  const [query, setQuery] = useState("");
  const { projects, closed, toggle, expand } = useProjects(repos, query);
  const tree = useRef<HTMLDivElement>(null);
  const revealed = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    // A route change can target a hidden row. Respect manual filtering and
    // folding until the selected repository actually changes.
    if (current === revealed.current) return;
    const row = tree.current?.querySelector(".wb-tree-item[aria-current=true]");
    if (row) {
      row.scrollIntoView({ block: "nearest" });
      revealed.current = current;
      return;
    }
    const repo = repos.find((r) => r.id === current);
    if (!repo) return;
    if (!projects.some(([, list]) => list.includes(repo))) setQuery("");
    if (closed.includes(project(repo))) toggle(project(repo), false);
  });
  return (
    <>
      <div className="wb-pane-head wb-project-head">
        <strong>项目与仓库</strong>
        <button title="添加仓库" aria-label="添加仓库" onClick={actions.add}>
          <Plus />
        </button>
      </div>
      <div className="wb-tree-search">
        <label className="wb-search">
          <Search />
          <input
            type="search"
            aria-label="筛选仓库"
            placeholder="筛选仓库"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              expand();
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const first = tree.current?.querySelector<HTMLButtonElement>(".wb-tree-item");
              if (e.key === "ArrowDown") {
                e.preventDefault();
                first?.focus();
              }
              if (e.key === "Enter") first?.click();
            }}
          />
        </label>
      </div>
      <div
        className="wb-scroll wb-tree"
        ref={tree}
        onKeyDown={(e) => {
          moveFocus(e, ".wb-folder, .wb-tree-item");
          if (e.altKey || e.metaKey || e.ctrlKey || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
          const button = e.target as HTMLButtonElement;
          const parent = button.closest(".wb-project")?.querySelector<HTMLButtonElement>(".wb-folder");
          if (!parent) return;
          e.preventDefault();
          if (button !== parent) {
            if (e.key === "ArrowLeft") parent.focus();
            return;
          }
          const expanded = parent.getAttribute("aria-expanded") === "true";
          if (expanded === (e.key === "ArrowLeft")) parent.click();
          else if (expanded) parent.parentElement?.querySelector<HTMLButtonElement>(".wb-tree-item")?.focus();
        }}
      >
        {!projects.length && <p className="wb-empty">没有匹配的仓库</p>}
        {projects.map(([name, list]) => (
          <div key={name} className="wb-project">
            <button
              className="wb-folder"
              aria-expanded={!closed.includes(name)}
              title={name}
              onClick={() => toggle(name)}
              aria-current={closed.includes(name) && list.some((r) => r.id === current)}
            >
              <ProjectLabel name={name} count={list.length} collapsed={closed.includes(name)} />
            </button>
            {!closed.includes(name) &&
              list.map((r) => (
                <ContextMenu
                  key={r.id}
                  trigger={
                    <button
                      className="wb-tree-item"
                      title={r.path}
                      aria-current={r.id === current}
                      onClick={() => open(r)}
                    >
                      <BookMarked className="wb-repo-icon" />
                      <span className="wb-ellipsis wb-tree-name">{r.name}</span>
                      <Badge repo={r} />
                      {problem(r, data[r.id]) ? (
                        <AlertCircle className="wb-danger" aria-label={problem(r, data[r.id]) || "异常"} />
                      ) : (
                        <small title="本地变更">{data[r.id]?.status?.summary.total || ""}</small>
                      )}
                    </button>
                  }
                >
                  <ContextMenuItem onSelect={() => actions.edit(r)}>编辑仓库</ContextMenuItem>
                  <ContextMenuItem onSelect={() => actions.tags(r)}>编辑项目标签</ContextMenuItem>
                  <ContextMenuItem className="danger" onSelect={() => remove(r)}>
                    删除记录
                  </ContextMenuItem>
                </ContextMenu>
              ))}
          </div>
        ))}
      </div>
    </>
  );
}
